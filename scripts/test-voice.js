// اختبار سريع للمايك على جهاز البناء: بينزّل موديل Whisper ويحوّل صوت تجريبي لكتابة.
const os = require('os');
const path = require('path');
const { Voice } = require('../src/voice');

(async () => {
  const v = new Voice({
    cacheDir: path.join(os.tmpdir(), 'ibtkar-voice-test'),
    onProgress: (p) => { if (p.status === 'ready') console.log('model ready'); },
  });
  const sr = 16000;
  const audio = new Float32Array(sr * 3);
  for (let i = 0; i < audio.length; i++) audio[i] = 0.05 * Math.sin((2 * Math.PI * 220 * i) / sr);
  const t0 = Date.now();
  const text = await v.transcribe(audio);
  console.log('transcribed in', Date.now() - t0, 'ms:', JSON.stringify(text));
})().catch((e) => { console.error('VOICE TEST FAILED', e); process.exit(1); });
