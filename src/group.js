// جروب ابتكار: إسلام بيكتب رسالة واحدة للكل، وبنختار مين يرد (بحد أقصى ٣ علشان الجروب ما يبقاش دوشة).
const { norm } = require('./scripted');

// أسماء كل واحد بالأشكال اللي ممكن تتكتب بيها
const NAMES = {
  boussy: ['بوسي', 'possy', 'boussy'],
  kiro: ['كيرو', 'kiro'],
  mohra: ['مهره', 'mohra'],
  kareem: ['كريم', 'kareem'],
  sarah: ['ساره', 'sarah'],
  simo: ['سيمو', 'simo'],
  mahmoud: ['محمود', 'محموده', 'mahmoud'],
  mo: ['مو', 'mo'],
  ziko: ['زيكو', 'ziko'],
  batman: ['باتمان', 'batman'],
  farida: ['فريده', 'farida'],
};

// كلمات بتشاور على شغل كل واحد
const TOPICS = {
  kiro: ['بوست', 'سوشيال', 'ماركتينج', 'هاشتاج', 'اعلان', 'فيسبوك', 'انستا', 'ريلز', 'محتوي', 'كامبين'],
  mohra: ['عميل', 'عملاء', 'شكوي', 'زعلان', 'ترضيه', 'كلاينت'],
  kareem: ['لوحه', 'رسمه', 'شوب', 'دروينج', 'كميات', 'boq', 'مقايسه', 'موقع', 'تنفيذ', 'مطبخ', 'مطابخ'],
  mahmoud: ['فلوس', 'خزنه', 'حساب', 'حسابات', 'فاتوره', 'صرف', 'مصاريف', 'ميزانيه', 'تكلفه', 'مكسب', 'خساره'],
  ziko: ['تاخير', 'اتاخر', 'غياب', 'حضور', 'خصم', 'تعيين', 'مرتب', 'اجازه'],
  sarah: ['الوان', 'لون', 'ديزاين', 'تصميم', 'بريزنتيشن', 'خامات', 'انتيريور'],
  simo: ['ميتينج', 'اجتماع', 'معاد', 'جدول', 'صلاه', 'فكرني'],
  mo: ['مبيعات', 'سيلز', 'صفقه', 'عرض سعر'],
  batman: ['ريسبشن', 'طباعه', 'برنتر', 'ضيف', 'زياره'],
  farida: ['قهوه', 'شاي', 'نضافه', 'ترتيب'],
};

const ALL = ['الكل', 'كلكم', 'يا جماعه', 'يا شباب', 'يا فريق', 'صباح الخير', 'السلام عليكم'];

function hasWord(words, w) {
  const n = norm(w);
  if (n.includes(' ')) return words.join(' ').includes(n);
  return words.some((x) => x === n || (n.length >= 3 && (x.startsWith(n) || x.endsWith(n) || x.startsWith(`ال${n}`) || x.startsWith(`و${n}`) || x.startsWith(`ل${n}`) || x.startsWith(`ب${n}`))));
}

function pickResponders(text, max = 3) {
  const words = norm(text).split(' ').filter(Boolean);
  const picked = [];
  const add = (id) => { if (!picked.includes(id) && picked.length < max) picked.push(id); };
  // ١) اللي اتنادى باسمه (بالترتيب اللي اتكتب بيه)
  const named = Object.entries(NAMES)
    .map(([id, ns]) => {
      const idx = Math.min(...ns.map((n) => {
        const nn = norm(n);
        const i = words.findIndex((w) => w === nn || w === `و${nn}` || w === `يا${nn}`);
        return i < 0 ? Infinity : i;
      }));
      return [id, idx];
    })
    .filter(([, i]) => i !== Infinity)
    .sort((a, b) => a[1] - b[1]);
  named.forEach(([id]) => add(id));
  if (picked.length) return picked;
  // ٢) الموضوع
  for (const [id, keys] of Object.entries(TOPICS)) if (keys.some((k) => hasWord(words, k))) add(id);
  // ٣) رسالة للكل: بوسي ترد وواحد أو اتنين معاها
  if (!picked.length && ALL.some((k) => hasWord(words, k))) { add('boussy'); add('kiro'); add('batman'); }
  // ٤) غير كده بوسي هي اللي بترد كمديرة للفريق
  if (!picked.length) add('boussy');
  return picked;
}

module.exports = { pickResponders, NAMES, hasWord };
