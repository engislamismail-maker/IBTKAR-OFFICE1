// بيحوّل عناصر لوحة الأوتوكاد (من autocad.ps1 -Op takeoff) لجداول الكميات اللي كريم محتاجها:
// الأماكن (مساحة/محيط/اسم)، الحوائط، الفتحات، الأسقف، والليرات.
const UNIT_M = { 0: 0.001, 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 14: 0.1 };

const RX = {
  room: /room|space|area|zone|غرف|فراغ|مساح|أماكن|اماكن|ibk-room/i,
  wall: /wall|حوائط|حائط|حيط|مباني|ibk-wall/i,
  win: /win|wndw|glaz|alum|شباك|شبابيك|ألومنيوم|الومنيوم|ألوميتال|ibk-win/i,
  door: /door|dr\b|باب|ابواب|أبواب|ibk-door/i,
  ceil: /ceil|clg|gyps|سقف|أسقف|اسقف|جبس|ibk-ceil/i,
};
const ROOM_TYPES = [
  ['حمام', /حمام|toilet|wc|bath|تواليت/i],
  ['مطبخ', /مطبخ|kitchen/i],
  ['غسيل', /غسيل|laundry/i],
  ['ريسبشن', /ريسبشن|استقبال|صالة|صالون|reception|living|salon|lounge/i],
  ['طرقة', /طرقة|ممر|corridor|hall|lobby|مدخل/i],
  ['بلكونة', /بلكون|تراس|balcon|terrace/i],
  ['أوضة', /أوضة|اوضة|غرفة|نوم|أطفال|اطفال|ماستر|room|bed|master|office|مكتب/i],
];

const cleanText = (s) => String(s || '')
  .replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '')
  .replace(/%%[cdpCDP]/g, '').replace(/\s+/g, ' ').trim();

function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) c = !c;
  }
  return c;
}

// "120x150" أو "120*150" أو "W1 1.20×1.50"
function sizeFrom(s) {
  const m = /(\d+(?:\.\d+)?)\s*[x×*X]\s*(\d+(?:\.\d+)?)/.exec(String(s || ''));
  if (!m) return null;
  let w = Number(m[1]); let h = Number(m[2]);
  if (w < 10 && h < 10) { w *= 100; h *= 100; } // متر → سم
  return { w: Math.round(w), h: Math.round(h) };
}

function summarize(raw) {
  const k = UNIT_M[raw.units] ?? 0.001;
  const k2 = k * k;
  const ents = raw.ents || [];
  const r2 = (x) => Math.round(x * 100) / 100;

  // ملخص الليرات
  const layers = {};
  for (const e of ents) {
    const L = layers[e.l] || (layers[e.l] = { n: 0, len_m: 0, closed_area_m2: 0 });
    L.n++;
    if (e.len) L.len_m += e.len * k;
    if (e.t === 'pl' && e.c) L.closed_area_m2 += (e.a || 0) * k2;
  }
  for (const L of Object.values(layers)) { L.len_m = r2(L.len_m); L.closed_area_m2 = r2(L.closed_area_m2); }

  const texts = ents.filter((e) => e.t === 'tx').map((e) => ({ ...e, s: cleanText(e.s) })).filter((e) => e.s);
  const closed = ents.filter((e) => e.t === 'pl' && e.c && e.p?.length >= 3);

  // الأماكن: البوليلاين المقفولة على ليرات الأماكن، ولو مفيش ليرة كده ناخد أي شكل مقفول معقول المساحة
  let roomPolys = closed.filter((e) => RX.room.test(e.l));
  const guessed = !roomPolys.length;
  if (guessed) roomPolys = closed.filter((e) => !RX.wall.test(e.l) && !RX.win.test(e.l) && !RX.door.test(e.l) && !RX.ceil.test(e.l) && e.a * k2 >= 1.5 && e.a * k2 <= 400);
  roomPolys = roomPolys.slice().sort((a, b) => a.a - b.a);
  const rooms = roomPolys.map((e) => ({ e, names: [] }));
  for (const t of texts) {
    if (/^\d+(\.\d+)?$/.test(t.s) || t.s.length > 40 || /\bm2\b|^\d[\d.]*\s*x\s*\d/.test(t.s)) continue; // أرقام ومقاسات مش أسامي
    const hit = rooms.find((r) => inside([t.x, t.y], r.e.p)); // أصغر مكان فيه الكلام
    if (hit) hit.names.push(t.s);
  }
  const roomRows = rooms.map((r, i) => {
    const name = r.names.find((s) => ROOM_TYPES.some(([, rx]) => rx.test(s))) || r.names[0] || `مكان ${i + 1}`;
    const type = (ROOM_TYPES.find(([, rx]) => rx.test(name)) || ['غير معروف'])[0];
    return { name, type, area_m2: r2(r.e.a * k2), perimeter_m: r2(r.e.len * k), layer: r.e.l, labels: r.names.slice(0, 4) };
  });

  // الحوائط
  const wallEnts = ents.filter((e) => RX.wall.test(e.l) && e.len);
  const wallLen = wallEnts.reduce((s, e) => s + e.len * k, 0);

  // الفتحات: بلوكات على ليرات الشبابيك/الأبواب أو بأسماء كده، والمقاس من الخصائص أو الكلام اللي جنبها
  const openings = [];
  for (const b of ents.filter((e) => e.t === 'bk')) {
    const isWin = RX.win.test(b.l) || RX.win.test(b.n);
    const isDoor = !isWin && (RX.door.test(b.l) || RX.door.test(b.n));
    if (!isWin && !isDoor) continue;
    const dy = b.dy || {}; const at = b.at || {};
    const num = (o, rx) => { const key = Object.keys(o).find((x) => rx.test(x)); const v = key ? Number(o[key]) : NaN; return isFinite(v) ? v : null; };
    let w = num(dy, /width|عرض|^w$|length/i) ?? num(at, /width|عرض|^w$/i);
    let h = num(dy, /height|ارتفاع|^h$/i) ?? num(at, /height|ارتفاع|^h$/i);
    const fromTxt = sizeFrom(Object.values(at).join(' ')) || sizeFrom(b.n);
    if (w != null) w = Math.round(w * k * 100); // سم
    if (h != null) h = Math.round(h * k * 100);
    if (fromTxt) { w = w || fromTxt.w; h = h || fromTxt.h; }
    openings.push({ kind: isWin ? 'شباك' : 'باب', block: b.n, layer: b.l, width_cm: w, height_cm: h, tag: at.TAG || at.MARK || at.NO || '', scale: b.sx !== 1 || b.sy !== 1 ? [b.sx, b.sy] : undefined });
  }
  // كلام فيه مقاسات على ليرات الفتحات (زي W1 120x150) لو مفيش بلوكات
  const sizeTexts = texts.filter((t) => (RX.win.test(t.l) || RX.door.test(t.l) || /^[WDشب]\d/i.test(t.s)) && sizeFrom(t.s))
    .map((t) => ({ kind: RX.door.test(t.l) || /^D|^ب/i.test(t.s) ? 'باب' : 'شباك', text: t.s, ...sizeFrom(t.s) }));

  // الأسقف
  const ceil = ents.filter((e) => RX.ceil.test(e.l));
  const ceilAreas = ceil.filter((e) => e.t === 'pl' && e.c).map((e) => {
    const room = rooms.find((r) => e.p?.[0] && inside(e.p[0], r.e.p));
    return { area_m2: r2(e.a * k2), room: room ? (room.names[0] || '') : '' };
  });
  const ceilLines = r2(ceil.filter((e) => e.len && !(e.t === 'pl' && e.c)).reduce((s, e) => s + e.len * k, 0));

  // تجميع الفتحات حسب المقاس
  const group = {};
  for (const o of openings) { const key = `${o.kind} ${o.width_cm ?? '?'}×${o.height_cm ?? '?'}`; group[key] = (group[key] || 0) + 1; }

  return {
    file: raw.file,
    units: { insunits: raw.units, meter_per_unit: k, note: raw.units === 0 ? 'الرسمة من غير وحدات (INSUNITS=0)، افترضت مم. اتأكد من مقاس معروف.' : '' },
    scanned: `${raw.scanned}/${raw.total}`,
    rooms: roomRows,
    rooms_note: guessed ? 'مفيش ليرة أماكن واضحة، فخمنت الأماكن من الأشكال المقفولة. راجع الأسماء والمساحات.' : '',
    rooms_total_m2: r2(roomRows.reduce((s, r) => s + r.area_m2, 0)),
    walls: { layers: [...new Set(wallEnts.map((e) => e.l))], total_line_length_m: r2(wallLen), note: 'لو الحوائط مرسومة بخطين يبقى طول الحوائط الفعلي تقريبًا النص.' },
    openings_by_size: group,
    openings: openings.slice(0, 200),
    opening_texts: sizeTexts.slice(0, 100),
    ceilings: { areas: ceilAreas.slice(0, 100), total_area_m2: r2(ceilAreas.reduce((s, c) => s + c.area_m2, 0)), lines_m: ceilLines },
    dimensions: ents.filter((e) => e.t === 'dm').length,
    layers,
  };
}

module.exports = { summarize, sizeFrom, inside, cleanText };
