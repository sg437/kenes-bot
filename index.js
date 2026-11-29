/**
 * בוט וואטסאפ לקוד כניסה – כנס הרבנים
 * ------------------------------------
 * מה הוא עושה:
 *  1. מחובר לוואטסאפ של מספר ייעודי (דרך whatsapp-web.js, כמו "וואטסאפ ווב").
 *  2. איש צוות שמספרו ברשימה המאושרת שולח לבוט "קוד" (או ‎!code) ומקבל קוד בן 4 ספרות.
 *  3. עמוד הכניסה של הצוות יכול גם לבקש מהבוט לשלוח קוד (POST /api/send-code),
 *     ולבדוק את הקוד שהוקלד (POST /api/verify).
 *  4. מספר שלא ברשימה – הבוט מתעלם ממנו לגמרי.
 *
 * הגדרות (משתני סביבה):
 *  ALLOWED_NUMBERS  – רשימת מספרים מאושרים, מופרדים בפסיק. למשל: 0501234567,0527654321
 *  API_SECRET       – סיסמה ארוכה שרק עמוד הכניסה מכיר (לבקשות ל-API ולעמוד ה-QR)
 *  MONGODB_URI      – כתובת MongoDB Atlas (חינמי) לשמירת החיבור לוואטסאפ. בלי זה – נשמר בתיקייה מקומית
 *  PORT             – פורט השרת (בענן נקבע אוטומטית)
 *  CODE_TTL_MIN     – כמה דקות הקוד בתוקף (ברירת מחדל 5)
 */

const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const qrcodeTerminal = require('qrcode-terminal');
const { Client, LocalAuth, RemoteAuth } = require('whatsapp-web.js');

// תקלה לא צפויה בספרייה לא תפיל את כל השרת – רק תירשם ביומן
process.on('unhandledRejection', (e) => console.error('שגיאה לא מטופלת (ממשיך לרוץ):', e && e.message ? e.message : e));

/* ---------- הגדרות ---------- */
const PORT = process.env.PORT || 3000;
const API_SECRET = process.env.API_SECRET || '';
const MONGODB_URI = process.env.MONGODB_URI || '';
const CODE_TTL_MS = (Number(process.env.CODE_TTL_MIN) || 5) * 60 * 1000;
const MAX_ATTEMPTS = 5;          // כמה ניסיונות הקלדה לכל קוד
const RESEND_GAP_MS = 60 * 1000; // מינימום זמן בין שני קודים לאותו מספר

if (API_SECRET.length < 16) {
  console.error('חסר API_SECRET (לפחות 16 תווים). עוצר.');
  process.exit(1);
}

/** ממיר מספר ישראלי לפורמט בינלאומי בלי סימנים: 050-123-4567 → 972501234567 */
function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  return d;
}

// הרשימה המאושרת
const ALLOWED = new Set(
  String(process.env.ALLOWED_NUMBERS || '')
    .split(/[,\s]+/)
    .map(normalizePhone)
    .filter((n) => n.length >= 11)
);
console.log(`מספרים מאושרים: ${ALLOWED.size}`);

/* ---------- ניהול קודים (בזיכרון בלבד) ---------- */
// phone → { hash, expires, attempts, sentAt }
const codes = new Map();

function hashCode(phone, code) {
  return crypto.createHmac('sha256', API_SECRET).update(phone + ':' + code).digest('hex');
}

/** מייצר קוד חדש למספר ומחזיר אותו, או null אם ביקשו קוד לפני פחות מדקה */
function issueCode(phone) {
  const prev = codes.get(phone);
  if (prev && Date.now() - prev.sentAt < RESEND_GAP_MS) return null;
  const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
  codes.set(phone, { hash: hashCode(phone, code), expires: Date.now() + CODE_TTL_MS, attempts: 0, sentAt: Date.now() });
  return code;
}

/** בודק קוד. קוד נכון נמחק מיד (שימוש חד-פעמי) */
function checkCode(phone, code) {
  const rec = codes.get(phone);
  if (!rec) return { ok: false, reason: 'no_code' };
  if (Date.now() > rec.expires) { codes.delete(phone); return { ok: false, reason: 'expired' }; }
  if (rec.attempts >= MAX_ATTEMPTS) { codes.delete(phone); return { ok: false, reason: 'too_many_attempts' }; }
  rec.attempts++;
  const a = Buffer.from(rec.hash), b = Buffer.from(hashCode(phone, String(code || '').trim()));
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) { codes.delete(phone); return { ok: true }; }
  return { ok: false, reason: 'wrong_code', attemptsLeft: MAX_ATTEMPTS - rec.attempts };
}

// ניקוי קודים שפג תוקפם, פעם בדקה
setInterval(() => { const now = Date.now(); for (const [p, r] of codes) if (now > r.expires) codes.delete(p); }, 60 * 1000).unref();

const codeMessage = (code) =>
  `קוד הכניסה שלך למערכת כנס הרבנים: *${code}*\nהקוד בתוקף ${Math.round(CODE_TTL_MS / 60000)} דקות. אין למסור אותו לאף אחד.`;

/* ---------- חיבור לוואטסאפ ---------- */
let lastQr = null;   // ה-QR האחרון, לסריקה מעמוד /qr
let ready = false;   // האם הבוט מחובר ומוכן
let authing = false; // נסרק, ממתין לסיום הטעינה
let client;

/** מוחק קבצי נעילה של הדפדפן שנשארו מהפעלה קודמת (אחרת הדפדפן לא עולה) */
function clearBrowserLocks(dir) {
  const fs = require('fs'), path = require('path');
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    let st; try { st = fs.lstatSync(full); } catch (_) { continue; }
    if (/^Singleton(Lock|Socket|Cookie)$/.test(name)) { try { fs.unlinkSync(full); } catch (_) {} }
    else if (st.isDirectory()) clearBrowserLocks(full);
  }
}

async function buildAuthStrategy() {
  clearBrowserLocks('./.wwebjs_auth');
  // ברירת מחדל: שמירה על הדיסק המקומי. שמירה ב-MongoDB רק אם הוגדר במפורש USE_REMOTE_AUTH=1
  // (לרכיב השמירה המרוחקת של הספרייה יש באג שמפיל את הבוט אחרי החיבור)
  if (!MONGODB_URI || process.env.USE_REMOTE_AUTH !== '1') {
    console.log('החיבור לוואטסאפ נשמר בתיקייה המקומית .wwebjs_auth');
    return new LocalAuth({ clientId: 'kenes' });
  }
  // בענן: שומרים את החיבור ב-MongoDB, כדי שאחרי הפעלה מחדש לא צריך לסרוק שוב
  const mongoose = require('mongoose');
  const { MongoStore } = require('wwebjs-mongo');
  await mongoose.connect(MONGODB_URI);
  console.log('מחובר ל-MongoDB');
  return new RemoteAuth({ clientId: 'kenes', store: new MongoStore({ mongoose }), backupSyncIntervalMs: 5 * 60 * 1000 });
}

async function startWhatsApp() {
  client = new Client({
    authStrategy: await buildAuthStrategy(),
    authTimeoutMs: 180000,   // שרת קטן: לתת לוואטסאפ ווב עד 3 דקות להיטען אחרי הסריקה
    qrMaxRetries: 0,         // להמשיך להציג QR חדש בלי הגבלה
    puppeteer: {
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      // דגלים שחוסכים זיכרון ומתאימים לשרת
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote', '--disable-extensions', '--disable-site-isolation-trials', '--renderer-process-limit=1', '--disable-features=site-per-process,Translate,BackForwardCache,MediaRouter,OptimizationHints', '--js-flags=--max-old-space-size=256', '--disk-cache-size=1', '--media-cache-size=1', '--no-first-run', '--mute-audio'],
    },
  });

  client.on('qr', (qr) => {
    lastQr = qr;
    ready = false;
    console.log('סרקו את ה-QR (בטלפון: וואטסאפ ← מכשירים מקושרים ← קישור מכשיר), או פתחו את /qr בדפדפן:');
    qrcodeTerminal.generate(qr, { small: true });
  });
  client.on('authenticated', () => { authing = true; lastQr = null; console.log('אומת מול וואטסאפ – טוען…'); });
  client.on('remote_session_saved', () => console.log('החיבור נשמר ב-MongoDB'));
  client.on('ready', () => { ready = true; authing = false; lastQr = null; console.log('הבוט מחובר ומוכן'); });
  client.on('auth_failure', (m) => { ready = false; console.error('כשל באימות:', m); });
  // אחרי ניתוק – יוצאים, והשרת (Docker/Render) מפעיל את הבוט מחדש מאפס. זה היציב ביותר.
  client.on('disconnected', async (reason) => {
    ready = false; authing = false; lastQr = null;
    console.error('החיבור לוואטסאפ נותק:', reason, '– מפעיל מחדש');
    try { await client.destroy(); } catch (_) {}
    setTimeout(() => process.exit(1), 2000);
  });

  /** מספר הטלפון של השולח. וואטסאפ מזהה היום חלק מהשולחים במזהה פנימי (lid) ולא במספר – ממירים. */
  async function senderPhone(msg) {
    const cands = [];
    try {
      const c = await msg.getContact();
      if (c && c.number) cands.push(c.number);
      if (c && c.id && c.id.server === 'c.us') cands.push(c.id.user);
    } catch (_) {}
    if (msg.from.endsWith('@c.us')) cands.push(msg.from.split('@')[0]);
    if (msg.from.endsWith('@lid')) {
      try {
        const r = await client.getContactLidAndPhone([msg.from]);
        const pn = r && r[0] && r[0].pn;
        if (pn) cands.push(String(pn).split('@')[0]);
      } catch (e) { console.error('המרת lid נכשלה:', e.message); }
    }
    for (const x of cands) { const p = normalizePhone(x); if (ALLOWED.has(p)) return p; }
    return null;
  }

  // הודעה נכנסת: עונים רק למספרים מהרשימה, ורק על הפקודה "קוד" / ‎!code
  client.on('message', async (msg) => {
    try {
      if (msg.fromMe || msg.isStatus || msg.from.endsWith('@g.us')) return; // לא מקבוצות ולא מסטטוסים
      const text = String(msg.body || '').trim().toLowerCase();
      if (!['!code', 'קוד', 'code'].includes(text)) return;
      const phone = await senderPhone(msg);
      if (!phone) { console.log('בקשת קוד ממספר לא מאושר – התעלמות'); return; }
      const code = issueCode(phone);
      if (!code) { await msg.reply('כבר נשלח קוד לפני פחות מדקה. נסו שוב בעוד רגע.'); return; }
      await msg.reply(codeMessage(code));
      console.log(`נשלח קוד ל-…${phone.slice(-4)} (לפי בקשה בוואטסאפ)`);
    } catch (e) { console.error('שגיאה בטיפול בהודעה:', e.message); }
  });

  await client.initialize();
}

/** שליחת קוד ביוזמת עמוד הכניסה */
async function sendCodeTo(phone) {
  const code = issueCode(phone);
  if (!code) return { ok: false, reason: 'too_soon' };
  const id = await client.getNumberId(phone); // בודק שלמספר יש וואטסאפ
  if (!id) { codes.delete(phone); return { ok: false, reason: 'no_whatsapp' }; }
  await client.sendMessage(id._serialized, codeMessage(code));
  console.log(`נשלח קוד ל-…${phone.slice(-4)} (לפי בקשת עמוד הכניסה)`);
  return { ok: true };
}

/* ---------- שרת HTTP ---------- */
const app = express();
app.use(express.json({ limit: '10kb' }));
// עמוד הצוות כאפליקציה מותקנת (קבצים בתיקייה public)
app.use(express.static(require('path').join(__dirname, 'public'), { maxAge: '1h' }));

/** בדיקת הסיסמה בכותרת x-api-key (או ?key= בעמוד ה-QR) */
function secretOk(given) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(API_SECRET);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireSecret(req, res, next) {
  if (!secretOk(req.get('x-api-key') || req.body?.key)) return res.status(401).json({ ok: false, reason: 'unauthorized' });
  next();
}

// בדיקת חיים – לשירות "פינג" שמונע מהשרת החינמי להירדם
app.get('/health', (req, res) => res.json({ ok: true, whatsapp: ready ? 'ready' : authing ? 'authenticating' : lastQr ? 'waiting_for_qr' : 'starting' }));

// עמוד לסריקת ה-QR מהדפדפן (בפעם הראשונה בלבד): ‎/qr?key=API_SECRET
app.get('/qr', async (req, res) => {
  if (!secretOk(req.query.key)) return res.status(401).send('אין הרשאה');
  res.set('Cache-Control', 'no-store');
  const page = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="15"><body dir="rtl" style="font-family:Arial;text-align:center;padding:30px">${body}</body>`;
  if (ready) return res.send(page('<h2>✅ הבוט מחובר לוואטסאפ</h2><p>אין צורך לסרוק.</p>'));
  if (authing) return res.send(page('<h2>✔ נסרק – טוען את וואטסאפ…</h2><p>זה יכול לקחת כמה דקות. אל תסגרו את וואטסאפ בטלפון.</p>'));
  if (!lastQr) return res.send(page('<h2>מתחבר…</h2><p>העמוד יתרענן לבד.</p>'));
  const img = await QRCode.toDataURL(lastQr, { width: 320, margin: 1 });
  res.send(page(`<h2>סרקו עם הטלפון של מספר הבוט</h2><p>וואטסאפ ← מכשירים מקושרים ← קישור מכשיר</p><img src="${img}" alt="QR"><p style="color:#777">העמוד מתרענן כל 15 שניות</p>`));
});

// עמוד הכניסה מבקש לשלוח קוד למספר
// (הבקשות מוגנות בסיסמה; את רשימת אנשי הצוות בודק עמוד הכניסה מול לשונית "צוות" בקובץ)
app.post('/api/send-code', requireSecret, async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (phone.length < 11) return res.status(400).json({ ok: false, reason: 'bad_phone' });
  if (!ready) return res.status(503).json({ ok: false, reason: 'whatsapp_not_ready' });
  try { const r = await sendCodeTo(phone); res.status(r.ok ? 200 : 429).json(r); }
  catch (e) { console.error('שגיאה בשליחה:', e.message); res.status(500).json({ ok: false, reason: 'send_failed' }); }
});

// עמוד הכניסה בודק את הקוד שהמשתמש הקליד
app.post('/api/verify', requireSecret, (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const r = checkCode(phone, req.body?.code);
  res.status(r.ok ? 200 : 400).json(r);
});

app.listen(PORT, () => console.log(`השרת פועל על פורט ${PORT}`));

// אם החיבור לוואטסאפ נכשל – לא מפילים את השרת, מנסים שוב בעוד 30 שניות
async function startWithRetry() {
  try { await startWhatsApp(); }
  catch (e) {
    console.error('הפעלת וואטסאפ נכשלה, מפעיל מחדש בעוד 20 שניות:', (e && e.message) || e);
    try { await client?.destroy(); } catch (_) {}
    setTimeout(() => process.exit(1), 20000);
  }
}
startWithRetry();

// סגירה מסודרת
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { try { await client?.destroy(); } catch (_) {} process.exit(0); });
