// فهم الكلام بـ Groq: whisper-large-v3-turbo، عربي، ومعاه قاموس مصطلحات الشغل.
// الصوت بيوصل webm صغير (أو ogg من تليجرام) ويتبعت على طول.
const URL = process.env.IBTKAR_GROQ_URL || 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODEL = 'whisper-large-v3-turbo';
const PROMPT = 'أوتوكاد، سكتش أب، شوب دروينج، مقايسة، حصر كميات، جيبسون بورد، محارة، سيراميك، بلان، كاد، موديلينج، AutoCAD, SketchUp, BOQ, 3D, render, layout';

async function transcribe(buf, { key, mime = 'audio/webm', name = 'voice.webm', prompt = PROMPT } = {}) {
  if (!key) throw Object.assign(new Error('مفتاح Groq مش متحط. حطه في الإعدادات ⚙️ أو في ملف .env.'), { code: 'NO_KEY' });
  const { net } = require('electron');
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: mime }), name);
  fd.append('model', MODEL);
  fd.append('language', 'ar');
  fd.append('prompt', prompt);
  fd.append('response_format', 'json');
  fd.append('temperature', '0');
  const t0 = Date.now();
  const res = await net.fetch(URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd });
  const ms = Date.now() - t0;
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('مفتاح Groq غلط.'), { code: 'AUTH' });
  if (res.status === 429) throw new Error('Groq: وصلت للحد المسموح دلوقتي، استنى دقيقة.');
  if (!res.ok) { let m = ''; try { m = (await res.json())?.error?.message || ''; } catch { /* ignore */ } throw new Error(`Groq رد بـ ${res.status} ${m}`.trim()); }
  const j = await res.json();
  return { text: String(j.text || '').trim(), ms };
}

// ملف .env بسيط: KEY=value في كل سطر
function readEnv(file) {
  const fs = require('fs');
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no file */ }
  return out;
}

// wav بسيط (للتجربة من الإعدادات)
function wav(pcm, rate = 16000) {
  const n = pcm.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
  return buf;
}

module.exports = { transcribe, readEnv, wav, MODEL, PROMPT };
