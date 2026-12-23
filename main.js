const { app, BrowserWindow, ipcMain, dialog, safeStorage, Notification, powerSaveBlocker, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { Store } = require('./src/store');
const { Brain, MODELS, chatLine, runCli, cliError, TONE_DEFAULT, buildVoiceSystem } = require('./src/agent');
const { CHARACTERS } = require('./src/characters');
const { scriptedReply, suggestionsFor } = require('./src/scripted');
const { CV } = require('./src/cv');
const { Quotes } = require('./src/quotes');
const { Projects } = require('./src/projects');
const { Accounts } = require('./src/accounts');
const { Boq } = require('./src/boq');
const { Telegram } = require('./src/telegram');
const { pickResponders } = require('./src/group');
const { norm } = require('./src/scripted');
const { Library, CATEGORIES, TEXT_EXT, EXCEL_EXT } = require('./src/library');
const { Tts } = require('./src/tts');
const { WhatsApp } = require('./src/whatsapp');
const { EmbedView } = require('./src/embed');
const recur = require('./src/recur');
const { Learn } = require('./src/learn');
const { SiteReports } = require('./src/site-reports');
const { SkillsManager } = require('./src/skills');
const { WorkflowEngine } = require('./src/workflows');
const { BgQueue, AgentLocks } = require('./src/bg-queue');
const { Leads, STAGES: LEAD_STAGES } = require('./src/leads');
const { StyleLearning } = require('./src/style-learning');
const { TgApprovals } = require('./src/tg-approvals');
const { WaWatcher } = require('./src/wa-watcher');
const { Watchdog } = require('./src/watchdog');
const shift = require('./src/shift');
const { Social, MEDIA: SOCIAL_MEDIA } = require('./src/social');
const pcapps = require('./src/pcapps');
const groqStt = require('./src/groq-stt');
const gApi = require('./src/gemini-api');
const geminiStt = require('./src/gemini-stt');
const geminiImage = require('./src/gemini-image');
const geminiLive = require('./src/gemini-live');
const { Suppliers, CATEGORIES: SUP_CATS, IMG_EXT: SUP_IMG } = require('./src/suppliers');
const tts = new Tts();

let library;
let quotes;
let projects;
let siteReports; let learn;
let skills;    // مهارات الموظفين + عقل الشركة + السياق النشط
let workflows; // محرك الـ Workflows
let leads; let style;
let approvals; // زراير الموافقة على تليجرام
let waWatcher; let dog;
let accounts;
let boq;
let suppliers;
let boqWin = null;
let tg;
let wa;
let meta;   // Meta Business Suite جوه البرنامج (كيرو)
let social; // طابور السوشيال بتاع كيرو
const tgBots = {};
function tgAll() {
  return ['boussy', ...TG_BOTS].map((id) => { const b = tgOf(id); const st = b ? b.state() : {}; return { id, status: st.status || 'off', bot: st.bot || '', paired: !!st.paired, hasToken: !!st.hasToken }; });
}
const tgOf = (id) => (!id || id === 'boussy' ? tg : tgBots[id]);


let win;
let store;
let brain;

function getApiKey() {
  const s = store.data.settings;
  if (s.apiKeyEnc && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(Buffer.from(s.apiKeyEnc, 'base64')); } catch { /* fallthrough */ }
  }
  return s.apiKeyPlain || process.env.ANTHROPIC_API_KEY || null;
}

// توكن البوت متشفر. بوسي في store.data.telegram، وباقي الفريق الشغال في store.data.tgBots[id]
const TG_BOTS = ['kiro', 'mohra', 'kareem', 'sarah', 'mahmoud', 'mo'];
function tgCfgOf(charId) {
  if (!charId || charId === 'boussy') return store.data.telegram || (store.data.telegram = { chatId: null, pairCode: String(Math.floor(100000 + Math.random() * 900000)) });
  const all = store.data.tgBots || (store.data.tgBots = {});
  return all[charId] || (all[charId] = { chatId: null, pairCode: String(Math.floor(100000 + Math.random() * 900000)) });
}
function getTgToken(charId) {
  const t = charId ? tgCfgOf(charId) : store?.data.telegram;
  if (!t?.tokenEnc) return t?.tokenPlain || null;
  try { return safeStorage.decryptString(Buffer.from(t.tokenEnc, 'base64')); } catch { return null; }
}
function setTgToken(token, charId) {
  const t = tgCfgOf(charId);
  t.tokenEnc = null; t.tokenPlain = null;
  if (!token) return;
  if (safeStorage.isEncryptionAvailable()) t.tokenEnc = safeStorage.encryptString(token).toString('base64');
  else t.tokenPlain = token;
}

// ===== فهم الكلام: Groq whisper-large-v3-turbo (المفتاح من الإعدادات أو .env) =====
// ===== فهم الكلام: Groq whisper-large-v3-turbo بس =====
// المفتاح: من الإعدادات (متشفر)، أو GROQ_API_KEY في ملف .env جنب بيانات البرنامج أو جنب الـ exe
function getGroqKey() {
  const s = store?.data.settings || {};
  if (s.groqKeyEnc) { try { return safeStorage.decryptString(Buffer.from(s.groqKeyEnc, 'base64')); } catch { /* ignore */ } }
  if (s.groqKeyPlain) return s.groqKeyPlain;
  if (process.env.GROQ_API_KEY) return process.env.GROQ_API_KEY;
  for (const dir of [app.getPath('userData'), path.dirname(process.execPath), app.getAppPath()]) {
    const k = groqStt.readEnv(path.join(dir, '.env')).GROQ_API_KEY;
    if (k) return k;
  }
  return null;
}
function setGroqKey(k) {
  const s = store.data.settings;
  s.groqKeyEnc = null; s.groqKeyPlain = null;
  if (!k) return;
  if (safeStorage.isEncryptionAvailable()) s.groqKeyEnc = safeStorage.encryptString(k).toString('base64'); else s.groqKeyPlain = k;
}
const OLD_STT_PROMPT = 'أوتوكاد، سكتش أب، شوب دروينج، مقايسة، حصر كميات، جيبسون بورد، محارة، سيراميك، بلان، كاد، موديلينج، AutoCAD, SketchUp, BOQ, 3D, render, layout';
// لو المحفوظ هو القاموس القديم بالظبط، نستخدم الجديد الأكبر
const groqPrompt = () => { const p = String(store.data.settings.sttPrompt || '').trim(); return p && p !== OLD_STT_PROMPT ? p : groqStt.PROMPT; };
// ===== Gemini: المفتاح متشفر في الإعدادات، أو GEMINI_API_KEY في .env =====
function getGeminiKey() {
  const s = store?.data.settings || {};
  if (s.geminiKeyEnc) { try { return safeStorage.decryptString(Buffer.from(s.geminiKeyEnc, 'base64')); } catch { /* ignore */ } }
  if (s.geminiKeyPlain) return s.geminiKeyPlain;
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  for (const dir of [app.getPath('userData'), path.dirname(process.execPath), app.getAppPath()]) {
    const k = groqStt.readEnv(path.join(dir, '.env')).GEMINI_API_KEY;
    if (k) return k;
  }
  return null;
}
function setGeminiKey(k) {
  const s = store.data.settings;
  s.geminiKeyEnc = null; s.geminiKeyPlain = null;
  if (!k) return;
  if (safeStorage.isEncryptionAvailable()) s.geminiKeyEnc = safeStorage.encryptString(k).toString('base64'); else s.geminiKeyPlain = k;
}
const gModel = (kind) => String(store.data.settings.geminiModels?.[kind] || '').trim() || gApi.MODELS[kind];
// الحد اليومي للصرف بيتطبق على Gemini كمان
function geminiGuard() {
  const key = getGeminiKey();
  if (!key) throw Object.assign(new Error('مفتاح Gemini مش متحط. حطه في الإعدادات ⚙️.'), { code: 'NO_KEY' });
  const cap = Number(store.data.settings.dailyCapUsd) || 0;
  if (store.spentToday() >= cap) throw Object.assign(new Error(`وصلنا للحد الأقصى للصرف النهارده (${cap}$). تقدر ترفعه من الإعدادات ⚙️.`), { code: 'CAP' });
  return key;
}
const sttProvider = () => (store.data.settings.sttProvider === 'groq' ? 'groq' : 'gemini');

// المايك وفويسات تليجرام: Gemini لو متختار وفيه مفتاح، وإلا (أو لو حصل خطأ) Groq
async function stt(buf, mime = 'audio/webm') {
  // المدة القصوى كلها أقل من ٧٥ ثانية (مهلة الواجهة): Gemini ٢٥ث وبعده Groq ٣٠ث، أو واحد لوحده بمحاولتين
  const groq = (tries = 2) => groqStt.transcribe(buf, { key: getGroqKey(), mime, prompt: groqPrompt(), tries }).then((r) => ({ ...r, device: 'groq' }));
  if (sttProvider() === 'gemini' && getGeminiKey()) {
    let gErr;
    try {
      const key = geminiGuard();
      const r = await geminiStt.transcribe(buf, { key, model: gModel('stt'), mime, retry: !getGroqKey() });
      store.addGemini('stt', r.usd);
      return { text: r.text, ms: r.ms, device: 'gemini' };
    } catch (e) { gErr = e; }
    if (getGroqKey()) { const r = await groq(1); return { ...r, note: `Gemini: ${gErr.message} (اشتغلت بـ Groq)` }; }
    throw gErr;
  }
  return groq();
}
// سجل خطوات الصوت (مواعيد وأحجام وأخطاء بس، من غير الكلام نفسه): logs/voice.log
function voiceLog(step, info = {}) {
  try {
    const dir = path.join(store.dir, 'logs');
    const f = path.join(dir, 'voice.log');
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(f) && fs.statSync(f).size > 1e6) fs.renameSync(f, `${f}.old`);
    fs.appendFileSync(f, `${new Date().toISOString()} ${step} ${JSON.stringify(info)}\n`);
  } catch { /* السجل مش مهم قد الصوت */ }
}

function setApiKey(key) {
  const s = store.data.settings;
  if (!key) { s.apiKeyEnc = null; s.apiKeyPlain = null; return; }
  if (safeStorage.isEncryptionAvailable()) {
    s.apiKeyEnc = safeStorage.encryptString(key).toString('base64');
    s.apiKeyPlain = null;
  } else {
    s.apiKeyPlain = key;
    s.apiKeyEnc = null;
  }
}

// ===== Claude Code (اشتراك Claude) =====
// بندوّر على Claude Code على الجهاز. لو لقيناه ملف .js بنشغّله بالـ Node اللي جوه Electron نفسه.
let cliCache = null;
function findClaudeCli() {
  const s = store.data.settings;
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // علشان يستخدم تسجيل الدخول بتاع الاشتراك مش مفتاح
  delete env.ELECTRON_RUN_AS_NODE;
  // برامج زي Headroom بتحوّل Claude على بروكسي محلي؛ لو البروكسي مش شغال الاتصال بيترفض، فبنشيلها
  delete env.ANTHROPIC_BASE_URL;
  for (const k of Object.keys(env)) {
    if (/^(https?_proxy|all_proxy)$/i.test(k) && /localhost|127\.0\.0\.1|\[::1\]/i.test(String(env[k]))) delete env[k];
  }
  const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  const asCli = (p) => {
    if (!p) return null;
    p = String(p).trim().replace(/^"(.*)"$/, '$1');
    // لو اتكتب فولدر، ندوّر جواه على البرنامج
    try {
      if (fs.statSync(p).isDirectory()) {
        const inside = ['claude.exe', path.join('bin', 'claude.exe'), path.join('.local', 'bin', 'claude.exe'), 'claude', 'cli.js'].map((x) => path.join(p, x)).find(isFile);
        if (!inside) return null;
        p = inside;
      }
    } catch { return null; }
    if (!isFile(p)) return null;
    if (p.endsWith('.js') || p.endsWith('.mjs')) return { cmd: process.execPath, args: [p], env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, path: p };
    return { cmd: p, args: [], env, path: p };
  };
  const tryPkg = (dir) => {
    // فولدر الباكدج بتاع npm: @anthropic-ai/claude-code
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.claude;
      if (bin) return asCli(path.join(dir, bin));
    } catch { /* ignore */ }
    return asCli(path.join(dir, 'cli.js'));
  };
  const candidates = [];
  if (s.claudePath) candidates.push(() => asCli(s.claudePath));
  if (process.env.IBTKAR_CLAUDE_PATH) candidates.push(() => asCli(process.env.IBTKAR_CLAUDE_PATH));
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const isWin = process.platform === 'win32';
  const exe = isWin ? 'claude.exe' : 'claude';
  candidates.push(() => asCli(path.join(home, '.local', 'bin', exe)));
  candidates.push(() => asCli(path.join(home, '.claude', 'local', isWin ? 'claude.exe' : 'claude')));
  // نسخة Claude Code اللي بتيجي مع برنامج Claude للديسكتوب (فولدر لكل نسخة، بناخد الأحدث)
  const scanVersions = (base) => {
    try {
      const dirs = fs.readdirSync(base).map((d) => path.join(base, d)).filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
      dirs.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      for (const d of dirs) { const r = asCli(path.join(d, exe)); if (r) return r; }
    } catch { /* ignore */ }
    return null;
  };
  if (isWin && process.env.APPDATA) candidates.push(() => scanVersions(path.join(process.env.APPDATA, 'Claude', 'claude-code')));
  if (isWin && process.env.LOCALAPPDATA) candidates.push(() => scanVersions(path.join(process.env.LOCALAPPDATA, 'AnthropicClaude')));
  if (process.env.APPDATA) candidates.push(() => tryPkg(path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code')));
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    candidates.push(() => asCli(path.join(dir, exe)));
    if (isWin) candidates.push(() => (fs.existsSync(path.join(dir, 'claude.cmd')) ? tryPkg(path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code')) : null));
  }
  for (const c of candidates) {
    const r = c();
    if (r) return r;
  }
  return null;
}
// PowerShell 5 بيبوظ لو ورث PSModulePath من PowerShell 7، فبنشيله
function psEnv(base = process.env) {
  const env = { ...base };
  for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
  return env;
}
// تسطيب Claude Code بضغطة من جوه البرنامج (بالسكريبت الرسمي بتاع Anthropic)
async function installClaude() {
  if (process.platform !== 'win32') return { ok: false, error: 'الزرار ده للويندوز بس.' };
  try {
    const out = await runCli('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'], '', {
      cwd: store.dir, env: psEnv(), timeoutMs: 10 * 60 * 1000,
    });
    cliCache = null;
    const cli = getClaudeCli();
    if (!cli) return { ok: false, error: `التسطيب خلص بس مش لاقي البرنامج. ${(out.stderr || out.stdout || '').slice(-400)}` };
    return { ok: true, path: cli.path };
  } catch (err) {
    return { ok: false, error: String(err?.message || err).slice(0, 500) };
  }
}

function getClaudeCli() {
  if (!cliCache) cliCache = findClaudeCli();
  return cliCache;
}

function claudeLoggedIn() {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  return fs.existsSync(path.join(home, '.claude', '.credentials.json'));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  if (channel === 'outbox:changed' || channel === 'social:changed') approvals?.schedule();
}

// ===== الشغل التلقائي: طابور واحد، وكلام إسلام مع أي موظف ليه الأولوية =====
const locks = new AgentLocks();
const bg = new BgQueue({ locks, allow: autoAllow, onStart: autoCount, onChange: () => send('queue:changed', bg.state()) });
const AUTO_MAX = 30; // أقصى شغلانة تلقائية على اشتراك Claude في اليوم (0 في الإعدادات = من غير حد)
const autoMax = () => { const n = Number(store.data.settings.autoMaxRuns ?? AUTO_MAX); return Number.isFinite(n) && n >= 0 ? n : AUTO_MAX; };
function autoToday() {
  const d = store.data.autoRuns;
  return d?.day === shift.dayKey(new Date()) ? d : (store.data.autoRuns = { day: shift.dayKey(new Date()), n: 0 });
}
function autoAllow() {
  const max = autoMax(); const d = autoToday();
  if (!max || d.n < max) return true;
  if (!d.told) {
    d.told = true; store.save();
    notify('⏸️ الشغل التلقائي وقف لبكرة', `عمل ${max} شغلانة على اشتراك Claude النهارده، وده الحد اللي في الإعدادات. كلامك مع الفريق شغال عادي.`);
  }
  return false;
}
function autoCount(job) { if (job.heavy) { autoToday().n++; store.save(); } }

function notify(title, body, { onlyIfAway = false, telegram = true } = {}) {
  if (telegram && tg && store?.data.telegram?.chatId && store.data.telegram.forward !== false) tg.send(`${title}\n${body || ''}`).catch?.(() => {});
  if (store?.data.settings.notifications === false) return;
  if (onlyIfAway && win && !win.isDestroyed() && win.isFocused()) return;
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body: String(body || '').slice(0, 200), icon: path.join(__dirname, 'assets', 'icon.png') });
    n.on('click', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
    n.show();
  } catch { /* ignore */ }
}

// رسالة في جروب ابتكار من أي حد في الفريق
function postToGroup(who, text) {
  const m = { who, text, at: Date.now() };
  store.data.group.push(m);
  store.save();
  send('group:msg', m);
  return m;
}

// ===== ملخص الصبح من بوسي (محسوب بالكود، src/shift.js) =====
function morningBrief() {
  const text = shift.morningText({ data: store.data, leads, projects, events: eventsText, health: dog?.state() });
  return {
    text,
    async deliver() {
      const via = await tgFrom('boussy', text).catch(() => '');
      postToGroup('boussy', text);
      store.addActivity('boussy', 'بعتت ملخص الصبح ☀️');
      notify('☀️ ملخص الصبح من بوسي', text, { telegram: false });
      return via ? 'اتبعت على تليجرام وجروب ابتكار' : 'اتحط في جروب ابتكار (تليجرام مش مربوط أو مش بيرد)';
    },
  };
}

function charName(id) {
  return CHARACTERS.find((c) => c.id === id)?.name || id;
}

function friendlyError(err) {
  if (['NO_KEY', 'CAP', 'NO_CLI', 'NO_LOGIN', 'SUB_LIMIT', 'CLI'].includes(err.code)) return err.message;
  const status = err.status;
  if (status === 401) return 'مفتاح الـ API مش شغال. راجعه في الإعدادات ⚙️.';
  if (status === 429) return 'Claude مزحوم شوية دلوقتي، جرب كمان دقيقة.';
  if (status === 400) return `الطلب فيه مشكلة: ${err.message}`;
  if (status >= 500) return 'فيه مشكلة مؤقتة عند Claude، جرب تاني كمان شوية.';
  if (err.name === 'APIConnectionError' || err.name === 'APIConnectionTimeoutError') return 'مفيش اتصال بالإنترنت أو الاتصال بطيء.';
  return `حصل خطأ: ${err.message}`;
}

// ===== الهاشتاجات في الشات: #تاسك #بوست #ابروف =====
const HASH = {
  task: /#(تاسك|task|مهمة|مهمه)(?![\p{L}\d_])/iu,
  post: /#(بوست|post)(?![\p{L}\d_])/iu,
  approve: /#(ابروف|أبروف|اپروف|approve|approved|موافق|موافقة)(?![\p{L}\d_])/iu,
};
const stripTags = (t) => String(t || '').replace(/#(تاسك|task|مهمة|مهمه|بوست|post|ابروف|أبروف|اپروف|approve|approved|موافق|موافقة)(?![\p{L}\d_])/giu, '').trim();
function firstLine(t) { return (String(t || '').split('\n').map((x) => x.replace(/^[\s\d.\-*•)]+/, '').replace(/[*_#>`]/g, '').trim()).find((x) => x.length > 3) || '').replace(/[:：،]+$/, ''); }
function addApproval(kind, charId, text, source) {
  const a = { id: `ap${Date.now()}${Math.random().toString(36).slice(2, 5)}`, kind, charId, text: String(text || '').slice(0, 4000), source: source || 'chat', at: Date.now() };
  (store.data.approvals || (store.data.approvals = [])).push(a);
  if (store.data.approvals.length > 500) store.data.approvals.splice(0, store.data.approvals.length - 500);
  store.addActivity(charId, kind === 'post' ? 'إسلام وافق على بوست ✅' : 'إسلام وافق ✅');
  send('approvals:changed', a);
  return a;
}
// prevText: آخر رد للموظف (لو الهاشتاج لوحده يبقى المقصود الكلام اللي فات)
function hashtagActions(charId, text, prevText, from = 'chat') {
  if (!String(text || '').includes('#')) return [];
  const acts = [];
  const lines = String(text).split('\n');
  for (const line of lines) {
    const body = stripTags(line);
    if (HASH.task.test(line)) {
      const title = (body || firstLine(prevText) || 'تاسك من الشات').slice(0, 90);
      const details = body ? (prevText ? `اتفقنا عليها في الشات. آخر كلامك كان:\n${String(prevText).slice(0, 2500)}` : '') : String(prevText || '').slice(0, 4000);
      const t = newTask({ charId, title, details, files: [], by: 'islam', from });
      acts.push({ kind: 'task', id: t.id, text: `📋 نزلت تاسك على ${charName(charId)}: ${title}` });
    }
    if (HASH.post.test(line)) {
      addApproval('post', charId, prevText ? `${prevText}${body ? `\n\n(تعليقك: ${body})` : ''}` : body, 'chat');
      acts.push({ kind: 'post', text: '✅ البوست اتسجل إنه موافق عليه' });
    }
    if (HASH.approve.test(line) && !HASH.post.test(line)) {
      const rv = [...store.data.tasks].reverse().find((x) => x.charId === charId && x.status === 'review');
      if (rv && !body) { rv.status = 'approved'; rv.updatedAt = Date.now(); store.addActivity(charId, `إسلام وافق على "${rv.title}" ✅`); send('tasks:changed', rv); acts.push({ kind: 'approve', text: `✅ وافقت على التاسك: ${rv.title}` }); } else {
        addApproval('approve', charId, prevText ? `${prevText}${body ? `\n\n(تعليقك: ${body})` : ''}` : body, 'chat');
        acts.push({ kind: 'approve', text: '✅ اتسجلت موافقتك' });
      }
    }
  }
  if (acts.length) store.save();
  return acts;
}

// ===== أوضة الاجتماعات: اجتماع فريق أو ون تو ون، وفي الآخر محضر وتاسكات =====
function meetingById(id) { return (store.data.meetings || []).find((m) => m.id === id); }
function mentioned(text, members) {
  const words = norm(text).split(' ').filter(Boolean);
  const { NAMES } = require('./src/group');
  return members.filter((id) => (NAMES[id] || []).some((n) => { const nn = norm(n); return words.some((w) => w === nn || w === `و${nn}` || w === `يا${nn}` || w === `ل${nn}`); }));
}
async function meetingTurn(m, responders) {
  for (const who of responders) {
    if (m.status !== 'open') break;
    send('meeting:typing', { id: m.id, who, on: true });
    try {
      const { text } = await locks.during(who, () => brain.meetingReply(who, m));
      const msg = { who, text: String(text || '').trim(), at: Date.now() };
      m.log.push(msg); store.save();
      send('meeting:msg', { id: m.id, msg });
    } catch (err) {
      send('meeting:msg', { id: m.id, msg: { who: 'system', text: `${charName(who)} ما عرفش يرد: ${friendlyError(err)}`, at: Date.now() } });
    } finally {
      send('meeting:typing', { id: m.id, who, on: false });
    }
  }
}

// ===== خطة المشروع =====
// حالة بند الخطة بتمشي مع التاسك بتاعه
function syncPlans() {
  for (const p of projects.list()) {
    for (const it of p.plan || []) {
      if (!it.taskId) continue;
      const t = store.data.tasks.find((x) => x.id === it.taskId);
      if (!t) continue;
      const st = t.status === 'approved' ? 'done' : 'doing';
      if (it.status !== st && it.status !== 'done') it.status = st;
    }
  }
}
function projectsState() { syncPlans(); return projects.state(); }
const charNames = () => Object.fromEntries(CHARACTERS.map((c) => [c.id, c.name]));
function planToTask(p, it) {
  const c = CHARACTERS.find((x) => x.id === it.owner);
  if (!c?.real) throw new Error('المسؤول عن البند ده مش من الموظفين الشغالين بجد.');
  const t = newTask({ charId: it.owner, by: 'islam', from: 'project', files: [], title: `${p.name}: ${it.title}`.slice(0, 90), details: [
    `البند ده من خطة عمل مشروع "${p.name}"${p.client ? ` (العميل: ${p.client})` : ''}.`,
    `المرحلة: ${require('./src/projects').STAGES[it.stage]?.label || ''}${it.dueAt ? ` · المطلوب قبل ${new Date(it.dueAt).toLocaleDateString('ar-EG')}` : ''}.`,
    p.location ? `المكان: ${p.location}` : '', p.notes ? `ملاحظات المشروع: ${p.notes}` : '',
  ].filter(Boolean).join('\n') });
  projects.updatePlan(p.id, it.id, { taskId: t.id, status: 'doing' });
  return t;
}
// كل حاجة تخص المشروع: مواعيد، حسبات، عروض أسعار، تاسكات
function projectExtras(id) {
  const p = projects.get(id);
  if (!p) return null;
  const name = p.name.trim();
  const has = (s) => name && String(s || '').includes(name);
  const events = (store.data.events || []).filter((e) => e.projectId === id || has(e.title) || has(e.notes)).sort((a, b) => a.at - b.at).slice(-30);
  const L = boq.list();
  const bp = L.projects.filter((x) => x.name.trim() === name || has(x.name) || x.name.includes(name));
  const calcs = L.calcs.filter((c) => bp.some((x) => x.id === c.projectId)).map((c) => ({ id: c.id, name: c.name, total: c.total, by: c.by, updatedAt: c.updatedAt, project: bp.find((x) => x.id === c.projectId)?.name }));
  const qs = (store.data.quotes || []).filter((q) => q.projectId === id || has(q.client) || has(q.title)).map((q) => {
    const sub = (q.items || []).reduce((a, it) => a + it.qty * it.unitPrice, 0);
    return { id: q.id, no: q.no, title: q.title, date: q.date, total: sub - sub * (q.discount || 0) / 100, pdf: !!q.pdf };
  });
  const planTasks = new Set((p.plan || []).map((x) => x.taskId).filter(Boolean));
  const tasks = store.data.tasks.filter((t) => planTasks.has(t.id) || has(t.title)).map((t) => ({ id: t.id, charId: t.charId, title: t.title, status: t.status, createdAt: t.createdAt }));
  return { events, calcs, quotes: qs, tasks };
}

// ===== التاسكات =====
// from: منين جه التاسك (manual يدوي، chat هاشتاج في الشات، meeting اجتماع، boussy بوسي وزعته، schedule شغل مجدول)
// السرعة: بطيء = يستنى لبالليل (أرخص وما يزاحمش إسلام)، متوسط ١ و٢، سريع جدًا
const SPEEDS = {
  slow: { label: '🐢 بطيء (بالليل)', model: 'sonnet', effort: 'low' },
  mid1: { label: '🚶 متوسط ١', model: 'sonnet', effort: 'low' },
  mid2: { label: '🏃 متوسط ٢', model: 'sonnet', effort: 'medium' },
  fast: { label: '🚀 سريع جدًا', model: '', effort: 'high' },
};
function isNight(d = new Date()) {
  const { nightStart = 1, nightEnd = 6 } = store.data.settings;
  const h = d.getHours();
  return nightStart <= nightEnd ? h >= nightStart && h < nightEnd : h >= nightStart || h < nightEnd;
}
// تاسك نازل من بوسي أو من الجدول: بيستنى دوره في الطابور (bg) بدل ما كذا Claude يفتحوا مع بعض
function queueTask(t, { heavy = true } = {}) {
  t.status = 'queued'; t.bg = true;
  store.save(); send('tasks:changed', t);
  const alive = () => t.status === 'queued' && store.data.tasks.includes(t);
  bg.add({ key: `task:${t.id}`, name: `${charName(t.charId)}: ${t.title}`, chars: [t.charId], heavy }, () => { delete t.bg; return alive() ? runTask(t, { auto: true }) : null; })
    // وصلنا للحد: يفضل مستني لبالليل
    .then((r) => { if (r?.skipped === 'limit') { delete t.bg; store.save(); send('tasks:changed', t); } }).catch(() => {});
}
// بالليل: التاسكات البطيئة واحدة واحدة، ولما تخلص موظف واحد يطوّر مهارة من مهاراته
function runNightQueue() {
  if (!isNight()) return;
  const t = store.data.tasks.find((x) => x.status === 'queued' && !x.bg);
  if (t) { if (!bg.current && (!autoMax() || autoToday().n < autoMax())) queueTask(t); return; }
  nightResearch();
}
// موظف واحد في الليلة، وأقدم مهارة عنده: كل الفريق بيلف مرة في الأسبوع
function nightResearch() {
  const day = shift.dayKey(new Date());
  if (store.data.settings.nightResearch === false || store.data.researchDay === day || bg.has('research') || bg.current) return;
  const last = store.data.researchLast || (store.data.researchLast = {});
  const who = CHARACTERS.filter((c) => c.real && useAgent(c.id) && skills.list(c.id).length).sort((a, b) => (last[a.id] || 0) - (last[b.id] || 0))[0];
  if (!who) return;
  const skill = skills.list(who.id).sort((a, b) => a.updatedAt - b.updatedAt)[0];
  store.data.researchDay = day; store.save();
  bg.add({ key: 'research', name: `${who.name}: تطوير مهارة`, chars: [who.id], heavy: true }, async () => {
    last[who.id] = Date.now(); store.save();
    const r = await researchSkill(who.id, `تحديث مهارة "${skill.title}" (الملف ${skill.id})`, { auto: true });
    if (r.ok) store.addActivity(who.id, `طوّر مهارة بالليل: ${skill.title}`);
  }).catch(() => {});
}
// التاسك في الكالندر: dueAt (ميعاد تسليم) و/أو recurrence (متكرر). التاسك المتكرر "قالب" ما بيشتغلش بنفسه:
// في ميعاده بيبعت رسالة تليجرام لإسلام من بوت الموظف و/أو بينزّل نسخة تاسك تشتغل (action: remind | run | both)
const ACTIONS = ['remind', 'run', 'both'];
function taskFields(src = {}) {
  const out = {};
  if (src.dueAt !== undefined) { const d = src.dueAt ? new Date(src.dueAt) : null; out.dueAt = d && !isNaN(d) ? d.getTime() : null; }
  if (src.recurrence !== undefined) out.recurrence = recur.clean(src.recurrence);
  if (src.notifyTelegram !== undefined) out.notifyTelegram = !!src.notifyTelegram;
  if (src.telegramPrompt !== undefined) out.telegramPrompt = String(src.telegramPrompt || '').slice(0, 2000);
  if (src.action !== undefined) out.action = ACTIONS.includes(src.action) ? src.action : 'run';
  if (src.projectId !== undefined) out.projectId = String(src.projectId || '');
  return out;
}
const isTemplate = (t) => !!(t && t.recurrence && t.recurrence.type);
function newTask({ charId, title, details, files, by, from, speed, ...extra }) {
  const task = {
    id: `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    charId, title, details: details || '', files: files || [], by: by || 'islam', from: from || (by === 'boussy' ? 'boussy' : 'manual'),
    speed: SPEEDS[speed] ? speed : (store.data.settings.defaultSpeed || 'mid2'),
    status: 'running', result: '', feedback: [], createdAt: Date.now(), updatedAt: Date.now(),
    ...taskFields(extra),
  };
  if (extra.parentId) task.parentId = extra.parentId;
  store.data.tasks.push(task);
  if (isTemplate(task)) {
    // متكرر: إسلام بيعمله على طول، والموظفين بيقترحوه ويستنى موافقته
    task.action = task.action || (task.notifyTelegram ? 'remind' : 'run');
    task.status = task.by === 'islam' ? 'scheduled' : 'proposed';
    task.nextAt = recur.next(task.recurrence);
    store.save();
    store.addActivity(charId, `${task.status === 'proposed' ? 'اقترح' : 'اتجدول له'} تاسك متكرر: ${title} (${recur.label(task.recurrence)})`);
    if (task.status === 'proposed') notify(`${charName(charId)} اقترح تاسك متكرر`, `${title} · ${recur.label(task.recurrence)}`);
    send('tasks:changed', task);
    return task;
  }
  if (task.speed === 'slow' && !isNight()) {
    task.status = 'queued';
    store.save();
    store.addActivity(charId, `تاسك مستنية لبالليل: ${title}`);
    send('tasks:changed', task);
    return task;
  }
  store.save();
  store.addActivity(charId, `${task.from === 'schedule' || task.from === 'boussy' ? 'نزل عليه' : 'بدأ في'} تاسك: ${title}`);
  if (task.from === 'schedule' || task.from === 'boussy') { queueTask(task, { heavy: task.from === 'schedule' }); return task; }
  runTask(task); // runTask بيبعت tasks:changed للواجهة
  return task;
}

// رسالة تليجرام لإسلام من بوت الموظف نفسه، ولو مالوش بوت متربط من بوت بوسي
function tgFrom(charId, text) {
  const own = charId && charId !== 'boussy' ? tgBots[charId] : null;
  if (own && own.state().paired && own.state().hasToken) return own.send(text).then(() => 'own');
  if (tg && tg.state().paired) return tg.send(charId && charId !== 'boussy' ? `${charName(charId)}: ${text}` : text).then(() => 'boussy');
  return Promise.resolve('');
}
function fillPrompt(t, when = Date.now()) {
  const d = new Date(when);
  return String(t.telegramPrompt || '').trim()
    .replace(/\{(اليوم|day)\}/g, d.toLocaleDateString('ar-EG', { weekday: 'long' }))
    .replace(/\{(التاريخ|date)\}/g, d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }))
    || `⏰ ${t.title}`;
}
// تنفيذ ميعاد تاسك متكرر
function fireTemplate(t, when = Date.now()) {
  t.lastFire = when;
  t.fires = (t.fires || 0) + 1;
  t.nextAt = recur.next(t.recurrence, when + 60000);
  store.save();
  const act = t.action || 'run';
  if (t.notifyTelegram || act === 'remind' || act === 'both') {
    const msg = fillPrompt(t, when);
    tgFrom(t.charId, msg).then((via) => {
      store.chat(t.charId).push({ role: 'char', text: `${msg}${via ? '\n\n_(اتبعتت على تليجرام)_' : ''}`, at: Date.now(), via: 'schedule' });
      store.save();
    }).catch(() => {});
    if (!t.notifyTelegram || !tgOf(t.charId)?.state().paired) notify(`${charName(t.charId)}: ${t.title}`, msg.slice(0, 120), { telegram: false });
    store.addActivity(t.charId, `فكّر إسلام: ${t.title}`);
  }
  if (act === 'run' || act === 'both') {
    newTask({ charId: t.charId, title: `${t.title} (${new Date(when).toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short' })})`, details: t.details, files: t.files || [], by: t.by === 'islam' ? 'islam' : 'boussy', from: 'schedule', speed: t.speed, parentId: t.id, dueAt: when + 8 * 3600e3 });
  }
  send('tasks:changed', t);
}
function checkRecurring(now = Date.now()) {
  for (const t of store.data.tasks) {
    if (!isTemplate(t) || t.status !== 'scheduled' || t.paused) continue;
    const due = recur.dueNow(t.recurrence, t.lastFire, now);
    if (due) { try { fireTemplate(t, due); } catch (err) { store.addActivity(t.charId, `التاسك المتكرر "${t.title}" ما اشتغلش: ${friendlyError(err)}`); } }
  }
}
// ميعاد التسليم: تنبيه مرة لما ييجي ومحدش وافق على التاسك
function checkDeadlines(now = Date.now()) {
  for (const t of store.data.tasks) {
    if (isTemplate(t) || !t.dueAt || t.dueWarned || ['approved'].includes(t.status)) continue;
    if (t.dueAt <= now && now - t.dueAt < 2 * 864e5) {
      t.dueWarned = true; store.save();
      const msg = `⏰ ميعاد تسليم "${t.title}" جه${t.status === 'review' ? ' والتاسك مستني مراجعتك' : t.status === 'error' ? ' والتاسك متعطل' : ''}.`;
      notify(`${charName(t.charId)}: ميعاد تسليم`, t.title, { telegram: false });
      if (t.notifyTelegram) tgFrom(t.charId, msg).catch(() => {});
      send('tasks:changed', t);
    }
  }
}

async function runTask(task, { auto = false } = {}) {
  task.status = 'running';
  task.updatedAt = Date.now();
  send('tasks:changed', task);
  send('char:busy', { charId: task.charId, busy: true, label: task.title });
  if (task.result && task.feedback?.length) brain.ruleSource[task.charId] = 'feedback';
  try {
    let text;
    if (useAgent(task.charId)) {
      const sp = SPEEDS[task.speed] || SPEEDS.mid2;
      const r = await agentChat(task.charId, brain.taskPrompt(task), task.files || [], { session: false, model: sp.model, effort: sp.effort, auto });
      text = r.text;
      task.outputs = r.outputs;
    } else ({ text } = await brain.runTask(task));
    task.result = text;
    task.status = 'review';
    task.error = null;
    store.addActivity(task.charId, `خلّص "${task.title}" ومستني مراجعتك`);
    notify(`${charName(task.charId)} خلّص تاسك`, task.title);
  } catch (err) {
    task.status = 'error';
    task.error = friendlyError(err);
    store.addActivity(task.charId, `اتعطل في "${task.title}"`);
  } finally { delete brain.ruleSource[task.charId]; }
  task.updatedAt = Date.now();
  store.save();
  send('tasks:changed', task);
  send('char:busy', { charId: task.charId, busy: false });
}

function onToolEvent(ev) {
  if (ev.type === 'rule') {
    store.addActivity(ev.charId, `حفظ قاعدة جديدة في دليل الشغل`);
    send('rules:changed', { charId: ev.charId });
  } else if (ev.type === 'assign') {
    newTask({ charId: ev.to, title: ev.title, details: ev.details, by: 'boussy', ...agentTaskTime(ev) });
    store.addActivity('boussy', `وزّعت تاسك على ${charName(ev.to)}: ${ev.title}`);
  }
}

// التاسك اللي بوسي بتوزعه لازم يبقى ليه ميعاد تسليم أو تكرار. لو نسيت، بنحط آخر اليوم الشغل بكرة.
function agentTaskTime(ev) {
  const r = recur.clean(ev.recurrence ? { ...(typeof ev.recurrence === 'object' ? ev.recurrence : { type: ev.recurrence }), time: ev.time || ev.recurrence?.time, daysOfWeek: ev.days_of_week || ev.recurrence?.daysOfWeek } : null);
  const d = ev.due_at || ev.dueAt ? new Date(ev.due_at || ev.dueAt) : null;
  const out = {};
  if (r) { out.recurrence = r; out.notifyTelegram = !!ev.notify_telegram; out.telegramPrompt = ev.telegram_message || ''; out.action = ev.notify_telegram ? 'both' : 'run'; }
  if (d && !isNaN(d)) out.dueAt = d.getTime();
  if (!r && !out.dueAt) { const x = new Date(Date.now() + 864e5); x.setHours(store.data.settings.workEnd || 17, 0, 0, 0); out.dueAt = x.getTime(); }
  return out;
}

// ===== حصاد اليوم من بوسي (محسوب بالكود) =====
function dailyHarvest() {
  const text = shift.harvestText({ data: store.data, leads, charName, health: dog?.state() });
  const today = store.today();
  return {
    text,
    async deliver() {
      const report = { date: today, text, at: Date.now() };
      store.data.reports = store.data.reports.filter((r) => r.date !== today);
      store.data.reports.push(report);
      store.chat('boussy').push({ role: 'char', text, at: Date.now(), via: 'report' });
      store.save();
      store.addActivity('boussy', 'حصاد اليوم جاهز 🌾');
      notify('🌾 حصاد اليوم من بوسي', text, { telegram: false });
      send('report:new', report);
      const via = await tgFrom('boussy', text).catch(() => '');
      return via ? 'اتبعت على تليجرام وشات بوسي' : 'اتحط في شات بوسي (تليجرام مش مربوط أو مش بيرد)';
    },
  };
}
async function makeDailyReport() { const h = dailyHarvest(); await h.deliver(); return store.data.reports[store.data.reports.length - 1]; }

// ===== محمود: فحص الفلوس (بالكود، من غير موديل) =====
// آخر حسبة كميات متسعرة لكل مشروع ليه مصروفات في التطبيق
async function projectBudgets() {
  const out = [];
  boqAutoLink();
  for (const p of projects.list().filter((x) => !x.done && (accounts.summary?.projects || []).some((a) => shift.sameName(a.name, x.name)))) {
    const c = boq.calcsOfOffice(p.id).filter((x) => !x.takeoff && x.total > 0).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!c) continue;
    const r = await boqCompute(c.data);
    out.push({ project: p.name, total: r.total, items: r.items });
  }
  return out;
}
async function cashGuard({ silent }) {
  const pulled = await accounts.pullFirebase().then(() => true, () => false); // لو مقفولة بنكمل بآخر أرقام
  if (store.data.settings.collectCheck !== false) checkCollections({ silent: true });
  const inst = shift.dueInstallments(store.data);
  const bud = shift.budgetAlerts(accounts.summary, await projectBudgets());
  const f = silent ? shift.freshAlerts(store.data, inst, bud) : { inst, bud, commit() {} };
  const at = accounts.summary?.at;
  return {
    source: pulled ? 'أرقام تطبيق ابتكار اتسحبت دلوقتي' : at ? `ما قدرناش نسحب، شغالين بأرقام ${new Date(at).toLocaleDateString('ar-EG')}` : 'لسه مفيش أرقام من تطبيق ابتكار',
    alert: shift.cashText(f.inst, f.bud),
    commit() { f.commit(); store.save(); },
    snapshot: [accounts.summaryText(), shift.targetLine(accounts.summary), shift.cashText(inst, bud) || 'مفيش دفعات مستحقة ولا بنود عدّت ٨٠٪.'].join('\n\n'),
  };
}

// التقرير الأسبوعي: كل خميس بعد التقرير اليومي
function weekKey(d = new Date()) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 1) % 7)); // بداية الأسبوع (السبت)
  return x.toISOString().slice(0, 10);
}
async function makeWeeklyReport({ manual = false } = {}) {
  const key = weekKey();
  if (!manual && store.data.reports.some((r) => r.weekly && r.week === key)) return null;
  const since = Date.now() - 7 * 864e5;
  const t = store.data.tasks.filter((x) => x.createdAt >= since || (x.updatedAt || 0) >= since);
  const ps = projects.list();
  const S = require('./src/projects').STAGES;
  const info = {
    tasks: t.map((x) => `${charName(x.charId)}: ${x.title} (${{ running: 'شغال', review: 'مستني رأيك', approved: 'اتوافق عليه', error: 'اتعطل' }[x.status] || x.status})`),
    projects: ps.filter((p) => !p.done || p.log.some((l) => l.at >= since)).map((p) => `${p.name}: ${p.done ? 'اتسلم' : `مرحلة ${S[p.stage].label}`}${p.log.filter((l) => l.at >= since).length ? ` — الأسبوع ده: ${p.log.filter((l) => l.at >= since).map((l) => l.text).join('، ')}` : ''}`),
    flags: projects.allFlags().map((f) => `${f.project}: ${f.text}`),
    newClients: [
      ...ps.filter((p) => p.createdAt >= since).map((p) => `مشروع جديد: ${p.name}${p.client ? ` (${p.client})` : ''}`),
      ...(store.data.quotes || []).filter((q) => q.date >= since).map((q) => `عرض سعر ${q.no} لـ ${q.client || 'عميل'}${q.title ? ` (${q.title})` : ''}`),
    ],
    money: accounts.summary ? (() => { const a = accounts.summary; return [
      `آخر سحب من تطبيق ابتكار: ${new Date(a.at).toLocaleDateString('ar-EG')}`,
      a.week ? `دخل آخر ٧ أيام ${a.week.income} ج.م، ومصروفات ${a.week.expenses} ج.م` : '',
      `دخل الشهر ${a.income} ج.م، مصروفات الشهر ${a.expenses} ج.م`,
      `على العملاء ${a.owesTotal} ج.م: ${a.owes.slice(0, 6).map((o) => `${o.name} ${o.remaining}`).join('، ')}`,
    ].filter(Boolean); })() : [],
    reviews: (store.data.reviews || []).filter((r) => r.at >= since).map((r) => `كريم راجع ${r.project || 'لوح'}: ${(r.result?.issues || []).length} ملاحظة`),
    moods: (store.data.moods || []).filter((m) => m.at >= since && m.result).map((m) => `سارة: ${m.req.space} (${m.result.concept})`),
  };
  send('char:busy', { charId: 'boussy', busy: true, label: 'بتكتب التقرير الأسبوعي' });
  try {
    const { text } = await brain.weeklyReport(info);
    const report = { date: `أسبوع ${key}`, week: key, weekly: true, text, at: Date.now() };
    store.data.reports = store.data.reports.filter((r) => !(r.weekly && r.week === key));
    store.data.reports.push(report);
    store.save();
    store.addActivity('boussy', 'التقرير الأسبوعي جاهز 🗓️');
    notify('🗓️ التقرير الأسبوعي من بوسي', 'تقرير الأسبوع جاهز، افتحه من البرنامج.', { telegram: false });
    if (store.data.telegram?.chatId) tg?.send(`🗓️ التقرير الأسبوعي\n\n${text}`);
    store.chat('boussy').push({ role: 'char', text: `🗓️ **التقرير الأسبوعي**\n\n${text}`, at: Date.now(), via: 'report' }); store.save();
    send('report:new', report);
    return report;
  } finally {
    send('char:busy', { charId: 'boussy', busy: false });
  }
}

// رسالة من تليجرام: بتروح لبوسي، إلا لو بدأت باسم حد من الفريق
// ===== كتالوج الموردين =====
const isSupCaption = (c) => /#مورد|#supplier/i.test(String(c || ''));
const supPublic = (s) => ({ ...s, images: (s.images || []).map((i) => ({ ...i, url: `file:///${i.file.replace(/\\/g, '/')}` })) });

// صورة بوست مورد → بوسي تقراها → كارت جديد أو تدمجه مع مورد موجود
async function supplierFromImage(p, caption = '', via = 'app') {
  send('char:busy', { charId: 'boussy', busy: true, label: 'بتقرا بوست مورد' });
  try {
    const info = await suppliers.extract(brain, p, caption);
    if (!info.isSupplier && !String(caption).replace(/#مورد/g, '').trim()) {
      const f = library.add(p, { category: 'other', note: caption || 'صورة مش لمورد' });
      send('library:changed', {});
      return `📷 الصورة دي مش باينة إنها لمورد، حطيتها في ملفات الشركة. لو هي لمورد ابعتها تاني واكتب معاها اسمه أو بيبيع إيه.`;
    }
    const { s, merged } = suppliers.upsert(info, p, { caption });
    send('suppliers:changed', {});
    store.addActivity('boussy', `${merged ? 'حدّثت' : 'ضافت'} المورد "${s.name}" في الكتالوج`);
    const lines = [
      `${merged ? '🔁 المورد ده عندنا، ضفت الصورة والبيانات الجديدة على كارته' : '📇 ضفت مورد جديد للكتالوج'}:`,
      `• ${s.name} — ${s.category}`,
      s.products?.length ? `• بيبيع: ${s.products.slice(0, 8).join('، ')}` : '',
      s.location ? `• المكان: ${s.location}` : '',
      s.phones?.length ? `• تليفون: ${s.phones.join(' / ')}` : '',
      info.question ? `\n❓ ${info.question}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  } catch (err) {
    return `معلش يا باشمهندس، ما قدرتش أقرا الصورة دي: ${friendlyError(err)}`;
  } finally {
    send('char:busy', { charId: 'boussy', busy: false });
  }
}

async function supplierSearchTelegram(q) {
  if (!q) return `ابعت "#مورد" وبعدها اللي بتدور عليه، زي: #مورد حد بيبيع معادن\nولو عايز تضيف مورد: ابعت صورة البوست واكتب في الكابشن #مورد\nعندنا دلوقتي ${suppliers.list().length} مورد.`;
  try {
    const r = await suppliers.search(brain, q);
    if (!r.results.length) return `🔎 ${r.note || 'مفيش مورد في الكتالوج مناسب للطلب ده.'}`;
    await tg.send(`🔎 أقرب موردين لـ «${q}»:${r.note ? `\n${r.note}` : ''}`);
    for (const [i, x] of r.results.entries()) {
      const s = x.s;
      const cap = [`${i + 1}. ${s.name} — ${s.category}${s.rating ? ` ${'★'.repeat(s.rating)}` : ''}`, `ليه: ${x.reason}`, s.phones?.length ? `📞 ${s.phones.join(' / ')}` : '', s.location ? `📍 ${s.location}` : '', s.links?.[0] || ''].filter(Boolean).join('\n');
      const img = (s.images || []).slice(-1)[0];
      if (img && fs.existsSync(img.file)) await tg.sendPhoto(img.file, cap);
      else await tg.send(cap);
    }
    return '';
  } catch (err) {
    return `معلش يا باشمهندس، ${friendlyError(err)}`;
  }
}

// ===== 📝 تقرير الموقع =====
const SITE_RE = /^\s*(?:#\s*موقع|\/site|تقرير\s+(?:ال)?موقع)(?=\s|[:،,.]|$)/;
async function writeSiteReport(r) {
  send('char:busy', { charId: 'kareem', busy: true, label: 'بيكتب تقرير الموقع' });
  try {
    await siteReports.write(brain, r);
    store.addActivity('kareem', `جهّز مسودة تقرير موقع ${projects.get(r.projectId).name}`);
    return { ok: true, report: r };
  } catch (err) {
    return { ok: false, error: friendlyError(err), report: r };
  } finally {
    send('char:busy', { charId: 'kareem', busy: false });
    send('projects:changed', { id: r.projectId });
  }
}
const siteAsk = () => {
  const names = projects.list().filter((p) => !p.done).map((p) => `- ${p.name}`);
  return names.length ? `مش عارف تقصد أنهي مشروع. اكتب #موقع وبعدها اسم المشروع زي ما هو:\n${names.join('\n')}` : 'مفيش مشاريع شغالة في البرنامج. افتح المشروع الأول من شاشة المشاريع.';
};
async function siteTelegram(text) {
  const body = text.replace(SITE_RE, '').replace(/^[\s:،,.]+/, '');
  const p = siteReports.match(body);
  if (!p) return siteAsk();
  if (body.trim().length <= p.name.length + 2) return `تمام، ${p.name}. ابعت #موقع واسم المشروع وبعدهم ملاحظاتك في نفس الرسالة.`;
  const r = await writeSiteReport(siteReports.addNotes(p.id, body, 'telegram'));
  if (!r.ok) return `ملاحظاتك على ${p.name} اتحفظت، بس ما اترتبتش دلوقتي: ${r.error}`;
  return `📝 مسودة تقرير موقع ${p.name}\n\n${siteReports.text(r.report)}\n\nراجعها واعتمدها من صفحة المشروع. ولو عايز تضيف حاجة ابعت #موقع تاني.`;
}
function sitePhoto(file, caption) {
  const cap = String(caption).replace(SITE_RE, '').replace(/^[\s:،,.]+/, '').trim();
  const p = siteReports.match(cap);
  if (!p) return siteAsk();
  projects.addPhotos(p.id, [file], cap === p.name ? '' : cap);
  send('projects:changed', { id: p.id });
  return `📷 الصورة دخلت مشروع ${p.name}`;
}
const isSitePhoto = (file, caption) => SITE_RE.test(String(caption || '')) && /\.(jpe?g|png|webp)$/i.test(file);
async function htmlToPdf(html, out) {
  const tmp = `${out}.html`;
  fs.writeFileSync(tmp, html, 'utf8');
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await w.loadFile(tmp);
    fs.writeFileSync(out, await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'none' }, preferCSSPageSize: true }));
  } finally { w.destroy(); fs.rm(tmp, { force: true }, () => {}); }
}
// صور الموبايل كبيرة: بنصغرها علشان الـ PDF ينفع يتبعت
function smallImage(file) {
  const { nativeImage } = require('electron');
  const im = nativeImage.createFromPath(file);
  if (im.isEmpty()) return require('url').pathToFileURL(file).href;
  return `data:image/jpeg;base64,${(im.getSize().width > 1000 ? im.resize({ width: 1000 }) : im).toJPEG(78).toString('base64')}`;
}

// ===== أوامر بوسي من الموبايل =====
async function statusText() {
  const h = await dog.run();
  const q = bg.state();
  const n = shift.pendingCount(store.data);
  const icon = { on: '🟢', warn: '🟡', err: '🔴', off: '⚪' };
  return [
    '🩺 حالة المكتب', ...h.items.map((x) => `${icon[x.light] || '⚪'} ${x.label}: ${x.text}`), '',
    q.current ? `⚙️ شغال دلوقتي: ${q.current}${q.waiting.length ? ` (و${q.waiting.length} مستني)` : ''}` : '⚙️ مفيش شغل تلقائي شغال دلوقتي',
    `🔋 شغل تلقائي على اشتراك Claude النهارده: ${autoToday().n}${autoMax() ? ` من ${autoMax()}` : ''}`,
    `✅ مستني موافقتك: ${n}${n ? '. ابعت /pending' : ''}`,
  ].join('\n');
}
async function pendingTelegram() {
  const sent = await approvals.scan({ resend: true });
  const tasks = shift.pendingTasks(store.data).slice(-10).map((t) => `- ${charName(t.charId)}: ${t.title}`);
  const asks = (store.data.collects || []).filter((c) => c.status === 'ask').length;
  return [sent ? `☝️ بعتلك ${sent} طلب بالزراير.` : 'مفيش رسايل ولا بوستات مستنية موافقتك 👌', tasks.length ? `📋 تاسكات مستنية مراجعتك في البرنامج:\n${tasks.join('\n')}` : '', asks ? `💰 ومحمود مستني رأيك في ${asks} تحصيل (من درجه في البرنامج).` : ''].filter(Boolean).join('\n\n');
}
function runTelegram(arg) {
  const [id0, ...more] = arg.trim().split(/\s+/);
  const list = workflows.list();
  const wf = id0 && (list.find((w) => w.id === id0 || w.id === `wf_${id0}`) || (/^\d+$/.test(id0) && list[id0 - 1]));
  if (!wf) return `اكتب /run ورقم الـ Workflow، ولو محتاج تفاصيل اكتبها بعده:\n${list.map((w, i) => `${i + 1}. ${w.name}`).join('\n')}\n\nمثال: /run ${list.findIndex((w) => w.id === 'wf_kiro_reel') + 1} ريل عن مطبخ صغير`;
  const text = more.join(' ').trim();
  const phone = (text.match(/\+?\d[\d\s-]{8,}\d/) || [''])[0];
  const input = !text ? {} : { idea: text, details: text, request: text, topic: text, focus: text, project: wf.id === 'wf_site_update' || wf.id === 'wf_kareem_cad_boq' ? text : '', ...(phone ? { phone, name: text.replace(phone, '').trim().split(/[،,\n]/)[0].slice(0, 60) } : {}) };
  if (wf.id === 'wf_site_update') delete input.details; // الملاحظات من تقارير الموقع المعتمدة
  workflows.enqueue(wf.id, input, 'telegram', { first: true }).then((r) => {
    if (r.skipped) return tg.send(`${wf.name}: مستني دوره في الطابور خلاص.`);
    if (!r.ok) return tg.send(`⚠️ ${wf.name} ما كملش: ${r.error}`);
    // دول بيبعتوا نتيجتهم بنفسهم
    return ['wf_morning_brief', 'wf_daily_harvest', 'wf_kiro_competitor_radar', 'wf_business_radar'].includes(wf.id) ? null : tg.send(`✅ ${wf.name}\n\n${String(r.run.summary || '').slice(0, 3000)}`);
  }).catch(() => {});
  return `⏳ تمام، ${bg.current && bg.current.key !== `wf:${wf.id}` ? 'هيبدأ أول ما اللي شغال يخلص' : 'بدأت'}: ${wf.name}`;
}

async function telegramText(text, forceId) {
  const t = text.replace(/^\/start\s*/, '').trim();
  const edited = await approvals.onText(forceId || 'boussy', t); // إسلام داس "عدّل" ومستنيين كلامه
  if (edited !== null) return edited;
  if (SITE_RE.test(t)) return siteTelegram(t);
  if (forceId) return charTelegram(forceId, t);
  const sq = t.match(/^(?:#مورد|\/مورد|\/supplier|مورد:)\s*(.*)$/s);
  if (sq) return supplierSearchTelegram(sq[1].trim());
  if (/^\/(help|مساعدة)/.test(t)) return 'اكتبلي أي حاجة وأنا أرد. ولو عايز حد معين ابدأ باسمه: كيرو، مهرة، كريم، محمود، سارة...\n/status حالة البرنامج واللي مستنيك\n/pending ابعتلي اللي مستني موافقتي تاني\n/run شغّل Workflow (من غير حاجة بعدها هبعتلك القايمة)\n/report حصاد النهارده\n/projects تنبيهات المشاريع';
  if (/^\/status/.test(t)) return statusText();
  if (/^\/pending/.test(t)) return pendingTelegram();
  if (/^\/run/.test(t)) return runTelegram(t.replace(/^\/run\S*\s*/, ''));
  if (/^\/report/.test(t)) { await makeDailyReport(); return ''; }
  if (/^\/projects/.test(t)) { const f = projects.allFlags(); return f.length ? f.map((x) => `⚠️ ${x.project}: ${x.text}`).join('\n') : 'كل المشاريع ماشية تمام 👌'; }
  const who = CHARACTERS.find((c) => t.startsWith(c.name) || t.toLowerCase().startsWith(String(c.nameEn || '').toLowerCase() + ' ')) || CHARACTERS.find((c) => c.id === 'boussy');
  const msg = who.id === 'boussy' ? t : t.slice(t.startsWith(who.name) ? who.name.length : who.nameEn.length).replace(/^[\s،,:]+/, '') || t;
  const log = store.chat(who.id);
  log.push({ role: 'islam', text: `📱 ${msg}`, at: Date.now(), via: 'telegram' });
  store.save();
  send('char:busy', { charId: who.id, busy: true, label: 'بيرد على تليجرام' });
  const free = locks.hold(who.id);
  try {
    const { text: reply } = await brain.chat(who.id, msg, []);
    log.push({ role: 'char', text: reply, at: Date.now(), via: 'telegram' });
    store.save();
    return who.id === 'boussy' ? reply : `${who.name}: ${reply}`;
  } catch (err) {
    return `معلش يا باشمهندس، ${friendlyError(err)}`;
  } finally {
    free();
    send('char:busy', { charId: who.id, busy: false });
  }
}

// بوت الموظف نفسه: كل حاجة بتروحله هو على طول
async function charTelegram(id, msg) {
  if (!msg) return '';
  const who = CHARACTERS.find((c) => c.id === id);
  const log = store.chat(id);
  log.push({ role: 'islam', text: `📱 ${msg}`, at: Date.now(), via: 'telegram' });
  store.save();
  send('char:busy', { charId: id, busy: true, label: 'بيرد على تليجرام' });
  const free = locks.hold(id);
  try {
    const { text: reply } = await brain.chat(id, msg, []);
    log.push({ role: 'char', text: reply, at: Date.now(), via: 'telegram' });
    store.save();
    return reply;
  } catch (err) {
    return `معلش يا باشمهندس، ${friendlyError(err)}`;
  } finally {
    free();
    send('char:busy', { charId: id, busy: false });
    if (who) store.addActivity(id, 'رد على إسلام في تليجرام');
  }
}

// الشغل المجدول: ما يشتغلش مرتين في نفس الوقت، ولو فشل يستنى نص ساعة قبل ما يحاول تاني
// (من غير كده كان ممكن يفتح Claude كل دقيقة ويتقّل الجهاز)
const jobs = {};
function runJob(name, fn) {
  if (bg.has(name)) return Promise.resolve(null);
  const j = jobs[name] || (jobs[name] = { busy: false, retryAt: 0 });
  if (j.busy || Date.now() < j.retryAt) return Promise.resolve(null);
  j.busy = true;
  return Promise.resolve().then(fn)
    .then((r) => { if (r?.skipped) j.retryAt = Date.now() + 30 * 60 * 1000; return r; })
    .catch((err) => { j.retryAt = Date.now() + 30 * 60 * 1000; throw err; })
    .finally(() => { j.busy = false; });
}

// ===== كالندر الشركة =====
const EV_KIND = { meeting: '🪑 اجتماع', visit: '📍 معاينة', deadline: '⏰ تسليم', call: '📞 مكالمة', post: '📣 نشر', other: '📌' };
function addEvent({ title, at, kind, members, notes, by, status, meetingKind }) {
  const d = new Date(at);
  if (!title || isNaN(d)) throw new Error('لازم عنوان وميعاد صح (تاريخ ووقت).');
  const ev = { id: `ev${Date.now()}${Math.random().toString(36).slice(2, 5)}`, title: String(title).slice(0, 140), at: d.getTime(), kind: EV_KIND[kind] ? kind : 'other', members: (members || []).filter((x) => CHARACTERS.some((c) => c.id === x)), notes: String(notes || '').slice(0, 1500), by: by || 'islam', status: status || 'ok', meetingKind: meetingKind === 'one' ? 'one' : 'team', created: Date.now() };
  (store.data.events || (store.data.events = [])).push(ev);
  store.data.events.sort((a, b) => a.at - b.at);
  store.save();
  send('events:changed', ev);
  return ev;
}
function eventsText(from, to) {
  return (store.data.events || []).filter((e) => e.at >= from && e.at < to && e.status !== 'rejected')
    .map((e) => `- ${new Date(e.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: ${EV_KIND[e.kind]} ${e.title}${e.members.length ? ` (${e.members.map(charName).join('، ')})` : ''}${e.status === 'proposed' ? ' [مقترح، مستني موافقة إسلام]' : ''} [id=${e.id}]`).join('\n');
}
// التاسكات في الكالندر للموظفين (calendar_list)
function tasksCalText(from, to) {
  const L = [];
  for (const t of store.data.tasks) {
    if (isTemplate(t)) { if (['scheduled', 'proposed'].includes(t.status) && !t.paused) L.push(`- 🔁 ${charName(t.charId)}: ${t.title} — ${recur.label(t.recurrence)}${t.status === 'proposed' ? ' [مقترح]' : ''} [id=${t.id}]`); continue; }
    if (t.dueAt && t.dueAt >= from && t.dueAt < to && t.status !== 'approved') L.push(`- ⏰ ${new Date(t.dueAt).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: ${charName(t.charId)}: ${t.title} (${{ running: 'شغال', review: 'مستني مراجعة إسلام', queued: 'بالليل', error: 'اتعطل' }[t.status] || t.status}) [id=${t.id}]`);
  }
  return L.join('\n');
}
function checkEventReminders() {
  const now = Date.now();
  for (const e of store.data.events || []) {
    if (e.status !== 'ok') continue;
    if (!e.r30 && e.at - now <= 30 * 60 * 1000 && e.at > now) {
      e.r30 = true; store.save();
      notify(`بعد نص ساعة: ${EV_KIND[e.kind]} ${e.title}`, new Date(e.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }), { onlyIfAway: false });
      store.addActivity('simo', `فكّر إسلام: ${e.title} بعد نص ساعة`);
      send('event:due', { ev: e, soon: true });
    }
    if (!e.r0 && e.at <= now && now - e.at < 15 * 60 * 1000) {
      e.r0 = true; store.save();
      notify(`دلوقتي: ${EV_KIND[e.kind]} ${e.title}`, e.kind === 'meeting' ? 'الفريق مستنيك في أوضة الاجتماعات 🪑' : '', { onlyIfAway: false });
      send('event:due', { ev: e, soon: false });
    }
  }
}

// ===== كيرو: استراتيجية أول كل شهر (بوست كل يوم بقى جزء من رادار 9:30 في workflows.js) =====
function monthlyPlan(now) {
  const st = store.data.settings;
  const kiro = CHARACTERS.find((c) => c.id === 'kiro');
  if (!kiro?.real) return;
  store.data.auto = store.data.auto || {};
  const today = store.today();
  const month = today.slice(0, 7);
  if (st.monthlyPlan !== false && now.getDate() <= 5 && now.getDay() !== 5 && store.data.auto.plan !== month) {
    store.data.auto.plan = month; store.save();
    const name = now.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
    newTask({ charId: 'kiro', by: 'boussy', from: 'schedule', files: [], title: `استراتيجية ماركتينج ${name}`, details: [
      `اعمل استراتيجية الماركتينج لشهر ${name}: الهدف، الجمهور، ٣-٤ محاور محتوى (Content pillars)، عدد البوستات والريلز في الأسبوع، أهم المناسبات في الشهر وإزاي نربطها بشغل ابتكار، وخطة أول أسبوعين بالتاريخ.`,
      'خليها عملية ومختصرة. لما إسلام يوافق، اكتب الملخص في دفتر الشركة تحت "قرارات الشركة" علشان المحتوى اليومي يمشي عليها.',
    ].join('\n') });
  }
}

// ===== مهرة: دليل الأسلوب والفولو اب =====
const toneOf = (id) => (store.data.waTone || {})[id] || (id === 'mohra' ? TONE_DEFAULT : '');
function addFollowup({ charId, chat, phone, when, text, why, auto }) {
  const d = new Date(when);
  if (!String(text || '').trim() || (!chat && !phone) || isNaN(d)) throw new Error('لازم chat أو phone، وميعاد صح (ISO)، ونص الرسالة.');
  const f = { id: `fu${Date.now()}${Math.random().toString(36).slice(2, 5)}`, charId: charId || 'mohra', chat: String(chat || '').trim(), phone: String(phone || '').trim(), when: d.getTime(), text: String(text).trim().slice(0, 4000), why: String(why || '').slice(0, 300), status: 'scheduled', at: Date.now(), ...(auto ? { auto: true } : {}) };
  (store.data.followups || (store.data.followups = [])).push(f);
  store.save();
  send('followups:changed', {});
  return f;
}
// extra: { auto مسودة تلقائية, runId الـ Workflow اللي عملها, leadId, leadFollow نص المتابعة بعد يومين }
function queueOutbox({ charId, chat, phone, text, why, followupId, collectId, files, ...extra }) {
  const list = store.data.outbox || (store.data.outbox = []);
  // العميل بعت تاني قبل ما إسلام يوافق: المسودة القديمة ما بقتش مناسبة
  if (extra.auto && chat) for (const old of list) if (old.status === 'pending' && old.auto && old.chat === chat) rejectOutbox(old, 'اتبدلت بمسودة أحدث');
  const o = { id: `wa${Date.now()}${Math.random().toString(36).slice(2, 5)}`, charId, chat: String(chat || ''), phone: String(phone || ''), text: String(text).slice(0, 4000), why: String(why || ''), status: 'pending', at: Date.now(), followupId, collectId, ...(files?.length ? { files } : {}), ...extra };
  list.push(o);
  store.save();
  send('outbox:changed', o);
  return o;
}
// موافقة إسلام (من لوحة الشغل أو زرار تليجرام) بتعدي من هنا
async function approveOutbox(o, text) {
  if (!o || !['pending', 'error', 'scheduled'].includes(o.status)) return { ok: false, error: o?.status === 'sending' ? 'بتتبعت دلوقتي.' : 'الرسالة دي مش موجودة أو اتقرر فيها.' };
  if (text) { learn.edit(o.charId, o.id, `رسالة واتساب${o.why ? ` (${o.why})` : ''}`, o.text, text); o.text = String(text); }
  // رسالة ليها معاد: الموافقة بتجدولها، وتتبعت لوحدها في المعاد
  if (o.sendAt && o.sendAt > Date.now() + 60000) { o.status = 'scheduled'; o.error = ''; store.save(); send('outbox:changed', o); return { ok: true, scheduled: o.sendAt }; }
  return sendOutbox(o);
}
function rejectOutbox(o, note = '') {
  if (!o || ['sent', 'sending', 'rejected'].includes(o.status)) return;
  o.status = 'rejected'; o.note = note;
  const fu = o.followupId && (store.data.followups || []).find((f) => f.id === o.followupId);
  if (fu) { fu.status = 'skipped'; send('followups:changed', {}); }
  if (o.runId) workflows.resolveApproval(o.runId, note || 'إسلام لغى الرسالة');
  store.save(); send('outbox:changed', o);
}
// العميل رد: أي متابعة تلقائية ليه (متجدولة أو مستنية موافقة) ما بقاش ليها لازمة
function clientReplied(chat) {
  const L = (store.data.followups || []).filter((f) => f.auto && f.chat === chat && ['scheduled', 'queued'].includes(f.status));
  for (const f of L) { rejectOutbox((store.data.outbox || []).find((o) => o.id === f.outboxId && o.status === 'pending'), 'العميل رد'); f.status = 'skipped'; }
  if (L.length) { store.save(); send('followups:changed', {}); }
}
// ===== أسبوع مهرة: جروبات العملاء وجدول كل جروب =====
const WG_TYPES = { msg: '💬 رسالة', photo: '📷 صورة', report: '📊 تقرير', followup: '🔁 فولو اب', payment: '💰 دفعة', visit: '📅 معاد' };
const dayStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atTime = (date, hhmm) => { const [h, m] = String(hhmm || '11:00').split(':').map(Number); const d = new Date(date); d.setHours(h || 11, m || 0, 0, 0); return d.getTime(); };
function wgList() { return store.data.waGroups || (store.data.waGroups = []); }
// بنود النهارده لجروب: بنود اليوم في الجدول + "لازم تتبعت النهارده" + تذكير الدفعات (قبلها بيوم ويومها)
function wgTodayItems(g, date = new Date()) {
  const wd = date.getDay();
  const items = (g.days?.[wd] || []).map((it) => ({ ...it }));
  const must = String(g.must?.[wd] || '').trim();
  if (must) items.unshift({ id: `must-${wd}`, type: 'msg', time: '10:00', idea: must, must: true });
  const today = dayStr(date); const tmr = dayStr(new Date(date.getTime() + 864e5));
  for (const p of g.payments || []) {
    if (p.done) continue;
    if (p.date === tmr) items.push({ id: `pay-${p.id}-b`, type: 'payment', time: '12:00', idea: `تذكير لطيف إن الدفعة ${p.note ? `(${p.note}) ` : ''}بمبلغ ${p.amount} جنيه معادها بكرة ${p.date}` });
    if (p.date === today) items.push({ id: `pay-${p.id}-d`, type: 'payment', time: '11:00', idea: `تذكير لطيف إن النهارده معاد الدفعة ${p.note ? `(${p.note}) ` : ''}بمبلغ ${p.amount} جنيه` });
  }
  return items.sort((a, b) => String(a.time).localeCompare(String(b.time)));
}
async function wgPrepare(g, { date = new Date(), force = false } = {}) {
  const today = dayStr(date);
  if (!force && g.lastPrep === today) return { ok: true, skipped: true, count: 0 };
  const items = wgTodayItems(g, date);
  if (!items.length) { g.lastPrep = today; store.save(); return { ok: true, count: 0 }; }
  const p = g.projectId ? projects.get(g.projectId) : null;
  const plan = (p?.plan || []).map((x) => `- ${x.title || x.text || ''}: ${x.status || ''}${x.due ? ` (${x.due})` : ''}`).join('\n');
  const recent = (store.data.outbox || []).filter((o) => o.groupId === g.id && o.status === 'sent').slice(-5).map((o) => `- ${new Date(o.sentAt || o.at).toLocaleDateString('ar-EG')}: ${o.text.slice(0, 200)}`).join('\n');
  const prompt = [
    `إنتي بتكلمي جروب واتساب العميل "${g.chat}"${p ? ` (مشروع ${p.name}${p.client ? `، العميل ${p.client}` : ''})` : ''}.`,
    p ? `حالة المشروع:\nالمرحلة: ${p.stage || ''}\n${plan || '(مفيش خطة مكتوبة)'}${p.notes ? `\nملاحظات: ${p.notes}` : ''}` : '',
    recent ? `آخر رسايل اتبعتت للجروب ده (ما تكرريهاش):\n${recent}` : '',
    g.note ? `ملاحظات إسلام عن الجروب ده: ${g.note}` : '',
    '', '## المطلوب تبعتيه النهارده (من جدول إسلام):',
    ...items.map((it) => `- [${it.id}] ${WG_TYPES[it.type] || it.type} الساعة ${it.time}${it.must ? ' (لازم تتبعت النهارده)' : ''}: ${it.idea || ''}${it.type === 'photo' ? ` (هيتبعت معاها ${(it.files || []).length} صورة، اكتبي الكلام اللي تحتها)` : ''}${it.type === 'report' ? ' (اكتبي تقرير قصير من حالة المشروع: اتعمل إيه والخطوة الجاية)' : ''}`),
    '', '## أسلوبك في الواتساب', toneOf('mohra'),
    '', 'اكتبي رسالة جاهزة لكل بند بنفس الـ id. جروب فيه العميل، فالكلام محترم وقصير. ما تكتبيش أسعار أو مواعيد أو مبالغ غير اللي مكتوبة فوق بالظبط. لو بندين ينفع يتجمعوا في رسالة واحدة سيبيهم منفصلين برضه.',
  ].filter(Boolean).join('\n');
  const r = await brain.fastStructured('mohra', prompt, { type: 'object', properties: { messages: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'] } } }, required: ['messages'] }, { timeoutMs: 5 * 60 * 1000 });
  let n = 0;
  for (const it of items) {
    const m = (r.messages || []).find((x) => x.id === it.id);
    if (!m || !String(m.text || '').trim()) continue;
    // تذكير الدفعات شغل محمود، بتوقيعه
    const o = queueOutbox({ charId: it.type === 'payment' ? 'mahmoud' : 'mohra', chat: g.chat, text: m.text.trim(), why: `🗓️ جدول ${g.chat}: ${WG_TYPES[it.type] || ''} ${it.time}${it.must ? ' · لازم النهارده' : ''}` });
    o.groupId = g.id; o.itemId = it.id; o.sendAt = atTime(date, it.time);
    if (it.type === 'photo') o.files = (it.files || []).filter((f) => fs.existsSync(f));
    if (it.auto && !it.must) o.status = 'scheduled';
    n++;
  }
  if (g.must?.[date.getDay()]) g.must[date.getDay()] = '';
  g.lastPrep = today;
  store.save();
  send('outbox:changed', {});
  if (n) store.addActivity('mohra', `جهّزت ${n} رسالة لجروب ${g.chat} النهارده`);
  return { ok: true, count: n };
}
async function wgMorning() {
  const gs = wgList().filter((g) => g.active !== false);
  let total = 0;
  for (const g of gs) { try { total += (await wgPrepare(g)).count; } catch (err) { store.addActivity('mohra', `ما قدرتش أجهّز رسايل ${g.chat}: ${friendlyError(err)}`); } }
  if (total) notify('🗓️ مهرة جهّزت رسايل النهارده', `${total} رسالة للجروبات مستنية موافقتك، وكل واحدة هتتبعت في معادها.`, { telegram: false });
}
// كل الموظفين بيبعتوا من نفس الرقم، فكل رسالة بتبدأ بإيموجي واسم اللي بعتها
const WA_SIGN_DEFAULT = { mohra: '👩‍💼 مهرة | ابتكار', kiro: '🎨 كيرو | ابتكار', boussy: '👑 بوسي | ابتكار', mahmoud: '💼 محمود | حسابات ابتكار', kareem: '👷‍♂️ م. كريم | ابتكار', mo: '🤝 مو | مبيعات ابتكار', sarah: '🎨 م. سارة | ابتكار' };
function waSign(charId) {
  const s = store.data.settings;
  if (s.waSignOn === false) return '';
  return String((s.waSigns || {})[charId] ?? WA_SIGN_DEFAULT[charId] ?? '').trim();
}
function signed(charId, text) {
  const sg = waSign(charId);
  const t = String(text || '').trim();
  return sg && !t.startsWith(sg) ? `${sg}\n${t}` : t;
}
// الإرسال الفعلي لأي رسالة في الـ outbox (نص أو صور)
async function sendOutbox(o) {
  o.status = 'sending'; send('outbox:changed', o);
  o.text = signed(o.charId, o.text);
  try {
    if (o.files?.length) await wa.sendImages({ chat: o.chat, files: o.files, caption: o.text });
    else await wa.send({ chat: o.chat, phone: o.phone, text: o.text });
    o.status = 'sent'; o.sentAt = Date.now(); o.error = '';
    const fu = o.followupId && (store.data.followups || []).find((f) => f.id === o.followupId);
    if (fu) { fu.status = 'sent'; fu.text = o.text; send('followups:changed', {}); }
    if (o.itemId?.startsWith('pay-') && o.itemId.endsWith('-d')) { const g = wgList().find((x) => x.id === o.groupId); const pid = o.itemId.slice(4, -2); const pp = g?.payments?.find((x) => x.id === pid); if (pp) pp.reminded = true; }
    store.addActivity(o.charId, `بعت رسالة واتساب لـ ${o.chat || o.phone} ✅`);
    const lead = (o.leadId && leads.get(o.leadId)) || leads.find({ phone: o.phone, chat: o.chat });
    if (lead) { leads.contacted(lead.id); send('leads:changed', {}); }
    if (o.leadFollow) addFollowup({ charId: o.charId, chat: o.chat, phone: o.phone, when: Date.now() + 48 * 3600e3, text: o.leadFollow, why: 'ما ردش من يومين', auto: true });
    if (o.runId) workflows.resolveApproval(o.runId, 'إسلام وافق والرسالة اتبعتت');
  } catch (err) { o.status = 'error'; o.error = err.message; }
  store.save(); send('outbox:changed', o);
  return { ok: o.status === 'sent', error: o.error };
}
let outboxBusy = false;
function checkScheduledOutbox() {
  if (outboxBusy) return;
  const o = (store.data.outbox || []).find((x) => x.status === 'scheduled' && (x.sendAt || 0) <= Date.now());
  if (!o) return;
  outboxBusy = true;
  sendOutbox(o).then((r) => { if (!r.ok) notify('⚠️ رسالة مجدولة ما اتبعتتش', `لـ ${o.chat || o.phone}: ${r.error}. هتلاقيها في لوحة الشغل.`); }).finally(() => { outboxBusy = false; });
}
// ملخص الخميس: اتبعت إيه لكل جروب، ومين ما ردّش من بعد آخر رسالة لينا
async function wgWeekly() {
  const gs = wgList().filter((g) => g.active !== false);
  if (!gs.length) return null;
  const since = Date.now() - 6 * 864e5;
  const lines = [];
  for (const g of gs) {
    const sent = (store.data.outbox || []).filter((o) => o.groupId === g.id && o.status === 'sent' && (o.sentAt || 0) > since);
    let reply = '';
    try {
      const r = await wa.read(g.chat, 20);
      const msgs = r.messages || [];
      const lastOurs = msgs.map((m) => m.from).lastIndexOf('إحنا');
      reply = lastOurs === -1 ? '' : msgs.slice(lastOurs + 1).some((m) => m.from !== 'إحنا') ? 'ردّوا ✅' : 'ما ردّوش على آخر رسالة ⏳';
    } catch { reply = '(ما قدرتش أقرا الجروب)'; }
    lines.push(`• ${g.chat}: اتبعت ${sent.length} رسالة${reply ? ` · ${reply}` : ''}`);
  }
  const text = `ملخص أسبوع جروبات العملاء 🗓️\n${lines.join('\n')}\n\nلو فيه جروب ما ردّش أقدر أجهّز فولو اب، قولّي بس.`;
  postToGroup('mohra', text);
  notify('🗓️ مهرة: ملخص الأسبوع', lines.slice(0, 3).join('\n'));
  return text;
}

function queueFollowup(f) {
  const o = queueOutbox({ charId: f.charId, chat: f.chat, phone: f.phone, text: f.text, why: `🔁 فولو اب${f.why ? `: ${f.why}` : ''}`, followupId: f.id });
  f.status = 'queued'; f.outboxId = o.id; store.save();
  send('followups:changed', {});
  return o;
}
function checkFollowups() {
  const now = Date.now();
  const due = (store.data.followups || []).filter((f) => f.status === 'scheduled' && f.when <= now);
  for (const f of due) queueFollowup(f);
  if (due.length) notify(`🔁 ${charName(due[0].charId)}: فولو اب جاهز`, `${due.length} رسالة متابعة مستنية موافقتك على لوحة الشغل`, { telegram: false });
}

// ===== محمود: المتأخرات والرصيد السالب =====
const COLLECT_MSG = (c) => [
  `أهلًا يا ${c.client ? (/^(م\.|م |مهندس|د\.|دكتور|أستاذ|استاذ|مدام|حاج)/.test(c.client) ? c.client : `أستاذ ${c.client}`) : 'فندم'} 🤍`,
  'معاك محمود من ابتكار للتصميم والتشطيب.',
  `حبيت أفكّر حضرتك بالمبلغ المتبقي${c.name ? ` في مشروع ${c.name}` : ''}: ${Math.round(c.amount).toLocaleString('en-US')} جنيه${c.due ? ` (كان ميعاده ${c.due})` : ''}.`,
  'لو حضرتك محتاج كشف الحساب أبعتهولك، ولو فيه أي حاجة محتاجة توضيح أنا موجود.',
  'شكرًا لحضرتك 🙏',
].join('\n');
// بتتنادى من فحص ١ الضهر (silent) أو من زرار محمود
function checkCollections({ silent = false } = {}) {
  const s = accounts.summary;
  if (!s) return { ok: false, error: 'لسه ما سحبناش أرقام من التطبيق. افتح محمود › حسابات التطبيق واسحبها.' };
  const today = new Date().toISOString().slice(0, 10);
  const list = store.data.collects || (store.data.collects = []);
  const recent = (key) => list.find((c) => c.key === key && (c.status === 'ask' || Date.now() - c.at < (c.status === 'skipped' ? 14 : 7) * 864e5));
  const found = [];
  for (const p of s.owes || []) {
    if (p.remaining <= 0) continue;
    found.push({ key: `p:${p.name}`, name: p.name, client: p.client, phone: p.phone || '', amount: p.remaining, reason: `رصيد سالب: العقد ${Math.round(p.contract).toLocaleString('en-US')}، دفع ${Math.round(p.paid).toLocaleString('en-US')}` });
  }
  for (const r of s.reminders || []) {
    if (!r.due || r.due >= today || /pay|out|علينا|مورد|supplier/i.test(String(r.type || ''))) continue;
    found.push({ key: `r:${r.person}:${r.due}`, name: r.note || '', client: r.person, phone: r.phone || '', amount: r.amount, due: r.due, reason: `دفعة متأخرة من ${r.due}${r.note ? ` (${r.note})` : ''}` });
  }
  const added = [];
  for (const f of found) {
    if (recent(f.key)) continue;
    const c = { id: `col${Date.now()}${Math.random().toString(36).slice(2, 5)}`, ...f, status: 'ask', at: Date.now() };
    list.push(c); added.push(c);
  }
  store.save();
  if (added.length) {
    store.addActivity('mahmoud', `راجع الحسابات: ${added.length} عميل عليهم فلوس، ومستني رأيك قبل ما يكلمهم`);
    if (!silent) notify('💰 محمود: فيه فلوس متأخرة', `${added.map((c) => c.client || c.name).slice(0, 3).join('، ')}${added.length > 3 ? '...' : ''}. أبعتلهم تذكير؟`);
    send('collects:changed', {});
  }
  return { ok: true, added: added.length, open: list.filter((c) => c.status === 'ask').length };
}

// ملاحظات وصور آخر أسبوع لمشروع: من تقارير الموقع اللي إسلام اعتمدها بس، والشات من جروب العميل المربوط بيه
function siteInfo(name) {
  const p = projects.find(name) || projects.list().find((x) => shift.sameName(x.name, name));
  if (!p) return {};
  const rs = siteReports.list(p.id).filter((r) => r.status === 'approved' && Date.now() - r.at < 7 * 864e5).slice(0, 6);
  return { notes: rs.map((r) => `${r.date}:\n${siteReports.text(r)}`).join('\n\n'), files: [...new Set(rs.flatMap((r) => siteReports.photos(r).map((x) => x.path)))].slice(0, 5), chat: wgList().find((g) => g.projectId === p.id)?.chat || '' };
}
// حصر الأوتوكاد ← حسبة جديدة في حاسبة المشروع (المساحة والارتفاع، والباقي إسلام بيكمله). مش بتتحسب ميزانية (takeoff)
async function boqSync(project, d) {
  const op = projects.find(project) || projects.list().find((x) => shift.sameName(x.name, project));
  const bp = op ? boq.forOffice(op, true) : boq.newProject(project);
  const seed = d.calculatorSeed.paint;
  const tpl = (await boqCompute({})).data;
  const r = await boqCompute(deepMerge(tpl, { paint: { ...(tpl.paint || {}), ...seed } }));
  const c = boq.newCalc(bp.id, `حصر الأوتوكاد ${shift.dayKey(new Date())}`, { data: r.data, by: 'كريم' });
  c.takeoff = true; c.total = r.total;
  store.save();
  return `اتعملت حسبة "${c.name}" في حاسبة ${bp.name} بمساحة ${seed.area} م² وارتفاع ${seed.h} م. راجع باقي الخانات قبل ما تعتمد إجماليها.`;
}

let awakeId = null;
function keepAwake() {
  try { if (awakeId === null || !powerSaveBlocker.isStarted(awakeId)) awakeId = powerSaveBlocker.start('prevent-app-suspension'); } catch { /* ignore */ }
}

// ===== الوردية التلقائية: زراير الموافقة + مراقب الواتساب + مراقب الصحة =====
const botOk = (b) => { const st = b?.state(); return !!(st?.hasToken && st.paired && st.status === 'on'); };
const waBusy = () => wsKind === 'wa' && !!win && !win.isDestroyed() && win.isFocused(); // إسلام فاتح الواتساب دلوقتي
const SOCIAL_NAME = { post: 'بوست', story: 'ستوري', reel: 'ريلز' };
function knownClient(chat) {
  const g = wgList().find((x) => x.chat === chat);
  if (g) return projects.get(g.projectId)?.name || g.chat;
  const { phoneKey } = require('./src/leads');
  const k = phoneKey(chat);
  const p = projects.list().find((x) => !x.done && ((k.length >= 10 && phoneKey(x.phone) === k) || (x.client && norm(x.client) === norm(chat))));
  return p ? p.name : '';
}
function setupAutopilot() {
  approvals = new TgApprovals({
    store,
    pick: (id) => (tgBots[id] && botOk(tgBots[id]) ? { id, bot: tgBots[id] } : botOk(tg) ? { id: 'boussy', bot: tg } : null),
    botOf: tgOf,
    items: (kind) => (kind === 'wa' ? store.data.outbox || [] : social.list),
    text: (kind, x) => String((kind === 'wa' ? x.text : x.caption) || ''),
    head: (kind, x) => (kind === 'wa'
      ? [`💬 ${charName(x.charId)} ← ${x.chat || x.phone}`, x.why, x.files?.length ? `📎 معاها ${x.files.length} صورة` : '', x.sendAt > Date.now() ? `🕒 معادها ${new Date(x.sendAt).toLocaleString('ar-EG', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}` : '']
      : [`📣 كيرو: ${SOCIAL_NAME[x.kind] || 'بوست'} لإنستجرام${x.note ? ` · ${x.note.slice(0, 80)}` : ''}`, x.hashtags?.length ? x.hashtags.join(' ') : '']).filter(Boolean).join('\n'),
    photos: (kind, x) => (kind === 'wa' ? x.files || [] : x.media || []).filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && fs.existsSync(f)),
    approve: async (kind, x) => {
      if (kind === 'wa') return approveOutbox(x);
      social.update(x.id, { status: 'approved' }); send('social:changed', {});
      return { ok: true };
    },
    reject: (kind, x) => { if (kind === 'wa') rejectOutbox(x); else { social.update(x.id, { status: 'rejected' }); send('social:changed', {}); } },
    rewrite: async (kind, x, note) => {
      const who = kind === 'wa' ? x.charId : 'kiro';
      const r = await brain.fastStructured(who, [
        kind === 'wa' ? `دي رسالة واتساب كتبتها لـ ${x.chat || x.phone}، وإسلام عايز يعدلها قبل ما تتبعت.` : 'ده كابشن كتبته لإنستجرام، وإسلام عايز يعدله.',
        `النص الحالي:\n${kind === 'wa' ? x.text : x.caption}`, `تعديل إسلام:\n${note}`,
        kind === 'wa' ? `## أسلوبك في الواتساب\n${toneOf(who) || toneOf('mohra')}` : '',
        'لو كلام إسلام تعليمات، نفذها وسيب الباقي زي ما هو. لو كتب النص الجديد كامل بنفسه، خده زي ما هو بالظبط. رجّع النص النهائي بس، من غير توقيع ولا ملاحظات.',
      ].filter(Boolean).join('\n\n'), { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, { timeoutMs: 2 * 60 * 1000 });
      return r.text;
    },
    setText: (kind, x, text) => {
      if (kind === 'wa') { learn.edit(x.charId, x.id, 'رسالة واتساب', x.text, text); x.text = text; store.save(); send('outbox:changed', x); } else { learn.edit('kiro', x.id, 'كابشن لإنستجرام', x.caption, text); social.update(x.id, { caption: text }); send('social:changed', {}); }
    },
    onClosed: (kind, x) => { if (kind === 'so' && x.runId) workflows.resolveApproval(x.runId, x.status === 'rejected' ? 'إسلام لغاه' : 'إسلام اعتمده'); },
  });

  waWatcher = new WaWatcher({
    store, wa, isBusy: waBusy,
    log: (t) => store.addActivity('mohra', t),
    onIncoming: clientReplied,
    onMessage: async ({ chat, messages }) => {
      const day = shift.dayKey(new Date());
      const w = store.data.waWatch;
      if (w.today?.day !== day) w.today = { day, read: 0 };
      w.today.read++;
      const r = await workflows.enqueue('wf_lead_intake', { chat, messages, knownClient: knownClient(chat) }, 'whatsapp', { key: chat });
      if (!r.ok) throw new Error(r.error || (r.skipped === 'limit' ? 'وصلنا لحد الشغل التلقائي النهارده' : 'في الطابور'));
    },
  });

  const H = (light, text, alert = '', manual = false) => ({ light, text, alert, manual });
  dog = new Watchdog({
    before: keepAwake,
    onState: (st) => send('watchdog:state', st),
    alert: async (text) => {
      notify('🩺 محتاج منك حاجة', text, { telegram: false });
      await tgFrom('boussy', `🩺 ${text}`).catch(() => {});
    },
    checks: {
      wa: {
        label: 'واتساب',
        check: async () => {
          if (!store.data.settings.waOn) return H('off', 'لسه ما اتفتحش من البرنامج');
          const { state } = await wa.stateQuick();
          if (state === 'ready') return H('on', 'متوصل');
          if (state === 'qr') return H('err', 'خرج من الحساب ومحتاج سكان', 'واتساب الشركة خرج ومحتاج تعمل سكان للـ QR من موبايلك (زرار واتساب في البرنامج). مفيش رسايل هتتبعت لحد ما يتوصل.', true);
          if (state === 'loading') return H('warn', 'بيحمّل', 'واتساب واقف على التحميل، وعملتله إعادة فتح وما نفعش. بص عليه من البرنامج.');
          return H('err', state === 'off' ? 'مقفول' : 'الصفحة مش بترد', 'واتساب مش بيرد، وعملتله إعادة فتح وما نفعش. بص عليه من البرنامج.');
        },
        heal: () => { if (waBusy()) return; if (wa.win) wa.page.reload(); else wa.ensure(false); },
      },
      ...Object.fromEntries(['boussy', ...TG_BOTS].map((id) => [`tg_${id}`, {
        label: `تليجرام ${charName(id)}`,
        check: () => {
          const st = tgOf(id).state();
          if (!st.hasToken) return H('off', 'مش متركب');
          if (st.status === 'on' && Date.now() - (st.lastPollAt || 0) < 4 * 60 * 1000) return st.paired ? H('on', `@${st.bot}`) : H('off', `@${st.bot} مستني الربط`);
          return H('err', st.error || 'واقف', `بوت تليجرام ${charName(id)} واقف${st.error ? ` (${st.error})` : ''}. راجع التوكن في الإعدادات.`);
        },
        heal: () => tgOf(id).restart(),
      }])),
      gemini: {
        label: 'Gemini',
        check: async () => {
          let key;
          try { key = geminiGuard(); } catch (e) { return e.code === 'CAP' ? H('warn', 'وصل لحد الصرف اليومي، والشغل الخفيف ماشي على Claude') : H('off', 'من غير مفتاح، والشغل الخفيف ماشي على Claude'); }
          const r = await gApi.ping({ key, model: gModel('stt') });
          if (r.ok) return H('on', 'شغال');
          return [400, 401, 403, 404].includes(r.status) ? H('err', `المفتاح أو الموديل فيه مشكلة (${r.status})`, `Gemini رافض المفتاح أو الموديل (${r.status}). راجعه في الإعدادات.`, true) : H('warn', `مش بيرد دلوقتي${r.status ? ` (${r.status})` : ''}`);
        },
      },
      claude: {
        label: 'Claude',
        check: () => {
          if (brain.engine() === 'api') return getApiKey() ? H('on', 'بمفتاح API') : H('err', 'المفتاح مش متحط', 'مفتاح Claude مش متحط في الإعدادات.', true);
          cliCache = null;
          if (!getClaudeCli()) return H('err', 'Claude Code مش متسطب', 'Claude Code مش موجود على الجهاز. سطّبه من الإعدادات.', true);
          if (claudeTrouble?.code === 'NO_LOGIN') return H('err', 'خرج من الحساب', 'Claude Code خرج من حسابك. سجل دخول من الإعدادات.', true);
          if (claudeTrouble && Date.now() - claudeTrouble.at < 60 * 60 * 1000) return H('warn', 'الاشتراك وصل لحد الاستهلاك', 'اشتراك Claude وصل لحد الاستهلاك. الفريق هيرجع يشتغل لوحده لما الحد يتجدد.', true);
          return H('on', 'متوصل بالاشتراك');
        },
      },
      backup: {
        label: 'النسخة الاحتياطية',
        check: () => {
          const day = store._backups().slice(-1)[0]?.match(/(\d{4}-\d{2}-\d{2})\.json$/)?.[1] || '';
          const fresh = day && Date.now() - new Date(`${day}T00:00`).getTime() < 48 * 3600e3; // النهارده أو امبارح
          return fresh ? H('on', `آخر نسخة ${day}`) : H('warn', day ? `آخر واحدة من ${day}` : 'لسه مفيش', 'النسخة الاحتياطية اليومية ما بتتاخدش. اتأكد إن فيه مساحة على الجهاز.');
        },
        heal: () => { store._backupDay = ''; store.saveNow(); },
      },
    },
  });
}

function startScheduler() {
  setInterval(() => {
    const now = new Date();
    const { workEnd, workStart } = store.data.settings;
    checkEventReminders();
    try { checkRecurring(); } catch { /* ignore */ }
    try { checkDeadlines(); } catch { /* ignore */ }
    try { runNightQueue(); } catch { /* ignore */ }
    try { checkScheduledOutbox(); } catch { /* ignore */ }
    if (now.getHours() >= workStart && now.getHours() < workEnd && now.getDay() !== 5 && store.data.wgDay !== dayStr(now)) {
      store.data.wgDay = dayStr(now); store.save();
      bg.add({ key: 'wgMorning', name: 'مهرة: رسايل جروبات العملاء', chars: ['mohra'], heavy: !getGeminiKey() && wgList().some((g) => g.active !== false) }, wgMorning).catch(() => {});
    }
    if (now.getDay() === 4 && now.getHours() >= Math.max(workStart, workEnd - 2) && store.data.wgWeek !== dayStr(now)) {
      store.data.wgWeek = dayStr(now); store.save();
      bg.add({ key: 'wgWeekly', name: 'مهرة: ملخص الجروبات', chars: ['mohra'] }, wgWeekly).catch(() => {});
    }
    try { checkFollowups(); } catch { /* ignore */ }
    try { workflows.tickSchedule(now); } catch { /* ignore */ }
    waWatcher.tick(now).catch(() => {});
    if (now.getHours() >= workStart + 1 && now.getHours() < Math.min(workEnd, workStart + 6)) {
      try { monthlyPlan(now); } catch (err) { store.addActivity('kiro', `استراتيجية الشهر ما نزلتش: ${friendlyError(err)}`); }
    }
    if (now.getHours() >= Math.max(17, workEnd) && now.getHours() < 23) {
      if (learn.queue.length && store.data.learnDay !== dayStr(now)) {
        runJob('learn', () => bg.add({ key: 'learn', name: 'التعلم من تعديلات إسلام', heavy: !getGeminiKey() }, async () => {
          await learn.digest(brain, CHARACTERS.filter((c) => c.real).map((c) => c.id));
          store.data.learnDay = dayStr(now); store.save();
        })).catch(() => {});
      }
      if (now.getDay() === 4 && !store.data.reports.some((r) => r.weekly && r.week === weekKey())) {
        runJob('weekly', () => bg.add({ key: 'weekly', name: 'بوسي: التقرير الأسبوعي', chars: ['boussy'], heavy: true }, () => makeWeeklyReport()))
          .catch((err) => store.addActivity('boussy', `التقرير الأسبوعي ما اتعملش: ${friendlyError(err)}`));
      }
    }
  }, 60 * 1000);
}

// ===== كريم على الأوتوكاد والسكتش اب =====
let cadJob = null;
let cadMod = null;
// الملفات دي بتتنسخ برا الـ asar علشان PowerShell والسكتش اب وClaude Code يقدروا يوصلوها
function cadRuntime() {
  const dir = path.join(store.dir, 'cad', 'runtime');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['bridge.js', 'takeoff.js', 'mcp-server.js', 'plan.js', 'assets.js', 'autocad.ps1', 'ibtkar_bridge.rb']) {
    let src = fs.readFileSync(path.join(__dirname, 'src', 'cad', f));
    // PowerShell 5 على ويندوز بيقرا السكريبت ANSI لو مفيش BOM، والعربي بيبوظه
    if (f.endsWith('.ps1') && src[0] !== 0xef) src = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), src]);
    const dest = path.join(dir, f);
    let same = false;
    try { same = fs.readFileSync(dest).equals(src); } catch { /* new */ }
    if (!same) fs.writeFileSync(dest, src);
  }
  return dir;
}
function cadEnv() {
  return {
    IBTKAR_DATA: store.dir,
    IBTKAR_ASSETS_DIR: store.data.settings.cadAssetsDir || '',
    IBTKAR_SKP_DIR: process.env.IBTKAR_SKP_DIR || path.join(app.getPath('appData'), 'Ibtkar Office', 'sketchup-bridge'),
    ...(process.env.IBTKAR_FAKE_ACAD ? { IBTKAR_FAKE_ACAD: process.env.IBTKAR_FAKE_ACAD } : {}),
  };
}
function cadAssets() { cadBridge(); return require(path.join(cadRuntime(), 'assets.js')); }
function cadBridge() {
  if (cadMod) return cadMod;
  const dir = cadRuntime();
  Object.assign(process.env, cadEnv());
  cadMod = require(path.join(dir, 'bridge.js'));
  return cadMod;
}

function startCadRun(request, files = []) {
  if (!request && files.length) request = 'ارسم المرفق ده';
  if (!request) return { ok: false, error: 'اكتب لكريم هيعمل إيه' };
  if (cadJob) return { ok: false, error: 'كريم لسه شغال على الطلب اللي فات. استنى يخلص أو دوس وقّف.' };
  const dir = cadRuntime();
  const run = { id: `cad${Date.now()}`, at: Date.now(), request, files: files.map((f) => f.name), status: 'running', steps: [] };
  store.data.cadRuns.push(run);
  store.data.cadRuns = store.data.cadRuns.slice(-30);
  store.save();
  const cfg = path.join(store.dir, 'cad', 'mcp.json');
  fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { ibtkar_cad: { command: process.execPath, args: [path.join(dir, 'mcp-server.js')], env: { ELECTRON_RUN_AS_NODE: '1', ...cadEnv() } } } }));
  cadJob = { run, child: null, stopped: false };
  const free = locks.hold('kareem');
  send('char:busy', { charId: 'kareem', busy: true, label: 'شغال على الكمبيوتر' });
  const history = store.data.cadRuns.filter((r) => r.status === 'done' && r.id !== run.id).slice(-3).map((r) => ({ request: r.request, summary: r.summary }));
  const push = (step) => { run.steps.push(step); if (run.steps.length > 200) run.steps.shift(); send('cad:event', { runId: run.id, step }); };
  brain.cadWork({
    request, files, history, mcpConfig: cfg,
    onChild: (c) => { cadJob.child = c; },
    onEvent: (ev) => {
      if (ev.kind === 'init' && !ev.ok) push({ kind: 'error', text: `أدوات الرسم ما اشتغلتش (${ev.status})` });
      if (ev.kind === 'text') push({ kind: 'text', text: ev.text });
      if (ev.kind === 'tool') push({ kind: 'tool', id: ev.id, name: ev.name, why: ev.input.why || '', code: String(ev.input.code || '').slice(0, 4000) });
      if (ev.kind === 'tool_result') push({ kind: 'result', id: ev.id, error: ev.error, text: ev.text.replace(/صورة: .+?\.png \(\d+x\d+\)/, '').trim().slice(0, 600), shot: ev.shot });
    },
  })
    .then((r) => {
      run.status = 'done'; run.summary = r.text;
      store.addActivity('kareem', `خلّص شغل على الكمبيوتر: ${request.slice(0, 60)}`);
      notify('🖥️ كريم خلّص', r.text.slice(0, 180));
    })
    .catch((err) => {
      run.status = cadJob?.stopped ? 'stopped' : 'error';
      run.error = cadJob?.stopped ? 'وقفته إنت' : friendlyError(err);
    })
    .finally(() => {
      run.endedAt = Date.now();
      cadJob = null;
      free();
      store.save();
      send('char:busy', { charId: 'kareem', busy: false });
      send('cad:event', { runId: run.id, done: true });
    });
  return { ok: true, id: run.id };
}

// ===== حساب الكميات (شباك لوحده) =====
function openBoqWindow() {
  if (boqWin && !boqWin.isDestroyed()) { if (boqWin.isMinimized()) boqWin.restore(); boqWin.focus(); return; }
  boqWin = new BrowserWindow({
    width: 1280, height: 860, title: 'حساب الكميات - ابتكار', icon: path.join(__dirname, 'assets', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'boq-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  boqWin.loadFile(path.join(__dirname, 'renderer', 'boq', 'calc.html'));
  boqWin.on('closed', () => { boqWin = null; });
}

// بنفتح الحاسبة في شباك مخفي ونقرا الإجمالي منها (نفس الحسبة بالظبط اللي إسلام بيشوفها)
const boqTemp = new Map();
async function boqCompute(data) {
  const id = `tmp${Date.now()}${Math.random().toString(36).slice(2, 5)}`;
  boqTemp.set(id, JSON.parse(JSON.stringify(data || {})));
  const w = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'boq-preload.js'), contextIsolation: true, sandbox: false, additionalArguments: [`--boq-id=${id}`] } });
  try {
    await w.loadFile(path.join(__dirname, 'renderer', 'boq', 'calc.html'));
    await new Promise((ok) => setTimeout(ok, 300));
    const r = await w.webContents.executeJavaScript(`(() => { document.querySelector('#t-sum').click(); const v = document.querySelector('#v-sum');
      const t = v.querySelector('table'); const items = t ? [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.trim())).filter((c) => c.length >= 2) : [];
      return { text: v.innerText, items }; })()`);
    const text = r.text;
    const nums = [...String(text).matchAll(/الإجمالي[^\d\n]*([\d,]+)/g)];
    const total = nums.length ? Number(nums[nums.length - 1][1].replace(/,/g, '')) : 0;
    const items = (r.items || []).map(([name, cost]) => ({ name, cost: Number(String(cost).replace(/[^\d.]/g, '')) || 0 })).filter((x) => x.name);
    return { data: boqTemp.get(id), summary: String(text).trim(), total, items };
  } finally {
    boqTemp.delete(id);
    w.destroy();
  }
}

function boqAutoLink() { return boq.linkAll(projects.list().map((p) => ({ id: p.id, name: p.name }))); }
// عرض سعر من حسبة (كل البنود أو المختار بس)
async function boqQuote(calcId, pick = null) {
  const c = boq.calc(calcId);
  if (!c) return { ok: false, error: 'الحسبة دي مش موجودة.' };
  const p = boq.project(c.projectId);
  const r = await boqCompute(c.data);
  let items = r.items.map((x, i) => ({ ...x, i })).filter((x) => x.cost > 0);
  if (Array.isArray(pick) && pick.length) items = items.filter((x) => pick.includes(x.i));
  items = items.map((x) => ({ description: x.name, qty: 1, unit: 'مقطوعية', unitPrice: Math.round(x.cost) }));
  if (!items.length) return { ok: false, error: 'الحسبة لسه مفيهاش أسعار. حط الأسعار في التابات الأول.' };
  const officeId = p?.officeProjectId || (p && projects.find(p.name)?.id) || '';
  const op = officeId ? projects.get(officeId) : null;
  const q = quotes.save({ client: op?.client || p?.name || '', title: `${p?.name || ''} · ${c.name}${pick?.length ? ' (بنود مختارة)' : ''}`, description: `من حسبة الكميات "${c.name}"`, items, boqCalc: c.id, projectId: officeId });
  c.quoteId = q.id; store.save();
  store.addActivity('mahmoud', `طلّع عرض سعر من حسبة "${c.name}"`);
  return { ok: true, id: q.id };
}
function registerBoqIpc() {
  // تاب 🧮 جوه المشروع
  ipcMain.handle('boq:forProject', (_e, id) => {
    boqAutoLink();
    const calcs = boq.calcsOfOffice(id).map(({ data, ...c }) => ({ ...c, project: boq.project(c.projectId)?.name || '' })).sort((a, b) => b.updatedAt - a.updatedAt);
    const unlinked = boq.d.projects.filter((x) => !x.officeProjectId).map((x) => ({ id: x.id, name: x.name, calcs: boq.d.calcs.filter((c) => c.projectId === x.id).length }));
    return { calcs, unlinked };
  });
  ipcMain.handle('boq:newForProject', (_e, { id, name }) => {
    const op = projects.get(id);
    if (!op) return { ok: false, error: 'المشروع مش موجود' };
    const bp = boq.forOffice(op, true);
    const c = boq.newCalc(bp.id, name);
    boq.setCurrent(c.id); openBoqWindow(); boqWin?.webContents.reload();
    return { ok: true, id: c.id };
  });
  ipcMain.handle('boq:link', (_e, { boqProjectId, officeId }) => { const bp = boq.project(boqProjectId); if (!bp) return false; if (officeId) bp.officeProjectId = officeId; else delete bp.officeProjectId; store.save(); return true; });
  ipcMain.handle('boq:openCalc', (_e, id) => { boq.setCurrent(id); openBoqWindow(); boqWin?.webContents.reload(); return true; });
  ipcMain.handle('boq:details', async (_e, id) => {
    const c = boq.calc(id);
    if (!c) return { ok: false, error: 'الحسبة مش موجودة' };
    const r = await boqCompute(c.data);
    c.total = r.total; store.save();
    return { ok: true, total: r.total, summary: r.summary, items: r.items.map((x, i) => ({ i, name: x.name, cost: x.cost })) };
  });
  ipcMain.handle('boq:quoteFrom', async (_e, { id, pick, pdf }) => {
    const r = await boqQuote(id, pick);
    if (!r.ok) return r;
    if (pdf) send('quote:open', { id: r.id, pdf: true }); else send('quote:open', { id: r.id });
    return r;
  });
  ipcMain.handle('boq:window', () => { openBoqWindow(); return true; });
  ipcMain.on('boq:load', (e, id) => {
    if (id && boqTemp.has(id)) { e.returnValue = boqTemp.get(id); return; }
    e.returnValue = boq.calc(id || boq.d.current)?.data || {};
  });
  ipcMain.on('boq:save', (_e, { id, data }) => {
    if (id && boqTemp.has(id)) { boqTemp.set(id, data); return; }
    boq.save(id || boq.d.current, data);
  });
  ipcMain.handle('boq:list', () => boq.list());
  // عرض سعر من الحسبة: كل بند في الحسبة سطر في العرض بتكلفته
  ipcMain.handle('boq:quote', async () => {
    if (!boq.calc(boq.d.current)) return { ok: false, error: 'افتح حسبة الأول.' };
    const r = await boqQuote(boq.d.current);
    if (r.ok && win && !win.isDestroyed()) { win.show(); win.focus(); send('quote:open', { id: r.id }); }
    return r;
  });
  ipcMain.handle('boq:open', (_e, id) => { boq.setCurrent(id); boqWin?.webContents.reload(); return true; });
  ipcMain.handle('boq:newProject', (_e, name) => boq.newProject(name));
  ipcMain.handle('boq:newCalc', (_e, { projectId, name, copyFrom }) => { const c = boq.newCalc(projectId, name, { copyFrom }); return { id: c.id }; });
  ipcMain.handle('boq:rename', (_e, { kind, id, name }) => { boq.rename(kind, id, name); return true; });
  ipcMain.handle('boq:remove', (_e, { kind, id }) => {
    const r = boq.remove(kind, id);
    if (r.wasCurrent) { boqWin?.webContents.reload(); return { reload: true }; }
    return { reload: false };
  });
  ipcMain.handle('boq:print', () => { boqWin?.webContents.print({}); return true; });
}

// ===== أدوات المكتب للموظفين (سيرفر محلي على 127.0.0.1 بس، بتوكن) =====
let officeApi = null;
function deepMerge(base, extra) {
  if (Array.isArray(extra) || typeof extra !== 'object' || extra === null) return extra === undefined ? base : extra;
  const out = { ...(typeof base === 'object' && base && !Array.isArray(base) ? base : {}) };
  for (const [k, v] of Object.entries(extra)) out[k] = deepMerge(out[k], v);
  return out;
}
async function officeTool(charId, name, input = {}) {
  if (name === 'save_rule' || name === 'assign_task') {
    const r = brain.runTool(charId, { id: 'mcp', name, input }, []);
    if (r.is_error) throw new Error(r.content);
    return r.content;
  }
  if (name === 'skill_list') {
    return JSON.stringify(skills.list(charId).map((x) => ({ name: x.id, title: x.title, path: x.path, info: x.meta })));
  }
  if (name === 'skill_update') {
    if (!String(input.name || input.title || '').trim() || !String(input.content || '').trim()) throw new Error('لازم name و content.');
    const r = skills.update(charId, input);
    store.addActivity(charId, `حدّث مهارة: ${input.title || r.id}`);
    return `اتحفظت المهارة ${r.id} في ${r.path}`;
  }
  if (name === 'set_active_context') {
    const map = { active_project: 'activeProject', active_file: 'activeFile', open_goal: 'openGoal', pending_action: 'pendingAction', missing_slot: 'missingSlot' };
    const patch = Object.fromEntries(Object.entries(map).filter(([k]) => input[k] !== undefined).map(([k, v]) => [v, input[k]]));
    return `السياق النشط دلوقتي: ${JSON.stringify(skills.setContext(charId, patch))}`;
  }
  if (name === 'autocad_export_boq') {
    if (charId !== 'kareem') throw new Error('الأداة دي لكريم بس.');
    if (workflows.isRunning('wf_kareem_cad_boq')) throw new Error('الحصر شغال دلوقتي، استنى لما يخلص.');
    const r = await workflows.run('wf_kareem_cad_boq', { project: input.project, ceilingHeightM: input.ceiling_height_m, coastal: input.coastal }, 'chat');
    if (!r.ok) throw new Error(r.error);
    return `الحصر خلص والملفات اتبعتت لإسلام في الشات:\n${r.run.outputs.join('\n')}\n\n${r.run.summary}`;
  }
  if (name === 'calendar_list') {
    const days = Math.max(1, Math.min(60, Number(input.days) || 14));
    const from = Date.now() - 864e5; const to = Date.now() + days * 864e5;
    const tasks = tasksCalText(from, to);
    return [eventsText(from, to) || 'مفيش مواعيد في الفترة دي.', tasks ? `\n## التاسكات (مواعيد التسليم والمتكرر)\n${tasks}` : ''].join('');
  }
  if (name === 'calendar_add' && input.assignee && input.recurrence && input.recurrence !== 'none') {
    if (!TG_BOTS.includes(input.assignee)) throw new Error(`assignee لازم واحد من: ${TG_BOTS.join(', ')}`);
    const t = newTask({ charId: input.assignee, title: String(input.title || '').slice(0, 140), details: String(input.notes || ''), by: charId, from: charId === 'boussy' ? 'boussy' : 'schedule', ...agentTaskTime({ recurrence: input.recurrence, time: input.time, days_of_week: input.days_of_week, notify_telegram: input.notify_telegram, telegram_message: input.telegram_message }) });
    return `اتحط في الكالندر كتاسك متكرر مقترح (${recur.label(t.recurrence)}) ومستني موافقة إسلام (id=${t.id}).`;
  }
  if (name === 'social_draft') {
    if (charId !== 'kiro') throw new Error('الأداة دي لكيرو بس.');
    const it = social.add({ kind: input.kind, caption: input.caption, hashtags: input.hashtags, media: (input.media || []).filter((f) => typeof f === 'string' && path.isAbsolute(f) && SOCIAL_MEDIA.test(f)), plan: input.plan, source: 'agent' });
    store.addActivity('kiro', `جهّز ${{ post: 'بوست', story: 'ستوري', reel: 'ريلز' }[it.kind]} لإنستجرام ومستني موافقتك`);
    notify('كيرو جهّز حاجة لإنستجرام', it.caption.slice(0, 90), { telegram: false });
    send('social:changed', {});
    return `اتحط في طابور ميتا (id=${it.id}) ومستني موافقة إسلام. هو اللي هينشره بإيده؛ ما تقولش إنه اتنشر.`;
  }
  if (name === 'calendar_add') {
    if (!input.at) throw new Error('لازم at (ميعاد) للميعاد العادي، أو assignee + recurrence للتاسك المتكرر.');
    const ev = addEvent({ ...input, by: charId, status: 'proposed' });
    store.addActivity(charId, `اقترح ميعاد في الكالندر: ${ev.title}`);
    notify(`${charName(charId)} اقترح ميعاد`, `${ev.title} · ${new Date(ev.at).toLocaleString('ar-EG')}`);
    return `اتحط في الكالندر كـ "مقترح" ومستني موافقة إسلام (id=${ev.id}). ما تأكدش الميعاد لحد إلا بعد موافقته.`;
  }
  if (name === 'wa_chats') {
    const list = await wa.chats(Number(input.limit) || 30);
    return JSON.stringify(list);
  }
  if (name === 'wa_read') {
    const r = await wa.read(String(input.chat || ''), Number(input.limit) || 30);
    return JSON.stringify(r);
  }
  if (name === 'wa_send') {
    const text = String(input.text || '').trim();
    if (!text || (!input.chat && !input.phone)) throw new Error('لازم chat أو phone، ونص الرسالة.');
    const o = queueOutbox({ charId, chat: input.chat, phone: input.phone, text, why: input.why });
    store.addActivity(charId, `جهّز رسالة واتساب لـ ${o.chat || o.phone} ومستني موافقتك`);
    notify(`${charName(charId)} جهّز رسالة واتساب`, `لـ ${o.chat || o.phone}: ${text.slice(0, 80)}`, { telegram: false });
    return `الرسالة اتحطت في "محتاج موافقتك" عند إسلام (id=${o.id}). مش هتتبعت غير لما يوافق. ما تقولش إنها اتبعتت.`;
  }
  if (name === 'lead_list') {
    return JSON.stringify(leads.list().filter((l) => !input.stage || l.stage === input.stage).slice(0, 60).map(({ id, name: n, phone, chat, stage, location, details, notes, updatedAt }) => ({ id, name: n, phone, chat, stage, location, details, notes, updated: new Date(updatedAt).toISOString().slice(0, 10) })));
  }
  if (name === 'lead_update') {
    if (!['mo', 'mohra', 'boussy'].includes(charId)) throw new Error('الأداة دي لمو ومهرة وبوسي بس.');
    const { lead, isNew } = leads.upsert({ ...input, source: 'agent' });
    store.addActivity(charId, `${isNew ? 'سجّل عميل محتمل' : 'حدّث العميل'}: ${lead.name} (${lead.stage})`);
    send('leads:changed', {});
    return `${isNew ? 'اتسجل عميل جديد' : 'اتحدّث'}: ${lead.name}، المرحلة ${lead.stage} (id=${lead.id}).`;
  }
  if (name === 'followup_add') {
    const f = addFollowup({ ...input, charId });
    store.addActivity(charId, `حط فولو اب لـ ${f.chat || f.phone} يوم ${new Date(f.when).toLocaleDateString('ar-EG')}`);
    return `اتحط في جدول الفولو اب (id=${f.id}). في ميعاده الرسالة هتروح لإسلام يوافق عليها قبل ما تتبعت.`;
  }
  if (name === 'followup_list') {
    const L = (store.data.followups || []).filter((f) => input.all || f.status === 'scheduled' || f.status === 'queued').slice(-50);
    const st = { scheduled: 'متجدول', queued: 'مستني موافقة إسلام', sent: 'اتبعت', skipped: 'اتلغى' };
    return L.map((f) => `- ${new Date(f.when).toLocaleString('ar-EG')} · ${f.chat || f.phone} · ${st[f.status]} · ${f.text.slice(0, 80)}`).join('\n') || 'مفيش فولو اب متجدول.';
  }
  if (name === 'project_list') {
    syncPlans();
    const names = charNames();
    const STG = require('./src/projects').STAGES;
    return projects.list().filter((p) => input.all || !p.done).map((p) => `### ${p.name}${p.client ? ` (العميل: ${p.client})` : ''}\nالمرحلة: ${STG[p.stage].label}${p.dueAt ? ` · التسليم ${new Date(p.dueAt).toLocaleDateString('ar-EG')}` : ''}${p.done ? ' · اتسلم' : ''}\nخطة العمل:\n${projects.planText(p, names)}`).join('\n\n') || 'مفيش مشاريع.';
  }
  if (name === 'project_plan_add') {
    const p = projects.find(input.project);
    if (!p) throw new Error(`مش لاقي مشروع باسم "${input.project}". شوف project_list.`);
    const items = Array.isArray(input.items) ? input.items.slice(0, 30) : [];
    const added = items.map((it) => projects.addPlan(p.id, it, charId)).filter(Boolean);
    if (added.length) { projects.addLog(p.id, `${charName(charId)} حط ${added.length} بند في خطة العمل`); store.addActivity(charId, `حط خطة عمل لمشروع ${p.name} (${added.length} بند)`); send('projects:changed', { id: p.id }); }
    return `اتضاف ${added.length} بند لخطة "${p.name}".`;
  }
  if (name === 'boq_list') {
    const l = boq.list();
    return JSON.stringify(l.projects.map((p) => ({ project: p.name, calcs: l.calcs.filter((c) => c.projectId === p.id).map((c) => ({ calc_id: c.id, name: c.name, by: c.by, total: c.total, updated: new Date(c.updatedAt).toISOString().slice(0, 10) })) })));
  }
  if (name === 'boq_template') return JSON.stringify((await boqCompute({})).data);
  if (name === 'boq_get') {
    const c = boq.calc(input.calc_id);
    if (!c) throw new Error('الحسبة دي مش موجودة');
    const r = await boqCompute(c.data);
    c.total = r.total; store.save();
    return `inputs: ${JSON.stringify(c.data)}\n\nsummary:\n${r.summary}`;
  }
  if (name === 'boq_save') {
    const tpl = (await boqCompute({})).data;
    const p = boq.newProject(input.project);
    const old = input.calc_id ? boq.calc(input.calc_id) : null;
    const merged = deepMerge(old?.data || tpl, input.data || {});
    const r = await boqCompute(merged);
    let c;
    if (old && old.by === charName(charId)) { old.data = r.data; old.updatedAt = Date.now(); c = old; if (input.name) old.name = input.name; }
    else c = boq.newCalc(p.id, input.name, { data: r.data, by: charName(charId) });
    c.total = r.total;
    store.save();
    if (boqWin && !boqWin.isDestroyed()) boqWin.webContents.reload();
    store.addActivity(charId, `عمل حسبة كميات "${c.name}" في ${p.name}`);
    return `اتحفظت حسبة جديدة: calc_id=${c.id}، المشروع ${p.name}، الاسم ${c.name}. إسلام يقدر يفتحها من زرار 🧮.\n\nsummary:\n${r.summary}`;
  }
  if (name === 'generate_image') {
    if (!['kiro', 'sarah'].includes(charId)) throw new Error('الأداة دي لكيرو وسارة بس.');
    const r = await makeImage(charId, { prompt: input.prompt, images: input.images || input.reference_images || [], name: input.name, aspect: input.aspect_ratio || input.aspect });
    return `${r.files.map((f) => `صورة: ${f}`).join('\n')}\nالصورة اتحفظت في out وهتظهر لإسلام تحت ردك.${r.text ? `\nملاحظة الموديل: ${r.text.slice(0, 300)}` : ''}`;
  }
  throw new Error(`أداة مش معروفة: ${name}`);
}
// صورة بـ Gemini في فولدر out بتاع الموظف (كيرو وسارة)
async function makeImage(charId, { prompt, images = [], name = '', aspect = '' }) {
  const key = geminiGuard();
  const outDir = path.join(brain.workspace(charId), 'out');
  const r = await geminiImage.generate({ key, model: gModel('image'), prompt, images: (Array.isArray(images) ? images : [images]).filter(Boolean), outDir, name, aspect });
  store.addGemini('image', r.usd);
  store.addActivity(charId, `عمل صورة بـ Gemini: ${String(prompt).slice(0, 60)}`);
  return r;
}
// بورت ثابت علشان لينك n8n ما يتغيرش كل ما البرنامج يفتح (ولو محجوز بناخد أي بورت فاضي)
const OFFICE_PORT = 47815;
function startOfficeApi() {
  const http = require('http');
  const token = require('crypto').randomBytes(24).toString('hex');
  const srv = http.createServer((req, res) => {
    const hook = req.url === '/webhook/n8n';
    if (req.method !== 'POST' || (req.url !== '/tool' && !hook)) { res.writeHead(404).end(); return; }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 5e6) req.destroy(); });
    req.on('end', async () => {
      if (hook) {
        let r;
        try { r = await workflows.handleN8nWebhook(JSON.parse(body || '{}') || {}, req.headers['x-ibtkar-secret']); } catch (e) { r = { status: 400, body: { ok: false, error: String(e?.message || e) } }; }
        res.writeHead(r.status, { 'content-type': 'application/json' }).end(JSON.stringify(r.body));
        return;
      }
      let out;
      try {
        const j = JSON.parse(body);
        if (j.token !== token) throw new Error('forbidden');
        if (!CHARACTERS.some((c) => c.id === j.char)) throw new Error('unknown employee');
        out = { ok: true, text: await officeTool(j.char, j.name, j.input || {}) };
      } catch (e) { out = { ok: false, error: String(e?.message || e) }; }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    });
  });
  let fellBack = false;
  srv.on('error', () => { if (!fellBack) { fellBack = true; srv.listen(0, '127.0.0.1'); } });
  srv.on('listening', () => { officeApi = { url: `http://127.0.0.1:${srv.address().port}`, token }; });
  srv.listen(OFFICE_PORT, '127.0.0.1');
}
function agentMcpConfig(charId) {
  const dir = cadRuntime();
  const env = { ELECTRON_RUN_AS_NODE: '1', ...cadEnv(), IBTKAR_CHAR: charId, IBTKAR_API: officeApi?.url || '', IBTKAR_TOKEN: officeApi?.token || '' };
  const servers = { ibtkar_office: { command: process.execPath, args: [path.join(dir, 'mcp-server.js')], env: { ...env, IBTKAR_TOOLSETS: 'office' } } };
  if (charId === 'kareem') servers.ibtkar_cad = { command: process.execPath, args: [path.join(dir, 'mcp-server.js')], env: { ...env, IBTKAR_TOOLSETS: 'cad' } };
  const f = path.join(store.dir, 'cad', `mcp-${charId}.json`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ mcpServers: servers }));
  return f;
}
let claudeTrouble = null; // آخر مشكلة في الاشتراك (لمراقب الصحة)
const agentJobs = new Map(); // charId -> child (علشان زرار وقّف)
function useAgent(charId) {
  const c = CHARACTERS.find((x) => x.id === charId);
  return !!c?.real && brain.engine() === 'subscription';
}
async function agentChat(charId, text, files, { session = true, history, model = '', effort = '', auto = false } = {}) {
  // الشغل التلقائي ليه مفتاح لوحده، علشان زرار "وقّف" في الشات ما يوقفهوش
  const jobKey = auto ? `bg:${charId}` : charId;
  const steps = [];
  const pushStep = (st) => { steps.push(st); if (!auto) send('chat:step', { charId, step: st }); };
  const labels = new Map();
  try {
    const r = await brain.agentRun(charId, text, files, {
      mcpConfig: agentMcpConfig(charId),
      addDirs: [store.filesDir, library?.dir].filter(Boolean),
      session,
      history,
      model, effort,
      onChild: (c) => agentJobs.set(jobKey, c),
      onEvent: (ev) => {
        if (ev.kind === 'tool') { labels.set(ev.id, ev.name); pushStep({ kind: 'tool', name: ev.name, why: ev.input.why || ev.input.description || '', file: ev.input.file_path || ev.input.path || '', query: ev.input.query || ev.input.url || '' }); }
        if (ev.kind === 'tool_result' && (ev.error || ev.shot)) pushStep({ kind: 'result', name: labels.get(ev.id) || '', error: ev.error, text: ev.error ? ev.text.split('\n')[0].slice(0, 200) : '', shot: ev.shot });
      },
    });
    claudeTrouble = null;
    return { ...r, steps };
  } catch (err) {
    if (['NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) claudeTrouble = { code: err.code, at: Date.now(), text: err.message };
    throw err;
  } finally {
    agentJobs.delete(jobKey);
  }
}

// ===== التحديث التلقائي: البرنامج بيجيب النسخة الجديدة من GitHub لوحده، وإسلام يدوس زرار =====
let updateInfo = { state: 'idle', version: '' };
function setupUpdates() {
  if (!app.isPackaged || process.env.IBTKAR_SELFTEST || process.platform !== 'win32') return;
  let au;
  try { ({ autoUpdater: au } = require('electron-updater')); } catch { return; }
  au.autoDownload = true;
  au.autoInstallOnAppQuit = false; // ما يتحدثش غير لما إسلام يدوس
  const set = (state, extra = {}) => { updateInfo = { ...updateInfo, state, ...extra }; send('update:state', updateInfo); };
  au.on('checking-for-update', () => set('checking'));
  au.on('update-available', (i) => set('downloading', { version: i.version, progress: 0 }));
  au.on('update-not-available', () => set('latest'));
  au.on('download-progress', (p) => set('downloading', { progress: Math.round(p.percent || 0) }));
  au.on('update-downloaded', (i) => {
    set('ready', { version: i.version });
    notify('🎁 تحديث جديد جاهز', `نسخة ${i.version} نزلت. دوس "حدّث دلوقتي" من فوق.`, { telegram: false });
  });
  au.on('error', (e) => set('error', { error: String(e?.message || e).slice(0, 200) }));
  const check = () => au.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 60 * 60 * 1000);
  ipcMain.handle('update:check', () => { check(); return updateInfo; });
  ipcMain.handle('update:install', () => { try { store?.saveNow(); } catch { /* ignore */ } au.quitAndInstall(true, true); return true; }); // silent: من غير شاشات الـ setup، وبيفتح تاني لوحده
}

// ===== IPC =====

function publicState() {
  const s = store.data.settings;
  return {
    characters: CHARACTERS.map((c) => ({ ...c, home: c.pos, pos: { ...c.pos, ...(store.data.positions?.[c.id] || {}) }, pos3: store.data.positions3d?.[c.id] || null, suggest: suggestionsFor(c.id), state: store.charState(c.id, c) })),
    settings: { model: s.model, dailyCapUsd: s.dailyCapUsd, workStart: s.workStart, workEnd: s.workEnd, autoStart: s.autoStart !== false, hasKey: !!getApiKey(), engine: s.engine === 'api' ? 'api' : 'subscription', claudePath: s.claudePath || '', cliFound: getClaudeCli()?.path || '', notifications: s.notifications !== false, morningBrief: s.morningBrief !== false, dailyPost: s.dailyPost !== false, monthlyPlan: s.monthlyPlan !== false, voiceReplies: s.voiceReplies !== false, waSigns: Object.fromEntries(Object.keys(WA_SIGN_DEFAULT).map((k) => [k, (s.waSigns || {})[k] ?? WA_SIGN_DEFAULT[k]])), waSignOn: s.waSignOn !== false, hasGroq: !!getGroqKey(), groqInSettings: !!(s.groqKeyEnc || s.groqKeyPlain), sttPrompt: groqPrompt(), hasGemini: !!getGeminiKey(), geminiInSettings: !!(s.geminiKeyEnc || s.geminiKeyPlain), sttProvider: sttProvider(), callMode: s.callMode === 'classic' ? 'classic' : 'live', geminiModels: { stt: gModel('stt'), live: gModel('live'), image: gModel('image') }, geminiDefaults: gApi.MODELS, geminiToday: store.geminiToday(), defaultSpeed: s.defaultSpeed || 'mid2', nightStart: s.nightStart ?? 1, nightEnd: s.nightEnd ?? 6, nightResearch: s.nightResearch !== false, waWatch: s.waWatch !== false, waWatchIgnore: s.waWatchIgnore || '', autoMaxRuns: autoMax() },
    cv: Object.fromEntries(CHARACTERS.map((c) => [c.id, { ...(CV[c.id] || {}), ...(store.data.cv?.[c.id] || {}) }])),
    version: app.getVersion(),
    models: MODELS,
    spentToday: store.spentToday(),
    tasks: [...store.data.tasks.filter((t) => isTemplate(t) && t.status !== 'rejected').map((t) => ({ ...t, recLabel: recur.label(t.recurrence) })), ...store.data.tasks.filter((t) => !isTemplate(t)).slice(-250)],
    social: social ? social.publicList() : [],
    approvals: (store.data.approvals || []).slice(-100),
    outbox: (store.data.outbox || []).slice(-100),
    followups: (store.data.followups || []).slice(-200),
    collects: (store.data.collects || []).slice(-100),
    events: (store.data.events || []).slice(-300),
    waOn: !!store.data.settings.waOn,
    leads: leads.list(),
    leadStages: LEAD_STAGES,
    health: dog.state(),
    reports: store.data.reports.slice(-30),
    activity: store.data.activity.slice(-50),
  };
}

function copyIn(filePaths) {
  return (filePaths || []).map((p) => {
    const name = path.basename(p);
    const dest = path.join(store.filesDir, `${Date.now()}-${name}`);
    fs.copyFileSync(p, dest);
    return { name, path: dest };
  });
}

// ===== الشاشة المقسومة: واتساب أو Meta Business Suite (ثلثين) + لوحة الموظف (ثلث) =====
const pageOf = (kind) => (kind === 'meta' ? meta : wa.page);
let wsKind = null;
// آخر مسودة الموظف كتبها لكل شات: لو إسلام بعت نسخة معدلة، نتعلم من الفرق
const waDrafts = new Map();
function learnWaDraft(charId, to, text) {
  const key = `${charId}|${to || ''}`;
  if (waDrafts.has(key)) learn.edit(charId, `wa-${key}-${Date.now()}`, 'رسالة واتساب', waDrafts.get(key), text);
  waDrafts.delete(key);
}
function openWorkspace(kind) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  send('ws:open', { kind });
}
function registerWorkspaceIpc() {
  ipcMain.handle('ws:attach', (_e, { kind, bounds }) => {
    const k = kind === 'meta' ? 'meta' : 'wa';
    if (k === 'wa') { store.data.settings.waOn = true; store.save(); }
    for (const other of ['wa', 'meta']) if (other !== k) pageOf(other)?.detach();
    pageOf(k).attach(win, bounds);
    wsKind = k;
    return { ok: true };
  });
  ipcMain.on('ws:bounds', (_e, { kind, bounds }) => { if (kind === wsKind) pageOf(kind)?.setBounds(bounds); });
  ipcMain.on('ws:visible', (_e, { kind, visible }) => { if (kind === wsKind) pageOf(kind)?.setVisible(visible); });
  ipcMain.handle('ws:detach', (_e, kind) => { pageOf(kind)?.detach(); if (wsKind === kind) wsKind = null; return true; });
  ipcMain.handle('ws:reload', (_e, kind) => { pageOf(kind)?.reload(); return true; });
  ipcMain.handle('ws:popout', (_e, kind) => { pageOf(kind)?.popout(); if (wsKind === kind) wsKind = null; return true; });
  ipcMain.handle('ws:home', (_e, kind) => { const p = pageOf(kind); if (p) p.loadURL(p.url, p.ua ? { userAgent: p.ua } : undefined); return true; });
  // سحب ملف من لوحة كيرو وإفلاته جوه Meta Business Suite
  ipcMain.on('ws:drag', (e, file) => {
    if (typeof file !== 'string' || !fs.existsSync(file) || !SOCIAL_MEDIA.test(file)) return;
    const { nativeImage } = require('electron');
    let icon = /\.(jpe?g|png|webp)$/i.test(file) ? nativeImage.createFromPath(file) : null;
    if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
    e.sender.startDrag({ file, icon: icon.resize({ width: 64 }) });
  });

  // مساعد الواتساب: الشات المفتوح + الموظف يكتب الرد + ابعت أو جدول
  ipcMain.handle('wa:peek', async () => { try { return { ok: true, ...(await wa.peek(20)) }; } catch (err) { return { ok: false, error: friendlyError(err) }; } });
  ipcMain.handle('wa:assist', async (_e, { charId, chat, messages, instruction, previous }) => {
    const who = ['mohra', 'kiro'].includes(charId) ? charId : 'mohra';
    try {
      const tone = toneOf(who) || toneOf('mohra');
      const convo = (messages || []).slice(-15).map((m) => `${m.from || '؟'}${m.at ? ` (${m.at})` : ''}: ${m.text || (m.image ? '[صورة]' : '')}`).join('\n');
      const prompt = [
        `إسلام فاتح شات الواتساب "${chat || 'شات'}" وعايزك تكتبي/تكتب الرد.`,
        convo ? `## آخر الكلام في الشات\n${convo}` : '',
        `## تعليمات إسلام\n${instruction}`,
        previous ? `## الصيغة اللي فاتت (إسلام عايز صيغة تانية)\n${previous}` : '',
        '', '## أسلوبك في الواتساب (التزم بيه)', tone,
        '', 'اكتب الرد جاهز يتبعت زي ما هو، بالمصري، بأسلوبك وشخصيتك ومن غير توقيع (التوقيع بيتحط لوحده). من غير ملاحظات ولا أقواس ولا أسعار أو مواعيد إسلام ما قالهاش.',
      ].filter(Boolean).join('\n');
      const r = await brain.fastStructured(who, prompt, { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, { timeoutMs: 3 * 60 * 1000 });
      const text = String(r.text || '').trim();
      waDrafts.set(`${who}|${chat || ''}`, text);
      return { ok: true, text, sign: waSign(who) };
    } catch (err) { return { ok: false, error: friendlyError(err) }; }
  });
  ipcMain.handle('wa:schedule', (_e, { charId, to, text, sendAt }) => {
    const d = new Date(sendAt);
    if (!to || !String(text || '').trim() || isNaN(d)) return { ok: false, error: 'لازم الشات والرسالة والميعاد' };
    learnWaDraft(charId, to, text);
    const o = queueOutbox({ charId, chat: to, text, why: '🕒 جدولتها من شاشة الواتساب' });
    o.sendAt = d.getTime(); o.status = 'scheduled'; store.save(); send('outbox:changed', o);
    return { ok: true, id: o.id };
  });

  // طابور ميتا بتاع كيرو
  ipcMain.handle('social:list', () => social.publicList());
  ipcMain.handle('social:update', (_e, { id, patch }) => { const was = social.get(id); if (was && patch?.caption !== undefined) learn.edit('kiro', id, 'كابشن لإنستجرام', was.caption, patch.caption); const it = social.update(id, patch || {}); send('social:changed', {}); if (it && patch?.status === 'published') store.addActivity('kiro', `إسلام نشر ${it.kind === 'story' ? 'الستوري' : it.kind === 'reel' ? 'الريلز' : 'البوست'} ✅`); return !!it; });
  ipcMain.handle('social:remove', (_e, id) => { social.remove(id); send('social:changed', {}); return true; });
  ipcMain.handle('social:folder', (_e, id) => { const it = social.get(id); if (!it) return false; const dir = social.folder(it); if (!process.env.IBTKAR_NO_OPEN) shell.openPath(dir); return dir; });
  ipcMain.handle('social:inbox', () => { fs.mkdirSync(social.inbox, { recursive: true }); if (!process.env.IBTKAR_NO_OPEN) shell.openPath(social.inbox); return social.inbox; });
  ipcMain.handle('social:redraft', async (_e, id) => { const it = social.get(id); if (!it) return { ok: false }; try { await kiroCaption(it); return { ok: true }; } catch (err) { return { ok: false, error: friendlyError(err) }; } });
  ipcMain.handle('social:add', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'صور أو فيديوهات لإنستجرام', properties: ['openFile', 'multiSelections'], filters: [{ name: 'ميديا', extensions: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'm4v', 'webm'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false };
    const it = social.add({ media: r.filePaths.map((f) => social.keep(f)), source: 'manual', note: 'ضافها إسلام من البرنامج' });
    send('social:changed', {});
    kiroCaption(it).catch(() => {});
    return { ok: true, id: it.id };
  });
}

// كيرو يكتب الكابشن والخطة لميديا وصلت (من غير ما ينشر حاجة)
async function kiroCaption(it, islamNote = '') {
  send('char:busy', { charId: 'kiro', busy: true, label: 'بيكتب كابشن لإنستجرام' });
  try {
    const imgs = it.media.filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).slice(0, 4);
    const vids = it.media.filter((f) => !imgs.includes(f));
    const prompt = [
      'إسلام بعتلك ميديا علشان تتنشر على إنستجرام/فيسبوك (هو اللي هينشر بإيده من Meta Business Suite).',
      imgs.length ? `صور (افتحها وشوفها): ${imgs.join(' ، ')}` : '',
      vids.length ? `فيديوهات (مش هتقدر تشوفها، اعتمد على كلام إسلام وأسماء الملفات): ${vids.map((f) => path.basename(f)).join('، ')}` : '',
      islamNote || it.note ? `كلام إسلام معاها: ${islamNote || it.note}` : '',
      'قرر هي ستوري ولا ريلز ولا بوست (الفيديو القصير غالبًا ستوري أو ريلز)، واكتب كابشن بالمصري بأسلوب ابتكار، وهاشتاجات مناسبة (٥-١٢)، وخطة نشر قصيرة (أحسن وقت، ستيكرز للستوري، الكافر للريلز).',
    ].filter(Boolean).join('\n');
    const r = await brain.structured('kiro', prompt, { type: 'object', properties: { kind: { type: 'string', enum: ['post', 'story', 'reel'] }, caption: { type: 'string' }, hashtags: { type: 'array', items: { type: 'string' } }, plan: { type: 'string' } }, required: ['kind', 'caption'] }, { effort: 'low', files: imgs.map((p) => ({ path: p, name: path.basename(p) })), timeoutMs: 4 * 60 * 1000 });
    social.update(it.id, { kind: r.kind, caption: r.caption, hashtags: r.hashtags || [], plan: r.plan || '' });
    store.addActivity('kiro', 'كتب كابشن لميديا إنستجرام ومستني موافقتك');
    return it;
  } finally {
    send('char:busy', { charId: 'kiro', busy: false });
    send('social:changed', {});
  }
}
// ميديا من بوت كيرو على تليجرام: الألبوم بيتجمع في كارت واحد
const kiroBatches = new Map();
function kiroMediaIn(file, caption, group) {
  const kept = social.keep(file);
  const key = group || `one-${Date.now()}`;
  const b = kiroBatches.get(key) || { files: [], caption: '' };
  b.files.push(kept); if (caption) b.caption = caption;
  clearTimeout(b.timer);
  b.timer = setTimeout(() => {
    kiroBatches.delete(key);
    const it = social.add({ media: b.files, note: b.caption, source: 'telegram' });
    store.addActivity('kiro', `استلم ${b.files.length} ملف من تليجرام لإنستجرام`);
    send('social:changed', {});
    notify('📲 ميديا جديدة لإنستجرام', `كيرو استلم ${b.files.length} ملف وبيكتب الكابشن`, { telegram: false });
    // الكابشن بيوصله كارت بزراير الموافقة لوحده
    kiroCaption(it, b.caption).catch((err) => tgBots.kiro?.send(`الملفات اتحفظت، بس الكابشن ما اتكتبش دلوقتي: ${friendlyError(err)}`));
  }, group ? 5000 : 1500);
  kiroBatches.set(key, b);
}

// ===== ⚡ الـ Workflows و 🧠 المهارات =====
function registerWorkflowIpc() {
  ipcMain.handle('wf:state', () => ({ workflows: workflows.list(), runs: workflows.runs(), n8n: workflows.n8nInfo(officeApi?.url) }));
  ipcMain.handle('wf:run', (_e, { id, input } = {}) => {
    if (workflows.isRunning(id) || bg.has(`wf:${id}`)) return { ok: false, error: 'الـ Workflow ده شغال دلوقتي، استنى لما يخلص.' };
    return workflows.enqueue(id, input || {}, 'manual', { first: true });
  });
  ipcMain.handle('wf:toggle', (_e, { id, enabled } = {}) => workflows.toggle(id, enabled));
  ipcMain.handle('leads:list', () => ({ leads: leads.list(), stages: LEAD_STAGES }));
  ipcMain.handle('leads:upsert', (_e, p) => { try { const r = leads.upsert(p || {}); send('leads:changed', {}); return { ok: true, lead: r.lead }; } catch (err) { return { ok: false, error: err.message }; } });
  ipcMain.handle('leads:remove', (_e, id) => { leads.remove(id); send('leads:changed', {}); return { ok: true }; });
  ipcMain.handle('leads:convert', (_e, id) => {
    try {
      const r = leads.convert(id);
      if (!r.existed) store.addActivity('mo', `حوّل العميل ${r.lead.name} لمشروع 🎉`);
      send('leads:changed', {}); send('projects:changed', { id: r.project.id });
      return { ok: true, project: { id: r.project.id, name: r.project.name }, existed: !!r.existed };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('watchdog:get', (_e, { run } = {}) => (run ? dog.run() : dog.state()));
  ipcMain.handle('skills:list', (_e, charId) => ({ skills: skills.list(charId) }));
  ipcMain.handle('skills:read', (_e, { charId, name } = {}) => skills.read(charId, name));
  ipcMain.handle('skills:save', (_e, { charId, name, title, content } = {}) => ({ ok: true, ...skills.update(charId, { name, title, content }) }));
  ipcMain.handle('skills:research', (_e, { charId, topic } = {}) => {
    const t = String(topic || '').trim();
    return t ? researchSkill(charId, t) : { ok: false, error: 'اكتب الموضوع الأول.' };
  });
}
// الموظف يبحث على الويب ويحدّث ملف مهارة (بطلب من إسلام أو بالليل لوحده)
async function researchSkill(charId, t, { auto = false } = {}) {
  if (!useAgent(charId)) return { ok: false, error: 'البحث الذاتي بيشتغل للموظفين الشغالين بجد وعن طريق اشتراك Claude بس.' };
  if (!auto && agentJobs.has(charId)) return { ok: false, error: `${charName(charId)} شغال على حاجة تانية دلوقتي، جرّب بعد ما يخلص.` };
  const stamp = () => new Map(skills.list(charId).map((x) => [x.id, x.updatedAt]));
  const before = stamp();
  send('char:busy', { charId, busy: true, label: 'بيطوّر مهاراته...' });
  try {
    await agentChat(charId, [
      auto ? `وقت تطوير المهارات بالليل: ${t}` : `إسلام عايزك تطوّر مهاراتك في: ${t}`,
      '1) شوف skill_list، ولو فيه مهارة قريبة من الموضوع اقرا ملفها بـ Read علشان تحدّثها بدل ما تكررها.',
      '2) ابحث بـ WebSearch و WebFetch في مصادر موثوقة وحديثة، وركّز على اللي ينفع في السوق المصري.',
      '3) احفظ الخلاصة العملية (مقاسات، أرقام، خطوات) بأداة skill_update مع sources فيها اللينكات اللي استخدمتها فعلًا. لو بتحدّث مهارة موجودة ابعت المحتوى كامل، القديم الصح والجديد.',
      'ما تكتبش رقم أو معلومة مش لاقي ليها مصدر.',
    ].join('\n'), [], { session: false, model: 'sonnet', effort: 'medium', auto });
    const updated = [...stamp()].filter(([id, at]) => before.get(id) !== at).map(([id]) => id);
    return updated.length ? { ok: true, updated } : { ok: false, error: 'البحث خلص بس مفيش مهارة اتحفظت. جرّب تاني بموضوع أوضح.' };
  } catch (err) {
    return { ok: false, error: friendlyError(err) };
  } finally {
    send('char:busy', { charId, busy: false });
  }
}

function registerIpc() {
  registerWorkflowIpc();
  registerBoqIpc();
  registerWorkspaceIpc();
  ipcMain.handle('state:get', () => publicState());
  ipcMain.handle('update:get', () => updateInfo);

  ipcMain.handle('files:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'صور أو PDF', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf'] }],
    });
    if (r.canceled) return [];
    return copyIn(r.filePaths);
  });

  // ===== مكتبة الملفات =====
  ipcMain.handle('library:list', () => ({ files: library.list().slice().reverse(), categories: CATEGORIES }));
  ipcMain.handle('library:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'صور، PDF، إكسيل، نص', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf', ...[...TEXT_EXT, ...EXCEL_EXT].map((e) => e.slice(1))] }],
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('library:add', async (_e, { paths, category, project, note }) => {
    const added = (paths || []).map((p) => library.add(p, { category, project, note }));
    // الموظف المسؤول بيقرا كل ملف ويكتب ملخص ويقول في الجروب
    (async () => {
      for (const f of added) {
        const who = f.by;
        send('char:busy', { charId: who, busy: true, label: `بيقرا ${f.name}` });
        try {
          const { text } = await brain.readFile(who, f);
          f.summary = text;
          store.save();
          postToGroup(who, `📁 قريت "${f.name}"${f.project ? ` (${f.project})` : ''}:\n${text}`);
          notify(`${charName(who)} قرا ملف جديد`, f.name);
        } catch (err) {
          f.summary = '';
          store.save();
          postToGroup(who, `📁 استلمت "${f.name}"، بس مش قادر أقراه دلوقتي: ${friendlyError(err)}`);
        } finally {
          send('char:busy', { charId: who, busy: false });
          send('library:changed', {});
        }
      }
    })();
    return { ok: true, count: added.length };
  });
  ipcMain.handle('library:delete', (_e, id) => library.remove(id));
  ipcMain.handle('library:open', (_e, id) => {
    const f = library.list().find((x) => x.id === id);
    if (f) require('electron').shell.openPath(f.path);
    return !!f;
  });

  // ===== تحريك الشخصيات =====
  ipcMain.handle('pos:save', (_e, { id, x, y, z, mode }) => {
    if (!CHARACTERS.some((c) => c.id === id)) return false;
    if (mode === '3d') {
      store.data.positions3d = store.data.positions3d || {};
      store.data.positions3d[id] = { x: Number(x), y: Number(y), z: Number(z) };
      store.save();
      return true;
    }
    store.data.positions = store.data.positions || {};
    store.data.positions[id] = { x: Math.max(1, Math.min(99, Number(x))), y: Math.max(3, Math.min(99, Number(y))) };
    store.save();
    return true;
  });
  ipcMain.handle('pos:reset', () => { store.data.positions = {}; store.data.positions3d = {}; store.save(); return publicState(); });

  // ===== كلام الشخصيات مع بعض =====
  ipcMain.handle('chat:banter', async (_e, { a, b, situation }) => {
    const ca = CHARACTERS.find((c) => c.id === a);
    const cb = CHARACTERS.find((c) => c.id === b);
    if (!ca || !cb || a === b) return [];
    let lines = [];
    try { lines = await brain.banter(a, b, situation); } catch { lines = []; }
    if (lines.length < 2) {
      const pickL = (arr, d) => (arr?.length ? arr[Math.floor(Math.random() * arr.length)] : d);
      lines = [
        { who: a, text: pickL(ca.lines, `إزيك يا ${cb.name}؟ عامل إيه في الشغل النهارده؟ 😊`) },
        { who: b, text: pickL(cb.lines, `الحمد لله يا ${ca.name}، ماشية تمام 👌`) },
      ];
    }
    store.addActivity(a, `اتكلم مع ${cb.name}: ${lines[0].text.slice(0, 80)}`);
    return lines;
  });

  ipcMain.handle('chat:get', (_e, charId) => store.chat(charId).slice(-100));

  ipcMain.handle('chat:send', async (_e, { charId, text, files }) => {
    const char = CHARACTERS.find((c) => c.id === charId);
    if (!char) return { ok: false, error: 'الشخصية دي مش موجودة.' };
    const log = store.chat(charId);
    const prev = [...log].reverse().find((m) => m.role === 'char')?.text || '';
    log.push({ role: 'islam', text: text || '', files: files || [], at: Date.now() });
    store.save();

    // #تاسك #بوست #ابروف: البرنامج بينفذها على طول
    const acts = hashtagActions(charId, text, prev);
    if (acts.length && !stripTags(text).replace(/\s+/g, '') && !(files || []).length) {
      const reply = `تمام يا باشمهندس 👍\n${acts.map((a) => a.text).join('\n')}`;
      log.push({ role: 'char', text: reply, at: Date.now(), acts });
      store.save();
      return { ok: true, reply, acts, spentToday: store.spentToday() };
    }
    if (acts.length) text = `${text}\n\n(البرنامج سجّل لوحده: ${acts.map((a) => a.text).join('، ')}. التاسك هتشتغل لوحدها في التاسكات، فما تنفذهاش هنا في الشات. رد على باقي الكلام بس.)`;

    // سارة: "اعمليلي صورة/ريندر/تخيلي الأوضة دي..." تتعمل صورة بـ Gemini على طول (سارة مش وكيل Claude Code)
    const imgFiles = (files || []).filter((f) => f?.path && geminiImage.isImage(f.path) && fs.existsSync(f.path));
    if (charId === 'sarah' && getGeminiKey() && !useAgent(charId) && (/(صور[ةه]|صوره|ريندر|رندر|تخيّ?لي|اعمليلي شكل|صمميلي|غيّ?ري ستايل|مود ?بورد|render|image|photo)/i.test(text || '') || (imgFiles.length && /(عدّ?لي|غيّ?ري|خلّ?يها|اعملي|حوّ?لي|ستايل)/.test(text || '')))) {
      send('char:busy', { charId, busy: true, label: 'بتعمل صورة...' });
      try {
        const r = await makeImage('sarah', { prompt: stripTags(text || ''), images: imgFiles.map((f) => f.path), name: 'سارة' });
        const outs = r.files.map((f) => ({ name: path.basename(f), path: f }));
        const reply = `اتفضل يا باشمهندس 🎨 ${imgFiles.length ? 'دي الأوضة بعد التعديل اللي طلبته.' : 'دي الصورة اللي طلبتها.'} لو عايز أغير حاجة (ألوان، خامات، إضاءة) قولي وأعدلها.`;
        log.push({ role: 'char', text: reply, at: Date.now(), files: outs });
        store.save();
        return { ok: true, reply, files: outs, spentToday: store.spentToday() };
      } catch (err) {
        if (err.code !== 'CAP' && err.code !== 'NO_KEY') return { ok: false, error: `ما قدرتش أعمل الصورة: ${err.message}` };
      } finally { send('char:busy', { charId, busy: false }); }
    }

    // كريم: "ارسم على الأوتوكاد/السكتش اب" تروح لوضع الكمبيوتر على طول بدل الشات
    if (charId === 'kareem' && /(ارسم|إرسم|ارسملي|رسم|عدّ?ل|نفّ?ذ|اعمل)/.test(text || '') && /(اوتو ?كاد|أوتو ?كاد|الكاد|كاد|autocad|cad|سكتش|سكيتش|sketch ?up)/i.test(text || '')) {
      const r = startCadRun(stripTags(text || ''), (files || []).filter((f) => f && f.path && fs.existsSync(f.path)));
      const reply = r.ok
        ? 'حاضر يا باشمهندس 👷‍♂️ بدأت أشتغل على الكمبيوتر دلوقتي. تابع الخطوات والصور في تاب "🖥️ على الكمبيوتر".'
        : r.error;
      log.push({ role: 'char', text: reply, at: Date.now(), openTab: r.ok ? 'pc' : '' });
      store.save();
      return { ok: true, reply, openTab: r.ok ? 'pc' : '', spentToday: store.spentToday() };
    }

    const agent = useAgent(charId);
    send('char:busy', { charId, busy: true, label: agent ? 'شغال...' : 'بيكتب...' });
    const free = locks.hold(charId);
    try {
      if (agent) {
        const history = log.slice(0, -1).slice(-12).map(chatLine);
        // إسلام بعت الرقم اللي كان ناقص: نفكّر الموظف يكمّل الأمر المفتوح (لبتوع wa_send بس)
        const hint = skills.slotFillHint(charId, text, prev);
        const r = await agentChat(charId, hint ? `${hint}\n\n${text}` : text, files || [], { history });
        log.push({ role: 'char', text: r.text, at: Date.now(), files: r.outputs, steps: r.steps.slice(-40) });
        store.save();
        return { ok: true, reply: r.text, files: r.outputs, steps: r.steps.slice(-40), spentToday: store.spentToday() };
      }
      const { text: reply } = await brain.chat(charId, text, files);
      log.push({ role: 'char', text: reply, at: Date.now() });
      store.save();
      return { ok: true, reply, spentToday: store.spentToday() };
    } catch (err) {
      // من غير مفتاح أو بعد الحد اليومي: يرد برد متبرمج بدل ما يسكت
      const why = {
        NO_KEY: 'مفتاح Claude لسه مش متحط',
        CAP: 'الحد اليومي للصرف خلص',
        NO_CLI: 'Claude Code مش متسطب على الجهاز',
        NO_LOGIN: 'Claude Code مش متسجل دخول',
        SUB_LIMIT: 'استهلاك الاشتراك وصل للحد بتاعه',
      }[err.code];
      if (why) {
        const reply = `${scriptedReply(char, text)}\n\n(رد جاهز، علشان ${why}. ${err.code === 'NO_CLI' || err.code === 'NO_LOGIN' || err.code === 'NO_KEY' ? 'شوف الإعدادات ⚙️' : ''})`;
        log.push({ role: 'char', text: reply, at: Date.now(), scripted: true });
        store.save();
        return { ok: true, reply, scripted: true, spentToday: store.spentToday() };
      }
      return { ok: false, error: friendlyError(err) };
    } finally {
      free();
      send('char:busy', { charId, busy: false });
    }
  });

  // ===== كريم بيراجع لوح الشوب دروينج =====
  const REVIEW_SCHEMA = {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'رأيك العام في جملتين' },
      verdict: { type: 'string', enum: ['ok', 'minor', 'major'], description: 'ok = تنزل الورشة، minor = تعديلات بسيطة، major = لازم تتعدل قبل التنفيذ' },
      issues: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            sheet: { type: 'string', description: 'اسم/رقم اللوحة أو الصفحة' },
            severity: { type: 'string', enum: ['high', 'medium', 'low'] },
            issue: { type: 'string' },
            fix: { type: 'string' },
          },
          required: ['severity', 'issue', 'fix'],
        },
      },
      missing: { type: 'array', items: { type: 'string' }, description: 'مقاسات أو تفاصيل ناقصة' },
      questions: { type: 'array', items: { type: 'string' }, description: 'أسئلة محتاجة رد من إسلام أو العميل' },
    },
    required: ['summary', 'verdict', 'issues', 'missing', 'questions'],
  };
  if (!Array.isArray(store.data.reviews)) store.data.reviews = [];
  ipcMain.handle('reviews:list', () => store.data.reviews.slice(-40).reverse());
  ipcMain.handle('reviews:delete', (_e, id) => { store.data.reviews = store.data.reviews.filter((r) => r.id !== id); store.save(); return store.data.reviews.slice(-40).reverse(); });
  ipcMain.handle('reviews:start', (_e, { project, notes, files }) => {
    const rv = { id: `rv${Date.now()}`, project: String(project || ''), notes: String(notes || ''), files: files || [], at: Date.now(), status: 'running' };
    store.data.reviews.push(rv);
    store.save();
    send('char:busy', { charId: 'kareem', busy: true, label: 'بيراجع اللوح' });
    const prompt = [
      'إسلام باعتلك لوح شوب دروينج تراجعها قبل ما تنزل الورشة. افتح كل الملفات وبص على كل لوحة بالتفصيل.',
      rv.project ? `المشروع: ${rv.project}` : '',
      rv.notes ? `ملاحظات إسلام: ${rv.notes}` : '',
      '',
      'دوّر على:',
      '- مقاسات ناقصة أو مش متقفلة (مجموع المقاسات الجزئية مش مساوي للكلي).',
      '- تعارض بين المسقط والقطاعات والواجهات.',
      '- سُمك الخامات والتخانات والفواصل، وارتفاعات الكاونتر والدواليب والرفوف.',
      '- الأجهزة والمفصلات والمجاري والإكسسوارات ومكان الكهربا والسباكة.',
      '- أي حاجة الورشة هتسأل عليها أو هتغلط فيها.',
      '',
      'كل ملاحظة اكتبها واضحة للمهندس اللي هيعدّل: اللوحة فين، المشكلة، والتعديل المطلوب. ما تألفش مقاسات مش موجودة في اللوح.',
    ].filter((x) => x !== '').join('\n');
    brain.structured('kareem', prompt, REVIEW_SCHEMA, { effort: 'high', files: rv.files, timeoutMs: 20 * 60 * 1000 })
      .then((result) => {
        rv.result = result; rv.status = 'done';
        const n = (result.issues || []).length;
        store.addActivity('kareem', `راجع لوح ${rv.project || ''}: ${n} ملاحظة`);
        notify('📐 كريم خلّص المراجعة', `${rv.project || 'اللوح'}: ${n} ملاحظة، ${(result.missing || []).length} مقاس ناقص`);
      })
      .catch((err) => { rv.status = 'error'; rv.error = friendlyError(err); })
      .finally(() => { store.save(); send('char:busy', { charId: 'kareem', busy: false }); send('reviews:changed', rv.id); });
    return store.data.reviews.slice(-40).reverse();
  });

  // ===== كريم على الأوتوكاد والسكتش اب =====
  if (!Array.isArray(store.data.cadRuns)) store.data.cadRuns = [];
  const runsOut = () => store.data.cadRuns.slice(-15).reverse();
  ipcMain.handle('cad:state', async () => {
    const { acad, skp, skpInstalled, refreshSketchup } = cadBridge();
    try { refreshSketchup(); } catch { /* ignore */ }
    const [a, k] = await Promise.all([acad.status().catch((e) => ({ open: false, error: e.message })), skp.status()]);
    const lib = cadAssets().load(store.data.settings.cadAssetsDir || '');
    return { acad: a, skp: k, skpInstalled: skpInstalled(), running: !!cadJob, runs: runsOut(), win: process.platform === 'win32', assets: { dir: lib.dir, count: lib.assets.length, unmeasured: lib.assets.filter((x) => !x.width).length } };
  });
  // مكتبة البلوكات (dwg/skp) وفهرس assets_index.json
  ipcMain.handle('assets:pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'فولدر بلوكات الأوتوكاد والسكتش اب', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    store.data.settings.cadAssetsDir = r.filePaths[0]; store.save();
    try { const list = cadAssets().scan(r.filePaths[0]); return { ok: true, dir: r.filePaths[0], count: list.length }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:scan', async () => {
    const dir = store.data.settings.cadAssetsDir;
    if (!dir) return { ok: false, error: 'اختار فولدر البلوكات الأول.' };
    try {
      cadAssets().scan(dir);
      const { acad, skp } = cadBridge();
      const r = await cadAssets().measure(dir, { acad, skp });
      return { ok: true, count: r.assets.length, measured: r.dwg + r.skp, unmeasured: r.assets.filter((x) => !x.width).length, errors: r.errors };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:openIndex', () => { const dir = store.data.settings.cadAssetsDir; if (dir) shell.openPath(path.join(dir, cadAssets().INDEX)); return true; });
  ipcMain.handle('cad:install', () => cadBridge().installSketchup());
  ipcMain.handle('cad:stop', () => { if (cadJob?.child) { cadJob.stopped = true; try { cadJob.child.kill(); } catch { /* ignore */ } } return true; });
  ipcMain.handle('cad:delete', (_e, id) => { store.data.cadRuns = store.data.cadRuns.filter((r) => r.id !== id || r.status === 'running'); store.save(); return runsOut(); });
  ipcMain.handle('cad:open', (_e, p) => {
    const ok = typeof p === 'string' && (p.startsWith(path.join(store.dir, 'cad')) || p === 'backups');
    if (!ok || process.env.IBTKAR_NO_OPEN) return false;
    shell.openPath(p === 'backups' ? path.join(store.dir, 'cad', 'backups') : p);
    return true;
  });
  ipcMain.handle('cad:run', (_e, { request, files }) => startCadRun(String(request || '').trim(), (files || []).filter((f) => f && f.path && fs.existsSync(f.path))));

  // ===== تليجرام =====
  const tgId = (a) => (typeof a === 'object' && a ? a.charId : (TG_BOTS.includes(a) ? a : null)) || 'boussy';
  ipcMain.handle('tg:state', (_e, a) => { const id = tgId(a); return { ...tgOf(id).state(), charId: id, all: tgAll() }; });
  ipcMain.handle('tg:setToken', async (_e, a) => {
    const id = tgId(a); const token = typeof a === 'object' && a ? a.token : a;
    const bot = tgOf(id);
    bot.stop();
    setTgToken(String(token || '').trim(), id === 'boussy' ? null : id);
    store.save();
    await new Promise((ok) => setTimeout(ok, 300));
    if (getTgToken(id === 'boussy' ? null : id)) await bot.start();
    return { ...bot.state(), charId: id, all: tgAll() };
  });
  ipcMain.handle('tg:unpair', (_e, a) => { const id = tgId(a); tgOf(id).unpair(); return tgOf(id).state(); });
  ipcMain.handle('tg:forward', (_e, on) => { store.data.telegram = store.data.telegram || {}; store.data.telegram.forward = !!on; store.save(); return tg.state(); });
  ipcMain.handle('tg:test', async (_e, a) => { try { await tgOf(tgId(a)).send('✅ تجربة من مكتب ابتكار، البوت شغال.'); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; } });

  // ===== محمود بيقرا حسابات تطبيق ابتكار =====
  ipcMain.handle('accounts:get', () => accounts.summary);
  ipcMain.handle('accounts:pull', async () => {
    try {
      const s = await accounts.pullFirebase();
      store.addActivity('mahmoud', `سحب أرقام تطبيق ابتكار: على العملاء ${s.owesTotal.toLocaleString('en-US')} ج.م`);
      return { ok: true, summary: s };
    } catch (err) {
      return { ok: false, error: friendlyError(err), locked: err.code === 'LOCKED' };
    }
  });
  ipcMain.handle('accounts:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'نسخة من تطبيق ابتكار', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    try { return { ok: true, summary: accounts.importFile(r.filePaths[0]) }; } catch (err) { return { ok: false, error: friendlyError(err) }; }
  });

  // ===== سارة: أفكار تصميم ومود بورد =====
  const MOOD_SCHEMA = {
    type: 'object',
    properties: {
      concept: { type: 'string', description: 'اسم الكونسبت في كلمتين تلاتة' },
      story: { type: 'string', description: 'وصف الفكرة للعميل في ٣-٤ جمل' },
      mood: { type: 'array', items: { type: 'string' }, description: '٤-٦ كلمات بتوصف الإحساس' },
      palette: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, hex: { type: 'string', description: '#RRGGBB' }, use: { type: 'string' } }, required: ['name', 'hex', 'use'] } },
      materials: { type: 'array', items: { type: 'object', properties: { element: { type: 'string' }, material: { type: 'string' }, finish: { type: 'string' }, note: { type: 'string' } }, required: ['element', 'material', 'finish'] } },
      lighting: { type: 'array', items: { type: 'string' } },
      ideas: { type: 'array', items: { type: 'string' }, description: 'أفكار تنفيذية مميزة' },
      avoid: { type: 'array', items: { type: 'string' }, description: 'حاجات تتجنبها في المساحة دي' },
    },
    required: ['concept', 'story', 'mood', 'palette', 'materials', 'lighting', 'ideas'],
  };
  if (!Array.isArray(store.data.moods)) store.data.moods = [];
  const moodsList = () => store.data.moods.slice(-30).reverse();
  ipcMain.handle('moods:list', () => moodsList());
  ipcMain.handle('moods:delete', (_e, id) => { store.data.moods = store.data.moods.filter((m) => m.id !== id); store.save(); return moodsList(); });
  ipcMain.handle('moods:start', (_e, req) => {
    const m = { id: `md${Date.now()}`, req: { space: String(req.space || ''), size: String(req.size || ''), style: String(req.style || ''), budget: String(req.budget || ''), notes: String(req.notes || '') }, files: req.files || [], at: Date.now(), status: 'running' };
    store.data.moods.push(m);
    store.save();
    send('char:busy', { charId: 'sarah', busy: true, label: 'بتحضّر مود بورد' });
    const r = m.req;
    const prompt = [
      'إسلام عايز منك أفكار تصميم ومود بورد لمساحة عند عميل. اشتغلي كإنتيريور ديزاينر بخبرتك في السوق المصري.',
      `- المساحة: ${r.space || 'مش محددة'}`, r.size ? `- المقاس: ${r.size}` : '', r.style ? `- الستايل: ${r.style}` : '- الستايل: اقترحي الأنسب',
      r.budget ? `- الميزانية: ${r.budget}` : '', r.notes ? `- ملاحظات العميل: ${r.notes}` : '',
      m.files.length ? '- مرفق صور للمساحة الحالية، بصي عليها الأول وخلي الأفكار مناسبة ليها.' : '',
      '',
      'الخامات تكون متاحة في مصر (HPL، أكريليك، قشرة طبيعي، بورسلين، رخام، كوارتز، جبس بورد، ورق حائط...). الألوان hex حقيقية ومتناسقة (٥ ألوان). كل الكلام بالعربي المصري المهني.',
    ].filter(Boolean).join('\n');
    brain.structured('sarah', prompt, MOOD_SCHEMA, { effort: 'medium', files: m.files, timeoutMs: 10 * 60 * 1000 })
      .then(async (result) => {
        m.result = result;
        // صور حقيقية للمود بورد بـ Gemini (لو فيه مفتاح): كونسبت للمساحة + لوحة خامات
        if (getGeminiKey()) {
          send('char:busy', { charId: 'sarah', busy: true, label: 'بترسم صور المود بورد' });
          const pal = (result.palette || []).map((c) => `${c.name} ${c.hex}`).join(', ');
          const mats = (result.materials || []).map((x) => `${x.element}: ${x.material} ${x.finish}`).join('; ');
          const base = `Interior design concept "${result.concept}" for: ${r.space}${r.size ? ` (${r.size})` : ''}. Style: ${r.style || 'designer choice'}. Mood: ${(result.mood || []).join(', ')}. Color palette: ${pal}. Materials: ${mats}. Lighting: ${(result.lighting || []).join('; ')}. Egyptian upscale apartment context, materials available in Egypt.`;
          const shots = [
            { name: 'كونسبت', prompt: `${base}\nPhotorealistic interior render of the space, eye-level wide angle, natural daylight plus the described lighting.`, images: (m.files || []).map((f) => f.path || f) },
            { name: 'مود-بورد', prompt: `${base}\nA clean flat-lay interior mood board on a neutral background: material samples, fabric swatches, color chips of the palette, a small furniture cutout and a lighting fixture. No text.`, images: [] },
          ];
          m.images = [];
          for (const sh of shots) {
            try { const g = await makeImage('sarah', { ...sh, aspect: '4:3' }); m.images.push(...g.files); } catch (e) { m.imageError = e.message; if (e.code === 'CAP' || e.code === 'NO_KEY' || e.code === 'AUTH') break; }
          }
        }
        m.status = 'done'; store.addActivity('sarah', `عملت مود بورد: ${result.concept}`); notify('🎨 سارة جهزت المود بورد', `${r.space}: ${result.concept}`);
      })
      .catch((err) => { m.status = 'error'; m.error = friendlyError(err); })
      .finally(() => { store.save(); send('char:busy', { charId: 'sarah', busy: false }); send('moods:changed', m.id); });
    return moodsList();
  });

  // ===== متابعة المشاريع =====
  ipcMain.handle('projects:state', () => projectsState());
  ipcMain.handle('projects:extras', (_e, id) => projectExtras(id));
  ipcMain.handle('projects:planAdd', (_e, { id, item }) => { projects.addPlan(id, item); return projectsState(); });
  ipcMain.handle('projects:planUpdate', (_e, { id, itemId, patch }) => { projects.updatePlan(id, itemId, patch || {}); return projectsState(); });
  ipcMain.handle('projects:planRemove', (_e, { id, itemId }) => { projects.removePlan(id, itemId); return projectsState(); });
  ipcMain.handle('projects:planTask', (_e, { id, itemId }) => {
    const p = projects.get(id); const it = p?.plan?.find((x) => x.id === itemId);
    if (!it) return { ok: false, error: 'البند مش موجود' };
    if (it.taskId) return { ok: false, error: 'البند ده نازل تاسك خلاص' };
    try { planToTask(p, it); return { ok: true, state: projectsState() }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('projects:planAi', (_e, id) => {
    const p = projects.get(id);
    if (!p) return { ok: false };
    const t = newTask({ charId: 'boussy', by: 'islam', from: 'project', files: [], title: `خطة عمل: ${p.name}`.slice(0, 90), details: [
      `اعملي خطة عمل لمشروع "${p.name}"${p.client ? ` (العميل: ${p.client})` : ''}${p.location ? ` في ${p.location}` : ''}${p.dueAt ? `، والتسليم ${new Date(p.dueAt).toLocaleDateString('ar-EG')}` : ''}.`,
      `المشروع دلوقتي في مرحلة ${require('./src/projects').STAGES[p.stage].label}.${p.notes ? ` ملاحظات: ${p.notes}` : ''}`,
      'استخدمي أداة project_plan_add وحطي البنود (من ٦ لـ ١٥ بند): كل بند بعنوان واضح، والمرحلة، والمسؤول (kareem للرسومات والشوب دروينج والكميات، kiro للتصوير والبوستات، mohra لمتابعة العميل والمعاينات، mahmoud للفلوس والتحصيل، boussy للتنسيق، أو اسم صنايعي/مقاول من برا لو الشغل في الموقع)، وميعاد منطقي قبل التسليم.',
      'بعد ما تخلصي اكتبي ملخص الخطة في سطور قليلة. ما تنزليش تاسكات، إسلام هو اللي بينزلها من صفحة المشروع.',
    ].join('\n') });
    return { ok: true, taskId: t.id };
  });
  ipcMain.handle('projects:save', (_e, p) => { const x = projects.save(p); return { id: x.id, state: projects.state() }; });
  ipcMain.handle('projects:delete', (_e, id) => { projects.remove(id); return projects.state(); });
  ipcMain.handle('projects:stage', (_e, { id, stage }) => { const p = projects.setStage(id, stage); if (p) store.addActivity('boussy', `${p.name}: دخل مرحلة ${require('./src/projects').STAGES[p.stage].label}`); return projects.state(); });
  ipcMain.handle('projects:finish', (_e, { id, done }) => { const p = projects.finish(id, done); if (p && done) postToGroup('boussy', `مشروع ${p.name} اتسلم ✅ مبروك يا جماعة 🤍`); return projects.state(); });
  ipcMain.handle('projects:contacted', (_e, { id, note }) => { projects.contacted(id, note); return projects.state(); });
  ipcMain.handle('projects:log', (_e, { id, text }) => { projects.addLog(id, text); return projects.state(); });
  ipcMain.handle('projects:rules', (_e, r) => { projects.setRules(r); return projects.state(); });
  ipcMain.handle('projects:addPhotos', async (_e, { id, caption }) => {
    const r = await dialog.showOpenDialog(win, { title: 'صور المشروع', properties: ['openFile', 'multiSelections'], filters: [{ name: 'صور', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] });
    if (r.canceled || !r.filePaths.length) return projects.state();
    projects.addPhotos(id, r.filePaths, caption);
    return projects.state();
  });
  ipcMain.handle('site:list', (_e, projectId) => siteReports.list(projectId));
  ipcMain.handle('site:get', (_e, id) => { const r = siteReports.get(id); return r ? { ...r, photos: siteReports.photos(r).map((x) => x.path) } : null; });
  ipcMain.handle('site:create', async (_e, { projectId, notes }) => { try { return await writeSiteReport(siteReports.addNotes(projectId, notes)); } catch (err) { return { ok: false, error: err.message }; } });
  ipcMain.handle('site:rewrite', (_e, id) => { const r = siteReports.get(id); return r ? writeSiteReport(r) : { ok: false, error: 'التقرير مش موجود.' }; });
  ipcMain.handle('site:update', (_e, { id, patch }) => { const r = siteReports.get(id); if (!r || r.status === 'approved') return false; const before = r.written ? siteReports.text(r) : ''; siteReports.update(id, patch); learn.edit('kareem', id, 'تقرير موقع يومي', before, siteReports.text(r)); return true; });
  ipcMain.handle('site:approve', (_e, id) => { siteReports.approve(id); return projectsState(); });
  ipcMain.handle('site:text', (_e, id) => { const r = siteReports.get(id); return r ? `تقرير موقع ${projects.get(r.projectId)?.name || ''} · ${r.date}\n\n${siteReports.text(r)}` : ''; });
  ipcMain.handle('site:remove', (_e, id) => { siteReports.remove(id); return true; });
  ipcMain.handle('site:pdf', async (_e, id) => {
    const r = siteReports.get(id);
    if (!r) return { ok: false, error: 'التقرير مش موجود.' };
    try {
      const logo = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'assets', 'logo.png')).toString('base64')}`;
      const name = `تقرير موقع ${projects.get(r.projectId)?.name || ''} ${r.date}`.replace(/[\\/:*?"<>|]/g, ' ').trim();
      const out = path.join(siteReports.dir, `${name}.pdf`);
      await htmlToPdf(siteReports.html(r, logo, siteReports.photos(r).map((x) => smallImage(x.path))), out);
      if (!process.env.IBTKAR_NO_OPEN) shell.openPath(out);
      return { ok: true, path: out };
    } catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
  ipcMain.handle('projects:removePhoto', (_e, { id, path: p }) => { projects.removePhoto(id, p); return projects.state(); });
  ipcMain.handle('projects:openPhoto', (_e, p) => { if (p && p.startsWith(projects.dir)) shell.openPath(p); return true; });

  // ===== عروض الأسعار =====
  ipcMain.handle('quotes:state', () => quotes.state());
  ipcMain.handle('quotes:prices', (_e, { prices, company }) => { quotes.setPrices(prices, company); return quotes.state(); });
  ipcMain.handle('quotes:delete', (_e, id) => { quotes.remove(id); return quotes.state(); });
  ipcMain.handle('quotes:save', (_e, q) => ({ quote: quotes.save(q), state: quotes.state() }));
  ipcMain.handle('quotes:draft', async (_e, description) => {
    send('char:busy', { charId: 'mahmoud', busy: true, label: 'بيحسب عرض السعر' });
    try {
      const d = await quotes.draft(brain, description);
      store.addActivity('mahmoud', `حسب عرض سعر: ${String(d.title || description).slice(0, 60)}`);
      return { ok: true, draft: d };
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    } finally {
      send('char:busy', { charId: 'mahmoud', busy: false });
    }
  });
  ipcMain.handle('quotes:pdf', async (_e, q) => {
    const saved = quotes.save(q);
    const logo = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'assets', 'logo.png')).toString('base64')}`;
    const html = quotes.html(saved, logo);
    const tmp = path.join(quotes.dir, `${saved.id}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    try {
      await w.loadFile(tmp);
      const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'none' } });
      const safe = `${saved.no} ${saved.client || ''}`.replace(/[\\/:*?"<>|]/g, ' ').trim();
      const out = path.join(quotes.dir, `${safe}.pdf`);
      fs.writeFileSync(out, pdf);
      saved.pdf = out;
      quotes.save(saved);
      if (!process.env.IBTKAR_NO_OPEN) shell.openPath(out);
      return { ok: true, path: out, state: quotes.state() };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    } finally {
      w.destroy();
      fs.rm(tmp, { force: true }, () => {});
    }
  });
  ipcMain.handle('quotes:open', (_e, id) => {
    const q = store.data.quotes.find((x) => x.id === id);
    if (q?.pdf && fs.existsSync(q.pdf)) { shell.openPath(q.pdf); return true; }
    return false;
  });
  ipcMain.handle('quotes:folder', () => shell.openPath(quotes.dir));

  // ملفات الموظفين عند زيكو: إسلام يقدر يعدّل المؤهلات والوصف الوظيفي
  ipcMain.handle('cv:save', (_e, { id, data }) => {
    if (!CHARACTERS.some((c) => c.id === id)) return publicState();
    const list = (v) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean);
    store.data.cv = store.data.cv || {};
    store.data.cv[id] = {
      jd: list(data.jd), education: list(data.education), certificates: list(data.certificates),
      tools: list(data.tools), languages: list(data.languages),
      experience: String(data.experience || '').trim(), department: String(data.department || '').trim(),
      reportsTo: String(data.reportsTo || '').trim(), since: Number(data.since) || undefined,
    };
    store.save();
    return publicState();
  });
  ipcMain.handle('cv:reset', (_e, id) => { if (store.data.cv) delete store.data.cv[id]; store.save(); return publicState(); });

  // ===== مكالمة Gemini Live: صوت مباشر في الاتجاهين + أدوات المكتب =====
  let live = null; // { s: LiveSession, charId, inBuf, outBuf, startedAt, billed }
  const liveEvent = (o) => send('live:event', o);
  const liveFlush = () => {
    if (!live) return;
    const log = store.chat(live.charId);
    const a = live.inBuf.trim(); const b = live.outBuf.trim();
    if (a) log.push({ role: 'islam', text: a, at: Date.now(), voice: true, live: true });
    if (b) log.push({ role: 'char', text: b, at: Date.now(), voice: true, live: true });
    if (a || b) store.save();
    live.inBuf = ''; live.outBuf = '';
  };
  const liveBill = () => {
    if (!live) return;
    const usd = live.s.usd();
    const d = usd - live.billed;
    if (d > 0) { live.billed = usd; store.addSpend(d); }
  };
  const liveEnd = (why) => {
    if (!live) return;
    const L = live;
    liveFlush(); liveBill();
    const g = store.data.spend[`gemini:${store.today()}`];
    if (g && typeof g === 'object') { g.usd = Math.round((g.usd + L.billed) * 1e6) / 1e6; store.save(); }
    live = null;
    L.free();
    try { L.s.close(); } catch { /* ignore */ }
    clearInterval(L.timer);
    liveEvent({ type: 'end', why: why || '' });
  };
  ipcMain.handle('live:start', async (_e, { charId } = {}) => {
    const char = CHARACTERS.find((c) => c.id === charId);
    if (!char) return { ok: false, error: 'الشخصية دي مش موجودة.' };
    let key;
    try { key = geminiGuard(); } catch (e) { return { ok: false, error: e.message, code: e.code }; }
    if (live) liveEnd('new');
    const state = store.charState(charId, char);
    const hist = store.chat(charId).filter((m) => m.text && (m.role === 'islam' || m.role === 'char')).slice(-10);
    const system = [
      buildVoiceSystem(char, state, geminiLive.LIVE_RULES, 10),
      hist.length ? `\n## آخر كلام بينك وبين إسلام (للسياق بس)\n${hist.map((m) => `${m.role === 'islam' ? 'إسلام' : char.name}: ${String(m.text).slice(0, 400)}`).join('\n')}` : '',
      `\nالنهارده ${new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}، والساعة ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}.`,
    ].join('\n');
    const s = new geminiLive.LiveSession({ key, model: gModel('live'), voice: geminiLive.voiceOf(charId), system, tools: geminiLive.toolsFor(charId) });
    live = { s, charId, inBuf: '', outBuf: '', startedAt: Date.now(), billed: 0, free: locks.hold(charId) };
    const L = live;
    store.addGemini('live', 0);
    s.on('audio', (a) => { if (live === L) liveEvent({ type: 'audio', data: a.data, rate: a.rate }); });
    s.on('inText', (t) => { if (live !== L) return; if (L.outBuf.trim()) liveFlush(); L.inBuf += t; liveEvent({ type: 'inText', text: t }); });
    s.on('outText', (t) => { if (live !== L) return; L.outBuf += t; liveEvent({ type: 'outText', text: t }); });
    s.on('interrupted', () => { if (live !== L) return; liveFlush(); liveEvent({ type: 'interrupted' }); });
    s.on('turnComplete', () => { if (live !== L) return; liveFlush(); liveBill(); liveEvent({ type: 'turnComplete', spentToday: store.spentToday() }); });
    s.on('goAway', () => liveEvent({ type: 'note', text: 'المكالمة هتقفل خلال لحظات (حد Gemini للمكالمة الواحدة). افتحها تاني لو محتاج.' }));
    s.on('toolCall', async (calls) => {
      const out = [];
      for (const fc of calls) {
        liveEvent({ type: 'tool', name: fc.name });
        try { out.push({ id: fc.id, name: fc.name, result: await officeTool(charId, fc.name, fc.args || {}) }); }
        catch (e) { out.push({ id: fc.id, name: fc.name, error: e.message }); }
      }
      if (live === L) s.sendToolResponses(out);
    });
    s.on('error', (e) => { if (live === L) liveEvent({ type: 'error', error: e.message }); });
    s.on('close', ({ code, reason, byUs }) => {
      if (live !== L || byUs) return;
      const msg = code === 1008 || /key|auth|permission/i.test(reason) ? `Gemini رفض المكالمة: ${reason || 'المفتاح أو الموديل'}` : reason ? `المكالمة قفلت: ${reason}` : 'المكالمة قفلت.';
      liveEnd(msg);
    });
    const ok = await new Promise((resolve) => {
      const t = setTimeout(() => resolve({ ok: false, error: 'Gemini Live ما ردش. اتأكد من النت والموديل في الإعدادات.' }), 15000);
      s.once('ready', () => { clearTimeout(t); resolve({ ok: true }); });
      s.once('close', ({ reason }) => { clearTimeout(t); resolve({ ok: false, error: reason ? `Gemini: ${reason}` : 'Gemini قفل الاتصال. اتأكد من المفتاح والموديل.' }); });
      try { s.start(); } catch (e) { clearTimeout(t); resolve({ ok: false, error: e.message }); }
    });
    if (!ok.ok) { if (live === L) { live = null; try { s.close(); } catch { /* ignore */ } } return ok; }
    // الحد اليومي بيتراجع كل ١٥ ثانية أثناء المكالمة
    L.timer = setInterval(() => {
      if (live !== L) return;
      liveBill();
      if (store.spentToday() >= (Number(store.data.settings.dailyCapUsd) || 0)) liveEnd('وصلنا للحد الأقصى للصرف النهارده، فقفلت المكالمة.');
    }, 15000);
    return { ok: true, voice: geminiLive.voiceOf(charId), model: gModel('live') };
  });
  ipcMain.on('live:audio', (_e, buf) => {
    if (!live?.s.ready || !buf) return;
    live.s.sendAudio(Buffer.from(buf).toString('base64'));
  });
  ipcMain.handle('live:stop', () => { liveEnd(''); return true; });

  // المكالمة: الرد بيوصل حتة حتة علشان الصوت يبدأ على طول
  ipcMain.handle('chat:voice', async (_e, { charId, text, reqId }) => {
    const char = CHARACTERS.find((c) => c.id === charId);
    if (!char) return { ok: false, error: 'الشخصية دي مش موجودة.' };
    const log = store.chat(charId);
    log.push({ role: 'islam', text: text || '', at: Date.now(), voice: true });
    store.save();
    send('char:busy', { charId, busy: true, label: 'بيرد عليك...' });
    const free = locks.hold(charId);
    try {
      const { text: reply } = await brain.voiceChat(charId, text, (d) => send('chat:delta', { reqId, text: d }));
      log.push({ role: 'char', text: reply, at: Date.now(), voice: true });
      store.save();
      return { ok: true, reply, spentToday: store.spentToday() };
    } catch (err) {
      if (['NO_KEY', 'CAP', 'NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) {
        const reply = scriptedReply(char, text);
        log.push({ role: 'char', text: reply, at: Date.now(), scripted: true });
        store.save();
        send('chat:delta', { reqId, text: reply });
        return { ok: true, reply, scripted: true, note: friendlyError(err), spentToday: store.spentToday() };
      }
      return { ok: false, error: friendlyError(err) };
    } finally {
      free();
      send('char:busy', { charId, busy: false });
    }
  });

  // ===== جروب ابتكار =====
  ipcMain.handle('group:get', () => store.data.group.slice(-150));
  ipcMain.handle('group:clear', () => { store.data.group = []; store.save(); return true; });
  ipcMain.handle('group:send', async (_e, { text, files }) => {
    const msg = { who: 'islam', text: text || '', files: files || [], at: Date.now() };
    store.data.group.push(msg);
    if (store.data.group.length > 500) store.data.group.splice(0, store.data.group.length - 500);
    store.save();
    const responders = pickResponders(text || '');
    // الردود بتيجي واحد ورا التاني، وكل رد بيتبعت للواجهة أول ما يخلص
    (async () => {
      for (const id of responders) {
        const char = CHARACTERS.find((c) => c.id === id);
        send('char:busy', { charId: id, busy: true, label: 'بيكتب في الجروب...' });
        send('group:typing', { charId: id, on: true });
        let reply;
        let scripted = false;
        try {
          ({ text: reply } = await locks.during(id, () => brain.groupReply(id, store.data.group, id === responders[0] ? files : [])));
        } catch (err) {
          reply = scriptedReply(char, text);
          scripted = true;
          if (!['NO_KEY', 'CAP', 'NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) console.error('group reply failed', err);
        } finally {
          send('char:busy', { charId: id, busy: false });
          send('group:typing', { charId: id, on: false });
        }
        const m = { who: id, text: reply, at: Date.now(), scripted };
        store.data.group.push(m);
        store.save();
        send('group:msg', m);
        notify(`${char.name} في جروب ابتكار`, reply, { onlyIfAway: true });
      }
    })();
    return { ok: true, responders };
  });

  ipcMain.handle('chat:clear', (_e, charId) => { store.data.chats[charId] = []; if (store.data.sessions) delete store.data.sessions[charId]; skills.clearContext(charId); store.save(); return true; });
  ipcMain.handle('chat:stop', (_e, charId) => { try { agentJobs.get(charId)?.kill(); } catch { /* ignore */ } return true; });
  // فتح ملف طلّعه موظف (من فولدرات البرنامج بس)
  ipcMain.handle('file:open', (_e, p) => {
    const ok = typeof p === 'string' && [path.join(store.dir, 'workspace'), store.filesDir, path.join(store.dir, 'cad')].some((d) => path.resolve(p).startsWith(d + path.sep));
    if (!ok || process.env.IBTKAR_NO_OPEN) return false;
    shell.openPath(p);
    return true;
  });
  ipcMain.handle('file:show', (_e, p) => {
    const ok = typeof p === 'string' && [path.join(store.dir, 'workspace'), store.filesDir].some((d) => path.resolve(p).startsWith(d + path.sep));
    if (ok && !process.env.IBTKAR_NO_OPEN) shell.showItemInFolder(p);
    return ok;
  });

  ipcMain.handle('task:create', (_e, payload) => newTask({ ...payload, by: 'islam' }));
  // تعديل تاسك من الكالندر (العنوان، الموظف، ميعاد التسليم، التكرار، تليجرام)
  ipcMain.handle('task:update', (_e, { id, ...patch }) => {
    const t = store.data.tasks.find((x) => x.id === id);
    if (!t) return { ok: false, error: 'التاسك مش موجود' };
    const wasTpl = isTemplate(t);
    if (patch.title !== undefined && String(patch.title).trim()) t.title = String(patch.title).trim().slice(0, 140);
    if (patch.details !== undefined) t.details = String(patch.details);
    if (patch.charId && CHARACTERS.some((c) => c.id === patch.charId)) t.charId = patch.charId;
    if (patch.speed && SPEEDS[patch.speed]) t.speed = patch.speed;
    if (patch.paused !== undefined) t.paused = !!patch.paused;
    Object.assign(t, taskFields(patch));
    if (isTemplate(t)) {
      if (!wasTpl) t.status = 'scheduled';
      t.action = t.action || 'run';
      t.nextAt = recur.next(t.recurrence);
    } else if (wasTpl) { t.status = 'approved'; t.nextAt = null; }
    if (patch.dueAt !== undefined) t.dueWarned = false;
    t.updatedAt = Date.now();
    store.save(); send('tasks:changed', t);
    return { ok: true, task: t };
  });
  // موافقة على تاسك متكرر اقترحه حد من الفريق
  ipcMain.handle('task:schedule', (_e, { id, ok }) => {
    const t = store.data.tasks.find((x) => x.id === id);
    if (!t || !isTemplate(t)) return { ok: false };
    t.status = ok ? 'scheduled' : 'rejected'; t.nextAt = ok ? recur.next(t.recurrence) : null; t.updatedAt = Date.now();
    store.save(); send('tasks:changed', t);
    store.addActivity(t.charId, ok ? `إسلام وافق على التاسك المتكرر "${t.title}"` : `إسلام رفض التاسك المتكرر "${t.title}"`);
    return { ok: true };
  });
  ipcMain.handle('task:fireNow', (_e, id) => { const t = store.data.tasks.find((x) => x.id === id); if (!t || !isTemplate(t)) return { ok: false }; fireTemplate(t, Date.now()); return { ok: true }; });
  // مواعيد التاسكات المتكررة في فترة (للكالندر)
  ipcMain.handle('cal:range', (_e, { from, to }) => {
    const out = [];
    for (const t of store.data.tasks) {
      if (!isTemplate(t) || !['scheduled', 'proposed'].includes(t.status) || t.paused) continue;
      for (const at of recur.between(t.recurrence, Math.max(from, t.createdAt - 864e5), to)) out.push({ taskId: t.id, at });
    }
    return out;
  });
  ipcMain.handle('task:runNow', (_e, id) => { const t = store.data.tasks.find((x) => x.id === id); if (t && t.status === 'queued') { t.speed = 'mid2'; delete t.bg; runTask(t); } return true; });
  // زرار "تاسك" جنب نقطة في رد الموظف
  ipcMain.handle('task:fromLine', (_e, { charId, line, context }) => {
    const t = newTask({ charId, title: String(line || '').replace(/[*_#>`]/g, '').trim().slice(0, 90), details: context ? `اتفقنا عليها في الشات. الكلام كان:\n${String(context).slice(0, 2500)}` : '', files: [], by: 'islam', from: 'chat' });
    return t;
  });
  ipcMain.handle('approval:add', (_e, { kind, charId, text }) => addApproval(kind === 'post' ? 'post' : 'approve', charId, text, 'button'));
  ipcMain.handle('meeting:list', () => (store.data.meetings || []).slice(-30).map(({ log, ...m }) => ({ ...m, lines: log.length })));
  ipcMain.handle('meeting:get', (_e, id) => meetingById(id) || null);
  ipcMain.handle('meeting:start', (_e, { kind, members, topic }) => {
    const ids = (members || []).filter((x) => CHARACTERS.some((c) => c.id === x));
    if (!ids.length) return { ok: false, error: 'اختار مين هيحضر.' };
    const m = { id: `mt${Date.now()}`, kind: kind === 'one' ? 'one' : 'team', members: kind === 'one' ? ids.slice(0, 1) : ids, topic: String(topic || '').trim(), at: Date.now(), status: 'open', log: [] };
    (store.data.meetings || (store.data.meetings = [])).push(m);
    if (store.data.meetings.length > 100) store.data.meetings.splice(0, store.data.meetings.length - 100);
    store.save();
    store.addActivity(m.kind === 'one' ? m.members[0] : 'boussy', m.kind === 'one' ? `دخل اجتماع ون تو ون مع إسلام${m.topic ? `: ${m.topic}` : ''}` : `اجتماع الفريق بدأ${m.topic ? `: ${m.topic}` : ''}`);
    // افتتاحية: بوسي في اجتماع الفريق، أو الشخص نفسه في الون تو ون
    meetingTurn(m, [m.kind === 'one' ? m.members[0] : (m.members.includes('boussy') ? 'boussy' : m.members[0])]);
    return { ok: true, meeting: m };
  });
  ipcMain.handle('meeting:say', (_e, { id, text }) => {
    const m = meetingById(id);
    if (!m || m.status !== 'open') return { ok: false, error: 'الاجتماع ده خلص.' };
    const t = String(text || '').trim();
    if (!t) return { ok: false };
    const lastSpeaker = [...m.log].reverse().find((x) => x.who !== 'islam' && x.who !== 'system')?.who || m.members[0];
    m.log.push({ who: 'islam', text: t, at: Date.now() });
    store.save();
    // الهاشتاجات: لمين؟ اللي اتذكر اسمه في السطر، وإلا آخر واحد اتكلم
    const acts = [];
    for (const line of t.split('\n')) {
      if (!line.includes('#')) continue;
      const target = mentioned(line, m.members)[0] || lastSpeaker;
      const prev = [...m.log].reverse().find((x) => x.who === target)?.text || '';
      acts.push(...hashtagActions(target, line, prev, 'meeting'));
    }
    if (acts.length) {
      const msg = { who: 'system', text: acts.map((a) => a.text).join('\n'), at: Date.now() };
      m.log.push(msg); store.save(); send('meeting:msg', { id: m.id, msg });
    }
    if (acts.length && !stripTags(t).replace(/\s+/g, '')) return { ok: true, acts };
    const named = mentioned(t, m.members);
    const responders = m.kind === 'one' ? m.members : named.length ? named : [...m.members].sort((a, b) => (a === 'boussy' ? -1 : b === 'boussy' ? 1 : 0)).slice(0, 4);
    meetingTurn(m, responders);
    return { ok: true, acts };
  });
  ipcMain.handle('meeting:end', async (_e, id) => {
    const m = meetingById(id);
    if (!m) return { ok: false, error: 'مش لاقي الاجتماع.' };
    m.status = 'ended'; m.endedAt = Date.now(); store.save();
    if (m.log.filter((x) => x.who === 'islam').length === 0) return { ok: true, meeting: m };
    try {
      m.minutes = await brain.meetingMinutes(m);
      (m.minutes.tasks || []).forEach((tk, i) => { tk.i = i; });
      store.save();
      store.addActivity(m.minutes.writer, `كتب محضر الاجتماع${m.topic ? `: ${m.topic}` : ''}`);
      return { ok: true, meeting: m };
    } catch (err) {
      return { ok: false, error: friendlyError(err), meeting: m };
    }
  });
  ipcMain.handle('meeting:task', (_e, { id, i }) => {
    const m = meetingById(id);
    const tk = m?.minutes?.tasks?.[i];
    if (!tk || tk.taskId) return { ok: false };
    const t = newTask({ charId: tk.to, title: tk.title, details: `${tk.details}\n\n(من محضر اجتماع${m.topic ? ` "${m.topic}"` : ''})`, files: [], by: 'islam', from: 'meeting' });
    tk.taskId = t.id; store.save();
    return { ok: true };
  });
  ipcMain.handle('event:add', (_e, ev) => { try { return { ok: true, ev: addEvent({ ...ev, by: 'islam', status: 'ok' }) }; } catch (err) { return { ok: false, error: err.message }; } });
  ipcMain.handle('event:update', (_e, { id, ...patch }) => {
    const e = (store.data.events || []).find((x) => x.id === id);
    if (!e) return null;
    if (patch.status) e.status = patch.status;
    if (patch.at && !isNaN(new Date(patch.at))) { e.at = new Date(patch.at).getTime(); e.r30 = false; e.r0 = false; }
    if (patch.title) e.title = String(patch.title);
    store.save(); send('events:changed', e);
    if (patch.status === 'ok') store.addActivity(e.by !== 'islam' ? e.by : 'simo', `إسلام وافق على ميعاد: ${e.title} ✅`);
    return e;
  });
  ipcMain.handle('event:remove', (_e, id) => { store.data.events = (store.data.events || []).filter((x) => x.id !== id); store.save(); send('events:changed', {}); return true; });
  ipcMain.handle('wa:show', () => { store.data.settings.waOn = true; store.save(); wa.show(); return true; });
  ipcMain.handle('wa:state', () => wa.state());
  // كتالوج الموردين
  ipcMain.handle('sup:list', () => ({ list: suppliers.list().map(supPublic), cats: SUP_CATS }));
  ipcMain.handle('sup:pickImages', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'صور بوستات الموردين', properties: ['openFile', 'multiSelections'], filters: [{ name: 'صور', extensions: SUP_IMG.map((e) => e.slice(1)) }] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('sup:addImage', async (_e, { path: p, caption }) => {
    if (!p || !fs.existsSync(p)) return { ok: false, error: 'الصورة مش موجودة' };
    const text = await supplierFromImage(p, caption || '#مورد', 'app');
    return { ok: !/^معلش/.test(text), text };
  });
  ipcMain.handle('sup:addPhoto', (_e, { id, path: p }) => { const s = suppliers.addImage(id, p); send('suppliers:changed', {}); return s ? supPublic(s) : null; });
  ipcMain.handle('sup:update', (_e, { id, patch }) => { const s = suppliers.update(id, patch || {}); send('suppliers:changed', {}); return s ? supPublic(s) : null; });
  ipcMain.handle('sup:delete', (_e, id) => { const ok = suppliers.remove(id); send('suppliers:changed', {}); return ok; });
  ipcMain.handle('sup:search', async (_e, q) => {
    try {
      const r = await suppliers.search(brain, String(q || ''));
      return { ok: true, note: r.note, results: r.results.map((x) => ({ reason: x.reason, s: supPublic(x.s) })) };
    } catch (err) {
      // لو Claude مش متاح نرجع بحث الكلمات العادي
      const quick = suppliers.quick(q).slice(0, 5);
      return { ok: quick.length > 0, error: friendlyError(err), note: quick.length ? 'ده بحث بالكلمات بس (بوسي مش متاحة دلوقتي)' : '', results: quick.map((s) => ({ reason: '', s: supPublic(s) })) };
    }
  });
  ipcMain.handle('sup:open', (_e, file) => { if (file && file.startsWith(suppliers.dir)) shell.openPath(file); return true; });
  ipcMain.handle('wg:list', () => ({ groups: wgList(), types: WG_TYPES, projects: projects.list().map((p) => ({ id: p.id, name: p.name })) }));
  ipcMain.handle('wg:chats', async (_e, q) => {
    try { return { ok: true, chats: q ? await wa.search(String(q)) : await wa.chats(80) }; } catch (err) { return { ok: false, chats: [], error: friendlyError(err) }; }
  });
  ipcMain.handle('wg:save', (_e, g) => {
    const L = wgList();
    const i = L.findIndex((x) => x.id === g.id);
    const clean = { id: g.id || `wg${Date.now()}${Math.random().toString(36).slice(2, 5)}`, chat: String(g.chat || '').trim(), projectId: g.projectId || '', note: String(g.note || ''), active: g.active !== false, days: g.days || {}, must: g.must || {}, payments: g.payments || [], lastPrep: i >= 0 ? L[i].lastPrep : '' };
    if (!clean.chat) return { ok: false, error: 'اسم الجروب فاضي' };
    if (i >= 0) L[i] = clean; else L.push(clean);
    store.save();
    return { ok: true, group: clean };
  });
  ipcMain.handle('wg:delete', (_e, id) => { store.data.waGroups = wgList().filter((g) => g.id !== id); store.save(); return true; });
  ipcMain.handle('wg:prepNow', async (_e, id) => {
    const g = wgList().find((x) => x.id === id);
    if (!g) return { ok: false, error: 'الجروب مش موجود' };
    try { return await wgPrepare(g, { force: true }); } catch (err) { return { ok: false, error: friendlyError(err) }; }
  });
  ipcMain.handle('wg:weekly', async () => { try { return { ok: true, text: await wgWeekly() }; } catch (err) { return { ok: false, error: friendlyError(err) }; } });
  ipcMain.handle('wg:photos', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'صور للجروب', properties: ['openFile', 'multiSelections'], filters: [{ name: 'صور', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
    return r.canceled ? [] : copyIn(r.filePaths).map((f) => f.path);
  });
  // شباك "رسالة جديدة": إسلام يختار الموظف والشخص والفكرة، والموظف يصيغها بأسلوبه، وبعد الموافقة تتبعت
  ipcMain.handle('wa:chats', async () => { try { return { ok: true, chats: await wa.chats(40) }; } catch (err) { return { ok: false, chats: [], error: friendlyError(err) }; } });
  ipcMain.handle('wa:compose', async (_e, { charId, to, idea, first }) => {
    try {
      const tone = toneOf(charId) || toneOf('mohra');
      const prompt = [
        `إسلام عايزك تبعت رسالة واتساب لـ: ${to}`,
        `اللي عايز يتقال: ${idea}`,
        first ? 'دي أول مرة تكلمه: عرّف نفسك في أول سطر (اسمك ووظيفتك في ابتكار للتصميم والتشطيب).' : 'لو مش واضح إنه يعرفك، عرّف نفسك في سطر قصير.',
        '', '## أسلوبك في الواتساب (التزم بيه)', tone,
        '', 'اكتب الرسالة جاهزة تتبعت زي ما هي بالظبط، بالمصري، بأسلوبك وشخصيتك. من غير ملاحظات ولا أقواس ولا أسعار أو مواعيد إسلام ما قالهاش.',
      ].join('\n');
      const r = await brain.fastStructured(charId, prompt, { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, { timeoutMs: 3 * 60 * 1000 });
      const text = String(r.text || '').trim();
      waDrafts.set(`${charId}|${to || ''}`, text);
      return { ok: true, text };
    } catch (err) { return { ok: false, error: friendlyError(err) }; }
  });
  ipcMain.handle('wa:composeSend', async (_e, { charId, to, text }) => {
    learnWaDraft(charId, to, text);
    const phone = /^[+\d\s-]{8,}$/.test(String(to || '').trim()) ? String(to).replace(/[^\d+]/g, '') : '';
    const o = queueOutbox({ charId, chat: phone ? '' : to, phone, text, why: '✉️ من شباك رسالة جديدة (وافقت عليها)' });
    return sendOutbox(o);
  });
  // لمبات الحالة: الأوتوكاد، السكتش اب، الواتساب، التليجرام، الانستجرام
  ipcMain.handle('pc:status', async () => {
    const isWin = process.platform === 'win32';
    const { acad, skp, skpInstalled } = cadBridge();
    const acadRun = await pcapps.running('acad');
    const acadSt = acadRun ? await acad.status().catch(() => ({ open: false })) : { open: false };
    const skpSt = await skp.status().catch(() => ({ open: false }));
    const skpRun = skpSt.open || await pcapps.running('skp');
    const waSt = wa?.win && !wa.win.isDestroyed() ? (await wa.state()).state : 'off';
    const L = (light, text) => ({ light, text });
    return {
      win: isWin,
      acad: acadSt.open ? L('on', `متوصل${acadSt.active ? ` · ${acadSt.active}` : ''}`) : acadRun ? L('warn', 'مفتوح بس مفيش رسمة مفتوحة أو مش بيرد') : L('off', 'مقفول'),
      skp: skpSt.open ? L('on', `متوصل${skpSt.title ? ` · ${skpSt.title}` : ''}`) : skpRun ? L('warn', skpInstalled().length ? 'مفتوح بس الإضافة مش شغالة (افتحه من جديد)' : 'مفتوح بس إضافة مكتب ابتكار مش متركبة') : L('off', skpInstalled().length ? 'مقفول' : 'مقفول · الإضافة مش متركبة'),
      wa: waSt === 'ready' ? L('on', 'متوصل') : waSt === 'qr' ? L('warn', 'محتاج سكان من الموبايل') : waSt === 'loading' ? L('warn', 'بيحمّل...') : L('off', 'مش مفتوح'),
      tg: tgAll().map((b) => ({ id: b.id, ...(b.status === 'on' && b.paired ? L('on', `@${b.bot}`) : b.status === 'on' ? L('warn', `@${b.bot} · مستني الربط`) : b.hasToken ? L('err', 'التوكن مش شغال') : L('off', 'لسه ما اتعملش')) })),
      ig: (() => { const n = (store.data.social || []).filter((x) => x.status === 'pending' || x.status === 'approved').length; return meta?.alive ? L('on', `Meta Business Suite مفتوح جوه البرنامج${n ? ` · ${n} في طابور كيرو` : ''}`) : L('warn', `دوس تفتح Meta Business Suite وتسجل دخولك مرة${n ? ` · ${n} في طابور كيرو` : ''}`); })(),
    };
  });
  ipcMain.handle('pc:open', async (_e, id) => {
    if (id === 'wa') { store.data.settings.waOn = true; store.save(); wa.show(); return { ok: true }; }
    if (id === 'ig') { openWorkspace('meta'); return { ok: true }; }
    if (process.env.IBTKAR_NO_OPEN) return { ok: true, action: 'test' };
    return pcapps.open(id);
  });
  ipcMain.handle('outbox:send', (_e, { id, text }) => approveOutbox((store.data.outbox || []).find((x) => x.id === id), text));
  ipcMain.handle('outbox:now', async (_e, id) => { const o = (store.data.outbox || []).find((x) => x.id === id && x.status === 'scheduled'); return o ? sendOutbox(o) : { ok: false, error: 'مش موجودة' }; });
  ipcMain.handle('outbox:reject', (_e, id) => { rejectOutbox((store.data.outbox || []).find((x) => x.id === id)); return true; });
  // الفولو اب
  ipcMain.handle('followup:add', (_e, f) => { try { return { ok: true, f: addFollowup({ charId: 'mohra', ...f }) }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('followup:update', (_e, { id, patch }) => {
    const f = (store.data.followups || []).find((x) => x.id === id);
    if (!f) return false;
    if (patch.text !== undefined) f.text = String(patch.text);
    if (patch.when) { const d = new Date(patch.when); if (!isNaN(d)) f.when = d.getTime(); }
    if (patch.status === 'skipped' || patch.status === 'scheduled') f.status = patch.status;
    store.save(); send('followups:changed', {});
    return true;
  });
  ipcMain.handle('followup:remove', (_e, id) => { store.data.followups = (store.data.followups || []).filter((x) => x.id !== id); store.save(); send('followups:changed', {}); return true; });
  ipcMain.handle('followup:now', (_e, id) => { const f = (store.data.followups || []).find((x) => x.id === id && x.status === 'scheduled'); if (f) queueFollowup(f); return !!f; });
  ipcMain.handle('tone:get', (_e, id) => ({ text: toneOf(id || 'mohra'), isDefault: !(store.data.waTone || {})[id || 'mohra'] }));
  ipcMain.handle('tone:save', (_e, { id, text }) => { store.data.waTone = store.data.waTone || {}; store.data.waTone[id || 'mohra'] = String(text || '').trim().slice(0, 6000); store.save(); return true; });
  // محمود والفلوس
  ipcMain.handle('collect:check', () => checkCollections());
  ipcMain.handle('collect:answer', (_e, { id, yes, chat }) => {
    const c = (store.data.collects || []).find((x) => x.id === id);
    if (!c || c.status !== 'ask') return { ok: false };
    if (!yes) { c.status = 'skipped'; store.save(); send('collects:changed', {}); store.addActivity('mahmoud', `مش هيكلم ${c.client || c.name} دلوقتي (حسب كلامك)`); return { ok: true }; }
    const target = String(chat || c.phone || c.client || '').trim();
    if (!target) return { ok: false, error: 'اكتب اسم الشات في الواتساب أو رقم التليفون.' };
    const isPhone = /^[+\d\s-]{8,}$/.test(target);
    queueOutbox({ charId: 'mahmoud', chat: isPhone ? '' : target, phone: isPhone ? target : '', text: COLLECT_MSG(c), why: `💰 ${c.reason}`, collectId: c.id });
    c.status = 'drafted'; c.target = target; store.save(); send('collects:changed', {});
    store.addActivity('mahmoud', `جهّز رسالة تذكير بالفلوس لـ ${c.client || c.name} ومستني موافقتك`);
    return { ok: true };
  });
  ipcMain.handle('approval:remove', (_e, id) => { store.data.approvals = (store.data.approvals || []).filter((a) => a.id !== id); store.save(); return true; });

  ipcMain.handle('task:approve', (_e, id) => {
    const t = store.data.tasks.find((x) => x.id === id);
    if (!t) return null;
    t.status = 'approved'; t.updatedAt = Date.now(); store.save();
    store.addActivity(t.charId, `إسلام وافق على "${t.title}" ✅`);
    return t;
  });

  ipcMain.handle('task:feedback', (_e, { id, text }) => {
    const t = store.data.tasks.find((x) => x.id === id);
    if (!t) return null;
    t.feedback.push({ text, at: Date.now() });
    store.save();
    if (!isTemplate(t)) runTask(t);
    return t;
  });

  ipcMain.handle('task:retry', (_e, id) => {
    const t = store.data.tasks.find((x) => x.id === id);
    if (t && !isTemplate(t)) runTask(t);
    return t;
  });

  ipcMain.handle('task:delete', (_e, id) => {
    store.data.tasks = store.data.tasks.filter((x) => x.id !== id); store.save(); return true;
  });

  ipcMain.handle('rules:add', (_e, { charId, text }) => {
    const c = CHARACTERS.find((x) => x.id === charId);
    const st = store.charState(charId, c);
    st.rules.push({ id: `r${Date.now()}`, text, at: Date.now() });
    store.save();
    return st.rules;
  });

  ipcMain.handle('rules:update', (_e, { charId, id, text }) => {
    const c = CHARACTERS.find((x) => x.id === charId);
    const st = store.charState(charId, c);
    const r = st.rules.find((x) => x.id === id);
    if (r) r.text = text;
    store.save();
    return st.rules;
  });

  ipcMain.handle('rules:delete', (_e, { charId, id }) => {
    const c = CHARACTERS.find((x) => x.id === charId);
    const st = store.charState(charId, c);
    st.rules = st.rules.filter((x) => x.id !== id);
    store.save();
    return st.rules;
  });

  ipcMain.handle('char:control', (_e, { charId, skills, emotion }) => {
    const c = CHARACTERS.find((x) => x.id === charId);
    const st = store.charState(charId, c);
    if (skills) {
      for (const [k, v] of Object.entries(skills)) {
        const n = Math.max(0, Math.min(10, Number(v)));
        if (!Number.isNaN(n)) st.skills[k] = n;
      }
    }
    if (emotion) st.emotion = String(emotion);
    store.save();
    return st;
  });

  ipcMain.handle('settings:save', (_e, s) => {
    const cur = store.data.settings;
    if (s.apiKey !== undefined && s.apiKey !== '') setApiKey(String(s.apiKey).trim());
    if (s.clearKey) setApiKey(null);
    if (s.model && MODELS[s.model]) cur.model = s.model;
    if (s.dailyCapUsd !== undefined) cur.dailyCapUsd = Math.max(0, Number(s.dailyCapUsd) || 0);
    if (s.workStart !== undefined) cur.workStart = Math.max(0, Math.min(23, Number(s.workStart)));
    if (s.workEnd !== undefined) cur.workEnd = Math.max(1, Math.min(24, Number(s.workEnd)));
    if (s.autoStart !== undefined) { cur.autoStart = !!s.autoStart; applyAutoStart(); }
    if (s.engine === 'api' || s.engine === 'subscription') cur.engine = s.engine;
    if (s.notifications !== undefined) cur.notifications = !!s.notifications;
    if (s.morningBrief !== undefined) cur.morningBrief = !!s.morningBrief;
    if (s.dailyPost !== undefined) cur.dailyPost = !!s.dailyPost;
    if (s.monthlyPlan !== undefined) cur.monthlyPlan = !!s.monthlyPlan;
    if (s.voiceReplies !== undefined) cur.voiceReplies = !!s.voiceReplies;
    if (s.waSigns && typeof s.waSigns === 'object') cur.waSigns = Object.fromEntries(Object.entries(s.waSigns).map(([k, v]) => [k, String(v).slice(0, 60)]));
    if (s.waSignOn !== undefined) cur.waSignOn = !!s.waSignOn;
    if (s.groqKey) setGroqKey(String(s.groqKey).trim());
    if (s.geminiKey) setGeminiKey(String(s.geminiKey).trim());
    if (s.clearGemini) setGeminiKey('');
    if (s.sttProvider) cur.sttProvider = s.sttProvider === 'groq' ? 'groq' : 'gemini';
    if (s.callMode) cur.callMode = s.callMode === 'classic' ? 'classic' : 'live';
    if (s.geminiModels && typeof s.geminiModels === 'object') {
      cur.geminiModels = {};
      for (const k of ['stt', 'live', 'image']) { const v = String(s.geminiModels[k] || '').trim(); if (v && v !== gApi.MODELS[k]) cur.geminiModels[k] = v.replace(/^models\//, ''); }
    }
    if (s.clearGroq) setGroqKey('');
    if (s.sttPrompt !== undefined) cur.sttPrompt = String(s.sttPrompt).trim().slice(0, 1200);
    if (['slow', 'mid1', 'mid2', 'fast'].includes(s.defaultSpeed)) cur.defaultSpeed = s.defaultSpeed;
    if (s.nightStart !== undefined && !isNaN(+s.nightStart)) cur.nightStart = Math.max(0, Math.min(23, +s.nightStart));
    if (s.nightEnd !== undefined && !isNaN(+s.nightEnd)) cur.nightEnd = Math.max(0, Math.min(23, +s.nightEnd));
    if (s.nightResearch !== undefined) cur.nightResearch = !!s.nightResearch;
    if (s.waWatch !== undefined) cur.waWatch = !!s.waWatch;
    if (s.waWatchIgnore !== undefined) cur.waWatchIgnore = String(s.waWatchIgnore).slice(0, 4000);
    if (s.autoMaxRuns !== undefined && !isNaN(+s.autoMaxRuns)) cur.autoMaxRuns = Math.max(0, Math.min(500, Math.round(+s.autoMaxRuns)));
    if (s.claudePath !== undefined) { cur.claudePath = String(s.claudePath).trim(); cliCache = null; }
    store.saveNow();
    return publicState();
  });

  // تجربة الاتصال بـ Claude Code
  ipcMain.handle('claude:test', async () => {
    cliCache = null;
    const cli = getClaudeCli();
    const home = process.env.USERPROFILE || process.env.HOME || '';
    const loggedIn = fs.existsSync(path.join(home, '.claude', '.credentials.json'));
    const diag = (extra) => `\n— تفاصيل للمساعدة: البرنامج: ${cli?.path || 'مش لاقيه'} · تسجيل دخول: ${loggedIn ? 'موجود' : 'مش موجود'}${extra ? ` · ${extra}` : ''}`;
    if (!cli) return { ok: false, error: `مش لاقي Claude Code على الجهاز. دوس "سطّب Claude Code".${diag()}` };
    let out;
    try {
      out = await runCli(cli.cmd, [...cli.args, '-p', '--output-format', 'json', '--no-session-persistence', '--setting-sources', 'project', '--tools', ''], 'رد بكلمة واحدة: تمام', {
        cwd: store.dir, env: cli.env, timeoutMs: 120000,
      });
    } catch (err) {
      return { ok: false, error: `${err.message}${diag()}`, path: cli.path };
    }
    const raw = `${out.stdout || ''}\n${out.stderr || ''}`.trim();
    try {
      const lines = out.stdout.trim().split('\n').filter(Boolean);
      const d = JSON.parse(lines[lines.length - 1]);
      if (d.is_error) {
        const e = cliError(String(d.result || 'خطأ'));
        return { ok: false, error: `${e.message}${diag(String(d.result || '').slice(0, 300))}`, path: cli.path };
      }
      return { ok: true, reply: String(d.result || '').slice(0, 200), path: cli.path };
    } catch {
      const e = cliError(raw || 'ما ردش خالص');
      return { ok: false, error: `${e.message}${diag(raw.slice(-300))}`, path: cli.path };
    }
  });

  ipcMain.handle('claude:install', () => installClaude());
  // يفتح شباك فيه Claude Code علشان إسلام يسجل دخول بحسابه
  ipcMain.handle('claude:login', () => {
    cliCache = null;
    const cli = getClaudeCli();
    if (!cli) return { ok: false, error: 'سطّب Claude Code الأول.' };
    if (process.platform !== 'win32') return { ok: false, error: 'الزرار ده للويندوز بس.' };
    const { spawn } = require('child_process');
    const cmd = cli.args.length ? `& '${cli.cmd}' '${cli.args.join("' '")}'` : `& '${cli.path}'`;
    try {
      const child = spawn('cmd.exe', ['/c', 'start', 'Claude Code', 'powershell.exe', '-NoExit', '-Command', cmd], { detached: true, stdio: 'ignore', env: psEnv(cli.env), cwd: store.dir });
      child.on('error', () => {});
      child.unref();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }
  });
  // هل فيه تسجيل دخول محفوظ؟
  ipcMain.handle('claude:loggedIn', claudeLoggedIn);

  // المايك: كلام إسلام بيتحول لكتابة على الجهاز
  ipcMain.handle('tts:speak', async (_e, { charId, text }) => {
    try {
      const buf = await tts.speak(charId, text);
      return { ok: true, mp3: buf.toString('base64') };
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }
  });
  // المايك اتداس أو المكالمة اتفتحت: نجهّز فهم الكلام وإسلام لسه بيتكلم
  ipcMain.handle('voice:prepare', () => true);

  ipcMain.on('voice:log', (_e, { step, info } = {}) => voiceLog(String(step || '').slice(0, 40), { ...info }));
  ipcMain.handle('voice:transcribe', async (_e, audio) => {
    const t0 = Date.now();
    let bytes = 0;
    try {
      const buf = Buffer.from(audio?.data || audio || []);
      bytes = buf.length;
      if (buf.length < 1500) return { ok: false, error: 'التسجيل قصير قوي، اتكلم تاني.' };
      const r = await stt(buf, audio?.mime || 'audio/webm');
      voiceLog('stt', { bytes, by: r.device, ms: Date.now() - t0, note: r.note || undefined });
      return { ok: true, text: r.text, ms: r.ms, device: r.device, note: r.note || '' };
    } catch (err) {
      voiceLog('stt-error', { bytes, ms: Date.now() - t0, error: err.message });
      const net = err.code === 'NET' || /fetch failed|ENOTFOUND|ECONN|network|getaddrinfo|ERR_INTERNET/i.test(String(err.message));
      return { ok: false, error: net ? 'المايك محتاج إنترنت. اتأكد إن النت شغال وجرب تاني.' : err.message };
    }
  });
  ipcMain.handle('gemini:test', async (_e, { key } = {}) => {
    const k = String(key || getGeminiKey() || '').trim();
    if (!k) return { ok: false, error: 'حط المفتاح الأول.' };
    try {
      const { json, ms, model, fellBack } = await gApi.generate({ key: k, model: gModel('stt'), body: { contents: [{ role: 'user', parts: [{ text: 'رد بكلمة واحدة: تمام' }] }], generationConfig: { temperature: 0, maxOutputTokens: 20 } }, timeoutMs: 30000 });
      store.addGemini('test', gApi.costOf('stt', json.usageMetadata));
      return { ok: true, ms, model: fellBack ? `${model} (البديل، ${gModel('stt')} كان مضغوط)` : model };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('app:openData', () => { const f = path.join(app.getPath('userData'), '.env'); if (!fs.existsSync(f)) fs.writeFileSync(f, '# حط مفتاح Groq هنا\nGROQ_API_KEY=\n'); shell.showItemInFolder(f); return true; });
  ipcMain.handle('groq:test', async (_e, { key } = {}) => {
    const k = String(key || getGroqKey() || '').trim();
    if (!k) return { ok: false, error: 'حط المفتاح الأول.' };
    // ثانية صوت (wav) للتجربة
    const pcm = new Float32Array(16000); for (let i = 0; i < pcm.length; i++) pcm[i] = 0.05 * Math.sin(i / 8);
    try { const r = await groqStt.transcribe(groqStt.wav(pcm), { key: k, mime: 'audio/wav' }); return { ok: true, ms: r.ms }; } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('brief:make', async () => { const b = morningBrief(); await b.deliver(); return { ok: true, text: b.text }; });

  ipcMain.handle('report:weekly', async () => {
    try { return { ok: true, report: await makeWeeklyReport({ manual: true }) }; } catch (err) { return { ok: false, error: friendlyError(err) }; }
  });
  ipcMain.handle('report:make', async () => {
    try { return { ok: true, report: await makeDailyReport() }; }
    catch (err) { return { ok: false, error: friendlyError(err) }; }
  });

  ipcMain.handle('activity:add', (_e, { charId, text }) => { store.addActivity(charId, text); return true; });
}

// نسخة واحدة بس من المكتب تشتغل؛ لو اتفتح تاني نرجّع الشباك القديم
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });
}

function applyAutoStart() {
  // بيشتغل بس في النسخة المتسطبة (مش وقت التطوير)
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!store.data.settings.autoStart, path: process.execPath });
  } catch { /* ignore */ }
}

app.whenReady().then(() => {
  if (!gotLock) return;
  store = new Store(app.getPath('userData'));
  // 0.29: وردية الليل بقت من ١ لـ ٦ الصبح (٧ كانت القيمة الافتراضية القديمة). مرة واحدة بس، علشان لو إسلام رجّعها ٧ تفضل
  if (!store.data.night6) { store.data.night6 = true; if (store.data.settings.nightEnd === 7) store.data.settings.nightEnd = 6; store.save(); }
  if (process.env.IBTKAR_SELFTEST === 'claude-install') {
    const out = process.env.IBTKAR_SELFTEST_OUT || 'selftest-claude.txt';
    (async () => {
      const r = await installClaude();
      if (!r.ok) throw new Error(r.error);
      const cli = getClaudeCli();
      const v = await runCli(cli.cmd, [...cli.args, '--version'], '', { cwd: store.dir, env: cli.env, timeoutMs: 60000 });
      fs.writeFileSync(out, `OK ${r.path} ${v.stdout.trim()}`);
      app.exit(0);
    })().catch((e) => { fs.writeFileSync(out, `FAIL ${e.stack || e}`); app.exit(1); });
    return;
  }
  if (process.env.IBTKAR_SELFTEST === 'cad') {
    // وصلة كريم: PowerShell بيشتغل، وسيرفر الأدوات بيقوم من البرنامج نفسه كـ node
    const out = process.env.IBTKAR_SELFTEST_OUT || 'selftest-cad.txt';
    (async () => {
      const b = cadBridge();
      const st = await b.acad.status();
      if (!st.ok) throw new Error(`acad status: ${st.error}`);
      const cap = await b.acad.captest();
      if (process.platform === 'win32' && !cap.captest) throw new Error(`screen capture: ${cap.error}`);
      // مولّدات البلان: ليسب أقواسه سليمة، و DXF و PNG و داتا السكتش اب
      const planLib = require(path.join(cadRuntime(), 'plan.js'));
      const sample = { name: 'selftest', walls: [{ id: 'W1', a: [0, 0], b: [4000, 0], thickness: 250 }, { id: 'W2', a: [4008, 5], b: [4000, 3000], thickness: 250 }, { id: 'W3', a: [4000, 3000], b: [0, 3000], thickness: 250 }, { id: 'W4', a: [0, 3000], b: [0, 0], thickness: 250 }], openings: [{ id: 'D1', type: 'door', wall: 'W1', offset: 300, width: 900 }, { id: 'N1', type: 'window', wall: 'W3', offset: 1000, width: 1200 }], rooms: [{ id: 'R1', name: 'ريسبشن', polygon: [[125, 125], [3875, 125], [3875, 2875], [125, 2875]] }] };
      const chk = planLib.check(sample, {});
      if (!chk.ok || chk.snapped.length !== 1) throw new Error(`plan check: ${JSON.stringify(chk)}`);
      const lsp = planLib.toLisp(sample, {});
      if (!b.parensOk(b.stripLisp(lsp)) || !lsp.includes('IBK-AR') || !lsp.includes('ibk:dim') || !lsp.includes('ibk:hatch') || (lsp.match(/ibk:ln "IBK-DOOR"/g) || []).length !== 2 || (lsp.match(/ibk:ln "IBK-WIN"/g) || []).length !== 3) throw new Error('plan lisp');
      if (!planLib.toDxf(sample, {}).includes('IBK-AR') || planLib.toPng(sample, {}).length < 1000 || planLib.toSkp(sample, {}).walls.length !== 4) throw new Error('plan dxf/png/skp');
      const { spawn } = require('child_process');
      const srv = spawn(process.execPath, [path.join(cadRuntime(), 'mcp-server.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...cadEnv() }, stdio: ['pipe', 'pipe', 'pipe'] });
      const got = [];
      let buf = '';
      const done = new Promise((ok, fail) => {
        const t = setTimeout(() => fail(new Error(`mcp timeout: ${buf}`)), 60000);
        srv.stdout.on('data', (d) => {
          buf += d;
          const ls = buf.split('\n'); buf = ls.pop();
          for (const l of ls) { got.push(JSON.parse(l)); if (got.length === 3) { clearTimeout(t); ok(); } }
        });
        srv.on('exit', (c) => fail(new Error(`mcp exited ${c}`)));
      });
      for (const [id, method, params] of [[1, 'initialize', { protocolVersion: '2025-06-18' }], [2, 'tools/list', {}], [3, 'tools/call', { name: 'cad_status', arguments: {} }]]) {
        srv.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      }
      await done;
      srv.kill();
      const tools = got[1].result.tools.map((x) => x.name).join(',');
      fs.writeFileSync(out, `OK plan=ok acad=${JSON.stringify(st)} cap=${JSON.stringify(cap)} tools=${tools} status=${got[2].result.content[0].text.replace(/\s+/g, ' ')}`);
      app.exit(0);
    })().catch((e) => { fs.writeFileSync(out, `FAIL ${e.stack || e}`); app.exit(1); });
    return;
  }
  if (process.env.IBTKAR_SELFTEST === 'tts') {
    const out = process.env.IBTKAR_SELFTEST_OUT || 'selftest-tts.txt';
    (async () => {
      const res = [];
      for (const id of ['boussy', 'kiro']) {
        const buf = await tts.speak(id, 'صباح الخير يا باشمهندس إسلام، المكتب فتح 😊');
        res.push(`${id}:${buf.length}`);
      }
      fs.writeFileSync(out, `OK ${res.join(' ')}`);
      app.exit(0);
    })().catch((e) => { fs.writeFileSync(out, `FAIL ${e.stack || e}`); app.exit(1); });
    return;
  }
  // نسمح للبرنامج يستخدم المايك
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  library = new Library(store);
  quotes = new Quotes(store);
  projects = new Projects(store);
  siteReports = new SiteReports(store, projects);
  style = new StyleLearning(store.dir);
  learn = new Learn(store, style);
  leads = new Leads(store, projects);
  accounts = new Accounts(store);
  boq = new Boq(store);
  suppliers = new Suppliers(store);
  tg = new Telegram({
    store,
    getToken: getTgToken,
    log: (t) => store.addActivity('boussy', t),
    onText: (text) => telegramText(text),
    onButton: (q) => approvals.onButton('boussy', q),
    onVoice: async (buf) => (await stt(buf, 'audio/ogg')).text,
    onFile: async (p, name, caption) => {
      if (isSitePhoto(p, caption)) return sitePhoto(p, caption);
      if (isSupCaption(caption)) return supplierFromImage(p, caption, 'telegram');
      const f = library.add(p, { category: 'other', note: caption || 'اتبعت من تليجرام' });
      send('library:changed', {});
      try {
        const { text } = await brain.readFile(f.by, f);
        f.summary = text; store.save();
        return `📁 استلمت "${name}" وحطيته في ملفات الشركة:\n${text}`;
      } catch (err) {
        return `📁 استلمت "${name}" وحطيته في ملفات الشركة، بس مش قادرة أقراه دلوقتي: ${friendlyError(err)}`;
      }
    },
  });
  for (const id of TG_BOTS) {
    const c = CHARACTERS.find((x) => x.id === id);
    tgBots[id] = new Telegram({
      store,
      getCfg: () => tgCfgOf(id),
      getToken: () => getTgToken(id),
      charName: c?.name || id,
      trustChat: () => store.data.telegram?.chatId || null,
      log: (t) => store.addActivity(id, t),
      onText: (text) => telegramText(text, id),
      onButton: (q) => approvals.onButton(id, q),
      onVoice: async (buf) => (await stt(buf, 'audio/ogg')).text,
      onFile: async (p, name, caption, info = {}) => {
        if (isSitePhoto(p, caption)) return sitePhoto(p, caption);
        // كيرو: الصور والفيديوهات بتروح صندوق ميديا إنستجرام (مش ملفات الشركة)
        if (id === 'kiro' && SOCIAL_MEDIA.test(p) && !/#ملف/.test(caption || '')) {
          kiroMediaIn(p, caption, info.group);
          return info.first === false ? '' : '📥 استلمت، وحطيتها في صندوق ميديا إنستجرام. هكتب الكابشن وأبعتلك أول ما يخلص ✍️';
        }
        library.add(p, { category: 'other', note: caption || `اتبعت لـ${c?.name || id} من تليجرام` });
        send('library:changed', {});
        return charTelegram(id, `بعتلك ملف "${name}" في ملفات الشركة${caption ? `: ${caption}` : ''}. بص عليه.`);
      },
    });
  }
  wa = new WhatsApp({ icon: path.join(__dirname, 'assets', 'icon.png') });
  wa.onShow = () => openWorkspace('wa');
  meta = new EmbedView({
    url: process.env.IBTKAR_META_URL || 'https://business.facebook.com/', partition: 'persist:meta-suite', title: 'Meta Business Suite · مكتب ابتكار', icon: path.join(__dirname, 'assets', 'icon.png'),
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    allowPopup: (u) => { try { return /(^|\.)(facebook|instagram|fb|meta)\.com$/i.test(new URL(u).hostname); } catch { return false; } },
  });
  if (store.data.settings.waOn) setTimeout(() => wa.ensure(false), 4000); // نفتح الجلسة في الخلفية علشان تفضل شغالة
  skills = new SkillsManager({ storeDir: store.dir, assetsDir: path.join(__dirname, 'assets') });
  try { skills.seedAll(CHARACTERS.map((c) => c.id)); } catch (err) { store.addActivity('boussy', `المهارات المبدئية ما اتنسختش: ${err.message}`); }
  brain = new Brain({ store, getApiKey, getClaudeCli, characters: CHARACTERS, onToolEvent, library, projects, accounts, boq, suppliers, skills, leads, style, gemini: { key: geminiGuard, model: () => gModel('stt'), spend: (usd) => store.addGemini('text', usd) } });
  social = new Social(store, path.join(store.dir, 'workspace', 'kiro', 'instagram-inbox'));
  workflows = new WorkflowEngine({
    store, brain, cadBridge, skills, queueOutbox, projects, accounts, boq, social, tgFrom, notify, emit: send, leads, style, toneOf, siteInfo, boqSync, cashGuard,
    agentChat: (charId, text, files, o) => agentChat(charId, text, files, { ...o, auto: true }),
    enqueue: (job, run) => bg.add(job, run), queued: (key) => bg.has(key),
    morning: morningBrief, harvest: dailyHarvest, hasGemini: () => !!getGeminiKey(),
  });
  setupAutopilot();
  try { boqAutoLink(); } catch { /* ignore */ }
  startOfficeApi();
  for (const b of [tg, ...Object.values(tgBots)]) b.start(); // بعد ما كل اللي بيردوا عليه يجهز
  // أي تاسك كان شغال والبرنامج اتقفل، نرجّعه "اتعطل" علشان إسلام يعيده
  const waiting = store.data.tasks.filter((t) => t.status === 'queued' && t.bg);
  for (const t of store.data.tasks) if (t.status === 'running') { t.status = 'error'; t.error = 'البرنامج اتقفل والتاسك شغال، دوس "إعادة".'; }
  store.save();
  registerIpc();

  keepAwake();
  applyAutoStart();

  win = new BrowserWindow({
    width: 1500,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#1c1512',
    title: 'مكتب ابتكار',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  startScheduler();
  for (const t of waiting) queueTask(t); // اللي كان مستني دوره والبرنامج اتقفل
  dog.start();
  approvals.schedule(8000);
  setupUpdates();
});

app.on('before-quit', () => { try { wa?.quit(); } catch { /* ignore */ } try { meta?.quit(); } catch { /* ignore */ } try { store?.saveNow(); } catch { /* ignore */ } });
app.on('window-all-closed', () => { if (!process.env.IBTKAR_SELFTEST) app.quit(); });
