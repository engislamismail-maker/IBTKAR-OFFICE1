// مبنى ابتكار: دورين وسلم. كل الحاجات الثابتة بتتجمع في كام مجسم بس علشان تبقى خفيفة على الجهاز.
(() => {
  const T = THREE, U = 3.2, W = 9, D = 6.5, DECK = -1;       // U ارتفاع الدور التاني، DECK حد الدور التاني من قدام
  const lin = (c) => new T.Color(c).convertSRGBToLinear();
  const C = { wood: '#b98a5a', oak: '#c99d6b', dark: '#4a2c1c', red: '#8f2038', redDark: '#741a2d', cream: '#efe8dc', white: '#f7f4ee', black: '#24252a', metal: '#3a3c42', steel: '#aab0b6', leather: '#6b3a22', sofa: '#a59a8b', leaf: '#3f7d3a', leaf2: '#5a9a45', pot: '#f3efe7', pink: '#c94f78' };

  // ---- مجمّع مجسمات: لون على كل نقطة، وفي الآخر مجسم واحد ----
  class Bag {
    constructor() { this.p = []; this.n = []; this.c = []; this.m = new T.Matrix4(); }
    at(x, y, z, ry, fn) { const old = this.m.clone(); this.m.multiply(new T.Matrix4().makeRotationY(ry || 0).setPosition(x, y, z)); fn(this); this.m.copy(old); return this; }
    geo(g, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shade = 0.16) {
      g = g.index ? g.toNonIndexed() : g; g.computeBoundingBox();
      const y0 = g.boundingBox.min.y, h = Math.max(1e-4, g.boundingBox.max.y - y0), col = lin(color);
      const M = this.m.clone().multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz)).setPosition(x, y, z)), N = new T.Matrix3().getNormalMatrix(M);
      const P = g.attributes.position, Q = g.attributes.normal, v = new T.Vector3();
      for (let i = 0; i < P.count; i++) {
        const k = 1 - shade + shade * (P.getY(i) - y0) / h;       // أغمق من تحت: ظل تلامس رخيص
        v.fromBufferAttribute(P, i).applyMatrix4(M); this.p.push(v.x, v.y, v.z);
        v.fromBufferAttribute(Q, i).applyMatrix3(N).normalize(); this.n.push(v.x, v.y, v.z);
        this.c.push(col.r * k, col.g * k, col.b * k);
      }
      return this;
    }
    box(w, h, d, c, x, y, z, ry = 0) { return this.geo(new T.BoxGeometry(w, h, d), c, x, y + h / 2, z, 0, ry); }     // y = القاعدة
    cyl(r1, r2, h, c, x, y, z, s = 16) { return this.geo(new T.CylinderGeometry(r1, r2, h, s), c, x, y + h / 2, z); }
    ball(r, c, x, y, z, sx = 1, sy = 1, sz = 1, s = 10) { return this.geo(new T.SphereGeometry(r, s, Math.max(5, s * 0.7 | 0)).scale(sx, sy, sz), c, x, y, z, 0, 0, 0, 0.3); }
    mesh(mat) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
      const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; return m;
    }
  }

  // ---- شبكة المشي (من السكيل: A* مع تنعيم الطريق) ----
  class Nav {
    constructor(x0, z0, x1, z1, r = 0.2) { Object.assign(this, { x0, z0, r }); this.c = Math.ceil((x1 - x0) / r); this.w = Math.ceil((z1 - z0) / r); this.g = new Uint8Array(this.c * this.w); }
    block(x0, x1, z0, z1, pad = 0.2, v = 1) {
      for (let j = 0; j < this.w; j++) for (let i = 0; i < this.c; i++) {
        const x = this.x0 + (i + 0.5) * this.r, z = this.z0 + (j + 0.5) * this.r;
        if (x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad) this.g[j * this.c + i] = v;
      }
    }
    ij(x, z) { return [Math.floor((x - this.x0) / this.r), Math.floor((z - this.z0) / this.r)]; }
    ok(i, j) { return i >= 0 && j >= 0 && i < this.c && j < this.w && !this.g[j * this.c + i]; }
    free(x, z) { return this.ok(...this.ij(x, z)); }
    near(x, z) {
      let b = null, bd = 1e9; const [a, c] = this.ij(x, z);
      if (this.ok(a, c)) return { x, z, i: a, j: c };
      for (let j = c - 9; j <= c + 9; j++) for (let i = a - 9; i <= a + 9; i++) if (this.ok(i, j)) { const X = this.x0 + (i + 0.5) * this.r, Z = this.z0 + (j + 0.5) * this.r, d = (X - x) ** 2 + (Z - z) ** 2; if (d < bd) { bd = d; b = { x: X, z: Z, i, j }; } }
      return b;
    }
    los(a, b) { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.08); for (let k = 0; k <= n; k++) if (!this.free(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n)) return false; return true; }
    find(ax, az, bx, bz) {
      const A = this.near(ax, az), B = this.near(bx, bz); if (!A || !B) return null;
      if (this.los(A, B)) return [A, B];
      const s = A.j * this.c + A.i, e = B.j * this.c + B.i, G = new Map([[s, 0]]), from = new Map(), done = new Set(), open = [[0, s]];
      while (open.length) {
        let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
        const cur = open.splice(bi, 1)[0][1]; if (cur === e) break; if (done.has(cur)) continue; done.add(cur);
        const ci = cur % this.c, cj = cur / this.c | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if ((!di && !dj) || !this.ok(ci + di, cj + dj) || (di && dj && (!this.ok(ci + di, cj) || !this.ok(ci, cj + dj)))) continue;
          const n = (cj + dj) * this.c + ci + di, g = G.get(cur) + Math.hypot(di, dj);
          if (g < (G.get(n) ?? 1e9)) { G.set(n, g); from.set(n, cur); open.push([g + Math.hypot(ci + di - B.i, cj + dj - B.j), n]); }
        }
      }
      if (!from.has(e)) return null;
      const pts = [B]; for (let k = from.get(e); k !== undefined && k !== s; k = from.get(k)) pts.push({ x: this.x0 + (k % this.c + 0.5) * this.r, z: this.z0 + ((k / this.c | 0) + 0.5) * this.r });
      pts.push(A); pts.reverse();
      const out = [A]; let i = 0; while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !this.los(pts[i], pts[j])) j--; out.push(pts[j]); i = j; }
      return out;
    }
  }

  const ROOMS = [
    { k: 'boss', n: 'مكتب المدير', f: 1, x: [-9, -4.7], z: [-6.5, -2.3], l: [-6.9, -2.65] },
    { k: 'meet', n: 'أوضة الاجتماعات', f: 1, x: [-4.6, -0.4], z: [-6.5, -2.3], l: [-3, -2.7] },
    { k: 'simo', n: 'مكتب سيمو', f: 1, x: [-0.4, 2.6], z: [-6.5, -2.3], l: [1.1, -2.7] },
    { k: 'shop', n: 'الورشة', f: 1, x: [2.6, 9], z: [-6.5, -1], l: [5.8, -1.7] },
    { k: 'acc', n: 'الحسابات', f: 0, x: [-9, -4.8], z: [-6.5, -1], l: [-7.4, -1.6] },
    { k: 'lib', n: 'مكتبة الخامات', f: 0, x: [-4.8, 1.8], z: [-6.5, -1], l: [-1.6, -2.2] },
    { k: 'bar', n: 'البار', f: 0, x: [1.8, 5.2], z: [-1, 5], l: [3.4, 5.3] },
    { k: 'desks', n: 'مكاتب الفريق', f: 0, x: [5.2, 9], z: [-1, 5], l: [7.1, 5.3] },
    { k: 'rec', n: 'الريسبشن', f: 0, x: [-9, -3.6], z: [1.4, 6.5], l: [-6.3, 5.9] },
    { k: 'ping', n: 'البينج بونج', f: 0, x: [-3.4, 1], z: [1.4, 6], l: [-1.3, 5.9] },
  ];

  window.buildWorld = (scene, img) => {
    const mat = new T.MeshLambertMaterial({ vertexColors: true });
    const glass = new T.MeshLambertMaterial({ color: '#bcd6dc', transparent: true, opacity: 0.17, depthWrite: false, side: T.DoubleSide });
    const nav = [new Nav(-W, -D, W, D), new Nav(-W, -D, W, 0.3)], obs = [[], []];
    const ob = (f, x0, x1, z0, z1, pad) => { nav[f].block(x0, x1, z0, z1, pad); obs[f].push([x0, x1, z0, z1]); };
    const F = [0, 1].map(() => ({ g: new T.Group(), b: new Bag(), back: new Bag(), right: new Bag(), glass: new Bag() }));
    const spots = {}, spot = (id, f, x, z, ry, sit, o = {}) => (spots[id] = { id, f, x, z, ry, sit, y: f * U, occ: null, ...o });
    const g = F[0].b, u = F[1].b, PI = Math.PI;

    // ===== قطع الفرش =====
    const chair = (b, x, y, z, ry, c = C.black) => b.at(x, y, z, ry, () => {
      for (let i = 0; i < 5; i++) b.at(0, 0, 0, i * PI * 0.4, () => b.box(0.05, 0.05, 0.28, C.metal, 0, 0.02, 0.13));
      b.cyl(0.03, 0.03, 0.36, C.steel, 0, 0.06, 0, 8).box(0.46, 0.08, 0.44, c, 0, 0.39, 0);
      b.geo(new T.BoxGeometry(0.42, 0.52, 0.06), c, 0, 0.78, -0.25, -0.12).box(0.05, 0.03, 0.26, C.metal, -0.27, 0.62, 0).box(0.05, 0.03, 0.26, C.metal, 0.27, 0.62, 0);
    });
    const plain = (b, x, y, z, ry, c = C.black) => b.at(x, y, z, ry, () => {
      for (const [a, d] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.035, 0.45, 0.035, C.metal, a * 0.18, 0, d * 0.17);
      b.box(0.42, 0.05, 0.4, c, 0, 0.43, 0).geo(new T.BoxGeometry(0.4, 0.34, 0.04), c, 0, 0.76, -0.2, -0.1);
    });
    const scr = [[], []];                                       // شاشات: [x,y,z,ry,w,h,رقم الصورة]
    const desk = (f, x, z, ry, kind, w = 1.5, top = C.oak) => {  // الموظف عند z=-0.75 وباصص ناحية +z
      const b = F[f].b, y = f * U;
      b.at(x, y, z, ry, () => {
        b.box(w, 0.05, 0.72, top, 0, 0.7, 0);
        for (const s of [-1, 1]) b.box(0.05, 0.7, 0.62, C.black, s * (w / 2 - 0.08), 0, 0);
        b.box(w - 0.2, 0.34, 0.03, top, 0, 0.34, 0.28);
        b.box(0.62, 0.38, 0.03, C.black, -0.05, 0.86, 0.17).box(0.05, 0.14, 0.05, C.metal, -0.05, 0.75, 0.18).box(0.24, 0.015, 0.16, C.metal, -0.05, 0.75, 0.18);
        b.box(0.4, 0.02, 0.13, '#d9d9d6', -0.05, 0.75, -0.14).ball(0.03, '#d9d9d6', 0.26, 0.76, -0.12, 1, 0.6, 1.4, 6);
        b.cyl(0.035, 0.03, 0.09, C.pink, -w / 2 + 0.22, 0.75, -0.05, 10).box(0.2, 0.03, 0.27, '#f2efe8', w / 2 - 0.26, 0.75, -0.05, 0.15);
      });
      const s = Math.sin(ry), c = Math.cos(ry), L = (a, d) => [x + a * c + d * s, z - a * s + d * c], [sx, sz] = L(-0.05, 0.15), [px, pz] = L(-0.05, -0.72);
      scr[f].push([sx, y + 1.05, sz, ry + PI, 0.58, 0.34, kind]);
      chair(b, px, y, pz, ry);
      const r = Math.abs(s) > 0.5 ? [0.36, w / 2] : [w / 2, 0.36]; ob(f, x - r[0], x + r[0], z - r[1], z + r[1], 0.12);
      ob(f, px - 0.2, px + 0.2, pz - 0.2, pz + 0.2, 0.08);
      return { x: px, z: pz, ry };
    };
    const plant = (b, x, y, z, s = 1, f = null) => {
      b.at(x, y, z, x * 7, () => {
        b.cyl(0.2 * s, 0.14 * s, 0.36 * s, C.pot, 0, 0, 0, 14).cyl(0.18 * s, 0.18 * s, 0.02, '#4b3424', 0, 0.35 * s, 0, 14);
        for (let i = 0; i < 13; i++) {
          const a = i * 2.4, t = 0.35 + (i % 4) * 0.2, L = (0.62 - (i % 3) * 0.08) * s;
          b.at(0, 0.36 * s, 0, a, () => b.geo(new T.SphereGeometry(1, 6, 5).scale(0.085 * s, L / 2, 0.02 * s), i % 2 ? C.leaf : C.leaf2, 0, Math.cos(t) * L * 0.55, Math.sin(t) * L * 0.55, t, 0, 0, 0.35));
        }
      });
      if (f !== null) ob(f, x - 0.18, x + 0.18, z - 0.18, z + 0.18, 0.1);
    };
    const sofa = (f, x, z, ry, w = 1.7, c = C.sofa) => {
      const b = F[f].b; b.at(x, f * U, z, ry, () => {
        b.box(w, 0.24, 0.8, c, 0, 0.08, 0).box(w - 0.36, 0.12, 0.62, '#b8ad9d', 0, 0.32, 0.06).box(w, 0.5, 0.2, c, 0, 0.3, -0.32);
        for (const s of [-1, 1]) b.box(0.18, 0.34, 0.8, c, s * (w / 2 - 0.09), 0.26, 0);
      });
      const r = Math.abs(Math.sin(ry)) > 0.5 ? [0.4, w / 2] : [w / 2, 0.4]; ob(f, x - r[0], x + r[0], z - r[1], z + r[1], 0.05);
    };
    const round = (f, x, z, r = 0.42) => { F[f].b.cyl(r, r, 0.04, C.oak, x, f * U + 0.7, z, 24).cyl(0.03, 0.03, 0.7, C.black, x, f * U, z, 8).cyl(0.24, 0.26, 0.03, C.black, x, f * U, z, 16); ob(f, x - r * 0.8, x + r * 0.8, z - r * 0.8, z + r * 0.8, 0.12); };
    const slats = (b, x0, x1, y, h, z, c = C.wood) => { b.box(x1 - x0, h, 0.04, C.dark, (x0 + x1) / 2, y, z); for (let x = x0 + 0.05; x < x1; x += 0.13) b.box(0.075, h, 0.05, c, x, y, z + 0.04); };
    const pane = (f, x0, x1, z, h = 2.5) => {                    // إزاز بحلق اسود على محور x
      const b = F[f].b, y = f * U; F[f].glass.box(x1 - x0, h, 0.02, '#fff', (x0 + x1) / 2, y, z);
      b.box(x1 - x0, 0.05, 0.05, C.black, (x0 + x1) / 2, y + h, z).box(x1 - x0, 0.05, 0.05, C.black, (x0 + x1) / 2, y, z);
      const n = Math.max(1, Math.round((x1 - x0) / 1.1)); for (let i = 0; i <= n; i++) b.box(0.045, h, 0.05, C.black, x0 + (x1 - x0) * i / n, y, z);
      ob(f, x0, x1, z - 0.04, z + 0.04, 0.14);
    };
    const paneZ = (f, x, z0, z1, h = 2.5) => {
      const b = F[f].b, y = f * U; F[f].glass.box(0.02, h, z1 - z0, '#fff', x, y, (z0 + z1) / 2);
      b.box(0.05, 0.05, z1 - z0, C.black, x, y + h, (z0 + z1) / 2).box(0.05, 0.05, z1 - z0, C.black, x, y, (z0 + z1) / 2);
      const n = Math.max(1, Math.round((z1 - z0) / 1.2)); for (let i = 0; i <= n; i++) b.box(0.05, h, 0.045, C.black, x, y, z0 + (z1 - z0) * i / n);
      ob(f, x - 0.04, x + 0.04, z0, z1, 0.14);
    };
    const rail = (x0, z0, x1, z1) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 0.16), ry = Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i <= n; i++) u.box(0.022, 0.92, 0.022, C.black, x0 + (x1 - x0) * i / n, U, z0 + (z1 - z0) * i / n);
      u.box(0.06, 0.05, L, C.black, (x0 + x1) / 2, U + 0.92, (z0 + z1) / 2, ry);
    };

    // ===== الهيكل =====
    const base = new Bag();
    base.box(2 * W + 0.5, 0.3, 2 * D + 0.5, C.cream, 0, -0.32, 0);
    g.box(2 * W + 0.3, 0.2, 0.16, C.cream, 0, 0, D + 0.07).box(0.16, 0.2, D - DECK, C.cream, W + 0.07, 0, (D + DECK) / 2).box(0.16, 0.2, D * 2, C.cream, -W - 0.07, 0, 0);
    F[0].back.box(2 * W + 0.3, U - 0.2, 0.2, C.cream, 0, 0, -D - 0.1); F[0].right.box(0.2, U - 0.2, DECK + D, C.cream, W + 0.1, 0, (DECK - D) / 2);
    F[1].back.box(2 * W + 0.3, 2.75, 0.2, C.cream, 0, U, -D - 0.1).box(2 * W + 0.4, 0.06, 0.26, C.wood, 0, U + 2.75, -D - 0.1);
    F[1].right.box(0.2, 2.75, DECK + D, C.cream, W + 0.1, U, (DECK - D) / 2).box(0.26, 0.06, DECK + D, C.wood, W + 0.1, U + 2.75, (DECK - D) / 2);
    u.box(2 * W + 0.3, 0.2, DECK + D + 0.1, C.black, 0, U - 0.21, (DECK - D) / 2).box(1.3, 0.2, 1.25, C.black, 1, U - 0.21, -0.4);
    u.box(0.12, 0.45, DECK + D, C.cream, -W - 0.05, U, (DECK - D) / 2);
    for (const x of [-4.8, 1.8]) { g.box(0.16, U - 0.2, 0.16, C.black, x, 0, DECK - 0.1); ob(0, x - 0.08, x + 0.08, DECK - 0.2, DECK); }
    rail(-W, DECK, 0.4, DECK); rail(1.6, DECK, W, DECK); rail(1.6, DECK, 1.6, 0.2); rail(0.4, 0.2, 1.6, 0.2);
    // السلم: من (‎-4.6) تحت لحد (0.4) فوق
    const N = 16;
    for (let i = 0; i < N; i++) u.box(0.34, 0.06, 1.1, C.oak, -4.6 + (i + 0.5) * 5 / N, (i + 1) * U / N - 0.06, -0.4);
    const sl = Math.hypot(5, U), an = Math.atan2(U, 5);
    for (const z of [-0.97, 0.17]) {
      u.geo(new T.BoxGeometry(sl, 0.22, 0.05), C.black, -2.1, U / 2 - 0.06, z, 0, 0, an).geo(new T.BoxGeometry(sl, 0.05, 0.05), C.black, -2.1, U / 2 + 0.95, z, 0, 0, an);
      for (let i = 0; i <= 10; i++) u.box(0.022, 0.95, 0.022, C.black, -4.6 + i / 2, i / 10 * U, z);
    }
    ob(0, -4.6, 0.4, -1, 0.2, 0.08); nav[1].block(-W, 0.45, DECK - 0.12, 1, 0); nav[1].block(1.55, W, DECK - 0.12, 1, 0);

    // ===== تحت: الحسابات =====
    pane(0, -9, -6.1, DECK); pane(0, -5.1, -4.8, DECK); paneZ(0, -4.8, -6.5, DECK);
    const seat = {}; seat.mahmoud = desk(0, -7, -4.3, 0, 1, 1.7, C.leather);
    g.box(0.7, 0.95, 0.6, '#4e5a55', -5.4, 0, -6.05).cyl(0.09, 0.09, 0.05, C.steel, -5.4, 0.5, -5.73, 12); ob(0, -5.75, -5.05, -6.4, -5.7);
    for (let i = 0; i < 3; i++) { g.box(1.5, 0.04, 0.3, C.oak, -8, 1.1 + i * 0.42, -6.3); for (let k = 0; k < 10; k++) g.box(0.1, 0.3, 0.24, ['#8f2038', '#2f4858', '#d8c39a', '#5d6d5a'][(k + i) % 4], -8.62 + k * 0.137, 1.14 + i * 0.42, -6.3); }
    plain(g, -7.7, 0, -2.7, PI); plant(g, -8.5, 0, -1.6, 1, 0); ob(0, -7.9, -7.5, -2.9, -2.5, 0.05);
    // مكتبة الخامات
    for (let k = 0; k < 3; k++) {
      const x = -3.7 + k * 1.75; F[0].back.box(1.6, 2.3, 0.1, C.dark, x, 0.1, -6.36);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) F[0].back.box(0.34, 0.46, 0.05, ['#e9e4da', '#3a3f46', '#c9b79c', '#8b4a33', '#aab4b1', '#6a7b63', '#d7cfc1', '#59483c', '#b6533c'][(r * 5 + c * 3 + k * 2) % 9], x - 0.57 + c * 0.38, 0.22 + r * 0.54, -6.29);
    }
    g.box(1.9, 0.06, 0.9, C.oak, -2, 0.8, -3.8).box(1.7, 0.8, 0.7, C.black, -2, 0, -3.8).box(0.3, 0.02, 0.3, '#c9b79c', -2.5, 0.86, -3.8, 0.3).box(0.3, 0.02, 0.3, '#3a3f46', -2.05, 0.86, -3.7).box(0.3, 0.02, 0.3, '#b6533c', -1.6, 0.86, -3.85, -0.2); ob(0, -2.95, -1.05, -4.25, -3.35);
    // الحيطة الحمرا والبار
    g.box(7.3, U - 0.2, 0.18, C.red, 5.45, 0, DECK).box(0.18, U - 0.2, 5.4, C.redDark, 1.8, 0, -3.8); ob(0, 1.8, 9, -6.5, -0.9, 0.1);
    for (let i = 0; i < 3; i++) { g.box(2.7, 0.05, 0.28, C.oak, 3.4, 1.35 + i * 0.45, -0.76); for (let k = 0; k < 11; k++) g.at(2.2 + k * 0.24, 1.4 + i * 0.45, -0.76, 0, () => (k + i) % 3 ? g.cyl(0.05, 0.055, 0.2, ['#d9b36c', '#7a4a2c', '#e8e0d2', '#5e7d6b'][(k + i) % 4], 0, 0, 0, 8) : g.box(0.13, 0.26, 0.12, '#caa06b', 0, 0, 0)); }
    g.box(2.7, 0.9, 0.45, C.dark, 3.4, 0, -0.68).box(2.7, 0.04, 0.5, C.steel, 3.4, 0.9, -0.66).box(0.6, 0.38, 0.36, '#c7ccd0', 2.7, 0.94, -0.66).box(0.5, 0.08, 0.3, C.black, 2.7, 1.32, -0.66).cyl(0.07, 0.09, 0.34, C.black, 3.3, 0.94, -0.66, 10);
    g.box(3, 1, 0.5, C.wood, 3.4, 0, 1.05).box(3.1, 0.06, 0.62, '#dcd6cb', 3.4, 1, 1.05).box(0.5, 1, 1, C.wood, 2.15, 0, 0.45).box(0.6, 0.06, 1.3, '#dcd6cb', 2.15, 1, 0.55);
    for (let x = 2; x < 4.9; x += 0.13) g.box(0.07, 0.94, 0.03, '#a87848', x, 0.03, 1.31);
    ob(0, 1.9, 4.9, 0.8, 1.35, 0.14); ob(0, 1.9, 2.4, -0.1, 0.9, 0.08); ob(0, 1.9, 4.8, -1, -0.45, 0.08);
    for (let i = 0; i < 4; i++) { const x = 2.4 + i * 0.68; g.cyl(0.17, 0.15, 0.06, C.leather, x, 0.72, 1.75, 14).cyl(0.02, 0.02, 0.72, C.black, x, 0, 1.75, 6).cyl(0.17, 0.18, 0.025, C.black, x, 0, 1.75, 14); }
    [[2.4, 3.6], [4, 4.3]].forEach(([x, z], i) => { round(0, x, z); for (const s of [-1, 1]) { plain(g, x + s * 0.72, 0, z, -s * PI / 2); ob(0, x + s * 0.72 - 0.15, x + s * 0.72 + 0.15, z - 0.15, z + 0.15, 0.05); spot(`cafe${i}${s > 0 ? 'b' : 'a'}`, 0, x + s * 0.7, z, -s * PI / 2, true); } });
    for (let i = 0; i < 4; i++) spot('bar' + i, 0, 2.4 + i * 0.68, 2.05, PI, false);
    spot('farida', 0, 3.6, 0.25, 0, false); nav[0].block(2.6, 4.7, -0.3, 0.6, 0, 0); nav[0].block(4.6, 5.5, -0.35, 0.7, 0, 0);
    // مكاتب الفريق
    seat.mo = desk(0, 6.3, 0.95, 0, 3); seat.ziko = desk(0, 8.05, 0.95, 0, 4); seat.kiro = desk(0, 6.3, 3.4, 0, 2); seat.mohra = desk(0, 8.05, 3.4, 0, 5);
    plant(g, 5.35, 0, 4.6, 1.15, 0); plant(g, 8.6, 0, 5.8, 1.2, 0); plant(g, 1.2, 0, 5.8, 1.1, 0); plant(g, -8.4, 0, 0.2, 1.1, 0);
    // البينج بونج
    g.box(2.7, 0.05, 1.5, '#23303a', -1.3, 0.72, 3.4).box(2.7, 0.052, 0.02, '#fff', -1.3, 0.721, 3.4).box(0.02, 0.15, 1.6, '#e8e8e8', -1.3, 0.77, 3.4);
    for (const [a, b] of [[-1.1, -0.55], [1.1, -0.55], [-1.1, 0.55], [1.1, 0.55]]) g.box(0.05, 0.72, 0.05, C.black, -1.3 + a, 0, 3.4 + b);
    ob(0, -2.65, 0.05, 2.65, 4.15, 0.12); spot('pingA', 0, -3.05, 3.4, PI / 2, false); spot('pingB', 0, 0.45, 3.4, -PI / 2, false);
    // الريسبشن
    g.at(-3.75, 0, 3.9, -PI / 2, () => slats(g, -1.7, 1.7, 0, 2.3, 0)); ob(0, -3.85, -3.65, 2.2, 5.6);
    seat.batman = (() => { g.box(0.6, 1, 2.2, C.wood, -5.6, 0, 3.9).box(0.7, 0.06, 2.3, '#dcd6cb', -5.6, 1, 3.9).box(0.5, 0.05, 1.9, C.oak, -5.2, 0.7, 3.9).box(0.03, 0.34, 0.5, C.black, -5.3, 0.86, 3.5); for (let z = 2.85; z < 5; z += 0.13) g.box(0.03, 0.94, 0.07, '#a87848', -5.915, 0.03, z); chair(g, -4.6, 0, 3.9, -PI / 2); ob(0, -5.95, -4.95, 2.75, 5.05, 0.1); ob(0, -4.8, -4.4, 3.7, 4.1, 0.05); return { x: -4.6, z: 3.9, ry: -PI / 2 }; })();
    sofa(0, -8.4, 3.6, PI / 2, 2); round(0, -7.5, 3.6, 0.3); plant(g, -8.4, 0, 5.3, 1.1, 0);
    spot('sofaA', 0, -8.3, 3.15, PI / 2, true); spot('sofaB', 0, -8.3, 4.05, PI / 2, true); spot('desk_guest', 0, -6.5, 3.9, PI / 2, false);
    spot('libA', 0, -2.8, -5.5, PI, false); spot('libB', 0, -1.2, -2.9, PI, false); spot('door', 0, -6.6, 6.2, 0, false);

    // ===== فوق: المدير =====
    F[1].back.at(0, 0, 0, 0, (b) => slats(b, -9, -4.7, U, 2.7, -6.46));
    u.box(0.12, 2.6, 4.2, C.wood, -4.65, U, -4.4); ob(1, -4.71, -4.59, -6.5, -2.3, 0.12);
    u.box(3.2, 0.02, 2.6, '#e9e2d6', -6.7, U, -3.7);
    u.box(2, 0.7, 0.85, C.leather, -6.9, U, -4.4).box(2.15, 0.07, 0.98, C.dark, -6.9, U + 0.7, -4.4).box(0.36, 0.02, 0.26, '#f2efe8', -6.6, U + 0.77, -4.45, 0.2).box(0.42, 0.26, 0.02, C.black, -7.35, U + 0.8, -4.3, 0.2).cyl(0.03, 0.03, 0.1, C.pink, -6.1, U + 0.77, -4.5, 8);
    chair(u, -6.9, U, -5.3, 0, C.leather); ob(1, -7.95, -5.85, -4.9, -3.9, 0.1); ob(1, -7.1, -6.7, -5.5, -5.1, 0.05); seat.boussy = { x: -6.9, z: -5.3, ry: 0 };
    sofa(1, -8.4, -3.4, PI / 2, 1.6); spot('bossSofa', 1, -8.3, -3.4, PI / 2, true); plant(u, -8.5, U, -5.9, 1.25, 1); plant(u, -5.1, U, -5.9, 1.05, 1); spot('bossGuest', 1, -6.4, -3.35, PI, false);
    // الاجتماعات
    u.box(3, 0.06, 1.1, C.oak, -2.5, U + 0.7, -4.4).box(1.8, 0.7, 0.4, C.black, -2.5, U, -4.4); ob(1, -4, -1, -4.95, -3.85, 0.05);
    [-3.55, -2.85, -2.15, -1.45].forEach((x, i) => { chair(u, x, U, -5.3, 0); chair(u, x, U, -3.5, PI); ob(1, x - 0.2, x + 0.2, -5.5, -5.1, 0.02); ob(1, x - 0.2, x + 0.2, -3.7, -3.3, 0.02); spot('m' + i, 1, x, -5.3, 0, true); spot('m' + (i + 4), 1, x, -3.5, PI, true); });
    seat.sarah = { x: -2.15, z: -5.3, ry: 0 }; delete spots.m2;
    u.box(0.36, 0.02, 0.25, C.steel, -2.15, U + 0.76, -4.75).geo(new T.BoxGeometry(0.36, 0.24, 0.015), C.steel, -2.15, U + 0.88, -4.6, 0.25).box(0.6, 0.012, 0.4, '#dfe8ee', -2.95, U + 0.76, -4.4, 0.1).cyl(0.03, 0.03, 0.5, '#f4f1ea', -1.4, U + 0.76, -4.4, 8);
    pane(1, -4.6, -1.5, -2.3); u.box(0.12, 2.6, 4.2, C.white, -0.4, U, -4.4); ob(1, -0.46, -0.34, -6.5, -2.3, 0.12);
    // سيمو
    seat.simo = desk(1, 1.1, -4.4, 0, 4); F[1].back.box(0.9, 2, 0.5, C.black, 0.2, U, -6.2).box(0.8, 0.02, 0.02, C.steel, 0.2, U + 1, -5.94); ob(1, -0.3, 0.7, -6.5, -5.9, 0.05);
    u.box(0.12, 2.6, 3.9, C.white, 2.6, U, -4.55); ob(1, 2.54, 2.66, -6.5, -2.6, 0.12);
    // الورشة
    seat.kareem = desk(1, 4, -4.5, 0, 0, 1.7);
    F[1].back.box(3.2, 1.5, 0.06, '#d9d5cc', 7.2, U + 0.95, -6.44); F[1].right.box(0.06, 1.5, 3.4, '#d9d5cc', 8.94, U + 0.95, -3.7);
    const tool = ['#b6362f', '#2b5f9e', '#e0a32e', '#3b3d42', '#3b3d42', '#4f7f5a'];
    for (let i = 0; i < 17; i++) { const c = tool[i % 6], h = 0.2 + (i * 7 % 5) * 0.07; F[1].back.box(0.05, h, 0.04, c, 5.75 + i * 0.18, U + 1.75, -6.38).box(0.12, 0.08, 0.05, c, 5.75 + i * 0.18, U + 1.72 + h * (i % 2), -6.37); F[1].right.box(0.04, h, 0.05, c, 8.88, U + 1.2, -5.2 + i * 0.18); if (i % 3 === 0) F[1].back.box(0.34, 0.16, 0.12, i % 2 ? '#2b5f9e' : '#b6362f', 5.9 + i * 0.17, U + 1.2, -6.34); }
    u.box(3.2, 0.06, 0.6, C.oak, 7.2, U + 0.8, -6.1).box(3.1, 0.8, 0.5, '#6e7378', 7.2, U, -6.1); ob(1, 5.6, 9, -6.5, -5.8, 0.08);
    u.box(2.4, 0.09, 1.1, C.wood, 6.7, U + 0.8, -3.6).box(2.1, 0.05, 0.8, C.wood, 6.7, U + 0.2, -3.6); for (const [a, b] of [[-1, -0.4], [1, -0.4], [-1, 0.4], [1, 0.4]]) u.box(0.1, 0.8, 0.1, C.dark, 6.7 + a, U, -3.6 + b);
    u.box(0.9, 0.01, 0.6, '#5b86a8', 6.4, U + 0.9, -3.6, 0.15).box(0.28, 0.14, 0.2, C.white, 7.35, U + 0.89, -3.6).box(0.12, 0.2, 0.12, '#caa06b', 7.35, U + 1.03, -3.6); ob(1, 5.5, 7.9, -4.15, -3.05, 0.1);
    u.box(0.55, 0.8, 1, '#6e7378', 8.65, U, -2.9).box(0.45, 0.5, 0.45, C.black, 8.65, U + 0.8, -2.9).box(0.3, 0.3, 0.47, '#e8a94a', 8.65, U + 0.88, -2.9); ob(1, 8.35, 9, -3.4, -2.4, 0.08);
    spot('benchA', 1, 6.2, -2.7, PI, false); spot('benchB', 1, 7.2, -2.7, PI, false); spot('printer', 1, 8, -2.9, PI / 2, false); spot('rail', 1, -3.2, -1.55, 0, false);

    for (const [id, s] of Object.entries(seat)) spot('home_' + id, s.y ?? ({ boussy: 1, sarah: 1, simo: 1, kareem: 1 }[id] || 0), s.x, s.z, s.ry, true, { home: id });
    spots.farida.home = 'farida'; spots.home_farida = spots.farida; delete spots.farida;
    // نقطة الوقوف قبل القعدة
    for (const s of Object.values(spots)) { const k = s.sit ? 0.62 : 0; let best = null; for (const a of s.sit ? [PI, PI / 2, -PI / 2] : [0]) { const p = nav[s.f].near(s.x + Math.sin(s.ry + a) * k, s.z + Math.cos(s.ry + a) * k); if (p) { const d = Math.hypot(p.x - s.x, p.z - s.z); if (!best || d < best.d - 0.15) best = { ...p, d }; } } s.ax = best.x; s.az = best.z; }

    // ===== الأرضيات: خشب + ظل تلامس + اسم الأوضة على الأرض =====
    const PX = 100;
    const floorTex = (f) => {
      const c = document.createElement('canvas'); c.width = 2 * W * PX; c.height = 2 * D * PX; const x = c.getContext('2d'), X = (v) => (v + W) * PX, Z = (v) => (v + D) * PX;
      let seed = 7 + f; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      for (let j = 0; j < c.height; j += 22) for (let i = -r() * 180; i < c.width; i += 180) { const l = 47 + r() * 9; x.fillStyle = `hsl(${27 + r() * 5} 42% ${l}%)`; x.fillRect(i, j, 179, 21); x.fillStyle = 'rgba(60,30,10,.07)'; for (let k = 0; k < 3; k++) x.fillRect(i, j + 4 + r() * 14, 179, 1); }
      const tint = (x0, x1, z0, z1, col) => { x.fillStyle = col; x.fillRect(X(x0), Z(z0), (x1 - x0) * PX, (z1 - z0) * PX); };
      if (!f) { tint(-8.9, -6.3, 2.2, 5, '#a7566d'); tint(5.3, 8.9, -0.4, 4.4, 'rgba(120,70,70,.16)'); tint(-9, 9, -6.5, -1, 'rgba(40,22,12,.16)'); }
      x.shadowColor = 'rgba(35,16,6,.62)'; x.fillStyle = 'rgba(35,16,6,.34)';
      for (const [a, b, p, q] of obs[f]) { x.shadowBlur = 26; x.fillRect(X(a), Z(p), (b - a) * PX, (q - p) * PX); }
      x.shadowBlur = 0; const G = x.createLinearGradient(0, 0, 0, 90); G.addColorStop(0, 'rgba(35,16,6,.5)'); G.addColorStop(1, 'rgba(35,16,6,0)'); x.fillStyle = G; x.fillRect(0, 0, c.width, 90);
      x.textAlign = 'center'; x.direction = 'rtl'; x.font = '700 40px Cairo, Tahoma, sans-serif'; x.fillStyle = 'rgba(255,248,238,.92)'; x.shadowColor = 'rgba(40,16,8,.7)'; x.shadowBlur = 8;
      for (const R of ROOMS) if (R.f === f) x.fillText(R.n, X(R.l[0]), Z(R.l[1]) + 14);
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t;
    };
    const plate = (t, x0, x1, z0, z1, y, grp) => { const w = x1 - x0, h = z1 - z0, q = new T.PlaneGeometry(w, h).rotateX(-PI / 2), uv = q.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, (x0 + uv.getX(i) * w + W) / (2 * W), 1 - (z1 - uv.getY(i) * h + D) / (2 * D)); const m = new T.Mesh(q, t); m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true; grp.add(m); };
    const fm = [0, 1].map((f) => new T.MeshLambertMaterial({ map: floorTex(f) }));
    plate(fm[0], -W, W, -D, D, 0.002, F[0].g); plate(fm[1], -W, W, -D, DECK, U + 0.002, F[1].g); plate(fm[1], 0.4, 1.6, DECK, 0.2, U + 0.002, F[1].g);

    // ===== الشاشات واللوحات (صورة واحدة فيها كله) =====
    const A = document.createElement('canvas'); A.width = 1024; A.height = 1024; const a = A.getContext('2d'), R = (x, y, w, h, c) => { a.fillStyle = c; a.fillRect(x, y, w, h); };
    const cell = (i, bg, fn) => { a.save(); a.translate((i % 4) * 256, (i / 4 | 0) * 160); a.beginPath(); a.rect(0, 0, 256, 160); a.clip(); R(0, 0, 256, 160, bg); fn(); a.restore(); };
    cell(0, '#161c24', () => { a.strokeStyle = '#7fd1e0'; a.lineWidth = 3; a.strokeRect(40, 26, 170, 104); a.beginPath(); a.moveTo(120, 26); a.lineTo(120, 80); a.lineTo(40, 80); a.moveTo(120, 100); a.lineTo(210, 100); a.stroke(); a.strokeStyle = '#e0b04a'; a.beginPath(); a.arc(120, 80, 22, 0, 1.57); a.stroke(); });
    cell(1, '#f6f6f2', () => { for (let r = 0; r < 9; r++) for (let c = 0; c < 5; c++) R(10 + c * 48, 12 + r * 16, 40, 9, r ? (c === 4 && r % 3 === 0 ? '#c9535f' : '#c9d2cf') : '#4c7a63'); });
    cell(2, '#fbeef2', () => { for (let i = 0; i < 6; i++) R(12 + (i % 3) * 80, 14 + (i / 3 | 0) * 70, 70, 60, ['#c94f78', '#d8a25c', '#5b86a8', '#8f2038', '#6fa08a', '#e7c3a0'][i]); });
    cell(3, '#1d2430', () => { for (let i = 0; i < 8; i++) R(18 + i * 28, 140 - 20 - i * 13, 18, 20 + i * 13, '#e08a4a'); });
    cell(4, '#fff', () => { for (let i = 0; i < 8; i++) { R(16, 14 + i * 17, 10, 10, i < 4 ? '#5fa27a' : '#d5d5d5'); R(36, 15 + i * 17, 90 + (i * 47 % 100), 8, '#9aa3ab'); } });
    cell(5, '#e9f3ea', () => { for (let i = 0; i < 6; i++) { const m = i % 2; a.fillStyle = m ? '#bfe6b8' : '#fff'; a.beginPath(); a.roundRect(m ? 90 : 14, 10 + i * 24, 150, 18, 8); a.fill(); } });
    const words = (x, y, t, s, c, w = 700, al = 'right') => { a.fillStyle = c; a.font = `${w} ${s}px Cairo, Tahoma, sans-serif`; a.textAlign = al; a.direction = 'rtl'; a.fillText(t, x, y); };
    const at = new T.CanvasTexture(A); at.encoding = T.sRGBEncoding; at.anisotropy = 4; const sm = new T.MeshBasicMaterial({ map: at, toneMapped: false });
    // لوحة تاسكات النهارده: بتترسم تاني كل ما الكالندر يتغير. list: [{ who, title, done }]
    const board = (list) => {
      const clip = (t, font, max) => { a.font = font; let k = String(t || ''); if (a.measureText(k).width <= max) return k; while (k && a.measureText(`${k}…`).width > max) k = k.slice(0, -1); return `${k}…`; };
      a.save(); a.translate(0, 512); R(0, 0, 640, 400, '#fdfbf7'); R(0, 0, 640, 70, '#8f2038'); words(616, 50, 'تاسكات النهارده', 38, '#fff');
      if (!list.length) words(320, 220, 'مفيش تاسكات النهارده', 32, '#8a7a80', 600, 'center');
      list.slice(0, 5).forEach((t, i) => { const y = 118 + i * 57; R(596, y - 22, 22, 22, t.done ? '#5fa27a' : '#e2a23b'); words(580, y, clip(t.title, '600 28px Cairo, Tahoma, sans-serif', 410), 28, '#2a2126', 600); words(24, y, t.who || '', 26, '#8f2038', 700, 'left'); });
      if (list.length > 5) words(320, 390, `و${list.length - 5} كمان في الكالندر`, 22, '#8a7a80', 600, 'center');
      a.restore(); at.needsUpdate = true;
    };
    board([]);
    const img2 = (grp, x, y, z, ry, w, h, px, m = sm) => { const q = new T.PlaneGeometry(w, h), uv = q.attributes.uv; if (px) for (let i = 0; i < 4; i++) uv.setXY(i, (px[0] + uv.getX(i) * px[2]) / 1024, 1 - (px[1] + (1 - uv.getY(i)) * px[3]) / 1024); const k = new T.Mesh(q, m); k.position.set(x, y, z); k.rotation.y = ry; grp.add(k); return k; };
    scr.forEach((L, f) => L.forEach(([x, y, z, ry, w, h, k]) => img2(F[f].g, x, y, z, ry, w, h, [(k % 4) * 256, (k / 4 | 0) * 160, 256, 160])));
    g.box(1.9, 1.25, 0.05, C.black, 7.95, 1.35, -0.89); img2(F[0].g, 7.95, 1.975, -0.855, 0, 1.82, 1.14, [0, 512, 640, 400]);
    const wg = [0, 1].map((f) => { const o = { back: new T.Group(), right: new T.Group() }; F[f].g.add(o.back, o.right); return o; });
    F[1].back.box(1.8, 1.05, 0.05, C.black, -1.7, U + 1.2, -6.4); img2(wg[1].back, -1.7, U + 1.725, -6.36, 0, 1.72, 0.97, [768, 0, 256, 160]);
    // اللوجو
    const white = document.createElement('canvas'); white.width = img.width; white.height = img.height; { const q = white.getContext('2d'); q.drawImage(img, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff6ee'; q.fillRect(0, 0, 999, 999); }
    const lt = new T.CanvasTexture(white); lt.encoding = T.sRGBEncoding; lt.anisotropy = 4; const lw = new T.MeshLambertMaterial({ map: lt, transparent: true, emissive: '#fff6ee', emissiveMap: lt, emissiveIntensity: 0.35 });
    const LR = img.width / img.height, logo = (grp, x, y, z, ry, h) => img2(grp, x, y, z, ry, h * LR, h, null, lw);
    logo(F[0].g, 6, 2, -0.89, 0, 0.78);
    F[1].back.box(2.2, 0.86, 0.06, C.red, -6.9, U + 1.55, -6.36); logo(wg[1].back, -6.9, U + 1.98, -6.32, 0, 0.66);
    F[1].back.box(1.4, 0.6, 0.05, C.red, -3.7, U + 1.5, -6.4); logo(wg[1].back, -3.7, U + 1.8, -6.36, 0, 0.44);
    g.box(0.06, 0.9, 2.1, C.red, -3.86, 1.15, 3.9); logo(F[0].g, -3.9, 1.6, 3.9, -PI / 2, 0.62); logo(F[0].g, -5.94, 0.55, 3.9, -PI / 2, 0.5);

    // ===== برا =====
    const out = new Bag(); let sd = 5; const rr = () => (sd = sd * 16807 % 2147483647) / 2147483647;
    const tree = (x, z, s) => out.at(x, -0.32, z, x, () => { out.cyl(0.09 * s, 0.14 * s, 1.5 * s, '#5c3d29', 0, 0, 0, 8); for (let i = 0; i < 9; i++) out.ball((0.55 + rr() * 0.3) * s, i % 2 ? '#3c6b38' : '#4f8443', (rr() - 0.5) * 1.3 * s, (1.8 + rr() * 1.1) * s, (rr() - 0.5) * 1.3 * s, 1, 0.9, 1, 7); });
    [[-12.5, -5, 1.3], [-6, -9.5, 1.4], [0.5, -9.8, 1.2], [6.5, -9.5, 1.5], [12.5, -6, 1.4], [13.5, 0.5, 1.2], [12.8, 7.5, 1.5], [7, 11, 1.25], [-13, 2, 1.2]].forEach((t) => tree(...t));
    out.box(9, 0.12, 4.5, '#5f8a48', 9.5, -0.34, 11.2).box(4, 0.12, 20, '#5f8a48', 15, -0.34, 0).box(20, 0.12, 3, '#5f8a48', 0, -0.34, -10.2);
    for (const [x, z, r] of [[2, 8.6, 0], [6.5, 8.6, 0], [11.2, 3, PI / 2]]) out.at(x, -0.32, z, r, () => { for (let i = 0; i < 3; i++) out.box(1.8, 0.05, 0.13, C.wood, 0, 0.42, -0.16 + i * 0.16); for (const s of [-1, 1]) out.box(0.08, 0.42, 0.42, C.black, s * 0.7, 0, 0); });
    for (const [x, z] of [[-2.5, 8.8], [11.2, -2]]) { out.box(0.09, 3.6, 0.09, C.black, x, -0.32, z).box(0.5, 0.06, 0.2, '#fff4d8', x + 0.2, 3.26, z); }
    for (let z = -6; z < 8; z += 0.28) out.box(0.04, 1.7, 0.04, C.black, -12, -0.32, z); out.box(0.06, 0.06, 14, C.black, -12, 1.2, 1).box(0.06, 0.06, 14, C.black, -12, -0.1, 1);
    out.box(2.6, 0.12, 0.9, '#d8d0c3', -6.6, -0.32, 7.2).box(2.6, 0.24, 0.45, '#d8d0c3', -6.6, -0.32, 6.95);
    const pc = document.createElement('canvas'); pc.width = pc.height = 512; { const q = pc.getContext('2d'); q.fillStyle = '#776d66'; q.fillRect(0, 0, 512, 512); for (let j = 0; j < 8; j++) for (let i = -1; i < 4; i++) { q.fillStyle = `hsl(${22 + rr() * 8} 8% ${50 + rr() * 7}%)`; q.fillRect(i * 128 + (j % 2) * 64 + 2, j * 64 + 2, 124, 60); } }
    const pt = new T.CanvasTexture(pc); pt.wrapS = pt.wrapT = T.RepeatWrapping; pt.repeat.set(62, 62); pt.encoding = T.sRGBEncoding; pt.anisotropy = 4;
    const land = new T.Mesh(new T.CircleGeometry(110, 48).rotateX(-PI / 2), new T.MeshLambertMaterial({ map: pt })); land.position.y = -0.32; land.receiveShadow = true;
    scene.add(land, out.mesh(mat), base.mesh(mat));

    F.forEach((o, f) => { o.g.add(o.b.mesh(mat)); const q = o.glass.mesh(glass); q.castShadow = false; q.renderOrder = 3; o.g.add(q); wg[f].back.add(o.back.mesh(mat)); wg[f].right.add(o.right.mesh(mat)); scene.add(o.g); });
    return { board, U, nav, spots, rooms: ROOMS, floors: F.map((o) => o.g), walls: wg, stair: { bottom: { x: -5, z: -0.4 }, foot: { x: -4.6, z: -0.4 }, head: { x: 0.4, z: -0.4 }, top: { x: 1, z: -0.4 } }, bounds: { x: W, z: D }, mat };
  };
})();
