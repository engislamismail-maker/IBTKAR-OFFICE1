// متابعة المشاريع: كل مشروع بمراحله وصوره، وبوسي بتنبه على التأخير والعملاء اللي محدش كلمهم.
const fs = require('fs');
const path = require('path');

const STAGES = [
  { key: 'design', label: 'التصميم' },
  { key: 'approval', label: 'موافقة العميل' },
  { key: 'shop', label: 'الشوب دروينج' },
  { key: 'workshop', label: 'التصنيع في الورشة' },
  { key: 'install', label: 'التركيب' },
  { key: 'finish', label: 'التشطيب النهائي' },
  { key: 'handover', label: 'التسليم' },
];

const DAY = 24 * 60 * 60 * 1000;

class Projects {
  constructor(store) {
    this.store = store;
    this.dir = path.join(store.dir, 'projects');
    fs.mkdirSync(this.dir, { recursive: true });
    if (!Array.isArray(store.data.projects)) store.data.projects = [];
    if (!store.data.projectRules) store.data.projectRules = { stageDays: 10, contactDays: 5 };
  }

  list() { return this.store.data.projects; }
  get(id) { return this.list().find((p) => p.id === id); }

  state() {
    return { projects: this.list().map((p) => ({ ...p, flags: this.flagsFor(p) })), stages: STAGES, rules: this.store.data.projectRules };
  }

  save(p) {
    const now = Date.now();
    const old = p.id ? this.get(p.id) : null;
    const clean = {
      id: old?.id || `p${now}${Math.random().toString(36).slice(2, 6)}`,
      name: String(p.name || '').trim() || 'مشروع من غير اسم',
      client: String(p.client || '').trim(),
      phone: String(p.phone || '').trim(),
      location: String(p.location || '').trim(),
      dueAt: p.dueAt ? Number(new Date(p.dueAt)) || null : null,
      notes: String(p.notes || ''),
      createdAt: old?.createdAt || now,
      stage: old?.stage ?? 0,
      stageAt: old?.stageAt || now,
      lastContact: old?.lastContact || now,
      photos: old?.photos || [],
      log: old?.log || [{ at: now, text: 'المشروع اتفتح' }],
      done: old?.done || false,
    };
    if (old) Object.assign(old, clean); else this.list().push(clean);
    this.store.save();
    return old || clean;
  }

  remove(id) {
    this.store.data.projects = this.list().filter((p) => p.id !== id);
    this.store.save();
  }

  setStage(id, stage) {
    const p = this.get(id);
    if (!p) return null;
    const s = Math.max(0, Math.min(STAGES.length - 1, Number(stage) || 0));
    if (s !== p.stage) {
      p.stage = s;
      p.stageAt = Date.now();
      p.log.push({ at: Date.now(), text: `دخل مرحلة ${STAGES[s].label}` });
    }
    p.done = false;
    this.store.save();
    return p;
  }

  finish(id, done = true) {
    const p = this.get(id);
    if (!p) return null;
    p.done = done;
    if (done) { p.stage = STAGES.length - 1; p.log.push({ at: Date.now(), text: 'المشروع اتسلم ✅' }); }
    this.store.save();
    return p;
  }

  contacted(id, note = '') {
    const p = this.get(id);
    if (!p) return null;
    p.lastContact = Date.now();
    p.log.push({ at: Date.now(), text: `اتكلمنا مع العميل${note ? `: ${note}` : ''}` });
    this.store.save();
    return p;
  }

  addLog(id, text) {
    const p = this.get(id);
    if (!p || !String(text || '').trim()) return p;
    p.log.push({ at: Date.now(), text: String(text).trim() });
    this.store.save();
    return p;
  }

  addPhotos(id, paths, caption = '') {
    const p = this.get(id);
    if (!p) return null;
    const dir = path.join(this.dir, id);
    fs.mkdirSync(dir, { recursive: true });
    for (const src of paths || []) {
      const ext = path.extname(src).toLowerCase();
      if (!['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) continue;
      const dest = path.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`);
      fs.copyFileSync(src, dest);
      p.photos.push({ path: dest, at: Date.now(), stage: p.stage, caption: String(caption || '') });
    }
    p.log.push({ at: Date.now(), text: `اترفع ${paths.length} صورة في مرحلة ${STAGES[p.stage].label}` });
    this.store.save();
    return p;
  }

  removePhoto(id, photoPath) {
    const p = this.get(id);
    if (!p) return null;
    p.photos = p.photos.filter((x) => x.path !== photoPath);
    fs.rm(photoPath, { force: true }, () => {});
    this.store.save();
    return p;
  }

  setRules(r) {
    this.store.data.projectRules = { stageDays: Math.max(1, Number(r.stageDays) || 10), contactDays: Math.max(1, Number(r.contactDays) || 5) };
    this.store.save();
  }

  // التنبيهات اللي بوسي بتقولها
  flagsFor(p, now = Date.now()) {
    if (p.done) return [];
    const r = this.store.data.projectRules;
    const f = [];
    const days = (t) => Math.floor((now - t) / DAY);
    if (p.dueAt && now > p.dueAt) f.push({ level: 'red', text: `متأخر عن ميعاد التسليم بـ ${days(p.dueAt)} يوم` });
    else if (p.dueAt && p.dueAt - now < 3 * DAY) f.push({ level: 'amber', text: `التسليم كمان ${Math.max(0, Math.ceil((p.dueAt - now) / DAY))} يوم` });
    if (days(p.stageAt) >= r.stageDays) f.push({ level: 'amber', text: `واقف في مرحلة ${STAGES[p.stage].label} من ${days(p.stageAt)} يوم` });
    if (days(p.lastContact) >= r.contactDays) f.push({ level: 'amber', text: `محدش كلّم العميل من ${days(p.lastContact)} يوم` });
    return f;
  }

  allFlags() {
    return this.list().flatMap((p) => this.flagsFor(p).map((f) => ({ ...f, project: p.name, id: p.id })));
  }

  // سطور مختصرة بتتحط في دماغ الموظفين علشان يعرفوا المشاريع الشغالة
  contextLines() {
    const open = this.list().filter((p) => !p.done);
    if (!open.length) return [];
    return [
      '## المشاريع الشغالة دلوقتي',
      ...open.slice(-15).map((p) => {
        const fl = this.flagsFor(p).map((x) => x.text).join('، ');
        return `- ${p.name}${p.client ? ` (العميل: ${p.client})` : ''}: مرحلة ${STAGES[p.stage].label}${p.dueAt ? `، التسليم ${new Date(p.dueAt).toLocaleDateString('ar-EG')}` : ''}${fl ? `. ⚠️ ${fl}` : ''}`;
      }),
    ];
  }
}

module.exports = { Projects, STAGES };
