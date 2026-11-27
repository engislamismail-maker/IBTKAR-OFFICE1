// مكتبة ملفات الشركة: إسلام بيرفع صور مشاريع، تحديثات، تقارير حسابات (من تطبيق ابتكار) وغيره.
// كل ملف بيتحفظ في فولدر البرنامج، والموظف المسؤول بيقراه ويكتب ملخص بيفضل في ذاكرة الكل.
const fs = require('fs');
const path = require('path');

const CATEGORIES = {
  photos: { label: 'صور مشروع', reader: 'kareem' },
  update: { label: 'تحديث مشروع', reader: 'boussy' },
  accounts: { label: 'تقرير حسابات', reader: 'mahmoud' },
  marketing: { label: 'ماركتينج وسوشيال', reader: 'kiro' },
  clients: { label: 'عملاء وشكاوى', reader: 'mohra' },
  design: { label: 'تصميم وإنتيريور', reader: 'sarah' },
  other: { label: 'حاجة تانية', reader: 'boussy' },
};

const TEXT_EXT = ['.txt', '.csv', '.md', '.json', '.tsv'];
const EXCEL_EXT = ['.xlsx', '.xls', '.ods'];

// ملفات الإكسيل بنحولها لـ CSV جنبها علشان Claude يقدر يقراها
function excelToCsv(file) {
  const XLSX = require('xlsx');
  const wb = XLSX.readFile(file);
  const parts = [];
  for (const name of wb.SheetNames) {
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { blankrows: false });
    parts.push(`# الشيت: ${name}\n${csv}`);
  }
  const out = `${file}.csv`;
  fs.writeFileSync(out, parts.join('\n\n'), 'utf8');
  return out;
}

class Library {
  constructor(store) {
    this.store = store;
    this.dir = path.join(store.dir, 'library');
    fs.mkdirSync(this.dir, { recursive: true });
    if (!Array.isArray(store.data.files)) store.data.files = [];
  }

  list() { return this.store.data.files; }

  add(srcPath, { category = 'other', project = '', note = '' } = {}) {
    const name = path.basename(srcPath);
    const id = `f${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    const dest = path.join(this.dir, `${id}-${name}`);
    fs.copyFileSync(srcPath, dest);
    const ext = path.extname(name).toLowerCase();
    let readPath = dest;
    if (EXCEL_EXT.includes(ext)) {
      try { readPath = excelToCsv(dest); } catch { /* هيتقرا كملف عادي */ }
    }
    const cat = CATEGORIES[category] ? category : 'other';
    const f = { id, name, path: dest, readPath, category: cat, project: String(project).trim(), note: String(note).trim(), at: Date.now(), summary: '', by: CATEGORIES[cat].reader };
    this.store.data.files.push(f);
    this.store.save();
    return f;
  }

  remove(id) {
    const i = this.store.data.files.findIndex((f) => f.id === id);
    if (i < 0) return false;
    const [f] = this.store.data.files.splice(i, 1);
    for (const p of [f.path, f.readPath]) { try { if (p) fs.unlinkSync(p); } catch { /* ignore */ } }
    this.store.save();
    return true;
  }

  // ملخص الملفات اللي بيتحط في ذاكرة كل الموظفين
  contextLines(limit = 20) {
    const files = this.store.data.files.slice(-limit);
    if (!files.length) return [];
    const lines = ['## ملفات الشركة اللي إسلام رفعها (آخر الملفات، الأحدث في الآخر)'];
    for (const f of files) {
      const d = new Date(f.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
      lines.push(`- [${CATEGORIES[f.category]?.label || f.category}] ${f.name}${f.project ? ` · مشروع: ${f.project}` : ''} · ${d}${f.note ? ` · ملاحظة إسلام: ${f.note}` : ''}`);
      if (f.summary) lines.push(`  الملخص: ${f.summary.replace(/\n+/g, ' ').slice(0, 600)}`);
      lines.push(`  المسار: ${f.readPath || f.path}`);
    }
    lines.push('- لو سؤال إسلام محتاج تفاصيل من ملف منهم، افتحه بأداة Read من المسار بتاعه لو متاحة، وإلا اعتمد على الملخص وقول كده.');
    return lines;
  }
}

module.exports = { Library, CATEGORIES, TEXT_EXT, EXCEL_EXT };
