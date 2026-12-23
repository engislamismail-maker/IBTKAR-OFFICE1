/* global THREE, PEOPLE, buildWorld, makePeople */
// ===== المكتب الـ 3D: المشهد والكاميرا وحركة الموظفين =====
// الملف ده ما يعرفش حاجة عن بيانات البرنامج: views/office3d-view.js بيديله الحالة (setState)
// وبيستقبل الدوسات (hooks). الحركة كلها كود، من غير أي طلبات لـ Claude.
window.createOffice3D = async (box, hooks = {}, opts = {}) => {
  const T = THREE;
  const PI = Math.PI;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const V = (x, y, z) => new T.Vector3(x, y, z);

  // ----- المشهد -----
  const R = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!opts.test });
  const canvas = R.domElement;
  const img = new Image();
  img.src = opts.logo;
  await img.decode();
  R.outputEncoding = T.sRGBEncoding;
  R.toneMapping = T.LinearToneMapping;
  R.shadowMap.enabled = true;
  R.shadowMap.type = T.PCFSoftShadowMap;
  box.prepend(canvas);
  const scene = new T.Scene();
  scene.fog = new T.Fog('#d9cfc2', 60, 130);
  const cam = new T.PerspectiveCamera(30, 1, 1, 160);
  const hemi = new T.HemisphereLight('#ffffff', '#c9a98c', 0.8);
  const sun = new T.DirectionalLight('#fff', 1);
  sun.position.set(-9, 19, 14);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 13, bottom: -13, near: 4, far: 50 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(hemi, sun, sun.target);
  const lamps = [[-6.5, 5.4, -3], [6, 5.4, -3], [3.6, 2.6, 2.2], [-5.5, 2.4, 3]].map(([x, y, z]) => {
    const l = new T.PointLight('#ffc98a', 2.3, 9, 1.4);
    l.position.set(x, y, z);
    return l;
  });
  const W = buildWorld(scene, img);
  const models = makePeople(scene);
  R.shadowMap.autoUpdate = false; // الظل بيترسم مرة واحدة بس، مش كل لقطة
  const ball = new T.Mesh(new T.SphereGeometry(0.03, 8, 6), new T.MeshBasicMaterial({ color: '#fff' }));
  scene.add(ball);

  // ----- الكاميرا -----
  const ctl = new T.OrbitControls(cam, canvas);
  Object.assign(ctl, { enableDamping: !calm, dampingFactor: 0.09, minDistance: 2.4, maxDistance: 84, maxPolarAngle: 1.42, rotateSpeed: 0.6, panSpeed: 0.8 });
  let vw = 1; let vh = 1;
  let tween = null; let follow = null;
  let quality = opts.quality === 'lite' ? 'lite' : 'full';
  let floor = 'all';
  let started = false;
  const fitCam = cam.clone();
  // أقرب مسافة بتخلي الصندوق كله باين
  const fit = (b, az, el, pad = 0.97) => {
    const c = V((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2);
    const d = V(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    fitCam.aspect = vw / vh;
    fitCam.updateProjectionMatrix();
    let lo = 2; let hi = 84;
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      fitCam.position.copy(c).addScaledVector(d, m);
      fitCam.lookAt(c);
      fitCam.updateMatrixWorld();
      let ok = true;
      for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) {
        const p = V(x, y, z).project(fitCam);
        if (Math.abs(p.x) > pad || Math.abs(p.y) > pad) ok = false;
      }
      if (ok) hi = m; else lo = m;
    }
    return [c.clone().addScaledVector(d, hi), c];
  };
  const fly = ([p, t], now = calm) => {
    if (now) { cam.position.copy(p); ctl.target.copy(t); ctl.update(); tween = null; return; }
    tween = { p0: cam.position.clone(), t0: ctl.target.clone(), p1: p, t1: t, k: 0 };
  };
  const overview = (now) => {
    follow = null;
    const up = floor === '1'; const down = floor === '0';
    fly(fit([-8.6, up ? 3.2 : 0, -6.5, 9, down ? 1.5 : 5.4, up ? 0 : 6.5], vw < vh ? -0.35 : -0.5, floor === 'all' ? 0.62 : 0.78), now);
  };
  const size = () => {
    if (!box.clientWidth || !box.clientHeight) return; // الشاشة مستخبية
    vw = box.clientWidth; vh = box.clientHeight;
    R.setPixelRatio(Math.min(quality === 'lite' ? 1 : 1.75, devicePixelRatio));
    R.setSize(vw, vh);
    cam.aspect = vw / vh;
    cam.updateProjectionMatrix();
    // تغيير المقاس بيمسح الصورة، فنرسم على طول علشان ما يحصلش رعشة
    if (started) { labels(); render(); }
  };
  const setFloor = (f) => {
    floor = f;
    W.floors[1].visible = f !== '0';
    W.floors[0].visible = f !== '1';
    R.shadowMap.needsUpdate = true;
    hooks.onFloor?.(f);
  };
  const setNight = (n) => {
    scene.fog.color.set(n ? '#1a1a2c' : '#d9cfc2').convertSRGBToLinear();
    box.classList.toggle('night', n);
    hemi.intensity = n ? 0.42 : 0.55;
    hemi.color.set(n ? '#a9b4e0' : '#ffffff');
    hemi.groundColor.set(n ? '#4a3a48' : '#c9a98c').convertSRGBToLinear();
    sun.intensity = n ? 0.16 : 0.72;
    sun.color.set(n ? '#8ea2e6' : '#ffe9cf').convertSRGBToLinear();
    for (const l of lamps) { if (n) scene.add(l); else scene.remove(l); }
    R.toneMappingExposure = n ? 1.15 : 1.12;
  };
  const setQuality = (q) => {
    quality = q;
    sun.castShadow = q === 'full';
    R.shadowMap.needsUpdate = true;
    size();
    hooks.onQuality?.(q);
  };

  // ----- الموظفين -----
  // mode: free (يتحرك براحته) | work (على مكتبه بيشتغل) | meet (في الاجتماع) | gone (روّح)
  const SP = W.spots;
  const people = PEOPLE.map((p) => ({ id: p.id, p, model: models[p.id], name: hooks.name?.(p.id) || p.n, real: !!p.real, pos: V(0, 0, 0), ry: 0, aim: 0, path: [], spot: null, act: null, until: 0, idleSince: 0, mode: 'free', gone: false }));
  const by = Object.fromEntries(people.map((a) => [a.id, a]));
  const homeOf = (a) => SP[`home_${a.id}`];
  const mf = (a, m, f) => (a.p.f ? f : m);
  let clock = 0;
  let nextPlan = 3;
  let state = { work: {}, meeting: [], open: true };
  let sel = null;

  // طريق ممكن يعدي على السلم
  const route = (a, s) => {
    const f0 = a.pos.y > W.U / 2 ? 1 : 0;
    const st = W.stair;
    const leg = (f, x0, z0, x1, z1) => (W.nav[f].find(x0, z0, x1, z1) || [{ x: x1, z: z1 }]).map((p) => V(p.x, f * W.U, p.z));
    const from = a.spot && !a.path.length ? { x: a.spot.ax, z: a.spot.az } : a.pos;
    let P;
    if (f0 === s.f) P = leg(f0, from.x, from.z, s.ax, s.az);
    else {
      const up = s.f === 1;
      const [enter, exit] = up ? [st.bottom, st.top] : [st.top, st.bottom];
      const [e0, e1] = up ? [st.foot, st.head] : [st.head, st.foot];
      P = [...leg(f0, from.x, from.z, enter.x, enter.z), V(e0.x, f0 * W.U, e0.z), V(e1.x, s.f * W.U, e1.z), ...leg(s.f, exit.x, exit.z, s.ax, s.az)];
    }
    P.push(V(s.x, s.y, s.z));
    return P;
  };
  // o.arrive: أول ما يوصل. o.done('end'|'cancel'): بتتنده مرة واحدة بالظبط، خلّص أو اتقطع
  const finish = (a, how) => { const d = a.done; a.done = null; a.arrive = null; d?.(how); };
  const onStairs = (a) => a.pos.y > 0.05 && a.pos.y < W.U - 0.05;
  const go = (a, spot, act, pose, dur, o = {}) => {
    if (onStairs(a)) { const old = a.next; a.next = { spot, act, pose, dur, o }; old?.o.done?.('cancel'); return; }
    finish(a, 'cancel');
    a.next = null;
    if (a.spot?.occ === a) a.spot.occ = null;
    a.path = route(a, spot);
    a.spot = spot;
    spot.occ = a;
    Object.assign(a, { act, pose2: pose, dur, until: Infinity, arrive: o.arrive || null, done: o.done || null, carry: !!o.carry });
  };
  // ينقله فورًا (أول ما المكتب يفتح، أو بعد ما كان واقف)
  const put = (a, spot, act, pose, dur) => {
    finish(a, 'cancel');
    a.next?.o.done?.('cancel');
    if (a.spot?.occ === a) a.spot.occ = null;
    Object.assign(a, { next: null, path: [], spot, act, pose2: pose, dur, until: act ? clock + dur : 0, carry: false, idleSince: clock, aim: spot.ry, ry: spot.ry });
    spot.occ = a;
    a.pos.set(spot.x, spot.y, spot.z);
  };
  const freeSpot = (ids) => pick(ids.map((i) => SP[i]).filter((s) => !s.occ));
  const makeSpot = (f, x, z, ry) => ({ f, x, z, y: f * W.U, ax: x, az: z, ry, sit: false, occ: null });
  const beside = (h) => {
    for (const k of [1, -1]) {
      const r = h.ry + k * PI / 2;
      const x = h.x + Math.sin(r) * 0.75 - Math.sin(h.ry) * 0.1;
      const z = h.z + Math.cos(r) * 0.75 - Math.cos(h.ry) * 0.1;
      if (W.nav[h.f].free(x, z)) return makeSpot(h.f, x, z, Math.atan2(h.x - x, h.z - z));
    }
    const p = W.nav[h.f].near(h.x - Math.sin(h.ry) * 0.8, h.z - Math.cos(h.ry) * 0.8);
    return makeSpot(h.f, p.x, p.z, Math.atan2(h.x - p.x, h.z - p.z));
  };
  const doorSpot = () => ({ ...SP.door, occ: null });

  // ----- الحالة اللي جاية من البرنامج -----
  const SEATS = ['m1', 'm3', 'm0', 'm5', 'm6', 'm4', 'm7'];
  const meetSpot = (a) => {
    if (a.id === 'sarah') return homeOf(a); // مكتبها هو كرسي من كراسي الترابيزة
    const s = SEATS.map((i) => SP[i]).find((x) => !x.occ);
    if (s) return s;
    const n = people.filter((b) => b.mode === 'meet').length; // الكراسي خلصت: يقف قدام الترابيزة
    const p = W.nav[1].near(-4 + (n % 4), -2.7);
    return makeSpot(1, p.x, p.z, PI);
  };
  const sitInMeeting = (a) => { const s = meetSpot(a); go(a, s, 'في الاجتماع', s.sit ? 'talkSit' : 'talk', 1e9); };
  // يرجع لمكانه الطبيعي: كرسيه في الاجتماع لو فيه اجتماع، أو مكتبه
  const back = (a) => { if (a.mode === 'meet') sitInMeeting(a); else go(a, homeOf(a), null, null, 0); };
  const setState = (next, snap = false) => {
    state = next;
    setNight(!next.open);
    for (const a of people) {
      const mode = next.meeting.includes(a.id) ? 'meet' : next.work[a.id] ? 'work' : !next.open && !a.real ? 'gone' : 'free';
      if (mode === a.mode && !(snap && a.path.length)) continue;
      const wasGone = a.gone;
      a.mode = mode;
      a.gone = false;
      if (wasGone && !snap) put(a, doorSpot(), null, null, 0);
      if (mode === 'meet') {
        if (snap) { const s = meetSpot(a); put(a, s, 'في الاجتماع', s.sit ? 'talkSit' : 'talk', 1e9); } else sitInMeeting(a);
      } else if (mode === 'gone') {
        if (snap) { put(a, doorSpot(), null, null, 0); a.gone = true; } else go(a, doorSpot(), mf(a, 'مروّح', 'مروّحة'), 'idle', 0.2, { arrive: () => { a.gone = true; } });
      } else if (snap) put(a, homeOf(a), null, null, 0);
      else if (a.act || a.path.length || a.spot !== homeOf(a)) back(a);
    }
  };

  // ----- الحركة العفوية -----
  const idle = (a) => a.mode === 'free' && !a.act && !a.path.length;
  const ready = () => people.filter((a) => idle(a) && a.id !== 'farida' && a.id !== sel && clock - a.idleSince > 9);
  const coffee = (a) => { const s = freeSpot(['bar0', 'bar1', 'bar2', 'bar3']); if (s) go(a, s, 'بريك قهوة', 'cup', rnd(12, 22)); };
  const plan = () => {
    if (people.filter((a) => a.act && a.mode === 'free').length >= 4) return;
    const r = ready();
    if (!r.length) return;
    const a = pick(r);
    const mate = pick(r.filter((x) => x !== a));
    const k = Math.random();
    if (k < 0.3) coffee(a);
    else if (k < 0.52) {
      const h = pick(people.filter((b) => b !== a && idle(b) && b.id !== 'farida'));
      if (h) go(a, beside(homeOf(h)), `مع ${h.name}`, 'talk', rnd(9, 15));
    } else if (k < 0.68) {
      if (mate && !SP.pingA.occ && !SP.pingB.occ) { const d = rnd(20, 30); go(a, SP.pingA, 'بينج بونج', 'ping', d); go(mate, SP.pingB, 'بينج بونج', 'ping', d); }
    } else if (k < 0.82) {
      const c = pick(['cafe0', 'cafe1']);
      if (mate && !SP[`${c}a`].occ && !SP[`${c}b`].occ) {
        go(a, SP[`${c}a`], `مع ${mate.name}`, 'talkSit', 18);
        go(mate, SP[`${c}b`], `مع ${a.name}`, 'talkSit', 18);
      }
    } else {
      const s = freeSpot(a.id === 'kareem' || a.id === 'simo' ? ['benchA', 'benchB', 'printer'] : ['libA', 'libB']);
      if (s) go(a, s, s.f ? 'في الورشة' : 'في مكتبة الخامات', 'work', rnd(10, 18));
    }
  };
  // فريدة تحضّر المشروب وتوصّله لحد (أو لإسلام عند الباب لو toId فاضي)
  const deliver = (toId, { onReady, onArrive, onEnd } = {}) => {
    const f = by.farida;
    go(f, homeOf(f), 'بتحضّر مشروب', 'work', 4, { done: (how) => {
      if (how === 'cancel') { onEnd?.(); return; }
      onReady?.();
      const to = toId ? by[toId] : null;
      go(f, to ? beside(to.path.length || !to.spot ? homeOf(to) : to.spot) : doorSpot(), 'بتوصّل مشروب', 'cup', 5, { carry: true, arrive: onArrive, done: onEnd });
    } });
  };
  const visit = (aId, bId, onArrive) => {
    const a = by[aId]; const b = by[bId];
    if (!a || !b || !idle(a) || b.path.length || b.gone) return false;
    go(a, beside(b.spot), `مع ${b.name}`, 'talk', 60, { arrive: onArrive });
    return true;
  };
  const release = (id) => { const a = by[id]; if (a?.act && a.mode === 'free') back(a); };

  const SPEED = 1.25;
  const walk = (a, dt) => {
    let b = SPEED * dt;
    while (b > 0 && a.path.length) {
      const t = a.path[0];
      const d = a.pos.distanceTo(t);
      if (Math.hypot(t.x - a.pos.x, t.z - a.pos.z) > 0.03) a.aim = Math.atan2(t.x - a.pos.x, t.z - a.pos.z);
      if (d > b) { a.pos.lerp(t, b / d); return; }
      a.pos.copy(t);
      a.path.shift();
      b -= d;
      if (a.next && !onStairs(a)) { const n = a.next; a.next = null; go(a, n.spot, n.act, n.pose, n.dur, n.o); return; }
    }
    if (!a.path.length) {
      a.aim = a.spot.ry;
      a.until = clock + a.dur;
      a.idleSince = clock;
      const f = a.arrive; a.arrive = null; f?.();
    }
  };
  const sim = (dt) => {
    clock += dt;
    if (clock > nextPlan) { nextPlan = clock + rnd(3, 6); plan(); }
    for (const a of people) {
      if (a.path.length) { walk(a, dt); a.pose = a.carry ? 'carry' : 'walk'; }
      else {
        const atDesk = a.spot === homeOf(a) && a.spot.sit;
        const typing = a.mode === 'work' || Math.sin(clock * 0.13 + a.pos.x * 5) > -0.75;
        a.pose = a.act ? a.pose2 : atDesk ? (typing ? 'type' : 'sit') : 'idle';
        if (a.act && clock > a.until) {
          a.act = null; a.carry = false;
          finish(a, 'end');
          if (!a.act && !a.path.length && !a.gone) back(a);
        }
      }
      let d = (a.aim - a.ry) % (2 * PI);
      if (d > PI) d -= 2 * PI; else if (d < -PI) d += 2 * PI;
      a.ry += d * (1 - Math.exp(-dt * 8));
      a.model.g.position.copy(a.pos);
      a.model.g.rotation.y = a.ry;
      if (!a.gone) a.model.update(dt, a.pose);
      if (a.text && clock > a.textT) a.text = null;
    }
    const game = SP.pingA.occ?.pose === 'ping' && SP.pingB.occ?.pose === 'ping';
    ball.visible = game && floor !== '1';
    if (game) {
      const u = clock * 1.08 % 2; const k = u < 1 ? u : 2 - u;
      ball.position.set(-2.55 + k * 2.5, 0.8 + Math.abs(Math.sin(k * PI * 2)) * 0.28, 3.4 + Math.sin(clock * 2.1) * 0.35);
    }
  };

  // ----- الأسماء والزراير اللي جوه المشهد -----
  const tags = document.createElement('div');
  tags.className = 'o3-tags';
  box.append(tags);
  for (const a of people) {
    a.el = document.createElement('div');
    a.el.className = `o3-tag${a.real ? ' real' : ''}`;
    a.el.innerHTML = '<span></span><small hidden></small>';
    a.el.firstChild.textContent = a.name;
    tags.append(a.el);
  }
  const pins = [
    { k: 'bar', t: '☕ البار', f: 0, at: V(3.4, 2.75, -0.9) },
    { k: 'meeting', t: '🪑 الاجتماعات', f: 1, at: V(-2.5, W.U + 2.75, -6.3) },
    { k: 'board', t: '📋 تاسكات النهارده', f: 0, at: V(7.95, 2.85, -0.85) },
  ];
  for (const p of pins) {
    p.el = document.createElement('button');
    p.el.className = 'o3-pin';
    p.el.textContent = p.t;
    p.el.addEventListener('click', () => hooks.onPlace?.(p.k));
    tags.append(p.el);
  }
  const visible = (a) => !a.gone && (floor === 'all' || (a.pos.y > W.U / 2) === (floor === '1'));
  const v = V(0, 0, 0);
  const place = (o, on) => {
    v.project(cam);
    const show = on && v.z < 1 && Math.abs(v.x) < 1.1;
    if (o.shown !== show) { o.el.style.display = show ? '' : 'none'; o.shown = show; }
    if (show) {
      o.el.style.transform = `translate(${((v.x + 1) / 2 * vw).toFixed(1)}px,${((1 - v.y) / 2 * vh).toFixed(1)}px) translate(-50%,-100%)`;
      o.el.style.zIndex = String(1000 - Math.floor(v.z * 900));
    }
    return show;
  };
  const labels = () => {
    for (const a of people) {
      const on = visible(a);
      a.model.g.visible = on;
      v.copy(a.pos);
      v.y += (a.spot.sit && !a.path.length ? 1.42 : 1.98) * a.p.h;
      if (!place(a, on)) continue;
      const m = a.text || state.work[a.id] || (a.id === sel && a.act ? a.act + (a.path.length ? ' (في الطريق)' : '') : '');
      const cls = a.text ? 'say' : state.work[a.id] ? 'work' : '';
      if (a.shownText !== m || a.shownCls !== cls) {
        a.shownText = m; a.shownCls = cls;
        a.el.lastChild.textContent = m;
        a.el.lastChild.hidden = !m;
        a.el.classList.toggle('say', cls === 'say');
        a.el.classList.toggle('work', cls === 'work');
      }
    }
    for (const p of pins) { v.copy(p.at); place(p, floor === 'all' || String(p.f) === floor); }
  };
  const say = (id, text, ms = 6000) => { const a = by[id]; if (a && text) { a.text = text; a.textT = clock + ms / 1000; } };

  const select = (id) => {
    const a = by[id];
    const next = a && !a.gone ? a.id : null;
    if (next === sel) return;
    sel = next;
    if (!next) { if (follow) { setFloor('all'); overview(); } return; }
    if (a.pos.y < W.U / 2 && a.pos.z < -1) { if (floor !== '0') setFloor('0'); } // تحت الدور التاني
    else if (!visible(a)) setFloor('all');
    follow = a;
    const r = a.path.length ? -0.5 : a.ry;
    const k = vw < vh ? 1.35 : 1;
    const t = a.pos.clone();
    t.y += 0.95;
    const off = V(Math.sin(r - 0.55) * 3.9 * k, 2.3 * k, Math.cos(r - 0.55) * 3.9 * k);
    if (off.z < 0.6) off.set(-2.3 * k, 2.6 * k, 3 * k);
    fly([t.clone().add(off), t]);
  };

  // دوسة على حد (مش سحبة)
  const ray = new T.Raycaster();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 7) return;
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera({ x: (e.clientX - b.left) / b.width * 2 - 1, y: 1 - (e.clientY - b.top) / b.height * 2 }, cam);
    const h = ray.intersectObjects(people.filter(visible).map((a) => a.model.hit))[0];
    if (h) hooks.onPick?.(h.object.userData.id);
  });
  let dragging = false;
  ctl.addEventListener('start', () => { follow = null; tween = null; dragging = true; });
  ctl.addEventListener('end', () => { dragging = false; });

  // ----- الرسم -----
  const step = (dt) => {
    sim(dt);
    if (tween) {
      tween.k = Math.min(1, tween.k + dt / 0.95);
      const e = tween.k < 0.5 ? 4 * tween.k ** 3 : 1 - (2 - 2 * tween.k) ** 3 / 2;
      cam.position.lerpVectors(tween.p0, tween.p1, e);
      ctl.target.lerpVectors(tween.t0, tween.t1, e);
      if (tween.k >= 1) tween = null;
    } else if (follow) {
      const d = follow.pos.clone();
      d.y += 0.95;
      d.sub(ctl.target).multiplyScalar(1 - Math.exp(-dt * 5));
      ctl.target.add(d);
      cam.position.add(d);
    }
    ctl.update();
    ctl.target.set(Math.max(-12, Math.min(12, ctl.target.x)), Math.max(0, Math.min(5, ctl.target.y)), Math.max(-9, Math.min(9, ctl.target.z)));
    for (const w of W.walls) { w.back.visible = cam.position.z > -6; w.right.visible = cam.position.x < 8.8; }
    labels();
  };
  const render = () => R.render(scene, cam);

  // متوسط وقت اللقطة الحقيقي على كارت الشاشة (readPixels بيجبره يخلّص)
  const cost = (n) => {
    const gl = R.getContext();
    const px = new Uint8Array(4);
    const draw = () => { render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    draw();
    const t = performance.now();
    for (let i = 0; i < n; i++) draw();
    return (performance.now() - t) / n;
  };

  let raf = 0;
  let last = 0;
  let win = null; // قياس السرعة وهو شغال: عدد اللقطات في كل ٣ ثواني
  let slow = 0;
  const gapNow = () => {
    if (!document.hasFocus()) return 95; // إسلام شغال على برنامج تاني: ١٠ لقطات في الثانية كفاية
    if (tween || dragging) return 14;
    return quality === 'lite' ? 47 : 31;
  };
  const watchSpeed = (now, gap) => {
    if (opts.test) return;
    if (gap !== (quality === 'lite' ? 47 : 31)) { win = null; return; }
    if (!win) { win = { t: now, n: 0 }; return; }
    win.n++;
    if (now - win.t < 3000) return;
    const fps = win.n * 1000 / (now - win.t);
    win = null;
    slow = fps < (quality === 'lite' ? 7 : 14) ? slow + 1 : 0;
    if (slow < 2) return;
    slow = 0;
    if (quality === 'full') { setQuality('lite'); hooks.onAutoLite?.(); } else hooks.onTooSlow?.();
  };
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    const gap = gapNow();
    if (now - last < gap) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    step(dt);
    render();
    watchSpeed(now, gap);
  };
  const setActive = (on) => {
    if (on === !!raf) return;
    if (!on) { cancelAnimationFrame(raf); raf = 0; return; }
    last = performance.now(); win = null; slow = 0;
    size();
    raf = requestAnimationFrame(loop);
  };

  const ro = new ResizeObserver(size);
  ro.observe(box);
  const onLost = (e) => { e.preventDefault(); hooks.onLost?.(); };
  canvas.addEventListener('webglcontextlost', onLost);

  const destroy = () => {
    setActive(false);
    canvas.removeEventListener('webglcontextlost', onLost);
    ro.disconnect();
    ctl.dispose();
    for (const a of people) { finish(a, 'cancel'); a.next?.o.done?.('cancel'); a.next = null; }
    scene.add(...lamps);
    scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }
      o.skeleton?.dispose();
    });
    sun.shadow.map?.dispose();
    R.dispose();
    R.forceContextLoss();
    canvas.remove();
    tags.remove();
  };

  for (const a of people) { put(a, homeOf(a), null, null, 0); a.idleSince = -rnd(0, 9); a.model.update(0, homeOf(a).sit ? 'type' : 'idle', true); }
  setQuality(quality);
  setFloor('all');
  overview(true);

  return {
    setState, setActive, setFloor: (f) => { setFloor(f); overview(); }, setQuality, setBoard: W.board,
    say, select, deliver, visit, release, destroy, cost,
    get active() { return !!raf; }, get quality() { return quality; },
    debug: { people, by, W, R, cam, ctl, step, render, sim, overview, coffee, state: () => state, clock: () => clock },
    first: () => { started = true; step(0.01); R.shadowMap.needsUpdate = true; render(); },
  };
};
