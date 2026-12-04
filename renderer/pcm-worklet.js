// AudioWorklet: صوت المايك (الـ AudioContext نفسه شغال 16kHz) → PCM 16-bit mono حتت ١٠٠ms لـ Gemini Live.
class Pcm16 extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    this.size = opts?.processorOptions?.chunk || 1600;
    this.buf = new Int16Array(this.size);
    this.n = 0;
    this.sum = 0;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const v = Math.max(-1, Math.min(1, ch[i]));
      this.sum += v * v;
      this.buf[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.n === this.size) {
        const pcm = this.buf.buffer;
        this.port.postMessage({ pcm, rms: Math.sqrt(this.sum / this.size) }, [pcm]);
        this.buf = new Int16Array(this.size);
        this.n = 0;
        this.sum = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm16', Pcm16);
