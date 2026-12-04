/* global office, S, $, esc, byId, face, toast, reload, closeDrawer, toggleMic, renderBoard */
// ===== الشاشة المقسومة: 📱 واتساب أو 📸 Meta Business Suite (ثلثين) + لوحة الموظف (ثلث) =====
// الصفحة نفسها (واتساب ويب / ميتا) بتترسم من البرنامج الأساسي فوق المستطيل .ws-slot بنفس الجلسة الدايمة.

const WS = { kind: null, focus: null, waWho: 'mohra', waTab: 'assist', chat: '', msgs: [], draft: '', busy: false, metaFilter: 'pending', ro: null, peekTimer: null };
const WS_TITLE = { wa: '📱 واتساب الشركة', meta: '📸 Meta Business Suite' };

function wsSlotBounds() {
  const r = $('#ws .ws-slot')?.getBoundingClientRect();
  return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
}
function wsPush() { const b = wsSlotBounds(); if (b && WS.kind) office.wsBounds(WS.kind, b); }
function wsCovered() { return !$('#modal').hidden || !$('#meeting').hidden; }

async function openWorkspace(kind = 'wa', focus = null) {
  if (kind !== 'wa' && kind !== 'meta') kind = 'wa';
  if (WS.kind && WS.kind !== kind) await office.wsDetach(WS.kind);
  WS.kind = kind; WS.focus = focus;
  closeDrawer();
  document.body.classList.add('ws-open');
  $('.stage-wrap').hidden = true;
  const el = $('#ws');
  el.hidden = false;
  el.className = `ws ws-${kind}`;
  el.innerHTML = `
    <div class="ws-main">
      <div class="ws-bar"><b>${WS_TITLE[kind]}</b>
        <span class="spacer"></span>
        <button class="btn small ghost" id="wsHome" title="الصفحة الرئيسية">🏠</button>
        <button class="btn small ghost" id="wsReload" title="تحديث الصفحة">🔄</button>
        <button class="btn small ghost" id="wsPop" title="افتحها في شباك لوحده">↗️</button>
        <button class="btn small" id="wsClose">⬅️ رجوع للمكتب</button></div>
      <div class="ws-slot"><div class="ws-loading">${kind === 'wa' ? 'بيفتح الواتساب... لو أول مرة اعمل سكان للـ QR من الموبايل.' : 'بيفتح Meta Business Suite... سجّل دخولك بنفسك أول مرة وهيفضل فاكرك.'}</div></div>
    </div>
    <aside class="ws-side" id="wsSide"></aside>`;
  $('#wsClose').onclick = closeWorkspace;
  $('#wsReload').onclick = () => office.wsReload(kind);
  $('#wsHome').onclick = () => office.wsHome(kind);
  $('#wsPop').onclick = async () => { await office.wsPopout(kind); closeWorkspace(true); };
  renderWsSide();
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  await office.wsAttach({ kind, bounds: wsSlotBounds() });
  if (wsCovered()) office.wsVisible(kind, false);
  WS.ro?.disconnect();
  WS.ro = new ResizeObserver(wsPush);
  WS.ro.observe($('#ws .ws-slot'));
  if (kind === 'wa') wsPeek();
  clearInterval(WS.peekTimer);
  WS.peekTimer = kind === 'wa' ? setInterval(() => { if (WS.kind === 'wa' && WS.waTab === 'assist' && !WS.busy && !wsCovered()) wsPeek(true); }, 7000) : null;
}

async function closeWorkspace(already = false) {
  const k = WS.kind;
  WS.kind = null;
  clearInterval(WS.peekTimer);
  WS.ro?.disconnect();
  if (k && already !== true) await office.wsDetach(k);
  document.body.classList.remove('ws-open');
  $('#ws').hidden = true; $('#ws').innerHTML = '';
  $('.stage-wrap').hidden = false;
}

// لما شباك حوار أو أوضة الاجتماعات يفتح، الصفحة المتركبة لازم تستخبى (لأنها بتترسم فوق أي HTML)
(() => {
  const mo = new MutationObserver(() => { if (WS.kind) { office.wsVisible(WS.kind, !wsCovered()); if (!wsCovered()) wsPush(); } });
  for (const id of ['modal', 'meeting']) { const n = document.getElementById(id); if (n) mo.observe(n, { attributes: true, attributeFilter: ['hidden'] }); }
  window.addEventListener('resize', () => { if (WS.kind) wsPush(); });
})();

function renderWsSide() {
  if (WS.kind === 'wa') renderWaSide(); else if (WS.kind === 'meta') renderMetaSide();
}
function refreshSocialViews() {
  if (WS.kind === 'meta') renderMetaSide();
  if (typeof selected !== 'undefined' && selected === 'kiro' && typeof tab !== 'undefined' && tab === 'meta') { const p = $('#pane'); if (p) paneKiroMeta(byId('kiro'), p); }
}

// ===== 📱 لوحة مساعد الواتساب =====
async function wsPeek(quiet = false) {
  const r = await office.waPeek().catch(() => ({ ok: false }));
  if (!WS.kind || WS.kind !== 'wa') return;
  if (r.ok) {
    const changed = r.chat !== WS.chat;
    WS.chat = r.chat || ''; WS.msgs = r.messages || [];
    if (!quiet || changed) { const el = $('#waChatName'); if (el) el.textContent = WS.chat || 'افتح شات في الواتساب'; const m = $('#waLast'); if (m) m.innerHTML = waLastHtml(); }
  } else if (!quiet) { const el = $('#waChatName'); if (el) el.textContent = r.error || 'الواتساب لسه بيحمّل'; }
}
function waLastHtml() {
  const last = WS.msgs.slice(-3);
  return last.map((m) => `<div class="wa-l ${m.from === 'إحنا' ? 'me' : ''}"><b>${esc(m.from || '')}</b> ${esc((m.text || (m.image ? '📷 صورة' : '')).slice(0, 120))}</div>`).join('') || '<small class="muted">مفيش رسايل ظاهرة.</small>';
}
function waPending() {
  const out = (S.outbox || []).filter((o) => ['pending', 'error', 'scheduled'].includes(o.status));
  const fu = (S.followups || []).filter((f) => ['scheduled', 'queued'].includes(f.status));
  return { out, fu, n: out.filter((o) => o.status !== 'scheduled').length + fu.filter((f) => f.status === 'queued').length };
}
function renderWaSide() {
  const side = $('#wsSide'); if (!side) return;
  const P = waPending();
  const who = ['mohra', 'kiro'].map((id) => byId(id)).filter(Boolean);
  side.innerHTML = `
    <div class="ws-tabs"><button data-wt="assist" class="${WS.waTab === 'assist' ? 'on' : ''}">✍️ المساعد</button><button data-wt="fu" class="${WS.waTab === 'fu' ? 'on' : ''}">🔔 متابعات مهرة ${P.n ? `<b class="count">${P.n}</b>` : ''}</button></div>
    <div class="ws-body" id="wsBody"></div>`;
  side.querySelectorAll('[data-wt]').forEach((b) => b.addEventListener('click', () => { WS.waTab = b.dataset.wt; renderWaSide(); }));
  const body = $('#wsBody');
  if (WS.waTab === 'fu') { waFuPane(body, P); return; }
  body.innerHTML = `
    <div class="who-pick">${who.map((c) => `<button data-who="${c.id}" class="${WS.waWho === c.id ? 'on' : ''}"><img src="${face(c.id)}" alt=""><span>${esc(c.name)}</span></button>`).join('')}</div>
    <div class="wa-chat"><small class="muted">الشات المفتوح</small><div class="row"><b id="waChatName">${esc(WS.chat || '...')}</b><span class="spacer"></span><button class="btn small ghost" id="waPeekBtn" title="اقرا الشات تاني">🔄</button></div><div id="waLast">${waLastHtml()}</div></div>
    <label class="field"><span>عايز ${esc(byId(WS.waWho)?.name || '')} تقول إيه؟</span><textarea id="waIns" rows="3" placeholder="مثلًا: قوليله المعاينة بكرة الساعة ٥ ونطلب اللوكيشن"></textarea></label>
    <div class="btns"><button class="btn small ghost mic" id="waMic">🎤 اتكلم</button><span class="spacer"></span><button class="btn primary" id="waDraft">✍️ اكتب الرد</button></div>
    <div id="waOut" ${WS.draft ? '' : 'hidden'}>
      <label class="field"><span>الرد (عدّل براحتك)</span><textarea id="waText" rows="7">${esc(WS.draft)}</textarea></label>
      <small class="muted" id="waSign"></small>
      <div class="btns"><button class="btn ghost small" id="waAgain">🔄 صيغة تانية</button><span class="spacer"></span><button class="btn ok" id="waSend">✅ تمام ابعت</button></div>
      <div class="row wa-sched"><input id="waAt" type="datetime-local" /><button class="btn small ghost" id="waLater">🕒 جدولها</button></div>
    </div>
    <p class="hint">الرد بيتبعت في الشات المفتوح بإمضاء الموظف. مفيش حاجة بتطلع غير لما تدوس "تمام ابعت".</p>`;
  body.querySelectorAll('[data-who]').forEach((b) => b.addEventListener('click', () => { WS.waWho = b.dataset.who; renderWaSide(); }));
  $('#waPeekBtn').onclick = () => wsPeek();
  $('#waMic').onclick = () => toggleMic($('#waMic'), $('#waIns'));
  const at = new Date(Date.now() + 3600e3); at.setMinutes(0);
  $('#waAt').value = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}T${String(at.getHours()).padStart(2, '0')}:00`;
  const draft = async (again = false) => {
    const ins = $('#waIns').value.trim();
    if (!ins) { toast('اكتب أو قول عايز تقول إيه'); return; }
    WS.busy = true;
    const b = $('#waDraft'); b.disabled = true; b.textContent = '⏳ بتكتب...';
    await wsPeek(true);
    const r = await office.waAssist({ charId: WS.waWho, chat: WS.chat, messages: WS.msgs, instruction: ins, previous: again ? $('#waText')?.value : '' });
    WS.busy = false;
    if (!$('#waDraft')) return;
    b.disabled = false; b.textContent = '✍️ اكتب الرد';
    if (!r.ok) { toast(r.error, 6000); return; }
    WS.draft = r.text;
    $('#waOut').hidden = false; $('#waText').value = r.text;
    $('#waSign').textContent = r.sign ? `هتتبعت بالإمضاء: ${r.sign}` : '';
  };
  $('#waDraft').onclick = () => draft(false);
  $('#waAgain').onclick = () => draft(true);
  $('#waText')?.addEventListener('input', (e) => { WS.draft = e.target.value; });
  $('#waSend').onclick = async () => {
    const text = $('#waText').value.trim();
    if (!text) return;
    if (!WS.chat) { toast('افتح الشات في الواتساب الأول'); return; }
    const b = $('#waSend'); b.disabled = true; b.textContent = '⏳ بتتبعت...';
    const r = await office.waComposeSend({ charId: WS.waWho, to: WS.chat, text });
    if (r.ok) { toast('اتبعتت ✅'); WS.draft = ''; $('#waIns').value = ''; renderWaSide(); wsPeek(); } else { b.disabled = false; b.textContent = '✅ تمام ابعت'; toast(`ما اتبعتتش: ${r.error || ''}`, 8000); }
    reload();
  };
  $('#waLater').onclick = async () => {
    const text = $('#waText').value.trim(); const when = $('#waAt').value;
    if (!text || !when || !WS.chat) { toast('محتاج الشات والرد والميعاد'); return; }
    const r = await office.waSchedule({ charId: WS.waWho, to: WS.chat, text, sendAt: new Date(when).getTime() });
    if (!r.ok) { toast(r.error); return; }
    toast(`🕒 هتتبعت لوحدها ${new Date(when).toLocaleString('ar-EG', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`, 6000);
    WS.draft = ''; renderWaSide(); reload();
  };
}
function waFuPane(body, P) {
  const name = (id) => byId(id)?.name || id;
  const tm = (t) => new Date(t).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  body.innerHTML = `
    <h4 class="ws-h">📤 رسايل مستنية موافقتك</h4>
    ${P.out.filter((o) => o.status !== 'scheduled').map((o) => `<div class="ws-card" data-o="${o.id}"><div><b>${esc(name(o.charId))}</b> ← ${esc(o.chat || o.phone)}</div>${o.why ? `<small class="muted">${esc(o.why)}</small>` : ''}<textarea rows="3">${esc(o.text)}</textarea>${o.status === 'error' ? `<small class="err">⚠️ ${esc(o.error || '')}</small>` : ''}<div class="btns"><button class="btn ok small" data-oa="send">📤 ابعت</button><button class="btn ghost small" data-oa="no">إلغاء</button></div></div>`).join('') || '<p class="muted">مفيش.</p>'}
    <h4 class="ws-h">🕒 متجدول</h4>
    ${P.out.filter((o) => o.status === 'scheduled').map((o) => `<div class="ws-card" data-o="${o.id}"><div>${tm(o.sendAt)} · <b>${esc(o.chat || o.phone)}</b></div><small class="muted">${esc(o.text.slice(0, 100))}</small><div class="btns"><button class="btn small ghost" data-oa="now">ابعت دلوقتي</button><button class="btn ghost small" data-oa="no">إلغاء</button></div></div>`).join('') || '<p class="muted">مفيش.</p>'}
    <h4 class="ws-h">🔁 فولو اب مهرة</h4>
    ${P.fu.map((f) => `<div class="ws-card"><div>${tm(f.when)} · <b>${esc(f.chat || f.phone)}</b> ${f.status === 'queued' ? '<span class="st review">مستني موافقتك</span>' : ''}</div><small class="muted">${esc(f.text.slice(0, 110))}</small></div>`).join('') || '<p class="muted">مفيش فولو اب متجدول.</p>'}`;
  body.querySelectorAll('[data-o]').forEach((card) => card.querySelectorAll('[data-oa]').forEach((b) => b.addEventListener('click', async () => {
    const id = card.dataset.o; const a = b.dataset.oa;
    if (a === 'no') await office.rejectOutbox(id);
    if (a === 'now') { toast('بيتبعت...'); const r = await office.outboxNow(id); toast(r.ok ? '✅ اتبعتت' : `ما اتبعتتش: ${r.error}`, 6000); }
    if (a === 'send') { b.disabled = true; const r = await office.sendOutbox({ id, text: card.querySelector('textarea').value }); toast(r.scheduled ? '✅ اتجدولت' : r.ok ? '✅ اتبعتت' : `ما اتبعتتش: ${r.error}`, 6000); }
    await reload(); renderWaSide();
  })));
}

// ===== 📸 طابور كيرو بجنب Meta Business Suite =====
const SO_KIND = { post: '🖼️ بوست', story: '⏱️ ستوري', reel: '🎬 ريلز' };
const SO_FILTERS = [['pending', 'مستني موافقتك'], ['approved', 'جاهز للنشر'], ['published', 'اتنشر']];
function socialCard(x, compact = false) {
  const media = (x.media || []).map((m) => (m.video
    ? `<video src="${esc(m.url)}" muted preload="metadata" draggable="true" data-drag="${esc(m.path)}" title="اسحبه لميتا"></video>`
    : `<img src="${esc(m.url)}" alt="" draggable="true" data-drag="${esc(m.path)}" title="اسحبه لميتا" />`)).join('');
  return `<div class="so-card ${x.status}" data-so="${x.id}">
    ${media ? `<div class="so-media">${media}</div>` : ''}
    <div class="row"><select data-f="kind">${Object.entries(SO_KIND).map(([k, l]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select><small class="muted">${x.source === 'telegram' ? '📲 من تليجرام' : x.source === 'manual' ? '✋ منك' : '🤖 كيرو'} · ${new Date(x.at).toLocaleString('ar-EG', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small></div>
    ${compact ? `<p class="so-cap">${esc((x.caption || '⏳ كيرو بيكتب الكابشن...').slice(0, 160))}</p>` : `<textarea data-f="caption" rows="5" placeholder="⏳ كيرو بيكتب الكابشن...">${esc(x.caption || '')}</textarea>
    <input data-f="hashtags" value="${esc((x.hashtags || []).join(' '))}" placeholder="#هاشتاجات" dir="auto" />
    ${x.plan ? `<small class="hint">💡 ${esc(x.plan)}</small>` : ''}${x.note ? `<small class="hint">📝 ${esc(x.note)}</small>` : ''}`}
    <div class="btns">
      ${x.status === 'pending' ? '<button class="btn ok small" data-a="approve">✅ موافق</button>' : ''}
      <button class="btn small" data-a="copy">📋 نسخ الكابشن</button>
      ${x.media?.length ? '<button class="btn small ghost" data-a="folder">📂 فولدر الميديا</button>' : ''}
      ${x.status === 'approved' ? '<button class="btn ok small" data-a="published">✅ اتنشر</button>' : ''}
      ${compact ? '' : '<button class="btn small ghost" data-a="redraft">✍️ كيرو يكتب تاني</button>'}
      ${x.status !== 'published' ? '<button class="btn small ghost" data-a="reject">🗑️</button>' : ''}
    </div></div>`;
}
function wireSocialCards(root, after) {
  root.querySelectorAll('[data-drag]').forEach((m) => m.addEventListener('dragstart', (e) => { e.preventDefault(); office.wsDrag(m.dataset.drag); }));
  root.querySelectorAll('.so-card').forEach((card) => {
    const id = card.dataset.so;
    const it = () => (S.social || []).find((x) => x.id === id);
    const save = (patch) => office.socialUpdate({ id, patch });
    card.querySelector('[data-f="kind"]')?.addEventListener('change', (e) => save({ kind: e.target.value }));
    card.querySelector('[data-f="caption"]')?.addEventListener('change', (e) => save({ caption: e.target.value }));
    card.querySelector('[data-f="hashtags"]')?.addEventListener('change', (e) => save({ hashtags: e.target.value }));
    card.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
      const a = b.dataset.a;
      if (a === 'copy') {
        const cap = card.querySelector('[data-f="caption"]')?.value ?? it()?.caption ?? '';
        const tags = card.querySelector('[data-f="hashtags"]')?.value ?? (it()?.hashtags || []).join(' ');
        await navigator.clipboard.writeText([cap, tags].filter((x) => x.trim()).join('\n\n'));
        toast('الكابشن اتنسخ ✅ الصقه في ميتا'); return;
      }
      if (a === 'folder') { await office.socialFolder(id); toast('الفولدر اتفتح. اسحب الملفات لميتا 👌'); return; }
      if (a === 'redraft') { b.disabled = true; b.textContent = '⏳...'; const r = await office.socialRedraft(id); if (!r.ok) toast(r.error || 'ما نفعش', 6000); return; }
      if (a === 'reject' && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟'; return; }
      const cap = card.querySelector('[data-f="caption"]'); const tg = card.querySelector('[data-f="hashtags"]');
      await save({ ...(cap ? { caption: cap.value } : {}), ...(tg ? { hashtags: tg.value } : {}), status: { approve: 'approved', published: 'published', reject: 'rejected' }[a] });
      toast({ approve: '✅ جاهز تنشره من ميتا', published: '🎉 اتسجل إنه اتنشر', reject: 'اتلغى' }[a]);
      await reload(); after?.();
    }));
  });
}
function renderMetaSide() {
  const side = $('#wsSide'); if (!side) return;
  const L = (S.social || []).filter((x) => x.status !== 'rejected');
  if (WS.focus) { const f = L.find((x) => x.id === WS.focus); if (f) WS.metaFilter = f.status; }
  const shown = L.filter((x) => x.status === WS.metaFilter).sort((a, b) => b.at - a.at);
  side.innerHTML = `
    <div class="ws-head"><img src="${face('kiro')}" alt=""><div><b>طابور كيرو</b><small class="muted">بوستات، ستوريز، ريلز</small></div></div>
    <div class="btns"><button class="btn small ghost" id="soInbox">📥 صندوق الميديا</button><button class="btn small ghost" id="soAdd">➕ ضيف صور/فيديو</button></div>
    <div class="pills">${SO_FILTERS.map(([k, l]) => `<button data-sf="${k}" class="${WS.metaFilter === k ? 'on' : ''}">${l} <small>${L.filter((x) => x.status === k).length}</small></button>`).join('')}</div>
    <div class="ws-body">${shown.map((x) => socialCard(x)).join('') || '<div class="empty">مفيش حاجة هنا. ابعت فيديوهات أو صور لبوت كيرو على تليجرام، أو دوس "ضيف".</div>'}</div>
    <p class="hint">اسحب الصورة أو الفيديو من هنا وافلته في ميتا، وانسخ الكابشن والصقه. مفيش حاجة بتتنشر لوحدها، إنت اللي بتنشر وتدوس "اتنشر".</p>`;
  side.querySelectorAll('[data-sf]').forEach((b) => b.addEventListener('click', () => { WS.metaFilter = b.dataset.sf; WS.focus = null; renderMetaSide(); }));
  $('#soInbox').onclick = () => office.socialInbox();
  $('#soAdd').onclick = async () => { const r = await office.socialAdd(); if (r.ok) { toast('اتضافت، وكيرو بيكتب الكابشن ✍️'); WS.metaFilter = 'pending'; await reload(); renderMetaSide(); } };
  wireSocialCards(side, renderMetaSide);
  if (WS.focus) side.querySelector(`[data-so="${WS.focus}"]`)?.scrollIntoView({ block: 'center' });
}

// تاب 📸 في درج كيرو
function paneKiroMeta(_c, pane) {
  const L = (S.social || []).filter((x) => x.status === 'pending' || x.status === 'approved').sort((a, b) => b.at - a.at);
  pane.innerHTML = `
    <div class="btns" style="margin-bottom:10px"><button class="btn primary" id="kmOpen">📸 افتح Meta Business Suite</button><button class="btn small ghost" id="kmInbox">📥 صندوق الميديا</button></div>
    <p class="hint">ابعت فيديوهات أو صور لبوت كيرو على تليجرام وهي هتتحفظ هنا ويتكتبلها كابشن. اعمل في 📅 الكالندر تاسك متكرر لكيرو يفكرك كل يوم الصبح.</p>
    ${L.map((x) => socialCard(x, true)).join('') || '<div class="empty">الطابور فاضي.</div>'}`;
  $('#kmOpen').onclick = () => openWorkspace('meta');
  $('#kmInbox').onclick = () => office.socialInbox();
  wireSocialCards(pane, () => paneKiroMeta(_c, pane));
}
