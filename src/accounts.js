// محمود بيقرا حسابات تطبيق ابتكار (قراية بس، عمره ما بيكتب فيه).
// المصدر: نفس قاعدة بيانات Firebase اللي التطبيق بيعمل عليها مزامنة، أو ملف JSON متصدّر منه.
const fs = require('fs');
const path = require('path');

const DB_URL = 'https://ibtkar-system-default-rtdb.firebaseio.com';
const SYNC_PATH = 'ibtkar_sync_v2';

const num = (v) => Number(v) || 0;
const sameMonth = (iso, now = new Date()) => {
  const d = new Date(iso);
  return !Number.isNaN(d) && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
};

function statementTotals(cs = {}) {
  const work = (cs.lineItems || []).reduce((a, it) => a + num(it.cost), 0);
  const pct = cs.adminPercent != null ? num(cs.adminPercent) : 15;
  const grand = work + work * pct / 100;
  const paid = (cs.payments || []).reduce((a, p) => a + num(p.amount), 0);
  return { grand, paid, remaining: grand - paid };
}

// ملخص بالأرقام محسوب هنا بالظبط (مش بالذكاء الاصطناعي)
function summarize(state) {
  const now = new Date();
  const projects = (state.projects || []).map((p) => {
    const t = statementTotals(p.clientStatement);
    const key = [p.name, p.location].filter(Boolean);
    const spent = (state.expenses || []).filter((e) => key.includes(e.project)).reduce((a, e) => a + num(e.amount), 0);
    const income = (state.income || []).filter((e) => key.includes(e.project)).reduce((a, e) => a + num(e.amount), 0);
    return { name: p.name || p.location || '—', client: p.client || '', phone: p.phone || p.clientPhone || p.mobile || '', contract: Math.round(t.grand), paid: Math.round(t.paid), remaining: Math.round(t.remaining), spent: Math.round(spent), income: Math.round(income) };
  });
  const owes = projects.filter((p) => p.remaining > 0).sort((a, b) => b.remaining - a.remaining);
  const incMonth = (state.income || []).filter((x) => sameMonth(x.date, now));
  const expMonth = (state.expenses || []).filter((x) => sameMonth(x.date, now));
  const byProject = {};
  for (const e of expMonth) byProject[e.project || 'عام'] = (byProject[e.project || 'عام'] || 0) + num(e.amount);
  const reminders = (state.paymentReminders || []).filter((r) => !r.dismissed)
    .map((r) => ({ type: r.type, person: r.personName, phone: r.phone || r.personPhone || '', amount: num(r.amount), due: r.dueDate, note: r.note || '' }))
    .sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const recent = [...(state.expenses || [])].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 12)
    .map((e) => ({ date: e.date, amount: num(e.amount), project: e.project || '', description: e.description || '', by: e.by || '' }));
  const weekAgo = Date.now() - 7 * 864e5;
  const inWeek = (x) => new Date(x.date).getTime() >= weekAgo;
  return {
    at: Date.now(),
    week: {
      income: Math.round((state.income || []).filter(inWeek).reduce((a, x) => a + num(x.amount), 0)),
      expenses: Math.round((state.expenses || []).filter(inWeek).reduce((a, x) => a + num(x.amount), 0)),
    },
    month: now.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' }),
    income: Math.round(incMonth.reduce((a, x) => a + num(x.amount), 0)),
    expenses: Math.round(expMonth.reduce((a, x) => a + num(x.amount), 0)),
    expensesByProject: Object.entries(byProject).map(([k, v]) => ({ project: k, amount: Math.round(v) })).sort((a, b) => b.amount - a.amount),
    owesTotal: Math.round(owes.reduce((a, p) => a + p.remaining, 0)),
    owes,
    projects,
    reminders,
    recent,
    counts: { projects: projects.length, income: (state.income || []).length, expenses: (state.expenses || []).length },
  };
}

class Accounts {
  constructor(store) {
    this.store = store;
  }

  get summary() { return this.store.data.accounts || null; }

  async pullFirebase() {
    const { net } = require('electron');
    let res;
    try {
      res = await net.fetch(`${DB_URL}/${SYNC_PATH}.json`, { method: 'GET' });
    } catch {
      throw new Error('مش قادر أوصل لتطبيق ابتكار دلوقتي. اتأكد إن النت شغال، أو صدّر نسخة JSON من التطبيق وارفعها.');
    }
    if (res.status === 401 || res.status === 403) {
      const e = new Error('قاعدة بيانات تطبيق ابتكار مقفولة بباسورد (وده كويس). صدّر نسخة JSON من التطبيق وارفعها هنا.');
      e.code = 'LOCKED';
      throw e;
    }
    if (!res.ok) throw new Error(`مش قادر أوصل لبيانات التطبيق (${res.status}). اتأكد من النت.`);
    const data = await res.json();
    if (!data || typeof data !== 'object') throw new Error('مفيش بيانات في التطبيق لسه.');
    return this.save(data, 'firebase');
  }

  importFile(file) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const data = raw.state || raw.data || raw;
    if (!data.projects && !data.expenses && !data.income) throw new Error('الملف ده مش نسخة من تطبيق ابتكار، أو متشفر بكلمة سر.');
    return this.save(data, path.basename(file));
  }

  save(state, source) {
    const s = summarize(state);
    s.source = source;
    this.store.data.accounts = s;
    this.store.save();
    return s;
  }

  // سطور للي بيتكلم في الفلوس بس (محمود وبوسي)
  contextLines() {
    const s = this.summary;
    if (!s) return [];
    const egp = (n) => `${Math.round(n).toLocaleString('en-US')} ج.م`;
    return [
      `## أرقام تطبيق ابتكار الحقيقية (آخر سحب ${new Date(s.at).toLocaleString('ar-EG')}). استخدمها هي بس وما تألفش أرقام.`,
      `- شهر ${s.month}: دخل ${egp(s.income)}، مصروفات ${egp(s.expenses)}، الصافي ${egp(s.income - s.expenses)}.`,
      `- إجمالي اللي على العملاء: ${egp(s.owesTotal)}.`,
      ...s.owes.slice(0, 12).map((p) => `  - ${p.name}${p.client ? ` (${p.client})` : ''}: العقد ${egp(p.contract)}، دفع ${egp(p.paid)}، باقي ${egp(p.remaining)}`),
      ...(s.expensesByProject.length ? ['- مصروفات الشهر حسب المشروع:', ...s.expensesByProject.slice(0, 10).map((x) => `  - ${x.project}: ${egp(x.amount)}`)] : []),
      ...(s.reminders.length ? ['- تذكيرات دفع مفتوحة:', ...s.reminders.slice(0, 10).map((r) => `  - ${r.person}: ${egp(r.amount)} ميعاده ${r.due || '—'}${r.note ? ` (${r.note})` : ''}`)] : []),
    ];
  }
}

module.exports = { Accounts, summarize };
