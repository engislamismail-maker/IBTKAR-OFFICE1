/* global office, $, esc, egp, toast, PS */
// ===== 🧮 حساب الكميات جوه كل مشروع =====
// كل الحسبات المربوطة بالمشروع (بالربط أو بنفس الاسم)، حسبة جديدة مربوطة، التفاصيل، وعرض سعر PDF من كل البنود أو المختار.

async function projectBoqTab(p, box) {
  if (!box) return;
  box.innerHTML = '<p class="muted">بيحمّل الحسبات...</p>';
  const r = await office.boqForProject(p.id);
  const d = (t) => new Date(t).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  box.innerHTML = `
    <div class="btns" style="margin-bottom:10px">
      <input id="pbName" placeholder="اسم الحسبة، مثلًا: نقاشة الدور الأول" style="flex:1;min-width:200px" />
      <button class="btn primary small" id="pbNew">➕ حسبة جديدة للمشروع ده</button>
    </div>
    ${r.calcs.length ? r.calcs.map((c) => `<div class="card pb-calc" data-calc="${c.id}">
        <h4>🧮 ${esc(c.name)} ${c.total ? `<span class="pb-total">${egp(c.total)}</span>` : ''}</h4>
        <div class="meta">${d(c.updatedAt)}${c.by ? ` · ${esc(c.by)}` : ''}${c.project && c.project.trim() !== p.name.trim() ? ` · من "${esc(c.project)}"` : ''}${c.quoteId ? ' · 🧾 ليها عرض سعر' : ''}</div>
        <div class="btns"><button class="btn small" data-pb="open">✏️ افتح في الحاسبة</button><button class="btn small ghost" data-pb="details">📊 الإجماليات والبنود</button><button class="btn small ok" data-pb="pdf">🧾 عرض سعر PDF</button></div>
        <div class="pb-details" hidden></div></div>`).join('') : `<div class="empty">مفيش حسبات مربوطة بـ"${esc(p.name)}" لسه. دوس "حسبة جديدة" وهتفتح الحاسبة مربوطة بالمشروع.</div>`}
    ${r.unlinked.length ? `<details class="pb-link"><summary class="muted">🔗 فيه ${r.unlinked.length} مشروع في الحاسبة مش مربوط بأي مشروع، تربط واحد منهم هنا؟</summary>
      ${r.unlinked.map((u) => `<div class="row"><span style="flex:1">🧮 ${esc(u.name)} <small class="muted">(${u.calcs} حسبة)</small></span><button class="btn small ghost" data-link="${u.id}">اربطه بـ ${esc(p.name)}</button></div>`).join('')}</details>` : ''}`;
  const reloadTab = () => projectBoqTab(p, box);
  $('#pbNew').onclick = async () => {
    const r2 = await office.boqNewForProject({ id: p.id, name: $('#pbName').value.trim() });
    if (!r2.ok) { toast(r2.error); return; }
    toast('الحاسبة اتفتحت على حسبة جديدة مربوطة بالمشروع ✅'); setTimeout(reloadTab, 800);
  };
  box.querySelectorAll('[data-link]').forEach((b) => b.addEventListener('click', async () => { await office.boqLink({ boqProjectId: b.dataset.link, officeId: p.id }); reloadTab(); }));
  box.querySelectorAll('.pb-calc').forEach((card) => {
    const id = card.dataset.calc;
    const det = card.querySelector('.pb-details');
    card.querySelectorAll('[data-pb]').forEach((b) => b.addEventListener('click', async () => {
      const a = b.dataset.pb;
      if (a === 'open') { await office.boqOpenCalc(id); return; }
      if (a === 'pdf') {
        b.disabled = true; b.textContent = '⏳...';
        const q = await office.boqQuoteFrom({ id, pdf: true });
        b.disabled = false; b.textContent = '🧾 عرض سعر PDF';
        if (!q.ok) toast(q.error, 6000);
        return;
      }
      if (!det.hidden) { det.hidden = true; return; }
      det.hidden = false; det.innerHTML = '<p class="muted">بيحسب...</p>';
      const x = await office.boqDetails(id);
      if (!x.ok) { det.innerHTML = `<p class="msg err">${esc(x.error)}</p>`; return; }
      const items = x.items.filter((it) => it.cost > 0);
      det.innerHTML = `
        ${items.length ? `<table class="q-table"><thead><tr><th></th><th>البند</th><th>التكلفة</th></tr></thead><tbody>
          ${items.map((it) => `<tr><td><input type="checkbox" data-i="${it.i}" checked></td><td>${esc(it.name)}</td><td>${egp(it.cost)}</td></tr>`).join('')}
          <tr class="tot"><td></td><td><b>الإجمالي</b></td><td><b>${egp(x.total)}</b></td></tr></tbody></table>
          <div class="btns"><button class="btn small ok" data-sel="pdf">🧾 عرض سعر PDF للبنود المختارة</button><button class="btn small ghost" data-sel="edit">✏️ عرض سعر أعدّله الأول</button></div>` : '<p class="muted">الحسبة لسه مفيهاش أسعار. افتحها وحط الأسعار.</p>'}
        <details><summary class="muted">الملخص كله</summary><pre class="pb-sum">${esc(x.summary || '')}</pre></details>`;
      det.querySelectorAll('[data-sel]').forEach((sb) => sb.addEventListener('click', async () => {
        const pick = [...det.querySelectorAll('input[data-i]:checked')].map((c) => Number(c.dataset.i));
        if (!pick.length) { toast('اختار بند واحد على الأقل'); return; }
        const q = await office.boqQuoteFrom({ id, pick, pdf: sb.dataset.sel === 'pdf' });
        if (!q.ok) toast(q.error, 6000);
      }));
    }));
  });
}
