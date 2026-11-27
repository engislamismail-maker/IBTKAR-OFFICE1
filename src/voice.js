// تحويل الكلام لكتابة (عربي مصري) على الجهاز نفسه بموديل Whisper، من غير أي تكلفة.
// الموديل بيتنزل مرة واحدة بس أول ما تستخدم المايك، وبيتحفظ في فولدر بيانات البرنامج.
const path = require('path');

// "دقيق" أقوى بكتير في العربي بس أتقل؛ "سريع" أخف للأجهزة الضعيفة
const MODELS = {
  turbo: { id: 'onnx-community/whisper-large-v3-turbo', dtype: { encoder_model: 'q4', decoder_model_merged: 'q4' }, label: 'دقيق (Whisper Large v3 Turbo)' },
  small: { id: 'onnx-community/whisper-small', dtype: 'q8', label: 'سريع (Whisper Small)' },
};
const DEFAULT_MODEL = 'turbo';

class Voice {
  constructor({ cacheDir, onProgress, model = DEFAULT_MODEL }) {
    this.cacheDir = cacheDir;
    this.onProgress = onProgress; // ({ status, progress, mb }) => void
    this.model = MODELS[model] ? model : DEFAULT_MODEL;
    this.asr = null;
    this.loading = null;
  }

  setModel(model) {
    if (!MODELS[model] || model === this.model) return;
    this.model = model;
    this.asr = null;
    this.loading = null;
  }

  async load() {
    if (this.asr) return this.asr;
    if (!this.loading) {
      const want = this.model;
      this.loading = (async () => {
        const { pipeline, env } = await import('@huggingface/transformers');
        env.cacheDir = this.cacheDir;
        env.allowLocalModels = false;
        const files = {};
        const m = MODELS[want];
        const asr = await pipeline('automatic-speech-recognition', m.id, {
          dtype: m.dtype,
          device: 'cpu',
          progress_callback: (p) => {
            if (p.status === 'progress' && p.file) {
              files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
              const loaded = Object.values(files).reduce((a, f) => a + f.loaded, 0);
              const total = Object.values(files).reduce((a, f) => a + f.total, 0);
              this.onProgress?.({ status: 'download', progress: total ? Math.round((loaded / total) * 100) : 0, mb: Math.round(total / 1e6) });
            }
          },
        });
        if (this.model === want) this.asr = asr;
        this.onProgress?.({ status: 'ready' });
        return asr;
      })().catch((err) => {
        this.loading = null;
        throw err;
      });
    }
    return this.loading;
  }

  // audio: Float32Array بـ 16000 Hz، قناة واحدة
  async transcribe(audio) {
    const asr = await this.load();
    const out = await asr(audio, {
      language: 'arabic',
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      no_repeat_ngram_size: 4,
    });
    return cleanText(String(out?.text || ''));
  }
}

// Whisper ساعات بيكرر نفس الكلمة لما يكون فيه سكوت؛ بنشيل التكرار ده
function cleanText(t) {
  let s = t.trim();
  s = s.replace(/(\S+(?:\s+\S+){0,3})(?:\s+\1){2,}/gu, '$1');
  if (/^[\s.…!]*$/u.test(s)) return '';
  if (/^(شكرا|شكرًا)\s*(لكم|للمشاهدة|على المشاهدة)?[\s.!]*$/u.test(s) || /^(ترجمة|اشتركوا|اشترك في)/u.test(s)) return '';
  return s;
}

module.exports = { Voice, MODELS, DEFAULT_MODEL, defaultCacheDir: (userData) => path.join(userData, 'models') };
