// تخزين بسيط في ملف JSON جوه فولدر بيانات البرنامج.
// مفيش أي native modules علشان البرنامج يشتغل على أي ويندوز قديم من غير مشاكل.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  settings: {
    apiKeyEnc: null,     // المفتاح متشفر بـ safeStorage لو متاح
    apiKeyPlain: null,   // احتياطي لو التشفير مش متاح على الجهاز
    model: 'claude-opus-5-5',
    dailyCapUsd: 2,
    workStart: 8,
    defaultSpeed: 'mid2', nightStart: 1, nightEnd: 7,
    workEnd: 17,
    autoStart: true,     // البرنامج يفتح لوحده مع تشغيل الويندوز
    engine: 'subscription', // subscription = اشتراك Claude عن طريق Claude Code، api = مفتاح API
    claudePath: '',      // مكان Claude Code لو البرنامج مش لاقيه لوحده
    notifications: true, // إشعارات الويندوز
    voiceReplies: true,  // الشخصية تقرا ردها بصوتها في الشات
    morningBrief: true,  // صباح الخير من بوسي أول ما المكتب يفتح
    dailyPost: true,     // كيرو يجهز بوست كل يوم الصبح
    monthlyPlan: true,   // كيرو يعمل استراتيجية أول كل شهر
    geminiKeyEnc: null,  // مفتاح Gemini متشفر
    geminiKeyPlain: null,
    sttProvider: 'gemini', // gemini (لو فيه مفتاح) أو groq
    callMode: 'live',      // live = Gemini Live (لو فيه مفتاح)، classic = المكالمة القديمة
    geminiModels: {},      // { stt, live, image } لو عايز تغير الموديلات الافتراضية
  },
  chars: {},     // id -> { rules: [], skills: {}, emotion }
  chats: {},     // id -> [ { role, text, at, files } ]
  positions: {}, // id -> {x, y} لو إسلام نقل حد من مكانه
  briefs: {},    // 'YYYY-MM-DD' -> true (صباح الخير اتقال)
  group: [],     // جروب ابتكار: [ { who: 'islam' | charId, text, at, files } ]
  tasks: [],
  events: [],    // كالندر الشركة: { id, title, at, kind, members, notes, by, status: ok|proposed|rejected }
  meetings: [],  // أوضة الاجتماعات: { id, kind: team|one, members, topic, log: [{ who, text, at }], status, minutes }
  outbox: [],    // رسايل واتساب مستنية موافقة إسلام: { id, charId, chat, phone, text, status: pending|sending|sent|error|rejected }
  followups: [], // فولو اب مهرة: { id, charId, chat, phone, when, text, why, status: scheduled|queued|sent|skipped, outboxId }
  collects: [],  // محمود والفلوس المتأخرة: { id, key, name, client, phone, amount, reason, status: ask|drafted|skipped, at }
  waTone: {},    // دليل أسلوب الواتساب لكل موظف: { mohra: '...' }
  approvals: [], // #بوست و #ابروف: { id, kind: 'post'|'approve', charId, text, at }
  reports: [],   // { date, text, at }
  spend: {},     // 'YYYY-MM-DD' -> usd
  activity: [],  // { at, charId, text }
};

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'office-data.json');
    this.filesDir = path.join(dir, 'files');
    fs.mkdirSync(this.filesDir, { recursive: true });
    this.data = this._load();
    this._timer = null;
  }

  _load() {
    // لو الملف الأساسي باظ (كهربا قطعت مثلًا) نرجع لآخر نسخة احتياطية سليمة
    const candidates = [this.file, ...this._backups().reverse()];
    for (const f of candidates) {
      try {
        const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (f !== this.file) { try { fs.copyFileSync(this.file, `${this.file}.broken-${Date.now()}`); } catch { /* no file */ } }
        return {
          ...structuredClone(DEFAULTS),
          ...raw,
          settings: { ...DEFAULTS.settings, ...(raw.settings || {}) },
        };
      } catch { /* جرب اللي بعده */ }
    }
    return structuredClone(DEFAULTS);
  }

  _backupDir() { return path.join(this.dir, 'backups'); }
  _backups() {
    try {
      return fs.readdirSync(this._backupDir()).filter((f) => /^office-data-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => path.join(this._backupDir(), f));
    } catch { return []; }
  }

  // نسخة احتياطية مرة في اليوم، ونسيب آخر ٧ أيام بس
  _dailyBackup() {
    const day = this.today();
    if (this._backupDay === day) return;
    this._backupDay = day;
    try {
      const dir = this._backupDir();
      fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, `office-data-${day}.json`);
      if (!fs.existsSync(f) && fs.existsSync(this.file)) fs.copyFileSync(this.file, f);
      const all = this._backups();
      for (const old of all.slice(0, Math.max(0, all.length - 7))) fs.rmSync(old, { force: true });
    } catch { /* النسخة الاحتياطية مش لازم توقف الحفظ */ }
  }

  save() {
    // كتابة آمنة: نكتب ملف مؤقت وبعدين نبدّله، علشان لو الكهربا قطعت الملف ما يبوظش
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.saveNow(), 300);
  }

  saveNow() {
    clearTimeout(this._timer);
    this._dailyBackup();
    // كتابة ذرية: ملف .tmp كامل على الديسك (fsync) وبعدين rename فوق الأصلي
    const tmp = this.file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(this.data, null, 1), null, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // على ويندوز الـ rename ساعات بيفشل لو الأنتي فايرس ماسك الملف لحظة: نحاول كذا مرة
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, this.file); return; } catch (err) {
        if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
        const until = Date.now() + 50 * (i + 1); while (Date.now() < until) { /* انتظار قصير */ }
      }
    }
  }

  charState(id, defaults) {
    if (!this.data.chars[id]) {
      this.data.chars[id] = {
        rules: [],
        skills: { ...(defaults.skills || {}) },
        emotion: 'عادي',
      };
    }
    const st = this.data.chars[id];
    // لو اتضافت مهارة جديدة في الدليل، نضيفها من غير ما نمسح تعديلات إسلام
    for (const [k, v] of Object.entries(defaults.skills || {})) {
      if (st.skills[k] === undefined) st.skills[k] = v;
    }
    return st;
  }

  chat(id) {
    if (!this.data.chats[id]) this.data.chats[id] = [];
    return this.data.chats[id];
  }

  addActivity(charId, text) {
    this.data.activity.push({ at: Date.now(), charId, text });
    if (this.data.activity.length > 300) this.data.activity.splice(0, this.data.activity.length - 300);
    this.save();
  }

  today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  spentToday() {
    return this.data.spend[this.today()] || 0;
  }

  addSpend(usd) {
    const k = this.today();
    this.data.spend[k] = (this.data.spend[k] || 0) + usd;
    this.save();
  }

  // Gemini: بيتحسب في نفس مصروف اليوم (علشان الحد اليومي)، ومعاه عداد طلبات لكل نوع
  // spend['gemini:YYYY-MM-DD'] = { requests, usd, stt, live, image }
  addGemini(kind, usd = 0) {
    const day = this.today();
    const k = `gemini:${day}`;
    const g = this.data.spend[k] && typeof this.data.spend[k] === 'object' ? this.data.spend[k] : { requests: 0, usd: 0 };
    g.requests += 1;
    g.usd = Math.round((g.usd + (Number(usd) || 0)) * 1e6) / 1e6;
    g[kind] = (g[kind] || 0) + 1;
    this.data.spend[k] = g;
    this.addSpend(Number(usd) || 0);
  }

  geminiToday() {
    return this.data.spend[`gemini:${this.today()}`] || { requests: 0, usd: 0 };
  }
}

module.exports = { Store };
