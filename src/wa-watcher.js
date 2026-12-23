// 👀 مراقب الواتساب الصامت: كل ٢٠ دقيقة في مواعيد الشغل بيبص على الشاتات اللي فيها رسايل جديدة.
// البص نفسه JS بس (صفر توكنز). الشات بيتفتح ويتقري بس لو فيه رسالة جديدة فعلًا ما شفناهاش قبل كده.
const crypto = require('crypto');

const EVERY = 20 * 60 * 1000;
const MAX_PER_ROUND = 5;
const OURS = 'إحنا';
const hash = (...parts) => crypto.createHash('sha1').update(parts.join('\u0001')).digest('hex').slice(0, 20);
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

class WaWatcher {
  // deps: { store, wa, isBusy() => إسلام فاتح الواتساب دلوقتي, onMessage({ chat, messages, last }), onIncoming(chat), log }
  constructor(deps) {
    this.deps = deps;
    this.store = deps.store;
    this.running = false;
    this.lastRun = 0;
    const d = this.data;
    if (!d.seen) d.seen = {};
    if (!d.retry) d.retry = {};
  }

  get data() { return this.store.data.waWatch || (this.store.data.waWatch = { seen: {}, retry: {} }); }

  // السبت للخميس، ٩ الصبح لـ ٦ المسا
  static inHours(now) { return now.getDay() !== 5 && now.getHours() >= 9 && now.getHours() < 18; }

  ignored(name) {
    const list = String(this.store.data.settings.waWatchIgnore || '').split(/[\n,،]+/).map(norm).filter(Boolean);
    return list.includes(norm(name));
  }

  tick(now = new Date()) {
    const s = this.store.data.settings;
    if (!s.waOn || s.waWatch === false || this.running || !WaWatcher.inHours(now) || now.getTime() - this.lastRun < EVERY) return Promise.resolve(null);
    this.lastRun = now.getTime();
    return this.round();
  }

  async round() {
    if (this.running) return null;
    this.running = true;
    const st = { at: Date.now(), state: '', found: 0, handled: 0 };
    try {
      if (this.deps.isBusy?.()) { st.state = 'busy'; return st; } // ما نقلبش الشات تحت إيد إسلام
      const q = await this.deps.wa.chatsQuick(20);
      st.state = q.state;
      if (!q.ok) return st;
      const d = this.data;
      const fresh = q.chats.filter((c) => !this.ignored(c.name) && ((c.unread > 0 && !d.seen[hash(c.name, c.last, c.time)]) || d.retry[c.name]));
      st.found = fresh.length;
      for (const c of fresh.slice(0, MAX_PER_ROUND)) {
        if (this.deps.isBusy?.()) break;
        // قراية الشات بتشيل علامة "غير مقروء"، فلو الرد فشل لازم نفتكره لوحدنا
        const tries = (d.retry[c.name] || 0) + 1;
        d.retry[c.name] = tries;
        this.store.save();
        try {
          if (await this.handle(c)) st.handled++;
          delete d.retry[c.name];
          this.mark(hash(c.name, c.last, c.time));
        } catch (err) {
          if (tries >= 3) { delete d.retry[c.name]; this.mark(hash(c.name, c.last, c.time)); }
          this.deps.log?.(`رسالة "${c.name}" ما اترد عليهاش${tries >= 3 ? '، شوفها بنفسك' : '، هحاول تاني'}: ${err.message}`);
        }
        this.store.save();
      }
      return st;
    } finally {
      this.running = false;
      this.data.last = st;
      this.store.save();
    }
  }

  async handle(c) {
    const { chat, messages } = await this.deps.wa.read(c.name, 8);
    if (chat && !chat.includes(c.name) && !c.name.includes(chat)) throw new Error(`اتفتح شات تاني (${chat})`);
    const last = messages[messages.length - 1];
    if (!last || last.from === OURS) return false; // اترد عليه خلاص
    // الوقت في القايمة بيتغير ("١٠:٣٢" بتبقى "أمس")، فالبصمة الثابتة من الرسالة نفسها
    const key = hash('msg', c.name, last.at, last.text);
    if (this.data.seen[key]) return false;
    await this.deps.onIncoming?.(c.name);
    await this.deps.onMessage({ chat: c.name, messages, last });
    this.mark(key);
    return true;
  }

  mark(k) {
    const seen = this.data.seen;
    seen[k] = Date.now();
    const keys = Object.keys(seen);
    if (keys.length > 800) for (const old of keys.sort((a, b) => seen[a] - seen[b]).slice(0, keys.length - 600)) delete seen[old];
  }
}

module.exports = { WaWatcher, hash, EVERY };
