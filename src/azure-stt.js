// فهم الكلام المصري بـ Azure Speech (ar-EG). إسلام بيعمل الحساب بنفسه ويحط المفتاح والمنطقة في الإعدادات.
// الـ REST بتاع الصوت القصير بياخد لحد دقيقة، فبنقسّم الكلام الطويل لحتت ٥٠ ثانية.
const RATE = 16000;
const URL_FN = (region) => process.env.IBTKAR_AZURE_URL || `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=ar-EG&format=simple&profanity=raw`;

function wav(pcm) {
  const n = pcm.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
  return buf;
}

async function once(pcm, { key, region }) {
  const { net } = require('electron');
  const res = await net.fetch(URL_FN(region), {
    method: 'POST',
    headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000', Accept: 'application/json' },
    body: wav(pcm),
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('مفتاح Azure غلط أو المنطقة مش مظبوطة.'), { code: 'AUTH' });
  if (!res.ok) throw new Error(`Azure رد بـ ${res.status}`);
  const j = await res.json();
  if (j.RecognitionStatus === 'Success') return String(j.DisplayText || '').trim();
  if (j.RecognitionStatus === 'NoMatch' || j.RecognitionStatus === 'InitialSilenceTimeout') return '';
  throw new Error(`Azure: ${j.RecognitionStatus}`);
}

async function transcribe(pcm, cfg) {
  const step = RATE * 50;
  const parts = [];
  for (let i = 0; i < pcm.length; i += step) parts.push(await once(pcm.subarray(i, Math.min(pcm.length, i + step)), cfg));
  return parts.filter(Boolean).join(' ');
}

// تنضيف الصوت قبل أي فهم: نشيل السكوت من الأول والآخر ونعلّي الصوت الواطي
function prep(pcm) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; }
  if (peak < 1e-4) return pcm;
  const thr = Math.max(0.01, peak * 0.06);
  const win = 320;
  let s = 0; let e = pcm.length;
  const loud = (i) => { let m = 0; for (let k = i; k < Math.min(pcm.length, i + win); k++) m = Math.max(m, Math.abs(pcm[k])); return m > thr; };
  while (s < pcm.length && !loud(s)) s += win;
  while (e > s && !loud(Math.max(0, e - win))) e -= win;
  s = Math.max(0, s - RATE * 0.25); e = Math.min(pcm.length, e + RATE * 0.35);
  const out = pcm.slice(s, e);
  const g = Math.min(8, 0.9 / peak);
  if (g > 1.05) for (let i = 0; i < out.length; i++) out[i] *= g;
  return out.length >= 1600 ? out : pcm;
}

module.exports = { transcribe, prep, wav };
