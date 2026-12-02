// בדיקות לייצוא הרשימות (אקסל / PDF). הרצה: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const KX = require('../public/export.js');

const pub = (...p) => path.join(__dirname, '..', 'public', ...p);
const fonts = { regular: new Uint8Array(fs.readFileSync(pub('fonts', 'Assistant-Regular.ttf'))), bold: new Uint8Array(fs.readFileSync(pub('fonts', 'Assistant-Bold.ttf'))) };
const DAY = new Date(2026, 10, 29, 9, 30, 0);
const latin1 = (b) => Buffer.from(b).toString('latin1');

// קורא קובץ zip לא דחוס ומוודא שסכומי הביקורת נכונים
function unzip(bytes) {
  const b = Buffer.from(bytes), eocd = b.length - 22, out = {};
  assert.equal(b.readUInt32LE(eocd), 0x06054b50, 'סוף קובץ zip');
  let p = b.readUInt32LE(eocd + 16);
  for (let i = 0; i < b.readUInt16LE(eocd + 10); i++) {
    assert.equal(b.readUInt32LE(p), 0x02014b50);
    const crc = b.readUInt32LE(p + 16), size = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), off = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl);
    assert.equal(b.readUInt32LE(off), 0x04034b50);
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28), data = b.subarray(start, start + size);
    assert.equal(KX.crc32(data), crc, 'crc ' + name);
    out[name] = data.toString('utf8');
    p += 46 + nl;
  }
  return out;
}

test('מה מיוצא: שורות מסומנות, ואם אין – הרשימה המסוננת', () => {
  const all = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], filtered = [all[0], all[1]];
  assert.deepEqual(KX.chooseRows(filtered, all, new Set()), { rows: filtered, picked: false });
  assert.deepEqual(KX.chooseRows(filtered, all, null), { rows: filtered, picked: false });
  // סומנו שורות – רק הן, גם אם הסינון הנוכחי מסתיר חלק מהן, ובסדר של הרשימה
  assert.deepEqual(KX.chooseRows(filtered, all, new Set(['d', 'a'])), { rows: [all[0], all[3]], picked: true });
  assert.deepEqual(KX.chooseRows(filtered, all, ['c']).rows, [all[2]]);
  assert.deepEqual(KX.chooseRows(filtered, all, { b: 1 }).rows, [all[1]]);
  // סימון של שורה שכבר לא קיימת לא נחשב
  assert.deepEqual(KX.chooseRows(filtered, all, new Set(['zzz'])), { rows: filtered, picked: false });
  // לא משנה את המערך המקורי
  assert.notEqual(KX.chooseRows(filtered, all, null).rows, filtered);
});

test('שם הקובץ כולל את שם הרשימה והתאריך', () => {
  assert.equal(KX.fileName('רשימת הרבנים – רבני ערים', 'xlsx', DAY), 'רשימת הרבנים – רבני ערים – 2026-11-29.xlsx');
  assert.equal(KX.fileName('a/b:c*?"<>|d', 'pdf', DAY), 'a b c d – 2026-11-29.pdf');
  assert.equal(KX.fileName('', 'pdf', DAY), 'רשימה – 2026-11-29.pdf');
  assert.ok(KX.fileName('ש'.repeat(300), 'xlsx', DAY).length < 120);
});

test('xlsx: קובץ אמיתי עם כותרות בעברית, מימין לשמאל', () => {
  const files = unzip(KX.xlsx({ date: DAY, sheets: [
    { name: 'רשימת הרבנים: כולם/היום', headers: ['שם הרב', 'טלפון', 'מלווים'], rows: [['הרב כהן <א&ב>', '050-1234567', 2], ['הרב לוי', '', 0], ['שורה\nשנייה', null, true]] },
    { name: 'כל הפרטים', headers: ['א'], rows: [] },
  ] }));
  assert.deepEqual(Object.keys(files), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
  assert.match(files['xl/workbook.xml'], /<sheet name="רשימת הרבנים כולם היום" sheetId="1" r:id="rId1"\/><sheet name="כל הפרטים" sheetId="2"/);
  const s = files['xl/worksheets/sheet1.xml'];
  assert.match(s, /rightToLeft="1"/);
  assert.match(s, /<dimension ref="A1:C4"\/>/);
  assert.match(s, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">שם הרב<\/t>/); // כותרת מודגשת
  assert.match(s, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">הרב כהן &lt;א&amp;ב&gt;<\/t>/);
  assert.match(s, /<c r="B2" t="inlineStr"><is><t xml:space="preserve">050-1234567<\/t>/); // טלפון נשאר טקסט (האפס המוביל נשמר)
  assert.match(s, /<c r="C2"><v>2<\/v><\/c>/); // מספר נשאר מספר
  assert.match(s, /<c r="C3"><v>0<\/v><\/c>/);
  assert.doesNotMatch(s, /r="B3"/); // תא ריק לא נכתב
  assert.match(s, /<c r="C4" t="inlineStr"><is><t xml:space="preserve">כן<\/t>/);
  for (const x of Object.values(files)) assert.doesNotMatch(x, /undefined|null|NaN/);
});

test('xlsx: שמות גיליונות תקינים וייחודיים, והרבה עמודות', () => {
  const headers = Array.from({ length: 30 }, (_, i) => 'עמודה ' + i);
  const files = unzip(KX.xlsx({ sheets: [{ name: 'ש'.repeat(50), headers, rows: [headers] }, { name: 'ש'.repeat(50), headers: [], rows: [] }, { name: '', headers: [], rows: [] }] }));
  const names = [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(new Set(names).size, 3);
  names.forEach((n) => assert.ok(n.length > 0 && n.length <= 31, n));
  assert.match(files['xl/worksheets/sheet1.xml'], /<c r="AD2" /);
});

test('סדר התצוגה של עברית עם מספרים ואנגלית (ימין-לשמאל)', () => {
  const cases = {
    'שלום': 'םולש',
    'רבנים 85': '85 םינבר',
    'טל: 050-1234567': '050-1234567 :לט',
    'שלום (עולם)': '(םלוע) םולש',
    '(050)': '(050)',
    'מייל a@b.co.il שלי': 'ילש a@b.co.il ליימ',
    '150 ₪': '₪ 150',
    '5%': '5%',
    '29.11.2026': '29.11.2026',
    'abc 123': 'abc 123',
    'Hello World': 'Hello World',
    '12 34': '34 12',
    'חניה B12': 'B12 הינח',
    '': '',
  };
  for (const [input, expected] of Object.entries(cases)) assert.equal(KX.visual(input), expected, input);
  assert.equal(KX.visual('א‏ב'), 'בא'); // תווי כיוון נסתרים מוסרים
});

test('הגופן המוטמע מכיל עברית, אנגלית, ספרות וסימנים', () => {
  for (const b of [fonts.regular, fonts.bold]) {
    const f = KX.parseFont(b, 'x');
    for (const c of 'אבגדהוזחטיכלמנסעפצקרשתךםןףץ ABCxyz0123456789.,:;-–·()"\'״׳־₪@/%+…') assert.ok(f.map[c.codePointAt(0)], 'חסר בגופן: ' + c);
    assert.ok(KX.textWidth(f, 'שלום', 10) > 10);
  }
});

test('PDF: כותרת, טבלה, מספרי עמודים ומבנה קובץ תקין', () => {
  const headers = ['שם הרב', 'עיר / אזור', 'טלפון', 'אישור הגעה'];
  const rows = Array.from({ length: 150 }, (_, i) => ['הרב ישראל כהן ' + i, 'בני ברק', '050-12345' + i, 'אישר הגעה']);
  const out = KX.pdf({ title: 'כנס הרבנים 85 · רשימת הרבנים', subtitle: '29.11.2026 · 150 רשומות', headers, rows, fonts, date: DAY });
  const s = latin1(out);
  assert.ok(s.startsWith('%PDF-1.'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  const pages = (s.match(/\/Type \/Page /g) || []).length;
  assert.ok(pages >= 4, 'כמה עמודים');
  assert.equal(out.pageCount, pages);
  assert.match(s, new RegExp('/Type /Pages /Count ' + pages + ' '));
  assert.match(s, /\/Lang \(he-IL\)/);
  assert.match(s, /\/FontFile2 /);
  // טבלת ה-xref מצביעה בדיוק על תחילת כל אובייקט
  const xref = +s.match(/startxref\n(\d+)\n%%EOF/)[1];
  assert.ok(s.startsWith('xref\n', xref));
  const offs = [...s.slice(xref).matchAll(/(\d{10}) 00000 n /g)].map((m) => +m[1]);
  assert.ok(offs.length > 10);
  offs.forEach((o, i) => assert.ok(s.startsWith(i + 1 + ' 0 obj\n', o), 'אובייקט ' + (i + 1)));
  // הטקסט מצויר בסדר התצוגה: מספר עמוד בכל עמוד, כותרת הטבלה חוזרת בכל עמוד, הכותרת הראשית
  const F1 = KX.parseFont(fonts.regular, 'x'), F2 = KX.parseFont(fonts.bold, 'x');
  const glyphs = (f, t) => '<' + Array.from(KX.visual(t)).map((c) => f.map[c.codePointAt(0)].toString(16).toUpperCase().padStart(4, '0')).join('') + '>';
  const count = (needle) => s.split(needle).length - 1;
  for (let i = 1; i <= pages; i++) assert.equal(count(glyphs(F1, 'עמוד ' + i + ' מתוך ' + pages)), 1, 'מספר עמוד ' + i);
  assert.equal(count(glyphs(F2, 'אישור הגעה')), pages);
  assert.equal(count('/F2 17 Tf'), 1); // כותרת ראשית – בעמוד הראשון בלבד
  assert.equal(count(glyphs(F1, 'הרב ישראל כהן 149')), 1);
  assert.equal(count(glyphs(F1, '050-12345149')), 1);
});

test('PDF: רשימה ריקה, טקסט ארוך ותווים שאין בגופן לא מפילים את הייצוא', () => {
  const empty = KX.pdf({ title: 'ריק', headers: ['א', 'ב'], rows: [], fonts });
  assert.equal(empty.pageCount, 1);
  const long = KX.pdf({ title: 'ארוך', headers: ['הערות', 'שם'], rows: [['מילה '.repeat(4000), '😀 ' + 'x'.repeat(500) + '\nשורה שנייה']], fonts });
  assert.ok(long.pageCount >= 1 && long.length > 1000);
  const wide = KX.pdf({ title: 'רחב', headers: Array.from({ length: 24 }, (_, i) => 'עמודה ' + i), rows: [Array.from({ length: 24 }, (_, i) => 'ערך ' + i)], fonts });
  assert.match(latin1(wide), /\/MediaBox \[0 0 841\.89 595\.28\]/); // הרבה עמודות ← דף לרוחב
  assert.match(latin1(empty), /\/MediaBox \[0 0 595\.28 841\.89\]/);
});

test('build: שם קובץ, סוג וגיליון נוסף', () => {
  const d = { name: 'תזכורות – רבני ערים', headers: ['שם הרב'], rows: [['הרב כהן']], extraSheets: [{ name: 'כל הפרטים', headers: ['שם'], rows: [['הרב כהן']] }] };
  const x = KX.build('xlsx', d, null, DAY);
  assert.equal(x.filename, 'כנס רבנים 85 – תזכורות – רבני ערים – 2026-11-29.xlsx');
  assert.equal(x.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.ok(unzip(x.data)['xl/worksheets/sheet2.xml']);
  const p = KX.build('pdf', d, fonts, DAY);
  assert.equal(p.filename, 'כנס רבנים 85 – תזכורות – רבני ערים – 2026-11-29.pdf');
  assert.equal(p.type, 'application/pdf');
  assert.ok(latin1(p.data).startsWith('%PDF'));
});

test('הכפתורים קיימים בשתי האפליקציות, ומסך המנהל בנוי מהמקור העדכני', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin-src', 'kenes.html'), 'utf8');
  const admin = fs.readFileSync(pub('admin.html'), 'utf8'), staff = fs.readFileSync(pub('index.html'), 'utf8');
  assert.ok(admin.includes(src), 'public/admin.html לא מעודכן – להריץ: node admin-src/build.js');
  for (const html of [src, staff]) {
    assert.match(html, /<script src="export\.js"><\/script>/);
    assert.match(html, /data-exp="xlsx"[^>]*>ייצוא לאקסל</);
    assert.match(html, /data-exp="pdf"[^>]*>ייצוא ל־PDF</);
    assert.match(html, /chooseRows\(/);
  }
  // עמודת ההערות מיוצאת מרשימת הרבנים בשתי האפליקציות (אקסל ו-PDF)
  assert.match(src, /const LIST_COLS=\[.*\["הערות",r=>r\.notes\|\|""\]\];/);
  assert.match(staff, /var LIST_COLS=\[[\s\S]*?\["הערות",function\(r\)\{return r\.notes\|\|""\}\]\];/);
  // כל מסך רשימה מגדיר מה מיוצא ממנו
  assert.equal((src.match(/EXP=\(\)=>/g) || []).length, 5); // רבנים, תזכורות, רכב, חניות, משימות
  assert.equal((staff.match(/EXP=function\(\)/g) || []).length, 4); // רבנים, תזכורות, רכב, חניה
});
