/* global office, S, $, esc, toast, reload, openProjects */
// ===== 💼 تاب العملاء المحتملين (Leads) في درج مو =====
const LEADS_UI = { stage: '', editing: null }; // editing: id أو 'new'
const LEAD_CLOSED = ['تعاقد', 'مرفوض'];

function leadForm(l = {}) {
  return `<div class="ld-form" data-form="${esc(l.id || 'new')}">
    <input data-k="name" placeholder="اسم العميل" value="${esc(l.name || '')}" />
    <input data-k="phone" dir="ltr" placeholder="01xxxxxxxxx" value="${esc(l.phone || '')}" />
    <input data-k="location" placeholder="المنطقة / الكومباوند" value="${esc(l.location || '')}" />
    <input data-k="chat" placeholder="اسم الشات في الواتساب (لو موجود)" value="${esc(l.chat || '')}" />
    <textarea data-k="details" rows="2" placeholder="عايز إيه؟ (المساحة، حالة الوحدة، الميزانية)">${esc(l.details || '')}</textarea>
    <textarea data-k="notes" rows="2" placeholder="ملاحظاتك">${esc(l.notes || '')}</textarea>
  </div>
  <div class="btns"><button class="btn ok small" data-save="${esc(l.id || '')}">💾 حفظ</button><button class="btn ghost small" data-cancel="1">إلغاء</button>${l.id ? `<span class="spacer"></span><button class="btn ghost small" data-del="${esc(l.id)}">🗑️ مسح</button>` : ''}</div>`;
}

function paneLeads(c, pane) {
  const all = S.leads || [];
  const stages = S.leadStages || [];
  const list = all.filter((l) => !LEADS_UI.stage || l.stage === LEADS_UI.stage);
  const count = (s) => all.filter((l) => l.stage === s).length;
  const idle = (l) => !LEAD_CLOSED.includes(l.stage) && Date.now() - (l.updatedAt || l.createdAt) > 864e5;
  pane.innerHTML = `
    <div class="ld-top"><h3 class="sec" style="margin:0">💼 العملاء المحتملين (${all.length})</h3><span class="spacer"></span><button class="btn primary small" id="ldNew">＋ عميل جديد</button></div>
    <div class="ld-stages"><button data-st="" class="${LEADS_UI.stage ? '' : 'on'}">الكل</button>${stages.map((s) => `<button data-st="${esc(s)}" class="${LEADS_UI.stage === s ? 'on' : ''}">${esc(s)}${count(s) ? ` (${count(s)})` : ''}</button>`).join('')}</div>
    ${LEADS_UI.editing === 'new' ? `<div class="card">${leadForm()}</div>` : ''}
    ${list.map((l) => (LEADS_UI.editing === l.id ? `<div class="card">${leadForm(l)}</div>` : `<div class="card" data-lead="${esc(l.id)}">
      <div class="ld-top"><b>${esc(l.name)}</b><select data-stage="${esc(l.id)}">${stages.map((s) => `<option ${s === l.stage ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
      <div class="meta">${[l.phone && `<span dir="ltr">${esc(l.phone)}</span>`, esc(l.location || ''), `آخر حركة ${new Date(l.updatedAt || l.createdAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}`].filter(Boolean).join(' · ')}${idle(l) ? ' · <span class="ld-old">⏰ محدش كلمه من أكتر من يوم</span>' : ''}</div>
      ${l.details ? `<div>${esc(l.details)}</div>` : ''}${l.notes ? `<small class="muted">${esc(l.notes)}</small>` : ''}
      <div class="btns">${l.projectId ? `<button class="btn small ghost" data-open="${esc(l.projectId)}">🏗️ افتح المشروع</button>` : `<button class="btn small ok" data-convert="${esc(l.id)}">🏗️ تحويل لمشروع</button>`}<button class="btn small ghost" data-edit="${esc(l.id)}">تعديل</button></div>
    </div>`)).join('') || `<div class="empty">${all.length ? 'مفيش عملاء في المرحلة دي.' : 'لسه مفيش عملاء. اللي بيكلمك على الواتساب بيتسجل هنا لوحده، أو ضيف واحد بإيدك.'}</div>`}`;

  const again = async () => { await reload(); if (pane.isConnected) paneLeads(c, pane); };
  const save = async (p, msg) => { const r = await office.leadsUpsert(p); if (!r.ok) { toast(r.error, 5000); return; } LEADS_UI.editing = null; toast(msg); await again(); };
  const edit = (id) => { LEADS_UI.editing = id; paneLeads(c, pane); };
  $('#ldNew').onclick = () => edit('new');
  pane.querySelectorAll('[data-st]').forEach((b) => { b.onclick = () => { LEADS_UI.stage = b.dataset.st; paneLeads(c, pane); }; });
  pane.querySelectorAll('[data-stage]').forEach((x) => { x.onchange = () => save({ id: x.dataset.stage, stage: x.value }, `المرحلة: ${x.value} ✅`); });
  pane.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => edit(b.dataset.edit); });
  pane.querySelectorAll('[data-cancel]').forEach((b) => { b.onclick = () => edit(null); });
  pane.querySelectorAll('[data-save]').forEach((b) => {
    b.onclick = () => {
      const p = Object.fromEntries([...b.closest('.card').querySelectorAll('[data-k]')].map((x) => [x.dataset.k, x.value]));
      save(b.dataset.save ? { id: b.dataset.save, ...p } : p, 'اتحفظ ✅');
    };
  });
  // المسح بضغطتين (من غير شباك تأكيد)
  pane.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'متأكد؟ دوس تاني'; return; }
      await office.leadsRemove(b.dataset.del); LEADS_UI.editing = null; await again();
    };
  });
  pane.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openProjects(b.dataset.open); });
  pane.querySelectorAll('[data-convert]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      const r = await office.leadsConvert(b.dataset.convert);
      if (!r.ok) { toast(r.error, 5000); b.disabled = false; return; }
      toast(`🎉 بقى مشروع: ${r.project.name}`, 4000);
      await again();
      openProjects(r.project.id);
    };
  });
}
// حصل تغيير من برا الشاشة: ما نمسحش اللي إسلام بيكتبه
function refreshLeads(pane) { if (!LEADS_UI.editing) paneLeads(null, pane); }
