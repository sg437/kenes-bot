/* "שם לתצוגה" שמתעדכן לבד מתוך שם פרטי + שם משפחה – משותף לאפליקציית הצוות ולמסך המנהל (טלפון ומחשב).
   הפורמט כמו בנתונים הקיימים: התואר שכבר יש בשם (הרב / הרה"ג / ר' / האדמו"ר) נשמר, ואחריו שם פרטי ושם משפחה.
   שם לתצוגה שנערך ידנית (כלומר לא תואם לשם הפרטי + המשפחה שהיו ברשומה) – לא נדרס.
   רץ גם ב-Node (לבדיקות: npm test). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KenesNames = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var TITLE = /^(הרב|ר['׳’]|הרה["״]ג|האדמו["״]ר)\s+/;
  var DEFAULT_TITLE = "הרב", PLACEHOLDER = "רב חדש";

  function trim(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }
  /* השוואת שמות בלי תואר, ניקוד, גרשיים, מקפים ורווחים */
  function key(s) { return trim(s).replace(TITLE, "").replace(/[֑-ׇ"״'׳’\-\s.]/g, ""); }
  function compose(title, a, b) { return [title, a, b].map(trim).filter(Boolean).join(" "); }

  /* rec – הרשומה כפי שהיא שמורה (לפני השינוי); first / last – הערכים החדשים.
     מחזיר את שם התצוגה החדש, או null כשאין מה לעדכן (אין שינוי, השם נערך ידנית, או שאין ממה להרכיב). */
  function autoName(rec, first, last) {
    rec = rec || {};
    var name = trim(rec.name), of = trim(rec.first), ol = trim(rec.last), nf = trim(first), nl = trim(last);
    if (!nf && !nl) return null;
    var m = TITLE.exec(name), title = m ? m[1] : "", body = key(name), out;
    if (!body || name === PLACEHOLDER) out = compose(DEFAULT_TITLE, nf, nl);
    else if (of || ol) {
      if (body === key(of + ol)) out = compose(title, nf, nl);
      else if (body === key(ol + of)) out = compose(title, nl, nf);
      else return null; // נערך ידנית – השם לא נגזר מהשם הפרטי והמשפחה
    } else {
      /* עד עכשיו היה רק שם לתצוגה: מחליפים אותו רק כשיש כבר גם פרטי וגם משפחה, ורק אם לא נערך ידנית באפליקציה (ed) */
      if (rec.ed && rec.ed.name) return null;
      if (!nf || !nl) return null;
      out = compose(title, nf, nl);
    }
    return out && out !== name ? out : null;
  }

  return { autoName: autoName, key: key, TITLE: TITLE, DEFAULT_TITLE: DEFAULT_TITLE, PLACEHOLDER: PLACEHOLDER };
});
