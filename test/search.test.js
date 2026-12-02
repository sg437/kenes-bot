// בדיקות לחיפוש המשותף ברשימת הרבנים. הרצה: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const KS = require('../public/search.js');

const r = { name: 'הרב אפרים רוטשילד', first: 'אפרים', last: 'רוטשילד', city: 'מודיעין עילית', area: 'רב הקהילה', phone: '052-7642001', phone2: '',
  contact: 'משה לוי', contactPhone: '03 6191234', email: 'Rav@Example.org', address: 'רחוב הגפן 5', notes: 'הופנה ע"י הרב פויפר', teamNote: 'לחזור ביום ראשון', owner: 'שמואל' };

test('חיפוש מוצא שם שרשום רק בהערות (פויפר)', () => {
  assert.equal(KS.match('פויפר', r), true);
  assert.equal(KS.match('  פויפר  ', r), true);
  assert.equal(KS.match('פויפרר', r), false);
});

test('חיפוש בכל הפרטים: שם, עיר, איש קשר, מייל, כתובת, הערת צוות, אחראי, רשימה', () => {
  for (const q of ['רוטשילד', 'מודיעין', 'משה לוי', 'rav@example', 'EXAMPLE.ORG', 'הגפן', 'ביום ראשון', 'שמואל']) assert.equal(KS.match(q, r), true, q);
  assert.equal(KS.match('רבני ערים', r), false);
  assert.equal(KS.match('רבני ערים', r, ['רבני ערים']), true);
});

test('כמה מילים: כולן חייבות להופיע, בכל סדר', () => {
  assert.equal(KS.match('רוטשילד אפרים', r), true);
  assert.equal(KS.match('אפרים פויפר מודיעין', r), true);
  assert.equal(KS.match('אפרים חיפה', r), false);
});

test('טלפון נמצא עם מקפים או בלי', () => {
  for (const q of ['052-7642001', '0527642001', '7642001', '052-764-2001', '036191234', '03-6191234']) assert.equal(KS.match(q, r), true, q);
  assert.equal(KS.match('0527642002', r), false);
  assert.equal(KS.match('5', { name: 'הרב כהן', phone: '052-1' }), true); // ספרה בודדת – חיפוש רגיל בטקסט
  assert.equal(KS.match('12', { name: 'הרב כהן', phone: '052-1', phone2: '2' }), false); // לא מדביק שני מספרים זה לזה
});

test('חיפוש ריק מחזיר הכול, ושדות חסרים לא מפילים ולא נמצאים בטעות', () => {
  assert.equal(KS.match('', r), true);
  assert.equal(KS.match('   ', r), true);
  assert.equal(KS.match('כהן', { name: 'הרב כהן' }), true);
  assert.equal(KS.match('undefined', { name: 'הרב כהן' }), false);
  assert.equal(KS.match('null', { name: 'הרב כהן', notes: null }), false);
});

test('שתי האפליקציות משתמשות באותו חיפוש', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
  for (const html of [read('public', 'index.html'), read('admin-src', 'kenes.html')]) {
    assert.match(html, /<script src="search\.js"><\/script>/);
    assert.match(html, /KenesSearch\.match\(q,r,/);
  }
  assert.ok(read('public', 'admin.html').includes(read('admin-src', 'kenes.html')), 'public/admin.html לא מעודכן – להריץ: node admin-src/build.js');
});
