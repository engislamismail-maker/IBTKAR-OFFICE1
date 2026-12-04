// فهم الكلام بـ ElevenLabs Scribe: حساب بالإيميل أو جوجل، من غير فيزا، والمفتاح بيتحط في الإعدادات.
const { wav } = require('./azure-stt');
const URL = process.env.IBTKAR_ELEVEN_URL || 'https://api.elevenlabs.io/v1/speech-to-text';

async function once(pcm, key, model) {
  const { net } = require('electron');
  const fd = new FormData();
  fd.append('model_id', model);
  fd.append('language_code', 'ara');
  fd.append('tag_audio_events', 'false');
  fd.append('file', new Blob([wav(pcm)], { type: 'audio/wav' }), 'voice.wav');
  const res = await net.fetch(URL, { method: 'POST', headers: { 'xi-api-key': key }, body: fd });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('مفتاح ElevenLabs غلط أو مالوش صلاحية Speech to Text.'), { code: 'AUTH' });
  if (res.status === 400 || res.status === 422) throw Object.assign(new Error(`ElevenLabs رفض الطلب (${res.status})`), { code: 'BAD' });
  if (res.status === 429) throw new Error('الباقة المجانية بتاعة ElevenLabs خلصت الشهر ده.');
  if (!res.ok) throw new Error(`ElevenLabs رد بـ ${res.status}`);
  const j = await res.json();
  return String(j.text || '').trim();
}

async function transcribe(pcm, { key }) {
  try { return await once(pcm, key, 'scribe_v2'); } catch (e) {
    if (e.code !== 'BAD') throw e;
    return once(pcm, key, 'scribe_v1');
  }
}

module.exports = { transcribe };
