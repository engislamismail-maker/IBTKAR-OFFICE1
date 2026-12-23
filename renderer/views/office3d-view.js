/* global S, $, byId, toast, selected, openChar, openBar, openMeetingRoom, openCalendar, calItems, isOpen, MEET, busy */
// ===== 🧊 المكتب الـ 3D جوه البرنامج: التحميل والقفل وربط الموظفين بالشغل الحقيقي =====
// ملفات الـ 3D ما بتتحملش غير لما الزرار يتداس، وبتتشال من الذاكرة لما نرجع للصورة.

const V3 = { o: null, opening: false, loading: null, stopped: 0 };
const V3_FILES = ['three.min.js', 'OrbitControls.js', 'people.js', 'world.js', 'office3d.js'];
const V3_QKEY = 'office3dQuality';
const is3D = () => !!V3.o;

function v3Load() {
  V3.loading ||= V3_FILES.reduce((p, f) => p.then(() => new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = `office3d/${f}`;
    s.onload = ok;
    s.onerror = () => no(new Error(`ما عرفش يحمّل ${f}`));
    document.body.append(s);
  })), Promise.resolve()).catch((e) => { V3.loading = null; throw e; });
  return V3.loading;
}

const v3Quality = () => { try { return localStorage.getItem(V3_QKEY) || 'full'; } catch { return 'full'; } };

async function open3D() {
  if (V3.o || V3.opening) return;
  V3.opening = true;
  const box = $('#o3d');
  const btn = $('#btn3d');
  btn.disabled = true;
  btn.textContent = '⏳ بيفتح...';
  try {
    await v3Load();
    box.hidden = false;
    $('#stage').hidden = true;
    await new Promise((ok) => setTimeout(ok, 30)); // الشاشة ترسم "بيفتح" الأول
    const test = !!window.O3D_TEST;
    const o = await window.createOffice3D(box, {
      name: (id) => byId(id)?.name,
      onPick: (id) => openChar(id),
      onPlace: (k) => { if (k === 'bar') openBar(); else if (k === 'meeting') openMeetingRoom(); else openCalendar({ form: null, focus: null }); },
      onFloor: (f) => $('#o3Floor').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === f))),
      onQuality: (q) => { $('#o3Lite').setAttribute('aria-pressed', String(q === 'lite')); try { localStorage.setItem(V3_QKEY, q); } catch { /* ignore */ } },
      onAutoLite: () => toast('قللت جودة الـ 3D لوحدي علشان الجهاز يفضل سريع.', 5000),
      onTooSlow: () => close3D('الـ 3D تقيل على الجهاز ده، فرجعت للصورة.'),
      onLost: () => close3D('كارت الشاشة وقّف الـ 3D، فرجعت للصورة.'),
    }, { logo: '../assets/logo.png', quality: v3Quality(), test });
    V3.o = o;
    sync3D(true);
    o.first();
    if (!test) {
      if (o.quality === 'full' && o.cost(4) > 45) { o.setQuality('lite'); toast('شغّلت الـ 3D على الوضع الخفيف علشان الجهاز يفضل سريع.', 5000); }
      if (o.quality === 'lite' && o.cost(3) > 140) { close3D('الـ 3D تقيل على الجهاز ده، فرجعت للصورة.'); return; }
    }
    if (selected) o.select(selected);
    btn.textContent = '🖼️ الصورة';
    $('#o3Bar').hidden = false;
    v3Board();
    v3Active();
  } catch (e) {
    close3D(`الـ 3D ما فتحش على الجهاز ده: ${e.message}`);
  } finally {
    V3.opening = false;
    btn.disabled = false;
    if (!V3.o) btn.textContent = '🧊 3D';
  }
}

function close3D(why = '') {
  const o = V3.o;
  V3.o = null;
  o?.destroy();
  $('#o3d').hidden = true;
  $('#o3Bar').hidden = true;
  $('#stage').hidden = false;
  $('#btn3d').textContent = '🧊 3D';
  if (why) toast(why, 7000);
}

// بيقف خالص لما محدش شايفه: البرنامج متصغّر، أو الواتساب/ميتا مفتوح، أو أوضة الاجتماعات مغطية الشاشة
function v3Active() {
  if (!V3.o) return;
  const on = !document.hidden && !$('.stage-wrap').hidden && $('#meeting').hidden;
  if (on === V3.o.active) return;
  if (!on) V3.stopped = Date.now();
  else if (V3.stopped && Date.now() - V3.stopped > 4000) sync3D(true); // كان واقف شوية: كل واحد يبقى في مكانه الصح على طول
  V3.o.setActive(on);
}

// مين بيعمل إيه دلوقتي: تاسك شغال، أو بيرد في الشات، أو في اجتماع مفتوح
function sync3D(snap = false) {
  if (!V3.o || !S) return;
  const work = {};
  for (const [id, label] of busy) work[id] = `✍️ ${label}`;
  for (const t of S.tasks || []) if (t.status === 'running') work[t.charId] = `📌 ${t.title}`;
  V3.o.setState({ work, meeting: MEET.m?.status === 'open' ? MEET.m.members : [], open: isOpen() }, snap);
}

async function v3Board() {
  if (!V3.o) return;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const from = d.getTime();
  const items = (await calItems(from, from + 864e5)).filter((x) => x.task?.status !== 'rejected' && !x.review);
  V3.o?.setBoard(items.map((x) => ({ who: x.task ? byId(x.task.charId)?.name : '', title: x.title, done: x.task?.status === 'approved' })));
}

// app.js بينده عليها من init (الملف ده بيتحمل قبله)
function v3Init() {
  $('#btn3d').addEventListener('click', () => { if (V3.o) close3D(); else open3D(); });
  $('#o3Floor').addEventListener('click', (e) => { const f = e.target.dataset?.f; if (f) V3.o?.setFloor(f); });
  $('#o3Lite').addEventListener('click', () => V3.o?.setQuality(V3.o.quality === 'lite' ? 'full' : 'lite'));
  document.addEventListener('visibilitychange', v3Active);
  const mo = new MutationObserver(v3Active);
  for (const n of [$('.stage-wrap'), $('#meeting')]) mo.observe(n, { attributes: true, attributeFilter: ['hidden'] });
}
