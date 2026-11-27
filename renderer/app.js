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
const STATUS = { running: 'شغال عليه', review: 'مستني مراجعتك', approved: 'تمام ✅', error: 'اتعطل' };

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
    el.style.left = `${c.pos.x}%`;
    el.style.top = `${c.pos.y}%`;
    el.style.setProperty('--h', `${c.pos.h || 15}%`);
    el.style.zIndex = String(Math.round(c.pos.y));
    el.classList.toggle('near-right', c.pos.x > 78);
    el.classList.toggle('near-left', c.pos.x < 18);
    el.style.setProperty('--bob', `${(Math.random() * 3).toFixed(2)}s`);
    el.innerHTML = `
      <span class="shadow"></span>
      <img class="body" src="${person(c.id)}" alt="${esc(c.name)}" draggable="false" />
      <div class="tag"><span class="dot"></span>${esc(c.name)}</div>`;
    el.title = `${c.name} · ${c.title}`;
    el.addEventListener('click', () => openChar(c.id));
    box.appendChild(el);
  }
  refreshTokenStates();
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
  selected = null;
  $('#drawer').hidden = true;
  refreshTokenStates();
}

function renderDrawer() {
  if (selected === GROUP) { renderGroup(); return; }
  const c = byId(selected);
  if (!c) return;
  const tabs = c.real
    ? [['chat', 'الشات'], ['tasks', 'التاسكات'], ['rules', 'دليل الشغل'], ['control', 'المهارات والمزاج'], ['about', 'الشخصية']]
    : [['chat', 'الشات'], ['about', 'الشخصية']];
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
  ({ chat: paneChat, tasks: paneTasks, rules: paneRules, control: paneControl, about: paneAbout })[tab](c, $('#pane'));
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
  return `<div class="gmsg"><img src="${face(m.who)}" alt="" /><div class="msg char"><div class="who">${esc(c?.name || m.who)}</div>${md(m.text)}</div></div>`;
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
      <textarea id="chatInput" placeholder="اكتب لـ${esc(c.name)}... (Enter للإرسال، Shift+Enter لسطر جديد)"></textarea>
      <div class="row">
        <button class="btn ghost small" id="attach">📎 صورة أو PDF</button>
        <button class="btn ghost small mic" id="micBtn" title="دوس واتكلم، ودوس تاني لما تخلص">🎤 اتكلم</button>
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
  log.forEach((m) => addMsg(m.role, m.text, m.files));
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
  $('#attach')?.addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
  $('#clearChat').addEventListener('click', async () => { await office.clearChat(c.id); renderDrawer(); });
}

// ===== المايك: بتتكلم وهو بيكتب =====
const mic = { rec: null, chunks: [], stream: null, busy: false };
async function toggleMic(btn, input) {
  if (mic.busy) return;
  if (mic.rec && mic.rec.state === 'recording') { mic.rec.stop(); return; }
  try {
    mic.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch {
    toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
    return;
  }
  mic.chunks = [];
  mic.rec = new MediaRecorder(mic.stream);
  mic.rec.ondataavailable = (e) => { if (e.data.size) mic.chunks.push(e.data); };
  mic.rec.onstop = async () => {
    mic.stream.getTracks().forEach((t) => t.stop());
    mic.busy = true;
    btn.classList.remove('rec');
    btn.textContent = '⏳ بكتب كلامك...';
    try {
      const buf = await new Blob(mic.chunks, { type: mic.rec.mimeType }).arrayBuffer();
      const ctx = new AudioContext({ sampleRate: 16000 });
      const decoded = await ctx.decodeAudioData(buf);
      const audio = decoded.getChannelData(0).slice();
      ctx.close();
      const r = await office.transcribe(audio);
      if (r.ok && r.text) {
        input.value = (input.value ? `${input.value.trimEnd()} ` : '') + r.text;
        input.focus();
      } else {
        toast(r.error || 'ما سمعتش حاجة، جرب تاني.', 6000);
      }
    } catch (err) {
      toast(`حصلت مشكلة في التسجيل: ${err.message}`, 6000);
    } finally {
      mic.busy = false;
      btn.textContent = '🎤 اتكلم';
    }
  };
  mic.rec.start();
  btn.classList.add('rec');
  btn.textContent = '⏹️ بسمعك... دوس لما تخلص';
}

function renderChips() {
  const box = $('#chips');
  if (!box) return;
  box.innerHTML = pendingFiles.map((f, i) => `<span class="chip">📄 ${esc(f.name)} <button data-i="${i}">✕</button></span>`).join('');
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { pendingFiles.splice(Number(b.dataset.i), 1); renderChips(); }));
}

function addMsg(role, text, files) {
  const msgs = $('#msgs');
  if (!msgs) return null;
  msgs.querySelector('.empty')?.remove();
  const d = document.createElement('div');
  d.className = `msg ${role}`;
  d.innerHTML = (role === 'char' ? md(text) : esc(text).replace(/\n/g, '<br/>'))
    + (files?.length ? `<div class="files">📎 ${files.map((f) => esc(f.name)).join('، ')}</div>` : '');
  msgs.appendChild(d);
  msgs.scrollTop = msgs.scrollHeight;
  return d;
}

async function sendChat(c) {
  const input = $('#chatInput');
  const text = input.value.trim();
  if (!text && pendingFiles.length === 0) return;
  if (busy.has(c.id)) { toast(`${c.name} لسه بيرد على اللي قبلها`); return; }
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
    if (r.ok) { addMsg('char', r.reply); say(c.id, r.reply.split('\n')[0].slice(0, 90), 7000); }
    else addMsg('err', r.error);
  } else if (r.ok) {
    say(c.id, 'رديت عليك في الشات 💬', 6000);
  }
  if (!r.ok) toast(r.error, 6000);
}

// --- التاسكات ---
function taskCard(t, withOwner = false) {
  const c = byId(t.charId);
  const when = new Date(t.createdAt).toLocaleString('ar-EG', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return `
    <div class="card" data-task="${t.id}">
      <h4>${withOwner ? `${esc(c?.name)}: ` : ''}${esc(t.title)} <span class="st ${t.status}">${STATUS[t.status] || t.status}</span></h4>
      <div class="meta">${t.by === 'boussy' ? 'من بوسي' : 'منك'} · ${when}${t.files?.length ? ` · 📎 ${t.files.length}` : ''}${t.feedback?.length ? ` · ملاحظات: ${t.feedback.length}` : ''}</div>
      ${t.details ? `<div class="hint" style="margin-top:4px">${esc(t.details).replace(/\n/g, '<br/>')}</div>` : ''}
      ${t.status === 'error' ? `<div class="msg err" style="margin-top:6px">${esc(t.error || '')}</div>` : ''}
      ${t.result ? `<div class="result">${md(t.result)}</div>` : ''}
      <div class="btns">
        ${t.status === 'review' ? '<button class="btn ok small" data-act="approve">موافق ✅</button><button class="btn ghost small" data-act="feedback">عندي ملاحظات</button>' : ''}
        ${t.status === 'error' ? '<button class="btn ghost small" data-act="retry">إعادة</button>' : ''}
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

function paneTasks(c, pane) {
  const mine = S.tasks.filter((t) => t.charId === c.id).sort((a, b) => b.createdAt - a.createdAt);
  pane.innerHTML = `
    <div class="card">
      <label class="field"><span>تاسك جديد لـ${esc(c.name)}</span><input id="tTitle" placeholder="العنوان، مثلًا: راجع لوحة المطبخ ده" /></label>
      <label class="field"><span>التفاصيل والمطلوب بالظبط</span><textarea id="tDetails" rows="4"></textarea></label>
      <div class="chips" id="chips"></div>
      <div class="btns">
        <button class="btn ghost small" id="attach">📎 صورة أو PDF</button>
        <span class="spacer"></span>
        <button class="btn primary" id="tCreate">ابدأ التاسك</button>
      </div>
    </div>
    ${mine.length ? mine.map((t) => taskCard(t)).join('') : '<div class="empty">مفيش تاسكات لسه.</div>'}`;
  renderChips();
  $('#attach')?.addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
  $('#tCreate').addEventListener('click', async () => {
    const title = $('#tTitle').value.trim();
    if (!title) { toast('اكتب عنوان للتاسك'); return; }
    await office.createTask({ charId: c.id, title, details: $('#tDetails').value.trim(), files: pendingFiles });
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
      <div class="suggest" id="suggest">${(c.suggest || []).map((q) => `<button class="sq">${esc(q)}</button>`).join('')}</div>
      <div class="chips" id="chips"></div>
      <div class="btns"><button class="btn ghost small" id="attach">📎 صورة أو PDF</button><span class="spacer"></span><button class="btn primary" id="mCreate">ابدأ التاسك</button></div>
    </div>
    <div class="filters">
      ${[['review', 'مستني مراجعتك'], ['running', 'شغالين عليه'], ['approved', 'خلصان'], ['error', 'اتعطل'], ['all', 'الكل']].map(([k, l]) => `<button data-f="${k}" class="${k === taskFilter ? 'active' : ''}">${l} (${k === 'all' ? S.tasks.length : S.tasks.filter((t) => t.status === k).length})</button>`).join('')}
    </div>
    ${list.length ? list.map((t) => taskCard(t, true)).join('') : '<div class="empty">مفيش حاجة هنا.</div>'}`);
  pendingFiles = [];
  const body = $('#modalBody');
  body.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { taskFilter = b.dataset.f; openTasksModal(); }));
  $('#attach', body).addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
  $('#mCreate', body).addEventListener('click', async () => {
    const title = $('#mTitle').value.trim();
    if (!title) { toast('اكتب عنوان للتاسك'); return; }
    await office.createTask({ charId: $('#mTo').value, title, details: $('#mDetails').value.trim(), files: pendingFiles });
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
    <h2>🗂️ التقارير اليومية من بوسي</h2>
    <p class="hint">بوسي بتكتب التقرير لوحدها بعد الساعة ${S.settings.workEnd}. وتقدر تطلبه دلوقتي.</p>
    <div class="btns" style="margin-bottom:12px"><button class="btn primary" id="mkReport">اطلب التقرير دلوقتي</button></div>
    ${reports.length ? reports.map((r) => `<div class="card"><h4>${esc(r.date)}</h4><div class="report">${md(r.text)}</div></div>`).join('') : '<div class="empty">لسه مفيش تقارير.</div>'}`);
  $('#mkReport').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'بوسي بتكتب...';
    const r = await office.makeReport();
    if (!r.ok) toast(r.error, 6000);
    await reload(); openReportModal();
  });
}

// ===== الإعدادات =====
function openSettings() {
  const s = S.settings;
  openModal(`
    <h2>⚙️ الإعدادات <span class="hint">نسخة ${esc(S.version || '')}</span></h2>
    <div class="field"><span>الموظفين بيشتغلوا بـ Claude عن طريق</span>
      <label class="radio"><input type="radio" name="sEngine" value="subscription" ${s.engine !== 'api' ? 'checked' : ''} /> <b>اشتراك Claude بتاعك</b> (من غير تكلفة زيادة، عن طريق Claude Code متسطب على الجهاز)</label>
      <label class="radio"><input type="radio" name="sEngine" value="api" ${s.engine === 'api' ? 'checked' : ''} /> <b>مفتاح API</b> (بيتحاسب على قد الاستخدام، وفيه حد أقصى يومي)</label>
    </div>
    <div id="subBox" class="card" ${s.engine === 'api' ? 'hidden' : ''}>
      <div>${s.cliFound ? `لقيت Claude Code هنا ✅<br/><code dir="ltr">${esc(s.cliFound)}</code>` : '⚠️ مش لاقي Claude Code على الجهاز ده.'}</div>
      <p class="hint">مرة واحدة بس: سطّب Claude Code (افتح PowerShell والصق <code dir="ltr">irm https://claude.ai/install.ps1 | iex</code>)، وبعدين اكتب <code dir="ltr">claude</code> وسجّل دخول بحساب Claude بتاعك. بعد كده البرنامج بيستخدمه في الخلفية لوحده.</p>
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
    <label class="field" style="display:flex;gap:8px;align-items:center"><input id="sBrief" type="checkbox" ${s.morningBrief ? 'checked' : ''} style="width:auto" /><span style="margin:0">بوسي تقول صباح الخير في الجروب أول ما المكتب يفتح</span></label>
    <p class="hint">صرفت النهارده: ${S.spentToday.toFixed(3)}$ من ${s.dailyCapUsd}$.</p>
    <div class="btns">
      <button class="btn primary" id="sSave">حفظ</button>
      ${s.hasKey ? '<button class="btn ghost" id="sClear">مسح المفتاح</button>' : ''}
    </div>`);
  $('#sSave').addEventListener('click', async () => {
    S = await office.saveSettings({
      engine: document.querySelector('input[name="sEngine"]:checked')?.value,
      claudePath: $('#sCliPath').value,
      apiKey: $('#sKey').value, model: $('#sModel').value, dailyCapUsd: $('#sCap').value,
      workStart: $('#sStart').value, workEnd: $('#sEnd').value, autoStart: $('#sAuto').checked,
      notifications: $('#sNotif').checked, morningBrief: $('#sBrief').checked,
    });
    closeModal(); renderTop(); toast('اتحفظ ✅');
  });
  $('#sClear')?.addEventListener('click', async () => { S = await office.saveSettings({ clearKey: true }); openSettings(); renderTop(); });
  document.querySelectorAll('input[name="sEngine"]').forEach((r) => r.addEventListener('change', () => {
    const api = r.value === 'api' && r.checked;
    $('#apiBox').hidden = !api; $('#subBox').hidden = api;
  }));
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

function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; }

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
  $('#keyBanner .msg-text').textContent = sub ? 'مش لاقي Claude Code على الجهاز، فالموظفين هيردوا بكلام جاهز بس.' : 'مفيش مفتاح API لسه، فالموظفين هيردوا بكلام جاهز بس.';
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
  }, delay);
}

// فريدة بتلف بالقهوة على حد من الفريق وترجع مكانها
function faridaRound() {
  const f = byId('farida');
  const el = tokenEl('farida');
  if (!el || el.classList.contains('away')) return;
  const target = pick(S.characters.filter((c) => c.id !== 'farida'));
  el.style.left = `${target.pos.x - 3}%`;
  el.style.top = `${target.pos.y + 2}%`;
  setTimeout(() => {
    const line = target.id === 'kareem' ? 'قهوتك يا باشمهندس كريم، التالتة النهارده 😅☕' : `اتفضل يا ${target.name} ☕😊`;
    say('farida', line, 6000);
    tick('farida', `جابت قهوة لـ${target.name} ☕`);
    setTimeout(() => { el.style.left = `${f.pos.x}%`; el.style.top = `${f.pos.y}%`; }, 6500);
  }, 2600);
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
async function reload() {
  S = await office.getState();
  // نحافظ على الشخصية المفتوحة
  renderTop();
}

async function init() {
  S = await office.getState();
  renderTokens();
  renderTop();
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
  setInterval(() => { renderTop(); hourly(); }, 15000);
  ambientLoop();

  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  $('#btnTasks').addEventListener('click', openTasksModal);
  $('#btnGroup').addEventListener('click', () => { $('#groupCount').hidden = true; $('#groupCount').textContent = '0'; openGroup(); });
  $('#btnReport').addEventListener('click', openReportModal);
  $('#btnFiles').addEventListener('click', openLibrary);
  $('#btnSettings').addEventListener('click', openSettings);
  $('#bannerSettings').addEventListener('click', openSettings);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else closeDrawer(); } });

  office.on('char:busy', ({ charId, busy: on, label }) => {
    if (on) { busy.set(charId, label || 'شغال'); say(charId, `✍️ ${label || 'شغال...'}`, 0, 'busy'); }
    else { busy.delete(charId); tokenEl(charId)?.querySelector('.bubble.busy')?.remove(); }
    refreshTokenStates();
    if (selected === charId && tab === 'chat' && on) addMsg('typing', `${byId(charId).name} بيكتب...`);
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
  office.on('library:changed', () => { if (libraryOpen()) openLibrary(); });
  office.on('voice:progress', (p) => {
    const btn = $('#micBtn');
    if (p.status === 'download' && btn) btn.textContent = `⏳ بنزّل ملف الصوت (مرة واحدة بس، ${p.mb || ''} ميجا) ${p.progress}%`;
  });
  office.on('report:new', async () => {
    await reload();
    say('boussy', 'التقرير اليومي جاهز يا باشمهندس 📋', 12000);
  });
}

init();
