// בדיקות לקליטת "עדכוני צוות" במסך המנהל (importTeamUpdates בתוך admin-src/kenes.html). הרצה: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'admin-src', 'kenes.html'), 'utf8');
const body = src.match(/async function importTeamUpdates\(mcp,sid,out\)\{[\s\S]*?\n\}\n/)[0];
const CONTACT = ["first", "last", "name", "city", "area", "phone", "phone2", "email", "contact", "contactPhone", "address", "notes"];

// מריץ את הפונקציה מול מאגר מדומה. docs – הרשומות הקיימות; failOn – מזהים שהעדכון שלהם נכשל (ומספר הפעמים)
function run(rows, docs, opt = {}) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, { ...v }])), writes = [], failOn = { ...(opt.failOn || {}) };
  const merge = (a, b) => { for (const k in b) a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge({ ...(a[k] || {}) }, b[k]) : b[k]; return a; };
  const db = { collection: () => ({ doc: (id) => ({
    set: async (v) => { store.set(id, { ...v }); writes.push(['set', id]); },
    update: async (p) => {
      if (failOn[id]) { failOn[id]--; throw { code: opt.code || 'unavailable' }; }
      if (!store.has(id)) throw { code: 'not_found' };
      merge(store.get(id), p); writes.push(['update', id]);
    },
    delete: async () => { store.delete(id); },
  }) }), doc: () => ({ set: async () => {} }) };
  // S.sync נעול, כמו האובייקט שמגיע מהמאגר האמיתי – כתיבה עליו זורקת שגיאה
  const S = { sync: Object.freeze({ teamTs: opt.teamTs || 0 }), byId: new Map(Object.keys(opt.known || docs).map((id) => [id, { id, ...(opt.known || docs)[id] }])), event: {} };
  const mcp = { callTool: async () => ({ payload: { values: [['תאריך', 'מזהה', 'שדה', 'ערך', 'מי', 'חותמת'], ...rows.map((r) => ['1/12/2026', ...r])] } }) };
  const nest = (p, val) => p.split('.').reverse().reduce((a, k) => ({ [k]: a }), val);
  const fn = new Function('S', 'db', 'CONTACT', 'nest', 'setTimeout', '"use strict";let TEAM_TS=0;function teamTsNow(){return Math.max(+(S.sync&&S.sync.teamTs)||0,TEAM_TS)}' + body + '; return importTeamUpdates;')(S, db, CONTACT, nest, (f) => f());
  const out = {};
  return fn(mcp, 'sid', out).then(() => ({ S, store, out, writes, error: null }), (error) => ({ S, store, out, writes, error }));
}
const NEW = JSON.stringify({ list: 'shk', name: 'רב חדש', notes: '', rsvp: 'none' });

test('רב שנוסף מהטלפון: הפרטים שמולאו אחר כך נקלטים באותו סנכרון', async () => {
  const r = await run([
    ['r900', '*', NEW, 'צוות: א', '100'],
    ['r900', 'name', '"הרב כהן"', 'צוות: א', '110'],
    ['r900', 'notes', '"הרב פויפר שלח"', 'צוות: א', '120'],
  ], {});
  assert.equal(r.error, null);
  assert.equal(r.store.get('r900').name, 'הרב כהן');
  assert.equal(r.store.get('r900').notes, 'הרב פויפר שלח');
  assert.equal(r.store.get('r900').list, 'shk');
  assert.equal(r.out.teamTs, 120);
});

test('עדכון לרב קיים: שדות מקוננים, סימון עריכה, ומי עדכן', async () => {
  const r = await run([
    ['r1', 'notes', '"הערה"', 'צוות: ב', '50'],
    ['r1', 'transport.mode', '"need"', 'צוות: ב', '60'],
    ['r1', 'rsvp', '"yes"', 'צוות: ב', '70'],
    ['r1', 'deleted', 'TRUE', 'צוות: ב', '80'],
  ], { r1: { name: 'א', transport: { mode: '', paid: false } } });
  const d = r.store.get('r1');
  assert.equal(d.notes, 'הערה'); assert.equal(d.ed.notes, 50);
  assert.deepEqual(d.transport, { mode: 'need', paid: false });
  assert.equal(d.rsvp, 'yes'); assert.equal(d.rsvpSource, 'staff'); assert.equal(d.rsvpAt, 70);
  assert.ok(d.deleted); assert.equal(d.updatedBy, 'צוות: ב');
  assert.equal(r.out.teamTs, 80);
  assert.equal(r.writes.length, 1); // כל השדות של אותו רב – כתיבה אחת
});

test('עדכונים ישנים (לפני הסנכרון הקודם) לא נקלטים שוב', async () => {
  const r = await run([['r1', 'notes', '"ישן"', 'א', '50'], ['r1', 'phone', '"052"', 'א', '90']], { r1: { notes: 'נוכחי' } }, { teamTs: 60 });
  assert.equal(r.store.get('r1').notes, 'נוכחי'); assert.equal(r.store.get('r1').phone, '052'); assert.equal(r.out.teamTs, 90);
});

test('רשומה שכבר לא קיימת במאגר – מדלגים עליה, והשאר נקלט', async () => {
  const r = await run([['r1', 'notes', '"א"', 'א', '10'], ['r2', 'notes', '"ב"', 'א', '20'], ['r3', 'notes', '"ג"', 'א', '30']],
    { r1: {}, r3: {} }, { known: { r1: {}, r2: {}, r3: {} } }); // r2 מוכר לאפליקציה אבל נמחק מהמאגר
  assert.equal(r.error, null);
  assert.equal(r.store.get('r1').notes, 'א'); assert.equal(r.store.get('r3').notes, 'ג');
  assert.equal(r.out.teamTs, 30);
});

test('תקלה זמנית בכתיבה – ניסיון נוסף מצליח', async () => {
  const r = await run([['r1', 'notes', '"א"', 'א', '10'], ['r2', 'notes', '"ב"', 'א', '20']], { r1: {}, r2: {} }, { failOn: { r1: 1 } });
  assert.equal(r.error, null);
  assert.equal(r.store.get('r1').notes, 'א'); assert.equal(r.store.get('r2').notes, 'ב');
  assert.equal(r.out.teamTs, 20);
});

test('תקלה קבועה – עוצרים, מדווחים איפה, ושומרים את ההתקדמות עד אליה', async () => {
  const r = await run([['r1', 'notes', '"א"', 'א', '10'], ['r2', 'notes', '"ב"', 'א', '20'], ['r3', 'notes', '"ג"', 'א', '30'], ['r1', 'phone', '"05"', 'א', '40']],
    { r1: {}, r2: {}, r3: {} }, { failOn: { r2: 5 }, code: 'rate_limited' });
  assert.equal(r.error.code, 'rate_limited'); assert.equal(r.error.docId, 'r2');
  assert.equal(r.store.get('r1').notes, 'א'); assert.equal(r.store.get('r1').phone, '05'); // מה שלפני התקלה נקלט
  assert.equal(r.store.get('r3').notes, undefined);
  assert.equal(r.out.teamTs, 19); // הסנכרון הבא ימשיך מ-r2, ולא יתחיל מההתחלה
});

test('שורה עם ערך ריק או שדה לא תקין לא מפילה את הקליטה', async () => {
  const r = await run([['r1', 'notes', '', 'א', '10'], ['r1', 'a b', '"x"', 'א', '20'], ['r1', 'city', '"חיפה"', 'א', '30'], ['', 'city', '"x"', 'א', '40']], { r1: { notes: 'נשאר' } });
  assert.equal(r.error, null);
  assert.equal(r.store.get('r1').notes, 'נשאר'); assert.equal(r.store.get('r1').city, 'חיפה');
});
