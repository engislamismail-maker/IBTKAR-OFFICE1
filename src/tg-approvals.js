// 📲 الموافقات على تليجرام: أي رسالة واتساب أو بوست مستني موافقة إسلام بيوصله بـ ٣ زراير (تمام / عدّل / الغي).
// مفيش حاجة بتتنفذ من هنا غير بعد ضغطة إسلام نفسه، وعلى نفس النص اللي هو شايفه.
const crypto = require('crypto');

const EDIT_MS = 5 * 60 * 1000;
const sig = (t) => crypto.createHash('sha1').update(String(t)).digest('hex').slice(0, 10);
const OPEN = new Set(['pending', 'error']);
const KINDS = ['wa', 'so']; // wa = رسالة واتساب، so = بوست/ستوري/ريلز

class TgApprovals {
  // deps: { store, pick(charId) => { id, bot } | null, botOf(id), items(kind), text(kind, item), head(kind, item), photos(kind, item),
  //         approve(kind, item) => { ok, error, note }, reject(kind, item), rewrite(kind, item, note) => نص جديد, setText(kind, item, text), onClosed(kind, item) }
  constructor(deps) {
    this.deps = deps;
    this.awaiting = {}; // botId -> { kind, id, until }
    this.scanning = false;
    this.again = false;
    if (!deps.store.data.tgApproveSince) { deps.store.data.tgApproveSince = Date.now(); deps.store.save(); }
  }

  find(kind, id) { return this.deps.items(kind).find((x) => x.id === id); }

  buttons(kind, item) {
    const d = (a) => `${a}:${kind}:${item.id}`;
    // السوشيال ما بيتنشرش لوحده، فالزرار ما يقولش "ابعت"
    return [[{ text: kind === 'wa' ? '✅ تمام ابعت' : '✅ تمام اعتمده', data: d('ok') }], [{ text: '✏ عدّل', data: d('ed') }, { text: '❌ الغي', data: d('no') }]];
  }

  body(kind, item) { return `${this.deps.head(kind, item)}\n\n${this.deps.text(kind, item)}`; }

  // بتتنادى بعد أي تغيير (ومهلة قصيرة): بتبعت الجديد، وبتقفل رسايل اللي اتقرر فيه من البرنامج
  schedule(ms = 1500) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.scan().catch(() => {}), ms);
  }

  async scan({ resend = false } = {}) {
    if (this.scanning) { this.again = true; return 0; }
    this.scanning = true;
    let sent = 0;
    try {
      for (const kind of KINDS) {
        for (const item of this.deps.items(kind)) {
          if (!OPEN.has(item.status)) { if (!item.closed && item.status !== 'sending') await this.close(kind, item); continue; }
          if (!this.deps.text(kind, item).trim() || item.status === 'error') continue;
          if (resend || (!item.tg && item.at >= this.deps.store.data.tgApproveSince)) { if (await this.push(kind, item)) sent++; }
        }
      }
    } finally {
      this.scanning = false;
      if (this.again) { this.again = false; this.schedule(300); }
    }
    return sent;
  }

  async push(kind, item) {
    const p = this.deps.pick(item.charId || item.by || 'kiro');
    if (!p) return false;
    const old = item.tg;
    const text = this.deps.text(kind, item);
    item.tg = { bot: p.id, sig: sig(text) }; // قبل الإرسال علشان ما يتبعتش مرتين
    try {
      for (const f of this.deps.photos(kind, item).slice(0, 3)) await p.bot.sendPhoto(f);
      const full = this.body(kind, item);
      // حد تليجرام ٤٠٩٦ حرف: الطويل بيتبعت كامل الأول، والزراير تحته، علشان ما يوافقش على حاجة مش شايفها
      if (full.length > 3900) await p.bot.send(full);
      item.tg.msg = await p.bot.sendWithButtons(full.length > 3900 ? `${this.deps.head(kind, item)}\n\n(النص كامل فوق ☝️)` : full, this.buttons(kind, item));
      if (old?.msg) await this.deps.botOf(old.bot)?.editMessageText(old.msg, '↓ اتبعتت تاني تحت');
    } catch (e) {
      if (old) item.tg = old; else delete item.tg;
      return false;
    }
    this.deps.store.save();
    return true;
  }

  // العنصر اتقرر فيه (من هنا أو من البرنامج): نشيل الزراير ونكتب النتيجة
  async close(kind, item) {
    item.closed = true;
    this.deps.store.save();
    this.deps.onClosed?.(kind, item);
    if (!item.tg?.msg) return;
    const label = { sent: '✅ اتبعت', scheduled: `✅ وافقت. هتتبعت ${item.sendAt ? new Date(item.sendAt).toLocaleString('ar-EG', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : 'في معادها'}`, approved: '✅ اعتمدته. جاهز تنشره من شاشة ميتا', published: '✅ اتنشر', rejected: '❌ اتلغى' }[item.status] || item.status;
    await this.deps.botOf(item.tg.bot)?.editMessageText(item.tg.msg, `${label}\n\n${this.body(kind, item)}`.slice(0, 4000));
  }

  async onButton(botId, q) {
    const bot = this.deps.botOf(botId);
    const [act, kind, id] = q.data.split(':');
    const item = KINDS.includes(kind) ? this.find(kind, id) : null;
    if (!item) { await bot.answerCallbackQuery(q.id, 'الطلب ده مش موجود دلوقتي.'); await bot.editMessageText(q.messageId, 'الطلب ده اتشال من البرنامج.'); return; }
    if (!OPEN.has(item.status)) { await bot.answerCallbackQuery(q.id, 'اتقرر فيه قبل كده.'); return; }
    // رسالة قديمة أو النص اتغير من البرنامج: لازم يشوف النسخة الأخيرة الأول
    if (act === 'ok' && (item.tg?.msg !== q.messageId || item.tg.sig !== sig(this.deps.text(kind, item)))) {
      await bot.answerCallbackQuery(q.id, 'النص اتغير، بعتلك النسخة الأخيرة تراجعها.');
      await this.push(kind, item);
      return;
    }
    if (act === 'no') {
      await bot.answerCallbackQuery(q.id, 'اتلغى');
      await this.deps.reject(kind, item);
      if (!item.closed) await this.close(kind, item);
      return;
    }
    if (act === 'ed') {
      this.awaiting[botId] = { kind, id, until: Date.now() + EDIT_MS };
      await bot.answerCallbackQuery(q.id, 'قولي عايزها إزاي');
      await bot.send('✏ عايزها تتغير إزاي؟ اكتب أو ابعت فويس خلال ٥ دقايق.');
      return;
    }
    if (act !== 'ok') return;
    await bot.answerCallbackQuery(q.id, '⏳ ثانية...');
    const r = await this.deps.approve(kind, item);
    if (r.ok) { if (!item.closed) await this.close(kind, item); return; }
    item.tg.sig = sig(this.deps.text(kind, item)); // الرسالة تحت فيها النص الحالي (ممكن يكون اتزاد عليه التوقيع)
    await bot.editMessageText(q.messageId, `⚠️ ما اتبعتتش: ${r.error || 'خطأ'}\nدوس تمام تاني لما المشكلة تتحل.\n\n${this.body(kind, item)}`.slice(0, 4000), this.buttons(kind, item));
  }

  // رسالة من إسلام: لو مستنيين منه تعديل، دي هي. بترجع null لو مالناش دعوة بيها
  async onText(botId, text) {
    const w = this.awaiting[botId];
    if (!w) return null;
    delete this.awaiting[botId];
    if (Date.now() > w.until || /^\//.test(text)) return null;
    const item = this.find(w.kind, w.id);
    if (!item || !OPEN.has(item.status)) return 'الطلب ده اتقرر فيه خلاص.';
    const before = this.deps.text(w.kind, item);
    let next;
    try { next = String(await this.deps.rewrite(w.kind, item, text) || '').trim(); } catch (e) {
      this.awaiting[botId] = { ...w, until: Date.now() + EDIT_MS };
      return `ما عرفتش أعدّلها دلوقتي: ${e.message}\nابعت التعديل تاني.`;
    }
    if (!next) return 'التعديل طلع فاضي، دوس عدّل وجرّب تاني.';
    // ممكن يكون قرر من البرنامج وإحنا بنكتب
    if (!OPEN.has(item.status) || this.deps.text(w.kind, item) !== before) return 'الطلب اتغير من البرنامج وإنت بتعدّل، شوف النسخة الأخيرة.';
    item.status = 'pending';
    this.deps.setText(w.kind, item, next);
    await this.push(w.kind, item);
    return '';
  }
}

module.exports = { TgApprovals };
