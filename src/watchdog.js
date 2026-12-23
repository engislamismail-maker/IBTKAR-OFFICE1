// 🩺 مراقب صحة البرنامج: كل ٥ دقايق بيتأكد إن الواتساب وتليجرام وGemini وClaude والنسخة الاحتياطية تمام.
// بيصلّح لوحده مرة واحدة، ولو محتاج إسلام بيبعتله تنبيه واحد (وساعة على الأقل بين تنبيهين لنفس المشكلة).
const EVERY = 5 * 60 * 1000;
const COOLDOWN = 60 * 60 * 1000;

class Watchdog {
  // checks: { id: { label, check() => { light: 'on'|'warn'|'err'|'off', text, alert? }, heal?() } }
  constructor({ checks, alert, onState, before }) {
    this.checks = checks;
    this.alert = alert;
    this.onState = onState || (() => {});
    this.before = before || (() => {});
    this.issues = {}; // id -> { healed, alerted }
    this.lastAlert = {};
    this.last = { at: 0, items: [] };
    this.busy = false;
  }

  start() {
    this.timer = setInterval(() => this.run().catch(() => {}), EVERY);
    this.first = setTimeout(() => this.run().catch(() => {}), 45000);
  }

  stop() { clearInterval(this.timer); clearTimeout(this.first); }

  async run(now = Date.now()) {
    if (this.busy) return this.last;
    this.busy = true;
    try {
      this.before();
      const items = [];
      for (const [id, c] of Object.entries(this.checks)) {
        let r;
        try { r = await c.check(); } catch (e) { r = { light: 'err', text: String(e?.message || e), alert: `${c.label}: ${e?.message || e}` }; }
        items.push({ id, label: c.label, light: r.light, text: r.text });
        if (r.light !== 'err' && r.light !== 'warn') { delete this.issues[id]; continue; }
        const is = this.issues[id] || (this.issues[id] = { healed: false, alerted: false });
        // الأول نحاول نصلّح لوحدنا مرة، ولو فضلت المشكلة للفحص اللي بعده نبلّغ
        if (c.heal && !r.manual && !is.healed) { is.healed = true; try { await c.heal(); } catch { /* هنبلّغ المرة الجاية */ } continue; }
        if (!r.alert || is.alerted || now - (this.lastAlert[id] || 0) < COOLDOWN) continue;
        is.alerted = true;
        this.lastAlert[id] = now;
        await this.alert(r.alert, id);
      }
      this.last = { at: now, items };
      this.onState(this.last);
      return this.last;
    } finally { this.busy = false; }
  }

  state() { return this.last; }
}

module.exports = { Watchdog, EVERY, COOLDOWN };
