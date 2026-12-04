/* global office */
// واجهة مكتب ابتكار: الشخصيات على صورة المكتب + الدرج الجانبي للشات والتاسكات ودليل الشغل.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ماركداون بسيط وآمن (بعد الـ escape)
function md(text) {
  const lines = esc(text).split('\n');
  let html = '';
  let list = null;
  const inline = (s) => s
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
  for (const raw of lines) {
    const l = raw.trimEnd();
    const ul = l.match(/^\s*[-•*]\s+(.*)/);
    const ol = l.match(/^\s*\d+[.)]\s+(.*)/);
    const h = l.match(/^#{1,4}\s+(.*)/);
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; }
      html += `<li>${inline((ul || ol)[1])}</li>`;
      continue;
    }
    if (list) { html += `</${list}>`; list = null; }
    if (h) html += `<h4>${inline(h[1])}</h4>`;
    else if (l.trim() === '') html += '';
    else html += `<p>${inline(l)}</p>`;
  }
  if (list) html += `</${list}>`;
  return `<div class="md">${html}</div>`;
}

const EMOTIONS = ['مبسوط', 'عادي', 'متحمس', 'مضغوط', 'متضايق', 'تعبان'];
const STATUS = { queued: '🌙 مستني بالليل', running: 'شغال عليه', review: 'مستني مراجعتك', approved: 'تمام ✅', error: 'اتعطل' };

let S = null;               // الحالة من البرنامج الأساسي
let selected = null;        // id الشخصية المفتوحة
let tab = 'chat';
let pendingFiles = [];
const busy = new Map();     // charId -> label
const bubbles = new Map();  // charId -> timeout

const byId = (id) => S.characters.find((c) => c.id === id);
const face = (id) => `../assets/avatars/${id}-face.jpg`;
const person = (id) => `../assets/people/${id}.png`;
const portrait = (id) => `../assets/avatars/${id}.jpg`;

function toast(text, ms = 3500) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

function isOpen() {
  const h = new Date().getHours();
  return h >= S.settings.workStart && h < S.settings.workEnd;
}

// ===== المكتب =====
function renderTokens() {
  const box = $('#tokens');
  box.innerHTML = '';
  for (const c of S.characters) {
    const el = document.createElement('div');
    el.className = `token ${c.real ? 'real' : 'ambient'}`;
    el.dataset.id = c.id;
    if (is3D()) Office3D.track(c.id, el, home3(c)); else placeToken(el, c, c.pos);
    el.style.setProperty('--bob', `${(Math.random() * 3).toFixed(2)}s`);
    el.innerHTML = `
      <span class="shadow"></span>
      <img class="body" src="${person(c.id)}" alt="${esc(c.name)}" draggable="false" />
      <div class="tag"><span class="dot"></span>${esc(c.name)}</div>`;
    el.title = `${c.name} · ${c.title}`;
    el.addEventListener('click', () => { if (el._dragged) { el._dragged = false; return; } openChar(c.id); });
    enableDrag(el, c);
    box.appendChild(el);
  }
  const bar = document.createElement('button');
  bar.className = 'hotspot';
  bar.id = 'barSpot';
  if (is3D()) Office3D.pin('bar', bar, { ...BAR3, y: BAR3.y + 1.6 });
  else { bar.style.left = `${BAR.x}%`; bar.style.top = `${BAR.y}%`; }
  bar.textContent = '☕ البار';
  bar.title = 'اطلب مشروب وفريدة تجيبه';
  bar.addEventListener('click', openBar);
  box.appendChild(bar);
  refreshTokenStates();
}

// مكان الشخصية: x,y مكان رجليها، والطول بيصغر كل ما تبعد لورا (فوق في الصورة)
const depth = (y) => 0.55 + 0.9 * (y / 100);
function placeToken(el, c, p) {
  el.style.left = `${p.x}%`;
  el.style.top = `${p.y}%`;
  const home = c.home || c.pos;
  const h = (home.h || 15) * depth(p.y) / depth(home.y);
  el.style.setProperty('--h', `${Math.max(6, Math.min(16, h)).toFixed(2)}%`);
  el.style.zIndex = String(Math.round(p.y));
  el.classList.toggle('near-right', p.x > 78);
  el.classList.toggle('near-left', p.x < 18);
}
function moveTo(id, p) {
  if (is3D()) { Office3D.moveTo(id, p); return; }
  const c = byId(id); const el = tokenEl(id);
  if (!c || !el) return;
  placeToken(el, c, p);
  el.classList.add('walking'); clearTimeout(el._walkT);
  el._walkT = setTimeout(() => el.classList.remove('walking'), 2500);
}
function goHome(id) { const c = byId(id); if (c) moveTo(id, is3D() ? home3(c) : c.pos); }
function posOf(c) { return is3D() ? home3(c) : c.pos; }
// مكان جنب حد (علشان فريدة أو زميل يقف جنبه)
function besideOf(c, side = -1) {
  const p = posOf(c);
  return is3D() ? { x: p.x + 0.55 * side, y: p.y, z: p.z + 0.35 } : { x: p.x + 3 * side, y: p.y + 1.5 };
}

// ===== وضع الـ 3D =====
const VIEW_KEY = 'officeView';
let view = 'photo';

const is3D = () => view === '3d' && !!window.Office3D;
const G = 0.27; const U = 3.25;
// أماكن كل واحد جوه المبنى الـ 3D
const DEFAULT3D = {
  boussy: { x: -4.75, y: U, z: -1.55 }, simo: { x: -1.6, y: U, z: -0.3 }, kareem: { x: 4.1, y: U, z: -2.85 },
  sarah: { x: -4.3, y: G, z: 0.25 }, kiro: { x: 2.9, y: G, z: 0.5 }, mohra: { x: 4.1, y: G, z: 0.5 },
  ziko: { x: 5.3, y: G, z: 0.5 }, mahmoud: { x: 3.2, y: G, z: 2.8 }, mo: { x: 4.9, y: G, z: 2.8 },
  batman: { x: -2.4, y: G, z: 2.95 }, farida: { x: -0.85, y: G, z: -1.35 },
};
const BAR3 = { x: -0.85, y: G, z: -1.35 };
const ISLAM3 = { x: 0.9, y: G, z: 3.7 };
function home3(c) { return c.pos3 || DEFAULT3D[c.id] || { x: 0, y: G, z: 1 }; }
function setView(v) {
  view = v === '3d' && window.Office3D ? '3d' : 'photo';
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* ignore */ }
  const stage = $('#stage');
  stage.classList.toggle('mode-3d', view === '3d');
  $('#btnView').textContent = view === '3d' ? '🖼️ صورة المكتب' : '🧊 3D';
  $('#roomNav').hidden = view !== '3d';
  if (view === '3d') {
    Office3D.untrackAll();
    Office3D.start(stage, { day: isOpen() });
    Office3D.resume();
  } else if (window.Office3D) {
    Office3D.stop();
    Office3D.untrackAll();
  }
  renderTokens();
  for (const c of S.characters) { const el = tokenEl(c.id); if (el && !is3D()) { el.style.display = ''; el.style.zIndex = String(Math.round(c.pos.y)); } }
}

// ===== تحريك الشخصيات بالماوس =====
const BAR = { x: 57.5, y: 45, zone: { x1: 50, x2: 64, y1: 44, y2: 62 } };
const inBar = (p) => p.x >= BAR.zone.x1 && p.x <= BAR.zone.x2 && p.y >= BAR.zone.y1 && p.y <= BAR.zone.y2;
function enableDrag(el, c) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const rect = $('#tokens').getBoundingClientRect();
    const start = { cx: e.clientX, cy: e.clientY, x: c.pos.x, y: c.pos.y };
    const three = is3D();
    let moving = false;
    const onMove = (ev) => {
      const dx = ev.clientX - start.cx;
      const dy = ev.clientY - start.cy;
      if (!moving && Math.hypot(dx, dy) < 6) return;
      if (!moving) { moving = true; el.classList.add('dragging'); el.querySelector('.bubble')?.remove(); }
      if (three) {
        const p3 = Office3D.floorAt(ev.clientX, ev.clientY + 4);
        if (p3) { Office3D.moveTo(c.id, p3, true); el._p = p3; }
        return;
      }
      const p = { x: Math.max(1, Math.min(99, start.x + (dx / rect.width) * 100)), y: Math.max(8, Math.min(99, start.y + (dy / rect.height) * 100)) };
      placeToken(el, c, p);
      el._p = p;
    };
    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!moving) return;
      el._dragged = true;
      setTimeout(() => { el._dragged = false; }, 300);
      el.classList.remove('dragging');
      const p = el._p;
      if (!p) return;
      el._p = null;
      if (three) {
        c.pos3 = p;
        await office.savePos({ id: c.id, ...p, mode: '3d' });
      } else {
        c.pos = { ...c.pos, x: p.x, y: p.y };
        await office.savePos({ id: c.id, x: p.x, y: p.y });
      }
      afterDrop(c, p);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

// لما حد يتحط جنب حد: يتكلموا مع بعض. ولو اتحط عند البار: فريدة تعمله مشروب.
function afterDrop(c, p) {
  if (!isOpen()) return;
  const atBar = is3D() ? (Math.abs(p.y - BAR3.y) < 0.5 && Math.hypot(p.x - BAR3.x, p.z - BAR3.z) < 1.8) : inBar(p);
  if (c.id !== 'farida' && atBar) {
    const f = byId('farida');
    if (!faridaBusy) moveTo('farida', is3D() ? { x: p.x + 0.6, y: p.y, z: p.z - 0.3 } : { x: p.x + 3.5, y: p.y - 1.5 });
    talk(c.id, 'farida', `إسلام بعتك عند البار، وفريدة واقفة هناك. اطلب منها مشروب بأسلوبك وهي ترد (هي ست البيت بتاعة المكتب: ${f.title}).`, () => { if (!faridaBusy) goHome('farida'); });
    return;
  }
  let best = null;
  for (const o of S.characters) {
    if (o.id === c.id || tokenEl(o.id)?.classList.contains('away')) continue;
    let d;
    if (is3D()) { const q = home3(o); d = Math.abs(q.y - p.y) > 0.5 ? 99 : Math.hypot(q.x - p.x, q.z - p.z) * 7; } else d = Math.hypot((o.pos.x - p.x) * 1.78, o.pos.y - p.y);
    if (d < 14 && (!best || d < best.d)) best = { o, d };
  }
  if (!best) { say(c.id, pick(['تمام، هقعد هنا 👍', 'مكان حلو ده 😄', 'ماشي يا باشمهندس 👌']), 3500); return; }
  const situation = c.id === 'farida'
    ? `إسلام بعتك عند ${best.o.name}. اسأليه/اسأليها يشرب إيه أو اطمني عليه بأسلوبك، والتاني يرد.`
    : `إسلام قعّدك جنب ${best.o.name} في المكتب. افتح معاه كلام قصير (سؤال في الشغل أو دردشة خفيفة).`;
  talk(c.id, best.o.id, situation);
}

// مشهد كلام بين اتنين
const talking = new Set();
async function talk(a, b, situation, done) {
  if (talking.has(a) || talking.has(b)) return;
  talking.add(a); talking.add(b);
  say(a, '💬 ...', 0, 'busy');
  let lines = [];
  try { lines = await office.banter({ a, b, situation }); } catch { lines = []; }
  tokenEl(a)?.querySelector('.bubble.busy')?.remove();
  let t = 0;
  for (const l of lines) {
    const ms = Math.min(9000, 2600 + l.text.length * 55);
    setTimeout(() => { say(l.who, l.text, ms + 400); tick(l.who, l.text); }, t);
    t += ms;
  }
  setTimeout(() => { talking.delete(a); talking.delete(b); done?.(); }, t + 300);
}

// ===== البار =====
const DRINKS = ['قهوة تركي ☕', 'قهوة فرنساوي ☕', 'نسكافيه ☕', 'كابتشينو ☕', 'شاي 🍵', 'شاي بالنعناع 🌿', 'ينسون 🍵', 'عصير برتقان 🍊', 'ليمون بالنعناع 🍋', 'مية 💧'];
let faridaBusy = false;
function openBar() {
  const people = S.characters.filter((c) => c.id !== 'farida');
  openModal(`
    <h2>☕ البار</h2>
    <p class="hint">اختار المشروب ولمين، وفريدة هتعمله وتوصّله.</p>
    <label class="field"><span>لمين؟</span><select id="barFor"><option value="">ليا أنا (إسلام)</option>${people.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
    <div class="drinks">${DRINKS.map((d) => `<button class="btn ghost drink" data-d="${esc(d)}">${esc(d)}</button>`).join('')}</div>`);
  $('#modalBody').querySelectorAll('.drink').forEach((b) => b.addEventListener('click', () => {
    const to = $('#barFor').value || null;
    closeModal();
    serveDrink(b.dataset.d, to);
  }));
}

function serveDrink(drink, toId, fromIslam = true) {
  const f = byId('farida');
  const el = tokenEl('farida');
  if (!el) return;
  if (faridaBusy) { toast('فريدة بتوصّل طلب دلوقتي، ثواني وتخلص 😊'); return; }
  const name = drink.replace(/\s*\S+$/u, '').trim() || drink;
  faridaBusy = true;
  el.classList.remove('away');
  moveTo('farida', is3D() ? BAR3 : { x: 56.5, y: 52 });
  say('farida', fromIslam ? `حاضر، ${name} ${toId ? `لـ${byId(toId).name}` : 'للباشمهندس إسلام'} 😊` : `أعمل ${name} لـ${byId(toId).name} 😊`, 3000);
  setTimeout(() => {
    say('farida', `بحضّر الـ${name}... ⏳`, 3000);
    setTimeout(() => {
      const target = toId ? byId(toId) : null;
      moveTo('farida', target ? besideOf(target) : (is3D() ? ISLAM3 : { x: 60, y: 90 }));
      setTimeout(() => {
        if (target) {
          say('farida', `اتفضل يا ${target.name}، الـ${name} بتاعك${fromIslam ? ' من الباشمهندس إسلام' : ''} 😊`, 5000);
          tick('farida', `وصّلت ${name} لـ${target.name}`);
          setTimeout(() => {
            const thanks = pick([`تسلم إيدك يا فريدة 😍`, fromIslam ? `الله! شكرًا يا باشمهندس إسلام 🙏` : 'إنتي جيتي في وقتك يا فريدة 😄', `ربنا يخليكي يا فريدة، كنت محتاجها والله ${drink.split(' ').pop()}`]);
            say(target.id, thanks, 5000);
            tick(target.id, thanks);
          }, 3000);
        } else {
          say('farida', `اتفضل يا باشمهندس إسلام، الـ${name} بتاعتك 😊 بالهنا والشفا`, 6000);
          tick('farida', `جابت لإسلام ${name}`);
        }
        setTimeout(() => { goHome('farida'); faridaBusy = false; }, 7000);
      }, 2700);
    }, 3000);
  }, 2700);
}

function tokenEl(id) { return document.querySelector(`.token[data-id="${id}"]`); }

function refreshTokenStates() {
  for (const c of S.characters) {
    const el = tokenEl(c.id);
    if (!el) continue;
    el.classList.toggle('busy', busy.has(c.id));
    el.classList.toggle('selected', selected === c.id);
  }
}

function say(charId, text, ms = 8000, cls = '') {
  const el = tokenEl(charId);
  if (!el) return;
  el.querySelector('.bubble')?.remove();
  const b = document.createElement('div');
  b.className = `bubble ${cls}`;
  b.textContent = text;
  el.appendChild(b);
  clearTimeout(bubbles.get(charId));
  if (ms) bubbles.set(charId, setTimeout(() => b.remove(), ms));
}

// ===== الدرج الجانبي =====
function openChar(id) {
  selected = id;
  const c = byId(id);
  tab = 'chat';
  pendingFiles = [];
  $('#drawer').hidden = false;
  renderDrawer();
  refreshTokenStates();
}

function closeDrawer() {
  if (call.on) endCall();
  stopSpeaking();
  selected = null;
  $('#drawer').hidden = true;
  refreshTokenStates();
}

function renderDrawer() {
  if (call.on) endCall();
  if (selected === GROUP) { renderGroup(); return; }
  const c = byId(selected);
  if (!c) return;
  const tabs = c.real
    ? [['chat', 'الشات'], ['tasks', tasksLabel(c.id)], ['rules', 'دليل الشغل'], ['control', 'المهارات والمزاج'], ['about', 'الشخصية']]
    : [['chat', 'الشات'], ['about', 'الشخصية']];
  if (c.id === 'ziko') tabs.splice(1, 0, ['hr', '📁 ملفات الموظفين']);
  if (c.id === 'kareem') tabs.splice(1, 0, ['pc', '🖥️ على الكمبيوتر'], ['review', '📐 مراجعة اللوح']);
  if (c.id === 'sarah') tabs.splice(1, 0, ['mood', '🎨 أفكار ومود بورد']);
  if (c.id === 'mahmoud') tabs.splice(1, 0, ['money', '💰 حسابات التطبيق']);
  if (c.id === 'mohra') tabs.splice(1, 0, ['week', '🗓️ جروبات العملاء'], ['wa', '💬 الواتساب والفولو اب']);
  const ti = tabs.findIndex(([k]) => k === 'tasks');
  if (ti > 1) tabs.splice(1, 0, ...tabs.splice(ti, 1)); // التاسكات دايمًا جنب الشات
  if (!tabs.some(([k]) => k === tab)) tab = tabs[0][0];
  $('#drawerBody').innerHTML = `
    <div class="profile">
      <img src="${portrait(c.id)}" alt="${esc(c.name)}" />
      <div>
        <h2>${esc(c.name)} <span class="badge ${c.real ? '' : 'ambient'}">${c.real ? 'شغال بجد' : 'جو عام'}</span></h2>
        <div class="sub">${esc(c.title)} · ${c.age} سنة</div>
        <div class="emo">${esc(c.emojis)}</div>
      </div>
    </div>
    <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div id="pane" class="tabpane ${tab === 'chat' ? 'chat' : ''}"></div>`;
  $('#drawerBody').querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderDrawer(); }));
  ({ chat: paneChat, tasks: paneTasks, rules: paneRules, control: paneControl, about: paneAbout, hr: paneHr, review: paneReview, pc: panePc, mood: paneMood, money: paneMoney, wa: paneWa, week: paneWeek })[tab](c, $('#pane'));
}

// ===== جروب ابتكار =====
const GROUP = '__group';
const groupTyping = new Set();
function openGroup() {
  selected = GROUP;
  pendingFiles = [];
  $('#drawer').hidden = false;
  renderDrawer();
  refreshTokenStates();
}

function groupMsgHtml(m) {
  if (m.who === 'islam') {
    return `<div class="msg islam">${esc(m.text).replace(/\n/g, '<br/>')}${m.files?.length ? `<div class="files">📎 ${m.files.map((f) => esc(f.name)).join('، ')}</div>` : ''}</div>`;
  }
  const c = byId(m.who);
  return `<div class="gmsg"><img src="${face(m.who)}" alt="" /><div class="msg char"><button class="spk" data-who="${esc(m.who)}" title="اسمع بصوته">🔊</button><div class="who">${esc(c?.name || m.who)}</div>${md(m.text)}</div></div>`;
}

async function renderGroup() {
  $('#drawerBody').innerHTML = `
    <div class="profile group-head">
      <div class="faces">${S.characters.map((c) => `<img src="${face(c.id)}" title="${esc(c.name)}" />`).join('')}</div>
      <div>
        <h2>جروب ابتكار</h2>
        <div class="sub">إنت والـ ١١ موظف. نادي حد باسمه علشان هو اللي يرد، أو اكتب للكل وبوسي ترد.</div>
      </div>
    </div>
    <div id="pane" class="tabpane chat">
      <div class="messages" id="gmsgs"><div class="empty">بتحمّل...</div></div>
      <div class="composer">
        <div class="suggest" id="mentions">${S.characters.map((c) => `<button class="sq" data-name="${esc(c.name)}">@${esc(c.name)}</button>`).join('')}</div>
        <div class="chips" id="chips"></div>
        <textarea id="chatInput" placeholder="اكتب للجروب... (Enter للإرسال)"></textarea>
        <div class="row">
          <button class="btn ghost small" id="attach">📎 صورة أو PDF</button>
          <button class="btn ghost small mic" id="micBtn">🎤 اتكلم</button>
          <button class="btn ghost small" id="briefBtn" title="بوسي تقول صباح الخير وتلخص اليوم">☀️ صباح الخير</button>
          <button class="btn ghost small" id="clearGroup" title="يمسح كلام الجروب">🧹 مسح</button>
          <span class="spacer"></span>
          <button class="btn primary" id="sendBtn">إرسال</button>
        </div>
      </div>
    </div>`;
  const log = await office.getGroup();
  if (selected !== GROUP) return;
  const box = $('#gmsgs');
  box.innerHTML = log.length ? log.map(groupMsgHtml).join('') : '<div class="empty">قول صباح الخير للفريق 😄</div>';
  renderGroupTyping();
  box.scrollTop = box.scrollHeight;
  const input = $('#chatInput');
  input.focus();
  const sendIt = async () => {
    const text = input.value.trim();
    if (!text && !pendingFiles.length) return;
    const files = pendingFiles; pendingFiles = []; renderChips();
    input.value = '';
    box.querySelector('.empty')?.remove();
    box.insertAdjacentHTML('beforeend', groupMsgHtml({ who: 'islam', text, files }));
    box.scrollTop = box.scrollHeight;
    await office.sendGroup({ text, files });
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendIt(); } });
  $('#sendBtn').addEventListener('click', sendIt);
  $('#attach').addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
  $('#micBtn').addEventListener('click', () => toggleMic($('#micBtn'), input));
  $('#clearGroup').addEventListener('click', async () => { await office.clearGroup(); renderGroup(); });
  $('#briefBtn').addEventListener('click', () => office.makeBrief());
  $('#mentions').querySelectorAll('.sq').forEach((b) => b.addEventListener('click', () => {
    input.value = `${input.value.trim() ? `${input.value.trimEnd()} ` : ''}يا ${b.dataset.name} `;
    input.focus();
  }));
}

function renderGroupTyping() {
  const box = $('#gmsgs');
  if (!box || selected !== GROUP) return;
  box.querySelector('.msg.typing')?.remove();
  if (groupTyping.size) {
    box.insertAdjacentHTML('beforeend', `<div class="msg typing">${[...groupTyping].map((id) => byId(id)?.name).join(' و')} بيكتب...</div>`);
    box.scrollTop = box.scrollHeight;
  }
}

// --- الشات ---
async function paneChat(c, pane) {
  pane.innerHTML = `
    <div class="messages" id="msgs"><div class="empty">بتحمّل...</div></div>
    <div class="composer">
      <div class="suggest" id="suggest">${(c.suggest || []).map((q) => `<button class="sq">${esc(q)}</button>`).join('')}</div>
      <div class="chips" id="chips"></div>
      <div id="callBar" class="callbar" hidden><span class="lvl"></span><span class="ctext"></span></div>
      <textarea id="chatInput" placeholder="اكتب لـ${esc(c.name)}... (Enter للإرسال، Shift+Enter لسطر جديد)"></textarea>
      ${c.real ? '<div class="tags" id="hashTags" title="اكتب الهاشتاج في الرسالة، أو لوحده عشان يتطبق على آخر رد"><button data-h="#تاسك">#تاسك</button><button data-h="#ابروف">#ابروف</button>' + (c.id === 'kiro' ? '<button data-h="#بوست">#بوست</button>' : '') + '<span>هاشتاج لوحده = على آخر رد</span></div>' : ''}
      <div class="row">
        <button class="btn ghost small" id="attach">📎 صورة أو PDF</button>
        <button class="btn ghost small mic" id="micBtn" title="دوس تبدأ تسجيل، ودوس تاني توقف وتبعت (لحد ٣ دقايق)">🎤 اتكلم</button>
        <button class="btn small call" id="callBtn" title="كلّمه بصوتك وهو يرد عليك بصوته، زي المكالمة">📞 مكالمة</button>
        <button class="btn ghost small" id="clearChat" title="يمسح الشات بس، دليل الشغل بيفضل زي ما هو">🧹 شات جديد</button>
        <span class="spacer"></span>
        <button class="btn primary" id="sendBtn">إرسال</button>
      </div>
    </div>`;
  const log = await office.getChat(c.id);
  if (selected !== c.id || tab !== 'chat') return;
  const msgs = $('#msgs');
  msgs.innerHTML = '';
  if (log.length === 0) {
    msgs.innerHTML = c.real
      ? `<div class="empty">ابدأ الكلام مع ${esc(c.name)}.<br/>أي قاعدة تقولها مرة واحدة زي "بعد كده اعمل كذا" هتتحفظ في دليل الشغل.</div>`
      : `<div class="empty">اتكلم مع ${esc(c.name)} أو دوس على سؤال من تحت.<br/>${esc(c.name)} بيرد بشخصيته عن طريق Claude، ولو Claude مش متاح بيرد بكلام جاهز.</div>`;
  }
  log.forEach((m) => addMsg(m.role, m.text, m.files, m.steps));
  if (busy.has(c.id)) addMsg('typing', `${c.name} ${busy.get(c.id)}`);
  renderChips();
  const input = $('#chatInput');
  input.focus();
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(c); }
  });
  $('#sendBtn').addEventListener('click', () => sendChat(c));
  $('#suggest').querySelectorAll('.sq').forEach((b) => b.addEventListener('click', () => { input.value = b.textContent; sendChat(c); }));
  $('#micBtn').addEventListener('click', () => toggleMic($('#micBtn'), input));
  $('#callBtn').addEventListener('click', () => startCall(c));
  $('#callBar').addEventListener('click', () => { if (live.on) liveInterrupt(); else if (call.on && speakingId) stopSpeaking(); });
  $('#attach')?.addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
  $('#clearChat').addEventListener('click', async () => { await office.clearChat(c.id); renderDrawer(); });
  $('#hashTags')?.querySelectorAll('[data-h]').forEach((b) => b.addEventListener('click', () => {
    input.value = `${input.value.trim()} ${b.dataset.h}`.trim(); input.focus();
  }));
}

// ===== المايك =====
// الشات العادي (إملاء): دوس تبدأ، ودوس تاني تبعت. مفيش قطع لوحده لما تسكت (لحد ٣ دقايق) علشان تفكر براحتك.
// المكالمة بس هي اللي بتحس إنك خلصت (VAD) وبتبعت لوحدها.
const mic = { busy: false, h: null };

// vad=true: بيقف لوحده بعد silenceMs سكوت بعد الكلام (للمكالمة). vad=false: يدوي لحد maxMs.
// أرضية الدوشة بتتحسب بالحد الأدنى المتحرك (rolling minimum) من غير فترة معايرة في الأول،
// فلو بدأت تتكلم أول ما تدوس، الكلام ما بيتحسبش دوشة.
async function listenOnce({ onLevel, onTick, vad = true, silenceMs = 2200, maxMs = 45000, idleMs = 20000 } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  src.connect(an);
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  rec.start(250);
  let started = !vad; // في الإملاء اليدوي أي تسجيل بيتبعت
  let lastVoice = 0;
  let noise = 0.004; // أرضية دوشة مبدئية واطية
  const t0 = performance.now();
  const buf = new Float32Array(an.fftSize);
  let finish;
  const promise = new Promise((resolve) => {
    let done = false;
    let timer = null;
    finish = (cancel) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      const close = () => { stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
      if (cancel || !started) { try { rec.stop(); } catch { /* ignore */ } close(); resolve(null); return; }
      rec.onstop = async () => {
        close();
        const blob = new Blob(parts, { type: 'audio/webm' });
        resolve({ data: new Uint8Array(await blob.arrayBuffer()), mime: 'audio/webm', ms: Math.round(performance.now() - t0) });
      };
      try { rec.stop(); } catch { close(); resolve(null); }
    };
    timer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let k = 0; k < buf.length; k++) sum += buf[k] * buf[k];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      // الحد الأدنى المتحرك: بينزل على طول مع أي لحظة هدوء، وبيطلع ببطء شديد (علشان الكلام ما يرفعوش)
      noise = rms < noise ? rms : noise * 1.004 + 0.00002;
      const thr = Math.max(0.012, noise * 3);
      onLevel?.(Math.min(1, rms / (thr * 3)));
      onTick?.(now - t0);
      if (rms > thr) { started = true; lastVoice = now; }
      if (now - t0 > maxMs) { finish(false); return; }
      if (!vad) return;
      if (started && now - lastVoice > silenceMs) finish(false);
      else if (!started && now - t0 > idleMs) finish(true);
    }, 50);
  });
  return { promise, stop: () => finish(false), cancel: () => finish(true) };
}

const fmtSec = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

// زرار 🎤 (إملاء): دوسة تبدأ، ودوسة تانية توقف وتبعت (Gemini أو Groq). لحد ٣ دقايق.
async function toggleMic(btn, input) {
  if (mic.busy) return;
  if (mic.h) { mic.h.stop(); return; }
  const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
  try {
    mic.h = await listenOnce({
      vad: false, maxMs: 180000,
      onLevel: (l) => btn.style.setProperty('--lvl', l.toFixed(2)),
      onTick: (ms) => { btn.textContent = `🔴 ${fmtSec(ms)} · دوس للإرسال`; },
    });
  } catch {
    toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
    return;
  }
  btn.classList.add('rec');
  const audio = await mic.h.promise;
  mic.h = null;
  btn.classList.remove('rec');
  btn.style.setProperty('--lvl', 0);
  if (!audio) { btn.textContent = label; return; }
  mic.busy = true;
  btn.textContent = '⏳ بكتب كلامك...';
  try {
    const r = await office.transcribe(audio);
    if (r?.ok) toast(r.note ? `⚠️ ${r.note}` : `⏱ ${r.ms} ms · ${r.device === 'gemini' ? 'Gemini' : 'Groq'}`, r.note ? 5000 : 2500);
    if (r.ok && r.text) {
      input.value = (input.value ? `${input.value.trimEnd()} ` : '') + r.text;
      input.focus();
    } else toast(r.error || 'ما فهمتش الكلام، جرب تاني.', 6000);
  } finally {
    mic.busy = false;
    btn.textContent = label;
  }
}

// ===== المكالمة: زي وضع الصوت في Claude =====
// تدوس مرة: يسمعك، لما تسكت يبعت كلامك، الشخصية ترد بصوتها، وبعدها يسمعك تاني لوحده
const call = { on: false, id: null, h: null };
function setCallState(state, level) {
  const bar = $('#callBar');
  if (!bar) return;
  const c = byId(call.id);
  const txt = {
    listening: '🎧 بسمعك... اتكلم براحتك، ولما تسكت هبعت كلامك',
    writing: '✍️ بكتب كلامك...',
    thinking: `💭 ${c?.name || ''} بيفكر...`,
    speaking: `🔊 ${c?.name || ''} بيتكلم... (دوس على الشريط ده علشان تقاطعه)`,
  }[state] || '';
  bar.hidden = !call.on;
  bar.dataset.state = state;
  bar.querySelector('.ctext').textContent = txt;
  if (level !== undefined) bar.style.setProperty('--lvl', level.toFixed(2));
}
async function startCall(c) {
  if (call.on) { endCall(); return; }
  if (S.settings?.callMode !== 'classic' && S.settings?.hasGemini) {
    const r = await startLiveCall(c);
    if (r) return;
  }
  call.on = true;
  call.id = c.id;
  $('#callBtn').classList.add('on');
  $('#callBtn').textContent = '⏹️ اقفل المكالمة';
  try {
    office.voicePrepare?.();
    while (call.on && selected === c.id) {
      setCallState('listening', 0);
      try {
        call.h = await listenOnce({ vad: true, silenceMs: 2200, onLevel: (l) => setCallState('listening', l) });
      } catch {
        toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
        break;
      }
      const audio = await call.h.promise;
      call.h = null;
      if (!call.on) break;
      if (!audio) continue;
      setCallState('writing');
      const r = await office.transcribe(audio);
      if (r?.ok) toast(`⏱ ${r.ms} ms · ${r.device === 'gemini' ? 'Gemini' : 'Groq'}`, 2000);
      if (!call.on) break;
      if (!r.ok) { toast(r.error, 6000); if (/إنترنت|مش شغال/.test(r.error || '')) break; continue; }
      if (!r.text) continue;
      setCallState('thinking');
      const res = await voiceTurn(c, r.text);
      if (!call.on) break;
      if (!res?.ok) { toast(res?.error || 'حصلت مشكلة، جرب تاني.', 6000); continue; }
    }
  } finally {
    endCall();
  }
}
// دور واحد في المكالمة: كلامك يتكتب في الشات، والرد يتكتب ويتقال جملة جملة وهو لسه بيوصل
const deltaSinks = new Map();
async function voiceTurn(c, text) {
  addMsg('islam', text);
  const reqId = `v${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  let shown = '';
  let bubble = null;
  let q = null;
  deltaSinks.set(reqId, (d) => {
    if (!call.on) return;
    if (!q) { q = startSpeech(c.id); setCallState('speaking'); }
    q.feed(d);
    shown += d;
    if (selected === c.id && tab === 'chat') {
      $('#msgs')?.querySelector('.typing')?.remove();
      if (!bubble) bubble = addMsg('char', shown);
      else { bubble.innerHTML = `<button class="spk" data-who="${esc(c.id)}" title="اسمع الرد بصوته">🔊</button>${md(shown)}`; $('#msgs').scrollTop = $('#msgs').scrollHeight; }
    }
  });
  let r;
  try {
    r = await office.voiceChat({ charId: c.id, text, reqId });
  } finally {
    deltaSinks.delete(reqId);
  }
  if (r.spentToday !== undefined) { S.spentToday = r.spentToday; renderTop(); }
  if (r.ok) {
    if (selected === c.id && tab === 'chat' && bubble && r.reply && r.reply !== shown) bubble.innerHTML = `<button class="spk" data-who="${esc(c.id)}" title="اسمع الرد بصوته">🔊</button>${md(r.reply)}`;
    if (r.note) toast(r.note, 6000);
    if (q) { q.end(); setCallState('speaking'); await q.done; }
  } else if (selected === c.id && tab === 'chat') addMsg('err', r.error);
  return r;
}
// ===== مكالمة Gemini Live: المايك بيتبعت PCM 16kHz أول بأول، والرد صوت 24kHz بيتشغل على طول =====
// لو إسلام اتكلم أو داس على الشريط، الصوت اللي بيتقال بيتمسح فورًا (barge-in).
const live = { on: false, cap: null, play: null, sources: new Set(), nextT: 0, mute: false, inB: null, outB: null, inT: '', outT: '', loud: 0, noise: 0.004 };
function liveStopPlayback() {
  for (const src of live.sources) { try { src.stop(); } catch { /* ignore */ } }
  live.sources.clear();
  live.nextT = 0;
}
function livePlay(b64, rate) {
  if (!live.play || live.mute) return;
  const bin = atob(b64);
  const n = bin.length >> 1;
  if (!n) return;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; f[i] = v / 32768; }
  const ab = live.play.createBuffer(1, n, rate || 24000);
  ab.copyToChannel(f, 0);
  const src = live.play.createBufferSource();
  src.buffer = ab;
  src.connect(live.play.destination);
  const now = live.play.currentTime;
  if (live.nextT < now + 0.03) live.nextT = now + 0.06;
  src.start(live.nextT);
  live.nextT += ab.duration;
  live.sources.add(src);
  src.onended = () => { live.sources.delete(src); if (!live.sources.size && live.on) setCallState('listening'); };
  setCallState('speaking');
}
function liveBubble(role, text) {
  if (selected !== call.id || tab !== 'chat') return null;
  const key = role === 'islam' ? 'inB' : 'outB';
  const tkey = role === 'islam' ? 'inT' : 'outT';
  live[tkey] += text;
  const b = live[key];
  if (!b || !b.isConnected) { live[key] = addMsg(role, live[tkey]); return live[key]; }
  if (role === 'char') b.innerHTML = `<button class="spk" data-who="${esc(call.id)}" title="اسمع الرد بصوته">🔊</button>${md(live[tkey])}`;
  else b.textContent = live[tkey];
  $('#msgs').scrollTop = $('#msgs').scrollHeight;
  return b;
}
function liveTurnEnd() { live.inB = null; live.outB = null; live.inT = ''; live.outT = ''; }
function onLiveEvent(ev) {
  if (!live.on) return;
  if (ev.type === 'audio') livePlay(ev.data, ev.rate);
  else if (ev.type === 'inText') { if (live.outT) liveTurnEnd(); live.mute = false; liveBubble('islam', ev.text); }
  else if (ev.type === 'outText') liveBubble('char', ev.text);
  else if (ev.type === 'interrupted') { liveStopPlayback(); liveTurnEnd(); setCallState('listening'); }
  else if (ev.type === 'turnComplete') { live.mute = false; liveTurnEnd(); if (ev.spentToday !== undefined) { S.spentToday = ev.spentToday; renderTop(); } }
  else if (ev.type === 'tool') toast(`🛠️ ${TOOL_LABEL[ev.name] || STEP_LABEL[ev.name] || ev.name}`, 2500);
  else if (ev.type === 'note') toast(ev.text, 6000);
  else if (ev.type === 'error') toast(`Gemini Live: ${ev.error}`, 6000);
  else if (ev.type === 'end') { if (ev.why) toast(ev.why, 7000); endCall(); }
}
// إسلام داس على الشريط أو بدأ يتكلم: نسكّت الصوت فورًا، والباقي من نفس الرد ما يتشغلش
function liveInterrupt() {
  if (!live.on || !live.sources.size) return;
  liveStopPlayback();
  live.mute = true;
  setCallState('listening');
}
async function startLiveCall(c) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
    return true;
  }
  call.on = true; call.id = c.id; live.on = true;
  $('#callBtn').classList.add('on');
  $('#callBtn').textContent = '⏳ بتصل...';
  setCallState('thinking');
  const r = await office.liveStart({ charId: c.id });
  if (!r?.ok) {
    stream.getTracks().forEach((t) => t.stop());
    live.on = false; call.on = false;
    $('#callBtn').classList.remove('on'); $('#callBtn').textContent = '📞 مكالمة';
    $('#callBar').hidden = true;
    toast(`${r?.error || 'Gemini Live ما اشتغلش'}، هكمل بالمكالمة العادية.`, 6000);
    return false; // المكالمة العادية تشتغل بدلها
  }
  $('#callBtn').textContent = '⏹️ اقفل المكالمة';
  try {
    live.play = new AudioContext({ sampleRate: 24000 });
    const ctx = new AudioContext({ sampleRate: 16000 });
    await ctx.audioWorklet.addModule('pcm-worklet.js');
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'pcm16', { processorOptions: { chunk: 1600 } });
    node.port.onmessage = (e) => {
      if (!live.on) return;
      const { pcm, rms } = e.data;
      office.liveAudio(pcm);
      // أرضية الدوشة المتحركة: لو صوت إسلام عالي بوضوح وهي بتتكلم، نقطعها على طول
      live.noise = rms < live.noise ? rms : live.noise * 1.004 + 0.00002;
      const thr = Math.max(0.05, live.noise * 6);
      live.loud = rms > thr ? live.loud + 1 : 0;
      if (live.loud >= 3) liveInterrupt();
      if (!live.sources.size) setCallState('listening', Math.min(1, rms / 0.08));
    };
    src.connect(node);
    live.cap = { stream, ctx, node };
    setCallState('listening', 0);
    toast(`📞 ${c.name} معاك على Gemini Live`, 2500);
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    toast(`مشكلة في الصوت: ${err.message}`, 6000);
    endCall();
  }
  return true;
}
function endLive() {
  if (!live.on && !live.cap) return;
  live.on = false;
  office.liveStop?.();
  liveStopPlayback();
  try { live.cap?.node.disconnect(); } catch { /* ignore */ }
  live.cap?.stream.getTracks().forEach((t) => t.stop());
  live.cap?.ctx.close().catch(() => {});
  live.play?.close().catch(() => {});
  live.cap = null; live.play = null; live.mute = false;
  liveTurnEnd();
}

function endCall() {
  endLive();
  call.on = false;
  call.h?.cancel();
  call.h = null;
  stopSpeaking();
  const b = $('#callBtn');
  if (b) { b.classList.remove('on'); b.textContent = '📞 مكالمة'; }
  const bar = $('#callBar');
  if (bar) bar.hidden = true;
}

function renderChips() {
  const box = $('#chips');
  if (!box) return;
  box.innerHTML = pendingFiles.map((f, i) => `<span class="chip">📄 ${esc(f.name)} <button data-i="${i}">✕</button></span>`).join('');
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { pendingFiles.splice(Number(b.dataset.i), 1); renderChips(); }));
}

const STEP_LABEL = {
  Read: '📖 بيقرا', Write: '💾 بيعمل ملف', Edit: '✏️ بيعدّل ملف', Glob: '🔎 بيدوّر في الملفات', Grep: '🔎 بيدوّر في الملفات',
  WebSearch: '🌐 بيدوّر في النت', WebFetch: '🌐 بيفتح صفحة', save_rule: '📌 بيحفظ قاعدة', assign_task: '📋 بيوزّع تاسك',
  boq_list: '🧮 بيشوف حسبات الكميات', boq_template: '🧮 بيجهّز حاسبة الكميات', boq_get: '🧮 بيقرا حسبة', boq_save: '🧮 بيعمل حسبة كميات',
  generate_image: '🎨 بيعمل صورة', calendar_list: '📅 بيشوف الكالندر', calendar_add: '📅 بيحط ميعاد', project_list: '🏗️ بيشوف المشاريع', followup_add: '🔁 بيحط فولو اب', wa_chats: '💬 بيشوف الواتساب',
};
function stepLine(st) {
  if (st.kind === 'result') {
    if (st.shot) return `<button class="cad-shot" data-out="${esc(st.shot)}"><img src="${fileUrl(st.shot)}" alt="" loading="lazy" /></button>`;
    return st.error ? `<div class="step err">⚠️ ${esc(st.text)}</div>` : '';
  }
  const label = STEP_LABEL[st.name] || TOOL_LABEL[st.name] || `🔧 ${esc(st.name)}`;
  const what = st.why || (st.file ? String(st.file).split(/[\\/]/).pop() : '') || st.query || '';
  return `<div class="step">${label}${what ? ` <span>${esc(String(what).slice(0, 90))}</span>` : ''}</div>`;
}
const isImg = (n) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(n);
const isVid = (n) => /\.(mp4|webm|mov)$/i.test(n);
function outputsHtml(files) {
  return `<div class="outs">${files.map((f) => {
    if (isImg(f.name)) return `<button class="out img" data-out="${esc(f.path)}" title="${esc(f.name)}"><img src="${fileUrl(f.path)}" alt="" loading="lazy" /><span>${esc(f.name)}</span></button>`;
    if (isVid(f.name)) return `<div class="out vid"><video src="${fileUrl(f.path)}" controls preload="metadata"></video><button class="btn small ghost" data-out="${esc(f.path)}">${esc(f.name)}</button></div>`;
    return `<button class="out file" data-out="${esc(f.path)}">📄 ${esc(f.name)}</button>`;
  }).join('')}</div>`;
}
function bindOuts(el) {
  el.querySelectorAll('[data-out]').forEach((b) => b.addEventListener('click', () => office.openOutput(b.dataset.out)));
}

// زرار "تاسك" جنب كل نقطة في رد الموظف، و"موافق/بوست" تحت الرد
function bindMsgActions(d, text) {
  const c = byId(selected);
  if (!c?.real || !text) return;
  const charId = c.id;
  d.querySelectorAll('.md li').forEach((li) => {
    const b = document.createElement('button');
    b.className = 'li-task'; b.title = 'خليها تاسك على ' + c.name; b.textContent = '📌 تاسك';
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const line = li.textContent.replace('📌 تاسك', '').trim();
      await office.taskFromLine({ charId, line, context: text });
      b.textContent = '✓ اتعملت'; b.disabled = true;
      toast(`📋 نزلت تاسك على ${c.name}`);
    });
    li.appendChild(b);
  });
  const row = document.createElement('div');
  row.className = 'msg-acts';
  row.innerHTML = `<button data-k="approve">✅ موافق</button>${charId === 'kiro' ? '<button data-k="post">📣 البوست ده موافق</button>' : ''}<button data-k="task">📋 الرد كله تاسك</button>`;
  row.querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
    const k = b.dataset.k;
    if (k === 'task') await office.taskFromLine({ charId, line: (text.split('\n').find((x) => x.trim().length > 3) || 'تاسك من الشات').replace(/[*#>`_]/g, ''), context: text });
    else await office.addApproval({ kind: k, charId, text });
    b.textContent = '✓'; b.disabled = true;
    toast(k === 'task' ? `📋 نزلت تاسك على ${c.name}` : '✅ اتسجلت موافقتك');
  }));
  d.appendChild(row);
}

function addMsg(role, text, files, steps) {
  const msgs = $('#msgs');
  if (!msgs) return null;
  msgs.querySelector('.empty')?.remove();
  const d = document.createElement('div');
  d.className = `msg ${role}`;
  d.innerHTML = (steps?.length ? `<details class="steps-done"><summary>🛠️ اشتغل ${steps.filter((x) => x.kind === 'tool').length} خطوة</summary>${steps.map(stepLine).join('')}</details>` : '')
    + (role === 'char' ? `<button class="spk" data-who="${esc(selected)}" title="اسمع الرد بصوته">🔊</button>${md(text)}` : esc(text).replace(/\n/g, '<br/>'))
    + (files?.length ? (role === 'char' ? outputsHtml(files) : `<div class="files">📎 ${files.map((f) => esc(f.name)).join('، ')}</div>`) : '');
  if (role === 'char') { bindOuts(d); bindMsgActions(d, text); }
  msgs.appendChild(d);
  msgs.scrollTop = msgs.scrollHeight;
  return d;
}

// خطوات الموظف وهو شغال (بتظهر أول بأول تحت "بيكتب...")
function onChatStep({ charId, step }) {
  if (selected !== charId || tab !== 'chat') return;
  const msgs = $('#msgs');
  if (!msgs) return;
  let t = msgs.querySelector('.typing');
  if (!t) t = addMsg('typing', `${byId(charId).name} شغال...`);
  let box = t.querySelector('.live-steps');
  if (!box) {
    t.insertAdjacentHTML('beforeend', `<div class="live-steps"></div><button class="btn small ghost stopw">⏹️ وقّف</button>`);
    box = t.querySelector('.live-steps');
    t.querySelector('.stopw').addEventListener('click', () => { office.stopChat(charId); toast('بوقّفه...'); });
  }
  const html = stepLine(step);
  if (!html) return;
  box.insertAdjacentHTML('beforeend', html);
  const last = box.lastElementChild;
  if (last?.matches('[data-out]')) last.addEventListener('click', () => office.openOutput(last.dataset.out));
  msgs.scrollTop = msgs.scrollHeight;
}

async function sendChat(c, { quiet = false } = {}) {
  const input = $('#chatInput');
  const text = input.value.trim();
  if (!text && pendingFiles.length === 0) return;
  if (busy.has(c.id)) { toast(`${c.name} لسه بيرد على اللي قبلها`); return null; }
  const files = pendingFiles;
  pendingFiles = [];
  input.value = '';
  renderChips();
  addMsg('islam', text, files);
  const r = await office.sendChat({ charId: c.id, text, files });
  if (r.scripted) await new Promise((ok) => setTimeout(ok, 500 + Math.random() * 700));
  if (r.spentToday !== undefined) { S.spentToday = r.spentToday; renderTop(); }
  if (selected === c.id && tab === 'chat') {
    $('#msgs')?.querySelector('.typing')?.remove();
    if (r.ok) { addMsg('char', r.reply, r.files, r.steps); say(c.id, r.reply.split('\n')[0].slice(0, 90), 7000); if (S.settings.voiceReplies && !quiet) speak(c.id, r.reply); if (r.openTab) setTimeout(() => { tab = r.openTab; renderDrawer(); }, 1200); }
    else addMsg('err', r.error);
  } else if (r.ok) {
    say(c.id, 'رديت عليك في الشات 💬', 6000);
  }
  if (!r.ok) toast(r.error, 6000);
  return r;
}

// --- التاسكات ---
function taskCard(t, withOwner = false) {
  const c = byId(t.charId);
  const when = new Date(t.createdAt).toLocaleString('ar-EG', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return `
    <div class="card" data-task="${t.id}">
      <h4>${withOwner ? `${esc(c?.name)}: ` : ''}${esc(t.title)} <span class="st ${t.status}">${STATUS[t.status] || t.status}</span></h4>
      <div class="meta">${TASK_FROM[t.from] || (t.by === 'boussy' ? '🤖 من بوسي' : '✍️ منك')} · ${when}${t.files?.length ? ` · 📎 ${t.files.length}` : ''}${t.feedback?.length ? ` · ملاحظات: ${t.feedback.length}` : ''}</div>
      ${t.details ? `<div class="hint" style="margin-top:4px">${esc(t.details).replace(/\n/g, '<br/>')}</div>` : ''}
      ${t.status === 'error' ? `<div class="msg err" style="margin-top:6px">${esc(t.error || '')}</div>` : ''}
      ${t.result ? `<div class="result">${md(t.result)}</div>` : ''}
      <div class="btns">
        ${t.status === 'review' ? '<button class="btn ok small" data-act="approve">موافق ✅</button><button class="btn ghost small" data-act="feedback">عندي ملاحظات</button>' : ''}
        ${t.status === 'error' ? '<button class="btn ghost small" data-act="retry">إعادة</button>' : ''}
        ${t.status === 'queued' ? '<button class="btn ghost small" data-act="runnow">▶️ شغّلها دلوقتي</button>' : ''}
        ${t.result ? '<button class="btn ghost small" data-act="copy">نسخ النتيجة</button>' : ''}
        ${t.status !== 'running' ? '<button class="btn ghost small" data-act="delete">مسح</button>' : ''}
      </div>
    </div>`;
}

function wireTaskButtons(root, after) {
  root.querySelectorAll('[data-task]').forEach((card) => {
    const id = card.dataset.task;
    card.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.act;
      if (act === 'approve') await office.approveTask(id);
      if (act === 'retry') await office.retryTask(id);
      if (act === 'runnow') await office.runTaskNow(id);
      if (act === 'delete') await office.deleteTask(id);
      if (act === 'copy') {
        const t = S.tasks.find((x) => x.id === id);
        await navigator.clipboard.writeText(t?.result || '');
        toast('اتنسخت ✅');
        return;
      }
      if (act === 'feedback') {
        const box = document.createElement('div');
        box.innerHTML = `<textarea rows="3" style="width:100%;margin-top:8px;border:1px solid var(--line);border-radius:10px;padding:8px" placeholder="اكتب ملاحظاتك وهو هيعدّل..."></textarea>
          <div class="btns"><button class="btn primary small">ابعت الملاحظات</button></div>`;
        card.appendChild(box);
        const ta = box.querySelector('textarea');
        ta.focus();
        box.querySelector('button').addEventListener('click', async () => {
          if (!ta.value.trim()) return;
          await office.feedbackTask({ id, text: ta.value.trim() });
          await reload(); after();
        });
        b.disabled = true;
        return;
      }
      await reload(); after();
    }));
  });
}

const TASK_FROM = { manual: '✍️ منك', chat: '💬 من الشات (#تاسك)', meeting: '🪑 من اجتماع', boussy: '🤖 بوسي وزعته', schedule: '⏰ شغل مجدول' };
function tasksLabel(id) {
  const open = S.tasks.filter((t) => t.charId === id && (t.status === 'running' || t.status === 'review')).length;
  return `📋 التاسكات${open ? ` <span class="tcount">${open}</span>` : ''}`;
}
let paneTaskFilter = 'all';
function paneTasks(c, pane) {
  const mine = S.tasks.filter((t) => t.charId === c.id).sort((a, b) => b.createdAt - a.createdAt);
  const F = { all: ['الكل', () => true], running: ['⏳ شغال', (t) => t.status === 'running'], queued: ['🌙 بالليل', (t) => t.status === 'queued'], review: ['🔔 مستني موافقتك', (t) => t.status === 'review'], approved: ['✅ خلص', (t) => t.status === 'approved'], error: ['⚠️ اتعطل', (t) => t.status === 'error'] };
  if (!F[paneTaskFilter]) paneTaskFilter = 'all';
  const shown = mine.filter(F[paneTaskFilter][1]);
  pane.innerHTML = `
    <div class="tfilters">${Object.entries(F).map(([k, [l, fn]]) => { const n = mine.filter(fn).length; return k !== 'all' && !n ? '' : `<button data-tf="${k}" class="${k === paneTaskFilter ? 'cur' : ''}">${l} <small>${n}</small></button>`; }).join('')}
      <span class="spacer"></span><button class="btn primary small" id="tNewBtn">➕ تاسك جديد</button></div>
    <div class="card" id="tNew" hidden>
      <label class="field"><span>تاسك جديد لـ${esc(c.name)}</span><input id="tTitle" placeholder="العنوان، مثلًا: راجع لوحة المطبخ ده" /></label>
      <label class="field"><span>التفاصيل والمطلوب بالظبط</span><textarea id="tDetails" rows="4"></textarea></label>
      ${speedPicker('tSpeed')}
      <div class="chips" id="chips"></div>
      <div class="btns">
        <button class="btn ghost small" id="attach">📎 صورة أو PDF</button>
        <span class="spacer"></span>
        <button class="btn primary" id="tCreate">ابدأ التاسك</button>
      </div>
    </div>
    ${shown.length ? shown.map((t) => taskCard(t)).join('') : `<div class="empty">${mine.length ? 'مفيش تاسكات هنا.' : `مفيش تاسكات لسه. التاسكات بتنزل هنا من الشات (#تاسك)، والاجتماعات، وبوسي، أو دوس "تاسك جديد".`}</div>`}`;
  pane.querySelectorAll('[data-tf]').forEach((b) => b.addEventListener('click', () => { paneTaskFilter = b.dataset.tf; paneTasks(c, pane); }));
  $('#tNewBtn').addEventListener('click', () => { $('#tNew').hidden = !$('#tNew').hidden; if (!$('#tNew').hidden) $('#tTitle').focus(); });
  renderChips();
  $('#attach')?.addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
  $('#tCreate').addEventListener('click', async () => {
    const title = $('#tTitle').value.trim();
    if (!title) { toast('اكتب عنوان للتاسك'); return; }
    await office.createTask({ charId: c.id, title, details: $('#tDetails').value.trim(), files: pendingFiles, speed: speedOf('tSpeed') });
    pendingFiles = [];
    await reload(); renderDrawer();
  });
  wireTaskButtons(pane, renderDrawer);
}

// --- دليل الشغل ---
function paneRules(c, pane) {
  const rules = c.state.rules;
  pane.innerHTML = `
    <p class="hint">دي القواعد اللي ${esc(c.name)} حافظها عن طريقتك وبيطبقها على طول. بتتحفظ لوحدها لما تقوله "بعد كده اعمل كذا"، وتقدر تضيف أو تعدل أو تمسح بإيدك.</p>
    ${rules.length ? rules.map((r, i) => `
      <div class="card rule" data-rule="${r.id}">
        <span class="n">${i + 1}.</span><span class="t">${esc(r.text)}</span>
        <button class="btn ghost small" data-act="edit">تعديل</button>
        <button class="btn ghost small" data-act="del">مسح</button>
      </div>`).join('') : '<div class="empty">لسه مفيش قواعد محفوظة.</div>'}
    <div class="card">
      <label class="field"><span>قاعدة جديدة</span><textarea id="newRule" rows="2" placeholder="مثلًا: الهاشتاجز دايمًا ٣ بس، بالعربي، وفي آخر البوست"></textarea></label>
      <div class="btns"><span class="spacer"></span><button class="btn primary small" id="addRule">إضافة</button></div>
    </div>`;
  $('#addRule').addEventListener('click', async () => {
    const text = $('#newRule').value.trim();
    if (!text) return;
    c.state.rules = await office.addRule({ charId: c.id, text });
    renderDrawer();
  });
  pane.querySelectorAll('[data-rule]').forEach((row) => {
    const id = row.dataset.rule;
    row.querySelector('[data-act="del"]').addEventListener('click', async () => {
      c.state.rules = await office.deleteRule({ charId: c.id, id }); renderDrawer();
    });
    row.querySelector('[data-act="edit"]').addEventListener('click', () => {
      const r = c.state.rules.find((x) => x.id === id);
      row.innerHTML = `<textarea rows="2" class="t" style="border:1px solid var(--line);border-radius:8px;padding:6px">${esc(r.text)}</textarea><button class="btn primary small">حفظ</button>`;
      row.querySelector('button').addEventListener('click', async () => {
        c.state.rules = await office.updateRule({ charId: c.id, id, text: row.querySelector('textarea').value.trim() });
        renderDrawer();
      });
    });
  });
}

// --- المهارات والمزاج ---
function paneControl(c, pane) {
  pane.innerHTML = `
    <p class="hint">لوحة التحكم: ارفع أو قلل مهارات ${esc(c.name)}، وغيّر مزاجه. ده بيأثر على أسلوبه وتركيزه في الرد.</p>
    <h3 class="sec">المهارات</h3>
    ${Object.entries(c.state.skills).map(([k, v]) => `
      <div class="skill"><span>${esc(k)}</span><input type="range" min="0" max="10" value="${v}" data-skill="${esc(k)}" /><b>${v}</b></div>`).join('')}
    <h3 class="sec">المزاج</h3>
    <div class="emotions">${EMOTIONS.map((e) => `<button class="${e === c.state.emotion ? 'active' : ''}" data-emo="${e}">${e}</button>`).join('')}</div>`;
  pane.querySelectorAll('[data-skill]').forEach((r) => {
    r.addEventListener('input', () => { r.nextElementSibling.textContent = r.value; });
    r.addEventListener('change', async () => {
      c.state = await office.control({ charId: c.id, skills: { [r.dataset.skill]: Number(r.value) } });
    });
  });
  pane.querySelectorAll('[data-emo]').forEach((b) => b.addEventListener('click', async () => {
    c.state = await office.control({ charId: c.id, emotion: b.dataset.emo });
    renderDrawer();
  }));
}

// --- الشخصية ---
function paneAbout(c, pane) {
  pane.innerHTML = `
    <h3 class="sec">الشخصية</h3><ul class="plain">${c.personality.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    ${c.background ? `<h3 class="sec">الخلفية</h3><p>${esc(c.background)}</p>` : ''}
    ${c.work ? `<h3 class="sec">الشغل</h3><ul class="plain">${c.work.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    ${c.style ? `<h3 class="sec">أسلوب الكلام</h3><p>${esc(c.style)}</p>` : ''}
    ${c.lines ? `<h3 class="sec">بيقول كده في المكتب</h3><ul class="plain">${c.lines.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <p class="hint">${esc(c.name)} من شخصيات الجو العام: كلامه جاهز ومتبرمج، فمش بيصرف أي حاجة من الـ API.</p>` : ''}`;
}

// ===== ملفات الموظفين (عند زيكو في الـ HR) =====
function paneHr(_c, pane) {
  pane.innerHTML = `
    <p class="hint">ملف كل موظف: صورته، وظيفته، الوصف الوظيفي، ومؤهلاته. دوس على أي حد تفتح الـ CV بتاعه.</p>
    <div class="cv-grid">${S.characters.map((x) => `
      <button class="cv-card" data-cv="${x.id}">
        <img src="${portrait(x.id)}" alt="" />
        <b>${esc(x.name)}</b>
        <span>${esc(x.title.split('،')[0])}</span>
        <small>${esc(S.cv?.[x.id]?.department || '')}</small>
      </button>`).join('')}</div>`;
  pane.querySelectorAll('[data-cv]').forEach((b) => b.addEventListener('click', () => openCv(b.dataset.cv)));
}

const cvList = (arr) => (arr?.length ? `<ul class="plain">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="hint">مفيش.</p>');
function openCv(id, editing = false) {
  const c = byId(id);
  const v = S.cv?.[id] || {};
  const field = (k, label, rows = 3) => `<label class="field"><span>${label}${rows > 1 ? ' (كل حاجة في سطر)' : ''}</span>${rows > 1
    ? `<textarea id="cv_${k}" rows="${rows}">${esc((v[k] || []).join('\n'))}</textarea>`
    : `<input id="cv_${k}" value="${esc(v[k] ?? '')}" />`}</label>`;
  if (editing) {
    openModal(`
      <h2>✏️ تعديل ملف ${esc(c.name)}</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr 120px;gap:8px">${field('department', 'القسم', 1)}${field('reportsTo', 'المدير المباشر', 1)}${field('since', 'من سنة', 1)}</div>
      ${field('jd', 'الوصف الوظيفي', 5)}
      ${field('education', 'المؤهل الدراسي', 2)}
      ${field('experience', 'الخبرة', 1)}
      ${field('certificates', 'الشهادات والدورات', 3)}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('tools', 'البرامج', 3)}${field('languages', 'اللغات', 3)}</div>
      <div class="btns"><button class="btn primary" id="cvSave">حفظ</button><button class="btn ghost" id="cvBack">رجوع</button><span class="spacer"></span><button class="btn ghost small" id="cvReset">رجّع الأصلي</button></div>`);
    const val = (k) => $(`#cv_${k}`).value;
    $('#cvSave').addEventListener('click', async () => {
      S = await office.saveCv({ id, data: Object.fromEntries(['department', 'reportsTo', 'since', 'jd', 'education', 'experience', 'certificates', 'tools', 'languages'].map((k) => [k, val(k)])) });
      toast('اتحفظ ✅');
      openCv(id);
    });
    $('#cvBack').addEventListener('click', () => openCv(id));
    $('#cvReset').addEventListener('click', async () => { S = await office.resetCv(id); openCv(id); });
    return;
  }
  openModal(`
    <div class="cv">
      <div class="cv-head">
        <img src="${portrait(id)}" alt="${esc(c.name)}" />
        <div>
          <div class="cv-co">ابتكار · ملف موظف</div>
          <h2>${esc(c.name)} <small dir="ltr">${esc(c.nameEn || '')}</small></h2>
          <div class="cv-title">${esc(c.title)}</div>
          <div class="cv-meta">
            <span>🎂 ${c.age} سنة</span>
            ${v.department ? `<span>🏢 ${esc(v.department)}</span>` : ''}
            ${v.reportsTo ? `<span>👤 تبع: ${esc(v.reportsTo)}</span>` : ''}
            ${v.since ? `<span>📅 في ابتكار من ${v.since}</span>` : ''}
          </div>
        </div>
      </div>
      <h3 class="sec">الوصف الوظيفي</h3>${cvList(v.jd)}
      <div class="cv-cols">
        <div><h3 class="sec">المؤهل الدراسي</h3>${cvList(v.education)}<h3 class="sec">الخبرة</h3><p>${esc(v.experience || '—')}</p></div>
        <div><h3 class="sec">الشهادات والدورات</h3>${cvList(v.certificates)}</div>
      </div>
      <div class="cv-cols">
        <div><h3 class="sec">البرامج</h3>${cvList(v.tools)}</div>
        <div><h3 class="sec">اللغات</h3>${cvList(v.languages)}</div>
      </div>
    </div>
    <div class="btns noprint">
      <button class="btn ghost" id="cvBack">⬅️ كل الملفات</button>
      <button class="btn ghost" id="cvEdit">✏️ تعديل</button>
      <span class="spacer"></span>
      <button class="btn primary" id="cvPrint">🖨️ طباعة / PDF</button>
    </div>`);
  $('#cvBack').addEventListener('click', closeModal);
  $('#cvEdit').addEventListener('click', () => openCv(id, true));
  $('#cvPrint').addEventListener('click', () => { document.body.classList.add('printing-cv'); window.print(); setTimeout(() => document.body.classList.remove('printing-cv'), 500); });
}

// ===== محمود: حسابات تطبيق ابتكار =====
function collectsHtml() {
  const L = (S.collects || []).slice().reverse().slice(0, 12);
  if (!L.length) return '';
  const st = { ask: '🔔 مستني ردك', drafted: '✍️ الرسالة اتجهزت', skipped: '✕ قلت لأ' };
  return `<h3 class="sec">💬 تذكيرات الفلوس</h3><ul class="plain">${L.map((c) => `<li>${st[c.status] || c.status} · <b>${esc(c.client || c.name)}</b> ${egp(c.amount)} <small class="muted">${esc(c.reason)}</small></li>`).join('')}</ul>`;
}

// --- مهرة: دليل الأسلوب وجدول الفولو اب ---
const FU_ST = { scheduled: '🕒 متجدول', queued: '🔔 مستني موافقتك', sent: '✅ اتبعت', skipped: '✕ اتلغى' };
async function paneWa(c, pane) {
  const tone = await office.toneGet(c.id);
  if (!pane.isConnected) return;
  const fus = (S.followups || []).filter((f) => f.charId === c.id).sort((a, b) => a.when - b.when);
  const next = fus.filter((f) => f.status === 'scheduled' || f.status === 'queued');
  const past = fus.filter((f) => f.status === 'sent' || f.status === 'skipped').slice(-15).reverse();
  const when = (t) => new Date(t).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const row = (f) => `<tr data-fu="${f.id}" class="${f.status}"><td><small>${when(f.when)}</small></td><td><b>${esc(f.chat || f.phone)}</b>${f.why ? `<div class="muted">${esc(f.why)}</div>` : ''}</td><td class="fu-text">${esc(f.text).replace(/\n/g, '<br>')}</td><td><small>${FU_ST[f.status] || f.status}</small></td>
    <td class="pl-act">${f.status === 'scheduled' ? '<button class="btn small ghost" data-fua="now" title="جهزها دلوقتي">⏩</button><button class="btn small ghost" data-fua="skip" title="إلغاء">✕</button>' : f.status === 'skipped' ? '<button class="x" data-fua="del" title="مسح">🗑️</button>' : ''}</td></tr>`;
  const tmr = new Date(Date.now() + 2 * 864e5); tmr.setHours(11, 0, 0, 0);
  const loc = new Date(tmr.getTime() - tmr.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  pane.innerHTML = `
    <div class="card">
      <h4>🗣️ دليل أسلوب ${esc(c.name)} على الواتساب ${tone.isDefault ? '<small class="muted">(المقترح، عدّله زي ما تحب)</small>' : ''}</h4>
      <p class="hint">${esc(c.name)} بتلتزم بالكلام ده في أي رسالة لعميل. كل سطر قاعدة.</p>
      <textarea id="toneText" rows="8">${esc(tone.text)}</textarea>
      <div class="btns"><span class="spacer"></span><button class="btn primary small" id="toneSave">حفظ الأسلوب</button></div>
    </div>
    <h3 class="sec">🔁 جدول الفولو اب (${next.length})</h3>
    <p class="hint">${esc(c.name)} بتحط المتابعات هنا. في ميعاد كل واحدة الرسالة بتطلعلك في "محتاج موافقتك" تعدّلها وتبعتها، عمرها ما بتتبعت لوحدها.</p>
    ${next.length ? `<table class="q-table fu"><thead><tr><th>الميعاد</th><th>مين</th><th>الرسالة</th><th>الحالة</th><th></th></tr></thead><tbody>${next.map(row).join('')}</tbody></table>` : '<p class="muted">مفيش متابعات جاية.</p>'}
    <details class="card"><summary>➕ متابعة جديدة بإيدك</summary>
      <div class="row pl-add"><input id="fuWho" placeholder="اسم الشات في الواتساب أو الرقم" style="flex:1" /><input id="fuWhen" type="datetime-local" value="${loc}" /></div>
      <textarea id="fuText" rows="3" placeholder="الرسالة"></textarea>
      <div class="btns"><input id="fuWhy" placeholder="السبب (اختياري)" style="flex:1" /><button class="btn small" id="fuAdd">حطها في الجدول</button></div>
    </details>
    ${past.length ? `<h3 class="sec">اللي فات</h3><table class="q-table fu"><tbody>${past.map(row).join('')}</tbody></table>` : ''}`;
  $('#toneSave').addEventListener('click', async () => { await office.toneSave({ id: c.id, text: $('#toneText').value }); toast('اتحفظ ✅ مهرة هتمشي عليه'); });
  $('#fuAdd').addEventListener('click', async () => {
    const who = $('#fuWho').value.trim(); const text = $('#fuText').value.trim();
    if (!who || !text) { toast('اكتب مين والرسالة'); return; }
    const isPhone = /^[+\d\s-]{8,}$/.test(who);
    const r = await office.followupAdd({ chat: isPhone ? '' : who, phone: isPhone ? who : '', when: $('#fuWhen').value, text, why: $('#fuWhy').value.trim() });
    if (!r.ok) { toast(r.error, 5000); return; }
    await reload(); renderDrawer();
  });
  pane.querySelectorAll('[data-fu]').forEach((tr) => tr.querySelectorAll('[data-fua]').forEach((b) => b.addEventListener('click', async () => {
    const id = tr.dataset.fu; const a = b.dataset.fua;
    if (a === 'now') { await office.followupNow(id); toast('طلعت في "محتاج موافقتك" 🔔'); }
    if (a === 'skip') await office.followupUpdate({ id, patch: { status: 'skipped' } });
    if (a === 'del') await office.followupRemove(id);
    await reload(); renderDrawer();
  })));
}

async function paneMoney(_c, pane) {
  const s = await office.accountsGet();
  const tiles = s ? `
    <div class="mtiles">
      <div><small>دخل ${esc(s.month)}</small><b class="pos">${egp(s.income)}</b></div>
      <div><small>مصروفات ${esc(s.month)}</small><b class="neg">${egp(s.expenses)}</b></div>
      <div><small>الصافي</small><b class="${s.income - s.expenses >= 0 ? 'pos' : 'neg'}">${egp(s.income - s.expenses)}</b></div>
      <div><small>على العملاء</small><b>${egp(s.owesTotal)}</b></div>
    </div>` : '';
  pane.innerHTML = `
    <div class="card">
      <p class="hint">محمود بيقرا أرقام تطبيق ابتكار بس، وعمره ما بيعدّل فيه. ${s ? `آخر سحب: ${new Date(s.at).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : ''}</p>
      <div class="btns"><button class="btn primary" id="mnPull">🔄 اسحب آخر أرقام من التطبيق</button><button class="btn ghost small" id="mnFile">📂 من ملف JSON</button><button class="btn small" id="mnCollect">🔎 راجع المتأخرات والرصيد السالب</button></div>
      <p class="hint">كل يوم الصبح محمود بيراجع لوحده، ولو حد عليه فلوس بيسألك الأول "أبعتله؟" في لوحة الشغل. لو وافقت بيجهز الرسالة، وبرضه مش بتتبعت غير لما تدوس ابعت.</p>
      <div id="mnMsg"></div>
    </div>
    ${collectsHtml()}
    ${s ? `${tiles}
      <h3 class="sec">مين عليه فلوس (${s.owes.length})</h3>
      ${s.owes.length ? `<table class="q-table"><thead><tr><th>المشروع</th><th>العقد</th><th>دفع</th><th>باقي</th></tr></thead><tbody>${s.owes.map((p) => `<tr><td>${esc(p.name)}${p.client ? `<div class="muted">${esc(p.client)}</div>` : ''}</td><td>${egp(p.contract)}</td><td>${egp(p.paid)}</td><td><b class="neg">${egp(p.remaining)}</b></td></tr>`).join('')}</tbody></table>` : '<p class="muted">مفيش حد عليه فلوس 👌</p>'}
      ${s.reminders.length ? `<h3 class="sec">تذكيرات دفع</h3><ul class="plain">${s.reminders.map((r) => `<li>📅 ${esc(r.due || '')} · ${esc(r.person)}: <b>${egp(r.amount)}</b>${r.note ? ` · ${esc(r.note)}` : ''}</li>`).join('')}</ul>` : ''}
      ${s.expensesByProject.length ? `<h3 class="sec">مصروفات الشهر حسب المشروع</h3><ul class="plain">${s.expensesByProject.map((x) => `<li>${esc(x.project)}: <b>${egp(x.amount)}</b></li>`).join('')}</ul>` : ''}
      <h3 class="sec">آخر المصروفات</h3>
      <ul class="plain">${s.recent.map((e) => `<li><span class="muted">${new Date(e.date).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}</span> ${egp(e.amount)} · ${esc(e.project)}${e.description ? ` · ${esc(e.description)}` : ''}</li>`).join('') || '<li class="muted">مفيش</li>'}</ul>
      <p class="hint">تقدر تسأل محمود في الشات عن أي رقم من دول.</p>` : '<p class="muted">لسه ما سحبناش أرقام.</p>'}`;
  const msg = (t, err) => { $('#mnMsg').innerHTML = `<div class="msg ${err ? 'err' : ''}" style="margin-top:8px">${esc(t)}</div>`; };
  $('#mnCollect').addEventListener('click', async () => {
    const r = await office.collectCheck();
    if (!r.ok) { msg(r.error, true); return; }
    await reload(); toast(r.added ? `محمود لقى ${r.added} عميل عليهم فلوس، بص على لوحة الشغل 🔔` : r.open ? `فيه ${r.open} مستنيين ردك في لوحة الشغل` : 'مفيش متأخرات جديدة 👌', 6000);
    paneMoney(_c, pane);
  });
  $('#mnPull').addEventListener('click', async () => {
    const b = $('#mnPull'); b.disabled = true; b.textContent = '⏳ بيسحب...';
    const r = await office.accountsPull();
    if (r.ok) { toast('محمود سحب الأرقام ✅'); paneMoney(_c, pane); } else { b.disabled = false; b.textContent = '🔄 اسحب آخر أرقام من التطبيق'; msg(r.error, true); }
  });
  $('#mnFile').addEventListener('click', async () => {
    const r = await office.accountsImport();
    if (r.ok) { toast('اتقرا ✅'); paneMoney(_c, pane); } else if (!r.canceled) msg(r.error, true);
  });
}

// ===== سارة: أفكار تصميم ومود بورد =====
let moodFiles = [];
const STYLES = ['مودرن', 'نيو كلاسيك', 'كلاسيك', 'مينيمال', 'إندستريال', 'بوهو', 'جابندي (ياباني إسكندنافي)', 'إسلامي معاصر', 'لاكشري'];
const safeHex = (h) => (/^#[0-9a-f]{6}$/i.test(String(h)) ? h : '#cccccc');
function boardHtml(m, big = false) {
  const x = m.result || {};
  return `<div class="board ${big ? 'big' : ''}">
    <div class="board-head"><div><div class="cv-co">ابتكار · مود بورد</div><h3>${esc(x.concept || '')}</h3><div class="muted">${esc(m.req.space)}${m.req.size ? ` · ${esc(m.req.size)}` : ''}${m.req.style ? ` · ${esc(m.req.style)}` : ''}</div></div></div>
    <div class="swatches">${(x.palette || []).map((c) => `<div class="sw"><span style="background:${safeHex(c.hex)}"></span><b>${esc(c.name)}</b><small dir="ltr">${esc(c.hex)}</small><small>${esc(c.use)}</small></div>`).join('')}</div>
    ${(m.images || []).length ? `<div class="outs mood-imgs">${m.images.map((p) => `<button class="out img" data-out="${esc(p)}"><img src="${fileUrl(p)}" alt="" loading="lazy" /></button>`).join('')}</div>` : ''}
    <p>${esc(x.story || '')}</p>
    <div class="moodw">${(x.mood || []).map((w) => `<span>${esc(w)}</span>`).join('')}</div>
    <h4>الخامات</h4>
    <table class="q-table mat"><thead><tr><th>العنصر</th><th>الخامة</th><th>التشطيب</th><th>ملاحظة</th></tr></thead><tbody>${(x.materials || []).map((r) => `<tr><td>${esc(r.element)}</td><td>${esc(r.material)}</td><td>${esc(r.finish)}</td><td>${esc(r.note || '')}</td></tr>`).join('')}</tbody></table>
    <div class="cv-cols"><div><h4>الإضاءة</h4><ul class="plain">${(x.lighting || []).map((l) => `<li>💡 ${esc(l)}</li>`).join('')}</ul></div>
    <div><h4>أفكار مميزة</h4><ul class="plain">${(x.ideas || []).map((l) => `<li>✨ ${esc(l)}</li>`).join('')}</ul></div></div>
    ${(x.avoid || []).length ? `<h4>نتجنب</h4><ul class="plain">${x.avoid.map((l) => `<li>🚫 ${esc(l)}</li>`).join('')}</ul>` : ''}
  </div>`;
}
async function paneMood(_c, pane) {
  const list = await office.moodsList();
  pane.innerHTML = `
    <div class="card">
      <p class="hint">قول لسارة المساحة والستايل، وهي تطلعلك كونسبت، ألوان، خامات، إضاءة وأفكار تعرضها على العميل${S.settings?.hasGemini ? '، ومعاها صورة كونسبت ولوحة خامات حقيقية (Gemini). لو بعت صور المساحة، صورة الكونسبت بتطلع منها' : ''}.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <label class="field"><span>المساحة</span><input id="mdSpace" placeholder="مثلاً: ريسبشن وسفرة" /></label>
        <label class="field"><span>المقاس (اختياري)</span><input id="mdSize" placeholder="مثلاً: ٦×٤ متر" /></label>
        <label class="field"><span>الستايل</span><input id="mdStyle" list="mdStyles" placeholder="سيبه فاضي وهي تقترح" /><datalist id="mdStyles">${STYLES.map((x) => `<option value="${x}">`).join('')}</datalist></label>
        <label class="field"><span>الميزانية (اختياري)</span><select id="mdBudget"><option value="">مش محددة</option><option>اقتصادية</option><option>متوسطة</option><option>عالية</option><option>لاكشري</option></select></label>
      </div>
      <label class="field"><span>العميل عايز إيه؟ (اختياري)</span><input id="mdNotes" placeholder="مثلاً: بيحب الألوان الهادية وعنده أطفال" /></label>
      <div class="chips">${moodFiles.map((f) => `<span class="chip">🖼️ ${esc(f.name)}</span>`).join('')}</div>
      <div class="btns"><button class="btn ghost small" id="mdPick">📷 صور المساحة (اختياري)</button><span class="spacer"></span><button class="btn primary" id="mdStart">🎨 طلّعي أفكار يا سارة</button></div>
    </div>
    <div class="lib-list">${list.map((m) => {
      const head = `<div class="lib-head"><b>${esc(m.req.space || 'مود بورد')}</b><span class="lib-meta">${new Date(m.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}</span><span class="lib-actions">${m.status === 'done' ? `<button class="btn small" data-mdopen="${m.id}">افتح كبير</button>` : ''}<button class="btn small ghost" data-mddel="${m.id}">مسح</button></span></div>`;
      if (m.status === 'running') return `<div class="lib-item">${head}<div class="lib-sum">⏳ سارة بتحضّر الأفكار...</div></div>`;
      if (m.status === 'error') return `<div class="lib-item">${head}<div class="msg err">${esc(m.error || '')}</div></div>`;
      return `<div class="lib-item">${head}${boardHtml(m)}</div>`;
    }).join('') || '<p class="muted">لسه مفيش أفكار.</p>'}</div>`;
  $('#mdPick').addEventListener('click', async () => { moodFiles.push(...await office.pickFiles()); paneMood(_c, pane); });
  $('#mdStart').addEventListener('click', async () => {
    if (!$('#mdSpace').value.trim()) { toast('اكتب المساحة الأول'); return; }
    await office.moodsStart({ space: $('#mdSpace').value, size: $('#mdSize').value, style: $('#mdStyle').value, budget: $('#mdBudget').value, notes: $('#mdNotes').value, files: moodFiles });
    moodFiles = [];
    toast('سارة بدأت، هتبعتلك لما تخلص 🎨', 5000);
    paneMood(_c, pane);
  });
  pane.querySelectorAll('[data-mddel]').forEach((b) => b.addEventListener('click', async () => { await office.moodsDelete(b.dataset.mddel); paneMood(_c, pane); }));
  bindOuts(pane);
  pane.querySelectorAll('[data-mdopen]').forEach((b) => b.addEventListener('click', () => {
    const m = list.find((x) => x.id === b.dataset.mdopen);
    openModal(`${boardHtml(m, true)}<div class="btns noprint"><span class="spacer"></span><button class="btn primary" id="mdPrint">🖨️ طباعة / PDF</button></div>`);
    $('#mdPrint').addEventListener('click', () => { document.body.classList.add('printing-cv'); window.print(); setTimeout(() => document.body.classList.remove('printing-cv'), 500); });
  }));
}

// ===== كريم بيراجع لوح الشوب دروينج =====
let reviewFiles = [];
const SEV = { high: ['🔴', 'مهم'], medium: ['🟠', 'متوسط'], low: ['🟡', 'بسيط'] };
const VERDICT = { ok: '✅ تنزل الورشة', minor: '🟠 تعديلات بسيطة', major: '🔴 لازم تتعدل قبل التنفيذ' };
function reviewHtml(r) {
  const head = `<div class="lib-head"><b>${esc(r.project || 'مراجعة لوح')}</b><span class="lib-meta">${new Date(r.at).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${r.files.length} ملف</span><span class="lib-actions"><button class="btn small ghost" data-rvdel="${r.id}">مسح</button></span></div>`;
  if (r.status === 'running') return `<div class="lib-item">${head}<div class="lib-sum">⏳ كريم بيراجع دلوقتي... (ممكن ياخد كام دقيقة، هيبعتلك إشعار لما يخلص)</div></div>`;
  if (r.status === 'error') return `<div class="lib-item">${head}<div class="msg err">${esc(r.error || 'حصلت مشكلة')}</div></div>`;
  const x = r.result || {};
  return `<div class="lib-item">${head}
    <div class="rv-verdict">${VERDICT[x.verdict] || ''}</div>
    <p>${esc(x.summary || '')}</p>
    ${(x.issues || []).length ? `<h4>الملاحظات (${x.issues.length})</h4><div class="rv-issues">${x.issues.map((i) => `<div class="rv-issue ${i.severity}"><b>${SEV[i.severity]?.[0] || ''} ${esc(i.sheet || '')}</b> ${esc(i.issue)}<div class="rv-fix">التعديل: ${esc(i.fix)}</div></div>`).join('')}</div>` : ''}
    ${(x.missing || []).length ? `<h4>مقاسات وتفاصيل ناقصة</h4><ul class="plain">${x.missing.map((m) => `<li>📏 ${esc(m)}</li>`).join('')}</ul>` : ''}
    ${(x.questions || []).length ? `<h4>أسئلة محتاجة رد</h4><ul class="plain">${x.questions.map((m) => `<li>❓ ${esc(m)}</li>`).join('')}</ul>` : ''}
    <div class="btns"><button class="btn small ghost" data-rvcopy="${r.id}">نسخ الملاحظات</button></div>
  </div>`;
}
async function paneReview(_c, pane) {
  const list = await office.reviewsList();
  if (!PS) PS = await office.projectsState();
  pane.innerHTML = `
    <div class="card">
      <p class="hint">ارفع لوح الشوب دروينج (PDF أو صور)، وكريم يطلعلك الأخطاء والمقاسات الناقصة قبل ما تنزل الورشة.</p>
      <label class="field"><span>المشروع</span><input id="rvProject" list="rvProjects" placeholder="مثلاً: مطبخ شقة التجمع" /><datalist id="rvProjects">${(PS?.projects || []).map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist></label>
      <label class="field"><span>عايزه يركز على إيه؟ (اختياري)</span><input id="rvNotes" placeholder="مثلاً: ارتفاع الكاونتر ومكان الأجهزة" /></label>
      <div class="chips" id="rvChips">${reviewFiles.map((f) => `<span class="chip">📄 ${esc(f.name)}</span>`).join('')}</div>
      <div class="btns"><button class="btn ghost small" id="rvPick">📎 اختار اللوح</button><span class="spacer"></span><button class="btn primary" id="rvStart" ${reviewFiles.length ? '' : 'disabled'}>📐 راجعها يا كريم</button></div>
    </div>
    <div class="lib-list">${list.map(reviewHtml).join('') || '<p class="muted">لسه مفيش مراجعات.</p>'}</div>`;
  $('#rvPick').addEventListener('click', async () => { reviewFiles.push(...await office.pickFiles()); paneReview(_c, pane); });
  $('#rvStart').addEventListener('click', async () => {
    await office.reviewsStart({ project: $('#rvProject').value, notes: $('#rvNotes').value, files: reviewFiles });
    reviewFiles = [];
    toast('كريم بدأ يراجع، هيبعتلك لما يخلص 📐', 5000);
    paneReview(_c, pane);
  });
  pane.querySelectorAll('[data-rvdel]').forEach((b) => b.addEventListener('click', async () => { await office.reviewsDelete(b.dataset.rvdel); paneReview(_c, pane); }));
  pane.querySelectorAll('[data-rvcopy]').forEach((b) => b.addEventListener('click', async () => {
    const r = list.find((x) => x.id === b.dataset.rvcopy); const x = r.result || {};
    const txt = [`مراجعة لوح: ${r.project}`, VERDICT[x.verdict] || '', x.summary, '', ...(x.issues || []).map((i, n) => `${n + 1}. ${i.sheet ? `[${i.sheet}] ` : ''}${i.issue}\n   التعديل: ${i.fix}`), ...(x.missing?.length ? ['', 'ناقص:', ...x.missing.map((m) => `- ${m}`)] : []), ...(x.questions?.length ? ['', 'أسئلة:', ...x.questions.map((m) => `- ${m}`)] : [])].join('\n');
    await navigator.clipboard.writeText(txt); toast('اتنسخت ✅');
  }));
}

// ===== التحديث التلقائي =====
let UPD = { state: 'idle' };
function showUpdate(u) {
  UPD = { ...(u || UPD), manual: UPD.manual };
  const b = $('#btnUpdate');
  if (!b) return;
  if (UPD.state === 'ready') {
    b.hidden = false; b.textContent = `🎁 حدّث لنسخة ${UPD.version}`; b.disabled = false;
    if (UPD.asked !== UPD.version) {
      UPD.asked = UPD.version;
      openModal(`<h2>🎁 فيه نسخة جديدة ${esc(UPD.version)}</h2><p>نزلت خلاص. البرنامج هيقفل ويتحدّث لوحده ويفتح تاني في أقل من دقيقة، من غير setup ومن غير ما تفقد أي حاجة.</p><div class="btns"><button class="btn primary" id="updNow">حدّث دلوقتي</button><button class="btn ghost" id="updLater">بعدين</button></div>`);
      $('#updNow').addEventListener('click', () => { toast('بيحدّث نفسه وهيفتح تاني لوحده...', 8000); office.updateInstall(); });
      $('#updLater').addEventListener('click', () => closeModal());
    }
  }
  else if (UPD.state === 'downloading') { b.hidden = false; b.textContent = `⬇️ بينزل تحديث ${UPD.progress || 0}%`; b.disabled = true; }
  else b.hidden = true;
  if (UPD.manual && UPD.state === 'latest') { toast('عندك آخر نسخة ✅'); UPD.manual = false; }
  if (UPD.manual && UPD.state === 'error') { toast(`ما قدرتش أدوّر على تحديث: ${UPD.error || ''}`, 6000); UPD.manual = false; }
}

// ===== كريم شغال بإيده على الأوتوكاد والسكتش اب =====
let CAD = null;
let cadDraft = '';
let cadFiles = [];
const CAD_EXAMPLES = [
  'ارسم في الأوتوكاد مسقط مطبخ L: ضلع ٣٢٠٠ وضلع ٢٤٠٠، عمق الوحدات ٦٠٠، على لير اسمه KITCHEN',
  'شوف الرسمة المفتوحة في الأوتوكاد ورتّب اللايرز وقولّي فيها إيه',
  'اعمل في السكتش اب دولاب ٢٤٠٠ عرض × ٦٠٠ عمق × ٢٦٠٠ ارتفاع، ٤ ضلف، خشب أبيض',
];
const TOOL_LABEL = { assets_list: '📚 بيشوف مكتبة البلوكات', assets_scan: '📏 بيقيس البلوكات', plan_check: '🧮 بيراجع البلان', plan_build: '🏗️ بيرسم البلان', cad_status: '👀 بيشوف إيه المفتوح', autocad_info: '📖 بيقرا رسمة الأوتوكاد', autocad_lisp: '✏️ بيرسم في الأوتوكاد', autocad_screenshot: '📸 صورة من الأوتوكاد', sketchup_info: '📖 بيقرا موديل السكتش اب', sketchup_ruby: '🧱 بيشتغل في السكتش اب', sketchup_screenshot: '📸 صورة من السكتش اب' };
function cadStepHtml(st) {
  if (st.kind === 'text') return `<div class="cad-say">${esc(st.text)}</div>`;
  if (st.kind === 'error') return `<div class="msg err">${esc(st.text)}</div>`;
  if (st.kind === 'tool') {
    return `<div class="cad-tool"><b>${TOOL_LABEL[st.name] || esc(st.name)}</b>${st.why ? ` · ${esc(st.why)}` : ''}${st.code ? `<details><summary>الكود</summary><pre dir="ltr">${esc(st.code)}</pre></details>` : ''}</div>`;
  }
  if (st.kind === 'result') {
    if (st.shot) return `<button class="cad-shot" data-cadopen="${esc(st.shot)}"><img src="${fileUrl(st.shot)}" alt="" loading="lazy" /></button>`;
    if (st.error) return `<div class="cad-res err">⚠️ ${esc(st.text)}</div>`;
    return '';
  }
  return '';
}
function cadRunHtml(r) {
  const when = new Date(r.at).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const badge = { running: '⏳ شغال', done: '✅ خلص', error: '⚠️ وقف', stopped: '⏹️ اتوقف' }[r.status] || '';
  return `<div class="lib-item cad-run" data-run="${r.id}">
    <div class="lib-head"><b>${esc(r.request.slice(0, 120))}</b><span class="lib-meta">${when} · ${badge}</span>${r.status !== 'running' ? `<span class="lib-actions"><button class="btn small ghost" data-caddel="${r.id}">مسح</button></span>` : ''}</div>
    <div class="cad-steps">${r.steps.map(cadStepHtml).join('')}</div>
    ${r.summary ? `<div class="cad-sum">${esc(r.summary)}</div>` : ''}
    ${r.error ? `<div class="msg err">${esc(r.error)}</div>` : ''}
  </div>`;
}
async function panePc(c, pane) {
  CAD = await office.cadState();
  const a = CAD.acad || {};
  const k = CAD.skp || {};
  const appLine = (icon, name, st, extra = '') => `<div class="cad-app ${st.open ? 'on' : ''}">${icon} <b>${name}</b> <span>${st.open ? `مفتوح${st.active || st.title ? `: ${esc(st.active || st.title)}` : ''}` : 'مش مفتوح'}</span>${extra}</div>`;
  const skpExtra = CAD.skpInstalled.length ? '' : ' <button class="btn small" id="cadInstall">ركّب إضافة السكتش اب</button>';
  pane.innerHTML = `
    <div class="card">
      <p class="hint">افتح الأوتوكاد أو السكتش اب والملف اللي عايزه، واكتب لكريم يعمل إيه. هو بيشتغل جوه البرنامج نفسه وبياخد صورة بعد كل خطوة يتأكد منها. كل خطوة بترجع بـ Ctrl+Z، وقبل أول تعديل بيعمل نسخة احتياطية من الملف.</p>
      <div class="cad-apps">
        ${appLine('📐', 'AutoCAD', a)}
        ${appLine('🧱', 'SketchUp', k, skpExtra)}
        <button class="btn small ghost" id="cadRefresh">🔄</button>
      </div>
      <div class="cad-apps">
        <span>📚 مكتبة البلوكات: ${CAD.assets?.dir ? `${esc(CAD.assets.dir)} · ${CAD.assets.count} قطعة${CAD.assets.unmeasured ? ` · ${CAD.assets.unmeasured} من غير مقاسات` : ''}` : 'مش متحددة'}</span>
        <button class="btn small ghost" id="libPick">📁 اختار الفولدر</button>
        ${CAD.assets?.dir ? '<button class="btn small ghost" id="libScan">📏 دوّر وقيس</button><button class="btn small ghost" id="libOpen">📝 الفهرس</button>' : ''}
      </div>
      ${CAD.win ? '' : '<p class="muted">الشغل على الأوتوكاد والسكتش اب بيشتغل على ويندوز بس.</p>'}
      ${a.error ? `<p class="muted">${esc(a.error)}</p>` : ''}
      <textarea id="cadReq" rows="3" placeholder="مثلاً: ارسم مسقط مطبخ L ضلع ٣٢٠٠ وضلع ٢٤٠٠، عمق ٦٠٠...">${esc(cadDraft)}</textarea>
      <div class="chips" id="cadFiles">${cadFiles.map((f, i) => `<span class="chip">📎 ${esc(f.name)} <b data-cadfx="${i}" style="cursor:pointer">✕</b></span>`).join('')}</div>
      <div class="chips">${CAD_EXAMPLES.map((x, i) => `<button class="chip" data-cadex="${i}">${esc(x.slice(0, 48))}…</button>`).join('')}</div>
      <div class="btns">
        <button class="btn ghost small" id="cadAttach">📎 صورة بلان أو PDF</button>
        <button class="btn ghost small" id="cadMic">🎤 اتكلم</button>
        <button class="btn ghost small" id="cadBackups">📁 النسخ الاحتياطية</button>
        <span class="spacer"></span>
        ${CAD.running ? '<button class="btn danger" id="cadStop">⏹️ وقّف</button>' : '<button class="btn primary" id="cadGo">🖥️ اشتغل يا كريم</button>'}
      </div>
    </div>
    <div class="lib-list" id="cadRuns">${CAD.runs.map(cadRunHtml).join('') || '<p class="muted">لسه كريم ما اشتغلش على الكمبيوتر.</p>'}</div>`;
  const req = $('#cadReq');
  req.addEventListener('input', () => { cadDraft = req.value; });
  $('#cadRefresh').addEventListener('click', () => panePc(c, pane));
  $('#libPick')?.addEventListener('click', async () => { const r = await office.assetsPick(); if (r.ok) toast(`لقيت ${r.count} قطعة. دوس "دوّر وقيس" والأوتوكاد/السكتش اب مفتوحين علشان آخد مقاساتهم.`, 7000); else if (r.error) toast(r.error, 6000); panePc(c, pane); });
  $('#libScan')?.addEventListener('click', async () => { toast('بقيس البلوكات...'); const r = await office.assetsScan(); toast(r.ok ? `${r.count} قطعة، اتقاس ${r.measured}${r.unmeasured ? `، وفاضل ${r.unmeasured} من غير مقاسات` : ' ✅'}${r.errors?.length ? `\n${r.errors.join('\n')}` : ''}` : r.error, 9000); panePc(c, pane); });
  $('#libOpen')?.addEventListener('click', () => office.assetsOpenIndex());
  $('#cadInstall')?.addEventListener('click', async () => {
    const r = await office.cadInstall();
    toast(r.ok ? `اتركبت في السكتش اب ${r.versions.join('، ')} ✅ اقفل السكتش اب وافتحه تاني.` : r.error, 7000);
    panePc(c, pane);
  });
  $('#cadMic').addEventListener('click', () => toggleMic($('#cadMic'), req));
  $('#cadAttach').addEventListener('click', async () => { cadFiles.push(...await office.pickFiles()); panePc(c, pane); });
  pane.querySelectorAll('[data-cadfx]').forEach((b) => b.addEventListener('click', () => { cadFiles.splice(+b.dataset.cadfx, 1); panePc(c, pane); }));
  $('#cadBackups').addEventListener('click', () => office.cadOpen('backups'));
  pane.querySelectorAll('[data-cadex]').forEach((b) => b.addEventListener('click', () => { req.value = CAD_EXAMPLES[+b.dataset.cadex]; cadDraft = req.value; req.focus(); }));
  $('#cadGo')?.addEventListener('click', async () => {
    const r = await office.cadRun({ request: req.value, files: cadFiles });
    if (!r.ok) { toast(r.error, 5000); return; }
    cadDraft = ''; cadFiles = [];
    panePc(c, pane);
  });
  $('#cadStop')?.addEventListener('click', async () => { await office.cadStop(); toast('بوقّف كريم...'); });
  bindCadRuns(pane);
}
function bindCadRuns(root) {
  root.querySelectorAll('[data-caddel]').forEach((b) => b.addEventListener('click', async () => { await office.cadDelete(b.dataset.caddel); const p = $('#pane'); if (p) panePc(byId('kareem'), p); }));
  root.querySelectorAll('[data-cadopen]').forEach((b) => b.addEventListener('click', () => office.cadOpen(b.dataset.cadopen)));
}
// الخطوات بتظهر أول بأول وهو شغال
function onCadEvent({ runId, step, done }) {
  if (selected !== 'kareem' || tab !== 'pc') return;
  const pane = $('#pane');
  if (!pane) return;
  if (done) { panePc(byId('kareem'), pane); return; }
  const box = pane.querySelector(`[data-run="${runId}"] .cad-steps`);
  if (!box) { panePc(byId('kareem'), pane); return; }
  const html = cadStepHtml(step);
  if (!html) return;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const el = tpl.content.firstElementChild;
  if (el.matches('[data-cadopen]')) el.addEventListener('click', () => office.cadOpen(el.dataset.cadopen));
  box.appendChild(el);
  el.scrollIntoView({ block: 'nearest' });
}

// ===== متابعة المشاريع (بوسي بتتابع) =====
let PS = null;
const fileUrl = (p) => `file:///${String(p).replace(/\\/g, '/').replace(/^\/+/, '')}`.replace(/#/g, '%23').replace(/\?/g, '%3F');
function setFlagCount() {
  const n = (PS?.projects || []).reduce((a, p) => a + p.flags.filter((f) => f.level === 'red' || f.level === 'amber').length, 0);
  const el = $('#flagCount');
  if (el) { el.textContent = String(n); el.hidden = !n; }
}
async function refreshFlags() { try { PS = await office.projectsState(); setFlagCount(); } catch { /* ignore */ } }
const flagHtml = (f) => `<span class="pflag ${f.level}">${f.level === 'red' ? '🔴' : '🟠'} ${esc(f.text)}</span>`;

async function openProjects(id = null) {
  PS = await office.projectsState();
  setFlagCount();
  if (id) return projectDetail(id);
  const open = PS.projects.filter((p) => !p.done);
  const done = PS.projects.filter((p) => p.done);
  const card = (p) => {
    const pct = Math.round(((p.done ? PS.stages.length : p.stage) / PS.stages.length) * 100);
    const cover = p.photos[p.photos.length - 1];
    return `<button class="pcard" data-p="${p.id}">
      ${cover ? `<img src="${fileUrl(cover.path)}" alt="" />` : '<div class="pcover">🏗️</div>'}
      <div class="pbody">
        <b>${esc(p.name)}</b>
        <div class="muted">${esc(p.client || '')}${p.location ? ` · ${esc(p.location)}` : ''}</div>
        <div class="pbar"><span style="width:${pct}%"></span></div>
        <div class="pstage">${p.done ? '✅ اتسلم' : `المرحلة: ${esc(PS.stages[p.stage].label)}`}${p.dueAt ? ` · التسليم ${new Date(p.dueAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}` : ''}</div>
        ${p.flags.map(flagHtml).join('')}
      </div>
    </button>`;
  };
  const flags = open.flatMap((p) => p.flags.map((f) => ({ ...f, name: p.name })));
  openModal(`
    <h2>🏗️ المشاريع <small class="muted">بوسي بتتابعها</small></h2>
    ${flags.length ? `<div class="q-comment"><img src="${face('boussy')}" alt="" /><span><b>بوسي:</b> خلّي بالك يا باشمهندس:<br>${flags.map((f) => `• ${esc(f.name)}: ${esc(f.text)}`).join('<br>')}</span></div>` : ''}
    <div class="btns" style="margin-bottom:10px"><button class="btn primary" id="pNew">➕ مشروع جديد</button><span class="spacer"></span>
      <label class="muted" style="font-size:12px">بوسي تنبه لو مرحلة واقفة <input id="rStage" type="number" min="1" value="${PS.rules.stageDays}" style="width:52px" /> يوم، أو العميل محدش كلمه <input id="rContact" type="number" min="1" value="${PS.rules.contactDays}" style="width:52px" /> يوم</label></div>
    <div class="pgrid">${open.map(card).join('') || '<p class="muted">لسه مفيش مشاريع. دوس "مشروع جديد".</p>'}</div>
    ${done.length ? `<h3 class="sec">مشاريع اتسلمت</h3><div class="pgrid">${done.map(card).join('')}</div>` : ''}`);
  $('#pNew').addEventListener('click', () => projectForm());
  document.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => projectDetail(b.dataset.p)));
  const saveRules = async () => { PS = await office.projectsRules({ stageDays: $('#rStage').value, contactDays: $('#rContact').value }); setFlagCount(); };
  $('#rStage').addEventListener('change', saveRules);
  $('#rContact').addEventListener('change', saveRules);
}

function projectForm(p = {}) {
  const f = (k, label, extra = '') => `<label class="field"><span>${label}</span><input id="pf_${k}" value="${esc(p[k] ?? '')}" ${extra} /></label>`;
  const due = p.dueAt ? new Date(p.dueAt).toISOString().slice(0, 10) : '';
  openModal(`
    <h2>${p.id ? '✏️ تعديل المشروع' : '➕ مشروع جديد'}</h2>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      ${f('name', 'اسم المشروع', 'placeholder="مثلاً: شقة التجمع"')}${f('client', 'العميل')}
      ${f('phone', 'تليفون العميل', 'dir="ltr"')}${f('location', 'المكان')}
      <label class="field"><span>ميعاد التسليم</span><input id="pf_due" type="date" value="${due}" /></label>
    </div>
    <label class="field"><span>ملاحظات</span><textarea id="pf_notes" rows="3">${esc(p.notes || '')}</textarea></label>
    <div class="btns"><button class="btn primary" id="pfSave">حفظ</button><button class="btn ghost" id="pfBack">رجوع</button>
    ${p.id ? '<span class="spacer"></span><button class="btn ghost small" id="pfDel">مسح المشروع</button>' : ''}</div>`);
  $('#pfSave').addEventListener('click', async () => {
    const data = { id: p.id, name: $('#pf_name').value, client: $('#pf_client').value, phone: $('#pf_phone').value, location: $('#pf_location').value, notes: $('#pf_notes').value, dueAt: $('#pf_due').value || null };
    if (!data.name.trim()) { toast('اكتب اسم المشروع'); return; }
    const r = await office.projectsSave(data);
    PS = r.state; setFlagCount();
    projectDetail(r.id);
  });
  $('#pfBack').addEventListener('click', () => (p.id ? projectDetail(p.id) : openProjects()));
  $('#pfDel')?.addEventListener('click', async () => {
    if ($('#pfDel').dataset.sure !== '1') { $('#pfDel').dataset.sure = '1'; $('#pfDel').textContent = 'متأكد؟ دوس تاني'; return; }
    PS = await office.projectsDelete(p.id); openProjects();
  });
}

function projectDetail(id) {
  const p = PS.projects.find((x) => x.id === id);
  if (!p) return openProjects();
  const since = (t) => Math.floor((Date.now() - t) / 86400000);
  const stages = PS.stages.map((s, i) => `<button class="pst ${p.done || i < p.stage ? 'done' : i === p.stage ? 'cur' : ''}" data-st="${i}">${p.done || i < p.stage ? '✓' : i + 1} ${esc(s.label)}</button>`).join('');
  const photos = p.photos.slice().reverse().map((ph) => `<div class="pph"><img src="${fileUrl(ph.path)}" data-open="${esc(ph.path)}" alt="" /><small>${esc(PS.stages[ph.stage]?.label || '')} · ${new Date(ph.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}${ph.caption ? ` · ${esc(ph.caption)}` : ''}</small><button class="x" data-rm="${esc(ph.path)}">✕</button></div>`).join('');
  openModal(`
    <h2>🏗️ ${esc(p.name)} ${p.done ? '<span class="badge">اتسلم ✅</span>' : ''}</h2>
    <div class="cv-meta" style="margin-bottom:8px">
      ${p.client ? `<span>👤 ${esc(p.client)}</span>` : ''}${p.phone ? `<span dir="ltr">📞 ${esc(p.phone)}</span>` : ''}${p.location ? `<span>📍 ${esc(p.location)}</span>` : ''}
      ${p.dueAt ? `<span>📅 التسليم ${new Date(p.dueAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })}</span>` : ''}
      <span>💬 آخر كلام مع العميل: ${since(p.lastContact) ? `من ${since(p.lastContact)} يوم` : 'النهارده'}</span>
    </div>
    ${p.flags.map(flagHtml).join('')}
    <h3 class="sec">المراحل <small class="muted">(دوس على المرحلة اللي المشروع وصلها)</small></h3>
    <div class="pstages">${stages}</div>
    <div class="btns">
      <button class="btn small" id="pContact">💬 اتكلمنا مع العميل النهارده</button>
      <button class="btn small" id="pPhotos">📷 ضيف صور للمرحلة دي</button>
      ${p.done ? '<button class="btn small ghost" id="pReopen">رجّعه شغال</button>' : '<button class="btn small ok" id="pDone">✅ اتسلم</button>'}
      <span class="spacer"></span><button class="btn small ghost" id="pEdit">✏️ تعديل</button>
    </div>
    ${p.notes ? `<p class="hint" style="white-space:pre-line">${esc(p.notes)}</p>` : ''}
    ${planHtml(p)}
    <div id="pExtras"><p class="muted">بيحمّل المواعيد والحسبات والعروض...</p></div>
    <h3 class="sec">الصور (${p.photos.length})</h3>
    <div class="pphotos">${photos || '<p class="muted">لسه مفيش صور.</p>'}</div>
    <h3 class="sec">اللي حصل</h3>
    <div class="row"><input id="pLogText" placeholder="ضيف تحديث (مثلاً: الخامات وصلت الورشة)" style="flex:1" /><button class="btn small" id="pLogAdd">ضيف</button></div>
    <ul class="plain plog">${p.log.slice().reverse().slice(0, 30).map((l) => `<li><span class="muted">${new Date(l.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}</span> ${esc(l.text)}</li>`).join('')}</ul>
    <div class="btns"><button class="btn ghost" id="pBack">⬅️ كل المشاريع</button></div>`);
  const upd = async (prom) => { PS = await prom; setFlagCount(); projectDetail(id); };
  document.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', () => upd(office.projectsStage({ id, stage: Number(b.dataset.st) }))));
  $('#pContact').addEventListener('click', () => upd(office.projectsContacted({ id })));
  $('#pPhotos').addEventListener('click', () => upd(office.projectsAddPhotos({ id })));
  $('#pDone')?.addEventListener('click', () => upd(office.projectsFinish({ id, done: true })));
  $('#pReopen')?.addEventListener('click', () => upd(office.projectsFinish({ id, done: false })));
  $('#pEdit').addEventListener('click', () => projectForm(p));
  $('#pBack').addEventListener('click', () => openProjects());
  $('#pLogAdd').addEventListener('click', () => { const t = $('#pLogText').value.trim(); if (t) upd(office.projectsLog({ id, text: t })); });
  document.querySelectorAll('[data-open]').forEach((im) => im.addEventListener('click', () => office.projectsOpenPhoto(im.dataset.open)));
  document.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => upd(office.projectsRemovePhoto({ id, path: b.dataset.rm }))));
  wirePlan(p, upd);
  projectExtrasFill(p);
}

// ===== خطة العمل في صفحة المشروع =====
const PLAN_ST = { todo: '⚪ لسه', doing: '⏳ شغال', done: '✅ خلص' };
function ownerName(o) { return byId(o)?.name || o || 'من غير مسؤول'; }
function planHtml(p) {
  const plan = (p.plan || []).slice().sort((a, b) => a.stage - b.stage || (a.dueAt || 9e15) - (b.dueAt || 9e15));
  const real = S.characters.filter((c) => c.real || c.id === 'mahmoud');
  const who = {};
  for (const it of plan) { const w = (who[it.owner || ''] = who[it.owner || ''] || { open: 0, done: 0 }); if (it.status === 'done') w.done++; else w.open++; }
  const whoHtml = Object.entries(who).map(([o, n]) => `<span class="pwho">${byId(o) ? `<img src="${face(o)}" alt="">` : '👷'} <b>${esc(ownerName(o))}</b> ${n.open ? `${n.open} شغال عليه` : ''}${n.open && n.done ? ' · ' : ''}${n.done ? `${n.done} خلص` : ''}</span>`).join('');
  const done = plan.filter((x) => x.status === 'done').length;
  const late = (x) => x.status !== 'done' && x.dueAt && Date.now() > x.dueAt + 864e5;
  const rows = plan.map((x) => `<tr class="${x.status} ${late(x) ? 'late' : ''}">
      <td><button class="pl-st" data-plst="${x.id}" title="غيّر الحالة">${PLAN_ST[x.status] || x.status}</button></td>
      <td>${esc(x.title)}</td>
      <td><small>${esc(PS.stages[x.stage]?.label || '')}</small></td>
      <td>${byId(x.owner) ? `<img class="pl-face" src="${face(x.owner)}" alt=""> ` : ''}${esc(ownerName(x.owner))}</td>
      <td><small>${x.dueAt ? new Date(x.dueAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) : '—'}${late(x) ? ' ⚠️' : ''}</small></td>
      <td class="pl-act">${x.taskId ? `<small>${taskStatusOf(x.taskId)}</small>` : byId(x.owner)?.real ? `<button class="btn small ghost" data-pltask="${x.id}">📌 نزّلها تاسك</button>` : ''}<button class="x" data-pldel="${x.id}" title="مسح">✕</button></td>
    </tr>`).join('');
  return `<h3 class="sec">📋 خطة العمل ${plan.length ? `<small class="muted">${done} من ${plan.length} خلص</small>` : ''}</h3>
    ${whoHtml ? `<div class="pwhos"><small class="muted">مين بيعمل إيه:</small> ${whoHtml}</div>` : ''}
    ${plan.length ? `<table class="q-table plan"><thead><tr><th>الحالة</th><th>البند</th><th>المرحلة</th><th>المسؤول</th><th>الميعاد</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">لسه مفيش خطة. ضيف بنود بإيدك أو خلّي بوسي تعملها.</p>'}
    <div class="row pl-add">
      <input id="plTitle" placeholder="بند جديد، مثلاً: شوب دروينج المطبخ" style="flex:2" />
      <select id="plStage">${PS.stages.map((st, i) => `<option value="${i}" ${i === p.stage ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}</select>
      <select id="plOwner">${real.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}<option value="__other">حد من برا...</option></select>
      <input id="plOtherName" placeholder="اسم الصنايعي أو المقاول" hidden />
      <input id="plDue" type="date" />
      <button class="btn small" id="plAdd">ضيف</button>
    </div>
    <div class="btns"><button class="btn small ghost" id="plAi">🤖 بوسي تعمل الخطة</button></div>`;
}
function taskStatusOf(id) {
  const t = S.tasks.find((x) => x.id === id);
  return t ? `📌 ${STATUS[t.status] || t.status}` : '📌 اتمسح';
}
function wirePlan(p, upd) {
  const id = p.id;
  const order = ['todo', 'doing', 'done'];
  document.querySelectorAll('[data-plst]').forEach((b) => b.addEventListener('click', () => {
    const it = p.plan.find((x) => x.id === b.dataset.plst);
    upd(office.projectsPlanUpdate({ id, itemId: it.id, patch: { status: order[(order.indexOf(it.status) + 1) % 3] } }));
  }));
  document.querySelectorAll('[data-pldel]').forEach((b) => b.addEventListener('click', () => upd(office.projectsPlanRemove({ id, itemId: b.dataset.pldel }))));
  document.querySelectorAll('[data-pltask]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    const r = await office.projectsPlanTask({ id, itemId: b.dataset.pltask });
    if (!r.ok) { toast(r.error, 5000); b.disabled = false; return; }
    await reload(); toast('نزلت تاسك ✅'); PS = r.state; projectDetail(id);
  }));
  $('#plAdd').addEventListener('click', () => {
    const title = $('#plTitle').value.trim();
    if (!title) { toast('اكتب البند الأول'); return; }
    let owner = $('#plOwner').value;
    if (owner === '__other') { owner = $('#plOtherName').value.trim(); if (!owner) { toast('اكتب اسم المسؤول'); $('#plOtherName').focus(); return; } }
    upd(office.projectsPlanAdd({ id, item: { title, stage: Number($('#plStage').value), owner, dueAt: $('#plDue').value || null } }));
  });
  $('#plOwner').addEventListener('change', () => { $('#plOtherName').hidden = $('#plOwner').value !== '__other'; });
  $('#plTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#plAdd').click(); });
  $('#plAi').addEventListener('click', async () => {
    $('#plAi').disabled = true;
    await office.projectsPlanAi(id);
    toast('بوسي بتعمل الخطة دلوقتي، وهتظهر هنا لما تخلص 🤍', 6000);
  });
}
async function projectExtrasFill(p) {
  const x = await office.projectsExtras(p.id);
  const box = $('#pExtras');
  if (!box || !x) return;
  const d = (t) => new Date(t).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  const up = x.events.filter((e) => e.at > Date.now() - 864e5);
  box.innerHTML = `
    <h3 class="sec">📅 المواعيد <button class="btn small ghost" id="pxCal">➕ حط ميعاد</button></h3>
    ${up.length ? `<ul class="plain">${up.map((e) => `<li>${new Date(e.at).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${esc(e.title)}${e.status === 'proposed' ? ' <small class="muted">(مقترح)</small>' : ''}</li>`).join('')}</ul>` : '<p class="muted">مفيش مواعيد جاية باسم المشروع.</p>'}
    <h3 class="sec">🧮 حسبات الكميات</h3>
    ${x.calcs.length ? `<ul class="plain">${x.calcs.map((c) => `<li>🧮 ${esc(c.name)} <small class="muted">· ${d(c.updatedAt)}${c.by ? ` · ${esc(c.by)}` : ''}</small>${c.total ? ` · <b>${egp(c.total)}</b>` : ''}</li>`).join('')}</ul>` : `<p class="muted">مفيش حسبات. اعمل مشروع في حساب الكميات بنفس الاسم "${esc(p.name)}".</p>`}
    <h3 class="sec">🧾 عروض الأسعار</h3>
    ${x.quotes.length ? `<ul class="plain">${x.quotes.map((q) => `<li><b>${esc(q.no)}</b> · ${esc(q.title || '')} · ${egp(q.total)} <small class="muted">${d(q.date)}</small> <button class="btn small ghost" data-pxq="${q.id}">فتح</button></li>`).join('')}</ul>` : '<p class="muted">مفيش عروض. اعملها من حسبة الكميات (🧾 اعمل عرض سعر).</p>'}
    ${x.tasks.length ? `<h3 class="sec">📌 التاسكات</h3><ul class="plain">${x.tasks.map((t) => `<li>${esc(byId(t.charId)?.name || '')}: ${esc(t.title)} <span class="st ${t.status}">${STATUS[t.status] || t.status}</span></li>`).join('')}</ul>` : ''}`;
  $('#pxCal').addEventListener('click', () => { closeModal(); openCalendar(); setTimeout(() => { const t = $('#eTitle'); if (t) { t.value = `${p.name}: `; t.focus(); } }, 200); });
  box.querySelectorAll('[data-pxq]').forEach((b) => b.addEventListener('click', async () => {
    QS = await office.quotesState();
    const q = QS.quotes.find((y) => y.id === b.dataset.pxq);
    if (q) { qEdit = JSON.parse(JSON.stringify(q)); quoteEditor(); }
  }));
}

// ===== عروض الأسعار (محمود) =====
const egp = (n) => `${Math.round(Number(n) || 0).toLocaleString('ar-EG')} ج.م`;
let QS = null;
let qEdit = null;
async function openQuotes(view = 'list') {
  QS = await office.quotesState();
  if (view === 'prices') return quotesPrices();
  if (view === 'edit') return quoteEditor();
  const rows = QS.quotes.map((q) => {
    const sub = q.items.reduce((a, it) => a + it.qty * it.unitPrice, 0);
    const total = sub - sub * (q.discount || 0) / 100;
    return `<div class="q-row" data-q="${q.id}">
      <div><b>${esc(q.no)}</b> · ${esc(q.client || 'من غير اسم')}<div class="muted">${esc(q.title || '')} · ${new Date(q.date).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}</div></div>
      <b>${egp(total)}</b>
      <span class="lib-actions">${q.pdf ? `<button class="btn small" data-qopen="${q.id}">📄 PDF</button>` : ''}<button class="btn small ghost" data-qedit="${q.id}">فتح</button><button class="btn small ghost" data-qdel="${q.id}">مسح</button></span>
    </div>`;
  }).join('') || '<p class="muted">لسه مفيش عروض أسعار. دوس "عرض جديد" واحكي لمحمود الشغل بكلامك.</p>';
  const noPrices = !QS.prices.some((p) => p.price);
  openModal(`
    <h2>🧾 عروض الأسعار <small class="muted">مع محمود</small></h2>
    ${noPrices ? '<div class="msg err" style="margin-bottom:10px">قايمة الأسعار لسه فاضية. حط أسعارك مرة واحدة من "قايمة الأسعار" علشان محمود يحسب صح.</div>' : ''}
    <div class="btns" style="margin-bottom:10px">
      <button class="btn primary" id="qNew">➕ عرض جديد</button>
      <button class="btn ghost" id="qPrices">💰 قايمة الأسعار وبيانات الشركة</button>
      <span class="spacer"></span><button class="btn ghost small" id="qFolder">📂 فولدر العروض</button>
    </div>
    <div class="q-list">${rows}</div>`);
  $('#qNew').addEventListener('click', () => { qEdit = { items: [], discount: 0 }; quoteEditor(); });
  $('#qPrices').addEventListener('click', quotesPrices);
  $('#qFolder').addEventListener('click', () => office.quotesFolder());
  document.querySelectorAll('[data-qedit]').forEach((b) => b.addEventListener('click', () => { qEdit = structuredClone(QS.quotes.find((q) => q.id === b.dataset.qedit)); quoteEditor(); }));
  document.querySelectorAll('[data-qopen]').forEach((b) => b.addEventListener('click', () => office.quotesOpen(b.dataset.qopen)));
  document.querySelectorAll('[data-qdel]').forEach((b) => b.addEventListener('click', async () => { QS = await office.quotesDelete(b.dataset.qdel); openQuotes(); }));
}

function quotesPrices() {
  const row = (p = {}) => `<tr><td><input class="pi" value="${esc(p.item || '')}" /></td><td><input class="pu" value="${esc(p.unit || '')}" /></td><td><input class="pp" type="number" min="0" value="${p.price || ''}" placeholder="السعر" /></td><td><button class="btn small ghost pdel">✕</button></td></tr>`;
  openModal(`
    <h2>💰 قايمة الأسعار</h2>
    <p class="hint">الأسعار بالجنيه. محمود بيحسب منها كل عرض، وأي بند مالوش سعر هيعلّم عليه.</p>
    <table class="q-table"><thead><tr><th>البند</th><th>الوحدة</th><th>السعر</th><th></th></tr></thead><tbody id="pBody">${QS.prices.map(row).join('')}</tbody></table>
    <button class="btn small ghost" id="pAdd">➕ بند</button>
    <h3 class="sec">بيانات الشركة في العرض</h3>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <label class="field"><span>التليفون</span><input id="cPhone" dir="ltr" value="${esc(QS.company.phone)}" /></label>
      <label class="field"><span>العنوان</span><input id="cAddr" value="${esc(QS.company.address)}" /></label>
    </div>
    <label class="field"><span>الشروط (بتظهر تحت كل عرض)</span><textarea id="cTerms" rows="4">${esc(QS.company.terms)}</textarea></label>
    <div class="btns"><button class="btn primary" id="pSave">حفظ</button><button class="btn ghost" id="pBack">رجوع</button></div>`);
  const wire = () => document.querySelectorAll('.pdel').forEach((b) => { b.onclick = () => b.closest('tr').remove(); });
  wire();
  $('#pAdd').addEventListener('click', () => { $('#pBody').insertAdjacentHTML('beforeend', row()); wire(); });
  $('#pSave').addEventListener('click', async () => {
    const prices = [...document.querySelectorAll('#pBody tr')].map((tr) => ({ item: tr.querySelector('.pi').value, unit: tr.querySelector('.pu').value, price: tr.querySelector('.pp').value }));
    QS = await office.quotesPrices({ prices, company: { phone: $('#cPhone').value, address: $('#cAddr').value, terms: $('#cTerms').value } });
    toast('اتحفظ ✅');
    openQuotes();
  });
  $('#pBack').addEventListener('click', () => openQuotes());
}

function readQuoteForm() {
  ['client', 'phone', 'location', 'title', 'description', 'discount', 'notes'].forEach((k) => { const el = $(`#q_${k}`); if (el) qEdit[k] = el.value; });
  qEdit.items = [...document.querySelectorAll('#qItems tr')].map((tr) => ({
    description: tr.querySelector('.qd').value, qty: Number(tr.querySelector('.qq').value) || 0,
    unit: tr.querySelector('.qu').value, unitPrice: Number(tr.querySelector('.qp').value) || 0, note: tr.dataset.note || '',
  })).map((it) => (it.unitPrice && /محتاج سعر/.test(it.note) ? { ...it, note: '' } : it));
}
function quoteTotals() {
  const sub = qEdit.items.reduce((a, it) => a + it.qty * it.unitPrice, 0);
  const d = sub * (Number(qEdit.discount) || 0) / 100;
  return { sub, d, total: sub - d };
}
function refreshQuoteTotals() {
  readQuoteForm();
  document.querySelectorAll('#qItems tr').forEach((tr, i) => { const it = qEdit.items[i]; tr.querySelector('.qt').textContent = egp(it.qty * it.unitPrice); });
  const t = quoteTotals();
  $('#qSum').innerHTML = `الإجمالي: <b>${egp(t.sub)}</b>${t.d ? ` · الخصم: <b>${egp(t.d)}</b> · الصافي: <b>${egp(t.total)}</b>` : ''}`;
}
function quoteEditor(comment = '') {
  const q = qEdit;
  const f = (k, label, extra = '') => `<label class="field"><span>${label}</span><input id="q_${k}" value="${esc(q[k] ?? '')}" ${extra} /></label>`;
  const itemRow = (it) => `<tr data-note="${esc(it.note || '')}">
    <td><input class="qd" value="${esc(it.description)}" />${it.note ? `<div class="q-note">⚠️ ${esc(it.note)}</div>` : ''}</td>
    <td><input class="qq" type="number" min="0" step="0.1" value="${it.qty}" /></td>
    <td><input class="qu" value="${esc(it.unit)}" /></td>
    <td><input class="qp" type="number" min="0" value="${it.unitPrice || ''}" placeholder="السعر" /></td>
    <td class="qt"></td><td><button class="btn small ghost qx">✕</button></td></tr>`;
  openModal(`
    <h2>🧾 ${q.no ? esc(q.no) : 'عرض سعر جديد'}</h2>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${f('client', 'اسم العميل')}${f('phone', 'التليفون', 'dir="ltr"')}${f('title', 'المشروع', 'placeholder="مثلاً: شقة التجمع"')}${f('location', 'المكان')}</div>
    <label class="field"><span>احكي لمحمود الشغل بكلامك (المساحات والخامات)</span>
      <textarea id="q_description" rows="3" placeholder="مثلاً: مطبخ HPL ٤.٢ متر طولي، دريسنج ٢.٥ متر، ٣ أبواب خشب، وسقف جبس ٢٠ متر في الريسبشن">${esc(q.description || '')}</textarea></label>
    <div class="btns"><button class="btn small mic" id="qMic">🎤 اتكلم</button><button class="btn primary" id="qDraft">🧮 خلّي محمود يحسبه</button></div>
    ${comment ? `<div class="q-comment"><img src="${face('mahmoud')}" alt="" /> <span>${esc(comment)}</span></div>` : ''}
    <table class="q-table"><thead><tr><th>البند</th><th>الكمية</th><th>الوحدة</th><th>سعر الوحدة</th><th>الإجمالي</th><th></th></tr></thead>
      <tbody id="qItems">${(q.items || []).map(itemRow).join('')}</tbody></table>
    <button class="btn small ghost" id="qAdd">➕ بند</button>
    <div style="display:grid;grid-template-columns:140px 1fr;gap:8px;margin-top:8px">${f('discount', 'خصم ٪', 'type="number" min="0" max="100"')}<label class="field"><span>ملاحظات للعميل (اختياري)</span><input id="q_notes" value="${esc(q.notes || '')}" /></label></div>
    <div id="qSum" class="q-sum"></div>
    <div class="btns"><button class="btn primary" id="qPdf">📄 طلّع PDF</button><button class="btn ghost" id="qSave">حفظ</button><span class="spacer"></span><button class="btn ghost" id="qBack">رجوع للعروض</button></div>`);
  const wire = () => {
    document.querySelectorAll('#qItems input').forEach((i) => { i.oninput = refreshQuoteTotals; });
    document.querySelectorAll('#qItems .qx').forEach((b) => { b.onclick = () => { b.closest('tr').remove(); refreshQuoteTotals(); }; });
  };
  wire();
  refreshQuoteTotals();
  $('#q_discount').addEventListener('input', refreshQuoteTotals);
  $('#qAdd').addEventListener('click', () => { $('#qItems').insertAdjacentHTML('beforeend', itemRow({ description: '', qty: 1, unit: '', unitPrice: 0 })); wire(); refreshQuoteTotals(); });
  $('#qMic').addEventListener('click', () => toggleMic($('#qMic'), $('#q_description')));
  $('#qDraft').addEventListener('click', async () => {
    readQuoteForm();
    if (!qEdit.description.trim()) { toast('اكتب أو قول الشغل الأول'); return; }
    const b = $('#qDraft');
    b.disabled = true; b.textContent = '⏳ محمود بيحسب...';
    const r = await office.quotesDraft(qEdit.description);
    if (!r.ok) { b.disabled = false; b.textContent = '🧮 خلّي محمود يحسبه'; toast(r.error, 7000); return; }
    qEdit.items = [...qEdit.items.filter((it) => it.description), ...r.draft.items];
    if (!qEdit.title && r.draft.title) qEdit.title = r.draft.title;
    quoteEditor(r.draft.comment || '');
  });
  $('#qSave').addEventListener('click', async () => { readQuoteForm(); const r = await office.quotesSave(qEdit); qEdit = r.quote; toast('اتحفظ ✅'); quoteEditor(comment); });
  $('#qPdf').addEventListener('click', async () => {
    readQuoteForm();
    if (!qEdit.items.some((it) => it.description)) { toast('مفيش بنود لسه'); return; }
    if (qEdit.items.some((it) => !it.unitPrice)) toast('فيه بنود من غير سعر، هتطلع في العرض "—".', 5000);
    const b = $('#qPdf'); b.disabled = true; b.textContent = '⏳ بيطلع الـ PDF...';
    const r = await office.quotesPdf(qEdit);
    b.disabled = false; b.textContent = '📄 طلّع PDF';
    if (!r.ok) { toast(r.error, 7000); return; }
    QS = r.state;
    qEdit = structuredClone(QS.quotes.find((x) => x.pdf === r.path) || qEdit);
    toast('الـ PDF جاهز واتفتح ✅', 5000);
  });
  $('#qBack').addEventListener('click', () => openQuotes());
}

// ===== أسبوع مهرة: جروبات العملاء =====
const WEEK_DAYS = [[6, 'السبت'], [0, 'الحد'], [1, 'الاتنين'], [2, 'التلات'], [3, 'الأربع'], [4, 'الخميس'], [5, 'الجمعة']];
async function paneWeek(c, pane) {
  const W = await office.wgList();
  if (!pane.isConnected) return;
  const pname = (id) => W.projects.find((p) => p.id === id)?.name || '';
  const today = new Date().getDay();
  pane.innerHTML = `
    <p class="hint">علّم جروبات العملاء، واعمل لكل جروب جدول الأسبوع. مهرة كل يوم الصبح بتجهّز رسايل اليوم بأسلوبها، وبعد موافقتك كل رسالة بتتبعت في معادها. ويوم الخميس بتبعتلك ملخص الأسبوع.</p>
    <div class="btns"><button class="btn primary small" id="wgAdd">➕ ضيف جروب عميل</button><button class="btn ghost small" id="wgWeek">🗓️ ملخص الأسبوع دلوقتي</button></div>
    <div class="lib-list">${W.groups.map((g) => {
      const n = Object.values(g.days || {}).reduce((a, d) => a + d.length, 0);
      const t = (g.days?.[today] || []).length + (g.must?.[today] ? 1 : 0);
      return `<div class="card" data-wg="${g.id}"><h4>👥 ${esc(g.chat)} ${g.active === false ? '<span class="st error">واقف</span>' : ''}</h4>
        <div class="meta">${pname(g.projectId) ? `🏗️ ${esc(pname(g.projectId))} · ` : ''}${n} بند في الأسبوع · النهارده: ${t}${(g.payments || []).filter((p) => !p.done).length ? ` · 💰 ${(g.payments || []).filter((p) => !p.done).length} دفعة` : ''}</div>
        <div class="btns"><button class="btn small" data-wge="edit">✏️ الجدول</button><button class="btn ghost small" data-wge="prep">✍️ جهّز رسايل النهارده دلوقتي</button></div></div>`;
    }).join('') || '<p class="muted">لسه مفيش جروبات. دوس "ضيف جروب عميل".</p>'}</div>`;
  $('#wgAdd').addEventListener('click', () => openWgPicker(() => paneWeek(c, pane)));
  $('#wgWeek').addEventListener('click', async () => { toast('مهرة بتقرا الجروبات...'); const r = await office.wgWeekly(); toast(r.ok ? 'الملخص نزل في جروب ابتكار ✅' : r.error, 6000); });
  pane.querySelectorAll('[data-wg]').forEach((card) => card.querySelectorAll('[data-wge]').forEach((b) => b.addEventListener('click', async () => {
    const g = W.groups.find((x) => x.id === card.dataset.wg);
    if (b.dataset.wge === 'edit') openWgEditor(g, W, () => paneWeek(c, pane));
    else { b.disabled = true; b.textContent = '⏳ مهرة بتكتب...'; const r = await office.wgPrepNow(g.id); toast(r.ok ? (r.count ? `جهّزت ${r.count} رسالة، تلاقيها في 🏠 الشغل` : 'مفيش بنود النهارده للجروب ده') : r.error, 7000); paneWeek(c, pane); }
  })));
}
// اختيار الجروب من الواتساب اللي جوه البرنامج، أو بالبحث بالاسم
async function openWgPicker(done) {
  openModal(`<h2>👥 ضيف جروب عميل</h2>
    <p class="hint">دي الشاتات اللي فاتحة في واتساب الشركة. اختار جروب العميل، ولو مش لاقيه اكتب جزء من اسمه ودوّر.</p>
    <div class="btns"><input id="wgQ" placeholder="مثلًا: شقة اندرو" style="flex:1" /><button class="btn small" id="wgFind">🔎 دوّر</button></div>
    <div id="wgRes" class="lib-list"><p class="muted">⏳ بجيب الشاتات...</p></div>`);
  const show = (r) => {
    const box = $('#wgRes'); if (!box) return;
    if (!r.ok) { box.innerHTML = `<p class="msg err">${esc(r.error || '')}</p><button class="btn small" id="wgOpenWa">📱 افتح الواتساب</button>`; $('#wgOpenWa')?.addEventListener('click', () => office.waShow()); return; }
    box.innerHTML = (r.chats || []).map((x) => `<button class="chip" data-pick="${esc(x.name)}">👥 ${esc(x.name)}</button>`).join(' ') || '<p class="muted">مفيش نتايج.</p>';
    box.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', async () => {
      const r2 = await office.wgSave({ chat: b.dataset.pick, days: {}, must: {}, payments: [] });
      if (!r2.ok) { toast(r2.error); return; }
      const W = await office.wgList();
      openWgEditor(r2.group, W, done);
    }));
  };
  office.wgChats().then(show);
  $('#wgFind').addEventListener('click', async () => { $('#wgRes').innerHTML = '<p class="muted">⏳ بدوّر...</p>'; show(await office.wgChats($('#wgQ').value.trim())); });
}
function openWgEditor(g, W, done) {
  const G = JSON.parse(JSON.stringify(g));
  G.days = G.days || {}; G.must = G.must || {}; G.payments = G.payments || [];
  const typeOpts = (sel) => Object.entries(W.types).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`).join('');
  const itemHtml = (wd, it, i) => `<div class="wg-it" data-d="${wd}" data-i="${i}">
      <select data-f="type">${typeOpts(it.type)}</select><input type="time" data-f="time" value="${esc(it.time || '11:00')}" />
      <textarea data-f="idea" rows="2" placeholder="عايز تقول إيه بكلامك">${esc(it.idea || '')}</textarea>
      ${it.type === 'photo' ? `<button class="btn ghost small" data-f="pics">📷 ${(it.files || []).length || 'اختار'} صور</button>` : ''}
      <label class="chip" title="يتبعت في معاده من غير ما يستنى موافقتك"><input type="checkbox" data-f="auto" ${it.auto ? 'checked' : ''}/> من غير موافقة</label>
      <button class="btn ghost small" data-f="del">🗑️</button></div>`;
  const render = () => {
    openModal(`<h2>🗓️ جدول ${esc(G.chat)}</h2>
      <div style="display:grid;grid-template-columns:2fr 2fr 1fr;gap:8px">
        <label class="field"><span>اسم الجروب في الواتساب (بالظبط)</span><input id="wgChat" value="${esc(G.chat)}" /></label>
        <label class="field"><span>المشروع</span><select id="wgProj"><option value="">—</option>${W.projects.map((p) => `<option value="${p.id}" ${p.id === G.projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label class="chip"><input type="checkbox" id="wgOn" ${G.active !== false ? 'checked' : ''}/> شغّال</label>
      </div>
      <label class="field"><span>ملاحظات لمهرة عن الجروب ده</span><input id="wgNote" value="${esc(G.note || '')}" placeholder="مثلًا: العميل بيحب يتكلم الصبح، والمدام هي اللي بتقرر" /></label>
      <div class="wg-week">${WEEK_DAYS.map(([wd, name]) => `<div class="wg-day ${wd === new Date().getDay() ? 'today' : ''}"><b>${name}</b>
        ${(G.days[wd] || []).map((it, i) => itemHtml(wd, it, i)).join('')}
        <button class="btn ghost small" data-add="${wd}">➕ بند</button>
        <textarea data-must="${wd}" rows="2" placeholder="📌 لازم تتبعت النهارده (مرة واحدة)">${esc(G.must[wd] || '')}</textarea></div>`).join('')}</div>
      <h3>💰 مواعيد الدفعات</h3>
      <div id="wgPays">${G.payments.map((p, i) => `<div class="wg-it" data-p="${i}"><input data-pf="amount" type="number" value="${esc(p.amount)}" placeholder="المبلغ" /><input data-pf="date" type="date" value="${esc(p.date)}" /><input data-pf="note" value="${esc(p.note || '')}" placeholder="مثلًا: الدفعة التانية" /><label class="chip"><input type="checkbox" data-pf="done" ${p.done ? 'checked' : ''}/> اتدفعت</label><button class="btn ghost small" data-pdel="${i}">🗑️</button></div>`).join('')}</div>
      <p class="hint">مهرة بتفكّر العميل بأدب قبل المعاد بيوم ويوم المعاد، وبالمبلغ اللي إنت كاتبه بس.</p>
      <div class="btns"><button class="btn ghost small" id="wgPayAdd">➕ دفعة</button><span class="spacer"></span><button class="btn ghost" id="wgDel">مسح الجروب</button><button class="btn primary" id="wgSave">💾 حفظ</button></div>`);
    const body = $('#modalBody');
    body.querySelectorAll('.wg-day .wg-it').forEach((row) => {
      const it = G.days[row.dataset.d][+row.dataset.i];
      row.querySelector('[data-f="type"]').addEventListener('change', (e) => { it.type = e.target.value; collect(); render(); });
      row.querySelector('[data-f="del"]').addEventListener('click', () => { collect(); G.days[row.dataset.d].splice(+row.dataset.i, 1); render(); });
      row.querySelector('[data-f="pics"]')?.addEventListener('click', async () => { collect(); const f = await office.wgPhotos(); if (f.length) it.files = f; render(); });
    });
    body.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => { collect(); (G.days[b.dataset.add] = G.days[b.dataset.add] || []).push({ id: `i${Date.now()}`, type: 'msg', time: '11:00', idea: '' }); render(); }));
    body.querySelectorAll('[data-pdel]').forEach((b) => b.addEventListener('click', () => { collect(); G.payments.splice(+b.dataset.pdel, 1); render(); }));
    $('#wgPayAdd').addEventListener('click', () => { collect(); G.payments.push({ id: `p${Date.now()}`, amount: '', date: '', note: '' }); render(); });
    $('#wgDel').addEventListener('click', async () => { await office.wgDelete(G.id); closeModal(); done?.(); });
    $('#wgSave').addEventListener('click', async () => { collect(); const r = await office.wgSave(G); if (!r.ok) { toast(r.error); return; } toast('اتحفظ ✅'); closeModal(); done?.(); });
  };
  // بنقرا كل الخانات قبل أي إعادة رسم
  const collect = () => {
    const body = $('#modalBody'); if (!body) return;
    G.chat = $('#wgChat')?.value.trim() || G.chat; G.projectId = $('#wgProj')?.value || ''; G.note = $('#wgNote')?.value || ''; G.active = $('#wgOn')?.checked !== false;
    body.querySelectorAll('.wg-day .wg-it').forEach((row) => {
      const it = G.days[row.dataset.d]?.[+row.dataset.i]; if (!it) return;
      it.type = row.querySelector('[data-f="type"]').value; it.time = row.querySelector('[data-f="time"]').value; it.idea = row.querySelector('[data-f="idea"]').value; it.auto = row.querySelector('[data-f="auto"]').checked;
    });
    body.querySelectorAll('[data-must]').forEach((t) => { G.must[t.dataset.must] = t.value; });
    body.querySelectorAll('[data-p]').forEach((row) => {
      const p = G.payments[+row.dataset.p]; if (!p) return;
      p.amount = row.querySelector('[data-pf="amount"]').value; p.date = row.querySelector('[data-pf="date"]').value; p.note = row.querySelector('[data-pf="note"]').value; p.done = row.querySelector('[data-pf="done"]').checked;
    });
  };
  render();
}

// ===== رسالة واتساب جديدة بأسلوب الموظف =====
const WA_SENDERS = ['mohra', 'kiro', 'boussy', 'mahmoud', 'mo'];
async function openWaCompose(pre = {}) {
  const who = S.characters.filter((c) => WA_SENDERS.includes(c.id));
  openModal(`
    <h2>✉️ رسالة واتساب جديدة</h2>
    <div class="card">
      <label class="field"><span>مين اللي يبعت؟</span><select id="wcFrom">${who.map((c) => `<option value="${c.id}" ${c.id === (pre.charId || 'mohra') ? 'selected' : ''}>${esc(c.name)} · ${esc(c.title.split('،')[0])}</option>`).join('')}</select></label>
      <label class="field"><span>لمين؟ (اسم الشات زي ما هو في الواتساب أو رقم الموبايل)</span><input id="wcTo" list="wcChats" placeholder="مثلًا: أ. أحمد سمير أو 01001234567" value="${esc(pre.to || '')}" /><datalist id="wcChats"></datalist></label>
      <label class="field"><span>عايز تقول إيه؟ (بكلامك وهي تصيغه)</span><textarea id="wcIdea" rows="3" placeholder="مثلًا: نأكد معاه معاد المعاينة بكرة الساعة ٥ ونطلب لوكيشن الشقة">${esc(pre.idea || '')}</textarea></label>
      <label class="chip"><input type="checkbox" id="wcFirst" /> أول مرة نكلمه</label>
      <div class="btns"><button class="btn ghost small" id="wcMic">🎤 اتكلم</button><span class="spacer"></span><button class="btn primary" id="wcDraft">✍️ جهّز الرسالة</button></div>
    </div>
    <div class="card" id="wcOut" hidden>
      <label class="field"><span>الرسالة (تقدر تعدّل فيها)</span><textarea id="wcText" rows="7"></textarea></label>
      <div class="btns"><button class="btn ghost small" id="wcAgain">🔄 صيغة تانية</button><span class="spacer"></span><button class="btn ok" id="wcSend">✅ موافق، ابعتها</button></div>
    </div>`);
  office.waChats().then((r) => { const dl = $('#wcChats'); if (dl && r.ok) dl.innerHTML = (r.chats || []).map((x) => `<option value="${esc(x.name || x.title || x)}"></option>`).join(''); }).catch(() => {});
  $('#wcMic').addEventListener('click', () => toggleMic($('#wcMic'), $('#wcIdea')));
  const draft = async () => {
    const to = $('#wcTo').value.trim(); const idea = $('#wcIdea').value.trim();
    if (!to || !idea) { toast('اختار لمين واكتب عايز تقول إيه'); return; }
    $('#wcDraft').disabled = true; $('#wcDraft').textContent = '⏳ بتكتب...';
    const r = await office.waCompose({ charId: $('#wcFrom').value, to, idea, first: $('#wcFirst').checked });
    $('#wcDraft').disabled = false; $('#wcDraft').textContent = '✍️ جهّز الرسالة';
    if (!r.ok) { toast(r.error, 6000); return; }
    $('#wcOut').hidden = false; $('#wcText').value = r.text;
  };
  $('#wcDraft').addEventListener('click', draft);
  $('#wcAgain').addEventListener('click', draft);
  $('#wcSend').addEventListener('click', async () => {
    const text = $('#wcText').value.trim(); if (!text) return;
    $('#wcSend').disabled = true; $('#wcSend').textContent = '⏳ بتتبعت...';
    const r = await office.waComposeSend({ charId: $('#wcFrom').value, to: $('#wcTo').value.trim(), text });
    if (r.ok) { toast('اتبعتت ✅'); closeModal(); } else { $('#wcSend').disabled = false; $('#wcSend').textContent = '✅ موافق، ابعتها'; toast(`ما اتبعتتش: ${r.error || ''}. افتح 📱 واتساب واتأكد إنه متوصل.`, 8000); }
  });
}

// ===== السرعة (بتوفر كريدتس Claude) =====
const SPEED_OPTS = [['slow', '🐢 بطيء', 'يستنى لبالليل'], ['mid1', '🚶 متوسط ١', 'أرخص'], ['mid2', '🏃 متوسط ٢', 'عادي'], ['fast', '🚀 سريع جدًا', 'أغلى']];
function speedPicker(id) {
  const def = S.settings?.defaultSpeed || 'mid2';
  return `<div class="speed-pick" id="${id}"><span class="muted">السرعة:</span>${SPEED_OPTS.map(([k, l, h]) => `<label class="chip" title="${h}"><input type="radio" name="${id}" value="${k}" ${k === def ? 'checked' : ''}/> ${l} <small class="muted">${h}</small></label>`).join('')}</div>`;
}
function speedOf(id) { return document.querySelector(`input[name="${id}"]:checked`)?.value || 'mid2'; }

// ===== التاسكات (كلها) =====
let taskFilter = 'review';
function openTasksModal() {
  const list = S.tasks.filter((t) => taskFilter === 'all' || t.status === taskFilter).sort((a, b) => b.createdAt - a.createdAt);
  const realChars = S.characters.filter((c) => c.real);
  openModal(`
    <h2>📋 التاسكات</h2>
    <div class="card">
      <div style="display:grid;grid-template-columns:160px 1fr;gap:8px">
        <label class="field"><span>لمين؟</span><select id="mTo">${realChars.map((c) => `<option value="${c.id}">${esc(c.name)} · ${esc(c.title.split('،')[0])}</option>`).join('')}</select></label>
        <label class="field"><span>العنوان</span><input id="mTitle" /></label>
      </div>
      <label class="field"><span>التفاصيل</span><textarea id="mDetails" rows="3"></textarea></label>
      ${speedPicker('mSpeed')}
      <div class="chips" id="chips"></div>
      <div class="btns"><button class="btn ghost small" id="attach">📎 صورة أو PDF</button><span class="spacer"></span><button class="btn primary" id="mCreate">ابدأ التاسك</button></div>
    </div>
    <div class="filters">
      ${[['review', 'مستني مراجعتك'], ['running', 'شغالين عليه'], ['queued', 'مستني بالليل'], ['approved', 'خلصان'], ['error', 'اتعطل'], ['all', 'الكل']].map(([k, l]) => `<button data-f="${k}" class="${k === taskFilter ? 'active' : ''}">${l} (${k === 'all' ? S.tasks.length : S.tasks.filter((t) => t.status === k).length})</button>`).join('')}
    </div>
    ${list.length ? list.map((t) => taskCard(t, true)).join('') : '<div class="empty">مفيش حاجة هنا.</div>'}`);
  pendingFiles = [];
  const body = $('#modalBody');
  body.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { taskFilter = b.dataset.f; openTasksModal(); }));
  $('#attach', body).addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
  $('#mCreate', body).addEventListener('click', async () => {
    const title = $('#mTitle').value.trim();
    if (!title) { toast('اكتب عنوان للتاسك'); return; }
    await office.createTask({ charId: $('#mTo').value, title, details: $('#mDetails').value.trim(), files: pendingFiles, speed: speedOf('mSpeed') });
    pendingFiles = [];
    taskFilter = 'running';
    await reload(); openTasksModal();
  });
  wireTaskButtons(body, openTasksModal);
}

// ===== التقرير =====
function openReportModal() {
  const reports = [...S.reports].sort((a, b) => b.at - a.at);
  openModal(`
    <h2>🗂️ تقارير بوسي</h2>
    <p class="hint">بوسي بتكتب التقرير اليومي لوحدها بعد الساعة ${S.settings.workEnd}، وكل خميس بتكتب تقرير الأسبوع كله.</p>
    <div class="btns" style="margin-bottom:12px"><button class="btn primary" id="mkReport">اطلب تقرير النهارده</button><button class="btn" id="mkWeekly">🗓️ اطلب تقرير الأسبوع</button></div>
    ${reports.length ? reports.map((r) => `<div class="card ${r.weekly ? 'weekly' : ''}"><h4>${r.weekly ? '🗓️ التقرير الأسبوعي · ' : ''}${esc(r.date)}</h4><div class="report">${md(r.text)}</div></div>`).join('') : '<div class="empty">لسه مفيش تقارير.</div>'}`);
  $('#mkReport').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'بوسي بتكتب...';
    const r = await office.makeReport();
    if (!r.ok) toast(r.error, 6000);
    await reload(); openReportModal();
  });
  $('#mkWeekly').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'بوسي بتكتب تقرير الأسبوع...';
    const r = await office.makeWeekly();
    if (!r.ok) toast(r.error, 6000);
    await reload(); openReportModal();
  });
}

// ===== بوسي على تليجرام =====
const TG_WHO = { boussy: 'بوسي (المكتب كله)', kiro: 'كيرو', mohra: 'مهرة', kareem: 'كريم' };
async function openTelegram(charId = 'boussy') {
  const t = await office.tgState(charId);
  const st = { on: '🟢 شغال', connecting: '⏳ بيتوصل...', retrying: '🟠 بيحاول يتوصل تاني', error: '🔴 مش شغال', off: '⚪ مقفول' }[t.status] || t.status;
  const main = charId === 'boussy';
  const nm = byId(charId)?.name || 'بوسي';
  const mainPaired = (t.all || []).find((b) => b.id === 'boussy')?.paired;
  const tabs = (t.all || []).map((b) => `<button data-tgc="${b.id}" class="${b.id === charId ? 'cur' : ''}"><span class="dot light-${b.status === 'on' && b.paired ? 'on' : b.status === 'on' ? 'warn' : b.hasToken ? 'err' : 'off'}"></span>${esc(TG_WHO[b.id])}</button>`).join('');
  openModal(`
    <h2>📱 المكتب على تليجرام</h2>
    <div class="tg-tabs">${tabs}</div>
    <p class="hint">${main
      ? 'كلّم المكتب من موبايلك وإنت برا: اكتب أو ابعت فويس أو صور، وبوسي (أو أي حد تبدأ باسمه) يرد عليك. والتقارير والتنبيهات توصلك هناك. لازم الكمبيوتر يفضل شغال والبرنامج مفتوح.'
      : `شات لوحده لـ${esc(nm)} على تليجرام: كل اللي تبعته فيه بيروح لـ${esc(nm)} على طول، ورده بيجيلك هناك وبيتسجل في الشات بتاعه هنا.`}</p>
    <div class="card">
      <h4>١. اعمل بوت (مرة واحدة)</h4>
      <p>افتح تليجرام وادخل على <b dir="ltr">@BotFather</b>، اكتب <code dir="ltr">/newbot</code>، اختار اسم (مثلاً "${esc(main ? 'بوسي' : nm)} ابتكار") واسم بيخلص بـ bot. هيديك توكن طويل، انسخه.</p>
      <label class="field"><span>التوكن ${t.hasToken ? '(محفوظ ✅، الصق جديد لو عايز تغيّره)' : ''}</span><input id="tgToken" type="password" dir="ltr" placeholder="123456789:AA..." /></label>
      <div class="btns"><button class="btn primary" id="tgSave">حفظ وتشغيل</button>${t.hasToken ? '<button class="btn ghost small" id="tgClear">مسح التوكن</button>' : ''}<span class="spacer"></span><span>${st}${t.bot ? ` · <b dir="ltr">@${esc(t.bot)}</b>` : ''}</span></div>
      ${t.error ? `<div class="msg err">${esc(t.error)}</div>` : ''}
    </div>
    <div class="card">
      <h4>٢. اربطه بتليفونك</h4>
      ${t.paired
        ? `<p>✅ مربوط بـ ${esc(t.pairName || 'تليفونك')}. البوت مش هيرد على أي حد غيرك.</p>
           ${main ? `<label class="field" style="display:flex;gap:8px;align-items:center"><input id="tgFwd" type="checkbox" ${t.forward ? 'checked' : ''} style="width:auto" /><span style="margin:0">ابعتلي التنبيهات والتقارير وصباح الخير على تليجرام</span></label>` : ''}
           <div class="btns"><button class="btn small" id="tgTest">ابعت رسالة تجربة</button><button class="btn ghost small" id="tgUnpair">فك الربط</button></div>`
        : !main && mainPaired
          ? `<p>${t.bot ? `افتح <b dir="ltr">@${esc(t.bot)}</b> على تليجرام ودوس Start.` : 'بعد ما تحط التوكن، افتح البوت ودوس Start.'} هيتربط لوحده لأنك رابط بوت بوسي من نفس التليفون. ولو ما اتربطش ابعتله الكود ده:</p><div class="tg-code">${esc(t.pairCode)}</div>`
          : `<p>${t.bot ? `افتح <b dir="ltr">@${esc(t.bot)}</b> على تليجرام، دوس Start، وابعتله الكود ده:` : 'بعد ما تحط التوكن، ابعت للبوت الكود ده:'}</p><div class="tg-code">${esc(t.pairCode)}</div>`}
    </div>
    ${main ? `<div class="card"><h4>بتعمل إيه من هناك؟</h4><ul class="plain">
      <li>اكتب عادي → بوسي ترد.</li><li>ابدأ باسم حد → هو اللي يرد (مثلاً: "كيرو فكرة بوست للجمعة").</li>
      <li>🎤 فويس → يتكتب ويترد عليه.</li><li>📷 صور وملفات → تتحفظ في ملفات الشركة والمسؤول يقراها.</li>
      <li><code dir="ltr">/report</code> تقرير النهارده · <code dir="ltr">/projects</code> تنبيهات المشاريع</li></ul></div>` : ''}`);
  document.querySelectorAll('[data-tgc]').forEach((b) => b.addEventListener('click', () => openTelegram(b.dataset.tgc)));
  $('#tgSave').addEventListener('click', async () => {
    const v = $('#tgToken').value.trim();
    if (!v) { toast('الصق التوكن الأول'); return; }
    $('#tgSave').disabled = true; $('#tgSave').textContent = '⏳...';
    await office.tgSetToken({ token: v, charId }); openTelegram(charId); refreshPc();
  });
  $('#tgClear')?.addEventListener('click', async () => { await office.tgSetToken({ token: '', charId }); openTelegram(charId); refreshPc(); });
  $('#tgUnpair')?.addEventListener('click', async () => { await office.tgUnpair(charId); openTelegram(charId); });
  $('#tgFwd')?.addEventListener('change', async (e) => { await office.tgForward(e.target.checked); });
  $('#tgTest')?.addEventListener('click', async () => { const r = await office.tgTest(charId); toast(r.ok ? 'اتبعتت ✅ بص على تليجرام' : r.error, 5000); });
  if (!t.paired && t.status === 'on') setTimeout(() => { if (!$('#modal').hidden && $('#tgToken')) office.tgState(charId).then((x) => { if (x.paired) openTelegram(charId); }); }, 5000);
}

// ===== البرامج اللي على الكمبيوتر: لمبات حالة وأيقونات تفتحها =====
const APP_ICONS = [
  { id: 'acad', cls: 'i-acad', icon: 'A', name: 'الأوتوكاد' },
  { id: 'skp', cls: 'i-skp', icon: 'S', name: 'السكتش اب' },
  { id: 'wa', cls: 'i-wa', icon: '💬', name: 'الواتساب' },
  { id: 'tg', cls: 'i-tg', icon: '✈️', name: 'التليجرام' },
  { id: 'ig', cls: 'i-ig', icon: '📷', name: 'الانستجرام' },
];
let PC = null;
const tgLight = (tg) => (tg || []).some((b) => b.light === 'on') ? 'on' : (tg || []).some((b) => b.light === 'warn' || b.light === 'err') ? 'warn' : 'off';
async function refreshPc() {
  try { PC = await office.pcStatus(); } catch { return PC; }
  renderDock();
  if (!$('#modal').hidden && $('#conn')) $('#conn').innerHTML = connRows();
  return PC;
}
function lightOf(id) { if (!PC) return 'off'; return id === 'tg' ? tgLight(PC.tg) : PC[id]?.light || 'off'; }
function textOf(id) {
  if (!PC) return '...';
  if (id === 'tg') return PC.tg.map((b) => `${byId(b.id)?.name || b.id}: ${b.text}`).join(' · ');
  return PC[id]?.text || '';
}
function renderDock() {
  const d = $('#dock');
  if (!d) return;
  d.innerHTML = APP_ICONS.map((a) => `<button class="${a.cls}" data-app="${a.id}" title="${esc(a.name)}: ${esc(textOf(a.id))}">${a.icon}<span class="dot light-${lightOf(a.id)}"></span></button>`).join('');
}
async function openPcApp(id) {
  if (id === 'tg') { openTelegram(); return; }
  if (id === 'ig') { toast('الانستجرام لسه ما اتوصلش. هنوصله في نسخة جاية (كيرو ينشر بعد موافقتك).', 5000); return; }
  if ((id === 'acad' || id === 'skp') && PC && !PC.win) { toast('ده بيشتغل على كمبيوتر المكتب (ويندوز).'); return; }
  toast(id === 'wa' ? 'بيفتح الواتساب...' : `بيفتح ${APP_ICONS.find((a) => a.id === id).name}...`);
  const r = await office.pcOpen(id);
  if (!r.ok) toast(r.error, 6000);
  setTimeout(refreshPc, id === 'wa' ? 3000 : 8000);
}
function connRows() {
  return APP_ICONS.map((a) => `<div class="conn-row"><span class="dot light-${lightOf(a.id)}"></span><b>${a.icon.length > 1 ? a.icon : '🖥️'} ${esc(a.name)}</b><small>${esc(textOf(a.id))}</small>
    ${a.id === 'ig' ? '' : `<button class="btn small ghost" data-connapp="${a.id}">${a.id === 'tg' ? 'إعداد' : 'افتح'}</button>`}</div>`).join('');
}

// ===== الإعدادات =====
function openSettings() {
  const s = S.settings;
  openModal(`
    <h2>⚙️ الإعدادات <span class="hint">نسخة ${esc(S.version || '')}</span> <button class="btn small ghost" id="chkUpd">🔄 دوّر على تحديث</button></h2>
    <div class="field"><span>البرامج والحسابات المتوصلة <button class="btn small ghost" id="connRef">🔄</button></span><div class="conn" id="conn">${connRows()}</div></div>
    <div class="field"><span>الموظفين بيشتغلوا بـ Claude عن طريق</span>
      <label class="radio"><input type="radio" name="sEngine" value="subscription" ${s.engine !== 'api' ? 'checked' : ''} /> <b>اشتراك Claude بتاعك</b> (من غير تكلفة زيادة، عن طريق Claude Code متسطب على الجهاز)</label>
      <label class="radio"><input type="radio" name="sEngine" value="api" ${s.engine === 'api' ? 'checked' : ''} /> <b>مفتاح API</b> (بيتحاسب على قد الاستخدام، وفيه حد أقصى يومي)</label>
    </div>
    <div id="subBox" class="card" ${s.engine === 'api' ? 'hidden' : ''}>
      <div>${s.cliFound ? `لقيت Claude Code هنا ✅<br/><code dir="ltr">${esc(s.cliFound)}</code>` : '⚠️ مش لاقي Claude Code على الجهاز ده.'}</div>
      <div class="setup">
        <div class="step"><b>١</b> <button class="btn primary small" id="sInstall">${s.cliFound ? 'سطّبه تاني / حدّثه' : 'سطّب Claude Code'}</button> <span class="hint">بضغطة واحدة، بياخد دقيقة أو اتنين.</span></div>
        <div class="step"><b>٢</b> <button class="btn primary small" id="sLogin">سجّل دخول بحسابك</button> <span class="hint">هيفتح شباك أسود: اختار أي شكل ودوس Enter، وبعدين اختار حساب Claude (الاشتراك)، والمتصفح هيفتح تسجّل فيه. لو المتصفح ما فتحش، دوس حرف c وبعدين الصق اللينك في المتصفح.</span></div>
        <div class="step"><b>٣</b> <span class="hint">بعد ما تسجّل، دوس "جرّب الاتصال" تحت. البرنامج كمان بيجرب لوحده أول ما يلاقي إنك سجلت.</span></div>
        <div id="sSetupOut" class="hint"></div>
      </div>
      <label class="field"><span>مكانه بإيدك (لو البرنامج مش لاقيه)</span><input id="sCliPath" dir="ltr" placeholder="C:\\Users\\اسمك\\.local\\bin\\claude.exe" value="${esc(s.claudePath || '')}" /></label>
      <div class="btns"><button class="btn ghost small" id="sTest">جرّب الاتصال</button><span id="sTestOut" class="hint"></span></div>
    </div>
    <div id="apiBox" ${s.engine === 'api' ? '' : 'hidden'}>
    <label class="field"><span>مفتاح Claude API ${s.hasKey ? '(محفوظ ✅، اكتب جديد لو عايز تغيّره)' : '(مش محطوط لسه)'}</span>
      <input id="sKey" type="password" placeholder="sk-ant-..." dir="ltr" /></label>
    <p class="hint">المفتاح بيتعمل من console.anthropic.com، وبيتحفظ متشفر على الجهاز ده بس.</p>
    </div>
    <label class="field"><span>الموديل</span><select id="sModel">${Object.entries(S.models).map(([k, m]) => `<option value="${k}" ${k === s.model ? 'selected' : ''}>${esc(m.label)} · ${m.in}$ / ${m.out}$ لكل مليون توكن</option>`).join('')}</select></label>
    <label class="field"><span>أقصى صرف في اليوم (دولار)</span><input id="sCap" type="number" min="0" step="0.5" value="${s.dailyCapUsd}" dir="ltr" /></label>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <label class="field"><span>المكتب بيفتح الساعة</span><input id="sStart" type="number" min="0" max="23" value="${s.workStart}" /></label>
      <label class="field"><span>والمكتب بيقفل الساعة</span><input id="sEnd" type="number" min="1" max="24" value="${s.workEnd}" /></label>
    </div>
    <label class="field" style="display:flex;gap:8px;align-items:center"><input id="sAuto" type="checkbox" ${s.autoStart ? 'checked' : ''} style="width:auto" /><span style="margin:0">افتح المكتب لوحده مع تشغيل الكمبيوتر</span></label>
    <label class="field" style="display:flex;gap:8px;align-items:center"><input id="sNotif" type="checkbox" ${s.notifications ? 'checked' : ''} style="width:auto" /><span style="margin:0">إشعارات الويندوز (تاسك خلص، رد في الجروب وإنت مش فاتح البرنامج، التقرير، صباح الخير)</span></label>
    <label class="field" style="display:flex;gap:8px;align-items:center"><input id="sVoice" type="checkbox" ${s.voiceReplies ? 'checked' : ''} style="width:auto" /><span style="margin:0">كل واحد يقرا رده في الشات بصوته (محتاج إنترنت). وتقدر تدوس 🔊 على أي رسالة تسمعها.</span></label>
    <div class="card"><b>✍️ توقيع كل موظف في الواتساب</b>
      <p class="hint">كلنا بنبعت من نفس الرقم، فكل رسالة بتبدأ بسطر فيه إيموجي واسم اللي بعتها.</p>
      <label class="chip"><input type="checkbox" id="sSignOn" ${s.waSignOn ? 'checked' : ''}/> شغّال</label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${Object.entries(s.waSigns || {}).map(([k, v]) => `<label class="field"><span>${esc(byId(k)?.name || k)}</span><input data-sign="${k}" value="${esc(v)}" /></label>`).join('')}</div>
    </div>
    <div class="card"><b>✨ Gemini (المايك، المكالمة الفورية، الصور)</b>
      <p class="hint">اعمل مفتاح من aistudio.google.com ← Get API key، والصقه هنا (أو <code dir="ltr">GEMINI_API_KEY=...</code> في ملف .env). من غيره البرنامج بيرجع لـ Groq والمكالمة العادية لوحده. صرف Gemini بيتحسب في الحد اليومي.</p>
      <label class="field"><span>مفتاح Gemini ${s.geminiInSettings ? '(محفوظ ✅)' : s.hasGemini ? '(متاخد من .env ✅)' : ''}</span><input id="sGemKey" type="password" dir="ltr" placeholder="${s.hasGemini ? '••••••••' : 'AIza...'}" /></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <label class="field"><span>فهم الكلام (المايك وفويسات تليجرام)</span><select id="sSttProv"><option value="gemini" ${s.sttProvider !== 'groq' ? 'selected' : ''}>Gemini (موصى به)</option><option value="groq" ${s.sttProvider === 'groq' ? 'selected' : ''}>Groq</option></select></label>
        <label class="field"><span>نوع المكالمة 📞</span><select id="sCallMode"><option value="live" ${s.callMode !== 'classic' ? 'selected' : ''}>Gemini Live (فوري)</option><option value="classic" ${s.callMode === 'classic' ? 'selected' : ''}>Classic (العادية)</option></select></label>
      </div>
      <details><summary class="hint">الموديلات (سيبها زي ما هي إلا لو جوجل غيرت الأسماء)</summary>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
          <label class="field"><span>فهم الكلام</span><input id="sGmStt" dir="ltr" value="${esc(s.geminiModels?.stt || '')}" placeholder="${esc(s.geminiDefaults?.stt || '')}" /></label>
          <label class="field"><span>المكالمة Live</span><input id="sGmLive" dir="ltr" value="${esc(s.geminiModels?.live || '')}" placeholder="${esc(s.geminiDefaults?.live || '')}" /></label>
          <label class="field"><span>الصور</span><input id="sGmImg" dir="ltr" value="${esc(s.geminiModels?.image || '')}" placeholder="${esc(s.geminiDefaults?.image || '')}" /></label>
        </div>
      </details>
      <div class="btns"><button class="btn small ghost" id="sGemTest">جرّب</button><span id="sGemOut" class="hint"></span>${s.geminiInSettings ? '<span class="spacer"></span><button class="btn small ghost" id="sGemClear">مسح المفتاح</button>' : ''}</div>
      <p class="hint">Gemini النهارده: ${s.geminiToday?.requests || 0} طلب · حوالي ${(s.geminiToday?.usd || 0).toFixed(3)}$</p>
    </div>
    <div class="card"><b>🎤 المايك الاحتياطي (Groq · whisper-large-v3-turbo)</b>
      <p class="hint">اعمل حساب ببلاش على console.groq.com (بجوجل، من غير فيزا) ← API Keys ← Create API Key، والصقه هنا. أو حطه في ملف <code>.env</code> جوه فولدر بيانات البرنامج بالشكل ده: <code dir="ltr">GROQ_API_KEY=gsk_...</code></p>
      <label class="field"><span>مفتاح Groq ${s.groqInSettings ? '(محفوظ ✅)' : s.hasGroq ? '(متاخد من .env ✅)' : ''}</span><input id="sGroqKey" type="password" dir="ltr" placeholder="${s.hasGroq ? '••••••••' : 'gsk_...'}" /></label>
      <label class="field"><span>مصطلحات الشغل (بتساعده يفهمها صح)</span><textarea id="sSttPrompt" rows="2">${esc(s.sttPrompt || '')}</textarea></label>
      <div class="btns"><button class="btn small ghost" id="sGroqTest">جرّب</button><span id="sGroqOut" class="hint"></span>${s.groqInSettings ? '<span class="spacer"></span><button class="btn small ghost" id="sGroqClear">مسح المفتاح</button>' : ''}<button class="btn small ghost" id="sEnvOpen">📁 فولدر .env</button></div>
    </div>
    <div class="card"><b>⚡ سرعة التاسكات (توفير كريدتس Claude)</b>
      <div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:8px">
        <label class="field"><span>السرعة الافتراضية</span><select id="sSpeed">${SPEED_OPTS.map(([k, l, h]) => `<option value="${k}" ${k === (s.defaultSpeed || 'mid2') ? 'selected' : ''}>${l} · ${h}</option>`).join('')}</select></label>
        <label class="field"><span>الليل يبدأ الساعة</span><input id="sNightS" type="number" min="0" max="23" value="${s.nightStart ?? 1}" /></label>
        <label class="field"><span>ويخلص الساعة</span><input id="sNightE" type="number" min="0" max="23" value="${s.nightEnd ?? 7}" /></label>
      </div>
      <p class="hint">"بطيء" = التاسك تستنى لحد الليل وتشتغل وإنت نايم، فما تزاحمش استهلاكك من الموبايل.</p>
    </div>
    <label class="field" style="display:flex;gap:8px;align-items:center"><input id="sBrief" type="checkbox" ${s.morningBrief ? 'checked' : ''} style="width:auto" /><span style="margin:0">بوسي تقول صباح الخير في الجروب أول ما المكتب يفتح</span></label>
    <label class="field" style="display:flex;gap:8px;align-items:center"><input id="sPost" type="checkbox" ${s.dailyPost ? 'checked' : ''} style="width:auto" /><span style="margin:0">كيرو يجهّز بوست كل يوم الصبح ويستنى موافقتك</span></label>
    <label class="field" style="display:flex;gap:8px;align-items:center"><input id="sPlan" type="checkbox" ${s.monthlyPlan ? 'checked' : ''} style="width:auto" /><span style="margin:0">كيرو يعمل استراتيجية ماركتينج أول كل شهر</span></label>
    <p class="hint">صرفت النهارده: ${S.spentToday.toFixed(3)}$ من ${s.dailyCapUsd}$.</p>
    <div class="btns">
      <button class="btn primary" id="sSave">حفظ</button>
      <button class="btn ghost" id="sResetPos">رجّع كل واحد لمكانه الأصلي</button>
      <button class="btn ghost" id="sTg">📱 تليجرام</button>
      ${s.hasKey ? '<button class="btn ghost" id="sClear">مسح المفتاح</button>' : ''}
    </div>`);
  $('#sSave').addEventListener('click', async () => {
    S = await office.saveSettings({
      engine: document.querySelector('input[name="sEngine"]:checked')?.value,
      claudePath: $('#sCliPath').value,
      apiKey: $('#sKey').value, model: $('#sModel').value, dailyCapUsd: $('#sCap').value,
      workStart: $('#sStart').value, workEnd: $('#sEnd').value, autoStart: $('#sAuto').checked,
      notifications: $('#sNotif').checked, morningBrief: $('#sBrief').checked, dailyPost: $('#sPost').checked, monthlyPlan: $('#sPlan').checked, voiceReplies: $('#sVoice').checked,
      waSignOn: $('#sSignOn')?.checked, waSigns: Object.fromEntries([...document.querySelectorAll('[data-sign]')].map((i) => [i.dataset.sign, i.value])),
      groqKey: $('#sGroqKey')?.value || undefined, sttPrompt: $('#sSttPrompt')?.value,
      geminiKey: $('#sGemKey')?.value.trim() || undefined, sttProvider: $('#sSttProv')?.value, callMode: $('#sCallMode')?.value,
      geminiModels: { stt: $('#sGmStt')?.value, live: $('#sGmLive')?.value, image: $('#sGmImg')?.value },
      defaultSpeed: $('#sSpeed')?.value, nightStart: $('#sNightS')?.value, nightEnd: $('#sNightE')?.value,
    });
    closeModal(); renderTop(); toast('اتحفظ ✅');
  });
  $('#sTg').addEventListener('click', () => openTelegram());
  $('#sGroqTest')?.addEventListener('click', async () => {
    $('#sGroqOut').textContent = '⏳...';
    const r = await office.groqTest({ key: $('#sGroqKey').value.trim() });
    $('#sGroqOut').textContent = r.ok ? `✅ شغال (${r.ms} ms)، دوس حفظ` : `❌ ${r.error}`;
  });
  $('#sGroqClear')?.addEventListener('click', async () => { S = await office.saveSettings({ clearGroq: true }); openSettings(); });
  $('#sGemTest')?.addEventListener('click', async () => {
    $('#sGemOut').textContent = '⏳...';
    const r = await office.geminiTest({ key: $('#sGemKey').value.trim() });
    $('#sGemOut').textContent = r.ok ? `✅ شغال (${r.ms} ms · ${r.model})، دوس حفظ` : `❌ ${r.error}`;
  });
  $('#sGemClear')?.addEventListener('click', async () => { S = await office.saveSettings({ clearGemini: true }); openSettings(); });
  $('#sEnvOpen')?.addEventListener('click', () => office.openDataDir());
  $('#conn').addEventListener('click', (e) => { const b = e.target.closest('[data-connapp]'); if (b) openPcApp(b.dataset.connapp); });
  $('#connRef').addEventListener('click', () => { $('#conn').style.opacity = .5; refreshPc().finally(() => { const c = $('#conn'); if (c) c.style.opacity = 1; }); });
  refreshPc();
  $('#chkUpd').addEventListener('click', async () => { UPD.manual = true; const u = await office.updateCheck().catch(() => null); if (!u || u.state === 'idle') { UPD.manual = false; toast('التحديث التلقائي بيشتغل في النسخة المتسطبة على ويندوز بس.'); } else toast('بدوّر...'); });
  $('#sResetPos').addEventListener('click', async () => { S = await office.resetPos(); renderTokens(); closeModal(); toast('رجعوا كلهم لأماكنهم ✅'); });
  $('#sClear')?.addEventListener('click', async () => { S = await office.saveSettings({ clearKey: true }); openSettings(); renderTop(); });
  document.querySelectorAll('input[name="sEngine"]').forEach((r) => r.addEventListener('change', () => {
    const api = r.value === 'api' && r.checked;
    $('#apiBox').hidden = !api; $('#subBox').hidden = api;
  }));
  $('#sInstall').addEventListener('click', async (e) => {
    e.target.disabled = true;
    $('#sSetupOut').textContent = '⏳ بسطّب Claude Code... سيب البرنامج مفتوح.';
    const r = await office.installClaude();
    e.target.disabled = false;
    $('#sSetupOut').textContent = r.ok ? `اتسطب ✅ ${r.path}. دلوقتي دوس "سجّل دخول بحسابك".` : `ما اتسطبش ❌ ${r.error}`;
    if (r.ok) { await office.saveSettings({ claudePath: '' }); $('#sCliPath').value = ''; await reload(); }
  });
  $('#sLogin').addEventListener('click', async () => {
    const r = await office.loginClaude();
    if (!r.ok) { $('#sSetupOut').textContent = `❌ ${r.error}`; return; }
    $('#sSetupOut').textContent = '⏳ مستني تسجّل دخول في الشباك اللي فتح...';
    const t0 = Date.now();
    const poll = setInterval(async () => {
      if (Date.now() - t0 > 15 * 60 * 1000) { clearInterval(poll); return; }
      if (!(await office.claudeLoggedIn())) return;
      clearInterval(poll);
      if ($('#sSetupOut')) $('#sSetupOut').textContent = 'سجّلت ✅ بجرّب الاتصال...';
      const t = await office.testClaude();
      const msg = t.ok ? 'Claude شغال مع الموظفين ✅ تقدر تقفل الشباك الأسود.' : `لسه مش شغال ❌ ${t.error}`;
      if ($('#sSetupOut')) $('#sSetupOut').textContent = msg;
      toast(msg, 8000);
      await reload();
    }, 4000);
  });
  $('#sTest').addEventListener('click', async () => {
    await office.saveSettings({ claudePath: $('#sCliPath').value });
    $('#sTestOut').textContent = 'بجرّب... (ممكن ياخد دقيقة)';
    const r = await office.testClaude();
    $('#sTestOut').textContent = r.ok ? `شغال ✅ Claude رد: ${r.reply}` : `مش شغال ❌ ${r.error}`;
  });
}

// ===== مكتبة ملفات الشركة =====
let libPending = [];
async function openLibrary() {
  const { files, categories } = await office.listFiles();
  const opts = Object.entries(categories).map(([k, c]) => `<option value="${k}">${esc(c.label)} (يقراه ${esc(byId(c.reader)?.name || c.reader)})</option>`).join('');
  const list = files.length ? files.map((f) => `
    <div class="lib-item" data-id="${esc(f.id)}">
      <div class="lib-head">
        <b>${esc(f.name)}</b>
        <span class="lib-meta">${esc(categories[f.category]?.label || f.category)}${f.project ? ` · ${esc(f.project)}` : ''} · ${new Date(f.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })} · ${esc(byId(f.by)?.name || '')}</span>
        <span class="lib-actions"><button class="btn small" data-open="${esc(f.id)}">فتح</button><button class="btn small ghost" data-del="${esc(f.id)}">مسح</button></span>
      </div>
      ${f.note ? `<div class="lib-note">ملاحظتك: ${esc(f.note)}</div>` : ''}
      <div class="lib-sum">${f.summary ? md(f.summary) : (busy.has(f.by) ? '⏳ بيقراه دلوقتي...' : '<i>لسه مفيش ملخص</i>')}</div>
    </div>`).join('') : '<p class="muted">لسه مفيش ملفات. ارفع صور مشروع، تحديث، أو تقرير حسابات من تطبيق ابتكار.</p>';
  openModal(`
    <h2>📁 ملفات الشركة</h2>
    <div class="lib-form">
      <label class="field"><span>نوع الملف</span><select id="libCat">${opts}</select></label>
      <label class="field"><span>المشروع (اختياري)</span><input id="libProject" placeholder="مثلاً: فيلا التجمع"></label>
      <label class="field"><span>ملاحظة (اختياري)</span><input id="libNote" placeholder="عايزهم يعرفوا إيه عن الملف ده؟"></label>
      <div class="row"><button id="libPick" class="btn">اختار ملفات</button><span id="libPicked" class="muted">${libPending.length ? `${libPending.length} ملف متختار` : ''}</span><button id="libUpload" class="btn primary" ${libPending.length ? '' : 'disabled'}>ارفع</button></div>
    </div>
    <div class="lib-list">${list}</div>`);
  $('#libPick').addEventListener('click', async () => {
    libPending = await office.pickLibrary();
    $('#libPicked').textContent = libPending.length ? `${libPending.length} ملف متختار` : '';
    $('#libUpload').disabled = !libPending.length;
  });
  $('#libUpload').addEventListener('click', async () => {
    if (!libPending.length) return;
    const r = await office.addFiles({ paths: libPending, category: $('#libCat').value, project: $('#libProject').value, note: $('#libNote').value });
    libPending = [];
    toast(`اترفع ${r.count} ملف ✅ والمسؤول بيقراهم دلوقتي`);
    openLibrary();
  });
  $('#modalBody').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => office.openFile(b.dataset.open)));
  $('#modalBody').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟'; return; }
    await office.deleteFile(b.dataset.del); openLibrary();
  }));
}
const libraryOpen = () => !$('#modal').hidden && $('#modalBody h2')?.textContent.includes('ملفات الشركة');

// ===== الردود بالصوت =====
// صوت مصري مختلف لكل شخصية (محتاج نت)، ولو مفيش نت بنستخدم صوت الويندوز العربي.
// الكلام بيتقسم جمل: أول جملة تتقال على طول، والباقي بيتجهز وهي بتتقال، زي Claude بالظبط.
const FEMALE = ['boussy', 'mohra', 'sarah', 'farida'];
let speakingId = null;
let ttsWarned = false;
let curQueue = null;

// بيقطع النص لجمل كاملة؛ rest = الحتة اللي لسه ما خلصتش
function splitSentences(buf, final = false) {
  const out = [];
  const re = /[^.!?؟\n…]*[.!?؟\n…]+/gu;
  let m;
  let last = 0;
  while ((m = re.exec(buf))) {
    const s = m[0].trim();
    last = re.lastIndex;
    if (s.replace(/[\s.!?؟…]/gu, '').length) out.push(s);
  }
  let rest = buf.slice(last);
  // جملة طويلة من غير نقطة: نقطعها عند فصلة علشان الصوت ما يتأخرش
  if (!final && rest.length > 140) {
    const i = Math.max(rest.lastIndexOf('،'), rest.lastIndexOf(','));
    if (i > 40) { out.push(rest.slice(0, i + 1).trim()); rest = rest.slice(i + 1); }
  }
  if (final && rest.trim()) { out.push(rest.trim()); rest = ''; }
  return { out, rest };
}

function fallbackVoice(charId, text) {
  return new Promise((resolve) => {
    const voices = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('ar'));
    if (!voices.length) {
      if (!ttsWarned) { ttsWarned = true; toast('الردود بالصوت محتاجة إنترنت (أو صوت عربي متسطب على الويندوز).', 6000); }
      resolve();
      return;
    }
    const u = new SpeechSynthesisUtterance(text.replace(/\p{Extended_Pictographic}/gu, '').slice(0, 900));
    u.voice = voices.find((v) => /EG/i.test(v.lang)) || voices[0];
    u.lang = u.voice.lang;
    const ids = S.characters.map((x) => x.id);
    u.pitch = (FEMALE.includes(charId) ? 1.25 : 0.85) + (ids.indexOf(charId) % 4) * 0.08;
    u.rate = 1;
    u.onend = resolve;
    u.onerror = resolve;
    speechSynthesis.speak(u);
  });
}

class SpeechQueue {
  constructor(charId) {
    this.charId = charId;
    this.items = [];      // [{ text, audio: Promise<{ok, mp3}> }]
    this.ended = false;
    this.stopped = false;
    this.buf = '';
    this.player = null;
    this.wake = null;
    this.done = this.loop();
  }

  // نص جاي حتة حتة من الرد
  feed(chunk) {
    this.buf += chunk;
    const { out, rest } = splitSentences(this.buf);
    this.buf = rest;
    out.forEach((s) => this.push(s));
  }

  push(text) {
    if (this.stopped) return;
    // بنطلب الصوت على طول؛ السيرفر بيجهزهم واحدة ورا التانية
    this.items.push({ text, audio: office.speak({ charId: this.charId, text }).catch(() => ({ ok: false })) });
    this.wake?.();
  }

  end() {
    if (this.buf.trim()) splitSentences(this.buf, true).out.forEach((s) => this.push(s));
    this.buf = '';
    this.ended = true;
    this.wake?.();
  }

  stop() {
    this.stopped = true;
    this.ended = true;
    this.items = [];
    try { this.player?.pause(); } catch { /* ignore */ }
    try { speechSynthesis.cancel(); } catch { /* ignore */ }
    this.player?.onended?.();
    this.wake?.();
  }

  async loop() {
    const el = () => tokenEl(this.charId);
    while (!this.stopped) {
      if (!this.items.length) {
        if (this.ended) break;
        await new Promise((ok) => { this.wake = ok; });
        this.wake = null;
        continue;
      }
      const it = this.items.shift();
      const r = await it.audio;
      if (this.stopped) break;
      el()?.classList.add('speaking');
      if (r.ok) {
        await new Promise((ok) => {
          this.player = new Audio(`data:audio/mpeg;base64,${r.mp3}`);
          this.player.onended = ok;
          this.player.onerror = ok;
          this.player.play().catch(ok);
        });
      } else {
        await fallbackVoice(this.charId, it.text);
      }
    }
    el()?.classList.remove('speaking');
  }
}

function stopSpeaking() {
  curQueue?.stop();
  curQueue = null;
  if (speakingId) tokenEl(speakingId)?.classList.remove('speaking');
  speakingId = null;
}

// بيبدأ كلام جديد؛ ترجع الطابور علشان تزود عليه (feed/end)، و q.done بتخلص لما يسكت
function startSpeech(charId) {
  stopSpeaking();
  const q = new SpeechQueue(charId);
  curQueue = q;
  speakingId = charId;
  q.done.then(() => {
    if (curQueue === q) { curQueue = null; speakingId = null; }
  });
  return q;
}

function speak(charId, text) {
  const q = startSpeech(charId);
  q.feed(String(text || ''));
  q.end();
  return q.done;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.spk');
  if (!b) return;
  const msg = b.closest('.msg');
  const text = msg.querySelector('.md')?.innerText || msg.innerText;
  if (speakingId === b.dataset.who && b.classList.contains('on')) { stopSpeaking(); b.classList.remove('on'); return; }
  document.querySelectorAll('.spk.on').forEach((x) => x.classList.remove('on'));
  b.classList.add('on');
  speak(b.dataset.who, text).finally(() => setTimeout(() => b.classList.remove('on'), 500));
});

// ===== 📇 كتالوج الموردين =====
const sup = { list: [], cats: [], cat: '', results: null, note: '', open: false };
async function openSuppliers() {
  const r = await office.supList();
  sup.list = r.list; sup.cats = r.cats; sup.open = true;
  renderSuppliers();
}
function supCard(s, reason) {
  const img = (s.images || []).slice(-1)[0];
  return `<div class="sup-card" data-id="${esc(s.id)}">
    ${img ? `<img src="${fileUrl(img.file)}" data-zoom="${esc(img.file)}" alt="" />` : '<div class="sup-noimg">📇</div>'}
    <div class="sup-info"><b>${esc(s.name)}</b> <span class="chip">${esc(s.category)}</span>${s.images?.length > 1 ? ` <span class="muted">· ${s.images.length} صور</span>` : ''}
      <div class="sup-stars">${[1, 2, 3, 4, 5].map((n) => `<span data-star="${n}" class="${n <= (s.rating || 0) ? 'on' : ''}">★</span>`).join('')}</div>
      ${reason ? `<div class="sup-why">💡 ${esc(reason)}</div>` : ''}
      ${s.products?.length ? `<div>🛒 ${esc(s.products.slice(0, 8).join('، '))}</div>` : ''}
      ${s.summary ? `<div class="muted">${esc(s.summary)}</div>` : ''}
      ${s.location ? `<div>📍 ${esc(s.location)}</div>` : ''}
      ${s.phones?.length ? `<div>📞 ${esc(s.phones.join(' / '))}</div>` : ''}
      ${s.notes ? `<div>📝 ${esc(s.notes)}</div>` : ''}
      <div class="btns"><button class="btn ghost small" data-act="edit">✏️ تعديل</button><button class="btn ghost small" data-act="photo">📷 صورة</button></div>
    </div></div>`;
}
function renderSuppliers() {
  const counts = {};
  for (const s of sup.list) counts[s.category] = (counts[s.category] || 0) + 1;
  const shown = sup.results
    ? sup.results.map((x) => supCard(x.s, x.reason)).join('')
    : sup.list.filter((s) => !sup.cat || s.category === sup.cat).slice().reverse().map((s) => supCard(s)).join('');
  openModal(`<h2>📇 كتالوج الموردين <span class="muted">(${sup.list.length})</span></h2>
    <p class="hint">ابعت صورة بوست أو إعلان مورد، وبوسي هتقراها وتعمله كارت. ومن تليجرام: ابعت الصورة لبوسي واكتب في الكابشن <b>#مورد</b>، وللبحث اكتب: <b>#مورد حد بيبيع معادن</b>.</p>
    <div class="btns"><button class="btn" id="supAdd">➕ ضيف صور موردين</button>
      <input id="supQ" placeholder="بتدور على إيه؟ مثلًا: عايز حد بيبيع معادن" style="flex:1" />
      <button class="btn ghost small" id="supMic">🎤 اتكلم</button><button class="btn small" id="supFind">🔎 دوّر</button></div>
    <div id="supMsg"></div>
    ${sup.results ? `<p class="hint">🔎 نتيجة البحث${sup.note ? `: ${esc(sup.note)}` : ''} <button class="btn ghost small" id="supClear">✖ رجوع للكتالوج</button></p>` : `<div class="sup-cats"><button class="chip ${!sup.cat ? 'on' : ''}" data-cat="">الكل</button>${Object.entries(counts).map(([c, n]) => `<button class="chip ${sup.cat === c ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)} (${n})</button>`).join('')}</div>`}
    <div class="sup-grid">${shown || '<p class="muted">لسه مفيش موردين هنا. دوس "➕ ضيف صور موردين".</p>'}</div>`);
  const msg = (t, err) => { const b = $('#supMsg'); if (b) b.innerHTML = t ? `<p class="msg ${err ? 'err' : ''}">${esc(t).replace(/\n/g, '<br>')}</p>` : ''; };
  $('#supAdd').addEventListener('click', async () => {
    const files = await office.supPickImages();
    if (!files.length) return;
    const note = $('#supQ').value.trim();
    const out = [];
    for (const [i, f] of files.entries()) {
      msg(`⏳ بوسي بتقرا الصورة ${i + 1} من ${files.length}...`);
      const r = await office.supAddImage({ path: f, caption: `#مورد ${note}` });
      out.push(r.text);
    }
    const r = await office.supList(); sup.list = r.list; sup.results = null;
    renderSuppliers(); msg(out.join('\n\n'));
  });
  const find = async () => {
    const q = $('#supQ').value.trim();
    if (!q) return;
    msg('⏳ بوسي بتدوّر في الكتالوج...');
    const r = await office.supSearch(q);
    if (!r.ok && !r.results?.length) { msg(r.error || 'مفيش نتايج', true); return; }
    sup.results = r.results; sup.note = r.note || (r.results.length ? '' : 'مفيش مورد مناسب'); renderSuppliers();
    $('#supQ').value = q;
  };
  $('#supFind').addEventListener('click', find);
  $('#supQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') find(); });
  $('#supMic').addEventListener('click', () => toggleMic($('#supMic'), $('#supQ')));
  $('#supClear')?.addEventListener('click', () => { sup.results = null; renderSuppliers(); });
  document.querySelectorAll('.sup-cats [data-cat]').forEach((b) => b.addEventListener('click', () => { sup.cat = b.dataset.cat; renderSuppliers(); }));
  document.querySelectorAll('.sup-card').forEach((card) => {
    const id = card.dataset.id;
    const s = sup.list.find((x) => x.id === id) || sup.results?.find((x) => x.s.id === id)?.s;
    card.querySelector('[data-zoom]')?.addEventListener('click', (e) => office.supOpen(e.target.dataset.zoom));
    card.querySelectorAll('[data-star]').forEach((st) => st.addEventListener('click', async () => {
      const n = Number(st.dataset.star);
      const u = await office.supUpdate({ id, patch: { rating: n === s.rating ? 0 : n } });
      if (u) { Object.assign(s, u); renderSuppliers(); }
    }));
    card.querySelector('[data-act="photo"]').addEventListener('click', async () => {
      const files = await office.supPickImages();
      for (const f of files) { const u = await office.supAddPhoto({ id, path: f }); if (u) Object.assign(s, u); }
      renderSuppliers();
    });
    card.querySelector('[data-act="edit"]').addEventListener('click', () => openSupEditor(s));
  });
}
function openSupEditor(s) {
  const list = (a) => esc((a || []).join('، '));
  openModal(`<h2>✏️ ${esc(s.name)}</h2>
    <label class="field"><span>الاسم</span><input id="seName" value="${esc(s.name)}" /></label>
    <label class="field"><span>التصنيف</span><select id="seCat">${sup.cats.map((c) => `<option ${c === s.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    <label class="field"><span>بيبيع إيه (افصل بـ ،)</span><input id="seProd" value="${list(s.products)}" /></label>
    <label class="field"><span>المكان</span><input id="seLoc" value="${esc(s.location || '')}" /></label>
    <label class="field"><span>التليفونات (افصل بـ ،)</span><input id="sePh" value="${list(s.phones)}" /></label>
    <label class="field"><span>لينكات</span><input id="seLinks" value="${list(s.links)}" /></label>
    <label class="field"><span>كلمات بحث</span><input id="seTags" value="${list(s.tags)}" /></label>
    <label class="field"><span>ملاحظاتك (أسعاره، تعاملنا معاه، إلخ)</span><textarea id="seNotes" rows="3">${esc(s.notes || '')}</textarea></label>
    <div class="btns"><button class="btn" id="seSave">💾 حفظ</button><button class="btn ghost" id="seBack">رجوع</button><button class="btn ghost" id="seDel">🗑️ امسح المورد</button></div>`);
  const arr = (v) => v.split(/[،,\n]/).map((x) => x.trim()).filter(Boolean);
  $('#seBack').addEventListener('click', () => renderSuppliers());
  $('#seSave').addEventListener('click', async () => {
    const u = await office.supUpdate({ id: s.id, patch: { name: $('#seName').value, category: $('#seCat').value, products: arr($('#seProd').value), location: $('#seLoc').value, phones: arr($('#sePh').value), links: arr($('#seLinks').value), tags: arr($('#seTags').value), notes: $('#seNotes').value } });
    if (u) Object.assign(s, u);
    const r = await office.supList(); sup.list = r.list; renderSuppliers();
  });
  $('#seDel').addEventListener('click', async () => {
    if (!$('#seDel').dataset.sure) { $('#seDel').dataset.sure = '1'; $('#seDel').textContent = '⚠️ متأكد؟ دوس تاني'; return; }
    await office.supDelete(s.id);
    const r = await office.supList(); sup.list = r.list; sup.results = sup.results?.filter((x) => x.s.id !== s.id) || null; renderSuppliers();
  });
}

function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; sup.open = false; }

// ===== الشريط العلوي والتيكر =====
function renderTop() {
  const now = new Date();
  $('#clock').textContent = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const open = isOpen();
  const st = $('#openState');
  st.textContent = open ? 'المكتب شغال' : 'المكتب مقفول';
  st.className = `pill ${open ? 'open' : 'closed'}`;
  $('#stage').classList.toggle('closed', !open);
  const cap = S.settings.dailyCapUsd || 1;
  const sub = S.settings.engine !== 'api';
  $('#spendText').textContent = sub ? 'اشتراك Claude' : `${S.spentToday.toFixed(2)}$ / ${S.settings.dailyCapUsd}$`;
  $('.meter').hidden = sub;
  $('#spendBar').style.width = `${Math.min(100, (S.spentToday / cap) * 100)}%`;
  const review = S.tasks.filter((t) => t.status === 'review').length;
  $('#reviewCount').hidden = review === 0;
  $('#reviewCount').textContent = review;
  $('#keyBanner').hidden = sub ? !!S.settings.cliFound : S.settings.hasKey;
  $('#keyBanner .msg-text').textContent = sub ? 'مش لاقي Claude Code على الجهاز، فالموظفين هيردوا بكلام جاهز بس. افتح الإعدادات وسطّبه بضغطة.' : 'مفيش مفتاح API لسه، فالموظفين هيردوا بكلام جاهز بس.';
}

const tickerItems = [];
function tick(charId, text) {
  const c = byId(charId);
  tickerItems.unshift(`<span><b>${esc(c?.name || '')}</b> ${esc(text)}</span>`);
  tickerItems.length = Math.min(tickerItems.length, 8);
  $('#ticker').innerHTML = tickerItems.join('');
}

// ===== الجو العام (متبرمج، من غير API) =====
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function ambientLoop() {
  const delay = 60000 + Math.random() * 90000;
  setTimeout(() => {
    if (isOpen()) {
      const roll = Math.random();
      if (roll < 0.25) faridaRound();
      else if (roll < 0.4) ambientTalk();
      else {
        const amb = S.characters.filter((c) => !c.real && c.lines?.length && !tokenEl(c.id)?.classList.contains('away'));
        if (amb.length) {
          const c = pick(amb);
          const line = pick(c.lines);
          say(c.id, line, 9000);
          tick(c.id, line);
        }
      }
    }
    ambientLoop();
  bustleLoop();
  }, delay);
}

// فريدة بتلف بمشروب على حد من الفريق وترجع مكانها
function faridaRound() {
  if (faridaBusy || tokenEl('farida')?.classList.contains('away')) return;
  const target = pick(S.characters.filter((c) => c.id !== 'farida' && !tokenEl(c.id)?.classList.contains('away')));
  if (target) serveDrink(pick(DRINKS.slice(0, 7)), target.id, false);
}

// واحد يقوم يروح لزميله يدردش شوية ويرجع مكانه
function ambientTalk() {
  const free = S.characters.filter((c) => !tokenEl(c.id)?.classList.contains('away') && !talking.has(c.id) && !busy.has(c.id) && !(c.id === 'farida' && faridaBusy));
  if (free.length < 2) return;
  const a = pick(free.filter((c) => !c.real) .length ? free.filter((c) => !c.real) : free);
  const b = pick(free.filter((c) => c.id !== a.id));
  moveTo(a.id, is3D() ? besideOf(b, posOf(b).x > 0 ? -1 : 1) : { x: b.pos.x + (b.pos.x > 50 ? -4 : 4), y: b.pos.y + 1 });
  setTimeout(() => talk(a.id, b.id, `إنت قمت رحت لـ${b.name} عند مكانه في المكتب. افتح معاه دردشة قصيرة.`, () => setTimeout(() => goHome(a.id), 1500)), 2700);
}

// ===== خلية النحل: حركة خفيفة طول الوقت (CSS بس، من غير API ولا تقل على الجهاز) =====
const BUSTLE = {
  up: [{ x: 60, y: 31, e: '📐', l: 'بيبص على الرسومات' }, { x: 47, y: 36, e: '📁', l: 'بيدور على ملف' }, { x: 29, y: 44, e: '💬', l: 'بيسأل بوسي' }, { x: 40, y: 40, e: '📋', l: 'بيراجع ورق' }],
  down: [{ x: 56, y: 57, e: '☕', l: 'بيعمل قهوة' }, { x: 72, y: 62, e: '🖨️', l: 'بيطبع' }, { x: 50, y: 74, e: '🏓', l: 'بيلعب بينج بونج' }, { x: 90, y: 68, e: '📞', l: 'في مكالمة برا' }, { x: 62, y: 66, e: '💧', l: 'بيشرب مية' }, { x: 36, y: 80, e: '📦', l: 'بيستلم خامات' }],
};
const DOOR = { x: 44, y: 99 };
const out = new Set(); // اللي سايبين مكانهم دلوقتي
const floorOf = (c) => (c.pos.y < 50 && c.pos.x < 72 ? 'up' : 'down');
function actBadge(id, emoji) {
  const el = tokenEl(id);
  if (!el) return;
  let b = el.querySelector('.act');
  if (!emoji) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'act'; el.appendChild(b); }
  b.textContent = emoji;
}
function freeForBustle(c) {
  const el = tokenEl(c.id);
  return el && !el.classList.contains('away') && !el.classList.contains('dragging') && !out.has(c.id) && !talking.has(c.id) && !busy.has(c.id)
    && !(c.id === 'farida' && faridaBusy) && c.id !== selected && !(S.tasks || []).some((t) => t.charId === c.id && t.status === 'running');
}
function bustleStep() {
  if (is3D() || !isOpen() || document.hidden || !S) return;
  if (out.size >= 3) return;
  const free = S.characters.filter(freeForBustle);
  if (!free.length) return;
  const c = pick(free);
  const roll = Math.random();
  const back = (ms) => setTimeout(() => { actBadge(c.id, ''); goHome(c.id); setTimeout(() => out.delete(c.id), 2600); }, ms);
  out.add(c.id);
  // حد يخرج من الباب ويرجع بعد شوية (الجو العام بس)
  if (!c.real && floorOf(c) === 'down' && c.id !== 'batman' && roll < 0.15) {
    moveTo(c.id, DOOR);
    tick(c.id, pick(['نزل يجيب حاجة', 'خرج يقابل مورد', 'راح البنك', 'خرج يشم هوا']));
    const el = tokenEl(c.id);
    setTimeout(() => el?.classList.add('stepped-out'), 2600);
    setTimeout(() => { el?.classList.remove('stepped-out'); back(400); tick(c.id, 'رجع المكتب'); }, 60000 + Math.random() * 90000);
    return;
  }
  // يروح لزميل على نفس الدور
  if (roll < 0.4) {
    const mates = S.characters.filter((x) => x.id !== c.id && floorOf(x) === floorOf(c) && !tokenEl(x.id)?.classList.contains('away') && !out.has(x.id));
    if (mates.length) {
      const m = pick(mates);
      moveTo(c.id, { x: m.pos.x + (m.pos.x > 50 ? -4 : 4), y: m.pos.y + 1.2 });
      setTimeout(() => actBadge(c.id, pick(['💬', '📄', '👀', '🤝'])), 2600);
      back(7000 + Math.random() * 9000);
      return;
    }
  }
  const spot = pick(BUSTLE[floorOf(c)]);
  moveTo(c.id, { x: spot.x + (Math.random() * 4 - 2), y: spot.y + (Math.random() * 2 - 1) });
  setTimeout(() => actBadge(c.id, spot.e), 2600);
  if (Math.random() < 0.3) tick(c.id, spot.l);
  back(6000 + Math.random() * 12000);
}
function bustleLoop() {
  setTimeout(() => { try { bustleStep(); } catch { /* ignore */ } bustleLoop(); }, 6000 + Math.random() * 8000);
}

let lastHour = null;
function hourly() {
  const h = new Date().getHours();
  if (h === lastHour) return;
  const prev = lastHour;
  lastHour = h;
  const away = !isOpen();
  for (const c of S.characters) if (!c.real) tokenEl(c.id)?.classList.toggle('away', away);
  if (prev !== null && h === S.settings.workEnd) {
    const f = byId('farida');
    say('farida', f.endOfDay, 12000);
    tick('farida', f.endOfDay);
  }
}

// ===== تحميل وأحداث =====
// ===== لوحة الشغل: محتاج موافقتك / شغال / خلص =====
let boardOpen = true;
try { boardOpen = localStorage.getItem('boardOpen') !== '0'; } catch { /* ignore */ }
function renderBoard() {
  const el = $('#board');
  if (!el || !S) return;
  el.hidden = !boardOpen;
  $('#btnHome')?.classList.toggle('on', boardOpen);
  if (!boardOpen) return;
  const tasks = S.tasks || [];
  const ago = (t) => new Date(t).toLocaleString('ar-EG', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const who = (id) => byId(id)?.name || id;
  const review = tasks.filter((t) => t.status === 'review' || t.status === 'error').sort((a, b) => b.updatedAt - a.updatedAt);
  const outbox = (S.outbox || []).filter((o) => ['pending', 'sending', 'error'].includes(o.status)).sort((a, b) => (a.sendAt || a.at) - (b.sendAt || b.at));
  const sched = (S.outbox || []).filter((o) => o.status === 'scheduled').sort((a, b) => a.sendAt - b.sendAt);
  const hm = (t) => new Date(t).toLocaleString('ar-EG', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const proposed = (S.events || []).filter((e) => e.status === 'proposed' && e.at > Date.now() - 864e5);
  const collects = (S.collects || []).filter((c) => c.status === 'ask');
  const todayEv = (S.events || []).filter((e) => e.status === 'ok' && dayKey(e.at) === dayKey(Date.now()));
  const running = tasks.filter((t) => t.status === 'running');
  const busyOnly = [...busy.entries()].filter(([id]) => !running.some((t) => t.charId === id));
  const dayAgo = Date.now() - 3 * 864e5;
  const done = [
    ...tasks.filter((t) => t.status === 'approved' && t.updatedAt > dayAgo).map((t) => ({ at: t.updatedAt, html: `<b>${esc(who(t.charId))}</b>: ${esc(t.title)}`, task: t.id })),
    ...(S.approvals || []).filter((a) => a.at > dayAgo).map((a) => ({ at: a.at, html: `${a.kind === 'post' ? '📣 بوست' : '✅'} <b>${esc(who(a.charId))}</b>: ${esc(String(a.text).replace(/[*#>`_]/g, '').split('\n').find((x) => x.trim()) || '').slice(0, 70)}`, ap: a.id })),
  ].sort((a, b) => b.at - a.at).slice(0, 15);
  el.innerHTML = `
    <div class="bh"><b>🏠 لوحة الشغل</b><button class="x" id="boardX" title="اقفل اللوحة">✕</button></div>
    ${todayEv.length ? `<section class="bs today"><h4>📅 النهارده <span>${todayEv.length}</span></h4>${todayEv.map((e) => `<div class="bi" data-cal="1"><div>${new Date(e.at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })} · ${esc(e.title)}</div></div>`).join('')}</section>` : ''}
    <section class="bs need"><h4>🔔 محتاج موافقتك <span>${review.length + outbox.length + proposed.length + collects.length}</span></h4>
      ${collects.map((c) => `<div class="bi col" data-col="${c.id}"><div>💰 <b>محمود</b>: ${esc(c.client || c.name)} عليه <b>${egp(c.amount)}</b>. أبعتله تذكير على الواتساب؟</div>
        <small>${esc(c.reason)}${c.name && c.client ? ` · ${esc(c.name)}` : ''}</small>
        <input class="col-to" value="${esc(c.phone || c.client || '')}" placeholder="اسم الشات في الواتساب أو الرقم" />
        <div class="ba"><button data-c="yes">✍️ أيوه جهّز الرسالة</button><button data-c="no">لأ</button></div></div>`).join('')}
      ${proposed.map((e) => `<div class="bi" data-pev="${e.id}"><div>📅 <b>${esc(who(e.by))}</b> اقترح: ${esc(e.title)}</div><small>${new Date(e.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small><div class="ba"><button data-pe="ok">✅ موافق</button><button data-pe="no">رفض</button></div></div>`).join('')}
      ${outbox.map((o) => `<div class="bi wa" data-wa="${o.id}"><div>📱 <b>${esc(who(o.charId))}</b> جهّز رسالة لـ <b>${esc(o.chat || o.phone)}</b></div>
        ${o.why ? `<small>${esc(o.why)}</small>` : ''}${o.sendAt && o.sendAt > Date.now() ? `<small>⏰ هتتبعت ${hm(o.sendAt)} بعد موافقتك</small>` : ''}${o.files?.length ? `<small>📷 معاها ${o.files.length} صورة</small>` : ''}<textarea rows="3">${esc(o.text)}</textarea>
        ${o.status === 'error' ? `<small class="err">⚠️ ${esc(o.error || '')}</small>` : ''}
        <div class="ba">${o.status === 'sending' ? '<small>بيتبعت...</small>' : `<button data-w="send">${o.sendAt && o.sendAt > Date.now() ? '✅ موافق' : '📤 ابعت'}</button><button data-w="reject">إلغاء</button>`}</div></div>`).join('')}
      ${review.map((t) => `<div class="bi" data-task="${t.id}"><div><b>${esc(who(t.charId))}</b>: ${esc(t.title)}</div>
        <small>${t.status === 'error' ? '⚠️ اتعطل' : 'خلّص ومستني رأيك'} · ${ago(t.updatedAt)}</small>
        <div class="ba">${t.status === 'review' ? '<button data-b="approve">✅ موافق</button><button data-b="open">شوف</button>' : '<button data-b="retry">إعادة</button>'}</div></div>`).join('') || (outbox.length || proposed.length || collects.length ? '' : '<div class="be">مفيش حاجة مستنياك 👌</div>')}
    </section>
    ${sched.length ? `<section class="bs today"><h4>⏰ رسايل متجدولة <span>${sched.length}</span></h4>${sched.map((o) => `<div class="bi" data-wsch="${o.id}"><div>📱 ${esc(who(o.charId))} ← <b>${esc(o.chat || o.phone)}</b> · ${hm(o.sendAt)}</div><small>${esc(o.text.slice(0, 90))}</small><div class="ba"><button data-ws="now">ابعت دلوقتي</button><button data-ws="cancel">إلغاء</button></div></div>`).join('')}</section>` : ''}
    <section class="bs run"><h4>⏳ شغال دلوقتي <span>${running.length + busyOnly.length}</span></h4>
      ${running.map((t) => `<div class="bi" data-task="${t.id}"><div><b>${esc(who(t.charId))}</b>: ${esc(t.title)}</div><small>بدأ ${ago(t.createdAt)}</small></div>`).join('')}
      ${busyOnly.map(([id, label]) => `<div class="bi" data-char="${id}"><div><b>${esc(who(id))}</b>: ${esc(label)}</div></div>`).join('')}
      ${running.length + busyOnly.length ? '' : '<div class="be">محدش شغال على حاجة دلوقتي.</div>'}
    </section>
    <section class="bs done"><h4>✅ خلص (آخر ٣ أيام) <span>${done.length}</span></h4>
      ${done.map((d) => `<div class="bi"${d.task ? ` data-task="${d.task}"` : ''}><div>${d.html}</div><small>${ago(d.at)}</small></div>`).join('') || '<div class="be">لسه.</div>'}
    </section>
    <div class="bhint">في أي شات: <b>#تاسك</b> تنزّل تاسك، <b>#ابروف</b> موافقة، <b>#بوست</b> بوست اتوافق عليه.</div>`;
  $('#boardX').onclick = () => toggleBoard(false);
  el.querySelectorAll('.bi[data-task]').forEach((bi) => {
    const id = bi.dataset.task;
    bi.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (b.dataset.b === 'approve') { await office.approveTask(id); await reload(); toast('✅ اتوافق'); }
      if (b.dataset.b === 'retry') { await office.retryTask(id); await reload(); }
      if (b.dataset.b === 'open') { taskFilter = 'review'; openTasksModal(); }
    }));
    bi.addEventListener('click', () => { const t = (S.tasks || []).find((x) => x.id === id); taskFilter = t?.status || 'all'; openTasksModal(); });
  });
  el.querySelectorAll('.bi[data-pev]').forEach((bi) => bi.querySelectorAll('[data-pe]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    await office.updateEvent({ id: bi.dataset.pev, status: b.dataset.pe === 'ok' ? 'ok' : 'rejected' }); await reload();
  })));
  el.querySelectorAll('.bi[data-col]').forEach((bi) => bi.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', async () => {
    const r = await office.collectAnswer({ id: bi.dataset.col, yes: b.dataset.c === 'yes', chat: bi.querySelector('.col-to').value });
    if (r.error) { toast(r.error, 5000); return; }
    await reload(); if (b.dataset.c === 'yes') toast('محمود جهّز الرسالة، راجعها ودوس ابعت 📤');
  })));
  el.querySelectorAll('.bi[data-cal]').forEach((bi) => bi.addEventListener('click', () => openCalendar()));
  el.querySelectorAll('.bi[data-wsch]').forEach((bi) => bi.querySelectorAll('[data-ws]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.ws === 'cancel') await office.rejectOutbox(bi.dataset.wsch);
    else { toast('بيتبعت...'); const r = await office.outboxNow(bi.dataset.wsch); toast(r.ok ? '✅ اتبعتت' : `ما اتبعتتش: ${r.error}`, 6000); }
    await reload();
  })));
  el.querySelectorAll('.bi[data-wa]').forEach((bi) => {
    const id = bi.dataset.wa;
    bi.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.w === 'reject') { await office.rejectOutbox(id); await reload(); return; }
      b.disabled = true; b.textContent = 'بيتبعت...';
      const r = await office.sendOutbox({ id, text: bi.querySelector('textarea').value });
      toast(r.scheduled ? `✅ تمام، هتتبعت لوحدها ${new Date(r.scheduled).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })}` : r.ok ? '✅ اتبعتت على الواتساب' : `ما اتبعتتش: ${r.error}`, 6000);
      await reload();
    }));
  });
  el.querySelectorAll('.bi[data-char]').forEach((bi) => bi.addEventListener('click', () => openChar(bi.dataset.char)));
}
function toggleBoard(v) {
  boardOpen = v ?? !boardOpen;
  try { localStorage.setItem('boardOpen', boardOpen ? '1' : '0'); } catch { /* ignore */ }
  renderBoard();
}

// ===== أوضة الاجتماعات =====
const MEET = { id: null, m: null, typing: new Set() };
const meetPortrait = (id) => `../assets/avatars/${id}-face.jpg`;
// أماكن الكراسي على صورة أوضة الاجتماعات (نسبة من العرض والطول)
const MEET_SEATS = [{ x: 35, y: 63, h: 34 }, { x: 46, y: 61, h: 32 }, { x: 55.5, y: 59.5, h: 30 }, { x: 21.5, y: 67, h: 36 }, { x: 66, y: 58, h: 29 }, { x: 80, y: 56.5, h: 27 }, { x: 91, y: 66, h: 34 }, { x: 10, y: 72, h: 38 }];
async function openMeetingRoom() {
  const el = $('#meeting');
  el.hidden = false;
  if (MEET.id) { const m = await office.meetingGet(MEET.id); if (m && m.status === 'open') { MEET.m = m; renderMeeting(); return; } }
  MEET.id = null; MEET.m = null;
  const pre = MEET.preset; MEET.preset = null;
  const past = (await office.meetingList()).slice().reverse();
  const people = S.characters;
  const pastHtml = past.map((m) => `<button class="mt-pm" data-mid="${m.id}"><div class="mt-pm-h">${m.kind === 'one' ? '🤝 ون تو ون' : '👥 اجتماع الفريق'} · <b>${esc(m.topic || 'من غير موضوع')}</b>${m.status === 'open' ? ' <span class="live">شغال دلوقتي</span>' : ''}</div>
      <small>${new Date(m.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${m.members.map((x) => esc(byId(x)?.name || x)).join('، ')} · ${m.lines} رسالة</small>
      ${m.minutes?.summary ? `<div class="mt-pm-sum">📝 ${esc(m.minutes.summary)}${m.minutes.tasks?.length ? ` · ${m.minutes.tasks.length} تاسك` : ''}</div>` : ''}</button>`).join('');
  el.innerHTML = `<div class="mt-setup">
    <button class="mt-x" id="mtClose">✕</button>
    <h2>🪑 أوضة الاجتماعات</h2>
    <div id="mtPast" ${pre ? 'hidden' : ''}>
      <div class="mt-bar"><b>الاجتماعات اللي فاتت</b><span class="sp"></span><button class="btn primary" id="mtNew">➕ اجتماع جديد</button></div>
      ${past.length ? `<div class="mt-past">${pastHtml}</div>` : '<div class="mt-empty">لسه ما عملناش اجتماعات. دوس "اجتماع جديد".</div>'}
    </div>
    <div id="mtForm" ${pre ? '' : 'hidden'}>
    ${past.length ? '<button class="btn ghost small" id="mtBackList">→ الاجتماعات اللي فاتت</button>' : ''}
    <div class="mt-kinds"><label><input type="radio" name="mk" value="team" ${pre?.kind === 'one' ? '' : 'checked'}> 👥 اجتماع الفريق</label><label><input type="radio" name="mk" value="one" ${pre?.kind === 'one' ? 'checked' : ''}> 🤝 ون تو ون</label></div>
    <div class="mt-people" id="mtPeople">${people.map((c) => `<label class="mt-p ${c.real ? 'real' : ''}"><input type="checkbox" value="${c.id}" ${(pre?.members?.length ? pre.members : ['boussy', 'kiro', 'mohra', 'kareem']).includes(c.id) ? 'checked' : ''}><img src="${meetPortrait(c.id)}" alt=""><span>${esc(c.name)}</span><small>${esc(c.title.split('،')[0])}</small></label>`).join('')}</div>
    <label class="mt-topic">الموضوع<input id="mtTopic" value="${esc(pre?.topic || '')}" placeholder="مثلاً: خطة ماركتينج ديسمبر، أو متابعة مشروع نيو جيزة"></label>
    <button class="btn primary" id="mtGo">ابدأ الاجتماع</button>
    </div>
  </div>`;
  $('#mtNew')?.addEventListener('click', () => { $('#mtPast').hidden = true; $('#mtForm').hidden = false; });
  $('#mtBackList')?.addEventListener('click', () => { $('#mtPast').hidden = false; $('#mtForm').hidden = true; });
  const kindSel = () => el.querySelector('input[name="mk"]:checked').value;
  el.querySelectorAll('input[name="mk"]').forEach((r) => r.addEventListener('change', () => {
    if (kindSel() === 'one') { const boxes = [...el.querySelectorAll('#mtPeople input')]; boxes.forEach((b) => { b.checked = false; }); boxes.find((b) => b.value === 'kiro').checked = true; }
  }));
  el.querySelectorAll('#mtPeople input').forEach((b) => b.addEventListener('change', () => {
    if (kindSel() === 'one' && b.checked) el.querySelectorAll('#mtPeople input').forEach((o) => { if (o !== b) o.checked = false; });
  }));
  $('#mtClose').onclick = () => { el.hidden = true; };
  $('#mtGo').onclick = async () => {
    const members = [...el.querySelectorAll('#mtPeople input:checked')].map((b) => b.value);
    const r = await office.meetingStart({ kind: kindSel(), members, topic: $('#mtTopic').value });
    if (!r.ok) { toast(r.error); return; }
    MEET.id = r.meeting.id; MEET.m = r.meeting; MEET.typing.clear();
    renderMeeting();
  };
  el.querySelectorAll('[data-mid]').forEach((b) => b.addEventListener('click', async () => { MEET.id = b.dataset.mid; MEET.m = await office.meetingGet(MEET.id); renderMeeting(); }));
}
function meetLine(x) {
  if (x.who === 'system') return `<div class="mt-sys">${esc(x.text).replace(/\n/g, '<br/>')}</div>`;
  const me = x.who === 'islam';
  const c = byId(x.who);
  return `<div class="mt-line ${me ? 'me' : ''}">${me ? '' : `<img src="${meetPortrait(x.who)}" alt="">`}<div class="mt-say"><b>${me ? 'إسلام' : esc(c?.name || x.who)}</b>${me ? esc(x.text).replace(/\n/g, '<br/>') : md(x.text)}</div></div>`;
}
function renderMeeting() {
  const m = MEET.m; const el = $('#meeting');
  if (!m) return;
  const open = m.status === 'open';
  el.innerHTML = `<div class="mt-room">
    <header class="mt-head"><button class="mt-x" id="mtBack">✕</button>
      <div><b>${m.kind === 'one' ? '🤝 ون تو ون' : '👥 اجتماع الفريق'}</b>${m.topic ? ` · ${esc(m.topic)}` : ''}<small>${new Date(m.at).toLocaleString('ar-EG', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}</small></div>
      <span class="sp"></span>${open ? '<button class="btn" id="mtEnd">📝 إنهاء الاجتماع وكتابة المحضر</button>' : ''}</header>
    <div class="mt-stage">
      ${m.members.map((id, i) => { const st = MEET_SEATS[i % MEET_SEATS.length]; const last = [...m.log].reverse().find((x) => x.who === id); return `<div class="mt-seat ${MEET.typing.has(id) ? 'talking' : ''}" style="left:${st.x}%;top:${st.y}%;height:${st.h}%;z-index:${Math.round(st.y)}"><img src="../assets/people/${id}.png" alt=""><span class="nm">${esc(byId(id)?.name || id)}</span>${MEET.typing.has(id) ? '<span class="mt-bub">...</span>' : ''}</div>`; }).join('')}
    </div>
    <div class="mt-log" id="mtLog">${m.log.map(meetLine).join('')}${[...MEET.typing].map((w) => `<div class="mt-typing">${esc(byId(w)?.name || w)} بيتكلم...</div>`).join('')}</div>
    ${m.minutes ? minutesHtml(m) : ''}
    ${open ? `<div class="mt-compose"><div class="tags"><button data-h="#تاسك">#تاسك</button><button data-h="#ابروف">#ابروف</button><button data-h="#بوست">#بوست</button><span>اكتب اسم الشخص في السطر عشان التاسك تنزل عليه، وإلا هتنزل على آخر واحد اتكلم</span></div>
      <div class="row"><textarea id="mtIn" rows="2" placeholder="اتكلم في الاجتماع... (Enter للإرسال)"></textarea><button class="btn ghost" id="mtMic" title="اتكلم">🎤</button><button class="btn primary" id="mtSend">قول</button></div></div>` : ''}
  </div>`;
  const log = $('#mtLog'); log.scrollTop = log.scrollHeight;
  $('#mtBack').onclick = () => { el.hidden = true; if (m.status !== 'open') MEET.id = null; };
  $('#mtEnd')?.addEventListener('click', async () => {
    const b = $('#mtEnd'); b.disabled = true; b.textContent = 'بيكتبوا المحضر...';
    const r = await office.meetingEnd(m.id);
    MEET.m = r.meeting || m;
    if (!r.ok) toast(r.error || 'ما عرفوش يكتبوا المحضر', 6000);
    renderMeeting(); reload();
  });
  const input = $('#mtIn');
  if (input) {
    input.focus();
    const say = async () => {
      const t = input.value.trim(); if (!t) return;
      input.value = '';
      m.log.push({ who: 'islam', text: t, at: Date.now() });
      renderMeeting();
      const r = await office.meetingSay({ id: m.id, text: t });
      if (!r.ok && r.error) toast(r.error);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); say(); } });
    $('#mtSend').onclick = say;
    $('#mtMic').onclick = () => toggleMic($('#mtMic'), input);
    el.querySelectorAll('.mt-compose [data-h]').forEach((b) => b.addEventListener('click', () => { input.value = `${input.value.trim()} ${b.dataset.h}`.trim(); input.focus(); }));
  }
  el.querySelectorAll('[data-mtask]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    await office.meetingTask({ id: m.id, i: Number(b.dataset.mtask) });
    MEET.m = await office.meetingGet(m.id); renderMeeting(); toast('📋 نزلت التاسك');
  }));
  $('#mtAllTasks')?.addEventListener('click', async () => {
    for (const tk of m.minutes.tasks || []) if (!tk.taskId) await office.meetingTask({ id: m.id, i: tk.i });
    MEET.m = await office.meetingGet(m.id); renderMeeting(); toast('📋 نزلت كل التاسكات');
  });
}
function minutesHtml(m) {
  const mn = m.minutes;
  return `<div class="mt-minutes"><h3>📝 محضر الاجتماع <small>كتبته ${esc(byId(mn.writer)?.name || '')}</small></h3>
    <p>${esc(mn.summary || '')}</p>
    ${mn.decisions?.length ? `<h4>القرارات</h4><ul>${mn.decisions.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    ${mn.tasks?.length ? `<h4>التاسكات</h4>${mn.tasks.map((t) => `<div class="mt-task"><div><b>${esc(byId(t.to)?.name || t.to)}</b>: ${esc(t.title)}<small>${esc(t.details)}</small></div>${t.taskId ? '<span class="ok">✓ نزلت</span>' : `<button class="btn small" data-mtask="${t.i}">📌 نزّلها تاسك</button>`}</div>`).join('')}
      ${mn.tasks.some((t) => !t.taskId) ? '<button class="btn primary small" id="mtAllTasks">نزّل كل التاسكات</button>' : ''}` : ''}
    ${mn.open_questions?.length ? `<h4>أسئلة مفتوحة</h4><ul>${mn.open_questions.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}</div>`;
}

// ===== كالندر الشركة =====
const EVK = { meeting: '🪑 اجتماع', visit: '📍 معاينة', deadline: '⏰ تسليم', call: '📞 مكالمة', post: '📣 نشر', other: '📌 حاجة تانية' };
let calMonth = null;
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function openCalendar(selDay) {
  const now = new Date();
  calMonth = calMonth || new Date(now.getFullYear(), now.getMonth(), 1);
  const evs = (S.events || []).filter((e) => e.status !== 'rejected');
  const first = new Date(calMonth); const startDow = (first.getDay() + 1) % 7; // السبت أول الأسبوع
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push('<div class="cd empty"></div>');
  for (let d = 1; d <= days; d++) {
    const t = new Date(first.getFullYear(), first.getMonth(), d);
    const list = evs.filter((e) => dayKey(e.at) === dayKey(t));
    const isToday = dayKey(t) === dayKey(now);
    cells.push(`<div class="cd ${isToday ? 'today' : ''} ${selDay && dayKey(selDay) === dayKey(t) ? 'sel' : ''}" data-day="${t.getTime()}"><b>${d}</b>${list.slice(0, 3).map((e) => `<span class="ce ${e.kind} ${e.status}">${new Date(e.at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })} ${esc(e.title)}</span>`).join('')}${list.length > 3 ? `<span class="more">+${list.length - 3}</span>` : ''}</div>`);
  }
  const upcoming = evs.filter((e) => e.at > Date.now() - 3600e3).slice(0, 12);
  const sd = selDay ? new Date(selDay) : null;
  const pad = (n) => String(n).padStart(2, '0');
  const defDate = sd ? `${sd.getFullYear()}-${pad(sd.getMonth() + 1)}-${pad(sd.getDate())}` : `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  openModal(`<h2>📅 كالندر ابتكار</h2>
    <div class="cal-head"><button class="btn ghost small" id="cPrev">→</button><b>${first.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })}</b><button class="btn ghost small" id="cNext">←</button></div>
    <div class="cal-grid">${['سبت', 'حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة'].map((d) => `<div class="cdn">${d}</div>`).join('')}${cells.join('')}</div>
    <div class="card"><h4>➕ ميعاد جديد</h4>
      <div class="cal-form"><input id="eTitle" placeholder="العنوان، مثلاً: اجتماع ماركتينج، أو معاينة شقة أحمد"><select id="eKind">${Object.entries(EVK).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <input id="eDate" type="date" value="${defDate}"><input id="eTime" type="time" value="11:00"></div>
      <div class="cal-people" id="ePeople">${S.characters.map((c) => `<label><input type="checkbox" value="${c.id}">${esc(c.name)}</label>`).join('')}</div>
      <div class="btns"><span class="hint">الاجتماع بيفكّرك قبلها بنص ساعة، وفي ميعاده يفتحلك أوضة الاجتماعات بالحاضرين.</span><span class="spacer"></span><button class="btn primary" id="eAdd">حط في الكالندر</button></div></div>
    <h3>الجاي</h3>${upcoming.map((e) => `<div class="card ev" data-ev="${e.id}"><div><b>${EVK[e.kind] || ''}</b> ${esc(e.title)} ${e.status === 'proposed' ? '<span class="st review">مقترح</span>' : ''}<div class="meta">${new Date(e.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${e.members.length ? ` · ${e.members.map((x) => esc(byId(x)?.name || x)).join('، ')}` : ''}${e.by !== 'islam' ? ` · اقترحه ${esc(byId(e.by)?.name || e.by)}` : ''}</div>${e.notes ? `<div class="hint">${esc(e.notes)}</div>` : ''}</div>
      <div class="btns">${e.status === 'proposed' ? '<button class="btn ok small" data-e="ok">✅ موافق</button><button class="btn ghost small" data-e="no">رفض</button>' : ''}${e.kind === 'meeting' ? '<button class="btn small" data-e="meet">🪑 ابدأ الاجتماع</button>' : ''}<button class="btn ghost small" data-e="del">مسح</button></div></div>`).join('') || '<div class="empty">مفيش مواعيد جاية.</div>'}`);
  const body = $('#modalBody');
  $('#cPrev').onclick = () => { calMonth = new Date(first.getFullYear(), first.getMonth() - 1, 1); openCalendar(); };
  $('#cNext').onclick = () => { calMonth = new Date(first.getFullYear(), first.getMonth() + 1, 1); openCalendar(); };
  body.querySelectorAll('[data-day]').forEach((c) => c.addEventListener('click', () => openCalendar(Number(c.dataset.day))));
  $('#eAdd').onclick = async () => {
    const title = $('#eTitle').value.trim();
    if (!title) { toast('اكتب عنوان للميعاد'); return; }
    const at = `${$('#eDate').value}T${$('#eTime').value || '11:00'}`;
    const members = [...body.querySelectorAll('#ePeople input:checked')].map((b) => b.value);
    const r = await office.addEvent({ title, at, kind: $('#eKind').value, members, meetingKind: members.length === 1 ? 'one' : 'team' });
    if (!r.ok) { toast(r.error); return; }
    await reload(); openCalendar(new Date(r.ev.at).getTime()); toast('📅 اتحط في الكالندر');
  };
  body.querySelectorAll('[data-ev]').forEach((card) => card.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', async () => {
    const id = card.dataset.ev; const a = b.dataset.e;
    if (a === 'ok') await office.updateEvent({ id, status: 'ok' });
    if (a === 'no') await office.updateEvent({ id, status: 'rejected' });
    if (a === 'del') await office.removeEvent(id);
    if (a === 'meet') { const e = S.events.find((x) => x.id === id); closeModal(); startMeetingFromEvent(e); return; }
    await reload(); openCalendar();
  })));
}
function startMeetingFromEvent(e) {
  if (!e) return;
  MEET.preset = { kind: e.members.length === 1 ? 'one' : 'team', members: e.members.length ? e.members : ['boussy', 'kiro', 'mohra', 'kareem'], topic: e.title };
  MEET.id = null;
  openMeetingRoom();
}

async function reload() {
  S = await office.getState();
  // نحافظ على الشخصية المفتوحة
  renderTop();
  renderBoard();
}

async function init() {
  S = await office.getState();
  renderTokens();
  renderTop();
  renderBoard();
  for (const a of S.activity.slice(-6)) tick(a.charId, a.text);
  hourly();
  if (isOpen()) {
    setTimeout(() => {
      const b = byId('batman');
      const line = pick(b.greet);
      say('batman', line, 9000);
      tick('batman', line);
    }, 1200);
  }
  if (S.settings.engine !== 'api' && !S.settings.cliFound) setTimeout(() => { if ($('#modal').hidden) openSettings(); }, 1800);
  try {
    if (!localStorage.getItem('dragHint')) {
      setTimeout(() => toast('جديد: تقدر تسحب أي حد بالماوس وتنقله لأي مكتب، ولو قعدته جنب حد هيتكلموا. ودوس ☕ البار تطلب مشروب.', 9000), 2500);
      localStorage.setItem('dragHint', '1');
    }
  } catch { /* ignore */ }
  setInterval(() => { renderTop(); hourly(); }, 15000);
  ambientLoop();

  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  $('#btnTasks').addEventListener('click', openTasksModal);
  $('#btnHome').addEventListener('click', () => toggleBoard());
  office.on('approvals:changed', () => reload());
  office.on('outbox:changed', () => reload());
  $('#btnWa')?.addEventListener('click', () => office.waShow());
  $('#btnWaNew')?.addEventListener('click', () => openWaCompose());
  $('#btnSup')?.addEventListener('click', () => openSuppliers());
  office.on('suppliers:changed', async () => { if (!$('#modal').hidden && $('.sup-grid') && !sup.results) { const r = await office.supList(); sup.list = r.list; renderSuppliers(); } });
  $('#btnMeet').addEventListener('click', openMeetingRoom);
  $('#btnCal').addEventListener('click', () => openCalendar());
  office.on('events:changed', () => reload());
  office.on('event:due', ({ ev, soon }) => {
    if (soon) { say('simo', `يا باشمهندس، ${ev.title} بعد نص ساعة ⏰`, 12000); return; }
    if (ev.kind === 'meeting') { say('boussy', `يلا يا باشمهندس، الفريق مستني في أوضة الاجتماعات: ${ev.title} 🪑`, 15000); startMeetingFromEvent(ev); }
    else say('simo', `دلوقتي: ${ev.title}`, 12000);
  });
  office.on('meeting:msg', ({ id, msg }) => {
    if (MEET.id !== id || !MEET.m) return;
    if (msg.who !== 'islam') MEET.m.log.push(msg);
    if (!$('#meeting').hidden) renderMeeting();
    if (msg.who !== 'system' && msg.who !== 'islam') say(msg.who, msg.text.split('\n')[0].slice(0, 80), 6000);
  });
  office.on('meeting:typing', ({ id, who, on }) => {
    if (MEET.id !== id) return;
    if (on) MEET.typing.add(who); else MEET.typing.delete(who);
    if (!$('#meeting').hidden) renderMeeting();
  });
  $('#btnGroup').addEventListener('click', () => { $('#groupCount').hidden = true; $('#groupCount').textContent = '0'; openGroup(); });
  $('#btnReport').addEventListener('click', openReportModal);
  $('#btnFiles').addEventListener('click', openLibrary);
  office.on('followups:changed', async () => { await reload(); if (selected === 'mohra' && tab === 'wa') renderDrawer(); });
  office.on('collects:changed', async () => { await reload(); });
  office.on('projects:changed', async ({ id }) => {
    if ($('#modal').hidden || !$('#pExtras')) return;
    PS = await office.projectsState(); projectDetail(id);
  });
  office.on('quote:open', async ({ id }) => {
    QS = await office.quotesState();
    const q = QS.quotes.find((x) => x.id === id);
    if (q) { qEdit = JSON.parse(JSON.stringify(q)); quoteEditor('اتعمل من حسبة الكميات. راجع البنود والأسعار ودوس PDF.'); }
  });
  $('#btnBoq').addEventListener('click', () => office.boqOpenWindow());
  $('#btnUpdate').addEventListener('click', () => { if (UPD.state === 'ready') { toast('بيحدّث نفسه وهيفتح تاني لوحده...', 8000); office.updateInstall(); } });
  office.on('update:state', showUpdate);
  office.updateGet().then(showUpdate).catch(() => {});
  $('#btnProjects').addEventListener('click', () => openProjects());
  refreshFlags();
  renderDock(); setTimeout(refreshPc, 6000); setInterval(refreshPc, 90 * 1000);
  $('#dock').addEventListener('click', (e) => { const b = e.target.closest('[data-app]'); if (b) openPcApp(b.dataset.app); });
  setInterval(refreshFlags, 10 * 60 * 1000);
  $('#btnSettings').addEventListener('click', openSettings);
  $('#bannerSettings').addEventListener('click', openSettings);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else closeDrawer(); } });

  office.on('char:busy', ({ charId, busy: on, label }) => {
    if (on) { busy.set(charId, label || 'شغال'); say(charId, `✍️ ${label || 'شغال...'}`, 0, 'busy'); }
    else { busy.delete(charId); tokenEl(charId)?.querySelector('.bubble.busy')?.remove(); if (selected === charId) $('#msgs')?.querySelector('.typing')?.remove(); }
    refreshTokenStates();
    renderBoard();
    if (selected === charId && tab === 'chat' && on && !$('#msgs')?.querySelector('.typing')) addMsg('typing', `${byId(charId).name} بيكتب...`);
  });
  office.on('tasks:changed', async (t) => {
    await reload();
    if (t.status === 'review') { say(t.charId, `خلّصت "${t.title}" 🎉 مستني رأيك`, 10000); tick(t.charId, `خلّص "${t.title}"`); }
    if (t.status === 'running' && t.by === 'boussy') tick('boussy', `وزّعت "${t.title}" على ${byId(t.charId).name}`);
    if (selected && tab === 'tasks') renderDrawer();
    if (!$('#modal').hidden && $('#modalBody h2')?.textContent.includes('التاسكات')) openTasksModal();
  });
  office.on('rules:changed', async ({ charId }) => {
    await reload();
    toast(`${byId(charId).name} حفظ قاعدة جديدة في دليل الشغل 📌`);
    tick(charId, 'حفظ قاعدة جديدة في دليل الشغل 📌');
    if (selected === charId && tab === 'rules') renderDrawer();
  });
  office.on('group:typing', ({ charId, on }) => {
    if (on) groupTyping.add(charId); else groupTyping.delete(charId);
    renderGroupTyping();
  });
  office.on('group:msg', (m) => {
    say(m.who, m.text.split('\n')[0].slice(0, 90), 7000);
    tick(m.who, `في الجروب: ${m.text.split('\n')[0].slice(0, 60)}`);
    const box = $('#gmsgs');
    if (box && selected === GROUP) {
      box.querySelector('.msg.typing')?.remove();
      box.insertAdjacentHTML('beforeend', groupMsgHtml(m));
      renderGroupTyping();
      box.scrollTop = box.scrollHeight;
    } else {
      $('#groupCount').hidden = false;
      $('#groupCount').textContent = String(Number($('#groupCount').textContent || 0) + 1);
    }
  });
  office.on('live:event', onLiveEvent);
  office.on('moods:changed', () => { if (selected === 'sarah' && tab === 'mood') renderDrawer(); });
  office.on('cad:event', onCadEvent);
  office.on('chat:step', onChatStep);
  office.on('reviews:changed', () => { if (selected === 'kareem' && tab === 'review') renderDrawer(); });
  office.on('chat:delta', ({ reqId, text }) => deltaSinks.get(reqId)?.(text));
  office.on('library:changed', () => { if (libraryOpen()) openLibrary(); });
  office.on('report:new', async () => {
    await reload();
    say('boussy', 'التقرير اليومي جاهز يا باشمهندس 📋', 12000);
  });
}

init();
