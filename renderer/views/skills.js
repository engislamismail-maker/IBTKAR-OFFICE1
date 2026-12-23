/* global office, $, esc, toast, renderDrawer */
// ===== 🧠 تاب المهارات والتطوير الذاتي جوه درج كل موظف =====

async function paneSkills(c, pane) {
  pane.innerHTML = '<div class="empty">بيحمّل المهارات...</div>';
  const r = await office.skillsList(c.id);
  if (!pane.isConnected) return; // إسلام فتح تاب تاني
  const items = r.skills || [];
  pane.innerHTML = `
    <div class="card">
      <h4>🔍 طوّر مهارة ${esc(c.name)} بالبحث الذاتي</h4>
      <p class="hint">اكتب موضوع هندسي أو تسويقي أو بيعي، وهيدور على الويب ويحفظ الخلاصة العملية للسوق المصري في مهاراته بالتاريخ والمصدر.</p>
      <div class="row" style="display:flex;gap:6px;margin-top:6px">
        <input id="skTopic" style="flex:1" placeholder="مثلاً: أحدث مقاسات وإكسسوارات المطابخ 2026 أو هوكات ريلز الديكور" />
        <button class="btn primary small" id="skResearch">🔍 ابحث وحدّث</button>
      </div>
    </div>
    <h3 class="sec">📚 المهارات المحفوظة (${items.length})</h3>
    ${items.map((s) => `<div class="card sk-card" data-sk="${esc(s.id)}">
      <div style="display:flex;align-items:center;gap:8px">
        <b>🧠 ${esc(s.title)}</b>
        <span class="spacer"></span>
        <button class="btn small ghost" data-open="${esc(s.id)}">قراءة / تعديل</button>
      </div>
      <div class="meta">${esc(s.meta || s.file)}</div>
      <div class="sk-editor" hidden></div>
    </div>`).join('') || '<div class="empty">لسه مفيش مهارات متسجلة.</div>'}`;

  $('#skResearch').onclick = async (e) => {
    const topic = $('#skTopic').value.trim();
    if (!topic) { toast('اكتب الموضوع اللي عايزه يبحث فيه'); return; }
    e.target.disabled = true; e.target.textContent = '⏳ بيبحث...';
    const res = await office.skillsResearch({ charId: c.id, topic });
    if (!res.ok) toast(res.error || 'ما قدرش يحدّث المهارة', 6000);
    else toast(`✅ ${c.name} خلّص البحث وحدّث مهاراته!`, 4000);
    if (pane.isConnected) paneSkills(c, pane);
  };

  pane.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.dataset.open;
    const ed = btn.closest('.sk-card').querySelector('.sk-editor');
    if (!ed.hidden) { ed.hidden = true; return; }
    ed.hidden = false; ed.innerHTML = '<small class="muted">بيفتح...</small>';
    const data = await office.skillsRead({ charId: c.id, name: id });
    if (!ed.isConnected) return;
    if (!data?.content) { ed.innerHTML = '<small class="muted">الملف فاضي</small>'; return; }
    ed.innerHTML = `<textarea rows="12" style="width:100%;margin-top:8px">${esc(data.content)}</textarea>
      <div class="btns"><button class="btn ok small" data-save="1">💾 حفظ التعديل</button></div>`;
    ed.querySelector('[data-save]').onclick = async () => {
      const content = ed.querySelector('textarea').value;
      await office.skillsSave({ charId: c.id, name: id, content });
      toast('اتحفظت المهارة ✅');
      if (pane.isConnected) paneSkills(c, pane);
    };
  }));
}
