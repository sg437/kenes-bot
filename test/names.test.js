// בדיקות לעדכון האוטומטי של "שם לתצוגה" מתוך שם פרטי + שם משפחה. הרצה: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { autoName } = require('../public/names.js');

test('שינוי שם פרטי או משפחה מעדכן את שם התצוגה ושומר על התואר הקיים', () => {
  const r = { first: 'בן ציון', last: 'אבא שאול', name: 'הרב בן ציון אבא שאול' };
  assert.equal(autoName(r, 'בנציון', 'אבא שאול'), 'הרב בנציון אבא שאול');
  assert.equal(autoName(r, 'בן ציון', 'כהן'), 'הרב בן ציון כהן');
  assert.equal(autoName({ first: 'משה', last: 'לוי', name: 'הרה"ג משה לוי' }, 'משה', 'הלוי'), 'הרה"ג משה הלוי');
});

test('שם תצוגה בלי תואר נשאר בלי תואר, וסדר משפחה–פרטי נשמר', () => {
  assert.equal(autoName({ first: 'משה', last: 'לוי', name: 'משה לוי' }, 'משה', 'כהן'), 'משה כהן');
  assert.equal(autoName({ first: 'משה', last: 'לוי', name: 'הרב לוי משה' }, 'דוד', 'לוי'), 'הרב לוי דוד');
});

test('רשומה חדשה: השם נבנה תוך כדי מילוי, בפורמט "הרב פרטי משפחה"', () => {
  const r = { first: '', last: '', name: 'רב חדש' };
  assert.equal(autoName(r, 'בן ציון', ''), 'הרב בן ציון');
  assert.equal(autoName({ first: 'בן ציון', last: '', name: 'הרב בן ציון' }, 'בן ציון', 'אבא שאול'), 'הרב בן ציון אבא שאול');
  assert.equal(autoName({ first: '', last: '', name: '' }, 'משה', 'לוי'), 'הרב משה לוי');
  // הרשומה עוד לא התעדכנה מהשרת (שם פרטי נשמר רגע קודם) – עדיין מתקבל השם המלא
  assert.equal(autoName(r, 'בן ציון', 'אבא שאול'), 'הרב בן ציון אבא שאול');
});

test('שם תצוגה שנערך ידנית לא נדרס', () => {
  const r = { first: 'בן ציון', last: 'אבא שאול', name: 'מרן הראשון לציון', ed: { name: 5 } };
  assert.equal(autoName(r, 'בנציון', 'אבא שאול'), null);
  assert.equal(autoName({ first: 'משה', last: 'לוי', name: 'הרב משה לוי שליט"א' }, 'משה', 'כהן'), null);
});

test('רשומה שהיה בה רק שם לתצוגה: מתעדכנת רק כשיש פרטי + משפחה, ולא אם נערכה ידנית', () => {
  const r = { first: '', last: '', name: 'הרב בן ציון אבא שאול' };
  assert.equal(autoName(r, 'בן ציון', ''), null);
  assert.equal(autoName(r, 'בנציון', 'אבא שאול'), 'הרב בנציון אבא שאול');
  assert.equal(autoName({ ...r, ed: { name: 123 } }, 'בנציון', 'אבא שאול'), null);
  assert.equal(autoName({ ...r, ed: { name: 0 } }, 'בנציון', 'אבא שאול'), 'הרב בנציון אבא שאול');
});

test('אין עדכון כשאין שינוי או כשאין ממה להרכיב', () => {
  const r = { first: 'משה', last: 'לוי', name: 'הרב משה לוי' };
  assert.equal(autoName(r, 'משה', 'לוי'), null);
  assert.equal(autoName(r, ' משה ', 'לוי'), null);
  assert.equal(autoName(r, '', ''), null);
  assert.equal(autoName(r, '', 'לוי'), 'הרב לוי');
});
