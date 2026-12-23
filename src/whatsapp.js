// واتساب الشركة جوه البرنامج: واتساب ويب في شباك لوحده بجلسة دايمة (إسلام بيعمل سكان مرة واحدة).
// كيرو ومهرة بيقروا الشاتات، ويجهزوا ردود. مفيش رسالة بتطلع غير لما إسلام يوافق (outbox).
const { EmbedView } = require('./embed');

const URL_WA = process.env.IBTKAR_WA_URL || 'https://web.whatsapp.com/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// كود بيتنفذ جوه صفحة واتساب ويب. بنجرب كذا selector لأن واتساب بيغير شكله كل شوية.
const PAGE_HELPERS = `
(() => {
  if (window.__ibk) return;
  const q = (sel, root = document) => { for (const s of sel.split('||')) { const e = root.querySelector(s.trim()); if (e) return e; } return null; };
  const qa = (sel, root = document) => { for (const s of sel.split('||')) { const e = root.querySelectorAll(s.trim()); if (e.length) return [...e]; } return []; };
  const S = {
    side: '#pane-side',
    rows: '#pane-side [role="listitem"]||#pane-side [role="row"]||#pane-side > div > div > div > div',
    title: 'span[title][dir="auto"]||span[title]',
    main: '#main',
    msgRows: '#main [role="row"]||#main .message-in, #main .message-out',
    compose: '#main footer div[contenteditable="true"]||footer div[contenteditable="true"][role="textbox"]',
    search: '#side div[contenteditable="true"]||#side input[type="text"]||div[contenteditable="true"][data-tab="3"]',
    header: '#main header span[dir="auto"][title]||#main header span[dir="auto"]',
    qr: 'canvas[aria-label]||div[data-ref] canvas||[data-testid="qrcode"]',
  };
  const fire = (el) => { for (const t of ['mousedown', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); };
  window.__ibk = {
    state() {
      if (q(S.side)) return { state: 'ready' };
      if (q(S.qr)) return { state: 'qr' };
      return { state: 'loading' };
    },
    chats(limit = 30) {
      return qa(S.rows).slice(0, limit).map((r) => {
        const t = q(S.title, r);
        const spans = [...r.querySelectorAll('span[title]')].map((s) => s.getAttribute('title')).filter(Boolean);
        const badge = [...r.querySelectorAll('span[aria-label]')].map((s) => s.getAttribute('aria-label')).find((a) => /unread|غير مقروء/i.test(a || '')) || '';
        const unread = Number((/\\d+/.exec(badge) || [0])[0]) || (badge ? 1 : 0);
        const txt = (r.innerText || '').split('\\n').map((x) => x.trim()).filter(Boolean);
        return { name: t ? t.getAttribute('title') : (txt[0] || ''), last: spans[1] || txt.slice(2).join(' ').slice(0, 160), time: txt[1] || '', unread };
      }).filter((c) => c.name);
    },
    open(name) {
      const row = qa(S.rows).find((r) => { const t = q(S.title, r); return t && t.getAttribute('title').trim() === String(name).trim(); })
        || qa(S.rows).find((r) => { const t = q(S.title, r); return t && t.getAttribute('title').includes(name); });
      if (!row) return false;
      fire(q('[role="gridcell"]||div[tabindex]', row) || row);
      return true;
    },
    current() { const h = q(S.header); return h ? (h.getAttribute('title') || h.textContent || '').trim() : ''; },
    messages(limit = 30) {
      const out = [];
      for (const r of qa(S.msgRows)) {
        const c = r.querySelector('.copyable-text[data-pre-plain-text]');
        const meta = c ? c.getAttribute('data-pre-plain-text') : '';
        const m = /^\\[([^\\]]+)\\]\\s*([^:]*):/.exec(meta || '');
        const body = c ? (c.querySelector('span.selectable-text') || c).innerText : '';
        const mine = !!r.querySelector('.message-out') || r.classList.contains('message-out');
        const img = !!r.querySelector('img[src^="blob:"]');
        if (!body && !img) continue;
        out.push({ at: m ? m[1] : '', from: mine ? 'إحنا' : (m ? m[2].trim() : ''), text: (body || '').trim(), image: img || undefined });
      }
      return out.slice(-limit);
    },
    focusCompose() { const c = q(S.compose); if (!c) return false; c.focus(); return true; },
    focusSearch() { const s = q(S.search); if (!s) return false; s.focus(); fire(s); return true; },
    firstResult() { const r = qa(S.rows)[0]; if (!r) return false; fire(q('[role="gridcell"]||div[tabindex]', r) || r); return true; },
    composeText() { const c = q(S.compose); return c ? c.innerText.trim() : null; },
    // شباك معاينة الصورة بعد اللصق: خانة الكابشن
    captionBox() { const c = q('div[contenteditable="true"][data-tab="10"]||div[role="dialog"] div[contenteditable="true"]||span[data-icon="send"]'); if (!c) return false; if (c.isContentEditable) c.focus(); return true; },
    mediaSend() { const b = q('span[data-icon="send"]||div[role="button"][aria-label="Send"]||div[role="button"][aria-label="إرسال"]'); if (!b) return false; fire(b.closest('div[role="button"]') || b); return true; },
    clearSearch() { const s = q(S.search); if (!s) return; s.focus(); document.execCommand('selectAll'); document.execCommand('delete'); },
  };
})();
`;

class WhatsApp {
  constructor({ icon, onState } = {}) {
    this.icon = icon;
    this.onState = onState;
    this.lock = Promise.resolve();
    this.page = new EmbedView({ url: URL_WA, partition: 'persist:whatsapp', ua: UA, title: 'واتساب الشركة · مكتب ابتكار', icon });
    this.onShow = null; // main.js بيحطها: تفتح الشاشة المقسومة جوه البرنامج
  }

  // متوافق مع الكود القديم: wa.win.webContents / wa.win.isDestroyed()
  get win() {
    if (!this.page.alive) return null;
    const p = this.page;
    return { webContents: p.view.webContents, isDestroyed: () => !p.alive, loadURL: (u, o) => p.loadURL(u, o) };
  }

  ensure(show = false) {
    this.page.ensure();
    if (show) { if (this.onShow) this.onShow(); else this.page.popout(); }
    return this.win;
  }

  show() { this.ensure(true); }
  quit() { this.page.quit(); }

  // الشات المفتوح دلوقتي في الواتساب (من غير ما نفتح شات تاني)
  peek(limit = 20) {
    return this.serial(async () => {
      await this.ready();
      return this.js(`({ chat: __ibk.current(), messages: __ibk.messages(${Number(limit) || 20}) })`);
    });
  }

  async js(code) {
    const w = this.ensure(false);
    if (w.webContents.isLoading()) await new Promise((ok) => { w.webContents.once('did-stop-loading', ok); setTimeout(ok, 20000); });
    await w.webContents.executeJavaScript(PAGE_HELPERS, true);
    return w.webContents.executeJavaScript(code, true);
  }

  // كل عمليات الواتساب ورا بعض علشان ما يفتحوش شاتين في نفس الوقت
  serial(fn) {
    this.pending = (this.pending || 0) + 1;
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {}).then(() => { this.pending--; });
    return run;
  }

  // نظرة سريعة من غير انتظار (للمراقب الصامت ومراقب الصحة): فحص واحد للحالة، ولو مش جاهز بنرجع على طول
  async quick(code) {
    if (!this.page.alive) return { state: 'off' };
    const wc = this.page.view.webContents;
    if (wc.isLoading()) return { state: 'loading' };
    let timer;
    try {
      return await Promise.race([
        (async () => {
          await wc.executeJavaScript(PAGE_HELPERS, true);
          const s = await wc.executeJavaScript('__ibk.state()', true);
          return s.state === 'ready' && code ? { ...s, data: await wc.executeJavaScript(code, true) } : s;
        })(),
        new Promise((_ok, no) => { timer = setTimeout(() => no(new Error('الصفحة مش بترد')), 5000); }),
      ]);
    } catch (e) { return { state: 'error', error: e.message }; } finally { clearTimeout(timer); }
  }

  stateQuick() { return this.quick(); }

  async chatsQuick(limit = 20) {
    if (this.pending) return { ok: false, state: 'busy' }; // فيه رسالة بتتبعت أو شات بيتقري دلوقتي
    const r = await this.quick(`__ibk.chats(${Number(limit) || 20})`);
    return r.state === 'ready' ? { ok: true, state: 'ready', chats: r.data || [] } : { ok: false, state: r.state, error: r.error };
  }

  async state() {
    try { return await this.js('__ibk.state()'); } catch (e) { return { state: 'error', error: e.message }; }
  }

  async ready() {
    for (let i = 0; i < 40; i++) {
      const s = await this.state();
      if (s.state === 'ready') return true;
      if (s.state === 'qr') { const e = new Error('الواتساب محتاج سكان: افتح زرار 💬 واتساب في البرنامج واعمل سكان من الموبايل (مرة واحدة بس).'); e.code = 'WA_QR'; throw e; }
      await sleep(500);
    }
    const e = new Error('الواتساب لسه بيحمّل أو مش فاتح. جرب كمان شوية.'); e.code = 'WA_LOADING'; throw e;
  }

  chats(limit = 30) {
    return this.serial(async () => { await this.ready(); return this.js(`__ibk.chats(${Number(limit) || 30})`); });
  }

  async _open(name) {
    if (await this.js(`__ibk.open(${JSON.stringify(name)})`)) { await sleep(900); return true; }
    // مش في أول القايمة: ندور عليه
    if (!(await this.js('__ibk.focusSearch()'))) return false;
    await sleep(200);
    this.win.webContents.insertText(String(name));
    await sleep(1500);
    const ok = await this.js(`__ibk.open(${JSON.stringify(name)}) || __ibk.firstResult()`);
    await sleep(900);
    return ok;
  }

  // بحث باسم الجروب: بيرجع الأسماء اللي ظهرت
  search(name) {
    return this.serial(async () => {
      await this.ready();
      if (!(await this.js('__ibk.focusSearch()'))) return [];
      await sleep(200);
      this.win.webContents.insertText(String(name));
      await sleep(1500);
      const list = await this.js('__ibk.chats(20)');
      await this.js('__ibk.clearSearch()');
      return list;
    });
  }

  // صور + كلام: الصورة بتتلصق من الكليببورد، والكلام بيتكتب كابشن على أول صورة
  sendImages({ chat, files, caption }) {
    return this.serial(async () => {
      const { clipboard, nativeImage } = require('electron');
      await this.ready();
      if (!(await this._open(chat))) throw new Error(`مش لاقي شات باسم "${chat}" في الواتساب.`);
      const target = await this.js('__ibk.current()');
      if (target && !target.includes(chat) && !String(chat).includes(target)) throw new Error(`الشات اللي اتفتح "${target}" مش هو "${chat}"، فما بعتش.`);
      const w = this.win;
      let i = 0;
      for (const f of files) {
        const img = nativeImage.createFromPath(f);
        if (img.isEmpty()) throw new Error(`الصورة مش بتفتح: ${f}`);
        if (!(await this.js('__ibk.focusCompose()'))) throw new Error('مش لاقي خانة الكتابة في الشات.');
        clipboard.writeImage(img);
        w.webContents.paste();
        let ok = false;
        for (let k = 0; k < 20 && !(ok = await this.js('__ibk.captionBox()')); k++) await sleep(300);
        if (!ok) throw new Error('شباك الصورة ما فتحش في الواتساب.');
        if (i === 0 && caption) {
          const lines = String(caption).split('\n');
          for (let j = 0; j < lines.length; j++) {
            if (lines[j]) w.webContents.insertText(lines[j]);
            if (j < lines.length - 1) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['shift'] }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers: ['shift'] }); }
            await sleep(40);
          }
        }
        await sleep(400);
        if (!(await this.js('__ibk.mediaSend()'))) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); }
        await sleep(2500);
        i++;
      }
      return { ok: true, chat: target || chat, images: i };
    });
  }

  read(name, limit = 30) {
    return this.serial(async () => {
      await this.ready();
      if (!(await this._open(name))) throw new Error(`مش لاقي شات باسم "${name}" في الواتساب.`);
      const chat = await this.js('__ibk.current()');
      const msgs = await this.js(`__ibk.messages(${Number(limit) || 30})`);
      return { chat, messages: msgs };
    });
  }

  // الإرسال الفعلي: بيتنادى بس بعد موافقة إسلام
  send({ chat, phone, text }) {
    return this.serial(async () => {
      await this.ready();
      const w = this.win;
      if (phone) {
        const p = String(phone).replace(/[^\d]/g, '').replace(/^0(?=1\d{9}$)/, '20');
        await w.loadURL(`${URL_WA.replace(/\/$/, '')}/send?phone=${p}`, { userAgent: UA });
        await this.ready();
        for (let i = 0; i < 30 && !(await this.js('__ibk.focusCompose()')); i++) await sleep(500);
      } else if (!(await this._open(chat))) throw new Error(`مش لاقي شات باسم "${chat}" في الواتساب.`);
      const target = await this.js('__ibk.current()');
      if (chat && !phone && target && !target.includes(chat) && !String(chat).includes(target)) throw new Error(`الشات اللي اتفتح "${target}" مش هو "${chat}"، فما بعتش.`);
      if (!(await this.js('__ibk.focusCompose()'))) throw new Error('مش لاقي خانة الكتابة في الشات.');
      const lines = String(text).split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) w.webContents.insertText(lines[i]);
        if (i < lines.length - 1) {
          w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['shift'] });
          w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers: ['shift'] });
        }
        await sleep(40);
      }
      await sleep(300);
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      w.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      await sleep(1200);
      const left = await this.js('__ibk.composeText()');
      if (left) throw new Error('الرسالة اتكتبت بس ما اتبعتتش، افتح الواتساب وشوفها.');
      return { ok: true, chat: target || chat || phone };
    });
  }
}

module.exports = { WhatsApp };
