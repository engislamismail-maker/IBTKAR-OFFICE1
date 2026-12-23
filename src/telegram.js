// بوسي على تليجرام: إسلام يكلم المكتب من الموبايل وهو برا.
// البوت بيرد على تليفون إسلام بس (بعد ما يبعت كود الربط اللي ظاهر في البرنامج).
const fs = require('fs');
const path = require('path');

const API = process.env.IBTKAR_TG_API || 'https://api.telegram.org';

class Telegram {
  // handlers: { onText(text, who) => reply, onVoice(buffer) => text, onFile(localPath, name, caption) => reply, getToken, store, log }
  // getCfg: مكان إعدادات البوت ده (بوسي في store.data.telegram، والباقي في store.data.tgBots[id])
  // trustChat: لو إسلام رابط بوت بوسي، أي بوت تاني يتربط لوحده أول ما يكلمه من نفس الحساب
  constructor({ store, getToken, onText, onVoice, onFile, onButton, log, getCfg, charName, trustChat }) {
    this.store = store;
    this.getCfg = getCfg;
    this.charName = charName || 'بوسي';
    this.trustChat = trustChat;
    this.getToken = getToken;
    this.onText = onText;
    this.onVoice = onVoice;
    this.onFile = onFile;
    this.onButton = onButton;
    this.lastPollAt = 0;
    this.chain = Promise.resolve();
    this.log = log || (() => {});
    this.running = false;
    this.offset = 0;
    this.status = 'off';
    this.lastError = '';
    this.me = null;
  }

  get cfg() {
    if (this.getCfg) return this.getCfg();
    if (!this.store.data.telegram) this.store.data.telegram = { chatId: null, pairCode: String(Math.floor(100000 + Math.random() * 900000)) };
    return this.store.data.telegram;
  }

  // المهلة شغالة لحد ما الرد كله يتقري (مش بس لحد ما الهيدر يوصل)
  async req(url, opts, timeoutMs, read) {
    const { net } = require('electron');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await net.fetch(url, { ...opts, signal: ctrl.signal });
      return await read(res);
    } catch (e) {
      if (ctrl.signal.aborted) throw new Error('تليجرام ما ردش في الوقت.');
      throw e;
    } finally {
      clearTimeout(t);
    }
  }

  async readJson(res) {
    const j = await res.json().catch((e) => { if (e?.name === 'AbortError') throw e; return {}; });
    if (!j.ok) throw Object.assign(new Error(j.description || `Telegram ${res.status}`), { status: res.status });
    return j.result;
  }

  call(method, body, { timeoutMs = 20000 } = {}) {
    return this.req(`${API}/bot${this.getToken()}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }, timeoutMs, this.readJson);
  }

  async download(fileId, dir) {
    const f = await this.call('getFile', { file_id: fileId });
    const buf = await this.req(`${API}/file/bot${this.getToken()}/${f.file_path}`, {}, 120000, async (res) => {
      if (!res.ok) throw new Error('ما قدرتش أنزّل الملف');
      return Buffer.from(await res.arrayBuffer());
    });
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `${Date.now()}-${path.basename(f.file_path)}`);
    fs.writeFileSync(out, buf);
    return { path: out, buf };
  }

  async send(text) {
    if (!this.cfg.chatId || !this.getToken()) return;
    const chunks = String(text || '').match(/[\s\S]{1,3800}/g) || [];
    for (const c of chunks) await this.call('sendMessage', { chat_id: this.cfg.chatId, text: c }).catch((e) => this.log(`تليجرام: ${e.message}`));
  }

  // صورة من الجهاز + كابشن (للكتالوج)
  async sendPhoto(file, caption = '') {
    if (!this.cfg.chatId || !this.getToken()) return;
    try {
      const fd = new FormData();
      fd.append('chat_id', String(this.cfg.chatId));
      if (caption) fd.append('caption', String(caption).slice(0, 1000));
      fd.append('photo', new Blob([fs.readFileSync(file)]), path.basename(file));
      await this.req(`${API}/bot${this.getToken()}/sendPhoto`, { method: 'POST', body: fd }, 60000, this.readJson);
    } catch (e) {
      this.log(`تليجرام: ${e.message}`);
      if (caption) await this.send(caption);
    }
  }

  // رسالة بزراير تحتها. buttons = [[{ text, data }]] ، وبترجع رقم الرسالة علشان نعدّلها بعدين
  async sendWithButtons(text, buttons) {
    if (!this.cfg.chatId || !this.getToken()) return null;
    const m = await this.call('sendMessage', { chat_id: this.cfg.chatId, text: String(text), reply_markup: { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) } });
    return m.message_id;
  }

  answerCallbackQuery(id, text = '') { return this.call('answerCallbackQuery', { callback_query_id: id, text: String(text).slice(0, 190) }).catch(() => {}); }

  // من غير buttons الزراير بتتشال من الرسالة
  editMessageText(messageId, text, buttons = null) {
    return this.call('editMessageText', { chat_id: this.cfg.chatId, message_id: messageId, text: String(text), ...(buttons ? { reply_markup: { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) } } : {}) })
      .catch((e) => { if (!/not modified/i.test(e.message)) this.log(`تليجرام: ${e.message}`); });
  }

  async start() {
    if (this.running || !this.getToken()) return;
    this.running = true;
    this.status = 'connecting';
    try {
      this.me = await this.call('getMe');
      this.status = 'on';
      this.lastError = '';
    } catch (err) {
      this.running = false;
      this.status = 'error';
      this.lastError = err.status === 401 || err.status === 404 ? 'التوكن غلط. انسخه تاني من BotFather.' : `مش قادر أوصل لتليجرام: ${err.message}`;
      return;
    }
    this.lastPollAt = Date.now();
    this.loop();
  }

  stop() { this.running = false; this.status = 'off'; this.gen = (this.gen || 0) + 1; }

  // بيقفل اللفة القديمة ويبدأ واحدة جديدة (مراقب الصحة بيناديها لو الاستقبال وقف)
  async restart() { this.stop(); await this.start(); }

  async loop() {
    const gen = this.gen = (this.gen || 0) + 1;
    while (this.running && gen === this.gen) {
      try {
        const ups = await this.call('getUpdates', { offset: this.offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, { timeoutMs: 65000 });
        if (gen !== this.gen) return;
        this.lastPollAt = Date.now();
        for (const u of ups) {
          this.offset = u.update_id + 1;
          // الرسايل ورا بعض بالترتيب، بس من غير ما توقف الاستقبال: الموظف ممكن ياخد دقايق في الرد والزراير لازم ترد على طول
          if (u.message) this.chain = this.chain.then(() => this.handle(u.message)).catch((e) => this.log(`تليجرام: ${e.message}`));
          else if (u.callback_query) this.button(u.callback_query).catch((e) => this.log(`تليجرام: ${e.message}`));
        }
        this.status = 'on';
      } catch (err) {
        if (!this.running || gen !== this.gen) break;
        if (err.status === 401) { this.status = 'error'; this.lastError = 'التوكن اتلغى أو غلط.'; this.running = false; break; }
        this.status = 'retrying';
        await new Promise((ok) => setTimeout(ok, 10000));
      }
    }
  }

  // زرار اتداس. بنقبل من شات إسلام المربوط بس
  async button(q) {
    if (!this.cfg.chatId || q.message?.chat?.id !== this.cfg.chatId) { await this.answerCallbackQuery(q.id, 'البوت ده خاص.'); return; }
    if (!this.onButton) { await this.answerCallbackQuery(q.id); return; }
    await this.onButton({ id: q.id, data: String(q.data || ''), messageId: q.message.message_id });
  }

  async handle(m) {
    const chat = m.chat?.id;
    const text = (m.text || m.caption || '').trim();
    const cfg = this.cfg;
    // الربط: أول مرة لازم الكود اللي في البرنامج
    if (!cfg.chatId) {
      const trusted = this.trustChat && chat && this.trustChat() === chat;
      if (trusted || text.replace(/^\/start\s*/, '').trim() === cfg.pairCode) {
        cfg.chatId = chat;
        cfg.name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ');
        this.store.save();
        const hi = this.getCfg
          ? `أهلًا يا باشمهندس 🤍 أنا ${this.charName}. ده الشات بتاعي، أي حاجة تكتبها هنا هتوصلني على طول.\nتقدر تبعت صور أو ملفات أو فويس.`
          : 'أهلًا يا باشمهندس 🤍 أنا بوسي. البوت اتربط بتليفونك، وأي حاجة تكتبها هنا هتوصل المكتب.\n\nتقدر تكلم أي حد بإنك تبدأ باسمه، زي: "كيرو فكرة بوست للجمعة".\nوتبعت صور أو ملفات أو فويس.';
        await this.call('sendMessage', { chat_id: chat, text: hi });
        if (trusted && text && !/^\/start/.test(text)) await this.send(await this.onText(text));
        return;
      }
      await this.call('sendMessage', { chat_id: chat, text: 'البوت ده خاص بمكتب ابتكار. ابعت كود الربط اللي ظاهر في إعدادات البرنامج.' });
      return;
    }
    if (chat !== cfg.chatId) {
      await this.call('sendMessage', { chat_id: chat, text: 'البوت ده خاص.' }).catch(() => {});
      return;
    }
    await this.call('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
    const dir = path.join(this.store.dir, 'telegram');
    if (m.voice || m.audio) {
      const f = await this.download((m.voice || m.audio).file_id, dir);
      const heard = await this.onVoice(f.buf, f.path);
      if (!heard) { await this.send('ما سمعتش كويس يا باشمهندس، ابعتها تاني أو اكتبها ✍️'); return; }
      await this.send(`🎤 «${heard}»`);
      await this.send(await this.onText(heard));
      return;
    }
    const doc = m.document || m.video || m.animation || m.video_note || (m.photo ? m.photo[m.photo.length - 1] : null);
    if (doc) {
      // ألبوم صور: الكابشن بييجي مع أول صورة بس، فبنفتكره لباقي الألبوم
      let cap = text;
      if (m.media_group_id) {
        this.groupCaps = this.groupCaps || {};
        if (cap) this.groupCaps[m.media_group_id] = cap;
        else cap = this.groupCaps[m.media_group_id] || '';
      }
      // البوتات بتنزّل لحد 20MB بس (حد تليجرام نفسه)
      if (doc.file_size && doc.file_size > 20 * 1024 * 1024) { await this.send('الملف ده أكبر من 20MB وتليجرام مش بيسمح للبوت ينزّله 😕 ابعته مضغوط شوية، أو حطه في فولدر instagram-inbox على الكمبيوتر.'); return; }
      let f;
      try { f = await this.download(doc.file_id, dir); } catch (err) {
        await this.send(/too big/i.test(err.message) ? 'الملف أكبر من 20MB وتليجرام مش بيسمح للبوت ينزّله 😕' : `ما قدرتش أنزّل الملف: ${err.message}`);
        return;
      }
      const name = m.document?.file_name || m.video?.file_name || path.basename(f.path);
      await this.send(await this.onFile(f.path, name, cap, { group: m.media_group_id || '', first: !m.media_group_id || !this._seenGroup(m.media_group_id), video: !!(m.video || m.animation || m.video_note) }));
      return;
    }
    if (text) await this.send(await this.onText(text));
  }

  _seenGroup(id) {
    this.groups = this.groups || new Set();
    if (this.groups.has(id)) return true;
    this.groups.add(id);
    if (this.groups.size > 50) this.groups = new Set([...this.groups].slice(-20));
    return false;
  }

  state() {
    const c = this.cfg;
    return { hasToken: !!this.getToken(), status: this.status, lastPollAt: this.lastPollAt, error: this.lastError, bot: this.me?.username || '', paired: !!c.chatId, pairName: c.name || '', pairCode: c.pairCode, forward: c.forward !== false };
  }

  unpair() {
    this.cfg.chatId = null;
    this.cfg.name = '';
    this.cfg.pairCode = String(Math.floor(100000 + Math.random() * 900000));
    this.store.save();
  }
}

module.exports = { Telegram };
