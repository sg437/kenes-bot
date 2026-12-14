/* מצב מנהל באפליקציה העצמאית: מחליף את שירותי Claude (db / user / mcp / downloads)
   בחיבור לסקריפט של הכנס. כל עדכון נכתב ללשונית "עדכוני צוות" ונקלט באפליקציה במחשב. */
window.KENES_PWA = true;
(function () {
  var API = "https://script.google.com/macros/s/AKfycbyd9H3ULleMSZrm03sbM0g-cuwJPQyYT1HN3XaRz6ez8CN6RmF2H2q0_gfdi3qYiS-z/exec";
  var KEY = "kenes_staff_token";
  var tok = null; try { tok = localStorage.getItem(KEY); } catch (e) {}
  if (!tok) { location.replace("./"); return; }
  function api(fn, args) { return fetch(API, { method: "POST", body: JSON.stringify({ fn: fn, args: args }) }).then(function (r) { return r.json(); }); }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  var D = null, ready = null, pending = [], timer = null, inflight = 0;
  var subs = { rabbis: [], tasks: [] }, docSubs = {};
  var rabbis = {}, order = [], tasks = {}, meta = { "meta/event": {}, "meta/lists": null, "meta/staff": { names: [] }, "meta/sync": {} };

  function listKey(r) {
    if (r.listKey) return r.listKey;
    var L = D.lists || {}; for (var k in L) if (L[k] === r.listName) return k;
    return r.listName || "";
  }
  function ingest(d) {
    D = d; window.KENES_CHIEF = !!d.chief; window.KENES_NAME = d.name || "";
    var pend = {}; pending.forEach(function (p) { pend[p[0]] = true; });
    var nr = {}, no = [];
    d.rows.forEach(function (r) {
      if (pend[r.id] && rabbis[r.id]) { nr[r.id] = rabbis[r.id]; no.push(r.id); return; }
      var x = clone(r); x.list = listKey(r); delete x.listKey; delete x.listName; nr[r.id] = x; no.push(r.id);
    });
    order.forEach(function (id) { if (!nr[id] && rabbis[id] && pend[id]) { nr[id] = rabbis[id]; no.push(id); } });
    rabbis = nr; order = no;
    var nt = {}; d.tasks.forEach(function (t) { nt[t.id] = pend["task:" + t.id] && tasks[t.id] ? tasks[t.id] : clone(t); });
    Object.keys(tasks).forEach(function (k) { if (!nt[k] && pend["task:" + k]) nt[k] = tasks[k]; }); tasks = nt;
    if (!pend["meta:event"]) meta["meta/event"] = clone(d.event || {});
    meta["meta/lists"] = d.lists && Object.keys(d.lists).length ? clone(d.lists) : null;
    meta["meta/staff"] = { names: d.staff || [] };
    meta["meta/sync"] = Object.assign({}, d.sync || {}, { spreadsheetId: d.sheetId });
  }
  function snap(name) {
    var docs = name === "rabbis" ? order.map(function (id) { return rabbis[id]; }).filter(Boolean) : Object.keys(tasks).map(function (k) { return tasks[k]; });
    return { metadata: { fromCache: false }, size: docs.length, empty: !docs.length,
      docs: docs.map(function (r) { var c = clone(r); delete c.id; return { id: r.id, exists: true, data: function () { return clone(c); } }; }) };
  }
  function docSnap(path) { var v = meta[path]; return { id: path.split("/")[1], exists: v != null, data: function () { return clone(v) || {}; } }; }
  function emit(name) { (subs[name] || []).forEach(function (f) { try { f(snap(name)); } catch (e) { console.error(e); } }); }
  function emitDoc(path) { (docSubs[path] || []).forEach(function (f) { try { f(docSnap(path)); } catch (e) { console.error(e); } }); }
  function emitAll() { emit("rabbis"); emit("tasks"); Object.keys(docSubs).forEach(emitDoc); }

  function load() {
    return api("adminData", [tok]).then(function (d) {
      if (!d.ok) { if (d.expired || d.notAdmin) location.replace("./?staff=1"); return; }
      if (inflight || pending.length) return; ingest(d); emitAll();
    });
  }
  ready = load();
  setInterval(function () { if (!document.hidden) load().catch(function () {}); }, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load().catch(function () {}); });

  function flatten(o, pre, out) {
    Object.keys(o).forEach(function (k) {
      var v = o[k], p = pre ? pre + "." + k : k;
      if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length) flatten(v, p, out); else out.push([p, v]);
    });
    return out;
  }
  function setPath(o, path, v) { var k = path.split("."), t = o; for (var i = 0; i < k.length - 1; i++) { if (!t[k[i]] || typeof t[k[i]] !== "object") t[k[i]] = {}; t = t[k[i]]; } t[k[k.length - 1]] = v; }
  function queue(items) {
    pending = pending.concat(items); clearTimeout(timer);
    return new Promise(function (res, rej) { (queue.waiters = queue.waiters || []).push([res, rej]); timer = setTimeout(flush, 250); });
  }
  function flush() {
    var batch = pending, waiters = queue.waiters || []; queue.waiters = [];
    if (!batch.length) { waiters.forEach(function (w) { w[0](); }); return; }
    inflight++;
    api("saveMany", [tok, batch]).then(function (x) {
      inflight--; pending = pending.slice(batch.length);
      if (x.expired || x.notAdmin) { location.replace("./?staff=1"); return; }
      if (!x.ok) { waiters.forEach(function (w) { w[1]({ code: "unavailable", message: x.msg }); }); load(); return; }
      waiters.forEach(function (w) { w[0](); });
    }).catch(function () { inflight--; pending = pending.slice(batch.length); waiters.forEach(function (w) { w[1]({ code: "unavailable" }); }); });
  }

  function colRef(name) {
    return {
      onSnapshot: function (f) { subs[name].push(f); ready.then(function () { if (D) f(snap(name)); }); return function () {}; },
      doc: function (id) {
        var key = name === "tasks" ? "task:" + id : id, store = name === "tasks" ? tasks : rabbis;
        return {
          get: function () { var r = store[id]; return Promise.resolve({ id: id, exists: !!r, data: function () { return clone(r); } }); },
          set: function (obj) { var r = clone(obj); r.id = id; if (!store[id] && name === "rabbis") order.push(id); store[id] = r; emit(name);
            var v = clone(obj); delete v.updatedAt; delete v.updatedBy; return queue([[key, "*", v]]); },
          update: function (patch) { var r = store[id]; if (!r) return Promise.reject({ code: "not_found" });
            var items = flatten(clone(patch), "", []); items.forEach(function (p) { setPath(r, p[0], p[1]); }); emit(name);
            return queue(items.filter(function (p) { return p[0] !== "updatedAt" && p[0] !== "updatedBy"; }).map(function (p) { return [key, p[0], p[1]]; })); },
          delete: function () {
            if (name === "rabbis") { var r = rabbis[id]; if (r) { r.deleted = true; emit(name); } return queue([[id, "deleted", true]]); }
            delete tasks[id]; emit(name); return queue([[key, "*", null]]); }
        };
      }
    };
  }
  function docRef(path) {
    return {
      onSnapshot: function (f) { (docSubs[path] = docSubs[path] || []).push(f); ready.then(function () { if (D) f(docSnap(path)); }); return function () {}; },
      get: function () { return Promise.resolve(docSnap(path)); },
      set: function (obj) { meta[path] = clone(obj); emitDoc(path); return path === "meta/event" ? queue([["meta:event", "*", clone(obj)]]) : Promise.resolve(); },
      update: function (patch) { meta[path] = Object.assign({}, meta[path] || {}, clone(patch)); emitDoc(path);
        return path === "meta/event" ? queue(flatten(clone(patch), "", []).map(function (p) { return ["meta:event", p[0], p[1]]; })) : Promise.resolve(); }
    };
  }
  var db = { collection: colRef, doc: docRef };
  var user = {
    id: function () { return ready.then(function () { return D ? D.name : ""; }); },
    me: function () { return ready.then(function () { return { id: D ? D.name : "", name: D ? D.name : "" }; }); },
    can: function () { return Promise.resolve(true); }, canEdit: function () { return Promise.resolve(true); },
    isOwner: function () { return Promise.resolve(true); }, profiles: function () { return Promise.resolve({}); }
  };
  var mcp = {
    callTool: function (server, tool, args) {
      return api("sheetProxy", [tok, tool, args]).then(function (r) {
        if (r.expired) { location.replace("./"); throw { code: "unavailable" }; }
        if (!r.ok) throw { code: "tool_error", message: r.msg || "" };
        return { payload: r.result };
      });
    }
  };
  var downloads = {
    save: function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data]);
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = o.filename || "export";
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      return Promise.resolve();
    }
  };
  var caps = { db: db, user: user, mcp: mcp, downloads: downloads };
  window.claude = { use: function (n) { return Promise.resolve(caps[n] || null); } };
  window.KENES_LOGOUT = function () { api("logout", [tok]); try { localStorage.removeItem(KEY); } catch (e) {} location.replace("./"); };
})();
