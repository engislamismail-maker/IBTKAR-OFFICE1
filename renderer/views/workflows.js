/* global office, S, $, esc, byId, toast, reload, openModal, closeModal */
// ===== ⚡ شاشة الـ Workflows المرئية + ربط n8n المحلي =====

const WF_UI = { tab: 'list', selectedId: null, list: [], runs: [], n8n: null };
const NODE_ICON = { trigger: '⚡', condition: '🔀', ai: '🤖', action: '⚙️', approval: '🛡️' };
const ST_BADGE = {
  pending: ['⏳', 'مستني'],
  running: ['🔄', 'شغال...'],
  done: ['✅', 'تم'],
  waiting: ['🔔', 'مستني موافقتك'],
  waiting_approval: ['🔔', 'مستني موافقتك'],
  skipped: ['⏭️', 'اتخطى'],
  error: ['❌', 'خطأ'],
};

function wfIsOpen() { return !$('#modal').hidden && !!$('#wfRoot'); }

async function openWorkflows(focusId = null) {
  if (focusId) WF_UI.selectedId = focusId;
  const r = await office.wfState();
  WF_UI.list = r.workflows || [];
  WF_UI.runs = r.runs || [];
  WF_UI.n8n = r.n8n || null;
  if (!WF_UI.selectedId && WF_UI.list.length) WF_UI.selectedId = WF_UI.list[0].id;
  renderWorkflowsModal();
}

// حدث من البرنامج: نحدّث الشاشة لو مفتوحة بس، ومن غير ما نمسح اللي إسلام بيكتبه
async function refreshWorkflows() {
  if (!wfIsOpen()) return;
  const r = await office.wfState();
  if (!wfIsOpen()) return;
  Object.assign(WF_UI, { list: r.workflows || [], runs: r.runs || [], n8n: r.n8n || null });
  const act = document.activeElement;
  const focus = act?.closest('#wfRoot') && act.id ? { id: act.id, at: act.selectionStart } : null;
  const typed = [...$('#wfRoot').querySelectorAll('.wf-form [id]')].map((x) => [x.id, x.type === 'checkbox' ? 'checked' : 'value', x.type === 'checkbox' ? x.checked : x.value]);
  renderWorkflowsModal();
  for (const [id, k, v] of typed) { const x = $(`#${id}`); if (x) x[k] = v; }
  const back = focus && $(`#${focus.id}`);
  if (back) { back.focus(); if (focus.at != null && back.setSelectionRange) back.setSelectionRange(focus.at, focus.at); }
}

function renderWorkflowFlow(wf, run = null) {
  const nodes = run ? run.steps : wf.nodes;
  return `<div class="wf-flow">
    ${nodes.map((n, i) => {
      const st = n.status || 'idle';
      const badge = ST_BADGE[st] ? `<span class="wf-st ${st}">${ST_BADGE[st][0]} ${ST_BADGE[st][1]}${n.ms ? ` · ${(n.ms / 1000).toFixed(1)}s` : ''}</span>` : '';
      return `${i > 0 ? '<div class="wf-arrow">←</div>' : ''}
        <div class="wf-node ${n.kind} ${st}">
          <div class="wf-nh"><span>${NODE_ICON[n.kind] || '•'}</span><b>${esc(n.label)}</b></div>
          ${n.charId ? `<small class="muted">الموظف: ${esc(byId(n.charId)?.name || n.charId)}</small>` : ''}
          ${badge}
          ${n.note ? `<div class="wf-note">${esc(n.note)}</div>` : ''}
        </div>`;
    }).join('')}
  </div>`;
}

function wfInputForm(wf) {
  if (wf.id === 'wf_kiro_competitor_radar') {
    return `<div class="wf-form">
      <input id="wfFocus" placeholder="محور البحث اليومي (اختياري — مثلاً: منافسين تشطيب الشيخ زايد، ريلز مطابخ ودريسنج، جيمات)" />
    </div>`;
  }
  if (wf.id === 'wf_kareem_cad_boq') {
    return `<div class="wf-form">
      <input id="wfProj" placeholder="اسم المشروع (مثلاً: فيلا 33 نيو جيزة)" />
      <div style="display:flex;gap:8px;align-items:center">
        <input id="wfHeight" type="number" step="0.1" placeholder="3.0" style="width:140px" title="ارتفاع السقف بالمتر" />
        <small class="muted">ارتفاع السقف الصافي (متر). فاضي = 3 م افتراضي</small>
        <label class="chip" style="margin-inline-start:auto"><input type="checkbox" id="wfCoastal" /> مشروع ساحل شمالي (جبس أخضر كامل)</label>
      </div>
    </div>`;
  }
  if (wf.id === 'wf_business_radar') {
    return `<div class="wf-form">
      <input id="wfTopic" placeholder="محور بحث السوق قبل الاجتماع (اختياري — سيبه فاضي لتقرير السوق المصري الشامل)" />
    </div>`;
  }
  if (wf.id === 'wf_lead_intake') {
    return `<div class="wf-form">
      <input id="wfName" placeholder="اسم العميل" />
      <input id="wfPhone" placeholder="رقم الواتساب (01xxxxxxxxx)" dir="ltr" />
      <input id="wfLoc" placeholder="المنطقة / الكومباوند (مثلاً: زايد، رأس الحكمة)" />
      <textarea id="wfDetails" rows="2" placeholder="تفاصيل طلبه (مساحة، حالة الوحدة، ملاحظات)"></textarea>
    </div>`;
  }
  if (wf.id === 'wf_kiro_reel') {
    return `<div class="wf-form">
      <textarea id="wfIdea" rows="2" placeholder="اكتب فكرة الريل أو الصق لينك تمبلت إنستجرام..."></textarea>
    </div>`;
  }
  if (wf.id === 'wf_site_update') {
    return `<div class="wf-form">
      <input id="wfProj" placeholder="اسم المشروع (أو اسم جروب العميل على الواتساب)" />
      <textarea id="wfNotes" rows="2" placeholder="إيه اللي خلص الأسبوع ده في الموقع وإيه خطة الأسبوع الجاي؟"></textarea>
    </div>`;
  }
  if (wf.id === 'wf_cad_plan_boq') {
    return `<div class="wf-form">
      <input id="wfProj" placeholder="اسم المشروع / الفيلا" />
      <textarea id="wfReq" rows="2" placeholder="المطلوب بالتفصيل (مثلاً: تقسيمة مطبخ 4x3.5م + دريسنج ماستر 3x2.6م مع توزيع كهرباء)"></textarea>
    </div>`;
  }
  return '<p class="hint">يشتغل تلقائياً على بيانات الحسابات والـ BOQ الحالية بدون مدخلات.</p>';
}

function wfCollectInput(wf) {
  if (wf.id === 'wf_kiro_competitor_radar') return { focus: $('#wfFocus')?.value };
  if (wf.id === 'wf_kareem_cad_boq') return { project: $('#wfProj')?.value, ceilingHeightM: Number($('#wfHeight')?.value) || 0, coastal: !!$('#wfCoastal')?.checked };
  if (wf.id === 'wf_business_radar') return { topic: $('#wfTopic')?.value };
  if (wf.id === 'wf_lead_intake') return { name: $('#wfName')?.value, phone: $('#wfPhone')?.value, location: $('#wfLoc')?.value, details: $('#wfDetails')?.value };
  if (wf.id === 'wf_kiro_reel') return { idea: $('#wfIdea')?.value };
  if (wf.id === 'wf_site_update') return { project: $('#wfProj')?.value, notes: $('#wfNotes')?.value };
  if (wf.id === 'wf_cad_plan_boq') return { project: $('#wfProj')?.value, request: $('#wfReq')?.value };
  return {};
}

function renderWorkflowsModal() {
  const wf = WF_UI.list.find((x) => x.id === WF_UI.selectedId) || WF_UI.list[0];
  const lastRun = wf?.lastRun || null;
  const outBtns = (lastRun?.outputs || []).map((p) => {
    const nm = String(p).split(/[\\/]/).pop();
    return `<button class="btn small ok" data-openfile="${esc(p)}">📄 افتح ${esc(nm)}</button>`;
  }).join('');

  openModal(`<div id="wfRoot" class="wf-root">
    <div class="cal-top">
      <h2>⚡ الـ Workflows والأتمتة</h2>
      <div class="seg">
        <button data-wft="list" class="${WF_UI.tab === 'list' ? 'on' : ''}">المسارات (${WF_UI.list.length})</button>
        <button data-wft="runs" class="${WF_UI.tab === 'runs' ? 'on' : ''}">سجل التشغيل (${WF_UI.runs.length})</button>
        <button data-wft="n8n" class="${WF_UI.tab === 'n8n' ? 'on' : ''}">🔗 ربط n8n المحلي</button>
      </div>
    </div>
    ${WF_UI.tab === 'list' && wf ? `
      <div class="wf-layout">
        <div class="wf-sidebar">
          ${WF_UI.list.map((w) => `<button class="wf-item ${w.id === wf.id ? 'on' : ''}" data-wf="${w.id}">
            <b>${esc(w.name)}</b>
            <small class="muted">${esc(byId(w.owner)?.name || w.owner)} · ${w.enabled ? '🟢 مفعّل' : '⏸️ متوقف'}</small>
          </button>`).join('')}
        </div>
        <div class="wf-detail">
          <div class="row" style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
            <h3 style="margin:0">${esc(wf.name)}</h3>
            <span class="spacer"></span>
            <label class="chip"><input type="checkbox" id="wfToggle" ${wf.enabled ? 'checked' : ''} /> مفعّل</label>
          </div>
          <p class="hint">${esc(wf.description)}</p>
          ${renderWorkflowFlow(wf, lastRun)}
          <div class="card" style="margin-top:12px">
            <h4>▶️ تشغيل فوري (Execute)</h4>
            ${wfInputForm(wf)}
            <div class="btns">
              <button class="btn primary" id="wfRunBtn" ${lastRun?.status === 'running' ? 'disabled' : ''}>${lastRun?.status === 'running' ? '⏳ شغال...' : '▶️ شغّل الـ Workflow دلوقتي'}</button>
            </div>
          </div>
          ${lastRun?.summary ? `<div class="card"><h4>📋 آخر نتيجة (${new Date(lastRun.startedAt).toLocaleString('ar-EG')})</h4>
            ${outBtns ? `<div class="btns" style="margin-bottom:8px">${outBtns}</div>` : ''}
            <div style="white-space:pre-line;max-height:280px;overflow:auto">${esc(lastRun.summary)}</div></div>` : ''}
        </div>
      </div>
    ` : WF_UI.tab === 'runs' ? `
      <div class="wf-runs">
        ${WF_UI.runs.map((r) => `<div class="card">
          <div class="row" style="display:flex;gap:8px;align-items:center">
            <b>${esc(r.name)}</b>
            <span class="wf-st ${r.status}">${ST_BADGE[r.status]?.[0] || ''} ${ST_BADGE[r.status]?.[1] || r.status}</span>
            <small class="muted" style="margin-inline-start:auto">${esc(r.source)} · ${new Date(r.startedAt).toLocaleString('ar-EG')}</small>
          </div>
          ${r.summary ? `<p style="margin:6px 0 0;white-space:pre-line">${esc(r.summary.slice(0, 500))}</p>` : ''}
          ${r.error ? `<p class="msg err" style="margin:6px 0 0">${esc(r.error)}</p>` : ''}
        </div>`).join('') || '<div class="empty">لسه مفيش تشغيلات.</div>'}
      </div>
    ` : `
      <div class="card">
        <h4>🔗 توصيل n8n المجاني على كمبيوتر المكتب (Self-Hosted)</h4>
        <p class="hint">شغّل n8n مجاناً على جهازك (<code>npx n8n</code>) واستورد ملف <code>n8n/ibtkar-lead-intake-workflow.json</code>، وحط البيانات دي في عقدة HTTP Request:</p>
        <label class="field"><span>Webhook URL (POST)</span><input readonly dir="ltr" value="${esc(WF_UI.n8n?.webhookUrl || '')}" /></label>
        <label class="field"><span>Header: <code>x-ibtkar-secret</code></span><input readonly dir="ltr" value="${esc(WF_UI.n8n?.secret || '')}" /></label>
        <p class="hint">الـ Workflows المدعومة في حقل <code>workflow</code>: <code>${esc((WF_UI.n8n?.supportedWorkflows || []).join(', '))}</code></p>
      </div>
    `}
  </div>`);
  $('#modal .modal-card').classList.add('wide');
  const root = $('#wfRoot');
  root.querySelectorAll('[data-wft]').forEach((b) => b.addEventListener('click', () => { WF_UI.tab = b.dataset.wft; renderWorkflowsModal(); }));
  root.querySelectorAll('[data-wf]').forEach((b) => b.addEventListener('click', () => { WF_UI.selectedId = b.dataset.wf; renderWorkflowsModal(); }));
  root.querySelectorAll('[data-openfile]').forEach((b) => b.addEventListener('click', () => office.openOutput(b.dataset.openfile)));
  $('#wfToggle')?.addEventListener('change', async (e) => { await office.wfToggle({ id: wf.id, enabled: e.target.checked }); openWorkflows(wf.id); });
  $('#wfRunBtn')?.addEventListener('click', async (e) => {
    const btn = e.target;
    btn.disabled = true; btn.textContent = '⏳ شغال...';
    const r = await office.wfRun({ id: wf.id, input: wfCollectInput(wf) });
    if (!r.ok) toast(r.error || 'حصل خطأ في التشغيل', 6000);
    else toast(r.run?.status === 'waiting_approval' ? '🔔 جاهز ومستني مراجعتك' : '✅ الـ Workflow خلص بنجاح!', 4000);
    await reload();
    if (wfIsOpen()) openWorkflows(wf.id);
  });
}
