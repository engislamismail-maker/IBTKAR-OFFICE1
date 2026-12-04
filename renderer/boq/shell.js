// شريط المشاريع والحسبات فوق حاسبة الكميات
(function () {
  const api = window.boq;
  if (!api || api.headless) return;
  const bar = document.getElementById('boqBar');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (t) => new Date(t).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
  let L = null;

  async function renderBar() {
    L = await api.list();
    const cur = L.calcs.find((c) => c.id === L.current);
    const proj = cur && L.projects.find((p) => p.id === cur.projectId);
    bar.innerHTML = `<b>🧮 حساب الكميات</b><span class="crumb">${proj ? `📁 ${esc(proj.name)} › ${esc(cur.name)}` : 'مفيش حسبة مفتوحة'}</span><span class="sp"></span>
      <button class="w" id="bAll">📂 كل المشاريع والحسبات</button>
      ${proj ? '<button id="bNew">➕ حسبة جديدة في نفس المشروع</button>' : ''}
      ${proj && api.quote ? '<button class="w" id="bQuote">🧾 اعمل عرض سعر</button>' : ''}
      <button id="bPrint">🖨️ طباعة</button>`;
    document.getElementById('bAll').onclick = openList;
    document.getElementById('bPrint').onclick = () => { api.flush(); api.print(); };
    const bq = document.getElementById('bQuote');
    if (bq) bq.onclick = async () => { api.flush(); bq.disabled = true; bq.textContent = 'بيجهز العرض...'; const r = await api.quote(); bq.disabled = false; bq.textContent = '🧾 اعمل عرض سعر'; if (!r.ok) alert(r.error); };
    const bn = document.getElementById('bNew');
    if (bn) bn.onclick = async () => { api.flush(); const r = await api.newCalc(proj.id, ''); await api.open(r.id); };
    if (!cur) openList();
  }

  async function openList() {
    api.flush();
    L = await api.list();
    const ov = document.createElement('div');
    ov.className = 'boq-ov';
    const projHtml = (p) => {
      const cs = L.calcs.filter((c) => c.projectId === p.id).sort((a, b) => b.updatedAt - a.updatedAt);
      return `<div class="proj"><div class="ph"><b>📁 ${esc(p.name)}</b><button data-newc="${p.id}" class="p">➕ حسبة جديدة</button><button data-ren="project:${p.id}">✏️</button><button class="x" data-del="project:${p.id}">🗑️</button></div>
        ${cs.map((c) => `<div class="calc ${c.id === L.current ? 'cur' : ''}"><span>🧮 ${esc(c.name)} ${c.by ? `<small>· عملها ${esc(c.by)}</small>` : ''}</span><small>${when(c.updatedAt)}${c.total ? ` · ${Math.round(c.total).toLocaleString('en-US')} ج` : ''}</small>
          <button data-open="${c.id}" class="p">افتح</button><button data-copy="${p.id}:${c.id}">نسخة</button><button data-ren="calc:${c.id}">✏️</button><button class="x" data-del="calc:${c.id}">🗑️</button></div>`).join('') || '<div class="empty">لسه مفيش حسبات في المشروع ده.</div>'}</div>`;
    };
    ov.innerHTML = `<div class="box"><h2>📂 مشاريع حساب الكميات</h2>
      <div class="row"><input id="npName" placeholder="اسم مشروع جديد، مثلاً: نيو جيزة"><button class="p" id="npGo">➕ مشروع جديد</button>${L.current ? '<button id="ovClose">رجوع</button>' : ''}</div>
      ${L.projects.slice().sort((a, b) => b.at - a.at).map(projHtml).join('') || '<div class="empty">اعمل أول مشروع من فوق.</div>'}</div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.querySelector('#ovClose')?.addEventListener('click', close);
    ov.querySelector('#npGo').onclick = async () => {
      const name = ov.querySelector('#npName').value.trim();
      if (!name) { ov.querySelector('#npName').focus(); return; }
      const p = await api.newProject(name);
      const c = await api.newCalc(p.id, '');
      await api.open(c.id);
    };
    ov.querySelector('#npName').addEventListener('keydown', (e) => { if (e.key === 'Enter') ov.querySelector('#npGo').click(); });
    ov.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => api.open(b.dataset.open); });
    ov.querySelectorAll('[data-newc]').forEach((b) => { b.onclick = async () => { const c = await api.newCalc(b.dataset.newc, ''); await api.open(c.id); }; });
    ov.querySelectorAll('[data-copy]').forEach((b) => { b.onclick = async () => { const [pid, cid] = b.dataset.copy.split(':'); const c = await api.newCalc(pid, '', cid); await api.open(c.id); }; });
    ov.querySelectorAll('[data-ren]').forEach((b) => {
      b.onclick = async () => {
        const [kind, id] = b.dataset.ren.split(':');
        const row = b.parentElement;
        const old = kind === 'project' ? L.projects.find((p) => p.id === id).name : L.calcs.find((c) => c.id === id).name;
        row.innerHTML = `<input value="${esc(old)}"><button class="p">حفظ</button>`;
        const inp = row.querySelector('input');
        inp.focus(); inp.select();
        const go = async () => { if (inp.value.trim()) await api.rename(kind, id, inp.value.trim()); close(); renderBar(); openList(); };
        row.querySelector('button').onclick = go;
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      };
    });
    ov.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'متأكد؟ دوس تاني'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = '🗑️'; } }, 4000); return; }
        const [kind, id] = b.dataset.del.split(':');
        const r = await api.remove(kind, id);
        if (r.reload) return;
        close(); renderBar(); openList();
      };
    });
  }

  renderBar();
})();
