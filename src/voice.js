// تحويل الكلام لكتابة (عربي مصري) على الجهاز نفسه بموديل Whisper، من غير أي تكلفة.
// الموديل بيتنزل مرة واحدة بس أول ما تستخدم المايك، وبيتحفظ في فولدر بيانات البرنامج.
const path = require('path');

const MODEL = 'onnx-community/whisper-small';

class Voice {
  constructor({ cacheDir, onProgress }) {
    this.cacheDir = cacheDir;
    this.onProgress = onProgress; // ({ status, file, progress }) => void
    this.asr = null;
    this.loading = null;
  }

  async load() {
    if (this.asr) return this.asr;
    if (!this.loading) {
      this.loading = (async () => {
        const { pipeline, env } = await import('@huggingface/transformers');
        env.cacheDir = this.cacheDir;
        env.allowLocalModels = false;
        const files = {};
        this.asr = await pipeline('automatic-speech-recognition', MODEL, {
          dtype: 'q8',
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
        this.onProgress?.({ status: 'ready' });
        return this.asr;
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
    });
    return String(out?.text || '').trim();
  }
}

module.exports = { Voice, MODEL, defaultCacheDir: (userData) => path.join(userData, 'models') };
