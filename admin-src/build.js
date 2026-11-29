// בונה את public/admin.html (מסך המנהל העצמאי) מתוך אותו קוד של האפליקציה במחשב.
// הרצה: node admin-src/build.js
const fs = require('fs'), path = require('path');
const dir = __dirname, pub = path.join(dir, '..', 'public');
const app = fs.readFileSync(path.join(dir, 'kenes.html'), 'utf8');
fs.copyFileSync(path.join(dir, 'shim.js'), path.join(pub, 'admin-shim.js'));
const bar = `
<div id="pwaBar" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;max-width:1180px;margin:8px auto 0;padding:0 16px">
  <a class="btn small" href="./?staff=1" style="text-decoration:none;color:inherit">תצוגת צוות</a>
  <button class="btn small" id="pwaInstall" style="display:none">📲 התקנה כאפליקציה</button>
  <button class="btn small" id="pwaOut">יציאה</button>
</div>`;
const tail = `
<script>
(function(){
  document.getElementById("pwaOut").onclick=function(){if(confirm("לצאת מהחשבון במכשיר הזה?"))KENES_LOGOUT()};
  var defer=null,ib=document.getElementById("pwaInstall");
  window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();defer=e;ib.style.display=""});
  ib.onclick=function(){if(defer){defer.prompt();defer=null;ib.style.display="none"}};
  if(window.matchMedia&&matchMedia("(display-mode: standalone)").matches)ib.style.display="none";
  if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(function(){});
})();
</script>`;
const html = `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#4f2a52">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0}</style>
<script src="admin-shim.js"></script>
</head><body>${bar}
${app}
${tail}
</body></html>
`;
fs.writeFileSync(path.join(pub, 'admin.html'), html);
console.log('public/admin.html', html.length, 'bytes');
