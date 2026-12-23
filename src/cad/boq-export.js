// محرك حصر الكميات الهندسي (AutoCAD Takeoff / Plan JSON -> BOQ Excel .xlsx + Markdown)
// Pure JS — يعتمد فقط على مكتبة xlsx الموجودة أصلاً في package.json (zero native modules).
const fs = require('fs');
const path = require('path');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const WET_TYPES = new Set(['حمام', 'مطبخ', 'غسيل']);
// نفس أرقام assets/knowledge/boq-methods.md (قرار إسلام): أي تغيير هناك يتعمل هنا
const TILE_WASTE = 0.10;
const AC_TABLE = [[16, 1.5], [24, 2.25], [32, 3], [45, 4], [60, 5]]; // [لحد كام م²، حصان]
const OUTDOOR_TYPES = new Set(['بلكونة']);
// برا الباقة الأساسية: بتتحط في ورقة لوحدها علشان هامش التشطيب الأساسي يفضل واضح
const EXTRA_CATS = new Set(['الألوميتال والشاترز', 'أعمال إضافية']);

// الأسعار الإرشادية من supplier-prices.json. بنحط سعر بس للبند اللي سعره بنفس وحدته بالظبط، والباقي بيفضل فاضي
function loadPrices(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file || path.join(__dirname, '..', '..', 'assets', 'knowledge', 'supplier-prices.json'), 'utf8'));
    return { updated: j.updated || '', get: (tab, key) => Number(j.items.find((x) => x.tab === tab && x.key === key)?.price) || 0 };
  } catch { return null; }
}
function refPrice(prices, tab, key, basis) {
  const price = prices?.get(tab, key) || 0;
  return price ? { ref: r2(price), basis: `${basis} · ${prices.updated}` } : {};
}
function acRef(prices, breakdown) {
  let sum = 0; let n = 0;
  for (const [hp, count] of breakdown) {
    const price = prices?.get('hvmp', `سبليت|${hp}`) || prices?.get('hvmp', `كونسيلد|${hp}`) || 0;
    if (!price) return {};
    sum += price * count; n += count;
  }
  return n ? { ref: r2(sum / n), basis: `متوسط الأجهزة (سبليت لحد 3 حصان، وكونسيلد للأكبر) من غير تركيب · ${prices.updated}` } : {};
}

// قدرة التكييف (حصان) للوحدة الواحدة حسب المساحة. أكبر من 60 م² بتتقسم على أكتر من وحدة (acUnits)
function estimateAcHp(areaM2, type) {
  if (WET_TYPES.has(type) || OUTDOOR_TYPES.has(type) || type === 'طرقة' || areaM2 < 6) return 0;
  const perUnit = areaM2 / acUnits(areaM2);
  return AC_TABLE.find(([max]) => perUnit <= max)[1];
}
function acUnits(areaM2) {
  return Math.max(1, Math.ceil(areaM2 / AC_TABLE[AC_TABLE.length - 1][0]));
}

// تقدير عدد سبوتات الإضاءة حسب المساحة وشدة الإضاءة (تقريبي: 150-300 lux)
function estimateSpots(areaM2, type) {
  if (areaM2 <= 0) return 0;
  const lux = type === 'مطبخ' ? 300 : type === 'حمام' ? 200 : type === 'طرقة' ? 100 : 150;
  const lumensNeeded = areaM2 * lux * 1.25;
  const lumensPerSpot = 550; // سبوت ليد 7W-9W
  return Math.max(1, Math.round(lumensNeeded / lumensPerSpot));
}

// تحويل plan.json إلى نفس شكل مخرجات takeoff.js (لو الأوتوكاد مقفول وإسلام رفع بلان JSON)
function takeoffFromPlan(plan = {}) {
  const polyMetrics = (pts = []) => {
    let a = 0; let p = 0;
    for (let i = 0; i < pts.length; i++) {
      const q1 = pts[i]; const q2 = pts[(i + 1) % pts.length];
      a += q1[0] * q2[1] - q2[0] * q1[1];
      p += Math.hypot(q2[0] - q1[0], q2[1] - q1[1]);
    }
    return { area_m2: r2(Math.abs(a) / 2e6), perimeter_m: r2(p / 1000) };
  };
  const guessType = (name = '') => {
    if (/حمام|bath|wc|toilet/i.test(name)) return 'حمام';
    if (/مطبخ|kitchen/i.test(name)) return 'مطبخ';
    if (/ريسبشن|صالة|living|reception/i.test(name)) return 'ريسبشن';
    if (/طرقة|ممر|corridor|hall/i.test(name)) return 'طرقة';
    if (/بلكون|تراس|balcon/i.test(name)) return 'بلكونة';
    return 'أوضة';
  };
  const rooms = (plan.rooms || []).map((rm) => {
    const m = polyMetrics(rm.polygon || []);
    return { name: rm.name || rm.id, type: guessType(rm.name), area_m2: m.area_m2, perimeter_m: m.perimeter_m, layer: 'IBK-ROOM' };
  });
  const wallLen = (plan.walls || []).reduce((s, w) => s + Math.hypot((w.b?.[0] || 0) - (w.a?.[0] || 0), (w.b?.[1] || 0) - (w.a?.[1] || 0)) / 1000, 0);
  const openings = (plan.openings || []).map((o) => ({
    kind: o.type === 'window' ? 'شباك' : 'باب',
    block: o.id,
    width_cm: Math.round((o.width || 900) / 10),
    height_cm: Math.round((o.height || (o.type === 'window' ? 1500 : 2100)) / 10),
  }));
  const group = {};
  for (const o of openings) { const k = `${o.kind} ${o.width_cm}×${o.height_cm}`; group[k] = (group[k] || 0) + 1; }
  return {
    file: plan.name || 'plan.json',
    units: { insunits: 4, meter_per_unit: 0.001, note: '' },
    rooms,
    rooms_total_m2: r2(rooms.reduce((s, x) => s + x.area_m2, 0)),
    walls: { layers: ['IBK-WALL'], total_line_length_m: r2(wallLen), double_line: false },
    openings,
    openings_by_size: group,
    opening_texts: [],
    ceilings: { areas: [], total_area_m2: 0, lines_m: 0 },
  };
}

// الحساب الهندسي الحتمي للكميات من مخرجات takeoff.js
function computeBoq(takeoff, opts = {}) {
  const heightM = Number(opts.ceilingHeightM) || 3.0;
  const heightAssumed = !opts.ceilingHeightM;
  const coastal = !!opts.coastal;
  const prices = loadPrices(opts.pricesFile);
  const rooms = takeoff?.rooms || [];
  const assumptions = [];
  if (heightAssumed) assumptions.push(`ارتفاع السقف الصافي مفترض ${heightM} متر (افتراضي — يرجى التأكيد).`);
  if (takeoff?.units?.note) assumptions.push(takeoff.units.note);
  if (takeoff?.rooms_note) assumptions.push(takeoff.rooms_note);
  if (coastal) assumptions.push('تم تطبيق اشتراطات الساحل الشمالي (جبس أخضر مقاوم للرطوبة لكامل الوحدة).');

  // 1. الفتحات (شبابيك وأبواب)
  const rawOpenings = (takeoff?.openings || []).length
    ? takeoff.openings
    : (takeoff?.opening_texts || []).map((t) => ({ kind: t.kind, width_cm: t.w, height_cm: t.h, block: t.text }));

  let winAreaM2 = 0; let winCount = 0;
  let doorAreaM2 = 0; let doorCount = 0; let doorWidthSumM = 0;
  const openingSummary = {};

  const noSize = rawOpenings.filter((o) => !Number(o.width_cm) || !Number(o.height_cm)).length;
  if (noSize) assumptions.push(`${noSize} فتحة من غير مقاس واضح في اللوحة، اتحسبت بمقاس افتراضي (شباك 120×150 / باب 90×210).`);
  const unknown = rooms.filter((r) => !r.type || r.type === 'غير معروف').map((r) => r.name);
  if (unknown.length) assumptions.push(`فراغات نوعها مش معروف واتحسبت غرف جافة (افتراضي): ${unknown.slice(0, 10).join('، ')}.`);

  for (const o of rawOpenings) {
    const isWin = o.kind === 'شباك';
    const wCm = Number(o.width_cm) || (isWin ? 120 : 90);
    const hCm = Number(o.height_cm) || (isWin ? 150 : 210);
    const area = (wCm / 100) * (hCm / 100);
    const key = `${o.kind} ${wCm}×${hCm} سم`;
    if (!openingSummary[key]) openingSummary[key] = { kind: o.kind, size: `${wCm}×${hCm} سم`, count: 0, unit_area_m2: r2(area), total_area_m2: 0 };
    openingSummary[key].count += 1;
    openingSummary[key].total_area_m2 = r2(openingSummary[key].total_area_m2 + area);
    if (isWin) { winCount++; winAreaM2 += area; }
    else { doorCount++; doorAreaM2 += area; doorWidthSumM += wCm / 100; }
  }
  if (!rawOpenings.length) assumptions.push('لم يتم العثور على بلوكات أو نصوص فتحات (شبابيك/أبواب)؛ لم يُخصم مسطح فتحات من الحوائط (افتراضي).');

  // 2. تحليل الغرف
  let dryFloorM2 = 0; let dryPerimM = 0;
  let wetFloorM2 = 0; let wetPerimM = 0; let kitchenFloorM2 = 0;
  let outdoorFloorM2 = 0; let outdoorPerimM = 0;
  let totalSpots = 0;
  const acBreakdown = {};
  const roomRows = [];

  for (const rm of rooms) {
    const area = Number(rm.area_m2) || 0;
    const perim = Number(rm.perimeter_m) || 0;
    const type = rm.type || 'أوضة';
    const isWet = WET_TYPES.has(type);
    const isOut = OUTDOOR_TYPES.has(type);
    const wallGross = perim * heightM;
    const hp = estimateAcHp(area, type);
    const units = hp ? acUnits(area) : 0;
    const spots = estimateSpots(area, type);
    totalSpots += spots;
    if (hp > 0) acBreakdown[`${hp} حصان`] = (acBreakdown[`${hp} حصان`] || 0) + units;

    if (isWet) { wetFloorM2 += area; wetPerimM += perim; if (type === 'مطبخ') kitchenFloorM2 += area; }
    else if (isOut) { outdoorFloorM2 += area; outdoorPerimM += perim; }
    else { dryFloorM2 += area; dryPerimM += perim; }

    roomRows.push({
      name: rm.name,
      type,
      area_m2: r2(area),
      perimeter_m: r2(perim),
      wall_gross_m2: r2(wallGross),
      ac_hp: units > 1 ? `${units} وحدة × ${hp}` : hp || '—',
      est_spots: spots,
      gypsum_type: coastal ? 'أخضر مقاوم للرطوبة' : type === 'مطبخ' ? 'أحمر مقاوم للحريق' : isWet ? 'أخضر مقاوم للرطوبة' : 'أبيض عادي',
    });
  }

  const totalRoomAreaM2 = r2(dryFloorM2 + wetFloorM2 + outdoorFloorM2);
  const totalOpeningsAreaM2 = r2(winAreaM2 + doorAreaM2);

  if (Object.keys(acBreakdown).length) assumptions.push('قدرات التكييف محسوبة لسقف حوالي 3 م من غير زيادة الحر (زوّد 15% للدور الأخير أو واجهة الشمس أو المطبخ المفتوح).');

  // 3. الحوائط والمباني
  const rawWallLenM = Number(takeoff?.walls?.total_line_length_m) || 0;
  const isDoubleLine = takeoff?.walls?.double_line !== false; // الأوتوكاد غالباً خطين للحيطة
  const estWallCenterLenM = rawWallLenM > 0 ? r2(isDoubleLine ? rawWallLenM / 2 : rawWallLenM) : r2((dryPerimM + wetPerimM) * 0.65);
  if (rawWallLenM > 0 && isDoubleLine) assumptions.push('تم قسمة إجمالي طول خطوط الحوائط على 2 باعتبار الحوائط مرسومة بخطين (افتراضي).');
  if (rawWallLenM === 0) assumptions.push('لم تُرصد ليرة حوائط واضحة؛ تم تقدير طول الحوائط من محيط الغرف (افتراضي).');
  const wallMasonryNetM2 = r2(Math.max(0, estWallCenterLenM * heightM - totalOpeningsAreaM2));

  // 4. المحارة والدهانات
  const dryWallsNetM2 = r2(Math.max(0, dryPerimM * heightM - totalOpeningsAreaM2 * 0.8));
  const wetWallsNetM2 = r2(Math.max(0, wetPerimM * Math.min(heightM, 2.8) - totalOpeningsAreaM2 * 0.2));
  const plasterTotalM2 = r2(dryWallsNetM2 + wetWallsNetM2 + totalRoomAreaM2);
  const paintWallsM2 = dryWallsNetM2;
  const paintCeilingsM2 = r2(dryFloorM2 + wetFloorM2);
  const paintTotalM2 = r2(paintWallsM2 + paintCeilingsM2);

  // 5. الأرضيات والسيراميك والوزر والعزل
  const dryFloorWithWasteM2 = r2(dryFloorM2 * (1 + TILE_WASTE));
  const skirtingM = r2(Math.max(0, dryPerimM - doorWidthSumM));
  const wetFloorWithWasteM2 = r2(wetFloorM2 * (1 + TILE_WASTE));
  const wetWallTileWithWasteM2 = r2(wetWallsNetM2 * (1 + TILE_WASTE));
  const outdoorFloorWithWasteM2 = r2(outdoorFloorM2 * (1 + TILE_WASTE));
  const waterproofingM2 = r2((wetFloorM2 + outdoorFloorM2) + (wetPerimM + outdoorPerimM) * 0.25);

  // 6. الجبس بورد وبيوت النور
  const ceilDrawnM2 = Number(takeoff?.ceilings?.total_area_m2) || 0;
  const ceilLinesM = Number(takeoff?.ceilings?.lines_m) || 0;
  const gypsumWhiteM2 = coastal ? 0 : r2((ceilDrawnM2 > 0 ? Math.max(0, ceilDrawnM2 - wetFloorM2) : dryFloorM2) * 1.1);
  const gypsumGreenM2 = coastal ? r2((ceilDrawnM2 > 0 ? ceilDrawnM2 : (dryFloorM2 + wetFloorM2)) * 1.1) : r2((wetFloorM2 - kitchenFloorM2) * 1.1);
  const gypsumRedM2 = coastal ? 0 : r2(kitchenFloorM2 * 1.1);
  const lightCoveM = ceilLinesM > 0 ? r2(ceilLinesM) : r2(dryPerimM * 0.75);
  if (ceilDrawnM2 === 0) assumptions.push('لا توجد ليرة أسقف مرسومة (IBK-CEIL)؛ تم افتراض جبس بورد فلات لكامل مسطح الغرف + بيت نور 75% من محيط الغرف الجافة (افتراضي).');

  // جدول بنود الـ BOQ الموحّد
  const boqItems = [
    { cat: 'أعمال المباني', item: 'حوائط ومباني (صافي بعد خصم الفتحات)', unit: 'م²', qty: wallMasonryNetM2, waste: '—', note: `طول محوري تقديري ${estWallCenterLenM} م.ط × ارتفاع ${heightM} م` },
    { cat: 'أعمال البياض', item: 'محارة حوائط وأسقف (داخلي)', unit: 'م²', qty: plasterTotalM2, waste: '—', note: heightAssumed ? 'افتراضي بارتفاع 3 م' : '' },
    { cat: 'العزل المائي', item: 'عزل مائي للحمامات والمطبخ والبلكونات + وزرة 25 سم', unit: 'م²', qty: waterproofingM2, waste: '—', note: 'سيكا / أنسومات معتمد' },
    { cat: 'الأرضيات والسيراميك', item: 'أرضيات الغرف والريسبشن والطرقة (بورسلين/سيراميك/HDF)', unit: 'م²', qty: dryFloorWithWasteM2, waste: `${TILE_WASTE * 100}%`, note: `صافي المسطح ${r2(dryFloorM2)} م²` },
    { cat: 'الأرضيات والسيراميك', item: 'وزر أرضيات للغرف والريسبشن', unit: 'م.ط', qty: skirtingM, waste: '—', note: 'المحيط بعد خصم عروض الأبواب' },
    { cat: 'الأرضيات والسيراميك', item: 'سيراميك أرضيات حمامات ومطبخ', unit: 'م²', qty: wetFloorWithWasteM2, waste: `${TILE_WASTE * 100}%`, note: `صافي ${r2(wetFloorM2)} م²` },
    { cat: 'الأرضيات والسيراميك', item: 'سيراميك حوائط حمامات ومطبخ (حتى 2.8 م)', unit: 'م²', qty: wetWallTileWithWasteM2, waste: `${TILE_WASTE * 100}%`, note: `صافي ${r2(wetWallsNetM2)} م²` },
    ...(outdoorFloorM2 > 0 ? [{ cat: 'الأرضيات والسيراميك', item: 'سيراميك بلكونات وتراس (خارجي مانع للانزلاق)', unit: 'م²', qty: outdoorFloorWithWasteM2, waste: `${TILE_WASTE * 100}%`, note: `صافي ${r2(outdoorFloorM2)} م²` }] : []),
    ...(gypsumWhiteM2 > 0 ? [{ cat: 'الأسقف والجبس بورد', item: 'جبس بورد أبيض عادي (ريسبشن وغرف)', unit: 'م²', qty: gypsumWhiteM2, waste: '10%', note: ceilDrawnM2 ? 'من ليرة الأسقف' : 'افتراضي لكامل المسطح الجاف', ...refPrice(prices, 'gyp', 'أبيض', 'سعر اللوح بس') }] : []),
    ...(gypsumGreenM2 > 0 ? [{ cat: 'الأسقف والجبس بورد', item: 'جبس بورد أخضر مقاوم للرطوبة (حمامات/غسيل/ساحل)', unit: 'م²', qty: gypsumGreenM2, waste: '10%', note: coastal ? 'ساحل شمالي: كامل الوحدة أخضر' : 'مناطق رطبة', ...refPrice(prices, 'gyp', 'أخضر (ضد الرطوبة)', 'سعر اللوح بس') }] : []),
    ...(gypsumRedM2 > 0 ? [{ cat: 'الأسقف والجبس بورد', item: 'جبس بورد أحمر مقاوم للحريق (مطبخ)', unit: 'م²', qty: gypsumRedM2, waste: '10%', note: 'المطبخ', ...refPrice(prices, 'gyp', 'أحمر (ضد الحريق)', 'سعر اللوح بس') }] : []),
    { cat: 'الأسقف والجبس بورد', item: 'بيوت نور ومجاري إضاءة مخفية (LED Cove)', unit: 'م.ط', qty: lightCoveM, waste: '—', note: ceilLinesM ? 'من ليرة الأسقف' : 'تقديري 75% من محيط الجاف (افتراضي)' },
    { cat: 'أعمال الدهانات', item: 'دهانات حوائط جافة (تأسيس سيلر + 3 معجون + بطانة + وشين)', unit: 'م²', qty: paintWallsM2, waste: '—', note: 'دهانات الجزيرة / جوتن — بعد خصم الفتحات والمناطق الرطبة' },
    { cat: 'أعمال الدهانات', item: 'دهانات أسقف (داخلي كامل)', unit: 'م²', qty: paintCeilingsM2, waste: '—', note: 'إجمالي مسطح الأسقف' },
    { cat: 'أعمال الدهانات', item: 'إجمالي مسطح الدهانات (حوائط + أسقف)', unit: 'م²', qty: paintTotalM2, waste: '—', note: 'للمراجعة بس: مجموع البندين اللي فوق، ما يتسعرش معاهم', review: true },
    { cat: 'الألوميتال والشاترز', item: 'شبابيك وبلكونات ألوميتال (إجمالي المسطح)', unit: 'م²', qty: r2(winAreaM2), waste: '—', note: `العدد: ${winCount} شباك` },
    { cat: 'النجارة والأبواب', item: 'أبواب خشب / مصفحة (إجمالي العدد)', unit: 'عدد', qty: doorCount, waste: '—', note: `إجمالي مسطح ${r2(doorAreaM2)} م²` },
    { cat: 'الكهرباء والإضاءة', item: 'سبوتات إضاءة LED غاطسة (تقديري حسب الـ Lux)', unit: 'عدد', qty: totalSpots, waste: '—', note: 'تقدير أولي لحين اعتماد لوحة الكهرباء (افتراضي)' },
    { cat: 'التكييفات', item: 'تكييفات (توزيع القدرات التقديري حسب المساحة)', unit: 'وحدة', qty: Object.values(acBreakdown).reduce((a, b) => a + b, 0), waste: '—', note: Object.entries(acBreakdown).map(([k, v]) => `${v} × ${k}`).join(' ، ') || '—', ...acRef(prices, Object.entries(acBreakdown).map(([k, v]) => [parseFloat(k), v])) },
    { cat: 'الألوميتال والشاترز', item: 'شاترز للشبابيك (لو العميل طلبها)', unit: 'م²', qty: r2(winAreaM2), waste: '—', note: 'نفس مسطح الشبابيك' },
  ];

  return {
    project: opts.project || takeoff?.file || 'مشروع بدون اسم',
    generatedAt: new Date().toISOString(),
    ceilingHeightM: heightM,
    totalRoomAreaM2,
    boqItems,
    rooms: roomRows,
    openings: Object.values(openingSummary),
    assumptions,
    // بيانات جاهزة للربط مع حاسبة الكميات (boq_save)
    calculatorSeed: {
      paint: { area: Math.round(totalRoomAreaM2), h: heightM },
      tile: { dry: dryFloorWithWasteM2, wetFloor: wetFloorWithWasteM2, wetWall: wetWallTileWithWasteM2 },
      gypsum: { white: gypsumWhiteM2, green: gypsumGreenM2, red: gypsumRedM2, cove: lightCoveM },
    },
  };
}

// تصدير ملف Excel حقيقي (.xlsx) + ملف تقرير Markdown (.md) في outDir
function exportBoqFiles(boqData, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const safeProj = String(boqData.project || 'boq').replace(/[^\w\u0600-\u06ff-]+/g, '_').slice(0, 40);
  // ملف جديد كل مرة: إسلام ممكن يكون كتب أسعاره في القديم أو فاتحه في إكسيل
  const first = `BOQ-${safeProj}-${stamp}`;
  let baseName = first;
  for (let n = 2; ['.xlsx', '.md'].some((x) => fs.existsSync(path.join(outDir, baseName + x))); n++) baseName = `${first}-${n}`;
  const xlsxPath = path.join(outDir, `${baseName}.xlsx`);
  const mdPath = path.join(outDir, `${baseName}.md`);

  const core = boqData.boqItems.filter((x) => !EXTRA_CATS.has(x.cat));
  const extras = [...boqData.boqItems.filter((x) => EXTRA_CATS.has(x.cat)), { cat: 'أعمال إضافية', item: 'أي أعمال تانية خارج الباقة (اكتبها هنا)', unit: '', qty: '', waste: '—', note: '' }];

  // 1. Excel Workbook via xlsx (موجود في package.json)
  let xlsxOk = false;
  let xlsxError = '';
  try {
    const XLSX = require('xlsx');
    const wb = XLSX.utils.book_new();
    // عمود "سعر الوحدة" فاضي لإسلام، والإجمالي بيتحسب لوحده أول ما يكتب السعر. الإرشادي جنبه للمقارنة بس.
    const priced = (items) => {
      const ws = XLSX.utils.json_to_sheet(items.map((x, i) => ({
        'م': i + 1,
        'التصنيف': x.cat,
        'البند': x.item,
        'الوحدة': x.unit,
        'الكمية': x.qty,
        'نسبة الهالك': x.waste,
        'إرشادي (ج.م)': x.ref || '',
        'إجمالي إرشادي (ج.م)': x.ref ? r2(x.ref * x.qty) : '',
        'سعر الوحدة (ج.م)': '',
        'الإجمالي (ج.م)': '',
        'ملاحظات': x.note,
        'أساس السعر الإرشادي': x.ref ? `خامات بس: ${x.basis}` : '',
      })));
      items.forEach((x, i) => { if (!x.review) ws[`J${i + 2}`] = { t: 's', v: '', f: `IF(I${i + 2}="","",E${i + 2}*I${i + 2})` }; });
      const end = items.length + 1;
      XLSX.utils.sheet_add_aoa(ws, [['', '', 'الإجمالي (الإرشادي مجموع البنود اللي ليها سعر بس)', '', '', '', '', r2(items.reduce((t, x) => t + (x.ref ? x.ref * x.qty : 0), 0)) || '', '', { t: 'n', v: 0, f: `SUM(J2:J${end})` }]], { origin: -1 });
      ws['!cols'] = [{ wch: 5 }, { wch: 20 }, { wch: 46 }, { wch: 8 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 38 }, { wch: 46 }];
      return ws;
    };
    XLSX.utils.book_append_sheet(wb, priced(core), 'حصر الكميات BOQ');
    XLSX.utils.book_append_sheet(wb, priced(extras), 'خارج الباقة الأساسية');

    const s2 = XLSX.utils.json_to_sheet(boqData.rooms.map((rm, i) => ({
      'م': i + 1,
      'الفراغ': rm.name,
      'النوع': rm.type,
      'المساحة (م²)': rm.area_m2,
      'المحيط (م.ط)': rm.perimeter_m,
      'مسطح الحوائط القائم (م²)': rm.wall_gross_m2,
      'نوع الجبس': rm.gypsum_type,
      'التكييف المقترح': rm.ac_hp,
      'سبوتات تقديرية': rm.est_spots,
    })));
    s2['!cols'] = [{ wch: 5 }, { wch: 22 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 20 }, { wch: 20 }, { wch: 16 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, s2, 'جدول الفراغات');

    const s3 = XLSX.utils.json_to_sheet((boqData.openings.length ? boqData.openings : [{ kind: '—', size: 'لا توجد فتحات مرصودة', count: 0, unit_area_m2: 0, total_area_m2: 0 }]).map((o) => ({
      'النوع': o.kind,
      'المقاس': o.size,
      'العدد': o.count,
      'مساحة الوحدة (م²)': o.unit_area_m2,
      'إجمالي المساحة (م²)': o.total_area_m2,
    })));
    XLSX.utils.book_append_sheet(wb, s3, 'الفتحات والأبواب');

    const s4 = XLSX.utils.json_to_sheet([
      { 'المعلومة': 'المشروع', 'القيمة': boqData.project },
      { 'المعلومة': 'تاريخ الحصر', 'القيمة': stamp },
      { 'المعلومة': 'إجمالي مسطح الغرف (م²)', 'القيمة': boqData.totalRoomAreaM2 },
      { 'المعلومة': 'ارتفاع السقف المستخدم (م)', 'القيمة': boqData.ceilingHeightM },
      ...boqData.assumptions.map((a, i) => ({ 'المعلومة': `افتراض / ملاحظة ${i + 1}`, 'القيمة': a })),
    ]);
    s4['!cols'] = [{ wch: 28 }, { wch: 70 }];
    XLSX.utils.book_append_sheet(wb, s4, 'الافتراضات والملاحظات');

    XLSX.writeFile(wb, xlsxPath);
    xlsxOk = true;
  } catch (err) { xlsxError = String(err?.message || err); /* التقرير بيتعمل برضه */ }

  // 2. Markdown Report
  const mdLines = [
    `# حصر كميات مبدئي (BOQ) — ${boqData.project}`,
    `> التاريخ: ${stamp} | إجمالي المسطح المرصود: **${boqData.totalRoomAreaM2} م²** | ارتفاع السقف: **${boqData.ceilingHeightM} م**`,
    '',
    '## 1. ملخص البنود والكميات',
    '| # | التصنيف | البند | الوحدة | الكمية | الهالك | إرشادي ج.م (خامات بس) | ملاحظات |',
    '|---|---|---|---|---:|---|---:|---|',
    ...core.map((x, i) => `| ${i + 1} | ${x.cat} | ${x.item} | ${x.unit} | **${x.qty}** | ${x.waste} | ${x.ref || '—'} | ${x.note} |`),
    '',
    '### خارج الباقة الأساسية',
    '| التصنيف | البند | الوحدة | الكمية | ملاحظات |',
    '|---|---|---|---:|---|',
    ...extras.filter((x) => x.qty !== '').map((x) => `| ${x.cat} | ${x.item} | ${x.unit} | ${x.qty} | ${x.note} |`),
    '',
    '## 2. تفاصيل الفراغات',
    '| الفراغ | النوع | المساحة م² | المحيط م.ط | التكييف المقترح | سبوتات | الجبس |',
    '|---|---|---:|---:|---|---:|---|',
    ...boqData.rooms.map((rm) => `| ${rm.name} | ${rm.type} | ${rm.area_m2} | ${rm.perimeter_m} | ${rm.ac_hp} | ${rm.est_spots} | ${rm.gypsum_type} |`),
    '',
    '## 3. الافتراضات والملاحظات الهندسية',
    ...(boqData.assumptions.length ? boqData.assumptions.map((a) => `- ${a}`) : ['- لا توجد افتراضات إضافية.']),
  ];
  fs.writeFileSync(mdPath, mdLines.join('\n'), 'utf8');

  return { xlsxPath: xlsxOk ? xlsxPath : '', xlsxError, mdPath, baseName };
}

module.exports = { computeBoq, exportBoqFiles, takeoffFromPlan, estimateAcHp, estimateSpots };
