// ⏰ وردية اليوم: ملخص الصبح (٨:٣٠)، فحص الفلوس الصامت (١ الضهر)، وحصاد اليوم (٥ المسا).
// كل الأرقام محسوبة هنا بالكود من بيانات البرنامج، والموديل مالوش دعوة بيها.
const { norm } = require('./scripted');
const { TRADES, tradeOf } = require('./accounts');

const TARGET = 200000; // مصاريف التشغيل اللي لازم تتغطى كل شهر (company-brain.md)
const LIMIT = 0.8;
const egp = (n) => `${Math.round(n).toLocaleString('en-US')} ج.م`;
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startOf = (now) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };

const pendingOutbox = (data) => (data.outbox || []).filter((o) => o.status === 'pending');
const pendingSocial = (data) => (data.social || []).filter((x) => x.status === 'pending' && x.caption);
const pendingTasks = (data) => (data.tasks || []).filter((t) => t.status === 'review');
function pendingCount(data) { return pendingOutbox(data).length + pendingSocial(data).length + pendingTasks(data).length + (data.collects || []).filter((c) => c.status === 'ask').length; }

// قد إيه من هدف الشهر اتغطى (حسب آخر سحب من تطبيق ابتكار)
function targetLine(acc, now = new Date()) {
  if (!acc) return '🎯 هدف الشهر: لسه مفيش أرقام مسحوبة من تطبيق ابتكار.';
  const at = new Date(acc.at);
  if (at.getMonth() !== now.getMonth() || at.getFullYear() !== now.getFullYear()) return `🎯 هدف الشهر: آخر أرقام عندنا من ${at.toLocaleDateString('ar-EG')}، اسحب أرقام الشهر ده.`;
  const net = acc.income - acc.expenses;
  const old = now - acc.at > 26 * 3600e3 ? ` (آخر سحب ${at.toLocaleDateString('ar-EG')})` : '';
  return `🎯 هدف الشهر: اتحصّل ${egp(acc.income)} من ${egp(TARGET)} (${Math.round((acc.income / TARGET) * 100)}%) · الصافي بعد المصروفات ${egp(net)}${old}`;
}

// ===== ملخص الصبح =====
function morningText({ data, leads, projects, events, health, now = new Date() }) {
  const today = startOf(now);
  const out = [`☀️ صباح الخير يا باشمهندس · ${now.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' })}`];
  const evs = events(today, today + 864e5);
  out.push('', evs ? `📅 مواعيد النهارده:\n${evs.replace(/ \[id=[^\]]+\]/g, '')}` : '📅 مفيش مواعيد في الكالندر النهارده.');
  const idle = leads.idle(24, now.getTime());
  if (idle.length) out.push('', `💼 عملاء محدش كلمهم من أكتر من يوم (${idle.length}):`, ...idle.slice(0, 6).map((l) => `- ${l.name} · ${l.stage}${l.phone ? ` · ${l.phone}` : ''}`), ...(idle.length > 6 ? [`- و${idle.length - 6} كمان في درج مو`] : []));
  const flags = projects.allFlags();
  if (flags.length) out.push('', '⚠️ المشاريع:', ...flags.slice(0, 5).map((f) => `- ${f.project}: ${f.text}`));
  const errs = (data.tasks || []).filter((t) => t.status === 'error').length;
  out.push('', `✅ مستني موافقتك: ${pendingOutbox(data).length} رسالة، ${pendingSocial(data).length} بوست، ${pendingTasks(data).length} تاسك.${errs ? ` وفيه ${errs} تاسك متعطل.` : ''}`);
  const bad = (health?.items || []).filter((x) => x.light === 'err' || x.light === 'warn');
  if (bad.length) out.push('', '🩺 محتاج منك:', ...bad.map((x) => `- ${x.label}: ${x.text}`));
  return out.join('\n');
}

// ===== حصاد اليوم =====
function harvest({ data, leads, now = new Date() }) {
  const from = startOf(now);
  const since = (t) => (t || 0) >= from;
  const outs = data.outbox || [];
  const runs = (data.wfRuns || []).filter((r) => since(r.startedAt) && (r.status === 'done' || r.status === 'waiting_approval'));
  return {
    newLeads: leads.all.filter((l) => since(l.createdAt)),
    movedLeads: leads.all.filter((l) => since(l.stageAt) && !since(l.createdAt)),
    drafted: outs.filter((o) => since(o.at)).length,
    sent: outs.filter((o) => o.status === 'sent' && since(o.sentAt)).length,
    waiting: pendingOutbox(data).length,
    content: (data.social || []).filter((x) => since(x.at)).length,
    published: (data.social || []).filter((x) => since(x.publishedAt)).length,
    reports: runs.reduce((a, r) => a + (r.outputs || []).filter((f) => /\.(md|xlsx|pdf)$/i.test(f)).length, 0) + (data.siteReports || []).filter((r) => since(r.at)).length,
    tasksDone: (data.tasks || []).filter((t) => since(t.updatedAt) && ['review', 'approved'].includes(t.status)),
    tasksFailed: (data.tasks || []).filter((t) => since(t.updatedAt) && t.status === 'error'),
    failedRuns: (data.wfRuns || []).filter((r) => since(r.startedAt) && r.status === 'error'),
  };
}
function harvestText(ctx) {
  const { data, now = new Date(), charName = (x) => x, health } = ctx;
  const h = harvest(ctx);
  const watch = data.waWatch?.today?.day === dayKey(now) ? data.waWatch.today : null;
  const L = [`🌾 حصاد اليوم · ${now.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' })}`, ''];
  L.push(`💼 عملاء جداد: ${h.newLeads.length}${h.newLeads.length ? ` (${h.newLeads.slice(0, 5).map((l) => l.name).join('، ')})` : ''}${h.movedLeads.length ? ` · اتحركوا مرحلة: ${h.movedLeads.length}` : ''}`);
  L.push(`💬 واتساب: اتجهز ${h.drafted}، اتبعت ${h.sent}، ومستني موافقتك ${h.waiting}${watch ? ` · رسايل جديدة مهرة قرتها: ${watch.read}` : ''}`);
  L.push(`📣 محتوى: اتجهز ${h.content}${h.published ? `، واتنشر ${h.published}` : ''} · تقارير وملفات: ${h.reports}`);
  L.push(`📋 تاسكات خلصت: ${h.tasksDone.length}`, ...h.tasksDone.slice(0, 6).map((t) => `- ${charName(t.charId)}: ${t.title}${t.status === 'review' ? ' (مستني مراجعتك)' : ''}`));
  const bad = [...h.tasksFailed.map((t) => `${charName(t.charId)}: ${t.title}`), ...h.failedRuns.map((r) => r.name)];
  if (bad.length) L.push('', `⚠️ ما كملش (${bad.length}):`, ...[...new Set(bad)].slice(0, 5).map((x) => `- ${x}`));
  L.push('', targetLine(data.accounts, now));
  const sick = (health?.items || []).filter((x) => x.light === 'err' || x.light === 'warn');
  if (sick.length) L.push(...sick.map((x) => `🩺 ${x.label}: ${x.text}`));
  return L.join('\n');
}

// ===== فحص الفلوس الصامت =====
const isOut = (r) => /pay|out|علينا|مورد|supplier/i.test(String(r.type || ''));
// دفعات العملاء اللي معادها النهارده أو فات (من تطبيق ابتكار ومن دفعات جروبات العملاء)
function dueInstallments(data, now = new Date()) {
  const today = dayKey(now);
  const out = [];
  for (const g of data.waGroups || []) for (const p of g.payments || []) {
    if (p.done || !p.date || p.date > today) continue;
    out.push({ key: `g:${g.id}:${p.id}`, who: g.chat, amount: Number(p.amount) || 0, due: p.date, note: p.note || '' });
  }
  for (const r of data.accounts?.reminders || []) {
    const due = String(r.due || '').slice(0, 10);
    if (!due || due > today || isOut(r)) continue;
    if (out.some((x) => x.due === due && x.amount === r.amount)) continue; // نفس الدفعة متسجلة في المكانين
    out.push({ key: `r:${r.person}:${due}:${r.amount}`, who: r.person, amount: r.amount, due, note: r.note || '', phone: r.phone || '' });
  }
  return out.map((x) => ({ ...x, today: x.due === today }));
}
const sameName = (a, b) => { const x = norm(a); const y = norm(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)))); };
// budgets: [{ project, total, items: [{ name, cost }] }] = آخر حسبة كميات لكل مشروع
function budgetAlerts(acc, budgets) {
  const out = [];
  for (const b of budgets) {
    const p = (acc?.projects || []).find((x) => sameName(x.name, b.project));
    if (!p) continue;
    if (b.total > 0 && p.spent / b.total >= LIMIT) out.push({ key: `b:${b.project}:كله`, project: b.project, trade: '', spent: p.spent, budget: b.total, pct: p.spent / b.total });
    const byTrade = {};
    for (const it of b.items || []) { const t = tradeOf(it.name); if (t && it.cost > 0) byTrade[t] = (byTrade[t] || 0) + it.cost; }
    for (const [t, cost] of Object.entries(byTrade)) {
      const spent = p.trades?.[t] || 0;
      if (spent / cost >= LIMIT) out.push({ key: `b:${b.project}:${t}`, project: b.project, trade: t, spent, budget: cost, pct: spent / cost });
    }
  }
  return out.sort((a, b) => b.pct - a.pct);
}
// اللي اتبلّغ قبل كده ما يتكررش كل يوم: الدفعة تتقال يومها وبعدين كل ٣ أيام، والبند أول ما يعدي ٨٠٪ وأول ما يعدي ١٠٠٪
function freshAlerts(data, installments, budgets, now = Date.now()) {
  const memo = data.cashAlerts || (data.cashAlerts = {});
  const live = new Set([...installments, ...budgets].map((x) => x.key));
  for (const k of Object.keys(memo)) if (!live.has(k)) delete memo[k];
  const inst = installments.filter((x) => !memo[x.key] || now - memo[x.key].at > 3 * 864e5 - 3600e3);
  const bud = budgets.filter((x) => !memo[x.key] || (x.pct >= 1 && !memo[x.key].over));
  return { inst, bud, commit() { for (const x of inst) memo[x.key] = { at: now }; for (const x of bud) memo[x.key] = { at: now, over: x.pct >= 1 }; } };
}
function cashText(inst, bud) {
  const L = [];
  if (inst.length) L.push('💰 دفعات عملاء مستحقة:', ...inst.map((x) => `- ${x.who}: ${egp(x.amount)} ${x.today ? 'معادها النهارده' : `متأخرة من ${x.due}`}${x.note ? ` (${x.note})` : ''}`));
  if (bud.length) L.push(...(L.length ? [''] : []), '🚨 بنود عدّت ٨٠٪ من ميزانية حساب الكميات:', ...bud.map((x) => `- ${x.project}${x.trade ? ` · ${x.trade}` : ' · المشروع كله'}: اتصرف ${egp(x.spent)} من ${egp(x.budget)} (${Math.round(x.pct * 100)}%)`));
  if (bud.some((x) => x.trade)) L.push('(توزيع المصروفات على البنود من وصف كل مصروف، فراجعه.)');
  return L.join('\n');
}

module.exports = { TARGET, TRADES, egp, dayKey, pendingCount, pendingOutbox, pendingSocial, pendingTasks, targetLine, morningText, harvest, harvestText, dueInstallments, budgetAlerts, freshAlerts, cashText, sameName };
