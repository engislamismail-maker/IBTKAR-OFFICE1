// كتالوج الموردين: إسلام بيبعت سكرين شوت لبوست مورد (من التطبيق أو لبوسي على تليجرام بـ #مورد)
// بوسي بتقرا الصورة وتطلع بيانات المورد، والصورة بتتحفظ مع الكارت. وبعدين البحث بالكلام: "عايز حد بيبيع معادن".
const fs = require('fs');
const path = require('path');

const CATEGORIES = [
  'معادن وحديد', 'ستانلس', 'رخام وجرانيت', 'سيراميك وبورسلين', 'جبس بورد وأسقف', 'دهانات', 'إضاءة', 'كهرباء',
  'سباكة وأدوات صحية', 'أخشاب وأبواب', 'ألوميتال وزجاج', 'أرضيات (باركيه/فينيل)', 'ورق حائط وديكور', 'تكييف',
  'أثاث ومفروشات', 'مطابخ ودواليب', 'عزل', 'أدوات وعدد', 'مقاولين باطن وصنايعية', 'تانية',
];

const EXTRACT_SCHEMA = {
  type: 'object',
  properties: {
    isSupplier: { type: 'boolean', description: 'هل الصورة فعلًا إعلان/بوست/كارت لمورد أو صنايعي؟' },
    name: { type: 'string', description: 'اسم المورد/الشركة/الصفحة كما هو مكتوب' },
    category: { type: 'string', enum: CATEGORIES },
    products: { type: 'array', items: { type: 'string' }, description: 'المنتجات أو الخدمات اللي بيقدمها (قصيرة)' },
    location: { type: 'string', description: 'العنوان أو المنطقة، أو فاضي' },
    phones: { type: 'array', items: { type: 'string' }, description: 'أرقام التليفون/واتساب بالأرقام الإنجليزي' },
    links: { type: 'array', items: { type: 'string' }, description: 'لينكات/صفحات/إيميلات' },
    tags: { type: 'array', items: { type: 'string' }, description: 'كلمات بحث بالعربي والإنجليزي (مرادفات، خامات، استخدامات)' },
    summary: { type: 'string', description: 'سطر أو اتنين بالعامية: بيبيع إيه ومميزاته (ضمان، أسعار، توصيل...)' },
    sameAs: { type: 'string', description: 'id مورد موجود في الكتالوج لو هو نفس المورد (نفس الاسم أو نفس الرقم)، وإلا فاضي' },
    question: { type: 'string', description: 'لو في حاجة مش واضحة محتاجة إسلام يرد عليها، اكتبها؛ وإلا فاضي' },
  },
  required: ['isSupplier', 'name', 'category', 'products', 'location', 'phones', 'links', 'tags', 'summary', 'sameAs', 'question'],
};

const SEARCH_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] },
      description: 'أقرب الموردين للطلب، الأقرب الأول، بحد أقصى ٥. فاضية لو مفيش حاجة مناسبة.',
    },
    note: { type: 'string', description: 'جملة قصيرة لإسلام (مثلًا: مفيش مورد للحاجة دي، أو اقتراح)' },
  },
  required: ['results', 'note'],
};

const IMG_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];
const norm = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '').replace(/^(20|0020)/, '0');

class Suppliers {
  constructor(store) {
    this.store = store;
    this.dir = path.join(store.dir, 'suppliers');
    fs.mkdirSync(this.dir, { recursive: true });
    if (!Array.isArray(store.data.suppliers)) store.data.suppliers = [];
  }

  list() { return this.store.data.suppliers; }
  get(id) { return this.list().find((s) => s.id === id); }

  saveImage(src) {
    const ext = (path.extname(src) || '.jpg').toLowerCase();
    const dest = path.join(this.dir, `img${Date.now()}${Math.random().toString(36).slice(2, 6)}${ext}`);
    fs.copyFileSync(src, dest);
    return dest;
  }

  // نفس المورد؟ نفس الرقم أو نفس الاسم
  findSame(info) {
    const ph = new Set((info.phones || []).map(digits).filter((d) => d.length >= 8));
    const nm = norm(info.name);
    return this.list().find((s) => (s.phones || []).some((p) => ph.has(digits(p))) || (nm && norm(s.name) === nm));
  }

  catalogLines(limit = 400) {
    return this.list().slice(-limit).map((s) => `- id=${s.id} | ${s.name} | ${s.category} | ${(s.products || []).join('، ')} | ${s.location || ''} | ${(s.tags || []).join('، ')}${s.notes ? ` | ملاحظة إسلام: ${s.notes}` : ''}${s.rating ? ` | تقييم ${s.rating}/5` : ''}`);
  }

  // بوسي بتقرا الصورة. imgPath على الجهاز، caption اللي إسلام كتبه
  async extract(brain, imgPath, caption = '') {
    const known = this.catalogLines(200).map((l) => l.split(' | ').slice(0, 2).join(' | ')).join('\n') || '(الكتالوج فاضي)';
    const prompt = [
      'إسلام بعتلك صورة (سكرين شوت لبوست/إعلان/كارت مورد). اقرا كل الكلام اللي فيها كويس (عربي وإنجليزي) وطلّع بيانات المورد.',
      caption ? `إسلام كتب معاها: «${caption.replace(/#مورد/g, '').trim()}»` : '',
      'لو مش لاقي حاجة اكتبها فاضية، وما تألفش أرقام أو أسماء.',
      'الـ tags: حط مرادفات تساعد في البحث بعدين (مثلًا: ستانلس، stainless، معادن، تكسيات، كلادينج).',
      'الموردين اللي عندنا (لو هو واحد منهم حط الـ id في sameAs):',
      known,
    ].filter(Boolean).join('\n');
    return brain.structured('boussy', prompt, EXTRACT_SCHEMA, { effort: 'low', files: [{ name: path.basename(imgPath), path: imgPath }], timeoutMs: 5 * 60 * 1000 });
  }

  // يضيف أو يدمج. بيرجع { s, merged }
  upsert(info, imgPath, { caption = '' } = {}) {
    const clean = (a) => [...new Set((a || []).map((x) => String(x).trim()).filter(Boolean))];
    let s = (info.sameAs && this.get(info.sameAs)) || this.findSame(info);
    const img = imgPath ? { file: this.saveImage(imgPath), at: Date.now() } : null;
    const merged = !!s;
    if (s) {
      s.products = clean([...(s.products || []), ...(info.products || [])]);
      s.phones = clean([...(s.phones || []), ...(info.phones || [])]);
      s.links = clean([...(s.links || []), ...(info.links || [])]);
      s.tags = clean([...(s.tags || []), ...(info.tags || [])]);
      if (!s.location && info.location) s.location = info.location;
      if (info.summary && !s.summary) s.summary = info.summary;
      if (img) s.images.push(img);
    } else {
      s = {
        id: `sp${Date.now()}${Math.random().toString(36).slice(2, 5)}`,
        name: String(info.name || 'مورد بدون اسم').trim(),
        category: CATEGORIES.includes(info.category) ? info.category : 'تانية',
        products: clean(info.products), location: String(info.location || '').trim(),
        phones: clean(info.phones), links: clean(info.links), tags: clean(info.tags),
        summary: String(info.summary || '').trim(), notes: String(caption || '').replace(/#مورد/g, '').trim(),
        rating: 0, images: img ? [img] : [], createdAt: Date.now(),
      };
      this.list().push(s);
    }
    s.updatedAt = Date.now();
    this.store.save();
    this.writeShared();
    return { s, merged };
  }

  update(id, patch) {
    const s = this.get(id);
    if (!s) return null;
    for (const k of ['name', 'category', 'location', 'summary', 'notes']) if (typeof patch[k] === 'string') s[k] = patch[k].trim();
    for (const k of ['products', 'phones', 'links', 'tags']) if (Array.isArray(patch[k])) s[k] = patch[k].map((x) => String(x).trim()).filter(Boolean);
    if (patch.rating != null) s.rating = Math.max(0, Math.min(5, Number(patch.rating) || 0));
    s.updatedAt = Date.now();
    this.store.save();
    this.writeShared();
    return s;
  }

  addImage(id, src) {
    const s = this.get(id);
    if (!s) return null;
    s.images.push({ file: this.saveImage(src), at: Date.now() });
    s.updatedAt = Date.now();
    this.store.save();
    return s;
  }

  remove(id) {
    const i = this.list().findIndex((s) => s.id === id);
    if (i < 0) return false;
    const [s] = this.list().splice(i, 1);
    for (const im of s.images || []) fs.rm(im.file, { force: true }, () => {});
    this.store.save();
    this.writeShared();
    return true;
  }

  // بحث سريع بالكلمات (من غير Claude): بيرجع الموردين مرتبين بالتطابق
  quick(q) {
    const words = norm(q).split(' ').filter((w) => w.length > 1);
    if (!words.length) return [];
    return this.list()
      .map((s) => {
        const hay = norm([s.name, s.category, ...(s.products || []), ...(s.tags || []), s.location, s.summary, s.notes].join(' '));
        const score = words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
        return { s, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (b.s.rating || 0) - (a.s.rating || 0))
      .map((x) => x.s);
  }

  // بحث بالمعنى: "عايز حد بيبيع معادن". بيرجع [{ s, reason }] + note
  async search(brain, query) {
    if (!this.list().length) return { results: [], note: 'الكتالوج لسه فاضي. ابعتلي صور بوستات الموردين الأول.' };
    const prompt = [
      `إسلام بيدور على: «${query}»`,
      'دي قايمة الموردين اللي عندنا. اختار أقرب ٥ بحد أقصى للطلب ده بالمعنى مش بالحرف (مثلًا "معادن" تشمل ستانلس وحديد وألومنيوم وكلادينج).',
      'لكل واحد اكتب السبب في جملة قصيرة بالعامية. لو مفيش حاجة مناسبة رجّع قايمة فاضية.',
      ...this.catalogLines(),
    ].join('\n');
    const r = await brain.structured('boussy', prompt, SEARCH_SCHEMA, { effort: 'low', timeoutMs: 3 * 60 * 1000 });
    const results = (r.results || []).map((x) => ({ s: this.get(x.id), reason: x.reason })).filter((x) => x.s).slice(0, 5);
    return { results, note: r.note || '' };
  }

  // ملف في الفولدر المشترك علشان كريم وسارة وغيرهم يقروه بأداة Read
  sharedPath() { return path.join(this.store.dir, 'workspace', '_shared', 'suppliers.md'); }
  writeShared() {
    try {
      const p = this.sharedPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const out = ['# كتالوج موردين ابتكار', ''];
      for (const s of this.list()) {
        out.push(`## ${s.name} (${s.category})${s.rating ? ` ${'★'.repeat(s.rating)}` : ''}`);
        if (s.products?.length) out.push(`- المنتجات: ${s.products.join('، ')}`);
        if (s.summary) out.push(`- ${s.summary}`);
        if (s.location) out.push(`- المكان: ${s.location}`);
        if (s.phones?.length) out.push(`- تليفون: ${s.phones.join(' / ')}`);
        if (s.links?.length) out.push(`- لينكات: ${s.links.join(' ')}`);
        if (s.notes) out.push(`- ملاحظة إسلام: ${s.notes}`);
        if (s.images?.length) out.push(`- صور: ${s.images.map((i) => i.file).join(' ; ')}`);
        out.push('');
      }
      fs.writeFileSync(p, out.join('\n'), 'utf8');
    } catch { /* مش مهم */ }
  }

  contextLines() {
    const n = this.list().length;
    if (!n) return [];
    const cats = {};
    for (const s of this.list()) cats[s.category] = (cats[s.category] || 0) + 1;
    return [
      `## كتالوج الموردين (${n} مورد)`,
      `- التصنيفات: ${Object.entries(cats).map(([c, k]) => `${c} (${k})`).join('، ')}`,
      `- التفاصيل كاملة (منتجات، أرقام، صور، تقييم إسلام) في الملف: ${this.sharedPath()} . افتحه بأداة Read لو الشغل محتاج خامة أو مورد، ورشّح من اللي فيه قبل ما تقترح حد من برة.`,
    ];
  }
}

module.exports = { Suppliers, CATEGORIES, IMG_EXT };
