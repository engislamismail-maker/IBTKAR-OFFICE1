// تحويل الكلام لكتابة (عربي مصري) على الجهاز نفسه بموديل Whisper، من غير أي تكلفة.
// الموديل بيتنزل مرة واحدة بس، وبيتحفظ في فولدر بيانات البرنامج.
// بيشتغل في عملية لوحده (asr-worker) علشان البرنامج نفسه ما يتقلش.
const path = require('path');
const os = require('os');

// "دقيق" أقوى بكتير في العربي بس أتقل؛ "سريع" أخف للأجهزة الضعيفة
const MODELS = {
  turbo: { id: 'onnx-community/whisper-large-v3-turbo', dtype: { encoder_model: 'q4', decoder_model_merged: 'q4' }, label: 'دقيق (Whisper Large v3 Turbo)' },
  small: { id: 'onnx-community/whisper-small', dtype: 'q8', label: 'سريع (Whisper Small)' },
};
const DEFAULT_MODEL = 'turbo';
const THREADS = Math.max(1, Math.floor((os.cpus()?.length || 2) / 2));

// الجهاز الضعيف يبدأ بالسريع؛ إسلام يقدر يغيّره من الإعدادات
function autoModel() {
  const gb = os.totalmem() / 1024 ** 3;
  return gb >= 15 && (os.cpus()?.length || 0) >= 8 ? 'turbo' : 'small';
}

class Voice {
  // devices: { [model]: 'dml'|'cpu' } اللي اتختار قبل كده؛ onDevice بيتنادى لما نختار جهاز جديد
  constructor({ cacheDir, onProgress, model = DEFAULT_MODEL, devices = {}, onDevice }) {
    this.cacheDir = cacheDir;
    this.onProgress = onProgress; // ({ status, progress, mb }) => void
    this.model = MODELS[model] ? model : DEFAULT_MODEL;
    this.devices = { ...devices };
    this.onDevice = onDevice;
    this.asr = null;
    this.device = null;
    this.loading = null;
    this.lastMs = 0;
  }

  setModel(model) {
    if (!MODELS[model] || model === this.model) return;
    this.model = model;
    this.drop();
  }

  drop() {
    const old = this.asr;
    this.asr = null;
    this.device = null;
    this.loading = null;
    old?.dispose?.().catch?.(() => {});
  }

  async create(want, device) {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = this.cacheDir;
    env.allowLocalModels = false;
    const files = {};
    const m = MODELS[want];
    return pipeline('automatic-speech-recognition', m.id, {
      dtype: m.dtype,
      device,
      // نسيب نص المعالج فاضي علشان باقي الجهاز والبرنامج ما يهنجوش وهو بيسمع
      session_options: { intraOpNumThreads: THREADS, interOpNumThreads: 1 },
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file) {
          files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
          const loaded = Object.values(files).reduce((a, f) => a + f.loaded, 0);
          const total = Object.values(files).reduce((a, f) => a + f.total, 0);
          this.onProgress?.({ status: 'download', progress: total ? Math.round((loaded / total) * 100) : 0, mb: Math.round(total / 1e6) });
        }
      },
    });
  }

  // بنقيس الوقت على ثانيتين صوت هادي
  async timeIt(asr) {
    const t = Date.now();
    await asr(new Float32Array(16000 * 2).map(() => (Math.random() - 0.5) * 0.002), opts());
    return Date.now() - t;
  }

  async load() {
    if (this.asr) return this.asr;
    if (!this.loading) {
      const want = this.model;
      this.loading = (async () => {
        // المعالج افتراضيًا (من غير تجارب تقيلة أول مرة). كارت الشاشة بس لو اتختار قبل كده
        let device = this.devices[want] === 'dml' && process.platform === 'win32' ? 'dml' : 'cpu';
        let asr;
        try {
          asr = await this.create(want, device);
        } catch (err) {
          if (device === 'cpu') throw err;
          device = 'cpu';
          asr = await this.create(want, 'cpu');
          this.devices[want] = 'cpu';
          this.onDevice?.(want, 'cpu');
        }
        if (this.model === want) { this.asr = asr; this.device = device; }
        this.onProgress?.({ status: 'ready', device });
        return asr;
      })().catch((err) => {
        this.loading = null;
        throw err;
      });
    }
    return this.loading;
  }

  // بنحمّل الموديل ونسخّنه من بدري علشان أول كلمة ما تستناش
  async warmup() {
    const asr = await this.load();
    await this.timeIt(asr).catch(() => {});
  }

  // audio: Float32Array بـ 16000 Hz، قناة واحدة
  async transcribe(audio) {
    const asr = await this.load();
    const t = Date.now();
    let out;
    try {
      out = await asr(audio, opts(audio.length > 16000 * 28));
    } catch (err) {
      // لو كارت الشاشة وقع، نرجع للمعالج
      if (this.device !== 'dml') throw err;
      this.devices[this.model] = 'cpu';
      this.onDevice?.(this.model, 'cpu');
      this.drop();
      const cpu = await this.load();
      out = await cpu(audio, opts(audio.length > 16000 * 28));
    }
    this.lastMs = Date.now() - t;
    return cleanText(String(out?.text || ''));
  }
}

function opts(long = false) {
  return {
    language: 'arabic',
    task: 'transcribe',
    ...(long ? { chunk_length_s: 30, stride_length_s: 5 } : {}),
    no_repeat_ngram_size: 4,
  };
}

// Whisper ساعات بيكرر نفس الكلمة لما يكون فيه سكوت؛ بنشيل التكرار ده
function cleanText(t) {
  let s = t.trim();
  s = s.replace(/(\S+(?:\s+\S+){0,3})(?:\s+\1){2,}/gu, '$1');
  if (/^[\s.…!]*$/u.test(s)) return '';
  if (/^(شكرا|شكرًا)\s*(لكم|للمشاهدة|على المشاهدة)?[\s.!]*$/u.test(s) || /^(ترجمة|اشتركوا|اشترك في)/u.test(s)) return '';
  return s;
}

module.exports = { Voice, MODELS, DEFAULT_MODEL, autoModel, defaultCacheDir: (userData) => path.join(userData, 'models') };
