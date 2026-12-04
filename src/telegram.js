// بوسي على تليجرام: إسلام يكلم المكتب من الموبايل وهو برا.
// البوت بيرد على تليفون إسلام بس (بعد ما يبعت كود الربط اللي ظاهر في البرنامج).
const fs = require('fs');
const path = require('path');

const API = process.env.IBTKAR_TG_API || 'https://api.telegram.org';

class Telegram {
  // handlers: { onText(text, who) => reply, onVoice(buffer) => text, onFile(localPath, name, caption) => reply, getToken, store, log }
  // getCfg: مكان إعدادات البوت ده (بوسي في store.data.telegram، والباقي في store.data.tgBots[id])
  // trustChat: لو إسلام رابط بوت بوسي، أي بوت تاني يتربط لوحده أول ما يكلمه من نفس الحساب
  constructor({ store, getToken, onText, onVoice, onFile, log, getCfg, charName, trustChat }) {
    this.store = store;
    this.getCfg = getCfg;
    this.charName = charName || 'بوسي';
    this.trustChat = trustChat;
    this.getToken = getToken;
    this.onText = onText;
    this.onVoice = onVoice;
    this.onFile = onFile;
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

  async call(method, body, { timeoutMs = 20000 } = {}) {
    const { net } = require('electron');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await net.fetch(`${API}/bot${this.getToken()}/${method}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: ctrl.signal,
      });
      const j = await res.json().catch(() => ({}));
      if (!j.ok) {
        const e = new Error(j.description || `Telegram ${res.status}`);
        e.status = res.status;
        throw e;
      }
      return j.result;
    } finally {
      clearTimeout(t);
    }
  }

  async download(fileId, dir) {
    const { net } = require('electron');
    const f = await this.call('getFile', { file_id: fileId });
    const res = await net.fetch(`${API}/file/bot${this.getToken()}/${f.file_path}`);
    if (!res.ok) throw new Error('ما قدرتش أنزّل الملف');
    const buf = Buffer.from(await res.arrayBuffer());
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
    const { net } = require('electron');
    try {
      const fd = new FormData();
      fd.append('chat_id', String(this.cfg.chatId));
      if (caption) fd.append('caption', String(caption).slice(0, 1000));
      fd.append('photo', new Blob([fs.readFileSync(file)]), path.basename(file));
      const res = await net.fetch(`${API}/bot${this.getToken()}/sendPhoto`, { method: 'POST', body: fd });
      const j = await res.json().catch(() => ({}));
      if (!j.ok) throw new Error(j.description || `Telegram ${res.status}`);
    } catch (e) {
      this.log(`تليجرام: ${e.message}`);
      if (caption) await this.send(caption);
    }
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
    this.loop();
  }

  stop() { this.running = false; this.status = 'off'; }

  async loop() {
    while (this.running) {
      try {
        const ups = await this.call('getUpdates', { offset: this.offset, timeout: 50, allowed_updates: ['message'] }, { timeoutMs: 65000 });
        for (const u of ups) {
          this.offset = u.update_id + 1;
          if (u.message) await this.handle(u.message).catch((e) => this.log(`تليجرام: ${e.message}`));
        }
        this.status = 'on';
      } catch (err) {
        if (!this.running) break;
        if (err.status === 401) { this.status = 'error'; this.lastError = 'التوكن اتلغى أو غلط.'; this.running = false; break; }
        this.status = 'retrying';
        await new Promise((ok) => setTimeout(ok, 10000));
      }
    }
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
    return { hasToken: !!this.getToken(), status: this.status, error: this.lastError, bot: this.me?.username || '', paired: !!c.chatId, pairName: c.name || '', pairCode: c.pairCode, forward: c.forward !== false };
  }

  unpair() {
    this.cfg.chatId = null;
    this.cfg.name = '';
    this.cfg.pairCode = String(Math.floor(100000 + Math.random() * 900000));
    this.store.save();
  }
}

module.exports = { Telegram };
