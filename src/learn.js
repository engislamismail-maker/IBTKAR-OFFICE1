// التعلم من ملاحظات إسلام: لما يعدّل بإيده مسودة موظف قبل ما تتبعت، بنحفظ "قبل وبعد" في طابور،
// ومرة واحدة آخر اليوم الموظف يقارن ويطلّع قواعد عامة لدليل شغله. لو مفيش تعديلات، مفيش أي استهلاك.
// وكل تعديل بيتسجل كمان في learned-edits.json (style-learning.js) علشان الموظف يقلّد صيغة إسلام من أول رسالة بعدها.
const { squash } = require('./style-learning');
const MAX_PER_CHAR = 12;

class Learn {
  constructor(store, style) {
    this.store = store;
    this.style = style;
    if (!Array.isArray(store.data.learnQueue)) store.data.learnQueue = [];
  }

  get queue() { return this.store.data.learnQueue; }

  // key ثابت لنفس المسودة: لو إسلام عدّلها أكتر من مرة، بنحتفظ بأول أصل وآخر نسخة
  edit(charId, key, kind, before, after) {
    const old = this.queue.find((x) => x.charId === charId && x.key === key);
    const from = old ? old.before : String(before || '');
    if (!squash(from) || !squash(after)) return false;
    if (squash(from) === squash(after)) {
      if (old) { this.store.data.learnQueue = this.queue.filter((x) => x !== old); this.store.save(); this.style?.dropEdit(charId, key); }
      return false;
    }
    if (old) { old.after = String(after).slice(0, 2500); old.at = Date.now(); } else {
      this.queue.push({ charId, key, kind, before: from.slice(0, 2500), after: String(after).slice(0, 2500), at: Date.now() });
      const mine = this.queue.filter((x) => x.charId === charId);
      if (mine.length > MAX_PER_CHAR) this.store.data.learnQueue = this.queue.filter((x) => x !== mine[0]);
    }
    this.store.save();
    try { this.style?.addEdit(charId, { key, kind, before: from, after }); } catch { /* الطابور اتحفظ، والملف مش شرط */ }
    return true;
  }

  // بينده على brain مرة لكل موظف عنده تعديلات. اللي يفشل بيفضل في الطابور لبكرة
  async digest(brain, real) {
    let saved = 0;
    let failed = null;
    for (const charId of [...new Set(this.queue.map((x) => x.charId))]) {
      const mine = this.queue.filter((x) => x.charId === charId);
      try {
        if (real.includes(charId)) saved += await this.digestOne(brain, charId, mine);
        this.store.data.learnQueue = this.queue.filter((x) => !mine.includes(x));
        this.store.save();
      } catch (err) { failed = err; }
    }
    if (failed) throw failed;
    return saved;
  }

  async digestOne(brain, charId, edits) {
    const prompt = [
      'دي مسودات إنت كتبتها، وإسلام عدّلها بإيده قبل ما تتبعت. قارن كل مسودة بالنسخة اللي هو اعتمدها.',
      ...edits.map((e, i) => `\n### ${i + 1}. ${e.kind}\nكتبتها كده:\n${e.before}\n\nإسلام خلاها كده:\n${e.after}`),
      '',
      'طلّع قواعد عامة تطبقها في شغلك الجاي (الطول، النبرة، كلمات بيشيلها أو بيضيفها، ترتيب الكلام).',
      '- قاعدة بس لو التعديل بيبين تفضيل عام. تصحيح اسم أو رقم أو ميعاد أو معلومة خاصة بالعميل ده مش قاعدة.',
      '- ما تكررش قاعدة موجودة في دليل شغلك.',
      '- بحد أقصى ٣ قواعد، كل واحدة جملة قصيرة، ومن غير أسماء عملاء ولا أرقام. لو مفيش تفضيل واضح رجّع قايمة فاضية.',
    ].join('\n');
    const r = await brain.fastStructured(charId, prompt, { type: 'object', properties: { rules: { type: 'array', items: { type: 'string' } } }, required: ['rules'] }, { timeoutMs: 3 * 60 * 1000 });
    const events = [];
    for (const rule of (r?.rules || []).slice(0, 3)) brain.runTool(charId, { id: 'learn', name: 'save_rule', input: { rule }, from: 'edits' }, events);
    return events.length;
  }
}

module.exports = { Learn };
