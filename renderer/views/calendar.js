/* global office, S, $, esc, md, byId, toast, reload, openModal, closeModal, renderDrawer, renderChips, speedPicker, speedOf, startMeetingFromEvent, selected, tab */
// ===== 📅 الكالندر الموحد: المواعيد + التاسكات بمواعيد تسليمها + التاسكات المتكررة =====
// الكالندر هو المكان الوحيد للتاسكات. شهر / أسبوع / أجندة، وفلاتر، وإنشاء وتعديل وموافقة من نفس الشاشة.

const EVK = { meeting: '🪑 اجتماع', visit: '📍 معاينة', deadline: '⏰ تسليم', call: '📞 مكالمة', post: '📣 نشر', other: '📌 حاجة تانية' };
const STATUS_X = { scheduled: '🔁 متجدول', proposed: '💡 مقترح', rejected: 'اترفض' };
const TASK_FROM = { manual: '✍️ منك', chat: '💬 من الشات (#تاسك)', meeting: '🪑 من اجتماع', boussy: '🤖 بوسي وزعته', schedule: '⏰ شغل مجدول' };
const REC_TYPES = [['none', 'مرة واحدة'], ['daily', 'كل يوم'], ['weekdays', 'الحد للخميس'], ['weekly', 'أيام معينة في الأسبوع'], ['monthly', 'كل شهر']];
const CF_DAYS = [[6, 'سبت'], [0, 'حد'], [1, 'اتنين'], [2, 'تلات'], [3, 'أربع'], [4, 'خميس'], [5, 'جمعة']];
const CAL_FILTERS = [['all', 'الكل'], ['tasks', 'تاسكات'], ['rec', 'متكرر'], ['events', 'مواعيد'], ['review', 'مستني مراجعتك']];
const CAL = { view: 'month', filter: 'all', cursor: null, sel: null, form: null, focus: null };
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const isTplT = (t) => !!t?.recurrence?.type;
const pad2 = (n) => String(n).padStart(2, '0');
const isoDate = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const isoTime = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const hm = (t) => new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
const dayLong = (t) => new Date(t).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
const statusOf = (s) => (typeof STATUS !== 'undefined' && STATUS[s]) || STATUS_X[s] || s;

function calPendingCount() {
  if (!S) return 0;
  return (S.tasks || []).filter((t) => (!isTplT(t) && t.status === 'review') || (isTplT(t) && t.status === 'proposed')).length
    + (S.events || []).filter((e) => e.status === 'proposed' && e.at > Date.now() - 864e5).length;
}
function calIsOpen() { return !$('#modal').hidden && !!$('#calRoot'); }
function recLabelOf(t) {
  if (t.recLabel) return t.recLabel;
  const r = t.recurrence; if (!r) return '';
  return `${REC_TYPES.find(([k]) => k === r.type)?.[1] || ''} ${r.time || ''}`;
}

// --- العناصر في فترة ---
async function calItems(from, to) {
  const out = [];
  for (const e of S.events || []) {
    if (e.status === 'rejected' || e.at < from || e.at >= to) continue;
    out.push({ type: 'event', at: e.at, title: e.title, ev: e, review: e.status === 'proposed' });
  }
  for (const t of S.tasks || []) {
    if (isTplT(t)) continue;
    const at = t.dueAt || (['running', 'review', 'queued', 'error'].includes(t.status) ? t.createdAt : null);
    if (!at || at < from || at >= to) continue;
    out.push({ type: 'task', at, title: t.title, task: t, review: t.status === 'review' || t.status === 'error', noDue: !t.dueAt });
  }
  let occ = [];
  try { occ = await office.calRange({ from, to }); } catch { /* ignore */ }
  for (const o of occ) {
    const t = (S.tasks || []).find((x) => x.id === o.taskId);
    if (t) out.push({ type: 'rec', at: o.at, title: t.title, task: t, review: t.status === 'proposed' });
  }
  return out.sort((a, b) => a.at - b.at);
}
function calPass(it, f = CAL.filter) {
  if (f === 'all') return true;
  if (f === 'tasks') return it.type === 'task';
  if (f === 'rec') return it.type === 'rec';
  if (f === 'events') return it.type === 'event';
  if (f === 'review') return it.review;
  return true;
}
function chipHtml(it, withTime = true) {
  const t = it.task;
  const cls = it.type === 'event' ? `ev ${it.ev.kind} ${it.ev.status}` : it.type === 'rec' ? `rec ${t.status}` : `tk ${t.status}${t.dueAt && t.dueAt < Date.now() && !['approved', 'review'].includes(t.status) ? ' late' : ''}`;
  const icon = it.type === 'event' ? (EVK[it.ev.kind] || '📌').split(' ')[0] : it.type === 'rec' ? '🔁' : t.status === 'approved' ? '✅' : t.status === 'review' ? '👀' : '📌';
  const who = t ? `${byId(t.charId)?.name || ''}: ` : '';
  const data = it.type === 'event' ? `data-cev="${it.ev.id}"` : `data-ctask="${t.id}"`;
  return `<span class="ce ${cls}" ${data} title="${esc(who + it.title)}">${withTime && !it.noDue ? `${hm(it.at)} ` : ''}${icon} ${esc(who)}${esc(it.title)}</span>`;
}

// --- الشاشة ---
async function openCalendar(opts = {}) {
  if (typeof opts === 'number') opts = { day: opts };
  if (opts.filter) CAL.filter = opts.filter;
  if (opts.view) CAL.view = opts.view;
  if (opts.day) { CAL.sel = opts.day; CAL.cursor = new Date(opts.day); }
  if (opts.form !== undefined) CAL.form = opts.form;
  if (opts.focus !== undefined) CAL.focus = opts.focus;
  const now = new Date();
  CAL.cursor = CAL.cursor || new Date(now);
  const c = new Date(CAL.cursor);
  let from; let to; let title;
  if (CAL.view === 'month') {
    from = new Date(c.getFullYear(), c.getMonth(), 1).getTime(); to = new Date(c.getFullYear(), c.getMonth() + 1, 1).getTime();
    title = new Date(from).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
  } else if (CAL.view === 'week') {
    const s = new Date(c); s.setHours(0, 0, 0, 0); s.setDate(s.getDate() - ((s.getDay() + 1) % 7)); // السبت أول الأسبوع
    from = s.getTime(); to = from + 7 * 864e5;
    title = `${new Date(from).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })} – ${new Date(to - 1).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}`;
  } else {
    const s = new Date(c); s.setHours(0, 0, 0, 0); from = s.getTime() - (CAL.filter === 'review' ? 60 * 864e5 : 0); to = s.getTime() + 30 * 864e5;
    title = `من ${new Date(s).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })} لـ ٣٠ يوم`;
  }
  const all = await calItems(Math.min(from, Date.now() - 60 * 864e5), Math.max(to, Date.now() + 30 * 864e5));
  const inRange = all.filter((it) => it.at >= from && it.at < to);
  const items = inRange.filter((it) => calPass(it));
  const counts = Object.fromEntries(CAL_FILTERS.map(([k]) => [k, (k === 'review' ? all : inRange).filter((it) => calPass(it, k)).length]));
  // اللي مستني مراجعتك من غير ميعاد في الفترة: نعرضه برضه
  const reviewOnly = CAL.filter === 'review' ? (S.tasks || []).filter((t) => (!isTplT(t) && (t.status === 'review' || t.status === 'error')) || (isTplT(t) && t.status === 'proposed')) : [];

  let body = '';
  if (CAL.view === 'month') {
    const first = new Date(from); const startDow = (first.getDay() + 1) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push('<div class="cd empty"></div>');
    for (let d = 1; d <= days; d++) {
      const t = new Date(first.getFullYear(), first.getMonth(), d).getTime();
      const all1 = items.filter((it) => dayKey(it.at) === dayKey(t));
      // المتكرر بيتجمع في سطر واحد علشان الشهر ما يتزحمش (إلا في فلتر "متكرر")
      const rec = CAL.filter === 'rec' ? [] : all1.filter((it) => it.type === 'rec');
      const list = all1.filter((it) => !rec.includes(it));
      cells.push(`<div class="cd ${dayKey(t) === dayKey(now) ? 'today' : ''} ${CAL.sel && dayKey(CAL.sel) === dayKey(t) ? 'sel' : ''} ${new Date(t).getDay() === 5 ? 'fri' : ''}" data-day="${t}"><b>${d}</b>${list.slice(0, 3).map((it) => chipHtml(it)).join('')}${list.length > 3 ? `<span class="more">+${list.length - 3}</span>` : ''}${rec.length ? `<span class="ce rec sum">🔁 ${rec.length === 1 ? `${hm(rec[0].at)} ${esc(rec[0].title)}` : `${rec.length} متكرر`}</span>` : ''}</div>`);
    }
    body = `<div class="cal-grid">${['سبت', 'حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة'].map((d) => `<div class="cdn">${d}</div>`).join('')}${cells.join('')}</div>`;
  } else if (CAL.view === 'week') {
    const cols = [];
    for (let i = 0; i < 7; i++) {
      const t = from + i * 864e5;
      const list = items.filter((it) => dayKey(it.at) === dayKey(t));
      cols.push(`<div class="wk-col ${dayKey(t) === dayKey(now) ? 'today' : ''} ${new Date(t).getDay() === 5 ? 'fri' : ''}" data-day="${t}"><div class="wk-h">${new Date(t).toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric' })}</div>${list.map((it) => chipHtml(it)).join('') || '<small class="muted">—</small>'}</div>`);
    }
    body = `<div class="wk-grid">${cols.join('')}</div>`;
  } else {
    const byDay = new Map();
    for (const it of items) { const k = dayKey(it.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(it); }
    body = `<div class="agenda">${[...byDay.values()].map((list) => `<div class="ag-day"><h4>${dayLong(list[0].at)}</h4>${list.map((it) => `<div class="ag-row">${chipHtml(it)}${it.task ? ` <small class="muted">${statusOf(it.task.status)}</small>` : it.ev?.status === 'proposed' ? ' <small class="muted">مقترح</small>' : ''}</div>`).join('')}</div>`).join('') || '<div class="empty">مفيش حاجة في الفترة دي.</div>'}</div>`;
  }

  // تفاصيل اليوم المختار أو التاسك المفتوح أو الفورم
  let side = '';
  if (CAL.form) side = calFormHtml(CAL.form);
  else if (CAL.focus) side = calFocusHtml(CAL.focus);
  else if (CAL.filter === 'review') side = `<h3 class="sec">👀 مستني مراجعتك (${reviewOnly.length})</h3>${reviewOnly.map((t) => taskCard(t, true)).join('') || '<div class="empty">مفيش حاجة مستنية رأيك 👌</div>'}`;
  else if (CAL.sel) {
    const list = all.filter((it) => dayKey(it.at) === dayKey(CAL.sel) && calPass(it));
    side = `<h3 class="sec">${dayLong(CAL.sel)} <button class="btn small ghost" id="cNewDay">➕ حاجة في اليوم ده</button></h3>${list.map((it) => (it.type === 'event' ? eventCard(it.ev) : taskCard(it.task, true, it.type === 'rec' ? it.at : null))).join('') || '<div class="empty">فاضي.</div>'}`;
  }

  openModal(`<div id="calRoot">
    <div class="cal-top"><h2>📅 الكالندر</h2>
      <div class="seg">${[['month', 'شهر'], ['week', 'أسبوع'], ['agenda', 'أجندة']].map(([k, l]) => `<button data-v="${k}" class="${CAL.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="spacer"></span><button class="btn primary small" id="cNewTask">➕ تاسك</button><button class="btn small ghost" id="cNewEv">➕ ميعاد</button></div>
    <div class="cal-head"><button class="btn ghost small" id="cPrev">→</button><b>${title}</b><button class="btn ghost small" id="cNext">←</button><button class="btn ghost small" id="cToday">النهارده</button></div>
    <div class="pills">${CAL_FILTERS.map(([k, l]) => `<button data-f="${k}" class="${CAL.filter === k ? 'on' : ''} ${k === 'review' && counts[k] ? 'hot' : ''}">${l} <small>${counts[k]}</small></button>`).join('')}</div>
    ${body}
    <div id="calSide">${side}</div></div>`);
  $('#modal .modal-card').classList.add('wide');
  const root = $('#calRoot');
  const step = (dir) => {
    const d = new Date(CAL.cursor);
    if (CAL.view === 'month') d.setMonth(d.getMonth() + dir, 1); else d.setDate(d.getDate() + dir * (CAL.view === 'week' ? 7 : 30));
    CAL.cursor = d; openCalendar();
  };
  $('#cPrev').onclick = () => step(-1);
  $('#cNext').onclick = () => step(1);
  $('#cToday').onclick = () => { CAL.cursor = new Date(); CAL.sel = Date.now(); openCalendar(); };
  root.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => { CAL.view = b.dataset.v; openCalendar(); }));
  root.querySelectorAll('.pills [data-f]').forEach((b) => b.addEventListener('click', () => { CAL.filter = b.dataset.f; CAL.focus = null; CAL.form = null; openCalendar(); }));
  root.querySelectorAll('[data-day]').forEach((cell) => cell.addEventListener('click', (e) => { if (e.target.closest('[data-ctask],[data-cev]')) return; CAL.sel = Number(cell.dataset.day); CAL.focus = null; CAL.form = null; openCalendar(); }));
  root.querySelectorAll('[data-ctask]').forEach((x) => x.addEventListener('click', (e) => { e.stopPropagation(); CAL.focus = x.dataset.ctask; CAL.form = null; openCalendar(); }));
  root.querySelectorAll('[data-cev]').forEach((x) => x.addEventListener('click', (e) => { e.stopPropagation(); const ev = S.events.find((y) => y.id === x.dataset.cev); if (ev) { CAL.sel = ev.at; CAL.focus = null; CAL.form = null; openCalendar(); } }));
  $('#cNewTask').onclick = () => { CAL.form = { kind: 'task', at: CAL.sel }; CAL.focus = null; openCalendar(); };
  $('#cNewEv').onclick = () => { CAL.form = { kind: 'event', at: CAL.sel }; CAL.focus = null; openCalendar(); };
  $('#cNewDay')?.addEventListener('click', () => { CAL.form = { kind: 'task', at: CAL.sel }; openCalendar(); });
  wireTaskButtons(root, () => openCalendar());
  wireEventButtons(root);
  if (CAL.form) wireCalForm(CAL.form);
  if (CAL.focus) { $('#cfEdit')?.addEventListener('click', () => { CAL.form = { kind: 'task', id: CAL.focus }; openCalendar(); }); $('#cfBack')?.addEventListener('click', () => { CAL.focus = null; openCalendar(); }); }
  if (CAL.form || CAL.focus) $('#calSide')?.scrollIntoView({ block: 'start' });
}
// افتح تاسك معين (من لوحة الشغل أو درج الموظف)
function calOpenTask(id, edit = false) {
  const t = (S.tasks || []).find((x) => x.id === id);
  if (!t) { openCalendar({ filter: 'review' }); return; }
  CAL.focus = edit ? null : id;
  CAL.form = edit ? { kind: 'task', id } : null;
  if (t.dueAt) { CAL.cursor = new Date(t.dueAt); CAL.sel = t.dueAt; }
  openCalendar();
}
function calFocusHtml(id) {
  const t = (S.tasks || []).find((x) => x.id === id);
  if (!t) return '';
  return `<h3 class="sec">📌 التاسك <button class="btn small ghost" id="cfEdit">✏️ تعديل الميعاد والتكرار</button><button class="btn small ghost" id="cfBack">رجوع</button></h3>${taskCard(t, true)}`;
}

function eventCard(e) {
  return `<div class="card ev" data-ev="${e.id}"><div><b>${EVK[e.kind] || ''}</b> ${esc(e.title)} ${e.status === 'proposed' ? '<span class="st review">مقترح</span>' : ''}<div class="meta">${new Date(e.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${e.members.length ? ` · ${e.members.map((x) => esc(byId(x)?.name || x)).join('، ')}` : ''}${e.by !== 'islam' ? ` · اقترحه ${esc(byId(e.by)?.name || e.by)}` : ''}</div>${e.notes ? `<div class="hint">${esc(e.notes)}</div>` : ''}</div>
    <div class="btns">${e.status === 'proposed' ? '<button class="btn ok small" data-e="ok">✅ موافق</button><button class="btn ghost small" data-e="no">رفض</button>' : ''}${e.kind === 'meeting' ? '<button class="btn small" data-e="meet">🪑 ابدأ الاجتماع</button>' : ''}<button class="btn ghost small" data-e="del">مسح</button></div></div>`;
}
function wireEventButtons(root) {
  root.querySelectorAll('[data-ev]').forEach((card) => card.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', async () => {
    const id = card.dataset.ev; const a = b.dataset.e;
    if (a === 'ok') await office.updateEvent({ id, status: 'ok' });
    if (a === 'no') await office.updateEvent({ id, status: 'rejected' });
    if (a === 'del') await office.removeEvent(id);
    if (a === 'meet') { const e = S.events.find((x) => x.id === id); closeModal(); startMeetingFromEvent(e); return; }
    await reload(); openCalendar();
  })));
}

// --- فورم تاسك / ميعاد ---
const KIRO_STORY = { charId: 'kiro', title: 'فيديوهات ستوري النهارده', recurrence: { type: 'daily', time: '10:00' }, action: 'remind', notifyTelegram: true, telegramPrompt: 'صباح الخير يا باشمهندس ☀️ ابعتلي هنا فيديوهات أو صور النهارده من المواقع علشان أجهز ستوري إنستجرام 🎬\n(ابعتها رد على الرسالة دي، وأنا هكتب الكابشن وأحطها في طابور ميتا)' };
function calFormHtml(f) {
  if (f.kind === 'event') {
    const d = f.at ? new Date(f.at) : new Date();
    return `<div class="card cal-form-card"><h4>➕ ميعاد جديد</h4>
      <div class="cal-form"><input id="eTitle" placeholder="العنوان، مثلاً: اجتماع ماركتينج، أو معاينة شقة أحمد" value="${esc(f.title || '')}"><select id="eKind">${Object.entries(EVK).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <input id="eDate" type="date" value="${isoDate(d)}"><input id="eTime" type="time" value="11:00"></div>
      <div class="cal-people" id="ePeople">${S.characters.map((c) => `<label><input type="checkbox" value="${c.id}">${esc(c.name)}</label>`).join('')}</div>
      <div class="btns"><span class="hint">الاجتماع بيفكّرك قبلها بنص ساعة، وفي ميعاده يفتحلك أوضة الاجتماعات بالحاضرين.</span><span class="spacer"></span><button class="btn ghost" id="cfCancel">إلغاء</button><button class="btn primary" id="eAdd">حط في الكالندر</button></div></div>`;
  }
  const t = f.id ? (S.tasks || []).find((x) => x.id === f.id) || {} : { ...(f.preset || {}) };
  const r = t.recurrence || { type: 'none', time: '10:00' };
  const due = t.dueAt || (f.at ? new Date(new Date(f.at).setHours(17, 0, 0, 0)).getTime() : null);
  const real = S.characters.filter((c) => c.real);
  const days = r.daysOfWeek || [];
  return `<div class="card cal-form-card"><h4>${f.id ? '✏️ تعديل التاسك' : '➕ تاسك جديد'}</h4>
    ${f.id ? '' : '<div class="btns" style="margin:0 0 8px"><button class="btn small ghost" id="cfKiro">🎬 قالب: كيرو يطلب فيديوهات الستوري كل يوم الصبح</button></div>'}
    <div class="cf-grid">
      <label class="field"><span>لمين؟</span><select id="cfWho">${real.map((c) => `<option value="${c.id}" ${c.id === (t.charId || f.charId || 'kiro') ? 'selected' : ''}>${esc(c.name)} · ${esc(c.title.split('،')[0])}</option>`).join('')}</select></label>
      <label class="field"><span>العنوان</span><input id="cfTitle" value="${esc(t.title || '')}" placeholder="مثلاً: بوست افتتاح مشروع التجمع" /></label>
    </div>
    <label class="field"><span>التفاصيل والمطلوب بالظبط</span><textarea id="cfDetails" rows="3">${esc(t.details || '')}</textarea></label>
    <div class="cf-grid3">
      <label class="field"><span>بيتكرر؟</span><select id="cfRec">${REC_TYPES.map(([k, l]) => `<option value="${k}" ${r.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field cf-once"><span>ميعاد التسليم</span><input id="cfDue" type="datetime-local" value="${due ? `${isoDate(due)}T${isoTime(due)}` : ''}" /></label>
      <label class="field cf-rec"><span>الساعة</span><input id="cfTime" type="time" value="${esc(r.time || '10:00')}" /></label>
      <label class="field cf-month"><span>يوم كام في الشهر</span><input id="cfDom" type="number" min="1" max="28" value="${r.dayOfMonth || new Date().getDate()}" /></label>
    </div>
    <div class="cf-days cf-week">${CF_DAYS.map(([d, l]) => `<label class="${d === 5 ? 'fri' : ''}"><input type="checkbox" value="${d}" ${days.includes(d) ? 'checked' : ''}>${l}</label>`).join('')}</div>
    <label class="chip cf-rec"><input type="checkbox" id="cfFri" ${r.includeFriday ? 'checked' : ''}> يشتغل يوم الجمعة كمان</label>
    <div class="cf-rec"><label class="field"><span>في الميعاد يعمل إيه؟</span><select id="cfAction">
      <option value="run" ${(t.action || 'run') === 'run' ? 'selected' : ''}>الموظف يعمل التاسك ويستنى مراجعتك</option>
      <option value="remind" ${t.action === 'remind' ? 'selected' : ''}>يبعتلك رسالة تذكير بس</option>
      <option value="both" ${t.action === 'both' ? 'selected' : ''}>الاتنين: رسالة + يعمل التاسك</option></select></label></div>
    <label class="chip"><input type="checkbox" id="cfTg" ${t.notifyTelegram ? 'checked' : ''}> 📲 ابعتلي على تليجرام من بوت الموظف (ولو مالوش بوت، من بوت بوسي)</label>
    <label class="field cf-tg"><span>رسالة التليجرام (تقدر تكتب {اليوم} أو {التاريخ})</span><textarea id="cfTgText" rows="3" placeholder="مثلاً: صباح الخير يا باشمهندس، ابعتلي فيديوهات النهارده للستوري">${esc(t.telegramPrompt || '')}</textarea></label>
    ${f.id ? '' : speedPicker('cfSpeed')}
    ${f.id ? '' : '<div class="chips" id="chips"></div>'}
    <div class="btns">${f.id ? '' : '<button class="btn ghost small" id="attach">📎 صورة أو PDF</button>'}
      ${f.id && isTplT(t) ? `<button class="btn ghost small" id="cfPause">${t.paused ? '▶️ شغّله تاني' : '⏸️ وقّفه مؤقتًا'}</button><button class="btn ghost small" id="cfFire">🧪 جرّبه دلوقتي</button>` : ''}
      ${f.id ? '<button class="btn ghost small" id="cfDel">مسح</button>' : ''}
      <span class="spacer"></span><button class="btn ghost" id="cfCancel">إلغاء</button><button class="btn primary" id="cfSave">${f.id ? 'حفظ' : 'حط في الكالندر'}</button></div></div>`;
}
function wireCalForm(f) {
  $('#cfCancel')?.addEventListener('click', () => { CAL.form = null; openCalendar(); });
  if (f.kind === 'event') {
    $('#eAdd').onclick = async () => {
      const title = $('#eTitle').value.trim();
      if (!title) { toast('اكتب عنوان للميعاد'); return; }
      const at = `${$('#eDate').value}T${$('#eTime').value || '11:00'}`;
      const members = [...document.querySelectorAll('#ePeople input:checked')].map((b) => b.value);
      const r = await office.addEvent({ title, at, kind: $('#eKind').value, members, meetingKind: members.length === 1 ? 'one' : 'team' });
      if (!r.ok) { toast(r.error); return; }
      CAL.form = null; CAL.sel = r.ev.at; await reload(); openCalendar(); toast('📅 اتحط في الكالندر');
    };
    return;
  }
  const sync = () => {
    const k = $('#cfRec').value;
    document.querySelectorAll('.cf-rec').forEach((x) => { x.hidden = k === 'none'; });
    document.querySelectorAll('.cf-once').forEach((x) => { x.hidden = k !== 'none'; });
    document.querySelectorAll('.cf-week').forEach((x) => { x.hidden = k !== 'weekly'; });
    document.querySelectorAll('.cf-month').forEach((x) => { x.hidden = k !== 'monthly'; });
    $('.cf-tg').hidden = !$('#cfTg').checked && $('#cfAction').value === 'run';
  };
  $('#cfRec').addEventListener('change', sync); $('#cfTg').addEventListener('change', sync); $('#cfAction').addEventListener('change', sync);
  sync();
  if (!f.id) { pendingFilesReset(); renderChips(); $('#attach')?.addEventListener('click', async () => { pendingFilesAdd(await office.pickFiles()); renderChips(); }); }
  $('#cfKiro')?.addEventListener('click', () => { CAL.form = { kind: 'task', preset: KIRO_STORY }; openCalendar(); });
  const read = () => {
    const type = $('#cfRec').value;
    const p = {
      charId: $('#cfWho').value, title: $('#cfTitle').value.trim(), details: $('#cfDetails').value.trim(),
      notifyTelegram: $('#cfTg').checked, telegramPrompt: $('#cfTgText').value.trim(),
    };
    if (type === 'none') { p.recurrence = null; p.dueAt = $('#cfDue').value ? new Date($('#cfDue').value).getTime() : null; }
    else {
      p.recurrence = { type, time: $('#cfTime').value || '10:00', includeFriday: $('#cfFri').checked, daysOfWeek: [...document.querySelectorAll('.cf-days input:checked')].map((x) => Number(x.value)), dayOfMonth: Number($('#cfDom').value) || 1 };
      p.action = $('#cfAction').value;
      if (type === 'weekly' && !p.recurrence.daysOfWeek.length) return { err: 'اختار يوم واحد على الأقل' };
    }
    if (!p.title) return { err: 'اكتب عنوان للتاسك' };
    if (type === 'none' && !p.dueAt) return { err: 'حط ميعاد تسليم (أو خليه متكرر)' };
    return p;
  };
  $('#cfSave').onclick = async () => {
    const p = read(); if (p.err) { toast(p.err); return; }
    if (f.id) { const r = await office.updateTask({ id: f.id, ...p }); if (!r.ok) { toast(r.error); return; } toast('اتحفظ ✅'); }
    else {
      await office.createTask({ ...p, files: pendingFilesTake(), speed: speedOf('cfSpeed') });
      toast(p.recurrence ? '🔁 اتجدول في الكالندر' : '📌 التاسك نزل وبدأ');
    }
    CAL.form = null; await reload(); openCalendar();
  };
  $('#cfDel')?.addEventListener('click', async () => {
    if ($('#cfDel').dataset.sure !== '1') { $('#cfDel').dataset.sure = '1'; $('#cfDel').textContent = 'متأكد؟ دوس تاني'; return; }
    await office.deleteTask(f.id); CAL.form = null; await reload(); openCalendar();
  });
  $('#cfPause')?.addEventListener('click', async () => { const t = S.tasks.find((x) => x.id === f.id); await office.updateTask({ id: f.id, paused: !t?.paused }); await reload(); openCalendar(); });
  $('#cfFire')?.addEventListener('click', async () => { await office.fireTaskNow(f.id); toast('اتنفذ دلوقتي ✅ بص على تليجرام أو التاسكات'); await reload(); });
}
// المرفقات (pendingFiles متعرّفة في app.js)
function pendingFilesReset() { pendingFiles = []; } // eslint-disable-line no-global-assign
function pendingFilesAdd(list) { pendingFiles.push(...list); }
function pendingFilesTake() { const f = pendingFiles; pendingFiles = []; return f; } // eslint-disable-line no-global-assign

// --- كارت التاسك (في الكالندر ولوحة الموظف) ---
function taskCard(t, withOwner = false, occAt = null) {
  const c = byId(t.charId);
  const tpl = isTplT(t);
  const when = new Date(t.createdAt).toLocaleString('ar-EG', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const late = !tpl && t.dueAt && t.dueAt < Date.now() && !['approved', 'review'].includes(t.status);
  const tags = [
    tpl ? `<span class="tag rec">🔁 ${esc(recLabelOf(t))}</span>` : '',
    tpl && t.nextAt && t.status === 'scheduled' && !t.paused ? `<span class="tag">الجاي: ${new Date(t.nextAt).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>` : '',
    tpl && t.paused ? '<span class="tag">⏸️ واقف</span>' : '',
    occAt ? `<span class="tag">${hm(occAt)}</span>` : '',
    !tpl && t.dueAt ? `<span class="tag ${late ? 'late' : ''}">⏰ ${new Date(t.dueAt).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${late ? ' (عدّى)' : ''}</span>` : '',
    t.notifyTelegram ? '<span class="tag">📲 تليجرام</span>' : '',
  ].join('');
  return `
    <div class="card task" data-task="${t.id}">
      <h4>${withOwner ? `${esc(c?.name)}: ` : ''}${esc(t.title)} <span class="st ${t.status}">${statusOf(t.status)}</span></h4>
      ${tags ? `<div class="tags">${tags}</div>` : ''}
      <div class="meta">${TASK_FROM[t.from] || (t.by === 'boussy' ? '🤖 من بوسي' : '✍️ منك')} · ${when}${t.files?.length ? ` · 📎 ${t.files.length}` : ''}${t.feedback?.length ? ` · ملاحظات: ${t.feedback.length}` : ''}</div>
      ${t.details ? `<div class="hint" style="margin-top:4px">${esc(t.details).replace(/\n/g, '<br/>')}</div>` : ''}
      ${tpl && t.telegramPrompt ? `<div class="hint">📲 «${esc(t.telegramPrompt.slice(0, 160))}»</div>` : ''}
      ${t.status === 'error' ? `<div class="msg err" style="margin-top:6px">${esc(t.error || '')}</div>` : ''}
      ${t.result ? `<div class="result">${md(t.result)}</div>` : ''}
      <div class="btns">
        ${tpl && t.status === 'proposed' ? '<button class="btn ok small" data-act="schedOk">✅ موافق على التكرار</button><button class="btn ghost small" data-act="schedNo">رفض</button>' : ''}
        ${t.status === 'review' ? '<button class="btn ok small" data-act="approve">موافق ✅</button><button class="btn ghost small" data-act="feedback">عندي ملاحظات</button>' : ''}
        ${t.status === 'error' ? '<button class="btn ghost small" data-act="retry">إعادة</button>' : ''}
        ${t.status === 'queued' ? '<button class="btn ghost small" data-act="runnow">▶️ شغّلها دلوقتي</button>' : ''}
        ${t.result ? '<button class="btn ghost small" data-act="copy">نسخ النتيجة</button>' : ''}
        <button class="btn ghost small" data-act="edit">✏️ الميعاد</button>
        ${t.status !== 'running' ? '<button class="btn ghost small" data-act="delete">مسح</button>' : ''}
      </div>
    </div>`;
}

function wireTaskButtons(root, after) {
  root.querySelectorAll('.card[data-task]').forEach((card) => {
    const id = card.dataset.task;
    card.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.act;
      if (act === 'edit') { calOpenTask(id, true); return; }
      if (act === 'approve') await office.approveTask(id);
      if (act === 'schedOk' || act === 'schedNo') await office.scheduleTask({ id, ok: act === 'schedOk' });
      if (act === 'retry') await office.retryTask(id);
      if (act === 'runnow') await office.runTaskNow(id);
      if (act === 'delete') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟'; return; }
        await office.deleteTask(id);
      }
      if (act === 'copy') {
        const t = S.tasks.find((x) => x.id === id);
        await navigator.clipboard.writeText(t?.result || '');
        toast('اتنسخت ✅');
        return;
      }
      if (act === 'feedback') {
        const box = document.createElement('div');
        box.innerHTML = `<textarea rows="3" style="width:100%;margin-top:8px;border:1px solid var(--line);border-radius:10px;padding:8px;background:var(--card);color:var(--ink)" placeholder="اكتب ملاحظاتك وهو هيعدّل..."></textarea>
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

// --- تاب التاسكات في درج الموظف: نفس تاسكات الكالندر بتاعته ---
function tasksLabel(id) {
  const open = S.tasks.filter((t) => t.charId === id && (t.status === 'running' || t.status === 'review' || t.status === 'proposed')).length;
  return `📋 التاسكات${open ? ` <span class="tcount">${open}</span>` : ''}`;
}
let paneTaskFilter = 'open';
function paneTasks(c, pane) {
  const mine = S.tasks.filter((t) => t.charId === c.id && t.status !== 'rejected');
  const F = {
    open: ['📌 مفتوح', (t) => !isTplT(t) && ['running', 'review', 'queued', 'error'].includes(t.status)],
    due: ['⏰ بمواعيد', (t) => !isTplT(t) && t.dueAt && t.status !== 'approved'],
    rec: ['🔁 متكرر', (t) => isTplT(t)],
    review: ['🔔 مستني موافقتك', (t) => t.status === 'review' || t.status === 'proposed'],
    approved: ['✅ خلص', (t) => !isTplT(t) && t.status === 'approved'],
    all: ['الكل', () => true],
  };
  if (!F[paneTaskFilter]) paneTaskFilter = 'open';
  const sortKey = (t) => (isTplT(t) ? t.nextAt || 9e15 : t.dueAt || t.createdAt);
  const shown = mine.filter(F[paneTaskFilter][1]).sort((a, b) => (paneTaskFilter === 'approved' || paneTaskFilter === 'all' ? b.createdAt - a.createdAt : sortKey(a) - sortKey(b)));
  pane.innerHTML = `
    <div class="tfilters">${Object.entries(F).map(([k, [l, fn]]) => { const n = mine.filter(fn).length; return `<button data-tf="${k}" class="${k === paneTaskFilter ? 'cur' : ''}">${l} <small>${n}</small></button>`; }).join('')}
      <span class="spacer"></span><button class="btn primary small" id="tNewBtn">➕ تاسك في الكالندر</button></div>
    ${shown.length ? shown.map((t) => taskCard(t)).join('') : `<div class="empty">${mine.length ? 'مفيش تاسكات هنا.' : 'مفيش تاسكات لسه. كل التاسكات بقت في 📅 الكالندر: بميعاد تسليم أو متكررة. دوس "تاسك في الكالندر".'}</div>`}`;
  pane.querySelectorAll('[data-tf]').forEach((b) => b.addEventListener('click', () => { paneTaskFilter = b.dataset.tf; paneTasks(c, pane); }));
  $('#tNewBtn').addEventListener('click', () => openCalendar({ form: { kind: 'task', charId: c.id, preset: { charId: c.id } }, focus: null }));
  wireTaskButtons(pane, renderDrawer);
}
// متوافق مع الكود القديم
function openTasksModal() { openCalendar({ filter: 'review', view: 'agenda', form: null, focus: null }); }

// --- 🗂️ تقارير بوسي (جوه درج بوسي بدل زرار الشريط العلوي) ---
function paneReports(_c, pane) {
  const reports = [...(S.reports || [])].sort((a, b) => b.at - a.at);
  pane.innerHTML = `
    <p class="hint">بوسي بتكتب التقرير اليومي لوحدها بعد الساعة ${S.settings.workEnd}، وكل خميس تقرير الأسبوع. التقرير بينزل كمان في الشات هنا وعلى تليجرام بوسي.</p>
    <div class="btns" style="margin-bottom:12px"><button class="btn primary small" id="mkReport">اطلب تقرير النهارده</button><button class="btn small ghost" id="mkWeekly">🗓️ تقرير الأسبوع</button></div>
    ${reports.length ? reports.map((r) => `<div class="card ${r.weekly ? 'weekly' : ''}"><h4>${r.weekly ? '🗓️ التقرير الأسبوعي · ' : '📋 '}${esc(r.date)}</h4><div class="report">${md(r.text)}</div></div>`).join('') : '<div class="empty">لسه مفيش تقارير.</div>'}`;
  $('#mkReport').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'بوسي بتكتب...';
    const r = await office.makeReport();
    if (!r.ok) toast(r.error, 6000);
    await reload(); paneReports(_c, pane);
  });
  $('#mkWeekly').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'بتكتب تقرير الأسبوع...';
    const r = await office.makeWeekly();
    if (!r.ok) toast(r.error, 6000);
    await reload(); paneReports(_c, pane);
  });
}
