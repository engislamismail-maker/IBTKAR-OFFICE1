// بلان ثابت (JSON) → رسم محسوب في الأوتوكاد والسكتش اب. كريم ما بيكتبش كود رسم بإيده:
// بيكتب البلان بس، والكود هنا هو اللي بيحوّله لـ AutoLISP و Ruby و DXF وصورة معاينة.
// الوحدات كلها مللي. x يمين، y فوق. الزوايا بالدرجات عكس عقارب الساعة.
const zlib = require('zlib');

const PLAN_SCHEMA = {
  type: 'object',
  required: ['walls'],
  properties: {
    name: { type: 'string', description: 'Short plan name' },
    wall_height: { type: 'number', description: 'Default wall height in mm (e.g. 3000)' },
    walls: {
      type: 'array',
      description: 'Wall center-lines. Exact coordinates in mm.',
      items: {
        type: 'object', required: ['id', 'a', 'b', 'thickness'],
        properties: {
          id: { type: 'string' },
          a: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[x,y] start of center-line, mm' },
          b: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[x,y] end of center-line, mm' },
          thickness: { type: 'number', description: 'mm, e.g. 250 outer brick, 120 inner' },
          height: { type: 'number' },
        },
      },
    },
    openings: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'type', 'wall', 'offset', 'width'],
        properties: {
          id: { type: 'string' },
          type: { type: 'string', enum: ['door', 'window', 'opening'] },
          wall: { type: 'string', description: 'wall id' },
          offset: { type: 'number', description: 'distance in mm from wall point a to the near edge of the opening, along the wall' },
          width: { type: 'number' },
          height: { type: 'number', description: 'door 2100, window 1500 by default' },
          sill: { type: 'number', description: 'window sill height from floor, default 900' },
          swing: { type: 'string', enum: ['left', 'right'], description: 'door hinge side looking from a to b' },
          side: { type: 'integer', enum: [1, -1], description: 'door opens to the left (+1) or right (-1) of the a→b direction' },
        },
      },
    },
    rooms: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'name', 'polygon'],
        properties: {
          id: { type: 'string' }, name: { type: 'string' },
          polygon: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'inner floor outline [[x,y],...] in mm' },
          floor: { type: 'string', description: 'floor finish, e.g. ceramic 60x60' },
        },
      },
    },
    assets: {
      type: 'array',
      description: 'Furniture/fixtures. ONLY ids from assets_list. x,y = center of the footprint.',
      items: {
        type: 'object', required: ['id', 'asset', 'x', 'y'],
        properties: {
          id: { type: 'string' }, asset: { type: 'string', description: 'asset id from the library' },
          x: { type: 'number' }, y: { type: 'number' },
          rotation: { type: 'number', description: 'degrees CCW, default 0' },
          scale: { type: 'number', description: 'default 1. Avoid scaling real furniture.' },
          room: { type: 'string' },
        },
      },
    },
    assumptions: { type: 'array', items: { type: 'string' }, description: 'Every dimension you guessed, in Egyptian Arabic' },
  },
};

// ===== هندسة =====
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const mul = (p, k) => [p[0] * k, p[1] * k];
const len = (v) => Math.hypot(v[0], v[1]);
const unit = (v) => { const l = len(v) || 1; return [v[0] / l, v[1] / l]; };
const perp = (v) => [-v[1], v[0]];
const rot = (p, deg) => { const r = deg * Math.PI / 180; const c = Math.cos(r); const s = Math.sin(r); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };
const r1 = (n) => Math.round(n * 10) / 10;

function normalize(plan) {
  const p = JSON.parse(JSON.stringify(plan || {}));
  p.wall_height = +p.wall_height || 3000;
  p.walls = (p.walls || []).map((w) => ({ ...w, id: String(w.id), a: w.a.map(Number), b: w.b.map(Number), thickness: +w.thickness, height: +w.height || p.wall_height }));
  p.openings = (p.openings || []).map((o) => ({
    ...o, id: String(o.id), wall: String(o.wall), offset: +o.offset, width: +o.width,
    height: +o.height || (o.type === 'window' ? 1500 : 2100), sill: o.type === 'window' ? (o.sill === undefined ? 900 : +o.sill) : 0,
    side: o.side === -1 ? -1 : 1, swing: o.swing === 'right' ? 'right' : 'left',
  }));
  p.rooms = (p.rooms || []).map((r) => ({ ...r, id: String(r.id), polygon: (r.polygon || []).map((q) => q.map(Number)) }));
  p.assets = (p.assets || []).map((a) => ({ ...a, id: String(a.id), asset: String(a.asset), x: +a.x, y: +a.y, rotation: +a.rotation || 0, scale: +a.scale || 1 }));
  p.assumptions = p.assumptions || [];
  p.snapped = snapWalls(p.walls);
  return p;
}

// ===== لحام أطراف الحيطان: أي طرف قريب (≤ 15 مم) من طرف تاني أو من جسم حيطة تانية بيتلزق فيه =====
const SNAP_TOL = 15;
function snapWalls(walls) {
  const notes = [];
  const ok = (w) => [...w.a, ...w.b].every(Number.isFinite);
  const ends = walls.filter(ok).flatMap((w) => [[w, 'a'], [w, 'b']]);
  // ١) طرف مع طرف
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const [wi, ki] = ends[i]; const [wj, kj] = ends[j];
      if (wi === wj) continue;
      const dd = len(sub(wi[ki], wj[kj]));
      if (dd > 0.01 && dd <= SNAP_TOL) { notes.push(`طرف الحيطة ${wj.id} (${kj}) اتلحم في طرف ${wi.id} (كان بعيد ${r1(dd)} مم)`); wj[kj] = [...wi[ki]]; }
    }
  }
  // ٢) طرف على جسم حيطة (تقاطع T)
  for (const [w, k] of ends) {
    const P = w[k];
    if (ends.some(([x, kx]) => x !== w && len(sub(x[kx], P)) <= 0.01)) continue;
    for (const x of walls.filter(ok)) {
      if (x === w) continue;
      const d = sub(x.b, x.a); const L2 = d[0] * d[0] + d[1] * d[1]; if (!L2) continue;
      const t = ((P[0] - x.a[0]) * d[0] + (P[1] - x.a[1]) * d[1]) / L2;
      if (t <= 0.001 || t >= 0.999) continue;
      const proj = add(x.a, mul(d, t)); const dd = len(sub(P, proj));
      if (dd > 0.01 && dd <= SNAP_TOL) { notes.push(`طرف الحيطة ${w.id} (${k}) اتلحم على جسم ${x.id} (كان بعيد ${r1(dd)} مم)`); w[k] = proj; break; }
    }
  }
  return notes;
}

// الحيطة بتتقسم لحتت حوالين الفتحات
// لو طرف الحيطة لازق في حيطة تانية بنمدّه نص السُمك علشان الركنة تتقفل
function onWall(pt, w) {
  const d = sub(w.b, w.a); const L2 = d[0] * d[0] + d[1] * d[1]; if (!L2) return false;
  const t = ((pt[0] - w.a[0]) * d[0] + (pt[1] - w.a[1]) * d[1]) / L2;
  if (t < -0.001 || t > 1.001) return false;
  return len(sub(pt, add(w.a, mul(d, t)))) < 2;
}
// تمديد/قص طرف الحيطة علشان الركنة تتقفل نضيف (موجب = مد، سالب = قص):
// ركنة L: الحيطة الأتخن (أو الأولى لو زي بعض) بتتمد بنص سُمك الحيطة التانية، والتانية بتتقص بنص سُمك الأولى
// فالاتنين بيتقابلوا على الوش من غير بروز. تقاطع T: الحيطة اللي طرفها على جسم حيطة تانية بتقف على وشها.
function endExt(w, end, walls) {
  const P = w[end];
  const dw = unit(sub(w.b, w.a));
  const near = (q) => len(sub(q, P)) < 2;
  const idx = walls.indexOf(w);
  for (const x of walls) {
    if (x === w || x.id === w.id) continue;
    const dx = unit(sub(x.b, x.a));
    const sin = Math.abs(dw[0] * dx[1] - dw[1] * dx[0]);
    if (near(x.a) || near(x.b)) {
      if (sin < 0.2) return 0; // على استقامة واحدة
      const wins = w.thickness > x.thickness || (w.thickness === x.thickness && idx < walls.indexOf(x));
      return (wins ? 1 : -1) * (x.thickness / 2) / sin;
    }
    if (onWall(P, x) && sin >= 0.2) return -(x.thickness / 2) / sin;
  }
  return 0;
}
function wallSegments(w, openings, walls = []) {
  const L = len(sub(w.b, w.a));
  const ea = endExt(w, 'a', walls);
  const eb = endExt(w, 'b', walls);
  const cuts = openings.filter((o) => o.wall === w.id).map((o) => [Math.max(0, o.offset), Math.min(L, o.offset + o.width)]).sort((x, y) => x[0] - y[0]);
  const segs = [];
  let s = -ea;
  for (const [c0, c1] of cuts) { if (c0 > s) segs.push([s, c0]); s = Math.max(s, c1); }
  if (s < L + eb) segs.push([s, L + eb]);
  return segs;
}
// مستطيل حتة حيطة من t0 لـ t1 على طول الحيطة
function wallRect(w, t0, t1) {
  const d = unit(sub(w.b, w.a)); const n = mul(perp(d), w.thickness / 2);
  const p0 = add(w.a, mul(d, t0)); const p1 = add(w.a, mul(d, t1));
  return [add(p0, n), add(p1, n), sub(p1, n), sub(p0, n)];
}
function assetFootprint(a, lib) {
  const A = lib[a.asset];
  if (!A || !A.width || !A.depth) return null;
  const hw = A.width * a.scale / 2; const hd = A.depth * a.scale / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map((q) => add([a.x, a.y], rot(q, a.rotation)));
}
// نقطة الإدخال علشان نص البوكس ييجي على x,y
// F = نسخة الملف (A.dwg أو A.skp) وفيها min/max بالمللي بالنسبة لنقطة الإدخال بتاعة الملف
function insertionPoint(a, A, F = {}) {
  const cx = ((F.min?.[0] ?? -A.width / 2) + (F.max?.[0] ?? A.width / 2)) / 2;
  const cy = ((F.min?.[1] ?? -A.depth / 2) + (F.max?.[1] ?? A.depth / 2)) / 2;
  return sub([a.x, a.y], rot(mul([cx, cy], a.scale), a.rotation));
}
function polyArea(P) { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i]; const q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; }
function inPoly(pt, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    if (((P[i][1] > pt[1]) !== (P[j][1] > pt[1])) && (pt[0] < (P[j][0] - P[i][0]) * (pt[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0])) c = !c;
  }
  return c;
}
// تقاطع مضلعين محدبين (SAT) مع سماحية بالمللي
function overlap(A, B, tol = 5) {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const e = sub(P[(i + 1) % P.length], P[i]); const ax = unit(perp(e));
      const pa = A.map((q) => q[0] * ax[0] + q[1] * ax[1]); const pb = B.map((q) => q[0] * ax[0] + q[1] * ax[1]);
      if (Math.max(...pa) - tol <= Math.min(...pb) || Math.max(...pb) - tol <= Math.min(...pa)) return false;
    }
  }
  return true;
}

// ===== الفحص الثابت قبل وبعد الرسم =====
function check(plan, lib = {}) {
  const p = normalize(plan);
  const issues = [];
  const ids = new Set();
  const dup = (id, what) => { if (ids.has(`${what}:${id}`)) issues.push(`${what} id مكرر: ${id}`); ids.add(`${what}:${id}`); };
  const W = {};
  for (const w of p.walls) {
    dup(w.id, 'wall'); W[w.id] = w;
    if (![...w.a, ...w.b, w.thickness].every(Number.isFinite)) { issues.push(`الحيطة ${w.id}: أرقام ناقصة`); continue; }
    if (len(sub(w.b, w.a)) < 50) issues.push(`الحيطة ${w.id}: طولها أقل من 5 سم`);
    if (w.thickness < 50 || w.thickness > 600) issues.push(`الحيطة ${w.id}: سُمك ${w.thickness} مم غريب (المعتاد 100–250)`);
  }
  const byWall = {};
  for (const o of p.openings) {
    dup(o.id, 'opening');
    const w = W[o.wall];
    if (!w) { issues.push(`الفتحة ${o.id}: الحيطة ${o.wall} مش موجودة (الباب لازم يبقى على حيطة)`); continue; }
    const L = len(sub(w.b, w.a));
    if (o.offset < 0 || o.offset + o.width > L + 1) issues.push(`الفتحة ${o.id}: خارجة عن الحيطة ${w.id} (طولها ${r1(L)} مم، والفتحة من ${o.offset} لـ ${o.offset + o.width})`);
    if (o.width < 300 || o.width > 6000) issues.push(`الفتحة ${o.id}: عرض ${o.width} مم غريب`);
    if (o.type === 'window' && o.sill + o.height > w.height) issues.push(`الشباك ${o.id}: أعلى من الحيطة`);
    (byWall[o.wall] = byWall[o.wall] || []).push(o);
  }
  for (const list of Object.values(byWall)) {
    list.sort((x, y) => x.offset - y.offset);
    for (let i = 1; i < list.length; i++) if (list[i].offset < list[i - 1].offset + list[i - 1].width) issues.push(`الفتحتين ${list[i - 1].id} و ${list[i].id} راكبين على بعض`);
  }
  for (const r of p.rooms) {
    dup(r.id, 'room');
    if (r.polygon.length < 3) issues.push(`الأوضة ${r.name}: محتاجة 3 نقط على الأقل`);
    else if (Math.abs(polyArea(r.polygon)) < 1e6) issues.push(`الأوضة ${r.name}: مساحتها أقل من 1 م²`);
  }
  const wallRects = p.walls.flatMap((w) => wallSegments(w, p.openings, p.walls).map(([t0, t1]) => ({ w: w.id, r: wallRect(w, t0, t1) })));
  // الحيطان المايلة سنة (88°–92° يعني غالبًا المقصود 90°)
  const warnings = [];
  for (const w of p.walls) {
    const d = sub(w.b, w.a); if (!len(d)) continue;
    const ang = ((Math.atan2(d[1], d[0]) * 180 / Math.PI) % 90 + 90) % 90;
    const dev = Math.min(ang, 90 - ang);
    if (dev > 0.1 && dev <= 2) warnings.push(`الحيطة ${w.id} مايلة ${r1(dev)}° عن الأفقي/الرأسي: لو المقصود قايمة خليها مستقيمة بالظبط`);
  }
  for (let i = 0; i < p.walls.length; i++) for (let j = i + 1; j < p.walls.length; j++) {
    const A = p.walls[i]; const B = p.walls[j];
    const touch = [A.a, A.b].some((q) => onWall(q, B)) || [B.a, B.b].some((q) => onWall(q, A));
    if (!touch) continue;
    const da = unit(sub(A.b, A.a)); const db = unit(sub(B.b, B.a));
    const deg = Math.acos(Math.min(1, Math.abs(da[0] * db[0] + da[1] * db[1]))) * 180 / Math.PI;
    if (deg >= 88 && deg <= 92 && Math.abs(deg - 90) > 0.1) warnings.push(`الزاوية بين ${A.id} و ${B.id} = ${r1(deg)}° (قريبة من 90° ومش مظبوطة)`);
  }
  // الأوض لازم تبقى جوه حدود الحيطان ومش داخلة في جسم حيطة
  if (p.walls.length && wallRects.length) {
    const all = wallRects.flatMap((x) => x.r);
    const bx = [Math.min(...all.map((q) => q[0])) - 5, Math.max(...all.map((q) => q[0])) + 5, Math.min(...all.map((q) => q[1])) - 5, Math.max(...all.map((q) => q[1])) + 5];
    const inner = p.walls.flatMap((w) => wallSegments(w, p.openings, p.walls).map(([t0, t1]) => ({ w: w.id, r: wallRect({ ...w, thickness: Math.max(1, w.thickness - 20) }, t0 + 10, t1 - 10) })));
    for (const r of p.rooms) {
      if (r.polygon.some((q) => q[0] < bx[0] || q[0] > bx[1] || q[1] < bx[2] || q[1] > bx[3])) { issues.push(`الأوضة ${r.name}: حدودها خارجة برا الحيطان`); continue; }
      const hit = inner.find((x) => r.polygon.some((q) => inPoly(q, x.r)));
      if (hit) issues.push(`الأوضة ${r.name}: حدودها داخلة جوه جسم الحيطة ${hit.w} (حدود الأوضة لازم تبقى على الوش الداخلي)`);
    }
  }
  const fps = [];
  for (const a of p.assets) {
    dup(a.id, 'asset');
    const A = lib[a.asset];
    if (!A) { issues.push(`القطعة ${a.id}: "${a.asset}" مش في مكتبة البلوكات. استخدم assets_list بس.`); continue; }
    if (!A.width || !A.depth) { issues.push(`القطعة ${a.id}: مقاسات "${a.asset}" مش متسجلة في المكتبة (اعمل assets_scan)`); continue; }
    const fp = assetFootprint(a, lib);
    fps.push({ a, fp });
    const room = a.room ? p.rooms.find((r) => r.id === a.room || r.name === a.room) : p.rooms.find((r) => inPoly([a.x, a.y], r.polygon));
    if (p.rooms.length && !room) issues.push(`القطعة ${a.id} (${A.name || a.asset}): مش جوه أي أوضة (طايرة برا البلان)`);
    else if (room && fp.some((q) => !inPoly(q, room.polygon) && !room.polygon.some((v) => Math.hypot(v[0] - q[0], v[1] - q[1]) < 10))) issues.push(`القطعة ${a.id} (${A.name || a.asset}): خارجة عن حدود ${room.name}`);
    for (const wr of wallRects) if (overlap(fp, wr.r, 10)) { issues.push(`القطعة ${a.id} (${A.name || a.asset}): داخلة في الحيطة ${wr.w}`); break; }
  }
  for (let i = 0; i < fps.length; i++) for (let j = i + 1; j < fps.length; j++) {
    if (overlap(fps[i].fp, fps[j].fp, 10)) issues.push(`القطعتين ${fps[i].a.id} و ${fps[j].a.id} راكبين على بعض`);
  }
  // باب بيخبط في قطعة
  for (const o of p.openings.filter((x) => x.type === 'door')) {
    const w = W[o.wall]; if (!w) continue;
    const d = unit(sub(w.b, w.a)); const n = mul(perp(d), o.side);
    const h0 = add(w.a, mul(d, o.offset)); const h1 = add(w.a, mul(d, o.offset + o.width));
    const off = w.thickness / 2;
    const sw = [add(h0, mul(n, off)), add(h1, mul(n, off)), add(add(h1, mul(n, off)), mul(n, o.width)), add(add(h0, mul(n, off)), mul(n, o.width))];
    for (const f of fps) if (overlap(sw, f.fp, 10)) issues.push(`فتحة الباب ${o.id} بتخبط في ${f.a.id}`);
  }
  return { ok: !issues.length, issues, warnings, snapped: p.snapped, stats: { walls: p.walls.length, openings: p.openings.length, rooms: p.rooms.length, assets: p.assets.length } };
}

// ===== AutoLISP =====
// نص عربي بيتحول لـ \U+XXXX علشان الأوتوكاد يقراه في أي نسخة
const lstr = (s) => `"${String(s).replace(/\\/g, '/').replace(/"/g, "'").replace(/[^\x20-\x7e]/g, (c) => `\\\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)}"`;
// مسار ملف: بيتساب زي ما هو (الأوتوكاد 2021+ بيقرا ملف الليسب UTF-8)
const pstr = (s) => `"${String(s).replace(/\\/g, '/').replace(/"/g, '')}"`;
const LAYERS = { 'IBK-WALL': 7, 'IBK-WALL-HATCH': 253, 'IBK-DOOR': 1, 'IBK-WIN': 5, 'IBK-ROOM': 8, 'IBK-FURN': 3, 'IBK-TEXT': 2, 'IBK-DIM': 4 };
const STYLE = 'IBK-AR'; // ستايل TrueType (Arial) علشان العربي ما يطلعش ????

function bounds(pts) {
  return { x0: Math.min(...pts.map((q) => q[0])), x1: Math.max(...pts.map((q) => q[0])), y0: Math.min(...pts.map((q) => q[1])), y1: Math.max(...pts.map((q) => q[1])) };
}
const centroid = (P) => P.reduce((s, q) => add(s, q), [0, 0]).map((v) => v / P.length);

// كل اللي بيترسم للفتحات (مشترك بين الليسب والـ DXF والصورة)
function openingGeom(o, w) {
  const d = unit(sub(w.b, w.a)); const nn = perp(d); const t = w.thickness / 2;
  const s0 = add(w.a, mul(d, o.offset)); const s1 = add(w.a, mul(d, o.offset + o.width));
  const mid = add(s0, mul(d, o.width / 2));
  if (o.type === 'window') {
    return {
      kind: 'window', mid, nn, t,
      frame: [add(s0, mul(nn, t)), add(s1, mul(nn, t)), sub(s1, mul(nn, t)), sub(s0, mul(nn, t))],
      glass: [[add(s0, mul(nn, 25)), add(s1, mul(nn, 25))], [sub(s0, mul(nn, 25)), sub(s1, mul(nn, 25))]],
      // قاطع (مليون) في نص الشباك العريض (≥ 1000 مم) يقسمه ضلفتين
      lines: o.width >= 1000 ? [[add(mid, mul(nn, t)), sub(mid, mul(nn, t))]] : [],
    };
  }
  if (o.type === 'door') {
    const n = mul(nn, o.side);
    const hinge = o.swing === 'left' ? s0 : s1; const other = o.swing === 'left' ? s1 : s0;
    const along = unit(sub(other, hinge));
    const hp = add(hinge, mul(n, t)); const op = add(other, mul(n, t));
    const tip = add(hp, mul(n, o.width));
    const leaf = [hp, tip, add(tip, mul(along, 40)), add(hp, mul(along, 40))]; // ضلفة 40 مم
    // حلق الباب: خط قفلة عند كل جنب من الفتحة بعرض الحيطة كله
    const lines = [[add(s0, mul(nn, t)), sub(s0, mul(nn, t))], [add(s1, mul(nn, t)), sub(s1, mul(nn, t))]];
    let a0 = Math.atan2(op[1] - hp[1], op[0] - hp[0]); let a1 = Math.atan2(tip[1] - hp[1], tip[0] - hp[0]);
    const cross = (sub(op, hp)[0] * sub(tip, hp)[1]) - (sub(op, hp)[1] * sub(tip, hp)[0]);
    if (cross < 0) [a0, a1] = [a1, a0]; // القوس دايمًا عكس عقارب الساعة في الأوتوكاد
    return { kind: 'door', mid, n, t, hp, op, tip, leaf, a0, a1, lines };
  }
  return { kind: 'opening', mid, t };
}

function toLisp(plan, lib = {}, { k = 1 } = {}) {
  const p = normalize(plan);
  const P = (q) => `(list ${r1(q[0] * k)} ${r1(q[1] * k)} 0.0)`;
  const X = "'(-3 (\"IBKPLAN\" (1000 . \"plan\")))";
  const out = [];
  out.push('(defun ibk:tag (e) (entmod (append (entget e) (list (list -3 (list "IBKPLAN" (cons 1000 "plan")))))))');
  out.push('(defun ibk:pl (lay pts / l) (setq l (list (quote (0 . "LWPOLYLINE")) (quote (100 . "AcDbEntity")) (cons 8 lay) (quote (100 . "AcDbPolyline")) (cons 90 (length pts)) (quote (70 . 1))))');
  out.push(`  (foreach q pts (setq l (append l (list (cons 10 (list (car q) (cadr q))))))) (entmake (append l (list ${X}))) (entlast))`);
  out.push(`(defun ibk:ln (lay a b) (entmake (list (quote (0 . "LINE")) (cons 8 lay) (cons 10 a) (cons 11 b) ${X})))`);
  out.push(`(defun ibk:arc (lay c r a0 a1) (entmake (list (quote (0 . "ARC")) (cons 8 lay) (cons 10 c) (cons 40 r) (cons 50 a0) (cons 51 a1) ${X})))`);
  out.push(`(defun ibk:tx (lay p h s) (entmake (list (quote (0 . "TEXT")) (cons 8 lay) (cons 10 p) (cons 11 p) (cons 40 h) (cons 1 s) (cons 7 "${STYLE}") (quote (72 . 1)) (quote (73 . 2)) ${X})))`);
  // MTEXT بستايل Arial: اسم الأوضة والمقاسات
  out.push(`(defun ibk:mt (lay p h s) (entmake (list (quote (0 . "MTEXT")) (quote (100 . "AcDbEntity")) (cons 8 lay) (quote (100 . "AcDbMText")) (cons 10 p) (cons 40 h) (cons 41 0.0) (quote (71 . 5)) (cons 7 "${STYLE}") (cons 1 s) ${X})))`);
  // هاتش رمادي جوه حتة الحيطة
  out.push('(defun ibk:hatch (e / h arr) (setq h (vl-catch-all-apply (quote vla-AddHatch) (list ms 1 "SOLID" :vlax-true)))');
  out.push('  (if (not (vl-catch-all-error-p h)) (progn (setq arr (vlax-make-safearray vlax-vbObject (quote (0 . 0)))) (vlax-safearray-put-element arr 0 (vlax-ename->vla-object e))');
  out.push('    (if (vl-catch-all-error-p (vl-catch-all-apply (quote vla-AppendOuterLoop) (list h arr))) (vla-Delete h) (progn (vla-put-Layer h "IBK-WALL-HATCH") (vla-Evaluate h) (ibk:tag (vlax-vla-object->ename h)))))))');
  // أبعاد حقيقية (DIMALIGNED) بالمللي حتى لو الرسمة بوحدة تانية
  const dimOpts = `(vla-put-TextHeight d ${r1(150 * k)}) (vla-put-ArrowheadSize d ${r1(100 * k)}) (vla-put-ExtensionLineOffset d ${r1(60 * k)}) (vla-put-ExtensionLineExtend d ${r1(60 * k)}) (vla-put-TextGap d ${r1(40 * k)}) (vla-put-LinearScaleFactor d ${(1 / k).toFixed(6)}) (vl-catch-all-apply (quote vla-put-PrimaryUnitsPrecision) (list d 0)) (vl-catch-all-apply (quote vla-put-TextStyle) (list d "${STYLE}"))`;
  out.push(`(defun ibk:dim (a b tp / d) (setq d (vl-catch-all-apply (quote vla-AddDimAligned) (list ms (vlax-3d-point a) (vlax-3d-point b) (vlax-3d-point tp)))) (if (not (vl-catch-all-error-p d)) (progn (vla-put-Layer d "IBK-DIM") ${dimOpts} (ibk:tag (vlax-vla-object->ename d)))))`);
  out.push('(defun ibk:plan-build ( / ss i n ms o e cnt)');
  out.push('  (vl-load-com) (if (not (tblsearch "APPID" "IBKPLAN")) (regapp "IBKPLAN"))');
  out.push('  (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))) cnt 0)');
  // نمسح الرسم اللي البرنامج عمله قبل كده بس (عليه علامة IBKPLAN)، ورسم إسلام ما يتلمسش
  out.push('  (if (setq ss (ssget "_X" (quote ((-3 ("IBKPLAN")))))) (progn (setq i 0) (repeat (sslength ss) (entdel (ssname ss i)) (setq i (1+ i)))))');
  for (const [n, c] of Object.entries(LAYERS)) out.push(`  (if (not (tblsearch "LAYER" "${n}")) (entmake (list (quote (0 . "LAYER")) (quote (100 . "AcDbSymbolTableRecord")) (quote (100 . "AcDbLayerTableRecord")) (cons 2 "${n}") (quote (70 . 0)) (cons 62 ${c}) (quote (6 . "Continuous")))))`);
  out.push(`  (if (not (tblsearch "STYLE" "${STYLE}")) (entmake (list (quote (0 . "STYLE")) (quote (100 . "AcDbSymbolTableRecord")) (quote (100 . "AcDbTextStyleTableRecord")) (cons 2 "${STYLE}") (quote (70 . 0)) (quote (40 . 0.0)) (quote (41 . 1.0)) (quote (50 . 0.0)) (quote (71 . 0)) (quote (42 . 2.5)) (quote (3 . "arial.ttf")) (quote (4 . "")))))`);
  for (const w of p.walls) for (const [t0, t1] of wallSegments(w, p.openings, p.walls)) out.push(`  (ibk:hatch (ibk:pl "IBK-WALL" (list ${wallRect(w, t0, t1).map(P).join(' ')})))`);
  const W = Object.fromEntries(p.walls.map((w) => [w.id, w]));
  for (const o of p.openings) {
    const w = W[o.wall]; if (!w) continue;
    const G = openingGeom(o, w);
    if (G.kind === 'window') {
      out.push(`  (ibk:pl "IBK-WIN" (list ${G.frame.map(P).join(' ')}))`);
      for (const [g0, g1] of [...G.glass, ...G.lines]) out.push(`  (ibk:ln "IBK-WIN" ${P(g0)} ${P(g1)})`);
      out.push(`  (ibk:tx "IBK-TEXT" ${P(add(G.mid, mul(G.nn, G.t + 150)))} ${r1(100 * k)} ${lstr(`W ${r1(o.width / 10)}x${r1(o.height / 10)}`)})`);
    } else if (G.kind === 'door') {
      out.push(`  (ibk:pl "IBK-DOOR" (list ${G.leaf.map(P).join(' ')}))`);
      for (const [j0, j1] of G.lines) out.push(`  (ibk:ln "IBK-DOOR" ${P(j0)} ${P(j1)})`);
      out.push(`  (ibk:arc "IBK-DOOR" ${P(G.hp)} ${r1(o.width * k)} ${G.a0.toFixed(6)} ${G.a1.toFixed(6)})`);
      out.push(`  (ibk:tx "IBK-TEXT" ${P(add(G.mid, mul(G.n, -G.t - 150)))} ${r1(100 * k)} ${lstr(`D ${r1(o.width / 10)}x${r1(o.height / 10)}`)})`);
    }
  }
  for (const r of p.rooms) {
    out.push(`  (ibk:pl "IBK-ROOM" (list ${r.polygon.map(P).join(' ')}))`);
    const B = bounds(r.polygon); const c = centroid(r.polygon);
    const area = Math.abs(polyArea(r.polygon)) / 1e6;
    out.push(`  (ibk:mt "IBK-ROOM" ${P(c)} ${r1(200 * k)} ${lstr(r.name)})`);
    out.push(`  (ibk:mt "IBK-TEXT" ${P(add(c, [0, -320]))} ${r1(110 * k)} ${lstr(`${r1((B.x1 - B.x0) / 1000)} x ${r1((B.y1 - B.y0) / 1000)} m  |  ${area.toFixed(1)} m2`)})`);
    // عرض × طول الأوضة من جوه
    if (B.x1 - B.x0 >= 500 && B.y1 - B.y0 >= 500) {
      out.push(`  (ibk:dim ${P([B.x0, B.y0])} ${P([B.x1, B.y0])} ${P([(B.x0 + B.x1) / 2, B.y0 + 350])})`);
      out.push(`  (ibk:dim ${P([B.x0, B.y0])} ${P([B.x0, B.y1])} ${P([B.x0 + 350, (B.y0 + B.y1) / 2])})`);
    }
  }
  // الأبعاد الخارجية للمبنى كله
  const rects = p.walls.flatMap((w) => wallSegments(w, p.openings, p.walls).map(([t0, t1]) => wallRect(w, t0, t1)));
  if (rects.length) {
    const B = bounds(rects.flat());
    out.push(`  (ibk:dim ${P([B.x0, B.y0])} ${P([B.x1, B.y0])} ${P([(B.x0 + B.x1) / 2, B.y0 - 800])})`);
    out.push(`  (ibk:dim ${P([B.x0, B.y0])} ${P([B.x0, B.y1])} ${P([B.x0 - 800, (B.y0 + B.y1) / 2])})`);
  }
  for (const a of p.assets) {
    const A = lib[a.asset]; const F = A?.dwg; if (!F?.file) continue;
    const ip = insertionPoint(a, A, F);
    // F.k = كام مللي في وحدة البلوك (بلوك متر = 1000)، و k = كام وحدة رسم في المللي
    const sc = (a.scale * k * (F.k || 1)).toFixed(6); // لازم رقم عشري علشان ActiveX
    out.push(`  (setq o (vl-catch-all-apply (quote vla-InsertBlock) (list ms (vlax-3d-point ${P(ip)}) ${pstr(F.file)} ${sc} ${sc} ${sc} ${(a.rotation * Math.PI / 180).toFixed(6)})))`);
    out.push('  (if (not (vl-catch-all-error-p o)) (progn (vla-put-Layer o "IBK-FURN") (setq e (vlax-vla-object->ename o)) (entmod (append (entget e) (list (list -3 (list "IBKPLAN" (cons 1000 "asset")))))) (setq cnt (1+ cnt))))');
  }
  // الهاتش ورا الخطوط
  out.push('  (if (setq ss (ssget "_X" (quote ((8 . "IBK-WALL-HATCH"))))) (vl-catch-all-apply (quote command) (list "_.DRAWORDER" ss "" "_B")))');
  out.push(`  (list "walls" ${p.walls.length} "openings" ${p.openings.length} "rooms" ${p.rooms.length} "assets" cnt))`);
  return out.join('\n');
}

// ===== DXF (نسخة احتياطية من نفس البلان، R12 تفتح في أي برنامج) =====
function toDxf(plan, lib = {}) {
  const p = normalize(plan);
  const L = [];
  const g = (c, v) => L.push(String(c), String(v));
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$INSUNITS'); g(70, 4); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LAYER'); g(70, Object.keys(LAYERS).length);
  for (const [n, c] of Object.entries(LAYERS)) { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, c); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1); g(0, 'STYLE'); g(2, STYLE); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'arial.ttf'); g(4, ''); g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const poly = (lay, pts) => { g(0, 'POLYLINE'); g(8, lay); g(66, 1); g(70, 1); for (const q of pts) { g(0, 'VERTEX'); g(8, lay); g(10, r1(q[0])); g(20, r1(q[1])); g(30, 0); } g(0, 'SEQEND'); g(8, lay); };
  const line = (lay, a, b) => { g(0, 'LINE'); g(8, lay); g(10, r1(a[0])); g(20, r1(a[1])); g(30, 0); g(11, r1(b[0])); g(21, r1(b[1])); g(31, 0); };
  const txt = (lay, pt, h, s) => { g(0, 'TEXT'); g(8, lay); g(10, r1(pt[0])); g(20, r1(pt[1])); g(30, 0); g(40, h); g(7, STYLE); g(1, String(s).replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)); };
  for (const w of p.walls) for (const [t0, t1] of wallSegments(w, p.openings, p.walls)) poly('IBK-WALL', wallRect(w, t0, t1));
  const W = Object.fromEntries(p.walls.map((w) => [w.id, w]));
  for (const o of p.openings) {
    const w = W[o.wall]; if (!w) continue;
    const G = openingGeom(o, w);
    if (G.kind === 'window') { poly('IBK-WIN', G.frame); for (const [g0, g1] of [...G.glass, ...G.lines]) line('IBK-WIN', g0, g1); }
    else if (G.kind === 'door') { poly('IBK-DOOR', G.leaf); for (const [j0, j1] of G.lines) line('IBK-DOOR', j0, j1); g(0, 'ARC'); g(8, 'IBK-DOOR'); g(10, r1(G.hp[0])); g(20, r1(G.hp[1])); g(30, 0); g(40, r1(o.width)); g(50, r1(G.a0 * 180 / Math.PI)); g(51, r1(G.a1 * 180 / Math.PI)); }
  }
  for (const r of p.rooms) { poly('IBK-ROOM', r.polygon); const c = r.polygon.reduce((s, q) => add(s, q), [0, 0]).map((v) => v / r.polygon.length); txt('IBK-ROOM', c, 200, r.name); }
  for (const a of p.assets) { const fp = assetFootprint(a, lib); if (fp) { poly('IBK-FURN', fp); txt('IBK-FURN', [a.x, a.y], 80, lib[a.asset]?.name || a.asset); } }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return L.join('\r\n');
}

// ===== صورة معاينة 2D (PNG من غير أي مكتبة) =====
function toPng(plan, lib = {}, { size = 1200 } = {}) {
  const p = normalize(plan);
  const pts = [...p.walls.flatMap((w) => [w.a, w.b]), ...p.rooms.flatMap((r) => r.polygon), ...p.assets.flatMap((a) => assetFootprint(a, lib) || [[a.x, a.y]])];
  if (!pts.length) pts.push([0, 0], [1000, 1000]);
  const minX = Math.min(...pts.map((q) => q[0])) - 600; const maxX = Math.max(...pts.map((q) => q[0])) + 600;
  const minY = Math.min(...pts.map((q) => q[1])) - 600; const maxY = Math.max(...pts.map((q) => q[1])) + 600;
  const sc = (size - 20) / Math.max(maxX - minX, maxY - minY);
  const Wd = Math.ceil((maxX - minX) * sc) + 20; const Ht = Math.ceil((maxY - minY) * sc) + 20;
  const px = Buffer.alloc(Wd * Ht * 3, 255);
  const T = (q) => [10 + (q[0] - minX) * sc, Ht - 10 - (q[1] - minY) * sc];
  const dot = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= Wd || y >= Ht) return; const i = (y * Wd + x) * 3; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; };
  const seg = (a, b, c, th = 1) => {
    const [x0, y0] = T(a); const [x1, y1] = T(b); const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; const y = y0 + (y1 - y0) * i / n; for (let dx = -th + 1; dx < th; dx++) for (let dy = -th + 1; dy < th; dy++) dot(x + dx, y + dy, c); }
  };
  const fill = (poly, c) => {
    const P = poly.map(T); const ys = P.map((q) => q[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(Ht - 1, Math.ceil(Math.max(...ys))); y++) {
      const xs = [];
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i]; const b = P[j]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k]); x <= xs[k + 1]; x++) dot(x, y, c);
    }
  };
  const ring = (poly, c, th) => poly.forEach((q, i) => seg(q, poly[(i + 1) % poly.length], c, th));
  for (const r of p.rooms) { fill(r.polygon, [246, 241, 233]); ring(r.polygon, [190, 180, 170], 1); }
  const issues = check(p, lib).issues;
  for (const a of p.assets) { const fp = assetFootprint(a, lib); if (!fp) continue; const bad = issues.some((s) => s.includes(` ${a.id} `) || s.includes(` ${a.id}:`)); fill(fp, bad ? [255, 205, 205] : [205, 235, 210]); ring(fp, bad ? [210, 30, 30] : [40, 140, 70], 2); const f = rot([0, -(lib[a.asset]?.depth || 0) * a.scale / 2], a.rotation); seg([a.x, a.y], add([a.x, a.y], f), [40, 140, 70], 1); }
  for (const w of p.walls) for (const [t0, t1] of wallSegments(w, p.openings, p.walls)) { const r = wallRect(w, t0, t1); fill(r, [150, 150, 150]); ring(r, [30, 30, 30], 1); }
  const W = Object.fromEntries(p.walls.map((w) => [w.id, w]));
  for (const o of p.openings) {
    const w = W[o.wall]; if (!w) continue;
    const d = unit(sub(w.b, w.a)); const nn = perp(d); const t = w.thickness / 2;
    const s0 = add(w.a, mul(d, o.offset)); const s1 = add(w.a, mul(d, o.offset + o.width));
    const G = openingGeom(o, w); for (const [l0, l1] of G.lines || []) seg(l0, l1, o.type === 'door' ? [220, 40, 40] : [30, 90, 220], 2);
    if (o.type === 'window') { ring([add(s0, mul(nn, t)), add(s1, mul(nn, t)), sub(s1, mul(nn, t)), sub(s0, mul(nn, t))], [30, 90, 220], 2); seg(s0, s1, [30, 90, 220], 1); }
    if (o.type === 'door') {
      const n = mul(nn, o.side); const h = add(o.swing === 'left' ? s0 : s1, mul(n, t)); const e = add(o.swing === 'left' ? s1 : s0, mul(n, t));
      seg(h, add(h, mul(n, o.width)), [220, 40, 40], 2);
      for (let i = 0; i <= 40; i++) { const f = i / 40; const v = add(mul(sub(e, h), Math.cos(f * Math.PI / 2)), mul(mul(n, o.width), Math.sin(f * Math.PI / 2))); dot(...T(add(h, v)), [220, 40, 40]); }
    }
  }
  // PNG
  const raw = Buffer.alloc((Wd * 3 + 1) * Ht);
  for (let y = 0; y < Ht; y++) { raw[y * (Wd * 3 + 1)] = 0; px.copy(raw, y * (Wd * 3 + 1) + 1, y * Wd * 3, (y + 1) * Wd * 3); }
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(Wd, 0); ih.writeUInt32BE(Ht, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ===== السكتش اب: داتا جاهزة للإضافة (الرسم نفسه بدوال ثابتة في ibtkar_bridge.rb) =====
// كل حيطة = جسم واحد (بصمة الحيطة كلها مرفوعة لارتفاعها) والفتحات بتتخرم فيه، علشان مفيش خطوط لحام ولا z-fighting.
function toSkp(plan, lib = {}) {
  const p = normalize(plan);
  const walls = p.walls.filter((w) => len(sub(w.b, w.a)) > 1).map((w) => {
    const L = len(sub(w.b, w.a)); const d = unit(sub(w.b, w.a));
    return {
      id: w.id, a: w.a, d, n: perp(d), t: w.thickness, h: w.height,
      s0: -endExt(w, 'a', p.walls), s1: L + endExt(w, 'b', p.walls),
      openings: p.openings.filter((o) => o.wall === w.id).map((o) => ({
        id: o.id, type: o.type, t0: Math.max(0, o.offset), t1: Math.min(L, o.offset + o.width),
        z0: o.type === 'window' ? o.sill : 0, z1: Math.min(w.height - 1, (o.type === 'window' ? o.sill : 0) + o.height),
        side: o.side, swing: o.swing,
      })),
    };
  });
  const floors = p.rooms.map((r) => ({ name: r.name, pts: r.polygon, thickness: 20 }));
  const assets = p.assets.filter((a) => lib[a.asset]?.skp?.file).map((a) => {
    const A = lib[a.asset]; const ip = insertionPoint(a, A, A.skp);
    return { id: a.id, file: A.skp.file, x: ip[0], y: ip[1], rotation: a.rotation, scale: a.scale };
  });
  return { version: 3, walls, floors, assets, missing: p.assets.filter((a) => !lib[a.asset]?.skp?.file).map((a) => a.id) };
}

module.exports = { PLAN_SCHEMA, normalize, check, toLisp, toDxf, toPng, toSkp, wallSegments, assetFootprint, endExt, snapWalls };
