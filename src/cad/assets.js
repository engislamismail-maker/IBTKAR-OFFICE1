// مكتبة بلوكات إسلام (.dwg و .skp): فهرس assets_index.json جوه نفس الفولدر.
// كل قطعة ليها id ومقاسات (مللي)، ونسخة dwg و/أو skp. كريم بيرص القطع دي بس، ما بيرسمش أثاث بإيده.
const fs = require('fs');
const path = require('path');

const INDEX = 'assets_index.json';
const MM_PER_UNIT = { 0: 1, 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };

const slug = (s) => String(s).toLowerCase().replace(/\.(dwg|skp)$/i, '').replace(/[\\/]+/g, '/').replace(/[^a-z0-9؀-ۿ/]+/g, '-').replace(/^-+|-+$/g, '');

function indexPath(dir) { return path.join(dir, INDEX); }
function load(dir) {
  if (!dir) return { dir: '', assets: [] };
  try { const j = JSON.parse(fs.readFileSync(indexPath(dir), 'utf8')); return { dir, assets: j.assets || [], updatedAt: j.updatedAt }; } catch { return { dir, assets: [] }; }
}
function save(dir, assets) {
  const j = { note: 'مكتبة بلوكات مكتب ابتكار. المقاسات بالمللي. تقدر تعدّل name/category/notes/height بإيدك.', updatedAt: new Date().toISOString(), assets };
  fs.writeFileSync(indexPath(dir), JSON.stringify(j, null, 2), 'utf8');
  return j;
}
// { id: asset } للفحص والتوليد
function libMap(dir) { return Object.fromEntries(load(dir).assets.map((a) => [a.id, a])); }

// بيدوّر على الملفات ويضيف الجديد من غير ما يمسح ملاحظات إسلام
function scan(dir) {
  if (!dir || !fs.existsSync(dir)) throw new Error('فولدر المكتبة مش موجود. اختاره من الإعدادات ⚙️.');
  const found = {};
  const walk = (d, depth) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 4 && !e.name.startsWith('.')) walk(f, depth + 1); continue; }
      const ext = path.extname(e.name).toLowerCase().slice(1);
      if (!['dwg', 'skp'].includes(ext) || /~|\.bak$/i.test(e.name)) continue;
      const rel = path.relative(dir, f);
      const id = slug(rel);
      (found[id] = found[id] || { id, name: path.basename(e.name, path.extname(e.name)), category: path.dirname(rel) === '.' ? '' : path.dirname(rel).split(/[\\/]/)[0] })[ext] = { file: f };
    }
  };
  walk(dir, 0);
  const old = Object.fromEntries(load(dir).assets.map((a) => [a.id, a]));
  const assets = Object.values(found).map((a) => {
    const o = old[a.id] || {};
    const keep = (fmt) => (a[fmt] ? { ...(o[fmt]?.file === a[fmt].file ? o[fmt] : {}), file: a[fmt].file } : undefined);
    return { ...o, ...a, name: o.name || a.name, category: o.category || a.category, notes: o.notes || '', dwg: keep('dwg'), skp: keep('skp'), width: o.width, depth: o.depth, height: o.height };
  }).sort((x, y) => x.id.localeCompare(y.id));
  save(dir, assets);
  return assets;
}

// بيحط مقاسات من bbox (مللي). skp أدق لأنه 3D، و dwg بيدي العرض والعمق
function applyBox(a, fmt, min, max, k = 1) {
  const mn = min.map((v) => +(v * k).toFixed(1)); const mx = max.map((v) => +(v * k).toFixed(1));
  a[fmt] = { ...(a[fmt] || {}), min: mn, max: mx, k };
  const w = +(mx[0] - mn[0]).toFixed(1); const d = +(mx[1] - mn[1]).toFixed(1); const h = +(mx[2] - mn[2]).toFixed(1);
  if (fmt === 'skp' || !a.width) { a.width = w; a.depth = d; }
  if (fmt === 'skp' && h > 0) a.height = h;
  a.warn = (a.width < 100 || a.width > 12000 || a.depth < 50 || a.depth > 12000) ? 'المقاس غريب: اتأكد من وحدة الرسم بتاعة البلوك (مللي؟)' : '';
}

// بيقيس اللي ناقص مقاسه بالبرنامج المفتوح
async function measure(dir, { acad, skp }) {
  const assets = load(dir).assets;
  const report = { dwg: 0, skp: 0, errors: [] };
  const needD = assets.filter((a) => a.dwg?.file && !a.dwg.min);
  const needS = assets.filter((a) => a.skp?.file && !a.skp.min);
  if (needD.length) {
    const st = await acad.status();
    if (!st.open) report.errors.push(`${needD.length} بلوك dwg محتاجين الأوتوكاد مفتوح وفيه رسمة (أي رسمة) علشان أقيسهم.`);
    else {
      for (let i = 0; i < needD.length; i += 15) {
        const part = needD.slice(i, i + 15);
        const r = await acad.bboxes(part.map((a) => a.dwg.file));
        if (!r.ok) { report.errors.push(`الأوتوكاد: ${r.error}`); break; }
        const k = MM_PER_UNIT[r.units] || 1;
        r.result.forEach((b, j) => { if (b.ok) { applyBox(part[j], 'dwg', b.min, b.max, k); report.dwg++; } else report.errors.push(`ما عرفتش أقيس ${part[j].name}.dwg`); });
      }
    }
  }
  if (needS.length) {
    const st = await skp.status();
    if (!st.open) report.errors.push(`${needS.length} موديل skp محتاجين السكتش اب مفتوح علشان أقيسهم.`);
    else {
      for (let i = 0; i < needS.length; i += 10) {
        const part = needS.slice(i, i + 10);
        const r = await skp.bbox(part.map((a) => a.skp.file));
        if (!r.ok) { report.errors.push(`السكتش اب: ${r.error}`); break; }
        r.result.forEach((b, j) => { if (b.ok) { applyBox(part[j], 'skp', b.min, b.max, 1); report.skp++; } else report.errors.push(`ما عرفتش أقيس ${part[j].name}.skp`); });
      }
    }
  }
  save(dir, assets);
  return { ...report, assets };
}

function brief(a) {
  return { id: a.id, name: a.name, category: a.category, w: a.width, d: a.depth, h: a.height, dwg: !!a.dwg?.file, skp: !!a.skp?.file, notes: a.notes || undefined, warn: a.warn || undefined };
}

module.exports = { INDEX, load, save, scan, measure, libMap, brief, applyBox, MM_PER_UNIT };
