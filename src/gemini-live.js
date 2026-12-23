// مكالمة فورية بـ Gemini Live API (BidiGenerateContent على WebSocket) من البرنامج الرئيسي.
// المفتاح ما بيخرجش للواجهة: الواجهة بتبعت صوت PCM 16kHz، وإحنا بنرجعلها صوت PCM 24kHz وكلام مكتوب.
// WebSocket العادي اللي جوه Node/Electron (JS بس، من غير native modules).
const { EventEmitter } = require('events');
const api = require('./gemini-api');

// صوت مختلف لكل شخصية: بنات بأصوات ستات وولاد بأصوات رجالة
const VOICES = {
  boussy: 'Kore', mohra: 'Aoede', sarah: 'Leda', farida: 'Despina',
  kiro: 'Puck', kareem: 'Orus', mahmoud: 'Charon', mo: 'Fenrir', ziko: 'Achird', batman: 'Zubenelgenubi', simo: 'Iapetus',
};
const FEMALE = new Set(['boussy', 'mohra', 'sarah', 'farida']);
const voiceOf = (charId) => VOICES[charId] || (FEMALE.has(charId) ? 'Kore' : 'Puck');

// أدوات المكتب في المكالمة (نفس officeTool في main.js) ومين يقدر يستخدمها
const T = (type, description, extra = {}) => ({ type, description, ...extra });
const TOOL_DECLS = [
  { name: 'save_rule', description: 'Save a standing rule/preference Islam just told you ("from now on...") into your work guide.', parameters: { type: 'OBJECT', properties: { rule: T('STRING', 'the rule, short and clear, in Arabic') }, required: ['rule'] } },
  { name: 'assign_task', only: ['boussy'], description: 'Boussy only: hand a task to a working teammate (kiro = marketing, mohra = customer service, kareem = shop drawings/BOQ, sarah = interior design, mahmoud = accounting, mo = sales). They start immediately.', parameters: { type: 'OBJECT', properties: { to: T('STRING', 'kiro | mohra | kareem | sarah | mahmoud | mo', { enum: ['kiro', 'mohra', 'kareem', 'sarah', 'mahmoud', 'mo'] }), title: T('STRING', 'short task title'), details: T('STRING', 'what exactly to do'), due_at: T('STRING', 'ISO local deadline like 2026-12-07T17:00, empty if recurring'), recurrence: T('STRING', 'none | daily | weekdays | weekly | monthly', { enum: ['none', 'daily', 'weekdays', 'weekly', 'monthly'] }), time: T('STRING', 'HH:MM for recurring') }, required: ['to', 'title', 'details', 'due_at'] } },
  { name: 'calendar_list', description: 'Company calendar: upcoming meetings, site visits, deadlines, calls and posting dates (next N days, default 14).', parameters: { type: 'OBJECT', properties: { days: T('NUMBER', 'how many days ahead') } } },
  { name: 'calendar_add', description: 'PROPOSE an event in the company calendar (Islam approves it on his board). at = ISO local date-time like 2026-12-07T11:00.', parameters: { type: 'OBJECT', properties: { title: T('STRING', 'event title'), at: T('STRING', 'ISO local date-time'), kind: T('STRING', 'meeting | visit | deadline | call | post | other', { enum: ['meeting', 'visit', 'deadline', 'call', 'post', 'other'] }), notes: T('STRING', 'optional notes') }, required: ['title', 'at', 'kind'] } },
  { name: 'project_list', description: 'Office projects: stage, delivery date and each project action plan.', parameters: { type: 'OBJECT', properties: { all: T('BOOLEAN', 'include delivered projects') } } },
  { name: 'followup_add', only: ['mohra', 'mo'], description: 'Schedule a WhatsApp follow-up to a client (chat = exact WhatsApp chat name, or phone). when = ISO local date-time. text = ready message. It goes to Islam for approval at that time; never sent on its own.', parameters: { type: 'OBJECT', properties: { chat: T('STRING', 'exact chat name'), phone: T('STRING', 'phone, if no chat'), when: T('STRING', 'ISO local date-time'), text: T('STRING', 'the message'), why: T('STRING', 'one line reason') }, required: ['when', 'text'] } },
  { name: 'wa_chats', only: ['kiro', 'mohra', 'mo', 'mahmoud', 'boussy'], description: 'Company WhatsApp: list the most recent chats with last message, time and unread count.', parameters: { type: 'OBJECT', properties: { limit: T('NUMBER', 'how many chats') } } },
];
const toolsFor = (charId) => TOOL_DECLS.filter((t) => !t.only || t.only.includes(charId)).map(({ only, ...t }) => t);

const LIVE_RULES = [
  '## المكالمة',
  '- إنت في مكالمة صوتية مباشرة مع المهندس إسلام. اتكلم بالعامية المصرية بس، بجمل قصيرة وطبيعية زي التليفون (جملة أو اتنين، إلا لو طلب تفاصيل).',
  '- ما تقراش رموز ولا نقط ولا لينكات. الأرقام قولها بالكلام.',
  '- لو إسلام قاطعك، اسكت وكمّل على كلامه هو.',
  '- لو طلب حاجة من الأدوات (قاعدة، تاسك، مواعيد، مشاريع، فولو اب، واتساب): نفّذها بالأداة الأول، وبعدين أكّدله بالكلام في جملة: "تمام يا باشمهندس، ...". ما تقولش إنك عملت حاجة قبل ما الأداة ترد.',
  '- أي حاجة بتطلع برا الشركة أو فيها فلوس بتستنى موافقته على اللوحة.',
].join('\n');

class LiveSession extends EventEmitter {
  constructor({ key, model = api.MODELS.live, voice = 'Kore', system = '', tools = [] }) {
    super();
    this.key = key; this.model = model; this.voice = voice; this.system = system; this.tools = tools;
    this.ws = null; this.ready = false; this.closed = false;
    this.inSec = 0; this.outSec = 0;
  }

  start() {
    const WS = globalThis.WebSocket;
    if (!WS) throw new Error('WebSocket مش متاح في النسخة دي.');
    const url = `${api.WS_BASE}?key=${encodeURIComponent(this.key)}`;
    const ws = new WS(url);
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    const td = new TextDecoder();
    ws.onopen = () => {
      const model = this.model.startsWith('models/') ? this.model : `models/${this.model}`;
      this._send({
        setup: {
          model,
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } } } },
          systemInstruction: { parts: [{ text: this.system }] },
          ...(this.tools.length ? { tools: [{ functionDeclarations: this.tools }] } : {}),
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
      });
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : td.decode(ev.data)); } catch { return; }
      this._handle(m);
    };
    ws.onerror = (e) => { if (!this.closed) this.emit('error', new Error(e?.message || 'Gemini Live: الاتصال وقع')); };
    ws.onclose = (e) => { const was = this.closed; this.closed = true; this.ready = false; this.emit('close', { code: e?.code, reason: String(e?.reason || ''), byUs: was }); };
    return this;
  }

  _send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  _handle(m) {
    if (m.setupComplete) { this.ready = true; this.emit('ready'); return; }
    const sc = m.serverContent;
    if (sc) {
      for (const p of sc.modelTurn?.parts || []) {
        const d = p.inlineData;
        if (d?.data && /^audio\//.test(d.mimeType || 'audio/pcm')) {
          const rate = Number(/rate=(\d+)/.exec(d.mimeType || '')?.[1]) || 24000;
          this.outSec += (d.data.length * 0.75) / 2 / rate;
          this.emit('audio', { data: d.data, rate });
        }
      }
      if (sc.inputTranscription?.text) this.emit('inText', sc.inputTranscription.text);
      if (sc.outputTranscription?.text) this.emit('outText', sc.outputTranscription.text);
      if (sc.interrupted) this.emit('interrupted');
      if (sc.turnComplete) this.emit('turnComplete');
    }
    if (m.toolCall?.functionCalls?.length) this.emit('toolCall', m.toolCall.functionCalls);
    if (m.toolCallCancellation) this.emit('toolCancel', m.toolCallCancellation.ids || []);
    if (m.goAway) this.emit('goAway', m.goAway.timeLeft);
    if (m.usageMetadata) this.emit('usage', m.usageMetadata);
  }

  // b64: PCM 16-bit little-endian، 16kHz، mono
  sendAudio(b64) {
    if (!this.ready || !b64) return;
    // النت وقع من غير ما الاتصال يقفل: الصوت بيتكوّم ومبيتبعتش (٥٠٠ ك.ب ≈ ١٢ ثانية)، فنقفل ونقول
    if (this.ws?.bufferedAmount > 500000) {
      this.close();
      this.emit('close', { code: 0, reason: 'النت وقع أثناء المكالمة', byUs: false });
      return;
    }
    this.inSec += (b64.length * 0.75) / 2 / 16000;
    this._send({ realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } } });
  }

  sendText(text) { if (this.ready && text) this._send({ realtimeInput: { text: String(text) } }); }

  sendToolResponses(list) {
    this._send({ toolResponse: { functionResponses: list.map((r) => ({ id: r.id, name: r.name, response: r.error ? { error: String(r.error) } : { result: String(r.result ?? '') } })) } });
  }

  // تكلفة تقريبية لحد دلوقتي
  usd() { return this.inSec * api.PRICE.live.inPerSec + this.outSec * api.PRICE.live.outPerSec; }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.ws?.close(1000, 'bye'); } catch { /* ignore */ }
  }
}

module.exports = { LiveSession, VOICES, voiceOf, toolsFor, TOOL_DECLS, LIVE_RULES };
