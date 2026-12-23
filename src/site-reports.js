// 📝 تقرير الموقع اليومي: ملاحظات إسلام (كتابة أو صوت أو تليجرام) → مسودة مرتبة من كريم → مراجعة → PDF
const fs = require('fs');
const path = require('path');
const { norm } = require('./scripted');

const LISTS = [
  ['done', 'اللي خلص النهارده', '✅'],
  ['workers', 'العمالة', '👷'],
  ['materials', 'الخامات', '🧱'],
  ['issues', 'المشاكل والملاحظات', '⚠️'],
  ['tomorrow', 'المطلوب بكرة', '➡️'],
];
const SCHEMA = {
  type: 'object',
  properties: { summary: { type: 'string' }, ...Object.fromEntries(LISTS.map(([k]) => [k, { type: 'array', items: { type: 'string' } }])) },
  required: ['summary', ...LISTS.map(([k]) => k)],
};
const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// كلمات في أسامي مشاريع كتير، فما تكفيش لوحدها
const GENERIC = new Set(['شقه', 'فيلا', 'مشروع', 'محل', 'مكتب', 'مطبخ', 'حمام', 'عماره', 'الدور', 'دور']);
const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => String(x).replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 40);
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayLong = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

class SiteReports {
  constructor(store, projects) {
    this.store = store;
    this.projects = projects;
    this.dir = path.join(store.dir, 'site-reports');
    fs.mkdirSync(this.dir, { recursive: true });
    if (!Array.isArray(store.data.siteReports)) store.data.siteReports = [];
  }

  get all() { return this.store.data.siteReports; }
  get(id) { return this.all.find((r) => r.id === id); }
  list(projectId) { return this.all.filter((r) => r.projectId === projectId).sort((a, b) => b.at - a.at); }

  // ملاحظات جديدة لنفس المشروع في نفس اليوم بتتضاف على المسودة المفتوحة. التقرير المعتمد ما بيتلمسش
  addNotes(projectId, notes, source = 'app') {
    const p = this.projects.get(projectId);
    const text = String(notes || '').trim();
    if (!p) throw new Error('المشروع مش موجود.');
    if (!text) throw new Error('اكتب أو قول ملاحظاتك الأول.');
    const date = dayOf(Date.now());
    let r = this.all.find((x) => x.projectId === projectId && x.date === date && x.status === 'draft');
    if (r) r.notes = `${r.notes}\n${text}`;
    else {
      r = { id: `sr${Date.now()}${Math.random().toString(36).slice(2, 5)}`, projectId, date, notes: text, source, status: 'draft', written: false, summary: '', at: Date.now(), ...Object.fromEntries(LISTS.map(([k]) => [k, []])) };
      this.all.push(r);
    }
    r.updatedAt = Date.now();
    this.store.save();
    return r;
  }

  async write(brain, r) {
    const p = this.projects.get(r.projectId);
    const prompt = [
      `اعمل تقرير الموقع اليومي لمشروع "${p.name}" (${dayLong(r.date)}) من كلام إسلام ده:`,
      `<ملاحظات>\n${r.notes}\n</ملاحظات>`,
      r.written ? `\nدي المسودة الحالية، وممكن إسلام يكون عدّل فيها بإيده. سيب تعديلاته وضيف عليها الجديد:\n${this.text(r)}` : '',
      '',
      '- summary: سطرين بالكتير. باقي الخانات بنود قصيرة، كل بند معلومة واحدة.',
      '- اكتب اللي إسلام قاله بس. ما تألفش كميات ولا أسامي ولا نسب إنجاز ولا مواعيد. الخانة اللي ما اتكلمش فيها سيبها فاضية.',
      '- لغة مصرية مهنية واضحة، والأرقام والمصطلحات زي ما هي.',
    ].filter(Boolean).join('\n');
    const x = await brain.structured('kareem', prompt, SCHEMA, { effort: 'low', timeoutMs: 3 * 60 * 1000 });
    r.summary = String(x.summary || '').trim();
    for (const [k] of LISTS) r[k] = lines(x[k]);
    r.written = true;
    r.updatedAt = Date.now();
    this.store.save();
    return r;
  }

  update(id, patch = {}) {
    const r = this.get(id);
    if (!r) return null;
    if (patch.summary !== undefined) r.summary = String(patch.summary).trim();
    for (const [k] of LISTS) if (patch[k] !== undefined) r[k] = lines(patch[k]);
    r.updatedAt = Date.now();
    this.store.save();
    return r;
  }

  approve(id) {
    const r = this.get(id);
    if (!r) return null;
    if (r.status !== 'approved') {
      r.status = 'approved';
      this.projects.addLog(r.projectId, `📝 تقرير موقع: ${r.summary || r.done[0] || 'اتعتمد'}`);
    }
    this.store.save();
    return r;
  }

  remove(id) { this.store.data.siteReports = this.all.filter((r) => r.id !== id); this.store.save(); }

  text(r) {
    const out = [r.summary];
    for (const [k, label, icon] of LISTS) if (r[k].length) out.push('', `${icon} ${label}`, ...r[k].map((x) => `- ${x}`));
    return out.join('\n').trim();
  }

  // صور المشروع اللي اتضافت في يوم التقرير
  photos(r) { return (this.projects.get(r.projectId)?.photos || []).filter((x) => dayOf(x.at) === r.date && fs.existsSync(x.path)).slice(0, 8); }

  // "#موقع فيلا التجمع خلصنا المحارة": بندوّر على اسم المشروع جوه الكلام
  match(text) {
    const words = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const active = this.projects.list().filter((p) => !p.done);
    const t = ` ${words(text).join(' ')} `;
    const full = active.filter((p) => words(p.name).length && t.includes(` ${words(p.name).join(' ')} `)).sort((a, b) => b.name.length - a.name.length);
    if (full.length) return full[0];
    // جزء من الاسم في أول الكلام: لازم يطلع مشروع واحد بس وبكلمة مميزة (مش "شقة" أو "فيلا")، وإلا نسأل
    const head = new Set(words(text).slice(0, 5).filter((w) => w.length >= 3 && !GENERIC.has(w)));
    const score = active.map((p) => ({ p, n: words(p.name).filter((w) => head.has(w)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
    return score.length && (score.length === 1 || score[0].n > score[1].n) ? score[0].p : null;
  }

  html(r, logo, images) {
    const p = this.projects.get(r.projectId);
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
      @page { size: A4; margin: 14mm 12mm; }
      body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #2a211d; margin: 0; font-size: 13.5px; line-height: 1.7; }
      .top { display: flex; justify-content: space-between; align-items: center; border-bottom: 4px solid #c2185b; padding-bottom: 12px; }
      .top img { height: 60px; } .top h1 { margin: 0; color: #c2185b; font-size: 24px; } .top small { color: #7a6a64; }
      .info { background: #fbf4f6; border-radius: 10px; padding: 10px 16px; margin: 14px 0; } .info b { color: #7a6a64; font-weight: 600; }
      .sum { font-size: 15px; margin: 0 0 8px; white-space: pre-line; }
      section { break-inside: avoid; } h2 { font-size: 15px; color: #c2185b; margin: 14px 0 4px; } ul { margin: 0; padding-inline-start: 20px; }
      .ph { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 8px; } .ph img { width: 100%; height: 62mm; object-fit: cover; border-radius: 8px; break-inside: avoid; }
      .sign { margin-top: 30px; color: #7a6a64; }
    </style></head><body>
      <div class="top"><img src="${logo}" alt="IBTKAR" /><div><h1>تقرير موقع يومي</h1><small>${esc(dayLong(r.date))}</small></div></div>
      <div class="info"><b>المشروع:</b> ${esc(p?.name)}${p?.client ? ` · <b>العميل:</b> ${esc(p.client)}` : ''}${p?.location ? ` · <b>المكان:</b> ${esc(p.location)}` : ''}</div>
      ${r.summary ? `<p class="sum">${esc(r.summary)}</p>` : ''}
      ${LISTS.filter(([k]) => r[k].length).map(([k, label]) => `<section><h2>${label}</h2><ul>${r[k].map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`).join('')}
      ${images.length ? `<h2>صور اليوم</h2><div class="ph">${images.map((s) => `<img src="${s}" alt="" />`).join('')}</div>` : ''}
      <div class="sign">م. إسلام حمودة · ابتكار</div>
    </body></html>`;
  }
}

module.exports = { SiteReports, LISTS };
