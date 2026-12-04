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
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return {
        ...structuredClone(DEFAULTS),
        ...raw,
        settings: { ...DEFAULTS.settings, ...(raw.settings || {}) },
      };
    } catch {
      return structuredClone(DEFAULTS);
    }
  }

  save() {
    // كتابة آمنة: نكتب ملف مؤقت وبعدين نبدّله، علشان لو الكهربا قطعت الملف ما يبوظش
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.saveNow(), 300);
  }

  saveNow() {
    clearTimeout(this._timer);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8');
    fs.renameSync(tmp, this.file);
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
}

module.exports = { Store };
