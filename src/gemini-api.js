// طلبات Gemini (REST) المشتركة: فهم الكلام والصور. JS بس، من غير أي native modules.
// الموديلات الافتراضية اتراجعت على صفحة موديلات Gemini API (ai.google.dev) في ٤ ديسمبر ٢٠٢٦، وتتغير من الإعدادات.
const BASE = process.env.IBTKAR_GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta';
const WS_BASE = process.env.IBTKAR_GEMINI_WS || 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const MODELS = {
  stt: 'gemini-3.8-flash',        // Flash ثابت: بيسمع الصوت ويكتبه نضيف
  live: 'gemini-3.8-live',        // Live API الافتراضي (صوت native)
  image: 'gemini-nano-banana-2.1', // Nano Banana 2.1: عمل وتعديل الصور
};

// لو الموديل الأساسي مضغوط (503 "high demand") بنجرب موديل ثابت تاني من نفس الصفحة
const FALLBACK = {
  'gemini-3.8-flash': 'gemini-3.6-flash',
  'gemini-nano-banana-2.1': 'gemini-3.1-flash-image',
};

// أسعار تقريبية بالدولار لكل مليون توكن (للحد اليومي بس، مش فاتورة)
const PRICE = {
  stt: { in: 1, out: 3 },
  image: { in: 0.5, out: 30 },
  live: { inPerSec: 0.000075, outPerSec: 0.0003 }, // ~25 توكن صوت في الثانية
};
function costOf(kind, usage = {}) {
  const p = PRICE[kind];
  if (!p || !p.in) return 0;
  return ((Number(usage.promptTokenCount) || 0) * p.in + ((Number(usage.candidatesTokenCount) || 0) + (Number(usage.thoughtsTokenCount) || 0)) * p.out) / 1e6;
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const NET_RE = /fetch failed|ENOTFOUND|ECONN|network|getaddrinfo|ERR_INTERNET|ERR_NAME|ERR_CONNECTION|socket|timed? ?out/i;

function getFetch() {
  try { const { net } = require('electron'); if (net?.fetch) return net.fetch.bind(net); } catch { /* not electron */ }
  return fetch;
}

// POST models/{model}:generateContent. لو 5xx بيستنى ويعيد (retryWaits)، ولو النت قطع أو المهلة خلصت بيعيد مرة واحدة
async function generate({ key, model, body, timeoutMs = 120000, noFallback = false, retryWaits = [1000, 2500] }) {
  if (!key) throw Object.assign(new Error('مفتاح Gemini مش متحط. حطه في الإعدادات ⚙️ أو GEMINI_API_KEY في ملف .env.'), { code: 'NO_KEY' });
  const doFetch = getFetch();
  const url = `${BASE}/models/${encodeURIComponent(model)}:generateContent`;
  const once = async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await doFetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal });
      const raw = await r.text(); // جوه المهلة: لو الرد وقف في النص ما نستناش للأبد
      let json = null;
      try { json = JSON.parse(raw); } catch { /* not json */ }
      return { res: r, j: json };
    } finally { clearTimeout(t); }
  };
  const t0 = Date.now();
  let res; let j;
  let netFails = 0;
  for (let n = 0; ;) {
    try { ({ res, j } = await once()); } catch (e) {
      if (!NET_RE.test(String(e?.message || e)) && e?.name !== 'AbortError') throw e;
      if (++netFails > 1 || n >= retryWaits.length) throw Object.assign(new Error('مش قادر أوصل لـ Gemini. اتأكد إن النت شغال.'), { code: 'NET', cause: e });
      n++;
      await sleep(800);
      continue;
    }
    // 5xx (غالبا 503 ضغط عند جوجل)
    if (res.status < 500 || n >= retryWaits.length) break;
    await sleep(retryWaits[n++]);
  }
  const ms = Date.now() - t0;
  if (!res.ok) {
    const m = j?.error?.message || '';
    if (res.status === 400 && /API key/i.test(m)) throw Object.assign(new Error('مفتاح Gemini غلط.'), { code: 'AUTH' });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('مفتاح Gemini غلط أو مالوش صلاحية.'), { code: 'AUTH' });
    if (res.status === 404) throw Object.assign(new Error(`موديل Gemini "${model}" مش موجود. غيّره من الإعدادات.`), { code: 'MODEL' });
    if (res.status === 429) throw Object.assign(new Error('Gemini: وصلت للحد المسموح دلوقتي، استنى دقيقة.'), { code: 'RATE' });
    if (res.status >= 500 && FALLBACK[model] && !noFallback) {
      const r = await generate({ key, model: FALLBACK[model], body, timeoutMs, noFallback: true });
      return { ...r, ms: Date.now() - t0, model: FALLBACK[model], fellBack: true };
    }
    if (res.status === 503) throw Object.assign(new Error(`Gemini (${model}) عليه ضغط عالي دلوقتي من جوجل نفسها (503)، مش مشكلة في المفتاح. جرّب كمان شوية.`), { code: 'BUSY' });
    throw new Error(`Gemini رد بـ ${res.status} ${m}`.trim());
  }
  return { json: j || {}, ms, model };
}

// JSON schema العادي لصيغة responseSchema بتاعة Gemini (الأنواع بحروف كبيرة، ومن غير additionalProperties)
function schemaOf(x) {
  if (!x || typeof x !== 'object') return x;
  const o = { type: String(x.type || 'string').toUpperCase() };
  for (const k of ['description', 'enum', 'required']) if (x[k]) o[k] = x[k];
  if (x.items) o.items = schemaOf(x.items);
  if (x.properties) o.properties = Object.fromEntries(Object.entries(x.properties).map(([k, v]) => [k, schemaOf(v)]));
  return o;
}

// المفتاح شغال والخدمة واصلة؟ (GET ببلاش، من غير توكنز)
async function ping({ key, model }) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await getFetch()(`${BASE}/models/${encodeURIComponent(model)}`, { headers: { 'x-goog-api-key': key }, signal: ctl.signal });
    const j = await r.json().catch(() => null);
    return { ok: r.ok, status: r.status, error: j?.error?.message || '' };
  } catch (e) { return { ok: false, status: 0, error: ctl.signal.aborted ? 'ما ردش في الوقت' : String(e?.message || e) }; } finally { clearTimeout(t); }
}

const partsOf = (j) => j?.candidates?.[0]?.content?.parts || [];
const textOf = (j) => partsOf(j).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();

module.exports = { BASE, WS_BASE, MODELS, FALLBACK, PRICE, costOf, generate, schemaOf, ping, partsOf, textOf, NET_RE };
