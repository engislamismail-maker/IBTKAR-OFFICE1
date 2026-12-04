// حساب الكميات: مشاريع بأسماء، وكل مشروع جواه حسبات كتير. ولا حسبة بتمسح اللي قبلها.
class Boq {
  constructor(store) {
    this.store = store;
    if (!store.data.boq) store.data.boq = { projects: [], calcs: [], current: '' };
  }

  get d() { return this.store.data.boq; }

  list() {
    return {
      current: this.d.current,
      projects: this.d.projects,
      calcs: this.d.calcs.map(({ data, ...c }) => c),
    };
  }

  project(idOrName) {
    const s = String(idOrName || '').trim();
    return this.d.projects.find((p) => p.id === s) || this.d.projects.find((p) => p.name.trim() === s);
  }

  calc(id) { return this.d.calcs.find((c) => c.id === id); }

  newProject(name) {
    const n = String(name || '').trim() || 'مشروع جديد';
    const old = this.project(n);
    if (old) return old;
    const p = { id: `bp${Date.now()}${Math.random().toString(36).slice(2, 5)}`, name: n, at: Date.now() };
    this.d.projects.push(p);
    this.store.save();
    return p;
  }

  newCalc(projectId, name, { copyFrom = '', data = null, by = '' } = {}) {
    const p = this.project(projectId);
    if (!p) throw new Error('المشروع ده مش موجود');
    const count = this.d.calcs.filter((c) => c.projectId === p.id).length;
    const src = copyFrom ? this.calc(copyFrom) : null;
    const c = {
      id: `bc${Date.now()}${Math.random().toString(36).slice(2, 5)}`,
      projectId: p.id,
      name: String(name || '').trim() || (src ? `${src.name} (نسخة)` : `حسبة ${count + 1}`),
      at: Date.now(),
      updatedAt: Date.now(),
      by,
      data: data || (src ? JSON.parse(JSON.stringify(src.data || {})) : {}),
      total: src?.total || 0,
    };
    this.d.calcs.push(c);
    this.store.save();
    return c;
  }

  save(id, data) {
    const c = this.calc(id || this.d.current);
    if (!c) return null;
    c.data = data || {};
    c.updatedAt = Date.now();
    this.store.save();
    return c;
  }

  setCurrent(id) { if (this.calc(id)) { this.d.current = id; this.store.save(); } }

  rename(kind, id, name) {
    const x = kind === 'project' ? this.project(id) : this.calc(id);
    if (x && String(name || '').trim()) { x.name = String(name).trim(); this.store.save(); }
  }

  remove(kind, id) {
    if (kind === 'project') {
      this.d.projects = this.d.projects.filter((p) => p.id !== id);
      this.d.calcs = this.d.calcs.filter((c) => c.projectId !== id);
    } else {
      this.d.calcs = this.d.calcs.filter((c) => c.id !== id);
    }
    const wasCurrent = !this.calc(this.d.current);
    if (wasCurrent) this.d.current = '';
    this.store.save();
    return { wasCurrent };
  }

  // سطرين للموظفين علشان يعرفوا فيه إيه
  contextLines() {
    if (!this.d.projects.length) return [];
    return ['## مشاريع حساب الكميات (من زرار 🧮)', ...this.d.projects.slice(-10).map((p) => `- ${p.name}: ${this.d.calcs.filter((c) => c.projectId === p.id).map((c) => `${c.name}${c.total ? ` (${Math.round(c.total)} ج)` : ''}`).join('، ') || 'مفيش حسبات'}`)];
  }
}

module.exports = { Boq };
