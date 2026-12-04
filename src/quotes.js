// عروض الأسعار: إسلام يوصف الشغل بكلامه، محمود يحوّله لبنود من قايمة الأسعار، ويطلع PDF بلوجو ابتكار.
const fs = require('fs');
const path = require('path');

// بنود شائعة من غير أسعار: إسلام يحط أسعاره مرة واحدة
const DEFAULT_PRICES = [
  { item: 'مطبخ HPL', unit: 'متر طولي', price: 0 },
  { item: 'مطبخ أكريليك', unit: 'متر طولي', price: 0 },
  { item: 'مطبخ خشب طبيعي', unit: 'متر طولي', price: 0 },
  { item: 'دريسنج روم', unit: 'متر طولي', price: 0 },
  { item: 'دولاب حائط', unit: 'متر طولي', price: 0 },
  { item: 'وحدة تليفزيون', unit: 'وحدة', price: 0 },
  { item: 'باب خشب', unit: 'باب', price: 0 },
  { item: 'كسوة حوائط خشب', unit: 'متر مربع', price: 0 },
  { item: 'أسقف جبس بورد', unit: 'متر مربع', price: 0 },
  { item: 'دهانات', unit: 'متر مربع', price: 0 },
  { item: 'أرضيات باركيه', unit: 'متر مربع', price: 0 },
  { item: 'تصميم داخلي 3D', unit: 'متر مربع', price: 0 },
];

const QUOTE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'عنوان قصير للمشروع' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          qty: { type: 'number' },
          unit: { type: 'string' },
          unitPrice: { type: 'number' },
          note: { type: 'string' },
        },
        required: ['description', 'qty', 'unit', 'unitPrice'],
      },
    },
    comment: { type: 'string', description: 'تعليقك لإسلام (مش هيظهر في العرض)' },
  },
  required: ['items'],
};

const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('ar-EG')} ج.م`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function totals(q) {
  const sub = (q.items || []).reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0);
  const disc = Math.max(0, Math.min(100, Number(q.discount) || 0));
  const discount = sub * disc / 100;
  return { sub, discount, total: sub - discount };
}

class Quotes {
  constructor(store) {
    this.store = store;
    this.dir = path.join(store.dir, 'quotes');
    fs.mkdirSync(this.dir, { recursive: true });
    if (!Array.isArray(store.data.quotes)) store.data.quotes = [];
    if (!Array.isArray(store.data.prices)) store.data.prices = DEFAULT_PRICES.map((p) => ({ ...p }));
    if (!store.data.company) store.data.company = { phone: '', address: '', terms: 'العرض ساري لمدة ١٤ يوم من تاريخه.\nدفعة مقدمة ٥٠٪ عند التعاقد، و٤٠٪ عند التركيب، و١٠٪ عند الاستلام.\nالأسعار لا تشمل أي أعمال غير مذكورة في البنود.' };
  }

  state() {
    return { quotes: this.store.data.quotes.slice(-100).reverse(), prices: this.store.data.prices, company: this.store.data.company };
  }

  nextNo() {
    const y = new Date().getFullYear();
    const n = this.store.data.quotes.filter((q) => String(q.no || '').startsWith(`Q-${y}-`)).length + 1;
    return `Q-${y}-${String(n).padStart(3, '0')}`;
  }

  save(q) {
    const list = this.store.data.quotes;
    const clean = {
      id: q.id || `q${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      no: q.no || this.nextNo(),
      client: String(q.client || '').trim(),
      phone: String(q.phone || '').trim(),
      location: String(q.location || '').trim(),
      title: String(q.title || '').trim(),
      description: String(q.description || ''),
      items: (q.items || []).map((it) => ({
        description: String(it.description || '').trim(), qty: Number(it.qty) || 0,
        unit: String(it.unit || '').trim(), unitPrice: Number(it.unitPrice) || 0, note: String(it.note || '').trim(),
      })).filter((it) => it.description),
      discount: Number(q.discount) || 0,
      notes: String(q.notes || ''),
      date: q.date || Date.now(),
      pdf: q.pdf || '',
      projectId: String(q.projectId || ''),
      boqCalc: String(q.boqCalc || ''),
    };
    const i = list.findIndex((x) => x.id === clean.id);
    if (i >= 0) list[i] = clean; else list.push(clean);
    this.store.save();
    return clean;
  }

  remove(id) {
    this.store.data.quotes = this.store.data.quotes.filter((q) => q.id !== id);
    this.store.save();
  }

  setPrices(prices, company) {
    if (Array.isArray(prices)) {
      this.store.data.prices = prices
        .map((p) => ({ item: String(p.item || '').trim(), unit: String(p.unit || '').trim(), price: Number(p.price) || 0 }))
        .filter((p) => p.item);
    }
    if (company) this.store.data.company = { phone: String(company.phone || ''), address: String(company.address || ''), terms: String(company.terms || '') };
    this.store.save();
  }

  // محمود بيحوّل كلام إسلام لبنود
  async draft(brain, description) {
    const prices = this.store.data.prices;
    const prompt = [
      'إسلام عايز عرض سعر لعميل. حوّل الوصف ده لبنود عرض سعر.',
      '',
      '## الوصف من إسلام',
      description,
      '',
      '## قايمة أسعار الشركة (بالجنيه المصري)',
      ...prices.map((p) => `- ${p.item} / ${p.unit}: ${p.price ? p.price : 'مفيش سعر لسه'}`),
      '',
      '## القواعد',
      '- الكميات زي ما إسلام قالها بالظبط. ما تألفش مقاسات.',
      '- استخدم سعر البند من القايمة. لو البند مش في القايمة أو مالوش سعر، حط unitPrice صفر واكتب في note "محتاج سعر".',
      '- لو إسلام قال سعر بنفسه في الوصف، استخدمه.',
      '- description لكل بند تكون واضحة للعميل، فيها الخامة والمكان (مثلاً: مطبخ HPL، المطبخ الرئيسي).',
      '- في comment قول لإسلام بشخصيتك لو فيه حاجة ناقصة أو سعر شكله خسران، في جملتين.',
    ].join('\n');
    return brain.structured('mahmoud', prompt, QUOTE_SCHEMA, { effort: 'low' });
  }

  html(q, logoDataUrl) {
    const c = this.store.data.company;
    const t = totals(q);
    const date = new Date(q.date).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
    const rows = q.items.map((it, i) => `
      <tr>
        <td>${(i + 1).toLocaleString('ar-EG')}</td>
        <td class="d">${esc(it.description)}${it.note ? `<div class="n">${esc(it.note)}</div>` : ''}</td>
        <td>${(Number(it.qty) || 0).toLocaleString('ar-EG')} ${esc(it.unit)}</td>
        <td>${it.unitPrice ? money(it.unitPrice) : '—'}</td>
        <td><b>${it.unitPrice ? money(it.qty * it.unitPrice) : '—'}</b></td>
      </tr>`).join('');
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
      @page { size: A4; margin: 14mm 12mm; }
      body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #2a211d; margin: 0; font-size: 13px; }
      .top { display: flex; justify-content: space-between; align-items: center; border-bottom: 4px solid #c2185b; padding-bottom: 12px; }
      .top img { height: 64px; }
      .top .t { text-align: left; }
      .top h1 { margin: 0; color: #c2185b; font-size: 26px; }
      .top .no { color: #7a6a64; font-size: 13px; margin-top: 4px; }
      .info { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin: 16px 0; background: #fbf4f6; border-radius: 10px; padding: 12px 16px; }
      .info b { color: #7a6a64; font-weight: 600; margin-left: 6px; }
      h2 { font-size: 16px; margin: 14px 0 8px; }
      table { width: 100%; border-collapse: collapse; }
      th { background: #c2185b; color: #fff; padding: 8px; font-weight: 600; text-align: right; }
      td { padding: 8px; border-bottom: 1px solid #eadfdb; vertical-align: top; }
      td.d { width: 45%; }
      .n { color: #b26a00; font-size: 11px; margin-top: 2px; }
      tr:nth-child(even) td { background: #fcf9f8; }
      .sum { margin-top: 12px; margin-right: auto; width: 46%; }
      .sum div { display: flex; justify-content: space-between; padding: 5px 4px; }
      .sum .total { border-top: 2px solid #c2185b; font-size: 17px; font-weight: 700; color: #c2185b; margin-top: 4px; padding-top: 8px; }
      .terms { margin-top: 22px; font-size: 12px; color: #5b4d48; white-space: pre-line; border-top: 1px dashed #d9c9c4; padding-top: 10px; }
      .notes { white-space: pre-line; background: #fffaf0; border-radius: 8px; padding: 10px 12px; margin-top: 12px; }
      .foot { position: fixed; bottom: 0; left: 0; right: 0; text-align: center; font-size: 11px; color: #9a8a84; }
      .sign { display: flex; justify-content: space-between; margin-top: 36px; }
      .sign div { width: 40%; border-top: 1px solid #bbb; padding-top: 6px; text-align: center; color: #7a6a64; }
    </style></head><body>
      <div class="top">
        <img src="${logoDataUrl}" alt="IBTKAR" />
        <div class="t"><h1>عرض سعر</h1><div class="no">${esc(q.no)} · ${esc(date)}</div></div>
      </div>
      <div class="info">
        <div><b>السادة:</b>${esc(q.client || '—')}</div>
        <div><b>التليفون:</b><span dir="ltr">${esc(q.phone || '—')}</span></div>
        <div><b>المشروع:</b>${esc(q.title || '—')}</div>
        <div><b>المكان:</b>${esc(q.location || '—')}</div>
      </div>
      <table>
        <thead><tr><th>#</th><th>البند</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="sum">
        <div><span>الإجمالي قبل الخصم</span><b>${money(t.sub)}</b></div>
        ${t.discount ? `<div><span>خصم ${(Number(q.discount)).toLocaleString('ar-EG')}٪</span><b>- ${money(t.discount)}</b></div>` : ''}
        <div class="total"><span>الإجمالي</span><span>${money(t.total)}</span></div>
      </div>
      ${q.notes ? `<div class="notes">${esc(q.notes)}</div>` : ''}
      ${c.terms ? `<div class="terms"><b>الشروط</b>\n${esc(c.terms)}</div>` : ''}
      <div class="sign"><div>توقيع العميل</div><div>ابتكار · م. إسلام حمودة</div></div>
      <div class="foot">ابتكار IBTKAR${c.phone ? ` · ${esc(c.phone)}` : ''}${c.address ? ` · ${esc(c.address)}` : ''}</div>
    </body></html>`;
  }
}

module.exports = { Quotes, totals, QUOTE_SCHEMA };
