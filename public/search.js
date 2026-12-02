/* חיפוש ברשימת הרבנים – משותף לאפליקציית הצוות ולמסך המנהל, כדי ששני המסכים יחזירו תמיד אותן תוצאות.
   מחפשים בכל הפרטים של הרב (כולל הערות, איש קשר, מייל וכתובת), בלי הבדל בין אותיות גדולות לקטנות,
   כל מילה בנפרד, ומספר טלפון נמצא גם אם הוקלד בלי מקפים או עם מקפים אחרים. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KenesSearch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var TEXT = ["name", "first", "last", "city", "area", "contact", "email", "address", "notes", "teamNote", "owner"];
  var PHONES = ["phone", "phone2", "contactPhone"];
  function s(v) { return v == null ? "" : String(v); }
  /* r – הרשומה; extra – טקסטים נוספים לחיפוש (שם הרשימה, שם האחראי כפי שהוא מוצג) */
  function haystack(r, extra) {
    var parts = TEXT.map(function (k) { return s(r[k]); }).concat(PHONES.map(function (k) { return s(r[k]); }), (extra || []).map(s));
    return { text: parts.join(" ").toLowerCase(), digits: PHONES.map(function (k) { return s(r[k]).replace(/\D/g, ""); }).join(" ") };
  }
  function match(q, r, extra) {
    var words = s(q).trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    var h = haystack(r, extra);
    return words.every(function (w) {
      if (h.text.indexOf(w) >= 0) return true;
      var d = w.replace(/\D/g, "");
      return d.length >= 3 && /^[\d\s\-+().]+$/.test(w) && h.digits.indexOf(d) >= 0;
    });
  }
  return { match: match, TEXT: TEXT, PHONES: PHONES };
});
