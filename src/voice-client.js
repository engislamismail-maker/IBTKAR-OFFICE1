// واجهة Voice في البرنامج الرئيسي: بتكلم asr-worker في عملية لوحدها.
// العملية ما بتبدأش غير لما حد يحتاج المايك فعلًا (مش مع فتح البرنامج).
const path = require('path');

class VoiceClient {
  constructor({ cacheDir, onProgress, model, devices = {}, onDevice }) {
    this.opts = { cacheDir, model, devices };
    this.model = model;
    this.onProgress = onProgress;
    this.onDevice = onDevice;
    this.proc = null;
    this.pending = new Map();
    this.seq = 0;
    this.device = null;
    this.lastMs = 0;
    this.bench = null;
  }

  ensure() {
    if (this.proc) return;
    const { utilityProcess } = require('electron');
    this.proc = utilityProcess.fork(path.join(__dirname, 'asr-worker.js'), [], { serviceName: 'Ibtkar Voice', stdio: 'ignore' });
    this.proc.on('message', (m) => {
      if (m.ev === 'progress') { this.onProgress?.(m.p); return; }
      if (m.ev === 'device') { this.opts.devices = { ...this.opts.devices, [m.m]: m.d }; this.onDevice?.(m.m, m.d); return; }
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.device) this.device = m.device;
      if (m.ok) p.ok(m); else p.fail(new Error(m.error));
    });
    this.proc.on('exit', () => {
      this.proc = null;
      this.device = null;
      for (const p of this.pending.values()) p.fail(new Error('فهم الكلام وقف فجأة، جرب تاني'));
      this.pending.clear();
    });
    this.rpc('init', { ...this.opts, model: this.model });
  }

  rpc(op, args, transfer) {
    this.ensure();
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), 20 * 60 * 1000);
    const id = ++this.seq;
    return new Promise((ok, fail) => {
      this.pending.set(id, { ok, fail });
      this.proc.postMessage({ id, op, args }, transfer);
    });
  }

  setModel(model) {
    if (!model || model === this.model) return;
    this.model = model;
    if (this.proc) this.rpc('setModel', { model }).catch(() => {});
  }

  async load() { await this.rpc('load'); }
  async warmup() { await this.rpc('warmup'); }

  async transcribe(audio) {
    const f = audio instanceof Float32Array ? audio : new Float32Array(audio);
    const r = await this.rpc('transcribe', { audio: f });
    this.lastMs = r.ms;
    return r.text;
  }

  // لو المايك ما اتستخدمش فترة طويلة، نقفل العملية ونرجّع الرامات
  stop() { try { this.proc?.kill(); } catch { /* ignore */ } this.proc = null; }
}

module.exports = { VoiceClient };
