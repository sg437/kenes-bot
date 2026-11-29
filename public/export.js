/* ייצוא רשימות לאקסל (xlsx) ול-PDF – משותף לאפליקציית הצוות ולמסך המנהל.
   בלי ספריות חיצוניות: הקובץ בונה בעצמו xlsx אמיתי (zip + XML) ו-PDF עם גופן עברי מוטמע (Assistant),
   כולל סידור ימין-לשמאל של עברית עם מספרים ואנגלית. רץ גם ב-Node (לבדיקות: npm test). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KenesExport = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- כללי ---------- */
  var enc = new TextEncoder();
  function str(v) { return v == null ? "" : v === true ? "כן" : v === false ? "" : String(v); }
  function pad2(n) { return String(n).padStart(2, "0"); }
  function isoDate(d) { d = d || new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function heDate(d) { d = d || new Date(); return d.getDate() + "." + (d.getMonth() + 1) + "." + d.getFullYear(); }
  function concat(parts) {
    var n = 0, i; for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n), o = 0; for (i = 0; i < parts.length; i++) { out.set(parts[i], o); o += parts[i].length; }
    return out;
  }

  /* מה מייצאים: אם סומנו שורות – רק המסומנות (גם אם הסינון הנוכחי מסתיר אותן); אחרת – הרשימה כפי שהיא מסוננת כעת.
     filtered – השורות שמוצגות לפי הסינון; all – כל השורות; picked – מזהי השורות שסומנו (Set / מערך / אובייקט). */
  function chooseRows(filtered, all, picked) {
    var has = function () { return false; };
    if (picked) {
      if (typeof picked.has === "function") has = function (id) { return picked.has(id); };
      else if (Array.isArray(picked)) has = function (id) { return picked.indexOf(id) >= 0; };
      else has = function (id) { return !!picked[id]; };
    }
    var marked = (all || []).filter(function (r) { return has(r.id); });
    return marked.length ? { rows: marked, picked: true } : { rows: (filtered || []).slice(), picked: false };
  }

  /* שם קובץ: שם הרשימה + תאריך, בלי תווים שאסורים בשמות קבצים */
  function fileName(listName, ext, date) {
    var base = str(listName).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90).trim() || "רשימה";
    return base + " – " + isoDate(date) + "." + ext;
  }

  /* ---------- zip (בלי דחיסה) ---------- */
  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files, date) {
    date = date || new Date();
    var dt = ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    var tm = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    var parts = [], central = [], off = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = f.data, crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, tm, true); h.setUint16(12, dt, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, tm, true); c.setUint16(14, dt, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    });
    var cd = concat(central), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cd.length, true); e.setUint32(16, off, true);
    return concat(parts.concat([cd, new Uint8Array(e.buffer)]));
  }

  /* ---------- xlsx ---------- */
  function xml(v) {
    return str(v).replace(/[^\u0009\u000a\u000d -\ud7ff\ue000-\ufffd]/g, function (c) {
      /* תווים שאסורים ב-XML נמחקים; זוגות (אימוג'י) נשארים */
      return /[\ud800-\udfff]/.test(c) ? c : "";
    }).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function colName(i) { var s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; }
  function sheetNames(sheets) {
    var seen = {};
    return sheets.map(function (s, i) {
      var n = str(s.name).replace(/[\[\]:*?\/\\]/g, " ").replace(/\s+/g, " ").trim().replace(/^'+|'+$/g, "").slice(0, 31).trim() || "גיליון " + (i + 1);
      for (var k = 2, b = n; seen[n.toLowerCase()]; k++) n = b.slice(0, 28) + " " + k;
      seen[n.toLowerCase()] = 1; return n;
    });
  }
  function sheetXml(s, first) {
    var headers = s.headers || [], rows = s.rows || [], nc = headers.length, widths = [];
    var cell = function (v, r, c, style) {
      if (c >= nc) return "";
      var ref = colName(c) + r, st = style ? ' s="' + style + '"' : "";
      if (typeof v === "number" && isFinite(v)) { widths[c] = Math.max(widths[c] || 0, String(v).length); return '<c r="' + ref + '"' + st + "><v>" + v + "</v></c>"; }
      var t = str(v); if (!t) return style ? '<c r="' + ref + '"' + st + "/>" : "";
      widths[c] = Math.max(widths[c] || 0, t.split("\n").reduce(function (m, l) { return Math.max(m, l.length); }, 0));
      return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t xml:space="preserve">' + xml(t) + "</t></is></c>";
    };
    var body = '<row r="1">' + headers.map(function (h, c) { return cell(h, 1, c, 1); }).join("") + "</row>" +
      rows.map(function (row, i) { return '<row r="' + (i + 2) + '">' + row.map(function (v, c) { return cell(v, i + 2, c, 0); }).join("") + "</row>"; }).join("");
    var cols = headers.map(function (h, c) { var w = Math.min(Math.max((widths[c] || 0) + 3, 9), 60); return '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + w + '" customWidth="1"/>'; }).join("");
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<dimension ref="A1:' + colName(Math.max(nc, 1) - 1) + (rows.length + 1) + '"/>' +
      '<sheetViews><sheetView rightToLeft="1"' + (first ? ' tabSelected="1"' : "") + ' workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' + (cols ? "<cols>" + cols + "</cols>" : "") +
      "<sheetData>" + body + "</sheetData></worksheet>";
  }
  /* o.sheets = [{name, headers:[..], rows:[[..],..]}] ← Uint8Array של קובץ xlsx */
  function xlsx(o) {
    var sheets = o.sheets, names = sheetNames(sheets), head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    var M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", RR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PR = "http://schemas.openxmlformats.org/package/2006/relationships";
    var files = [
      ["[Content_Types].xml", head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("") + "</Types>"],
      ["_rels/.rels", head + '<Relationships xmlns="' + PR + '"><Relationship Id="rId1" Type="' + RR + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ["xl/workbook.xml", head + '<workbook xmlns="' + M + '" xmlns:r="' + RR + '"><bookViews><workbookView/></bookViews><sheets>' +
        names.map(function (n, i) { return '<sheet name="' + xml(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + "</sheets></workbook>"],
      ["xl/_rels/workbook.xml.rels", head + '<Relationships xmlns="' + PR + '">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + RR + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("") +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + RR + '/styles" Target="styles.xml"/></Relationships>'],
      ["xl/styles.xml", head + '<styleSheet xmlns="' + M + '"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0E4EF"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>']
    ].concat(sheets.map(function (s, i) { return ["xl/worksheets/sheet" + (i + 1) + ".xml", sheetXml(s, i === 0)]; }));
    return zip(files.map(function (f) { return { name: f[0], data: enc.encode(f[1]) }; }), o.date);
  }

  /* ---------- סידור ימין-לשמאל (גרסה מצומצמת של אלגוריתם ה-bidi, כשכיוון הבסיס הוא ימין-לשמאל) ---------- */
  var MIRROR = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«" };
  function bidiType(c) {
    var p = c.codePointAt(0);
    if (p >= 0x30 && p <= 0x39) return "EN";
    if ((p >= 0x590 && p <= 0x8ff) || (p >= 0xfb1d && p <= 0xfdff) || (p >= 0xfe70 && p <= 0xfeff)) return "R";
    if ((p >= 0x41 && p <= 0x5a) || (p >= 0x61 && p <= 0x7a) || (p >= 0xc0 && p <= 0x52f && p !== 0xd7 && p !== 0xf7)) return "L";
    if (c === "+" || c === "-") return "ES";
    if (c === "," || c === "." || c === ":" || c === "/") return "CS";
    if (c === "#" || c === "$" || c === "%" || c === "₪" || c === "€" || c === "£" || c === "°") return "ET";
    return "ON";
  }
  /* מקבל טקסט בסדר ההקלדה ומחזיר אותו בסדר התצוגה (משמאל לימין), לציור ב-PDF */
  function visual(text) {
    var ch = Array.from(str(text).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")), n = ch.length, t = ch.map(bidiType), i, j;
    for (i = 1; i < n - 1; i++) if ((t[i] === "ES" || t[i] === "CS") && t[i - 1] === "EN" && t[i + 1] === "EN") t[i] = "EN";
    for (i = 1; i < n; i++) if (t[i] === "ET" && t[i - 1] === "EN") t[i] = "EN";
    for (i = n - 2; i >= 0; i--) if (t[i] === "ET" && t[i + 1] === "EN") t[i] = "EN";
    var strong = "R";
    for (i = 0; i < n; i++) {
      if (t[i] === "ES" || t[i] === "ET" || t[i] === "CS") t[i] = "ON";
      else if (t[i] === "L" || t[i] === "R") strong = t[i];
      else if (t[i] === "EN" && strong === "L") t[i] = "L";
    }
    var side = function (k) { return k < 0 || k >= n || t[k] !== "L" ? "R" : "L"; };
    for (i = 0; i < n; i = j) {
      j = i + 1; if (t[i] !== "ON") continue;
      while (j < n && t[j] === "ON") j++;
      var d = side(i - 1) === "L" && side(j) === "L" ? "L" : "R";
      for (var k = i; k < j; k++) t[k] = d;
    }
    var out = [];
    for (i = n - 1; i >= 0; i--) {
      if (t[i] === "R") { out.push(MIRROR[ch[i]] || ch[i]); continue; }
      for (j = i; j > 0 && t[j - 1] !== "R";) j--;
      for (var m = j; m <= i; m++) out.push(ch[m]);
      i = j;
    }
    return out.join("");
  }

  /* ---------- קריאת גופן TrueType ---------- */
  function parseFont(bytes, name) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tb = {}, i;
    for (i = 0; i < dv.getUint16(4); i++) {
      var o = 12 + i * 16;
      tb[String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3))] = dv.getUint32(o + 8);
    }
    ["head", "hhea", "hmtx", "maxp", "cmap"].forEach(function (k) { if (tb[k] == null) throw new Error("font: missing table " + k); });
    var f = { name: name, bytes: bytes, upm: dv.getUint16(tb.head + 18), used: {} };
    f.bbox = [36, 38, 40, 42].map(function (x) { return dv.getInt16(tb.head + x); });
    f.ascent = dv.getInt16(tb.hhea + 4); f.descent = dv.getInt16(tb.hhea + 6);
    var nh = dv.getUint16(tb.hhea + 34), ng = dv.getUint16(tb.maxp + 4);
    f.adv = new Uint16Array(ng);
    for (i = 0; i < ng; i++) f.adv[i] = dv.getUint16(tb.hmtx + 4 * Math.min(i, nh - 1));
    var sub = 0, nt = dv.getUint16(tb.cmap + 2);
    for (i = 0; i < nt; i++) {
      var e = tb.cmap + 4 + i * 8, pl = dv.getUint16(e), so = tb.cmap + dv.getUint32(e + 4);
      if ((pl === 3 || pl === 0) && dv.getUint16(so) === 4 && (!sub || pl === 3)) sub = so;
    }
    if (!sub) throw new Error("font: no unicode cmap");
    f.map = {};
    var sc = dv.getUint16(sub + 6) / 2, endO = sub + 14, startO = endO + 2 + sc * 2, deltaO = startO + sc * 2, rangeO = deltaO + sc * 2;
    for (i = 0; i < sc; i++) {
      var end = dv.getUint16(endO + i * 2), start = dv.getUint16(startO + i * 2), delta = dv.getUint16(deltaO + i * 2), ro = dv.getUint16(rangeO + i * 2);
      for (var c = start; c <= end && c < 0xffff; c++) {
        var g = ro ? dv.getUint16(rangeO + i * 2 + ro + (c - start) * 2) : c;
        if (ro && !g) continue;
        g = (g + delta) & 0xffff; if (g && g < ng) f.map[c] = g;
      }
    }
    return f;
  }
  function gid(f, cp) {
    var g = f.map[cp];
    if (g == null) g = cp === 0xa0 || cp === 0x09 ? f.map[0x20] : f.map[0x3f] || 0; /* תו שאין בגופן ← ? */
    return g || 0;
  }
  function textWidth(f, s, size) { var w = 0; for (var c of s) w += f.adv[gid(f, c.codePointAt(0))]; return w * size / f.upm; }
  /* שבירת טקסט לשורות לפי רוחב (בסדר ההקלדה – הסידור לתצוגה נעשה לכל שורה בנפרד) */
  function wrap(f, text, size, maxW) {
    var lines = [];
    str(text).replace(/\r/g, "").split("\n").forEach(function (par) {
      var cur = "";
      par.split(/[ \t ]+/).filter(Boolean).forEach(function (word) {
        var tryLine = cur ? cur + " " + word : word;
        if (textWidth(f, tryLine, size) <= maxW) { cur = tryLine; return; }
        if (cur) { lines.push(cur); cur = ""; }
        while (textWidth(f, word, size) > maxW) { /* מילה ארוכה מהעמודה – נשברת באמצע */
          var cs = Array.from(word), k = 1;
          while (k < cs.length && textWidth(f, cs.slice(0, k + 1).join(""), size) <= maxW) k++;
          lines.push(cs.slice(0, k).join("")); word = cs.slice(k).join("");
        }
        cur = word;
      });
      if (cur) lines.push(cur);
    });
    return lines.length ? lines : [""];
  }

  /* ---------- PDF ---------- */
  function num(x) { return String(Math.round(x * 100) / 100); }
  function hex4(n) { return ("000" + n.toString(16)).slice(-4).toUpperCase(); }
  /* o = {title, subtitle, headers:[..], rows:[[..],..], fonts:{regular:Uint8Array, bold:Uint8Array}, landscape?, date?}
     ← Uint8Array של קובץ PDF: כותרת (שם הרשימה + תאריך), טבלה מימין לשמאל, מספרי עמודים. */
  function pdf(o) {
    var F1 = parseFont(o.fonts.regular, "Assistant-Regular"), F2 = parseFont(o.fonts.bold, "Assistant-Bold");
    F1.tag = "F1"; F2.tag = "F2";
    var headers = (o.headers || []).map(str), nc = headers.length, rows = (o.rows || []).map(function (r) { return headers.map(function (h, c) { return str(r[c]); }); });
    var date = o.date || new Date(), land = o.landscape != null ? !!o.landscape : nc > 6;
    var PW = land ? 841.89 : 595.28, PH = land ? 595.28 : 841.89, MX = 36, MT = 40, MB = 44;
    var FS = 9, LH = 12, PADX = 5, PADY = 4, availW = PW - 2 * MX;

    /* רוחב עמודות: לפי התוכן, עם תקרה לעמודה בודדת, ומתיחה/כיווץ לרוחב הדף */
    var cap = Math.max(availW * 0.3, availW / Math.max(nc, 1)), nat = headers.map(function (h, c) {
      var w = textWidth(F2, h, FS);
      rows.forEach(function (r) { r[c].split("\n").forEach(function (l) { w = Math.max(w, textWidth(F1, l, FS)); }); });
      return Math.min(w + 2 * PADX + 1, cap);
    });
    var sum = nat.reduce(function (a, b) { return a + b; }, 0) || 1;
    var colW = nat.map(function (w) { return Math.max(w * availW / sum, Math.min(34, availW / Math.max(nc, 1))); });
    var s2 = colW.reduce(function (a, b) { return a + b; }, 0) || 1; colW = colW.map(function (w) { return w * availW / s2; });

    var pages = [], ops = null, y = 0;
    var text = function (f, size, s, xRight, yBase, gray) {
      var v = visual(s), h = "", w = 0;
      for (var c of v) { var g = gid(f, c.codePointAt(0)); f.used[g] = c.codePointAt(0); h += hex4(g); w += f.adv[g]; }
      if (!h) return;
      ops.push("BT /" + f.tag + " " + size + " Tf " + (gray != null ? gray + " g " : "0 g ") + num(xRight - w * size / f.upm) + " " + num(yBase) + " Td <" + h + "> Tj ET");
    };
    var rowLines = function (cells, f) { return cells.map(function (t, c) { return wrap(f, t, FS, colW[c] - 2 * PADX); }); };
    var maxLines = Math.max(Math.floor((PH - MT - MB - 60) / LH) - 3, 3);
    var drawRow = function (lines, f, head) {
      var n = lines.reduce(function (m, l) { return Math.max(m, l.length); }, 1), h = n * LH + 2 * PADY;
      if (head) ops.push("0.94 0.9 0.94 rg " + num(MX) + " " + num(y - h) + " " + num(availW) + " " + num(h) + " re f");
      var xr = PW - MX;
      lines.forEach(function (ls, c) {
        ls.forEach(function (l, i) { text(f, FS, l, xr - PADX, y - PADY - FS * 0.95 - i * LH); });
        xr -= colW[c];
      });
      y -= h;
      ops.push((head ? "0.55" : "0.82") + " G 0.5 w " + num(MX) + " " + num(y) + " m " + num(PW - MX) + " " + num(y) + " l S");
    };
    var headLines = rowLines(headers, F2);
    var newPage = function () {
      ops = []; pages.push(ops); y = PH - MT;
      if (pages.length === 1) {
        text(F2, 17, o.title || "", PW - MX, y - 14); y -= 24;
        if (o.subtitle) wrap(F1, o.subtitle, 10, availW).forEach(function (l) { text(F1, 10, l, PW - MX, y - 9, 0.35); y -= 14; });
        y -= 8;
      }
      if (nc) drawRow(headLines, F2, true);
    };
    newPage();
    rows.forEach(function (r) {
      var lines = rowLines(r, F1).map(function (l) { if (l.length > maxLines) { l = l.slice(0, maxLines); l[maxLines - 1] += "…"; } return l; });
      var h = lines.reduce(function (m, l) { return Math.max(m, l.length); }, 1) * LH + 2 * PADY;
      if (y - h < MB) newPage();
      drawRow(lines, F1, false);
    });
    if (!rows.length) text(F1, 10, o.empty || "אין רשומות", PW - MX - PADX, y - 16, 0.35);
    pages.forEach(function (p, i) { /* כותרת תחתונה: מספר עמוד, שם הרשימה, תאריך */
      ops = p;
      var label = "עמוד " + (i + 1) + " מתוך " + pages.length;
      text(F1, 8, label, PW / 2 + textWidth(F1, label, 8) / 2, 24, 0.35);
      text(F1, 8, o.title || "", PW - MX, 24, 0.35);
      var ds = heDate(date); text(F1, 8, ds, MX + textWidth(F1, ds, 8), 24, 0.35);
    });

    /* בניית הקובץ */
    var objs = [], add = function (body, stream) { objs.push({ body: body, stream: stream }); return objs.length; };
    var ascii = function (s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };
    var utf16 = function (s) { var h = "FEFF"; for (var i = 0; i < s.length; i++) h += hex4(s.charCodeAt(i)); return "<" + h + ">"; };
    add(null); add(null); /* 1 = קטלוג, 2 = עץ העמודים – מתמלאים בסוף */
    var fontRef = {};
    [F1, F2].forEach(function (f) {
      var k = 1000 / f.upm, gids = Object.keys(f.used).map(Number).sort(function (a, b) { return a - b; });
      var file = add("<< /Length " + f.bytes.length + " /Length1 " + f.bytes.length + " >>", f.bytes);
      var desc = add("<< /Type /FontDescriptor /FontName /" + f.name + " /Flags 4 /FontBBox [" + f.bbox.map(function (v) { return Math.round(v * k); }).join(" ") + "] /ItalicAngle 0 /Ascent " + Math.round(f.ascent * k) +
        " /Descent " + Math.round(f.descent * k) + " /CapHeight " + Math.round(f.ascent * k * 0.7) + " /StemV " + (f === F2 ? 120 : 80) + " /FontFile2 " + file + " 0 R >>");
      var cid = add("<< /Type /Font /Subtype /CIDFontType2 /BaseFont /" + f.name + " /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor " + desc + " 0 R /DW 500 /W [" +
        gids.map(function (g) { return g + " [" + Math.round(f.adv[g] * k) + "]"; }).join(" ") + "] /CIDToGIDMap /Identity >>");
      var cm = "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
      for (var i = 0; i < gids.length; i += 100) {
        var part = gids.slice(i, i + 100);
        cm += part.length + " beginbfchar\n" + part.map(function (g) { return "<" + hex4(g) + "> <" + hex4(f.used[g]) + ">"; }).join("\n") + "\nendbfchar\n";
      }
      cm += "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
      var tu = add("<< /Length " + cm.length + " >>", ascii(cm));
      fontRef[f.tag] = add("<< /Type /Font /Subtype /Type0 /BaseFont /" + f.name + " /Encoding /Identity-H /DescendantFonts [" + cid + " 0 R] /ToUnicode " + tu + " 0 R >>");
    });
    var kids = pages.map(function (p) {
      var data = ascii(p.join("\n")), c = add("<< /Length " + data.length + " >>", data);
      return add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + num(PW) + " " + num(PH) + "] /Resources << /Font << /F1 " + fontRef.F1 + " 0 R /F2 " + fontRef.F2 + " 0 R >> >> /Contents " + c + " 0 R >>");
    });
    objs[0].body = "<< /Type /Catalog /Pages 2 0 R /Lang (he-IL) /ViewerPreferences << /Direction /R2L /DisplayDocTitle true >> >>";
    objs[1].body = "<< /Type /Pages /Count " + kids.length + " /Kids [" + kids.map(function (k) { return k + " 0 R"; }).join(" ") + "] >>";
    var info = add("<< /Title " + utf16(str(o.title)) + " /Producer (kenes-export) /CreationDate (D:" + isoDate(date).replace(/-/g, "") + pad2(date.getHours()) + pad2(date.getMinutes()) + pad2(date.getSeconds()) + ") >>");
    var parts = [new Uint8Array([37, 80, 68, 70, 45, 49, 46, 53, 10, 37, 226, 227, 207, 211, 10])], off = parts[0].length, offs = [];
    var put = function (b) { parts.push(b); off += b.length; };
    objs.forEach(function (ob, i) {
      offs.push(off);
      put(ascii((i + 1) + " 0 obj\n" + ob.body + "\n"));
      if (ob.stream) { put(ascii("stream\n")); put(ob.stream); put(ascii("\nendstream\n")); }
      put(ascii("endobj\n"));
    });
    var xref = off;
    put(ascii("xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map(function (v) { return ("000000000" + v).slice(-10) + " 00000 n \n"; }).join("") +
      "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R /Info " + info + " 0 R >>\nstartxref\n" + xref + "\n%%EOF\n"));
    var out = concat(parts); out.pageCount = pages.length;
    return out;
  }

  /* ---------- דפדפן: טעינת הגופן והורדת הקובץ ---------- */
  var fontsP = null;
  function loadFonts(base) {
    if (fontsP) return fontsP;
    var get = function (n) { return fetch((base || "fonts/") + n).then(function (r) { if (!r.ok) throw new Error("font " + r.status); return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); }); };
    fontsP = Promise.all([get("Assistant-Regular.ttf"), get("Assistant-Bold.ttf")]).then(function (a) { return { regular: a[0], bold: a[1] }; });
    fontsP.catch(function () { fontsP = null; });
    return fontsP;
  }
  var MIME = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };
  function download(filename, bytes, kind) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: MIME[kind] || "application/octet-stream" })); a.download = filename;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  /* d = {name (שם הרשימה), headers, rows, extraSheets?, note?, picked?} ← {filename, data, type} מוכן להורדה */
  function build(kind, d, fonts, date) {
    date = date || new Date();
    var title = "כנס הרבנים 85 · " + d.name, data;
    if (kind === "xlsx") data = xlsx({ sheets: [{ name: d.name, headers: d.headers, rows: d.rows }].concat(d.extraSheets || []), date: date });
    else data = pdf({ title: title, subtitle: [heDate(date), d.rows.length + " רשומות", d.note].filter(Boolean).join(" · "), headers: d.headers, rows: d.rows, fonts: fonts, date: date });
    return { filename: fileName("כנס רבנים 85 – " + d.name, kind, date), data: data, type: MIME[kind] };
  }

  return { chooseRows: chooseRows, fileName: fileName, isoDate: isoDate, heDate: heDate, xlsx: xlsx, pdf: pdf, visual: visual, wrap: wrap,
    parseFont: parseFont, textWidth: textWidth, zip: zip, crc32: crc32, loadFonts: loadFonts, download: download, build: build, MIME: MIME };
});
