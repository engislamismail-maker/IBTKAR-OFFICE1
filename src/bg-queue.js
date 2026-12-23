// طابور واحد لكل الشغل التلقائي: شغلانة واحدة بس في نفس الوقت (عمره ما يفتح كذا Claude مع بعض).
// وكلام إسلام مع أي موظف ليه الأولوية: طول ما هو بيكلمه، شغل الموظف ده التلقائي بيستنى دوره.
class AgentLocks {
  constructor() { this.held = new Map(); this.onFree = null; }

  has(charId) { return (this.held.get(charId) || 0) > 0; }

  // بيرجع دالة بتفك القفل (مرة واحدة بس مهما اتنادت)
  hold(charId) {
    this.held.set(charId, (this.held.get(charId) || 0) + 1);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const n = this.held.get(charId) - 1;
      if (n > 0) this.held.set(charId, n); else this.held.delete(charId);
      this.onFree?.(charId);
    };
  }

  async during(charId, fn) {
    const free = this.hold(charId);
    try { return await fn(); } finally { free(); }
  }
}

class BgQueue {
  // allow(job): false لو وصلنا لحد الشغل التلقائي في اليوم (بيتطبق على heavy بس)
  constructor({ locks, allow, onStart, onChange } = {}) {
    this.locks = locks;
    this.allow = allow || (() => true);
    this.onStart = onStart || (() => {});
    this.onChange = onChange || (() => {});
    this.items = [];
    this.current = null;
    if (locks) locks.onFree = () => this.pump();
  }

  has(key) { return this.current?.key === key || this.items.some((x) => x.key === key); }

  // chars: الموظفين اللي الشغلانة محتاجاهم. نفس الـ key ما بيدخلش الطابور مرتين
  // first: إسلام طلبها بنفسه، فتعدي قبل اللي مستنيين
  add({ key, name, chars = [], heavy = false, first = false }, run) {
    if (this.has(key)) return Promise.resolve({ ok: false, skipped: 'queued' });
    return new Promise((resolve, reject) => {
      this.items[first ? 'unshift' : 'push']({ key, name: name || key, chars, heavy, run, resolve, reject, at: Date.now() });
      this.pump();
    });
  }

  pump() {
    if (this.current) return;
    const i = this.items.findIndex((x) => !x.chars.some((c) => this.locks?.has(c)));
    if (i < 0) { this.onChange(); return; }
    const job = this.items.splice(i, 1)[0];
    if (job.heavy && !this.allow(job)) {
      job.resolve({ ok: false, skipped: 'limit' });
      this.pump();
      return;
    }
    this.current = job;
    job.startedAt = Date.now();
    this.onStart(job);
    this.onChange();
    Promise.resolve().then(() => job.run()).then(job.resolve, job.reject).finally(() => {
      this.current = null;
      this.pump();
    });
  }

  state() { return { current: this.current?.name || '', waiting: this.items.map((x) => x.name) }; }
}

module.exports = { BgQueue, AgentLocks };
