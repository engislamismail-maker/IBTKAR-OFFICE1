// بيحوّل حاسبة الكميات (tools/boq-source.html) لصفحة جوه البرنامج: البيانات بتتحفظ في البرنامج بدل المتصفح
// node tools/build-boq.js
const fs = require('fs');
const path = require('path');
let s = fs.readFileSync(path.join(__dirname, 'boq-source.html'), 'utf8');
const rep = (a, b) => { if (!s.includes(a)) throw new Error(`missing: ${a.slice(0, 60)}`); s = s.replace(a, b); };
rep("try{store=JSON.parse(localStorage.getItem('ibtkar-qty')||'{}')}catch(e){store={}}", "try{store=(window.boq&&window.boq.load())||{}}catch(e){store={}}");
rep("const save=()=>{try{localStorage.setItem('ibtkar-qty',JSON.stringify(store))}catch(e){}};", "const save=()=>{try{window.boq&&window.boq.save(store)}catch(e){}};");
rep('<header><div class="wrap">', '<div id="boqBar" class="boq-bar"></div>\n<header><div class="wrap">');
const head = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'self' 'unsafe-inline'; img-src 'self' data:">
<link rel="stylesheet" href="shell.css">
`;
s = head + s.replace(/<meta name="claude:viewport-fit-sides"[^>]*>\n?/, '') + '\n<script src="shell.js"></script>\n';
fs.writeFileSync(path.join(__dirname, '..', 'renderer', 'boq', 'calc.html'), s);
console.log('ok', s.length);
