// 💼 العملاء المحتملين (Leads): قايمة واحدة بتتملي من الـ Workflow ومن الواتساب ومن مو، وبتتحول لمشروع بضغطة
const STAGES = ['جديد', 'تواصل', 'معاينة', 'عرض سعر', 'متابعة', 'تعاقد', 'مرفوض'];
const CLOSED = new Set(['تعاقد', 'مرفوض']);
// 01xxxxxxxxx و +201xxxxxxxxx و 00201xxxxxxxxx نفس الرقم
const phoneKey = (p) => String(p || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '').replace(/^00/, '').replace(/^20(?=1\d{9}$)/, '0');
const FIELDS = { name: 120, phone: 40, chat: 120, location: 160, details: 2000, notes: 2000, owner: 20 };

class Leads {
  constructor(store, projects) {
    this.store = store;
    this.projects = projects;
    if (!Array.isArray(store.data.leads)) store.data.leads = [];
    for (const l of this.all) if (!STAGES.includes(l.stage)) l.stage = l.stage === 'New' || !l.stage ? 'جديد' : 'متابعة';
  }

  get all() { return this.store.data.leads; }
  get(id) { return this.all.find((l) => l.id === id); }
  list() { return [...this.all].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); }

  find({ phone, chat } = {}) {
    const k = phoneKey(phone);
    const c = String(chat || '').trim();
    return this.all.find((l) => (k && phoneKey(l.phone) === k) || (c && l.chat === c) || (k && phoneKey(l.chat) === k)) || null;
  }

  // بيحدّث الموجود (بالـ id أو الرقم أو الشات) أو بيضيف جديد
  upsert(p = {}) {
    let l = p.id ? this.get(p.id) : this.find(p);
    const isNew = !l;
    if (p.id && !l) throw new Error('العميل ده مش موجود.');
    if (p.stage !== undefined && !STAGES.includes(p.stage)) throw new Error(`المرحلة لازم تكون واحدة من: ${STAGES.join(' | ')}`);
    const clean = {};
    for (const [k, max] of Object.entries(FIELDS)) if (p[k] !== undefined) clean[k] = String(p[k] || '').trim().slice(0, max);
    if (isNew) {
      if (!clean.name && !clean.phone && !clean.chat) throw new Error('اكتب اسم العميل أو رقمه.');
      l = { id: `ld${Date.now()}${Math.random().toString(36).slice(2, 5)}`, name: '', phone: '', chat: '', location: '', details: '', stage: 'جديد', owner: 'mo', source: String(p.source || 'manual'), createdAt: Date.now() };
      this.all.push(l);
    }
    Object.assign(l, clean);
    if (!l.name) l.name = l.chat || l.phone;
    if (p.stage && p.stage !== l.stage) { l.stage = p.stage; l.stageAt = Date.now(); }
    l.updatedAt = Date.now();
    this.store.save();
    return { lead: l, isNew };
  }

  // اتبعتله رسالة فعلًا: لو لسه جديد يبقى "تواصل"
  contacted(id) {
    const l = this.get(id);
    if (!l) return;
    if (l.stage === 'جديد') { l.stage = 'تواصل'; l.stageAt = Date.now(); }
    l.contactedAt = l.updatedAt = Date.now();
    this.store.save();
  }

  remove(id) { this.store.data.leads = this.all.filter((l) => l.id !== id); this.store.save(); }

  convert(id) {
    const l = this.get(id);
    if (!l) throw new Error('العميل ده مش موجود.');
    const old = l.projectId && this.projects.get(l.projectId);
    if (old) return { lead: l, project: old, existed: true };
    const project = this.projects.save({ name: [l.name, l.location].filter(Boolean).join(' - ').slice(0, 90), client: l.name, phone: l.phone, location: l.location, notes: [l.details, l.notes].filter(Boolean).join('\n') });
    this.projects.addLog(project.id, `💼 اتحوّل من عميل محتمل لمشروع`);
    l.projectId = project.id;
    l.stage = 'تعاقد';
    l.stageAt = l.updatedAt = Date.now();
    this.store.save();
    return { lead: l, project };
  }

  open() { return this.list().filter((l) => !CLOSED.has(l.stage)); }
  idle(hours = 24, now = Date.now()) { return this.open().filter((l) => now - (l.updatedAt || l.createdAt || 0) > hours * 3600e3); }

  contextLines() {
    const L = this.open().slice(0, 15);
    if (!L.length) return [];
    return ['## العملاء المحتملين المفتوحين (Leads)', ...L.map((l) => `- ${l.name} [id=${l.id}] · ${l.stage}${l.location ? ` · ${l.location}` : ''}${l.phone ? ` · ${l.phone}` : ''}${l.details ? ` · ${l.details.replace(/\s+/g, ' ').slice(0, 100)}` : ''}`)];
  }
}

module.exports = { Leads, STAGES, phoneKey };
