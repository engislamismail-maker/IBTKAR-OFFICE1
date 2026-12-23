/* global office, $, esc, toast, openModal, projectDetail, toggleMic, PS:writable, fileUrl */
// ===== 📝 تقرير الموقع اليومي: ملاحظات → مسودة من كريم → مراجعة واعتماد → PDF =====
const SR_LISTS = [['done', '✅ اللي خلص النهارده'], ['workers', '👷 العمالة'], ['materials', '🧱 الخامات'], ['issues', '⚠️ المشاكل والملاحظات'], ['tomorrow', '➡️ المطلوب بكرة']];
const srDay = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });

// القايمة جوه صفحة المشروع
async function siteReportsFill(p) {
  const list = await office.siteList(p.id);
  const box = $('#pSite');
  if (!box) return;
  box.innerHTML = `<h3 class="sec">📝 تقارير الموقع <button class="btn small" id="srNew">➕ تقرير النهارده</button></h3>
    ${list.length ? `<ul class="plain">${list.slice(0, 15).map((r) => `<li><b>${srDay(r.date)}</b> <span class="st ${r.status === 'approved' ? 'approved' : 'review'}">${r.status === 'approved' ? 'معتمد ✅' : 'مسودة'}</span> <small class="muted">${esc((r.summary || r.notes).slice(0, 80))}</small> <button class="btn small ghost" data-sr="${r.id}">فتح</button></li>`).join('')}</ul>` : '<p class="muted">لسه مفيش. اكتب أو قول ملاحظاتك وكريم يرتبها. ومن الموقع ابعت لبوسي على تليجرام: #موقع واسم المشروع وملاحظاتك.</p>'}`;
  $('#srNew').addEventListener('click', () => siteReportNew(p));
  box.querySelectorAll('[data-sr]').forEach((b) => b.addEventListener('click', () => siteReportOpen(p, b.dataset.sr)));
}

function siteReportNew(p, text = '') {
  openModal(`<h2>📝 تقرير موقع: ${esc(p.name)}</h2>
    <p class="hint">قول أو اكتب اللي شوفته في الموقع بأي ترتيب: اللي خلص، مين كان موجود، الخامات، المشاكل، والمطلوب بكرة.</p>
    <textarea id="srNotes" rows="7" style="width:100%" placeholder="مثلاً: خلصنا محارة الدور التاني، كان فيه ٤ محارين، وصل ٥٠ شيكارة أسمنت، فيه رشح في حمام الماستر، بكرة السباك ييجي ٩ الصبح">${esc(text)}</textarea>
    <div class="btns"><button class="btn ghost" id="srMic">🎤 قول ملاحظاتك</button><span class="spacer"></span><button class="btn ghost" id="srBack">⬅️ المشروع</button><button class="btn primary" id="srGo">خلّي كريم يرتبها</button></div>`);
  $('#srBack').addEventListener('click', () => projectDetail(p.id));
  $('#srMic').addEventListener('click', () => toggleMic($('#srMic'), $('#srNotes')));
  $('#srGo').addEventListener('click', async () => {
    const notes = $('#srNotes').value.trim();
    if (!notes) { toast('اكتب أو قول ملاحظاتك الأول'); return; }
    const b = $('#srGo');
    b.disabled = true; b.textContent = '⏳ كريم بيرتبها...';
    const r = await office.siteCreate({ projectId: p.id, notes });
    if (!r.report) { toast(r.error, 6000); b.disabled = false; b.textContent = 'خلّي كريم يرتبها'; return; }
    if (!r.ok) toast(`ملاحظاتك اتحفظت، بس كريم ما رتبهاش: ${r.error}`, 7000);
    if (b.isConnected) siteReportOpen(p, r.report.id); else if (r.ok) toast('📝 تقرير الموقع جاهز في صفحة المشروع');
  });
}

async function siteReportOpen(p, id) {
  const r = await office.siteGet(id);
  if (!r) { projectDetail(p.id); return; }
  const locked = r.status === 'approved';
  const area = (k, label, val, rows) => `<label class="field"><span>${label}</span><textarea data-f="${k}" rows="${rows}" ${locked ? 'readonly' : ''}>${esc(val)}</textarea></label>`;
  openModal(`<h2>📝 ${esc(p.name)} · ${srDay(r.date)} ${locked ? '<span class="badge">معتمد ✅</span>' : ''}</h2>
    ${r.written ? '' : '<p class="hint">⚠️ الملاحظات محفوظة ولسه ما اترتبتش. دوس "رتّبها تاني".</p>'}
    ${area('summary', 'الملخص', r.summary, 2)}
    ${SR_LISTS.map(([k, label]) => area(k, `${label} <small class="muted">(كل سطر بند)</small>`, r[k].join('\n'), Math.max(2, r[k].length))).join('')}
    ${r.photos.length ? `<div class="pphotos">${r.photos.map((f) => `<div class="pph"><img src="${fileUrl(f)}" alt="" /></div>`).join('')}</div>` : '<p class="muted">مفيش صور اتضافت للمشروع في اليوم ده.</p>'}
    <details><summary>ملاحظاتك الأصلية</summary><p style="white-space:pre-line">${esc(r.notes)}</p></details>
    <div class="btns"><button class="btn ghost" id="srBack">⬅️ المشروع</button><button class="btn ghost small" id="srDel">🗑️ مسح</button><span class="spacer"></span>
      ${locked ? '' : `<button class="btn ghost" id="srMore">➕ ملاحظات كمان</button>${r.written ? '' : '<button class="btn" id="srRetry">🔄 رتّبها تاني</button>'}<button class="btn ok" id="srOk">✅ اعتمد</button>`}
      <button class="btn ghost" id="srCopy">📋 نسخ</button><button class="btn primary" id="srPdf">📄 PDF</button></div>`);
  $('#modal .modal-card').classList.add('wide');
  const save = () => (locked ? null : office.siteUpdate({ id, patch: Object.fromEntries([...$('#modalBody').querySelectorAll('[data-f]')].map((t) => [t.dataset.f, t.value])) }));
  $('#srBack').addEventListener('click', async () => { await save(); projectDetail(p.id); });
  $('#srMore')?.addEventListener('click', async () => { await save(); siteReportNew(p); });
  $('#srRetry')?.addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = '⏳ كريم بيرتبها...';
    const x = await office.siteRewrite(id);
    if (!x.ok) toast(x.error, 6000);
    siteReportOpen(p, id);
  });
  $('#srOk')?.addEventListener('click', async () => {
    await save();
    PS = await office.siteApprove(id);
    toast('✅ التقرير اتعتمد واتسجل في المشروع');
    siteReportOpen(p, id);
  });
  $('#srCopy').addEventListener('click', async () => { await save(); await navigator.clipboard.writeText(await office.siteText(id)); toast('اتنسخ ✅'); });
  $('#srPdf').addEventListener('click', async (e) => {
    e.target.disabled = true;
    await save();
    const x = await office.sitePdf(id);
    toast(x.ok ? '📄 الـPDF جاهز' : x.error, 5000);
    e.target.disabled = false;
  });
  $('#srDel').addEventListener('click', async (e) => {
    if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'متأكد؟'; return; }
    await office.siteRemove(id); projectDetail(p.id);
  });
}
