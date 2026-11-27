// الردود بالصوت: كل شخصية ليها صوت مصري مختلف (أصوات Microsoft Edge المجانية، محتاجة إنترنت).
// لو النت مش موجود، الواجهة بترجع لأصوات الويندوز اللي على الجهاز.
const SALMA = 'ar-EG-SalmaNeural';   // صوت ست مصري
const SHAKIR = 'ar-EG-ShakirNeural'; // صوت راجل مصري

// pitch و rate بيفرقوا بين الشخصيات حسب السن والشخصية
const VOICES = {
  boussy: { voice: SALMA, pitch: '-4%', rate: '-4%' },   // المديرة: هادية وواثقة
  mohra: { voice: SALMA, pitch: '+6%', rate: '+2%' },    // خدمة العملاء: بشوشة
  sarah: { voice: SALMA, pitch: '-9%', rate: '-8%' },    // الأقدم: راقية وتقيلة
  farida: { voice: SALMA, pitch: '+14%', rate: '+6%' },  // صغيرة وخجولة
  kiro: { voice: SHAKIR, pitch: '+6%', rate: '+10%' },   // ماركتينج: حماس
  kareem: { voice: SHAKIR, pitch: '+0%', rate: '-2%' },  // مهندس هادي
  simo: { voice: SHAKIR, pitch: '+10%', rate: '+14%' },  // سريع ومنظم
  mahmoud: { voice: SHAKIR, pitch: '-10%', rate: '-6%' },// حسابات: متضايق ومدقق
  mo: { voice: SHAKIR, pitch: '-15%', rate: '-10%' },    // الأكبر سنًا
  ziko: { voice: SHAKIR, pitch: '-5%', rate: '+4%' },    // HR: حازم
  batman: { voice: SHAKIR, pitch: '+18%', rate: '+8%' }, // ١٩ سنة
};

// نشيل الإيموجي والماركداون علشان الصوت ما يقراش رموز
function cleanForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_`#>|~]/g, ' ')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\p{Extended_Pictographic}|️|‍/gu, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 900);
}

const xmlEsc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

class Tts {
  constructor() {
    this.clients = new Map(); // voice -> MsEdgeTTS
    this.cache = new Map();   // key -> Buffer (آخر الردود بس)
    this.chain = Promise.resolve(); // جملة ورا جملة على نفس الاتصال
  }

  async client(voice) {
    if (this.clients.has(voice)) return this.clients.get(voice);
    const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 45000 });
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    this.clients.set(voice, tts);
    return tts;
  }

  // بيرجع mp3 كـ Buffer
  speak(charId, text) {
    const run = this.chain.then(() => this.speakNow(charId, text));
    this.chain = run.catch(() => {});
    return run;
  }

  async speakNow(charId, text) {
    const v = VOICES[charId] || VOICES.boussy;
    const clean = cleanForSpeech(text);
    if (!clean) throw new Error('مفيش كلام يتقري');
    const key = `${charId}|${clean}`;
    if (this.cache.has(key)) return this.cache.get(key);
    let buf;
    try {
      buf = await this.synth(v, clean);
    } catch (err) {
      // الاتصال ممكن يكون اتقفل؛ نجرب مرة كمان باتصال جديد
      this.clients.get(v.voice)?.close?.();
      this.clients.delete(v.voice);
      buf = await this.synth(v, clean);
    }
    this.cache.set(key, buf);
    if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
    return buf;
  }

  async synth(v, clean) {
    const tts = await this.client(v.voice);
    const { audioStream } = tts.toStream(xmlEsc(clean), { pitch: v.pitch, rate: v.rate });
    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', (d) => chunks.push(d));
      audioStream.on('end', resolve);
      audioStream.on('close', resolve);
      audioStream.on('error', reject);
    });
    const buf = Buffer.concat(chunks);
    if (buf.length < 500) throw new Error('الصوت ما اتولدش');
    return buf;
  }
}

module.exports = { Tts, VOICES, cleanForSpeech };
