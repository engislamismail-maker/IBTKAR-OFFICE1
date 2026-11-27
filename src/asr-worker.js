// عملية لوحدها لفهم الكلام (Whisper)، علشان شغله التقيل ما يهنجش البرنامج.
const { Voice } = require('./voice');

let voice = null;
const port = process.parentPort;
const post = (m) => port.postMessage(m);

port.on('message', async (e) => {
  const { id, op, args = {} } = e.data || {};
  try {
    if (op === 'init') {
      voice = new Voice({
        ...args,
        onProgress: (p) => post({ ev: 'progress', p }),
        onDevice: (m, d) => post({ ev: 'device', m, d }),
      });
      return post({ id, ok: true });
    }
    if (op === 'setModel') { voice.setModel(args.model); return post({ id, ok: true }); }
    if (op === 'load') { await voice.load(); return post({ id, ok: true, device: voice.device }); }
    if (op === 'warmup') { await voice.warmup(); return post({ id, ok: true, device: voice.device }); }
    if (op === 'transcribe') {
      const text = await voice.transcribe(new Float32Array(args.audio));
      return post({ id, ok: true, text, ms: voice.lastMs, device: voice.device });
    }
    post({ id, ok: false, error: `unknown op ${op}` });
  } catch (err) {
    post({ id, ok: false, error: String(err?.message || err) });
  }
});
