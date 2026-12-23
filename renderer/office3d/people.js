// الـ 11 موظف: كل واحد مجسم واحد بعضم (رسمة واحدة للكارت)، ووشه وهدومه مرسومين من صورته الأصلية.
(() => {
  const T = THREE, PI = Math.PI, lin = (c) => new T.Color(c).convertSRGBToLinear();
  window.PEOPLE = [
    { id: 'boussy', n: 'بوسي', r: 'مديرة المكتب', f: 1, skin: '#eeb692', hair: '#7e1f22', long: 1.15, lipstick: '#b03a48', top: 'blazer', c: '#93375f', in: '#2f4a92', pants: '#5c2440', shoe: '#2a1620', crown: 1, gold: 1, h: 1.0, real: 1 },
    { id: 'kiro', n: 'كيرو', r: 'ماركتينج', skin: '#eebc98', hair: '#2f211c', bald: 1, glasses: 1, smile: 2, top: 'argyle', c: '#8b8f98', in: '#c9ccd2', pants: '#8a7558', shoe: '#5a3a26', h: 1.0, real: 1 },
    { id: 'mohra', n: 'مهرة', r: 'خدمة العملاء', f: 1, skin: '#dca27a', hair: '#1b1d29', long: 1.1, lipstick: '#a8434c', headset: 1, top: 'plain', c: '#22222a', in: '#22222a', pants: '#2d5577', shoe: '#1c1c22', h: 0.97, badge: 1, real: 1 },
    { id: 'kareem', n: 'كريم', r: 'مهندس شوب دروينج', skin: '#d79b6e', hair: '#231713', bun: 1, helmet: '#eef2f6', beard: 'stubble', smile: 1, top: 'shirt', c: '#4d6a86', in: '#5b7995', pants: '#39424c', shoe: '#6b4a2c', h: 1.05, badge: 1, real: 1 },
    { id: 'sarah', n: 'سارة', r: 'إنتيريور ديزاينر', f: 1, skin: '#f4c9ad', hair: '#b9743f', updo: 1, glasses: 1, eye: '#5d8f80', top: 'blazer', c: '#4b4645', in: '#f6f2ea', pants: '#3b3736', shoe: '#2a2626', h: 1.01 },
    { id: 'simo', n: 'سيمو', r: 'بيرسونال أسيستنت', skin: '#c98d62', hair: '#1a1412', helmet: '#e9edf0', shades: 1, beard: 'full', smile: 2, top: 'vest', c: '#86c9a4', in: '#2c2c30', pants: '#565b61', shoe: '#7b4aa8', h: 1.02 },
    { id: 'mahmoud', n: 'محمود', r: 'محاسب', skin: '#efb894', hair: '#33241d', recede: 1, glasses: 1, beard: 'goatee', smile: -1, fat: 1.42, top: 'suspenders', c: '#f0c0cd', in: '#8a4fa3', pants: '#24242a', shoe: '#1d1d21', h: 0.99 },
    { id: 'mo', n: 'مو', r: 'سيلز', skin: '#f0bd97', hair: '#c25a1c', long: 0.95, wide: 1, beard: 'big', top: 'suit', c: '#4b4f59', in: '#7a2436', pants: '#454953', shoe: '#2c1d17', h: 1.09 },
    { id: 'ziko', n: 'زيكو', r: 'HR', skin: '#74472e', hair: '#17110f', buzz: 1, glasses: 1, beard: 'stubble', smile: 1, top: 'shirt', c: '#24405f', in: '#30506f', pants: '#6a6d72', shoe: '#2b1e18', h: 1.06, badge: 1 },
    { id: 'batman', n: 'باتمان', r: 'ريسبشن', skin: '#efbd99', hair: '#33241e', quiff: 1, top: 'shirt', c: '#8fafc2', in: '#a5c1d1', pants: '#33415a', shoe: '#e9e6e0', h: 1.02, badge: 1 },
    { id: 'farida', n: 'فريدة', r: 'ضيافة', f: 1, skin: '#a9683f', hair: '#2874ae', hijab: 1, smile: 2, top: 'plaid', c: '#e3b1b6', in: '#2a78b4', pants: '#b99b74', shoe: '#eae6df', h: 0.98 },
  ];

  // ---- الوشوش والهدوم في صورة واحدة ----
  const TW = 512, COLS = 4, ROWS = 3;
  function atlas() {
    const cv = document.createElement('canvas'); cv.width = TW * COLS; cv.height = TW * ROWS; const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    PEOPLE.forEach((p, i) => {
      x.save(); x.translate((i % COLS) * TW, (i / COLS | 0) * TW); x.lineCap = x.lineJoin = 'round';
      face(x, p); x.translate(0, 256); x.beginPath(); x.rect(0, 0, 512, 256); x.clip(); torso(x, p); x.restore();
    });
    const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding; t.anisotropy = 8; return t;
  }
  const ell = (x, a, b, r, q, c, rot = 0) => { x.fillStyle = c; x.beginPath(); x.ellipse(a, b, r, q, rot, 0, 7); x.fill(); };
  const line = (x, pts, w, c) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(pts[0], pts[1]); pts.length === 4 ? x.lineTo(pts[2], pts[3]) : x.quadraticCurveTo(...pts.slice(2)); x.stroke(); };
  function face(x, p) {                                          // 256x256، الوش من قدام
    x.save(); x.beginPath(); x.rect(0, 0, 256, 256); x.clip(); x.fillStyle = p.skin; x.fillRect(0, 0, 256, 256);
    const dark = new T.Color(p.skin).multiplyScalar(0.72).getStyle(), hc = p.hijab ? '#2b1a12' : p.hair;
    const g = x.createRadialGradient(128, 120, 50, 128, 128, 135); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(70,25,5,.13)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    ell(x, 74, 152, 20, 13, 'rgba(215,85,75,.2)'); ell(x, 182, 152, 20, 13, 'rgba(215,85,75,.2)');
    if (p.beard === 'big' || p.beard === 'full') { x.fillStyle = p.hair; x.beginPath(); x.moveTo(24, 120); x.quadraticCurveTo(52, 172, 92, 162); x.quadraticCurveTo(128, 148, 164, 162); x.quadraticCurveTo(204, 172, 232, 120); x.lineTo(232, 256); x.lineTo(24, 256); x.fill(); }
    if (p.beard === 'stubble') { x.globalAlpha = 0.42; x.fillStyle = p.hair; x.beginPath(); x.moveTo(30, 140); x.quadraticCurveTo(66, 184, 100, 168); x.quadraticCurveTo(128, 158, 156, 168); x.quadraticCurveTo(190, 184, 226, 140); x.lineTo(226, 256); x.lineTo(30, 256); x.fill(); x.globalAlpha = 1; }
    if (p.beard === 'goatee') { line(x, [100, 194, 100, 168, 128, 166], 13, p.hair); line(x, [156, 194, 156, 168, 128, 166], 13, p.hair); ell(x, 128, 218, 27, 17, p.hair); }
    for (const s of [-1, 1]) {
      const cx = 128 + s * 39, cy = 116;
      if (!p.shades) {
        ell(x, cx, cy, 20, 16, '#fff'); ell(x, cx + s * -1, cy + 1, 11.5, 12.5, p.eye || '#4a2c1a'); ell(x, cx, cy + 1, 6, 7, '#120a08'); ell(x, cx + 4, cy - 4, 3.6, 3.6, '#fff');
        line(x, [cx - 21, cy - 5, cx, cy - 24, cx + 21, cy - 5], p.f ? 7 : 4.5, '#20130f'); if (p.f) line(x, [cx + s * 20, cy - 6, cx + s * 30, cy - 15], 5, '#20130f');
      }
      const up = p.smile === -1 ? -s * 8 : 0; line(x, [cx - 22, cy - 33 + (s < 0 ? 4 : -2) + up, cx, cy - 44, cx + 22, cy - 33 + (s < 0 ? -2 : 4) + up], p.f ? 6.5 : 10, hc);
    }
    line(x, [118, 156, 128, 164, 138, 156], 5, dark);
    const my = 189;
    if (p.smile === 2) { x.fillStyle = '#7a2427'; x.beginPath(); x.moveTo(94, my - 8); x.quadraticCurveTo(128, my + 1, 162, my - 8); x.quadraticCurveTo(150, my + 28, 128, my + 28); x.quadraticCurveTo(106, my + 28, 94, my - 8); x.fill(); x.save(); x.clip(); x.fillStyle = '#fff'; x.fillRect(90, my - 12, 80, 19); x.restore(); }
    else if (p.smile === -1) line(x, [108, my + 5, 128, my - 7, 148, my + 5], 6, '#8a3a34');
    else if (p.lipstick) { x.fillStyle = p.lipstick; x.beginPath(); x.moveTo(100, my - 4); x.quadraticCurveTo(116, my - 13, 128, my - 7); x.quadraticCurveTo(140, my - 13, 156, my - 4); x.quadraticCurveTo(128, my + 24, 100, my - 4); x.fill(); line(x, [103, my - 3, 128, my + 7, 153, my - 3], 5, '#fff'); }
    else { line(x, [100, my - 5, 128, my + 13, 156, my - 5], 6.5, '#8a3a34'); if (p.smile) line(x, [108, my, 128, my + 9, 148, my], 6, '#fff'); }
    x.restore();
  }
  function torso(x, p) {                                         // 512x256 ملفوف حوالين الجسم، والنص (256) هو الصدر
    x.fillStyle = p.c; x.fillRect(0, 0, 512, 256);
    const poly = (c, ...a) => { x.fillStyle = c; x.beginPath(); x.moveTo(a[0], a[1]); for (let i = 2; i < a.length; i += 2) x.lineTo(a[i], a[i + 1]); x.fill(); };
    const sh = 'rgba(20,10,20,.32)', buttons = (c, y0 = 60) => { for (let i = 0; i < 5; i++) ell(x, 256, y0 + i * 38, 3.4, 4, c); };
    if (p.top === 'argyle') { for (let j = -1; j < 7; j++) for (let i = 0; i < 17; i++) { const a = i * 32 + (j % 2 ? 16 : 0), b = j * 40 + 10; poly((i + j) % 2 ? p.in : '#666b75', a, b - 22, a + 15, b, a, b + 22, a - 15, b); } x.fillStyle = '#5b606a'; x.fillRect(0, 0, 512, 22); x.fillRect(0, 236, 512, 20); }
    if (p.top === 'blazer' || p.top === 'suit') {
      const inner = p.top === 'suit' ? '#f7f5f0' : p.in; poly(inner, 214, 0, 298, 0, 262, 190, 250, 190); if (p.top === 'suit') poly(p.in, 247, 12, 265, 12, 270, 150, 256, 172, 242, 150);
      poly(new T.Color(p.c).multiplyScalar(1.22).getStyle(), 214, 0, 196, 60, 214, 78, 252, 186, 226, 0); poly(new T.Color(p.c).multiplyScalar(1.22).getStyle(), 298, 0, 316, 60, 298, 78, 260, 186, 286, 0);
      line(x, [256, 186, 256, 256], 3, sh); ell(x, 262, 204, 5, 5, '#1d1518');
      if (p.gold) { line(x, [218, 6, 256, 74, 294, 6], 15, '#d9a53a'); line(x, [226, 6, 256, 52, 286, 6], 6, '#2a8f96'); line(x, [214, 14, 256, 94, 298, 14], 4, '#b7372f'); ell(x, 322, 96, 11, 13, '#d9a53a'); }
    }
    if (p.top === 'shirt') { poly(p.in, 256, 34, 214, 0, 204, 36, 236, 54); poly(p.in, 256, 34, 298, 0, 308, 36, 276, 54); poly(p.skin, 226, 0, 286, 0, 256, 32); line(x, [256, 36, 256, 256], 3, sh); buttons('#e9edf0'); for (const a of [176, 290]) { x.strokeStyle = sh; x.lineWidth = 3; x.strokeRect(a, 92, 46, 50); } x.fillStyle = '#5a3a24'; x.fillRect(0, 240, 512, 16); x.fillStyle = '#cfcfcf'; x.fillRect(244, 240, 24, 16); }
    if (p.top === 'plain') { x.fillStyle = p.skin; x.beginPath(); x.ellipse(256, 0, 62, 34, 0, 0, 7); x.fill(); }
    if (p.badge) { x.fillStyle = '#fff'; x.fillRect(296, 82, 40, 22); x.fillStyle = '#7b8794'; x.fillRect(301, 89, 30, 3); x.fillRect(301, 96, 20, 3); }
    if (p.top === 'suspenders') { poly('#fff3f5', 256, 24, 214, 0, 208, 30, 238, 44); poly('#fff3f5', 256, 24, 298, 0, 304, 30, 274, 44); poly('#c0508f', 246, 20, 266, 20, 274, 170, 256, 192, 238, 170); x.save(); x.beginPath(); x.moveTo(246, 20); x.lineTo(266, 20); x.lineTo(274, 170); x.lineTo(256, 192); x.lineTo(238, 170); x.clip(); for (let i = 0; i < 10; i++) line(x, [230, 34 + i * 20, 282, 14 + i * 20], 7, '#5a63b8'); x.restore(); x.fillStyle = '#26262b'; for (const a of [186, 312, 60, 440]) x.fillRect(a, 0, 15, 256); x.fillRect(0, 234, 512, 22); }
    if (p.top === 'plaid') { x.fillStyle = 'rgba(180,110,125,.42)'; for (let i = 0; i < 512; i += 44) x.fillRect(i, 0, 16, 256); for (let j = 8; j < 256; j += 44) x.fillRect(0, j, 512, 16); poly(p.in, 176, 0, 336, 0, 346, 214, 166, 214); x.fillStyle = p.in; x.fillRect(0, 0, 120, 200); x.fillRect(392, 0, 120, 200); x.fillStyle = '#fff'; x.fillRect(290, 60, 34, 18); }
    if (p.top === 'vest') { x.fillStyle = p.in; x.fillRect(0, 0, 222, 256); x.fillRect(290, 0, 222, 256); for (const a of [192, 296]) { x.fillStyle = '#f08a4a'; x.fillRect(a - 14, 40, 44, 90); x.fillStyle = '#d9ef6a'; x.fillRect(a, 0, 15, 256); } x.fillStyle = '#d9ef6a'; x.fillRect(0, 150, 222, 15); x.fillRect(290, 150, 222, 15); line(x, [240, 4, 238, 70], 4, '#fff'); line(x, [272, 4, 274, 70], 4, '#fff'); }
  }

  // ---- العضم ----
  const B = ['root', 'spine', 'head', 'aL', 'fL', 'aR', 'fR', 'tL', 'kL', 'tR', 'kR'], BI = Object.fromEntries(B.map((b, i) => [b, i]));
  function build(p, idx, mat) {
    const P = [], Nn = [], Cc = [], UV = [], SI = [], SW = [], wide = p.fat || 1, sx = (p.f ? 0.156 : 0.182) * (1 + (wide - 1) * 0.35);
    const tx = (idx % COLS) * TW, ty = (idx / COLS | 0) * TW, uv = (a, b) => [(tx + a) / (TW * COLS), 1 - (ty + b) / (TW * ROWS)], WH = uv(384, 128);
    const add = (g, color, w, map) => {                         // w: اسم عضمة أو دالة (y) ترجع خليط
      if (!g.attributes.normal) g.computeVertexNormals(); g = g.index ? g.toNonIndexed() : g; const c = lin(color || '#ffffff'), a = g.attributes.position, n = g.attributes.normal;
      for (let i = 0; i < a.count; i++) {
        const x = a.getX(i), y = a.getY(i), z = a.getZ(i); P.push(x, y, z); Nn.push(n.getX(i), n.getY(i), n.getZ(i)); Cc.push(c.r, c.g, c.b); UV.push(...(map ? map(g, i, x, y, z) : WH));
        const q = typeof w === 'string' ? [[w, 1]] : w(y); SI.push(BI[q[0][0]], q[1] ? BI[q[1][0]] : 0, 0, 0); SW.push(q[0][1], q[1] ? q[1][1] : 0, 0, 0);
      }
    };
    const tube = (rings, seg = 14) => {                          // rings: [y, rx, rz, x, z]
      const v = [], ix = [], u = []; rings.forEach(([y, a, b, x = 0, z = 0], j) => { for (let i = 0; i <= seg; i++) { const t = i / seg * 2 * PI + PI; v.push(x + Math.sin(t) * a, y, z + Math.cos(t) * b); u.push(i / seg, j / (rings.length - 1)); } });
      for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setIndex(ix);
      if (rings[0][0] > rings[1][0]) for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.setIndex(ix); g.computeVertexNormals();
      const n = g.attributes.normal; for (let j = 0; j < rings.length; j++) { const a = j * (seg + 1), b = a + seg; const m = new T.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, m.x, m.y, m.z); n.setXYZ(b, m.x, m.y, m.z); } return g;
    };
    const ball = (r, x, y, z, a = 1, b = 1, c = 1, s = 12) => new T.SphereGeometry(r, s, Math.max(6, s * 0.75 | 0)).scale(a, b, c).translate(x, y, z);
    const mix = (hi, lo, y0, y1) => (y) => { const k = Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); return [[lo, 1 - k], [hi, k]]; };
    // الجسم
    const w0 = p.f ? 0.148 : 0.158, bl = wide;
    const body = [[0.9, w0 * bl, 0.112 * bl, 0, 0.012 * (bl - 1) * 8], [1.0, (p.f ? 0.132 : 0.155) * bl, 0.108 * bl, 0, 0.012 * (bl - 1) * 10], [1.12, (p.f ? 0.14 : 0.166) * (1 + (bl - 1) * 0.8), 0.112 * (1 + (bl - 1) * 0.7), 0, 0.02 * (bl - 1) * 4], [1.25, (p.f ? 0.158 : 0.186) * (1 + (bl - 1) * 0.4), (p.f ? 0.126 : 0.118) * (1 + (bl - 1) * 0.35), 0, 0.006], [1.34, (p.f ? 0.156 : 0.188) * (1 + (bl - 1) * 0.3), 0.1, 0, 0], [1.4, 0.115, 0.08, 0, -0.004], [1.435, 0.062, 0.062, 0, 0]];
    add(tube(body, 24), null, mix('spine', 'root', 0.94, 1.08), (g, i, x, y) => { const q = g.attributes.uv; return uv(4 + q.getX(i) * 504, 258 + (1.435 - y) / 0.535 * 252); });
    add(tube([[0.84, w0 * bl * 0.98, 0.115 * bl], [0.91, w0 * bl * 1.02, 0.116 * bl]], 18), p.pants, 'root'); add(ball(0.1, 0, 0.872, 0, 1.42 * bl, 0.75, 0.98 * bl), p.pants, 'root');
    if (['blazer', 'suit'].includes(p.top)) add(tube([[0.8, w0 * 1.13, 0.125], [0.95, w0 * 1.08, 0.121]], 20), p.c, 'root');
    if (p.top === 'vest') add(ball(0.1, 0, 1.4, -0.07, 1.25, 0.6, 0.8), p.c, 'spine');
    add(tube([[1.4, 0.053, 0.053], [1.5, 0.05, 0.052]], 12), p.hijab ? p.hair : p.skin, 'spine');
    // الدراعات والرجلين
    for (const [s, A, Fo, Th, K] of [[1, 'aL', 'fL', 'tL', 'kL'], [-1, 'aR', 'fR', 'tR', 'kR']]) {
      const X = s * sx, sl = p.top === 'plaid' ? '#e3b1b6' : p.top === 'argyle' ? '#8b8f98' : p.c, roll = p.top === 'shirt';
      add(tube([[1.385, 0.012, 0.02, X * 0.82], [1.37, 0.042, 0.05, X * 0.88], [1.335, 0.057, 0.062, X * 0.96], [1.28, 0.057, 0.06, X * 1.02], [1.2, 0.05, 0.053, X * 1.07], [1.09, 0.044, 0.046, X * 1.1], ...(roll ? [[1.03, 0.047, 0.048, X * 1.1]] : [[0.98, 0.041, 0.041, X * 1.1], [0.865, 0.036, 0.036, X * 1.1]])], 12), sl, mix(A, Fo, 1.05, 1.13));
      if (roll) add(tube([[1.045, 0.036, 0.036, X * 1.1], [0.85, 0.027, 0.027, X * 1.1]], 10), p.skin, Fo); else if (['suit', 'suspenders'].includes(p.top)) add(tube([[0.875, 0.031, 0.031, X * 1.1], [0.852, 0.031, 0.031, X * 1.1]], 10), '#fff', Fo);
      add(ball(0.042, X * 1.1, 0.815, 0.004, 0.75, 1.15, 1), p.skin, Fo); add(ball(0.014, X * 1.1 - s * 0.012, 0.825, 0.04, 1, 1.8, 1, 6), p.skin, Fo);
      const hx = s * 0.082 * (1 + (wide - 1) * 0.5), lw = 1 + (wide - 1) * 0.45;
      add(tube([[0.9, 0.082 * lw, 0.092 * lw, hx], [0.75, 0.076 * lw, 0.084 * lw, hx], [0.52, 0.056, 0.06, hx], [0.44, 0.053, 0.056, hx], [0.1, 0.045, 0.048, hx, -0.004]], 12), p.pants, mix(Th, K, 0.42, 0.54));
      add(ball(0.055, hx, 0.045, 0.045, 0.85, 0.82, 1.95, 12), p.shoe, K);
    }
    // الراس (أكبر سنة من الطبيعي علشان يبان من فوق وقريب من صورهم)
    const HY = 1.615, hw = p.f ? 0.122 : 0.127, hh = 0.158, hd = 0.132, shape = (g) => { const a = g.attributes.position; for (let i = 0; i < a.count; i++) { const y = a.getY(i), k = y < 0 ? 1 - (p.f ? 0.27 : 0.18) * y * y : 1; a.setXYZ(i, a.getX(i) * hw * k, HY + y * hh, a.getZ(i) * hd * (y < 0 ? 1 - 0.1 * y * y : 1)); } g.computeBoundingSphere(); return g; };
    add(shape(new T.SphereGeometry(1, 20, 20, 0, PI)), null, 'head', (g, i, x, y) => uv(128 + x / hw * 118, 128 - (y - HY) / hh * 122)); add(shape(new T.SphereGeometry(1, 16, 16, PI, PI)), p.skin, 'head');
    add(ball(0.017, 0, HY - 0.018, hd * 0.985, 0.85, 1.25, 1, 8), p.skin, 'head');
    if (!p.hijab) for (const s of [-1, 1]) add(ball(0.027, s * hw * 0.98, HY - 0.008, -0.005, 0.5, 1.15, 0.8, 8), p.skin, 'head');
    const cap = (rad, th, tilt, c, dy = 0, dz = 0, sxx = 1) => add(new T.SphereGeometry(1, 24, 14, 0, 2 * PI, 0, th).rotateX(-tilt).scale(hw * rad * sxx, hh * rad, hd * rad).translate(0, HY + dy, dz), c, 'head');
    if (p.long) {
      const L = p.long, h = p.hair, q = p.wide ? 0.98 : 1; cap(1.12, 1.62, 0.62, h, 0.006, -0.008);
      add(tube([[HY + 0.05, hw * 1.12, 0.1, 0, -0.045], [HY - 0.06, hw * 1.3 * q, 0.1, 0, -0.06], [HY - 0.17, hw * 1.42 * q, 0.092, 0, -0.075], [HY - 0.27 * L, hw * 1.38 * q, 0.075, 0, -0.09], [HY - 0.36 * L, hw * 1.05, 0.05, 0, -0.1], [HY - 0.41 * L, 0.03, 0.02, 0, -0.1]], 18), h, 'head');
      for (const s of [-1, 1]) { const X = s * hw * (p.wide ? 0.95 : 1); add(tube([[HY + 0.1, 0.03, 0.05, X * 0.8, 0.035], [HY + 0.03, 0.03, 0.05, X * 1.07, 0.03], [HY - 0.07, 0.036, 0.05, X * 1.16, 0.02], [HY - 0.16, 0.04, 0.048, X * 1.13, 0.045], [HY - 0.25 * L, 0.038, 0.042, X * 1.2, 0.065], [HY - 0.33 * L, 0.024, 0.03, X * 1.08, 0.075], [HY - 0.38 * L, 0.004, 0.006, X * 1.1, 0.07]], 12), h, 'head'); }
      for (const s of [-1, 1]) add(ball(0.06, s * 0.05, HY + 0.135, 0.062, 1.15, 0.5, 0.8, 10), h, 'head');
    }
    if (p.quiff) { cap(1.1, 1.55, 0.62, p.hair); for (const [a, b, c, r] of [[-0.06, 0.12, 0.085, 0.045], [-0.015, 0.142, 0.09, 0.052], [0.04, 0.135, 0.085, 0.05], [0.078, 0.108, 0.06, 0.042], [0, 0.16, 0.02, 0.07]]) add(ball(r, a, HY + b, c, 1.2, 0.75, 1, 9), p.hair, 'head'); }
    if (p.buzz) cap(1.035, 1.5, 0.6, p.hair); if (p.bald) { cap(1.05, 1.32, 0.88, p.hair); } if (p.recede) cap(1.06, 1.36, 0.78, p.hair);
    if (p.updo) { cap(1.09, 1.58, 0.6, p.hair, 0.004); add(ball(0.075, 0, HY + 0.075, -0.13, 1.1, 0.95, 0.85), p.hair, 'head'); for (const s of [-1, 1]) { add(ball(0.05, s * 0.058, HY + 0.125, 0.068, 1.25, 0.55, 0.9, 10), p.hair, 'head'); add(ball(0.015, s * hw * 1.02, HY - 0.05, 0.05, 0.6, 4, 0.8, 7), p.hair, 'head'); } }
    if (p.bun) { cap(1.05, 1.55, 0.75, p.hair); for (let i = 0; i < 7; i++) add(ball(0.04, Math.cos(i * 2.4) * 0.035, HY - 0.05 + Math.sin(i * 2.4) * 0.045, -0.165, 1, 1, 1, 7), p.hair, 'head'); }
    if (p.beard === 'big') add(ball(0.08, 0, HY - 0.118, 0.05, 1.12, 0.92, 0.88), p.hair, 'head'); if (p.beard === 'full') { add(ball(0.066, 0, HY - 0.128, 0.058, 1.1, 0.6, 0.8), p.hair, 'head'); cap(1.05, 1.55, 0.75, p.hair); }
    if (p.hijab) { const h = p.hair; add(new T.SphereGeometry(1, 28, 18, 0, 2 * PI, 0, 2.12).rotateX(-PI / 2 + 0.16).scale(hw * 1.17, hh * 1.13, hd * 1.15).translate(0, HY - 0.002, -0.006), h, 'head'); add(tube([[HY - 0.06, hw * 1.05, 0.12, 0, -0.012], [HY - 0.15, 0.1, 0.105, 0, 0.008], [1.42, 0.115, 0.115, 0, 0.006], [1.36, 0.19, 0.135, 0, 0.006], [1.27, 0.2, 0.146, 0, 0.004], [1.2, 0.17, 0.142, 0, 0.006]], 20), h, mix('head', 'spine', 1.42, 1.47)); add(ball(0.05, 0.03, 1.405, 0.105, 1.6, 0.7, 0.7), new T.Color(h).multiplyScalar(0.85).getStyle(), 'spine'); }
    if (p.helmet) { const c = p.helmet; add(new T.SphereGeometry(1, 26, 12, 0, 2 * PI, 0, 1.6).scale(0.152, 0.15, 0.166).translate(0, HY + 0.045, -0.004), c, 'head'); add(new T.CylinderGeometry(1, 1, 0.014, 28).scale(0.163, 1, 0.182).translate(0, HY + 0.046, 0.012), new T.Color(c).multiplyScalar(0.88).getStyle(), 'head'); for (const a of [-0.045, 0, 0.045]) add(new T.TorusGeometry(0.153, 0.009, 6, 20, PI).rotateY(PI / 2).scale(1, 0.98, 1.06).translate(a, HY + 0.045, -0.004), '#fff', 'head'); }
    if (p.glasses || p.shades) for (const s of [-1, 1]) { const c = '#1c1c20', X = s * 0.0425; add(new T.TorusGeometry(0.0285, 0.0042, 6, 18).scale(1.08, 0.88, 1).rotateY(s * 0.28).translate(X, HY + 0.014, hd * 0.99), c, 'head'); add(new T.BoxGeometry(0.004, 0.006, 0.13).translate(s * hw * 1.02, HY + 0.018, 0.045), c, 'head'); if (s > 0) add(new T.BoxGeometry(0.026, 0.005, 0.005).translate(0, HY + 0.017, hd * 1.045), c, 'head'); if (p.shades) add(ball(0.029, X, HY + 0.012, hd * 0.95, 1.05, 0.86, 0.45, 12), '#17181c', 'head'); }
    if (p.crown) { add(new T.TorusGeometry(1, 0.05, 6, 30).rotateX(PI / 2 - 0.12).scale(hw * 1.13, 0.16, hd * 1.14).translate(0, HY + 0.082, -0.004), '#d9a53a', 'head'); add(ball(0.013, 0, HY + 0.098, hd * 1.1, 1, 1.7, 0.7, 8), '#2a9aa0', 'head'); for (const s of [-1, 1]) add(new T.TorusGeometry(0.014, 0.003, 5, 12).translate(s * hw * 1.03, HY - 0.05, 0.03), '#d9a53a', 'head'); }
    if (p.headset) { add(new T.TorusGeometry(1, 0.075, 6, 24, PI).scale(hw * 1.2, hh * 1.2, 0.13).translate(0, HY + 0.01, 0), '#33353c', 'head'); for (const s of [-1, 1]) add(ball(0.036, s * hw * 1.17, HY - 0.005, 0.004, 0.6, 1.1, 1, 10), '#4a4d56', 'head'); add(new T.CylinderGeometry(0.004, 0.004, 0.12, 5).rotateX(1.2).translate(-hw * 1.05, HY - 0.055, 0.065), '#222', 'head'); add(ball(0.011, -hw * 0.95, HY - 0.075, 0.122, 1, 1, 1, 6), '#222', 'head'); }

    const g = new T.BufferGeometry(); for (const [k, a, n] of [['position', P, 3], ['normal', Nn, 3], ['color', Cc, 3], ['uv', UV, 2], ['skinWeight', SW, 4]]) g.setAttribute(k, new T.Float32BufferAttribute(a, n)); g.setAttribute('skinIndex', new T.Uint16BufferAttribute(SI, 4));
    const bone = {}, mk = (n, par, x, y, z = 0) => { const b = bone[n] = new T.Bone(); b.position.set(x, y, z); par && bone[par].add(b); };
    const hx = 0.082 * (1 + (wide - 1) * 0.5);
    mk('root', null, 0, 0.92); mk('spine', 'root', 0, 0.08); mk('head', 'spine', 0, 0.47); mk('aL', 'spine', sx, 0.33); mk('fL', 'aL', sx * 0.07, -0.24); mk('aR', 'spine', -sx, 0.33); mk('fR', 'aR', -sx * 0.07, -0.24); mk('tL', 'root', hx, -0.04); mk('kL', 'tL', 0, -0.4); mk('tR', 'root', -hx, -0.04); mk('kR', 'tR', 0, -0.4);
    const mesh = new T.SkinnedMesh(g, mat); mesh.add(bone.root); mesh.updateMatrixWorld(true); mesh.bind(new T.Skeleton(B.map((b) => bone[b]))); mesh.frustumCulled = false; mesh.castShadow = false;
    return { mesh, bone };
  }

  // ---- الوضعيات: كل وضعية بترجع زوايا، وبنمشي ناحيتها بنعومة ----
  const s = Math.sin, POSE = {
    idle: (t) => ({ y: 0.92, sp: 0.02, sr: s(t * 0.7) * 0.015, hy: s(t * 0.43) * 0.3, hx: s(t * 0.9) * 0.03, aL: [0.03 + s(t * 1.1) * 0.02, 0.1], aR: [0.03 - s(t * 1.1) * 0.02, -0.1], fL: -0.2, fR: -0.2 }),
    walk: (t) => { const p = t * 7.4, k = s(p); return { y: 0.915 + Math.abs(Math.cos(p)) * 0.02, sp: 0.05, sr: k * 0.03, sy: k * 0.07, aL: [k * 0.5, 0.08], aR: [-k * 0.5, -0.08], fL: -0.35, fR: -0.35, tL: -k * 0.52, tR: k * 0.52, kL: Math.max(0, s(p + 2)) * 0.85, kR: Math.max(0, s(p + 2 + Math.PI)) * 0.85 }; },
    sit: (t) => ({ y: 0.5, sp: 0.02, hy: s(t * 0.5) * 0.35, hx: 0.05, aL: [-0.5, 0.06], aR: [-0.5, -0.06], fL: -0.85, fR: -0.85, tL: -1.5, tR: -1.5, kL: 1.45, kR: 1.45 }),
    type: (t) => ({ y: 0.5, sp: 0.1, hy: s(t * 0.37) * 0.12, hx: 0.08 + s(t * 0.6) * 0.04, aL: [-0.62 + s(t * 11) * 0.012, 0.02], aR: [-0.62 + s(t * 13 + 1) * 0.012, -0.02], fL: -0.98 + s(t * 17) * 0.05, fR: -0.98 + s(t * 15 + 2) * 0.05, tL: -1.5, tR: -1.5, kL: 1.45, kR: 1.45 }),
    talkSit: (t) => ({ y: 0.5, sp: 0.03, hy: s(t * 0.8) * 0.28, hx: s(t * 2.1) * 0.06, aL: [-0.5, 0.1], aR: [-0.75 + s(t * 2.3) * 0.2, -0.18], fL: -0.9, fR: -1.25 + s(t * 3.1) * 0.35, tL: -1.5, tR: -1.5, kL: 1.45, kR: 1.45 }),
    talk: (t) => ({ y: 0.92, sp: 0.03, hy: s(t * 0.7) * 0.15, hx: s(t * 2) * 0.05, aL: [-0.25 + s(t * 1.7) * 0.12, 0.14], aR: [-0.55 + s(t * 2.4) * 0.22, -0.16], fL: -0.9 + s(t * 2) * 0.2, fR: -1.15 + s(t * 2.9) * 0.35 }),
    cup: (t) => { const d = Math.max(0, s(t * 0.8) - 0.75) * 4; return { y: 0.92, sp: 0.02 - d * 0.05, hy: s(t * 0.5) * 0.25 * (1 - d), hx: -d * 0.12, aL: [0.04, 0.1], aR: [-0.45 - d * 0.65, -0.06], fL: -0.2, fR: -1.35 - d * 0.75, cup: 1 }; },
    carry: (t) => { const w = POSE.walk(t); return { ...w, aR: [-0.5, -0.06], fR: -1.2, aL: [-0.5, 0.06], fL: -1.2, cup: 1 }; },
    ping: (t) => ({ y: 0.88, sp: 0.18, sy: s(t * 3.4) * 0.3, hy: s(t * 1.7) * 0.15, aL: [-0.4, 0.2], aR: [-0.75 + s(t * 3.4) * 0.6, -0.35], fL: -1.1, fR: -0.8, tL: -0.28, tR: 0.12, kL: 0.4, kR: 0.25 }),
    work: (t) => ({ y: 0.92, sp: 0.24, hx: 0.2, hy: s(t * 0.6) * 0.15, aL: [-0.7, 0.05], aR: [-0.75 + s(t * 4) * 0.12, -0.05], fL: -0.55, fR: -0.6 + s(t * 4) * 0.15 }),
  };
  const KEYS = ['y', 'sp', 'sr', 'sy', 'hx', 'hy', 'aLx', 'aLz', 'aRx', 'aRz', 'fL', 'fR', 'tL', 'tR', 'kL', 'kR'];

  window.makePeople = (scene) => {
    const map = atlas(), mat = new T.MeshLambertMaterial({ vertexColors: true, map }), out = {};
    const bc = document.createElement('canvas'); bc.width = bc.height = 64; const q = bc.getContext('2d'), rg = q.createRadialGradient(32, 32, 2, 32, 32, 31); rg.addColorStop(0, 'rgba(30,12,4,.6)'); rg.addColorStop(1, 'rgba(30,12,4,0)'); q.fillStyle = rg; q.fillRect(0, 0, 64, 64);
    const bm = new T.MeshBasicMaterial({ map: new T.CanvasTexture(bc), transparent: true, depthWrite: false }), bg = new T.PlaneGeometry(0.95, 0.95).rotateX(-PI / 2), cupG = new T.CylinderGeometry(0.036, 0.029, 0.085, 12), cupM = new T.MeshLambertMaterial({ color: '#c94f78' }), hitG = new T.CylinderGeometry(0.32, 0.32, 1.9, 6), hitM = new T.MeshBasicMaterial({ visible: false });
    PEOPLE.forEach((p, i) => {
      const { mesh, bone } = build(p, i, mat), g = new T.Group(); g.add(mesh); mesh.scale.setScalar(p.h); const blob = new T.Mesh(bg, bm); blob.position.y = 0.012; blob.renderOrder = 1; g.add(blob);
      const cup = new T.Mesh(cupG, cupM); cup.position.set(0.02, -0.29, 0.05); cup.rotation.x = 1.45; cup.visible = false; bone.fR.add(cup);
      const hit = new T.Mesh(hitG, hitM); hit.position.y = 0.95; hit.userData.id = p.id; g.add(hit); scene.add(g);
      const cur = {}; KEYS.forEach((k) => (cur[k] = k === 'y' ? 0.92 : 0)); let t = i * 13.7;
      out[p.id] = { p, g, hit, bone, update(dt, pose, snap, rate = 1) {
        t += dt * rate; const o = POSE[pose](t), k = snap ? 1 : 1 - Math.exp(-dt * 9);
        const to = { ...o, aLx: o.aL[0], aLz: o.aL[1], aRx: o.aR[0], aRz: o.aR[1] }; for (const n of KEYS) cur[n] += ((to[n] || 0) - cur[n]) * k;
        // وهو قاعد: القعدة بارتفاع الكرسي مهما كان طوله
        const b = bone, sit = Math.min(1, Math.max(0, (0.92 - cur.y) / 0.42)); b.root.position.y = cur.y + sit * (0.53 / p.h - 0.5); b.root.rotation.set(0, 0, cur.sr); b.spine.rotation.set(cur.sp, cur.sy, 0); b.head.rotation.set(cur.hx, cur.hy, 0);
        b.aL.rotation.set(cur.aLx, 0, cur.aLz); b.aR.rotation.set(cur.aRx, 0, cur.aRz); b.fL.rotation.x = cur.fL; b.fR.rotation.x = cur.fR; b.tL.rotation.x = cur.tL; b.tR.rotation.x = cur.tR; b.kL.rotation.x = cur.kL; b.kR.rotation.x = cur.kR; cup.visible = !!o.cup;
      } };
    });
    return out;
  };
})();
