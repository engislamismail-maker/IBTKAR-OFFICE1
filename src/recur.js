// التاسكات المتكررة: حساب الميعاد الجاي. الجمعة متشالة إلا لو إسلام اختارها.
// recurrence = { type: none|daily|weekdays|weekly|monthly, time: '10:00', daysOfWeek: [0..6], dayOfMonth, includeFriday }
// daily = كل يوم (من غير الجمعة)، weekdays = الحد للخميس، weekly = الأيام المختارة، monthly = نفس اليوم من كل شهر
const TYPES = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
const FRI = 5;
const DAY_NAMES = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

function clean(r) {
  if (!r) return null;
  if (typeof r === 'string') r = { type: r };
  const type = TYPES.includes(r.type) ? r.type : 'none';
  if (type === 'none') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(r.time || '').trim());
  const time = m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : '10:00';
  const days = [...new Set((Array.isArray(r.daysOfWeek) ? r.daysOfWeek : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort();
  const out = { type, time, includeFriday: !!r.includeFriday || days.includes(FRI) };
  if (type === 'weekly') out.daysOfWeek = days.length ? days : [new Date().getDay() === FRI ? 6 : new Date().getDay()];
  if (type === 'monthly') out.dayOfMonth = Math.min(28, Math.max(1, Number(r.dayOfMonth) || new Date().getDate()));
  return out;
}

// اليوم ده فيه ميعاد؟
function onDay(r, d) {
  const dow = d.getDay();
  if (dow === FRI && !r.includeFriday) return false;
  if (r.type === 'daily') return true;
  if (r.type === 'weekdays') return dow >= 0 && dow <= 4;
  if (r.type === 'weekly') return (r.daysOfWeek || []).includes(dow);
  if (r.type === 'monthly') {
    // لو يوم الشهر جه جمعة يتأجل للسبت
    if (d.getDate() === r.dayOfMonth) return true;
    if (!r.includeFriday && dow === 6 && d.getDate() === r.dayOfMonth + 1) {
      const prev = new Date(d); prev.setDate(d.getDate() - 1);
      return prev.getDay() === FRI;
    }
    return false;
  }
  return false;
}

function at(d, time) {
  const [h, m] = String(time || '10:00').split(':').map(Number);
  const x = new Date(d); x.setHours(h || 0, m || 0, 0, 0);
  return x.getTime();
}

const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// أول ميعاد من الوقت ده أو بعده
function next(r, from = Date.now()) {
  r = clean(r);
  if (!r) return null;
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 400; i++) {
    if (onDay(r, d)) { const t = at(d, r.time); if (t >= from) return t; }
    d.setDate(d.getDate() + 1);
  }
  return null;
}

// كل المواعيد بين وقتين (للكالندر)
function between(r, from, to) {
  r = clean(r);
  if (!r) return [];
  const out = [];
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  while (d.getTime() < to && out.length < 400) {
    if (onDay(r, d)) { const t = at(d, r.time); if (t >= from && t < to) out.push(t); }
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// ميعاد النهارده لو جه وقته وما اتنفذش (لو الكمبيوتر كان مقفول بنسامح لحد ٦ ساعات)
function dueNow(r, lastFire, now = Date.now(), graceMs = 6 * 3600e3) {
  r = clean(r);
  if (!r) return null;
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (!onDay(r, d)) return null;
  const t = at(d, r.time);
  if (t > now || now - t > graceMs) return null;
  if (lastFire && dayKey(lastFire) === dayKey(t)) return null;
  return t;
}

function label(r) {
  r = clean(r);
  if (!r) return '';
  const t = r.time;
  const fri = r.includeFriday ? '' : ' (من غير الجمعة)';
  if (r.type === 'daily') return `كل يوم ${t}${fri}`;
  if (r.type === 'weekdays') return `الحد للخميس ${t}`;
  if (r.type === 'weekly') return `كل ${r.daysOfWeek.map((x) => DAY_NAMES[x]).join(' و')} ${t}`;
  if (r.type === 'monthly') return `كل شهر يوم ${r.dayOfMonth} ${t}`;
  return '';
}

module.exports = { TYPES, clean, next, between, dueNow, label, dayKey, DAY_NAMES };
