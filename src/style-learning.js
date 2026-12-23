// ذاكرة أسلوب كل موظف في فولدره:
//  learned-edits.json  = آخر ٤٠ تعديل عمله إسلام بإيده على مسودة (قبل / بعد)
//  output-history.json = آخر ١٤ فكرة أو هوك طلعوا أوتوماتيك، علشان ما يتكرروش
// src/learn.js هو الباب الوحيد لتسجيل التعديلات، وهو اللي بيكتب هنا.
const fs = require('fs');
const path = require('path');

const MAX_EDITS = 40;
const MAX_OUTPUTS = 14;
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

class StyleLearning {
  constructor(storeDir) { this.root = path.join(storeDir, 'workspace'); }

  file(charId, name) { return path.join(this.root, charId, name); }

  read(charId, name) {
    try { const j = JSON.parse(fs.readFileSync(this.file(charId, name), 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; }
  }

  write(charId, name, list) {
    const f = this.file(charId, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(`${f}.tmp`, JSON.stringify(list, null, 1), 'utf8');
    fs.renameSync(`${f}.tmp`, f);
  }

  // نفس الـ key = نفس المسودة اتعدلت تاني: بنحدّث السطر بدل ما نكرره
  addEdit(charId, { key, kind, before, after }) {
    const list = this.read(charId, 'learned-edits.json').filter((x) => x.key !== key);
    list.push({ at: new Date().toISOString(), key, kind, before: String(before).slice(0, 2500), after: String(after).slice(0, 2500) });
    this.write(charId, 'learned-edits.json', list.slice(-MAX_EDITS));
  }

  dropEdit(charId, key) {
    const list = this.read(charId, 'learned-edits.json');
    if (list.some((x) => x.key === key)) this.write(charId, 'learned-edits.json', list.filter((x) => x.key !== key));
  }

  editsBlock(charId, n = 8) {
    const list = this.read(charId, 'learned-edits.json').slice(-n).reverse();
    if (!list.length) return '';
    const cut = (s) => squash(s).slice(0, 350);
    return ['## إسلام عدّل مسوداتك دي بإيده (قلّد صيغته، وما تنقلش أسماء أو أرقام منها)', ...list.map((x, i) => `${i + 1}. كتبت: ${cut(x.before)}\n   خلاها: ${cut(x.after)}`)].join('\n');
  }

  addOutputs(charId, kind, items) {
    const fresh = (Array.isArray(items) ? items : [items]).map(squash).filter(Boolean).map((text) => ({ at: new Date().toISOString(), kind, text: text.slice(0, 220) }));
    if (!fresh.length) return;
    const same = new Set(fresh.map((x) => x.text));
    this.write(charId, 'output-history.json', [...this.read(charId, 'output-history.json').filter((x) => !same.has(x.text)), ...fresh].slice(-MAX_OUTPUTS));
  }

  historyBlock(charId) {
    const list = this.read(charId, 'output-history.json');
    if (!list.length) return '';
    return ['## ممنوع تكرار المواضيع/الهوكات الأخيرة دي', ...list.map((x) => `- ${x.text}`)].join('\n');
  }
}

module.exports = { StyleLearning, squash };
