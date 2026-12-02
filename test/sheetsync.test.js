// בדיקת הסנכרון הדו-כיווני עם הגיליון: מריץ את מסך המנהל האמיתי בדפדפן מול מאגר וגיליון מדומים.
// דורש Playwright (לא חלק מהתלויות של הפרויקט) – אם הוא לא מותקן, הבדיקה מדולגת. הרצה: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
let chromium = null; try { chromium = require('playwright').chromium; } catch (_) {}

const root = path.join(__dirname, '..');
const SID = 'sheet1';
// שירותים מדומים: מאגר בזיכרון (רשומות נעולות, כמו באמת) וגיליון בזיכרון שמבין טווחים כמו 'לשונית'!C5
const FAKE = `
window.__db={rabbis:{},tasks:{},meta:{}};window.__sheet={};window.__calls=[];
(function(){
  const clone=o=>JSON.parse(JSON.stringify(o)),frz=o=>{Object.freeze(o);for(const k in o)if(o[k]&&typeof o[k]==="object")frz(o[k]);return o};
  const subs={};const emit=c=>(subs[c]||[]).forEach(f=>f(c.includes("/")?docSnap(c):snap(c)));
  const merge=(a,b)=>{for(const k in b)a[k]=b[k]&&typeof b[k]==="object"&&!Array.isArray(b[k])?merge(Object.assign({},a[k]||{}),b[k]):b[k];return a};
  const snap=c=>({metadata:{fromCache:false},docs:Object.keys(__db[c]).map(id=>({id,exists:true,data:()=>frz(clone(__db[c][id]))}))});
  const docSnap=p=>{const [c,id]=p.split("/"),v=__db[c][id];return{id,exists:v!=null,data:()=>frz(clone(v||{}))}};
  const docRef=(c,id)=>({
    set:async v=>{if(JSON.stringify(v)===undefined)throw{code:"invalid_argument"};__db[c][id]=clone(v);emit(c);emit(c+"/"+id)},
    update:async p=>{if(!__db[c][id])throw{code:"not_found"};merge(__db[c][id],clone(p));emit(c);emit(c+"/"+id)},
    delete:async()=>{delete __db[c][id];emit(c)},get:async()=>docSnap(c+"/"+id),
    onSnapshot:f=>{(subs[c+"/"+id]=subs[c+"/"+id]||[]).push(f);f(docSnap(c+"/"+id));return()=>{}}});
  const db={collection:c=>({doc:id=>docRef(c,id),onSnapshot:f=>{(subs[c]=subs[c]||[]).push(f);f(snap(c));return()=>{}}}),doc:p=>docRef(...p.split("/"))};
  const colIdx=s=>s.split("").reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1;
  const parse=r=>{const m=/^'((?:[^']|'')*)'!([A-Z]+)(\\d*)(?::([A-Z]+)(\\d*))?$/.exec(r);if(!m)throw{code:"tool_error",message:"range "+r};return{tab:m[1].replace(/''/g,"'"),c1:colIdx(m[2]),r1:m[3]?+m[3]:0,c2:m[4]?colIdx(m[4]):colIdx(m[2]),r2:m[5]?+m[5]:0}};
  const entered=v=>{v=v==null?"":String(v);return v[0]==="'"?v.slice(1):v}; // כמו הקלדה בגיליון: גרש בהתחלה = טקסט
  const mcp={callTool:async(server,tool,a)=>{__calls.push([tool,a.range,JSON.stringify(a.values||"")]);
    if(window.__failWrites&&tool!=="get_values")throw{code:"tool_error",message:"boom"};
    const q=parse(a.range),t=__sheet[q.tab];
    if(tool==="get_values"){if(!t)throw{code:"tool_error",message:"no tab "+q.tab};return{payload:{values:clone(t).map(r=>r.slice(q.c1,q.c2+1))}}}
    if(!t)throw{code:"tool_error",message:"no tab "+q.tab};
    if(tool==="update_values"){a.values.forEach((row,i)=>{const R=q.r1-1+i;while(t.length<=R)t.push([]);row.forEach((v,j)=>{const C=q.c1+j;while(t[R].length<=C)t[R].push("");t[R][C]=entered(v)})});return{payload:{}}}
    if(tool==="append_values"){a.values.forEach(row=>t.push(row.map(entered)));return{payload:{}}}
    throw{code:"tool_error",message:tool}}};
  const user={id:async()=>"u1",can:async()=>true,isOwner:async()=>true};
  const caps={db,user,mcp,downloads:{save:async()=>{}},permissions:{state:async()=>"denied"}};
  window.claude={use:async n=>caps[n]||null};
})();`;

const rec = (o) => Object.assign({ first: '', last: '', name: '', city: '', area: '', phone: '', phone2: '', address: '', contact: '', contactPhone: '', email: '', notes: '', rsvp: 'none', guests: 0,
  reminder: { date: '', note: '', done: false }, transport: { mode: '', paid: false }, parking: { need: false, spot: '' }, updatedAt: 1 }, o);

const SEED = {
  rabbis: {
    r0001: rec({ list: 'cities', src: 'רבני ערים', srcKey: 'אהרון בדיחי|אבן יהודה', first: 'אהרון', last: 'בדיחי', name: 'הרב אהרון בדיחי', city: 'אבן יהודה', phone: '052-2357200',
      notes: 'הרב פויפר שלח', ed: { notes: 100 }, rsvp: 'yes', transport: { mode: 'arranged', paid: true } }),
    r0002: rec({ list: 'cities', src: 'רבני ערים', srcKey: 'עמרם אוחיון|אופקים', first: 'עמרם', last: 'אוחיון', name: 'הרב עמרם אוחיון', city: 'אופקים', phone: '0501111111', ed: { phone: 200 }, contactPhone: '03-5550000' }),
    r0003: rec({ list: 'cities', src: 'רבני ערים', srcKey: 'דוד לוי|אילת', first: 'דוד', last: 'לוי', name: 'הרב דוד לוי', city: 'אילת', phone: '054-1', notes: 'ישן', ed: { notes: 300 }, sv: { notes: { v: 'מהגיליון', e: 300 } } }),
    r0004: rec({ list: 'cities', src: 'רבני ערים', srcKey: 'משה כהן|חיפה', first: 'משה', last: 'כהן', name: 'הרב משה כהן', city: 'חיפה', phone: '054-2', deleted: true, notes: 'נמחק', ed: { notes: 5 } }),
    r9000001: rec({ list: 'cities', first: 'יוסף', last: 'קרסיק', name: 'הרב יוסף קרסיק', city: 'קדימה צורן', area: 'מ"מ רב העיר', phone: '054-5451613', notes: 'נוסף מהטלפון', ed: { notes: 400, phone: 400 }, rsvp: 'invited' }),
    r9000002: rec({ list: 'cities', name: 'רב חדש' }),
    r9000003: rec({ list: 'mmk', last: 'אדלר', name: 'הרב אדלר', city: 'מודיעין עילית', phone: '050-4101940' }),
    r9000004: rec({ list: 'a', name: 'הרב ישראל גדול', phone: '02-1234567', notes: '=לא נוסחה' }),
  },
  sheet: {
    'רבני ערים': [['עיר/מועצה מקומית', 'משפחה', 'פרטי', 'טלפון', 'כתובת', 'איש קשר', 'טלפון', 'מייל', 'אישור הגעה', 'סידור/תשלום רכב', 'הערות'],
      ['אבן יהודה', 'בדיחי', 'אהרון', '052-2357200', '', '', '', '', '', '', 'גם מ"מ רב העיר אריאל'],
      [],
      ['אופקים', 'אוחיון', 'עמרם', '054-8445485', '', 'יעקב', '', '', 'אמר שיבוא', 'טקסט ידני'],
      ['אילת', 'לוי', 'דוד', '054-1', '', '', '', '', '', '', 'שונה בגיליון'],
      ['חיפה', 'כהן', 'משה', '054-2'],
      ['צפת', 'חדש', 'מהגיליון', '04-1']],
    'דרג א': [['שם הרב', 'איש קשר', 'טלפון', 'כתובת', 'אישור הגעה', 'סידור/תשלום רכב', 'הערות'], ['הרב דב לנדו', 'טוביה', '054-8420531']],
    'מקוואות': [['מועצה דתית', 'שם פרטי', 'שם משפחה', 'תפקיד', 'טלפון', 'טלפון נוסף', 'מייל', 'איש קשר', 'טלפון איש קשר', 'כתובת', 'הערות']],
    'אישורים': [['x']], 'עדכוני צוות': [['x']], 'צוות': [['שם']], 'שיוך לצוות': [[]],
  },
  sync: { spreadsheetId: SID, autoDelete: true, tabs: { 'רבני ערים': 'cities', 'דרג א': 'a', 'מקוואות': 'mmk' } },
};

test('סנכרון דו-כיווני עם הגיליון', { skip: chromium ? false : 'Playwright לא מותקן' }, async () => {
  const seed = `<script>__db.rabbis=${JSON.stringify(SEED.rabbis)};__sheet=${JSON.stringify(SEED.sheet)};__db.meta.sync=${JSON.stringify(SEED.sync)};</script>`;
  const page = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><script>${FAKE}</script>${seed}</head><body>${fs.readFileSync(path.join(root, 'admin-src', 'kenes.html'), 'utf8')}</body></html>`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.hostname !== 'app.test') return r.abort();
      if (u.pathname === '/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: page });
      const f = path.join(root, 'public', decodeURIComponent(u.pathname));
      if (fs.existsSync(f)) return r.fulfill({ contentType: /\.js$/.test(f) ? 'text/javascript' : /\.svg$/.test(f) ? 'image/svg+xml' : 'application/octet-stream', body: fs.readFileSync(f) });
      return r.abort();
    });
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.goto('http://app.test/');
    await p.waitForSelector('#driveBtn:not([hidden])');
    const sync = async () => {
      await p.evaluate(() => { __calls.length = 0; document.querySelector('#toastHost').innerHTML = ''; });
      await p.click('#driveBtn');
      await p.waitForFunction(() => document.querySelector('.toast') && !document.querySelector('#driveBtn').disabled, null, { timeout: 20000 });
      return p.evaluate(() => ({ db: __db.rabbis, sheet: __sheet, toast: document.querySelector('.toast').textContent,
        writes: __calls.filter((c) => c[0] !== 'get_values' && !/שיוך לצוות/.test(c[1])).map((c) => c[0] + ' ' + c[1] + ' ' + c[2]) }));
    };

    // ---- סנכרון ראשון ----
    let r = await sync(); const T = r.sheet['רבני ערים'];
    assert.match(r.toast, /סנכרון הושלם/, r.toast);
    // עריכות מהאפליקציה נכתבו לתאים הנכונים (כולל אחרי שורה ריקה בגיליון)
    assert.equal(T[1][10], 'הרב פויפר שלח');                 // הערות שנערכו באפליקציה
    assert.equal(T[1][8], 'אישר הגעה'); assert.equal(T[1][9], 'הסעה סודרה · שולם');
    assert.equal(T[3][3], '0501111111');                      // טלפון שנערך באפליקציה – נשמר כטקסט, עם האפס
    assert.equal(T[3][6], '03-5550000');                      // תא ריק בגיליון מתמלא מהאפליקציה (טלפון איש קשר)
    assert.equal(T[3][8], 'אמר שיבוא'); assert.equal(T[3][9], 'טקסט ידני'); // טקסט ידני בגיליון לא נמחק כשאין סטטוס באפליקציה
    assert.equal(r.db.r0002.contact, 'יעקב');                 // מה שיש רק בגיליון נכנס לאפליקציה
    // הגיליון השתנה אחרי העריכה באפליקציה – הגיליון גובר, ולא נכתב עליו
    assert.equal(T[4][10], 'שונה בגיליון'); assert.equal(r.db.r0003.notes, 'שונה בגיליון');
    // רב שנמחק באפליקציה – השורה שלו נשארת, ומסומנת בעמודה חדשה "סטטוס באפליקציה"
    assert.equal(T[0][11], 'סטטוס באפליקציה'); assert.equal(T[5][11], 'נמחק מהאפליקציה');
    assert.deepEqual(T[5].slice(0, 4), ['חיפה', 'כהן', 'משה', '054-2']); assert.equal(T[5][10], '');
    assert.equal(T[1][11] || '', ''); assert.equal(r.sheet['דרג א'][0].length, 7); // לשונית בלי מחוקים – בלי עמודה חדשה
    // רב חדש מהגיליון נכנס לאפליקציה
    assert.equal(r.db.r0005.name, 'מהגיליון חדש'); assert.equal(r.db.r0005.city, 'צפת');
    // רב שנוסף באפליקציה נוסף כשורה חדשה בלשונית של הרשימה שלו, ומקושר אליה
    assert.deepEqual(T[7], ['קדימה צורן', 'קרסיק', 'יוסף', '054-5451613', '', '', '', '', 'הוזמן – ממתין', '', 'נוסף מהטלפון']);
    assert.equal(r.db.r9000001.src, 'רבני ערים'); assert.equal(r.db.r9000001.srcKey, 'יוסף קרסיק|קדימה צורן');
    assert.equal(T.length, 8);                                // "רב חדש" בלי פרטים לא נכתב
    assert.equal(r.db.r9000002.src, undefined);
    assert.deepEqual(r.sheet['מקוואות'][1], ['מודיעין עילית', '', 'אדלר', '', '050-4101940', '', '', '', '', '', '']);
    assert.deepEqual(r.sheet['דרג א'][2], ['הרב ישראל גדול', '', '02-1234567', '', '', '', '=לא נוסחה']);
    assert.match(r.toast, /נכתבו לגיליון 6 עדכונים ו-3 רבנים חדשים/, r.toast);
    const count = Object.keys(r.db).length;

    // ---- סנכרון שני: שום דבר לא נכתב שוב, שום רב לא משתכפל ולא נמחק ----
    r = await sync();
    assert.deepEqual(r.writes, [], 'סנכרון חוזר לא אמור לכתוב לגיליון');
    assert.equal(Object.keys(r.db).length, count);
    assert.equal(r.sheet['רבני ערים'].length, 8);
    for (const id of ['r0001', 'r0002', 'r0003', 'r0004', 'r0005', 'r9000001', 'r9000003', 'r9000004']) assert.ok(r.db[id], id + ' נמחק');

    // ---- שינוי בגיליון אחרי שהאפליקציה כתבה: הגיליון מעדכן את האפליקציה ----
    await p.evaluate(() => { __sheet['רבני ערים'][1][10] = 'עודכן בגיליון'; __sheet['רבני ערים'][7][3] = '054-9999999'; });
    r = await sync();
    assert.equal(r.db.r0001.notes, 'עודכן בגיליון'); assert.equal(r.db.r9000001.phone, '054-9999999');
    assert.deepEqual(r.writes, []);

    // ---- עריכה חדשה באפליקציה: נכתבת לגיליון וגוברת ----
    await p.evaluate(() => claude.use('db').then((db) => db.collection('rabbis').doc('r0001').update({ notes: 'עריכה חדשה', rsvp: 'no', ed: { notes: 999 } })));
    r = await sync();
    assert.equal(r.sheet['רבני ערים'][1][10], 'עריכה חדשה'); assert.equal(r.sheet['רבני ערים'][1][8], 'לא מגיע');
    assert.equal(r.writes.length, 2);

    // ---- רב שנמחק הוחזר באפליקציה: הסימון נמחק מהגיליון; רב אחר נמחק: מסומן ----
    await p.evaluate(() => claude.use('db').then((db) => Promise.all([db.collection('rabbis').doc('r0004').update({ deleted: false }), db.collection('rabbis').doc('r0003').update({ deleted: true })])));
    r = await sync();
    assert.equal(r.sheet['רבני ערים'][5][11], ''); assert.equal(r.sheet['רבני ערים'][4][11], 'נמחק מהאפליקציה');
    assert.equal(r.sheet['רבני ערים'][5][10], 'נמחק'); // ההערה של הרב שהוחזר נכתבת עכשיו לגיליון
    assert.equal(r.writes.length, 3);
    r = await sync(); assert.deepEqual(r.writes, []);

    // ---- כתיבה לגיליון נכשלת: העריכה נשארת באפליקציה, מדווח, ונכתבת בסנכרון הבא ----
    await p.evaluate(() => { window.__failWrites = true; return claude.use('db').then((db) => db.collection('rabbis').doc('r0002').update({ address: 'הרצל 5', ed: { address: 1000 } })); });
    r = await sync();
    assert.match(r.toast, /כתיבה לגיליון/, r.toast);
    assert.equal(r.db.r0002.address, 'הרצל 5'); assert.equal(r.sheet['רבני ערים'][3][4], '');
    await p.evaluate(() => { window.__failWrites = false; });
    r = await sync();
    assert.equal(r.sheet['רבני ערים'][3][4], 'הרצל 5'); assert.equal(r.db.r0002.address, 'הרצל 5');
    r = await sync(); assert.deepEqual(r.writes, []);

    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});
