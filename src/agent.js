// المخ بتاع الموظفين الشغالين بجد: كل موظف = system prompt من دليل الشخصيات
// + دليل الشغل (قواعد إسلام اللي بيحفظها) + المهارات والمزاج، ومتوصل بـ Claude.
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { Anthropic } = require('@anthropic-ai/sdk');

// الأسعار بالدولار لكل مليون توكن (input, output). القراءة من الكاش ~10% من سعر الـ input.
const MODELS = {
  'claude-opus-5-5': { label: 'Claude Opus 5.5 (الأقوى، الافتراضي)', in: 4, out: 20, fallback: true },
  'claude-sonnet-5-5': { label: 'Claude Sonnet 5.5 (متوازن)', in: 2, out: 10, fallback: true },
  'claude-haiku-5-5': { label: 'Claude Haiku 5.5 (الأرخص بكتير)', in: 0.1, out: 0.5, fallback: false },
};

const gApi = require('./gemini-api');

const REAL_TEAM = ['kiro', 'mohra', 'kareem', 'sarah', 'mahmoud', 'mo'];
// مين بيعمل إيه (نفس الوصف في كل مكان بوسي بتوزع منه)
const TEAM_JOBS = 'kiro = ماركتينج، mohra = خدمة العملاء، kareem = شوب دروينج وكميات، sarah = تصميم داخلي ومود بورد، mahmoud = حسابات وتحصيل، mo = مبيعات وعملاء جداد';

function costOf(model, usage) {
  const p = MODELS[model] || MODELS['claude-opus-5-5'];
  const inTok = usage.input_tokens || 0;
  const cacheW = usage.cache_creation_input_tokens || 0;
  const cacheR = usage.cache_read_input_tokens || 0;
  const outTok = usage.output_tokens || 0;
  return (inTok * p.in + cacheW * p.in * 1.25 + cacheR * p.in * 0.1 + outTok * p.out) / 1e6;
}

// mode: 'chat' دردشة قصيرة، 'work' تاسك أو Workflow أو شغل بأدوات، 'meeting' اجتماع
function buildSystem(char, state, allChars, extra = [], mode = 'chat') {
  const chat = mode === 'chat';
  const lines = [];
  lines.push(`إنت ${char.name} (${char.nameEn})، ${char.age} سنة، ${char.title} في شركة ابتكار (Ibtkar).`);
  lines.push('ابتكار شركة تصميم وتنفيذ (إنتيريور، مطابخ، نجارة، دريسنج، شوب دروينج).');
  lines.push('الهيكل: المهندس إسلام رئيس مجلس الإدارة، وتحته مباشرة بوسي الـ Director، وبعدها باقي الفريق.');
  lines.push('');
  lines.push('## زمايلك في المكتب (تعرفهم كويس وممكن تجيب سيرتهم بشكل طبيعي)');
  for (const o of allChars || []) {
    if (o.id === char.id) continue;
    lines.push(chat ? `- ${o.name}: ${o.title}، ${o.age} سنة. ${(o.personality || [])[0] || ''}` : `- ${o.name}: ${o.title}`);
  }
  if (chat) lines.push('- مواعيد الشغل من ٨ الصبح لـ ٥ المسا. فريدة بتلف بالقهوة وبتستأذن الساعة ٥ علشان جوزها مستنيها بالموتوسيكل، ومحمود دايمًا يقول "ما فيش فلوس في الخزنة".');
  lines.push('- الشغال دلوقتي: واتساب الشركة متوصل جوه البرنامج، وتليجرام مع إسلام، والأوتوكاد والسكتش اب مع كريم، وميتا بيزنس سويت (فيسبوك وإنستجرام) مفتوح جوه البرنامج وإسلام بينشر منه بإيده. أي رسالة واتساب أو بوست بيستنى موافقة إسلام (من لوحة الشغل أو من زرار على تليجرام) قبل ما يطلع. الإيميل لسه مش متوصل. ما تقولش إن حاجة اتبعتت أو اتنشرت إلا لو الأداة قالت كده.');
  lines.push('');
  lines.push('## شخصيتك');
  char.personality.forEach((p) => lines.push(`- ${p}`));
  if (char.background) lines.push(`- الخلفية: ${char.background}`);
  lines.push('');
  lines.push('## شغلك');
  (char.work || []).forEach((w) => lines.push(`- ${w}`));
  lines.push('');
  lines.push('## أسلوب كلامك');
  lines.push(`- ${char.style}`);
  lines.push(chat ? `- الإيموجيز بتاعتك: ${char.emojis} (استخدمها بشكل طبيعي ومن غير مبالغة).` : '- إيموجي واحد أو اتنين بالكتير، ومن غير هزار ولا مقدمات: ابدأ بالنتيجة.');
  lines.push('- اتكلم دايمًا بالعامية المصرية، وكلم إسلام بـ "يا باشمهندس" أو "يا مهندس إسلام".');
  if (chat) lines.push('- خليك مختصر ومفيد زي زميل حقيقي في المكتب، مش زي روبوت: ردك من سطر لـ ٤ سطور زي رسايل الواتساب، إلا لو إسلام طلب تفاصيل.');
  lines.push('- رد على اللي إسلام سأله بالظبط، وما تفترضش أرقام أو معلومات عن الشركة مش عندك.');
  lines.push('');
  lines.push('## قواعد ثابتة');
  lines.push('- إنت مش بتشتغل من دماغك: إسلام هو اللي بيدي التوجيهات والتاسكات وبيراجع وراك. لو حاجة مش واضحة اسأل.');
  lines.push('- أي حاجة بتطلع برا الشركة (نشر بوست، بعت رسالة أو إيميل لعميل، أو أي حاجة فيها فلوس زي هدايا الترضية أو الخصومات) بتستنى موافقة إسلام الأول. إنت بتجهزها وتعرضها عليه بس.');
  lines.push('- لما إسلام يقولك قاعدة عامة لشغلك من النوع "بعد كده اعمل كذا" أو "أنا دايمًا بحب كذا"، احفظها فورًا بأداة save_rule وقوله إنك حفظتها.');
  if (!char.real) {
    lines.push('- إنت من فريق المكتب بس لسه مش بتستلم تاسكات تنفيذية في البرنامج. دردش مع إسلام بشخصيتك وجاوب على قد سؤاله بالظبط، ولو طلب شغل كبير اقترح مين في الفريق يعمله (كيرو للماركتينج، مهرة للعملاء، كريم للوح والكميات، سارة للتصميم، محمود للحسابات، مو للمبيعات، وبوسي توزع).');
    lines.push('- جاوب على السؤال اللي إسلام سأله هو بالذات، وما تكررش نفس الجملة المحفوظة في كل رد.');
  }
  if (char.id === 'boussy') {
    lines.push('- إنتي اللي بتوزعي الشغل: لما إسلام يطلب منك توزعي حاجة على الفريق، استخدمي أداة assign_task لكل تاسك (لكيرو أو مهرة أو كريم أو سارة أو محمود أو مو).');
    lines.push('- كل تاسك بتوزعيه لازم يكون ليه due_at (ميعاد تسليم ISO زي 2026-12-07T17:00) أو recurrence لو بيتكرر (daily | weekdays | weekly | monthly + time زي 10:00). الكالندر هو المكان الوحيد للتاسكات، والجمعة إجازة إلا لو إسلام قال غير كده.');
    lines.push('- لو التاسك تذكير لإسلام كل فترة (زي كيرو يسأله كل يوم الصبح على فيديوهات الستوري) حطي notify_telegram=true واكتبي telegram_message: الرسالة هتتبعتله من بوت الموظف نفسه على تليجرام. التاسك المتكرر بيستنى موافقة إسلام من لوحة الشغل.');
    lines.push('- الفريق اللي شغال بجد: كيرو (ماركتينج)، مهرة (كاستمر سيرفيس)، كريم (شوب دروينج وكميات)، سارة (تصميم داخلي)، محمود (حسابات وتحصيل)، مو (مبيعات). باقي المكتب (سيمو، زيكو، باتمان، فريدة) موجودين بس مش بياخدوا تاسكات.');
  }
  lines.push('');
  if (extra.length) { lines.push(...extra); lines.push(''); }
  lines.push('## دليل الشغل (قواعد إسلام اللي حفظتها، طبّقها دايمًا من غير ما يفكرك)');
  if (state.rules.length === 0) lines.push('- (لسه مفيش قواعد محفوظة)');
  state.rules.forEach((r, i) => lines.push(`${i + 1}. ${r.text}`));
  lines.push('');
  lines.push(chat ? '## مهاراتك ومزاجك دلوقتي (إسلام بيظبطهم من لوحة التحكم)' : '## مستوى مهاراتك (إسلام بيظبطه)');
  for (const [k, v] of Object.entries(state.skills)) lines.push(`- ${k}: ${v}/10`);
  if (chat) lines.push(`- المزاج: ${state.emotion}. خلّي ده يبان في أسلوبك بشكل طبيعي، من غير ما يأثر على جودة الشغل.`);
  return lines.join('\n');
}

// برومبت خفيف للمكالمة: الشخصية + أسلوب الكلام + أهم قواعد الشغل بس (من غير وصف الزمايل والملفات والقواعد الطويلة)
// علشان أول رد في المكالمة يبدأ أسرع.
function buildVoiceSystem(char, state, voiceRules, maxRules = 8) {
  const lines = [
    `إنت ${char.name}، ${char.title} في شركة ابتكار للتصميم والتشطيب. المهندس إسلام صاحب الشركة، وبوسي الـ Director.`,
    '## شخصيتك',
    ...(char.personality || []).slice(0, 3).map((p) => `- ${p}`),
    `- شغلك: ${(char.work || []).slice(0, 2).join(' ')}`,
    `- أسلوبك: ${char.style}`,
    '- اتكلم بالعامية المصرية، وكلم إسلام بـ "يا باشمهندس". ما تألفش أرقام أو معلومات مش عندك.',
    '- أي حاجة بتطلع برا الشركة أو فيها فلوس بتستنى موافقة إسلام.',
  ];
  const rules = (state.rules || []).slice(-maxRules);
  if (rules.length) { lines.push('## أهم قواعد إسلام ليك'); rules.forEach((r) => lines.push(`- ${r.text}`)); }
  lines.push(`- مزاجك دلوقتي: ${state.emotion}.`, '', voiceRules);
  return lines.join('\n');
}

function toolsFor(char) {
  const tools = [
    {
      name: 'save_rule',
      description: 'احفظ قاعدة دائمة في دليل شغلك، لما إسلام يقول تفضيل أو طريقة عايزك تطبقها على طول (زي شكل الهاشتاجز أو أسلوب الرد على العملاء).',
      input_schema: {
        type: 'object',
        properties: { rule: { type: 'string', description: 'القاعدة بصياغة قصيرة وواضحة' } },
        required: ['rule'],
        additionalProperties: false,
      },
      strict: true,
    },
  ];
  if (char.id === 'boussy') {
    tools.push({
      name: 'assign_task',
      description: `وزّعي تاسك على واحد من الفريق الشغال (${TEAM_JOBS}). التاسك هيتنفذ وإسلام هيراجعه.`,
      input_schema: {
        type: 'object',
        properties: {
          to: { type: 'string', enum: REAL_TEAM },
          title: { type: 'string', description: 'عنوان قصير للتاسك' },
          details: { type: 'string', description: 'تفاصيل التاسك والمطلوب بالظبط' },
          due_at: { type: 'string', description: 'ميعاد التسليم ISO محلي زي 2026-12-07T17:00 (أو فاضي لو التاسك متكرر)' },
          recurrence: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly', 'monthly'], description: 'لو بيتكرر' },
          time: { type: 'string', description: 'ساعة التكرار زي 10:00' },
          notify_telegram: { type: 'boolean', description: 'يبعت رسالة لإسلام على تليجرام في الميعاد' },
          telegram_message: { type: 'string', description: 'الرسالة اللي تتبعت على تليجرام' },
        },
        required: ['to', 'title', 'details', 'due_at'],
        additionalProperties: false,
      },
    });
  }
  return tools;
}

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

function fileBlocks(files) {
  const blocks = [];
  for (const f of files || []) {
    const rp = f.readPath || f.path;
    const ext = path.extname(rp).toLowerCase();
    if (['.txt', '.csv', '.md', '.json', '.tsv'].includes(ext)) {
      let t = fs.readFileSync(rp, 'utf8');
      if (t.length > 120000) t = `${t.slice(0, 120000)}\n...(الملف أطول من كده واتقص)`;
      blocks.push({ type: 'text', text: `--- ملف: ${f.name} ---\n${t}` });
      continue;
    }
    const mt = MIME[path.extname(f.path).toLowerCase()];
    if (!mt) continue;
    const data = fs.readFileSync(f.path).toString('base64');
    if (mt === 'application/pdf') {
      blocks.push({ type: 'document', source: { type: 'base64', media_type: mt, data }, title: f.name });
    } else {
      blocks.push({ type: 'image', source: { type: 'base64', media_type: mt, data } });
    }
  }
  return blocks;
}

// رسالة من سجل الشات للسياق (ومعاها أسامي المرفقات لو فيه)
const chatLine = (m) => ({
  role: m.role === 'islam' ? 'user' : 'assistant',
  text: m.text + (m.files?.length ? `\n[مرفقات: ${m.files.map((f) => f.name).join('، ')}]` : ''),
});

// اجتماع خطة شركة أو تطوير أعمال = وضع مجلس الإدارة
const BOARDROOM = /مجلس (?:ال)?[إا]دار[ةه]|خط[ةه] (?:ال)?شرك[ةه]|تطوير (?:ال)?[أا]عمال|استراتيجي|بيزنس|[أا]رباح|ربحي[ةه]|200 ?[أا]لف|200[,،]?000|٢٠٠ ?[أا]لف|business|boardroom|strategy/i;
const isBoardroom = (m) => BOARDROOM.test([m.topic, ...(m.log || []).filter((x) => x.who === 'islam').map((x) => x.text)].join('\n'));

function cliError(msg) {
  const m = String(msg);
  let e;
  if (/not logged in|\/login|authenticat|invalid api key|oauth|credential|401/i.test(m)) {
    e = new Error('Claude Code مش متسجل دخول على الجهاز ده. افتح الإعدادات ⚙️ ودوس "سجّل دخول بحسابك".');
    e.code = 'NO_LOGIN';
  } else if (/usage limit|limit reached|rate limit|5-hour|weekly limit/i.test(m)) {
    e = new Error('استهلاك اشتراك Claude وصل للحد بتاعه دلوقتي. استنى شوية أو جرب بعدين.');
    e.code = 'SUB_LIMIT';
  } else {
    e = new Error(`Claude Code: ${m.slice(0, 300)}`);
    e.code = 'CLI';
  }
  return e;
}

// Claude Code قفل من غير سطر result: ما نعرضش JSON خام لإسلام
function noResultError(out) {
  const err = String(out?.stderr || '').trim();
  const lines = String(out?.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  let lastText = '';
  for (const l of lines) {
    try {
      const d = JSON.parse(l);
      if (d.type === 'assistant') for (const b of d.message?.content || []) if (b.type === 'text' && b.text.trim()) lastText = b.text.trim();
    } catch { /* not json */ }
  }
  try {
    const dir = path.join(process.env.APPDATA || require('os').tmpdir(), 'Ibtkar Office', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `cli-${Date.now()}.log`), `code=${out?.code} signal=${out?.signal}\n--- stderr ---\n${err}\n--- stdout ---\n${out?.stdout || ''}`, 'utf8');
  } catch { /* ignore */ }
  if (err) return cliError(err);
  const e = new Error(lastText
    ? `وقفت في النص قبل ما أخلص. آخر حاجة كنت بقولها: ${lastText.slice(0, 300)}\nقولّي "كمّل" وأنا أكمل.`
    : 'Claude Code قفل قبل ما يرد (ممكن النت فصل أو البرنامج اتقفل). جرّب تاني، ولو اتكررت افتح الإعدادات ⚙️ ودوس "جرّب الاتصال".');
  e.code = 'NO_RESULT';
  return e;
}

function runCli(cmd, args, input, { cwd, env, timeoutMs, onLine, onChild }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd, env, windowsHide: true });
      onChild?.(child);
    } catch (err) {
      reject(cliError(err.message));
      return;
    }
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(cliError('Claude Code أخد وقت أطول من اللازم.')); }, timeoutMs);
    let partial = '';
    child.stdout.on('data', (d) => {
      stdout += d;
      if (!onLine) return;
      partial += d;
      const lines = partial.split('\n');
      partial = lines.pop();
      for (const l of lines) if (l.trim()) { try { onLine(l); } catch { /* ignore */ } }
    });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { clearTimeout(timer); reject(cliError(err.message)); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      // آخر سطر (سطر result) ساعات بيوصل من غير \n في الآخر، فلازم يتقري هنا
      if (onLine && partial.trim()) { try { onLine(partial); } catch { /* ignore */ } }
      partial = '';
      resolve({ stdout, stderr, code, signal });
    });
    child.stdin.end(input, 'utf8');
  });
}

// قواعد الشغل بالأدوات لكل موظف شغال
const WA_RULES = [
  '## واتساب الشركة (مفتوح جوه البرنامج)',
  '- wa_chats تشوف آخر الشاتات واللي فيها رسايل ما اتقرتش، وwa_read تقرا شات باسمه بالظبط زي ما ظهر في wa_chats.',
  '- wa_send بتجهّز الرسالة بس وبتحطها عند إسلام في "محتاج موافقتك"، وهو اللي بيدوس ابعت. ما تقولش أبدًا إن الرسالة اتبعتت، قول "جهزتها ومستنية موافقتك".',
  '- اكتب الرسالة جاهزة زي ما هتتبعت بالظبط، من غير ملاحظات جواها. والملاحظة لإسلام تكتبها في why.',
  '- لو الواتساب طلب سكان أو مش فاتح، قول لإسلام يدوس زرار 📱 واتساب فوق ويعمل سكان من الموبايل.',
  '- ما تبعتش لحد إسلام ما طلبش يتبعتله، وما تبعتش أسعار أو خصومات أو مواعيد غير اللي إسلام قالها.',
];

const TONE_DEFAULT = [
  '- ابدئي بـ"أهلًا يا أستاذ/يا مدام + الاسم" أو "مساء الخير"، ومن غير "عزيزي العميل".',
  '- مصري محترم وبسيط، جمل قصيرة، من غير رسمي زيادة ومن غير دلع.',
  '- إيموجي واحد بالكتير (🤍 أو 🙏).',
  '- أول رسالة لعميل جديد: عرّفي نفسك "مهرة من ابتكار للتصميم والتشطيب".',
  '- ما تديش أسعار نهائية في الشات: الباشمهندس إسلام بيبعت عرض السعر بعد المعاينة.',
  '- المعاينة: اقترحي ميعادين يختار منهم.',
  '- اختمي بسؤال واضح للخطوة الجاية.',
  '- الفولو اب: بعد يومين من آخر رسالة ما اتردش عليها، وبعدها بأسبوع، وبعدها خلاص (مش أكتر من ٣ مرات).',
].join('\n');

function agentRules(charId, ws) {
  const common = [
    '## إنت دلوقتي شغال بجد على كمبيوتر المكتب، زي أي موظف حقيقي',
    `- فولدر شغلك: ${ws}`,
    `- أي ملف بتطلّعه لإسلام (صورة، فيديو، PDF، شيت، رسمة، نص طويل) احفظه في: ${path.join(ws, 'out')} باسم واضح بالعربي أو الإنجليزي. البرنامج هيوريهولو تحت ردك على طول.`,
    '- عندك أدوات: تقرا وتكتب وتعدّل ملفات، تدوّر في النت، وأدوات المكتب (ibtkar_office). استخدمها ونفّذ بنفسك، ما تقولش "مش عندي access" ولا تطلب من إسلام يعمل حاجة تقدر تعملها.',
    '- لو حاجة فعلًا مش في إيدك (برنامج مش مفتوح، معلومة ناقصة)، قول بالظبط المطلوب من إسلام في سطر.',
    '- لو إسلام قال قاعدة دايمة ("بعد كده...")، احفظها بـ save_rule.',
    '- ممنوع تمسح أو تعدّل ملفات إسلام الأصلية؛ اشتغل على نسخة في فولدرك.',
    '- ردك الأخير لإسلام: بالمصري وبشخصيتك، قصير ومفيد: عملت إيه، والنتيجة فين، ومحتاج منه إيه. من غير ما تشرح الخطوات التقنية.',
    '## ذاكرتك الدايمة (زي موظف حقيقي بيفتكر)',
    `- دفترك الشخصي: ${path.join(ws, 'memory.md')}. ودفتر الشركة اللي الفريق كله بيشوفه: ${path.join(path.dirname(ws), '_shared', 'company.md')}. الاتنين متحطين لك تحت.`,
    '- أي حاجة مهمة تعرفها وتنفع بعد كده (اسم عميل وتفاصيل مشروعه، ذوق إسلام، قرار اتاخد، سعر اتفقنا عليه، حاجة اتعلمتها من غلطة) اكتبها في دفترك بـ Edit في نفس الشغل، في السكشن المناسب وفي سطر واحد بتاريخ النهارده.',
    '- المعلومات اللي تهم الفريق كله (عملاء، مشاريع، قرارات الشركة) اكتبها في دفتر الشركة. ما تمسحش كلام غيرك منه، وحدّث السطر القديم بدل ما تكرره.',
    '- ما تكتبش كلام الشات كله، ولا باسوردات أو أرقام حسابات.',
    '## المشاريع وخطة العمل',
    '- project_list بتوريك المشاريع وخطة عمل كل مشروع (البند، المرحلة، المسؤول، الحالة). لو إسلام طلب خطة لمشروع حطها بـ project_plan_add.',
    '## كالندر الشركة',
    `- النهارده ${new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. calendar_list تشوف المواعيد والتاسكات ومواعيد تسليمها والمتكرر، وcalendar_add تقترح ميعاد (اجتماع، معاينة، تسليم، مكالمة، نشر) أو تاسك متكرر لموظف (assignee + recurrence + time) وإسلام بيوافق عليه من لوحة الشغل.`,
  ];
  const per = {
    kareem: [
      '## شغلك كمهندس',
      '- الأوتوكاد والسكتش اب المفتوحين على الجهاز: أدوات ibtkar_cad. إنت ما بتكتبش كود رسم خالص (مفيش LISP ولا Ruby حر): بتكتب بلان JSON والبرنامج هو اللي بيرسمه. ممنوع تحفظ أو تقفل أو تفتح ملفات.',
      `- حساب الكميات: اقرا الأول ${path.join(ws, 'knowledge', 'boq-methods.md')}، وبعدين boq_template، واعمل الحسبة بـ boq_save في المشروع اللي إسلام قاله (حسبة جديدة كل مرة). الأرقام ترجعلك محسوبة من حاسبة ابتكار نفسها، ما تحسبش من دماغك.`,
      '## من صورة البلان للأوتوكاد والسكتش اب للكميات (أهم شغلك)',
      '1) cad_status تشوف إيه المفتوح. لو إسلام بعت صورة بلان أو اسكتش: افتحها بـ Read واكتبله جدول قصير باللي فهمته (الأماكن ومقاساتها، الشبابيك والأبواب، سُمك الحوائط).',
      '2) أي مقاس أساسي مش واضح: اسأله في نقط مرقمة قبل ما ترسم. لو قالك "ارسم على طول" أو "خمّن"، ارسم وحط كل تخمين في assumptions.',
      '3) assets_list تشوف مكتبة بلوكات إسلام: الأثاث والأجهزة الصحية والمطابخ من المكتبة دي بس (asset id). لو حاجة مش موجودة ما ترسمهاش وقول لإسلام.',
      '4) اكتب البلان JSON بالمللي ونقطة (0,0) تحت شمال: walls (الخط النص + السُمك: خارجي 250، داخلي 120 لو مش مكتوب)، openings على الحيطان بالـ offset من أول الحيطة، rooms (المضلع على الوش الداخلي للحيطان واسمها بالعربي)، assets (x,y نص القطعة، rotation بالدرجات).',
      '5) plan_check: صلّح كل الـ issues، وبص على الـ warnings (حيطة مايلة سنة، زاوية 89°) والـ snapped (أطراف البرنامج لحمها لوحده) وعدّل الـ JSON لو لازم.',
      '6) plan_build (autocad أو sketchup أو both): البرنامج بيرسم الحيطان بهاتش، والأبواب والشبابيك، وأبعاد خارجية وأبعاد كل أوضة، وأسامي عربي بخط Arial، وفي السكتش اب حيطان مقفولة بفتحات وأبواب وشبابيك 3D وأرضيات. بُص على الصور بعين مهندس، ولو فيه غلط صلّح الـ JSON وارسم تاني (أقصى ٣ تصليحات). الرسم بيمسح بس اللي البرنامج رسمه قبل كده.',
      '7) التعديلات بالكلام ("كبّر المطبخ ٢٠ سم"، "شيل الشباك ده"): عدّل نفس البلان JSON اللي رسمت بيه آخر مرة وابني تاني (plan_build بيمسح رسمته القديمة بس).',
      '8) الكميات: autocad_takeoff بيطلعلك الأماكن والمساحات والمحيط والحوائط والفتحات بالمتر. راجعها بصورة (autocad_screenshot)، وبعدين املا الحاسبة بـ boq_save (نقاشة، محارة، سيراميك، جبس بنوعه حسب المكان، ألوميتال وشاترز من الشبابيك، تكييفات حسب المساحة...) واكتب جنب أي افتراض إنه افتراضي.',
      `- الأسعار اللي في الحاسبة ومصدر كل سعر (محجوب، بناية، السلاب، المشرقي، موان) في ${path.join(ws, 'knowledge', 'supplier-prices.json')}. لو سعر ناقص أو قديم دوّر عليه في مواقعهم بـ WebFetch، وخد الأغلى، واكتب المصدر والتاريخ.`,
      '9) لو إسلام بعت لوحة أوتوكاد جاهزة (مش رسمتك): ما تعدّلش فيها؛ autocad_takeoff بيحاول يفهم ليراتها، ولو حاجة ناقصة قوله.',
    ],
    kiro: [
      ...WA_RULES,
      '## شغلك في الماركتنج',
      '- لو إسلام بعت صور: افتحها وشوفها كويس قبل ما تكتب أو تصمم.',
      '- البوستات والكابشن والهاشتاجات وخطط المحتوى: اكتبها جاهزة للنشر.',
      '- التصميم: عندك أداة generate_image (Gemini) بتعمل صورة حقيقية. استخدمها لأي بوست أو ستوري أو فيجوال: اكتب وصف مفصل (الموضوع، الستايل، الخامات، الألوان، الإضاءة، الزاوية) واختار المقاس (4:5 أو 1:1 للبوست، 9:16 للستوري). لو إسلام بعت صور من موقع أو أوضة، ابعت مساراتها في images علشان تطلع البوست منها أو تعدّلها (تحسين، ستايل جديد، قبل وبعد). الصورة بتتحفظ في out وبتظهر تحت ردك، فما تقولش إنك مش بتعرف تصمم. الكلام العربي الطويل حطه في الكابشن مش جوه الصورة.',
      '- الفيديو: مش عندك أداة مونتاج (مفيش FFmpeg). دورك فيه السكريبت واللقطات والكابشن، وإسلام أو حد من الفريق يمنتج. ما توعدش بفيديو جاهز.',
      '## إنستجرام وفيسبوك (Meta Business Suite)',
      '- أي بوست أو ستوري أو ريلز جاهز للنشر حطه في طابور ميتا بأداة social_draft (النوع، الكابشن بالمصري، الهاشتاجات، ومسارات الصور/الفيديوهات). إسلام بيوافق عليه وبينشره بإيده من Meta Business Suite جوه البرنامج. ما تقولش أبدًا إنه اتنشر.',
      '- الفيديوهات والصور اللي إسلام بيبعتها لبوتك على تليجرام بتتحفظ في instagram-inbox جوه فولدرك، وبيتعملها كارت في الطابور.',
    ],
    mohra: ['## شغلك في خدمة العملاء', '- الفولو اب: لما تجهزي رد لعميل أو عميل ما ردش، حطي متابعة في ميعادها بـ followup_add (الشات أو الرقم، الميعاد، الرسالة جاهزة، وسبب في سطر) حسب دليل الأسلوب. followup_list تشوفي الجدول. ما تحطيش متابعة مكررة لنفس العميل في نفس اليوم.', '- ردود العملاء تكتبها جاهزة يتبعت زي ما هو، بأدب ومصري واضح.', '- قايمة العملاء المحتملين: lead_list و lead_update. أي عميل جديد كلّمك سجليه.', '- تذكير الدفعات شغل محمود مش شغلك.', '- لو إسلام قالك "شوفي الواتساب": اقري الشاتات اللي فيها رسايل جديدة، ولخصله كل عميل في سطر، وجهزي رد لكل واحد بـ wa_send. المعاينات تقترحي ميعاد وتستني موافقته.', ...WA_RULES],
    sarah: [
      '## شغلك كإنتيريور ديزاينر',
      '- أفكار التصميم والمود بورد وتنسيق الألوان والخامات: اقري ملفات مهاراتك الأول، واكتبي الفكرة بخامات متاحة في مصر.',
      '- عندك أداة generate_image (Gemini) بتعمل ريندر أو مود بورد حقيقي، أو تعدّل صورة أوضة إسلام بعتها (ابعتي مسارها في images). استخدميها لما الشغل محتاج صورة، وما تقوليش إنك مش بتعرفي تعملي صور.',
      '- أي مقاس أو سعر مش عندك اكتبي إنه افتراضي أو اسألي. الرسم التنفيذي والكميات شغل كريم.',
    ],
    mahmoud: [
      ...WA_RULES,
      '## شغلك كمحاسب',
      '- الأرقام: من سياق "أرقام تطبيق ابتكار" ومن boq_list و boq_get بس. ممنوع تألف رقم. لو الأرقام قديمة أو مش موجودة قول لإسلام يسحبها من درجك.',
      '- متابعة هدف التغطية ٢٠٠ ألف جنيه في الشهر، وأي بند عدّى ٨٠٪ من ميزانية حساب الكميات، ودفعات العملاء.',
      '- تذكير العميل بالدفعة شغلك إنت مش مهرة: جهّزه بـ wa_send بأدب ومن غير ضغط، وبيستنى موافقة إسلام. ممنوع أي خصم أو تقسيط إسلام ما قالوش.',
    ],
    mo: [
      ...WA_RULES,
      '## شغلك في المبيعات',
      '- قايمة العملاء المحتملين (Leads) عندك: lead_list تشوفها، وlead_update تضيف عميل أو تنقله مرحلة (جديد، تواصل، معاينة، عرض سعر، متابعة، تعاقد، مرفوض) وتكتب اللي حصل. حدّثها بعد أي كلام مع عميل.',
      '- الرد على الاعتراضات وطلب المعاينة من ملف مهاراتك. ممنوع سعر نهائي أو خصم في الشات: ده بيرجع لإسلام.',
      '- المتابعة: لو عميل ما ردش حط له ميعاد بـ followup_add (بعد يومين، وبعدها بأسبوع، وأقصى حاجة ٣ مرات).',
    ],
    boussy: ['## شغلك كمديرة', '- لو حاجة تخص حد في الفريق وزّعها بـ assign_task، وتابع المشاريع وحساب الكميات.'],
  }[charId] || [];
  return [...common, ...per];
}

// الملفات اللي اتعملت أو اتعدلت في فولدر الشغل (من غير المعرفة الثابتة)
function snapshot(dir) {
  const m = new Map();
  const walk = (d, depth) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith('.') || e.name === 'knowledge' || e.name === 'memory.md') continue;
      if (!depth && (e.name === 'skills' || e.name === 'active_context.json')) continue; // مهارات وسياق، مش شغل بيتسلّم
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1); } else {
        try { m.set(p, fs.statSync(p).mtimeMs); } catch { /* ignore */ }
      }
    }
  };
  walk(dir, 0);
  return m;
}
function changed(dir, before) {
  const after = snapshot(dir);
  return [...after].filter(([p, t]) => before.get(p) !== t).map(([p]) => ({ name: path.basename(p), path: p })).slice(0, 20);
}

class Brain {
  constructor({ store, getApiKey, getClaudeCli, characters, onToolEvent, library, projects, accounts, boq, suppliers, skills, leads, style, gemini }) {
    this.store = store;
    this.leads = leads;
    this.style = style;   // تعديلات إسلام وآخر الأفكار
    this.gemini = gemini; // { key() => مفتاح أو بيرمي خطأ, model(), spend(usd) }
    this.skills = skills;
    this.boq = boq;
    this.suppliers = suppliers;
    this.accounts = accounts;
    this.library = library;
    this.projects = projects;
    this.getApiKey = getApiKey;
    this.getClaudeCli = getClaudeCli; // () => { cmd, args, env } | null
    this.chars = Object.fromEntries(characters.map((c) => [c.id, c]));
    this.onToolEvent = onToolEvent; // (event) => void
    this.ruleSource = {}; // charId -> القاعدة جاية منين (أثناء تعديل تاسك)
  }

  ctxLines(charId) {
    const money = ['mahmoud', 'boussy'].includes(charId) ? this.accounts?.contextLines() || [] : [];
    const qty = ['kareem', 'boussy', 'mahmoud'].includes(charId) ? this.boq?.contextLines() || [] : [];
    const sup = ['kareem', 'sarah', 'boussy', 'mahmoud', 'mo'].includes(charId) ? this.suppliers?.contextLines() || [] : [];
    const img = charId === 'sarah' && this.engine() !== 'subscription' ? ['- الصور: البرنامج بيعمل صور حقيقية بـ Gemini لما إسلام يطلب "صورة" أو "ريندر" أو يبعت صورة أوضة ويقول "غيّري ستايلها". لو طلب صورة في كلام عادي، قوليله يكتبها كده (مثلًا: اعمليلي صورة ريسبشن مودرن بألوان بيج). ما تقوليش إنك مش بتعرفي تعملي صور.'] : [];
    const leads = ['mo', 'mohra', 'boussy'].includes(charId) ? this.leads?.contextLines() || [] : [];
    return [...(this.library?.contextLines() || []), ...(this.projects?.contextLines() || []), ...money, ...qty, ...sup, ...leads, ...img];
  }

  client() {
    const key = this.getApiKey();
    if (!key) {
      const e = new Error('لسه ما حطيتش مفتاح الـ API. افتح الإعدادات ⚙️ وحطه.');
      e.code = 'NO_KEY';
      throw e;
    }
    return new Anthropic({ apiKey: key, maxRetries: 3, timeout: 10 * 60 * 1000 });
  }

  guardSpend() {
    const s = this.store.data.settings;
    if (this.store.spentToday() >= s.dailyCapUsd) {
      const e = new Error(`وصلنا للحد الأقصى للصرف النهارده (${s.dailyCapUsd}$). تقدر ترفعه من الإعدادات ⚙️.`);
      e.code = 'CAP';
      throw e;
    }
  }

  engine() { return this.store.data.settings.engine === 'api' ? 'api' : 'subscription'; }

  // job = { history: [{role:'user'|'assistant', text}], prompt, files }
  async converse(charId, job, opts = {}) {
    if (this.engine() === 'subscription') return this.converseCLI(charId, job, opts);
    return this.converseAPI(charId, job, opts);
  }

  // ===== عن طريق مفتاح API (بيتحاسب على قد الاستخدام) =====
  async converseAPI(charId, job, { effort = 'medium', noActions = false, extraSystem = '', mode = 'chat' } = {}) {
    this.guardSpend();
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const model = this.store.data.settings.model;
    const client = this.client();
    const system = [{ type: 'text', text: buildSystem(char, state, Object.values(this.chars), [...this.ctxLines(charId), ...this.styleLines(charId)], mode) + (extraSystem ? `\n\n${extraSystem}` : ''), cache_control: { type: 'ephemeral' } }];
    const tools = noActions ? [] : toolsFor(char);
    const events = [];
    const convo = (job.history || []).map((m) => ({ role: m.role, content: m.text }));
    while (convo.length && convo[0].role !== 'user') convo.shift();
    convo.push({ role: 'user', content: [...fileBlocks(job.files), { type: 'text', text: job.prompt || 'بص على المرفق ده.' }] });
    let finalText = '';

    for (let i = 0; i < 6; i++) {
      const params = {
        model,
        max_tokens: 16000,
        system,
        ...(tools.length ? { tools, tool_choice: { type: 'auto' } } : {}),
        messages: convo,
        output_config: { effort },
      };
      if (MODELS[model]?.fallback) {
        params.betas = ['server-side-fallback-2026-07-01'];
        params.fallbacks = 'default';
      }
      const res = await client.beta.messages.create(params);
      this.store.addSpend(costOf(model, res.usage || {}));

      if (res.stop_reason === 'refusal') {
        finalText = 'معلش يا باشمهندس، مش هقدر أساعد في الطلب ده بالذات. ممكن نجرب نصيغه بشكل تاني؟';
        break;
      }

      const texts = res.content.filter((b) => b.type === 'text').map((b) => b.text);
      if (texts.length) finalText = texts.join('\n\n');

      const toolUses = res.content.filter((b) => b.type === 'tool_use');
      if (res.stop_reason !== 'tool_use' || toolUses.length === 0) break;

      // نرجّع رد الموديل كامل زي ما هو (بالـ thinking blocks) جوه نفس اللفة
      convo.push({ role: 'assistant', content: res.content });
      const results = [];
      for (const tu of toolUses) {
        results.push(this.runTool(charId, tu, events));
      }
      convo.push({ role: 'user', content: results });
    }

    return { text: finalText || '(مفيش رد)', events };
  }

  // ===== عن طريق اشتراك Claude (Claude Code متسطب ومتسجل دخول على الجهاز) =====
  async converseCLI(charId, job, { effort = 'medium', timeoutMs, noActions = false, mode = 'chat' } = {}) {
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const model = this.store.data.settings.model;
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }

    const system = [
      buildSystem(char, state, Object.values(this.chars), [...this.ctxLines(charId), ...this.styleLines(charId)], mode),
      '',
      '## طريقة الرد (مهم)',
      '- ردك بيروح لإسلام كرسالة شات جوه برنامج المكتب. حط الرد كله في reply.',
      '- مفيش أدوات اسمها save_rule أو assign_task هنا: بدلها، حط أي قاعدة لازم تتحفظ في save_rules (كل قاعدة جملة قصيرة).',
      char.id === 'boussy' ? `- وأي تاسك هتوزعيه حطيه في assign_tasks (to: ${TEAM_JOBS}).` : '- assign_tasks سيبها فاضية دايمًا.',
      '- لو فيه مرفقات، افتحها بأداة Read من المسارات اللي في الرسالة قبل ما ترد.',
      '- ما تشتغلش على أي ملفات تانية على الجهاز، ومن غير أي أوامر.',
    ].join('\n');

    const parts = [];
    const hist = job.history || [];
    if (hist.length) {
      parts.push('## الكلام اللي فات بينك وبين إسلام (للسياق بس)');
      for (const m of hist) parts.push(`${m.role === 'user' ? 'إسلام' : char.name}: ${m.text}`);
      parts.push('');
      parts.push('## رسالة إسلام الجديدة (رد عليها هي)');
    }
    parts.push(job.prompt || 'بص على المرفق ده.');
    const files = (job.files || []).filter((f) => f?.path && fs.existsSync(f.path));
    if (files.length) {
      parts.push('', 'المرفقات (افتحها بأداة Read):');
      files.forEach((f) => parts.push(`- ${f.name}: ${f.readPath || f.path}`));
    }

    const schema = {
      type: 'object',
      properties: {
        reply: { type: 'string' },
        save_rules: { type: 'array', items: { type: 'string' } },
        assign_tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: { to: { type: 'string', enum: REAL_TEAM }, title: { type: 'string' }, details: { type: 'string' }, due_at: { type: 'string' }, recurrence: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly', 'monthly'] }, time: { type: 'string' }, notify_telegram: { type: 'boolean' }, telegram_message: { type: 'string' } },
            required: ['to', 'title', 'details', 'due_at'],
          },
        },
      },
      required: ['reply'],
    };

    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `system-${charId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');

    const args = [
      ...cli.args,
      '-p',
      '--output-format', 'json',
      '--no-session-persistence',
      // ما نحمّلش إعدادات المستخدم (hooks وبروكسيات برامج تانية) علشان ما تبوظش الاتصال
      '--setting-sources', 'project',
      '--system-prompt-file', sysFile,
      '--json-schema', JSON.stringify(schema),
      '--effort', effort,
      '--disable-slash-commands',
      '--strict-mcp-config',
    ];
    const dirs = new Set(files.map((f) => path.dirname(f.readPath || f.path)));
    if (this.library && this.store.data.files?.length) dirs.add(this.library.dir);
    if (this.suppliers?.list().length) dirs.add(path.dirname(this.suppliers.sharedPath()));
    if (dirs.size) args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
    else args.push('--tools', '');

    let out;
    try {
      out = await runCli(cli.cmd, args, parts.join('\n'), {
        cwd: work,
        env: cli.env,
        timeoutMs: timeoutMs || (effort === 'high' ? 20 : 6) * 60 * 1000,
      });
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }

    let data;
    try {
      const lines = out.stdout.trim().split('\n').filter(Boolean);
      data = JSON.parse(lines[lines.length - 1]);
    } catch {
      throw noResultError(out);
    }
    if (data.is_error || (data.subtype && data.subtype !== 'success')) {
      throw cliError(String(data.result || data.subtype || 'خطأ'));
    }
    let so = data.structured_output;
    if (!so && typeof data.result === 'string') {
      try { so = JSON.parse(data.result); } catch { so = { reply: data.result }; }
    }
    const events = [];
    if (noActions) return { text: String(so?.reply || '').trim(), events };
    for (const rule of so?.save_rules || []) {
      this.runTool(charId, { id: 'cli', name: 'save_rule', input: { rule } }, events);
    }
    if (charId === 'boussy') {
      for (const t of so?.assign_tasks || []) {
        this.runTool(charId, { id: 'cli', name: 'assign_task', input: t }, events);
      }
    }
    return { text: String(so?.reply || '').trim() || '(مفيش رد)', events };
  }

  runTool(charId, tu, events) {
    let input = tu.input;
    if (typeof input === 'string') {
      try { input = JSON.parse(input); } catch { input = {}; }
    }
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    try {
      if (tu.name === 'save_rule') {
        const rule = String(input.rule || '').trim();
        if (!rule) throw new Error('القاعدة فاضية');
        const same = (t) => String(t).replace(/[\s.،,؛!]+/g, ' ').trim();
        if (state.rules.some((r) => same(r.text) === same(rule))) return { type: 'tool_result', tool_use_id: tu.id, content: 'القاعدة دي محفوظة عندك من قبل كده.' };
        // from: feedback = من ملاحظاته على تاسك، edits = من تعديله بإيده على مسودة
        state.rules.push({ id: `r${Date.now()}${Math.random().toString(36).slice(2, 6)}`, text: rule, at: Date.now(), from: tu.from || this.ruleSource[charId] || 'chat' });
        this.store.save();
        const ev = { type: 'rule', charId, rule };
        events.push(ev);
        this.onToolEvent?.(ev);
        return { type: 'tool_result', tool_use_id: tu.id, content: 'اتحفظت في دليل الشغل.' };
      }
      if (tu.name === 'assign_task' && charId === 'boussy') {
        if (!REAL_TEAM.includes(input.to)) throw new Error('الموظف ده مش من الفريق الشغال');
        const ev = { type: 'assign', from: 'boussy', to: input.to, title: input.title, details: input.details, due_at: input.due_at, recurrence: input.recurrence && input.recurrence !== 'none' ? input.recurrence : null, time: input.time, days_of_week: input.days_of_week, notify_telegram: input.notify_telegram, telegram_message: input.telegram_message };
        events.push(ev);
        this.onToolEvent?.(ev);
        return { type: 'tool_result', tool_use_id: tu.id, content: `التاسك اتسلّم لـ ${this.chars[input.to].name} وهيبدأ فيه.` };
      }
      throw new Error('أداة مش معروفة');
    } catch (err) {
      return { type: 'tool_result', tool_use_id: tu.id, content: `حصل خطأ: ${err.message}`, is_error: true };
    }
  }

  // شات: بنبعت آخر ٢٠ رسالة (نص بس) + المرفقات بتاعة الرسالة الجديدة
  // طلب بنتيجة منظمة (JSON) من شخصية معينة: عروض الأسعار وغيرها
  async structured(charId, prompt, schema, { effort = 'medium', files = [], timeoutMs = 6 * 60 * 1000 } = {}) {
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const system = buildSystem(char, state, Object.values(this.chars), this.styleLines(charId), 'work');
    if (this.engine() !== 'subscription') {
      this.guardSpend();
      const model = this.store.data.settings.model;
      const res = await this.client().beta.messages.create({
        model, max_tokens: 16000, system,
        tools: [{ name: 'answer', description: 'النتيجة', input_schema: schema }],
        tool_choice: { type: 'tool', name: 'answer' },
        messages: [{ role: 'user', content: [...fileBlocks(files), { type: 'text', text: prompt }] }],
      });
      this.store.addSpend(costOf(model, res.usage || {}));
      const tu = res.content.find((b) => b.type === 'tool_use');
      if (!tu) throw new Error('ما رجعش نتيجة');
      return tu.input;
    }
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }
    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `sys-${charId}-${Date.now()}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');
    const ok = (files || []).filter((f) => f?.path && fs.existsSync(f.path));
    let text = prompt;
    if (ok.length) text += `\n\nالملفات (افتحها بأداة Read):\n${ok.map((f) => `- ${f.name}: ${f.readPath || f.path}`).join('\n')}`;
    const args = [
      ...cli.args, '-p', '--output-format', 'json', '--no-session-persistence', '--setting-sources', 'project',
      '--system-prompt-file', sysFile, '--json-schema', JSON.stringify(schema), '--effort', effort,
      '--disable-slash-commands', '--strict-mcp-config',
    ];
    if (ok.length) args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...new Set(ok.map((f) => path.dirname(f.readPath || f.path))));
    else args.push('--tools', '');
    let out;
    try {
      out = await runCli(cli.cmd, args, text, { cwd: work, env: cli.env, timeoutMs });
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }
    let data;
    try {
      const lines = out.stdout.trim().split('\n').filter(Boolean);
      data = JSON.parse(lines[lines.length - 1]);
    } catch {
      throw noResultError(out);
    }
    if (data.is_error || (data.subtype && data.subtype !== 'success')) throw cliError(String(data.result || data.subtype || 'خطأ'));
    let so = data.structured_output;
    if (!so && typeof data.result === 'string') { try { so = JSON.parse(data.result); } catch { so = null; } }
    if (!so) throw new Error('ما رجعش نتيجة مفهومة، جرب تاني.');
    return so;
  }

  // تعديلات إسلام على مسودات الموظف (آخر أفكار كيرو بتتحقن في الـ Workflows بتاعته بس)
  styleLines(charId) {
    if (!this.style) return [];
    const t = this.style.editsBlock(charId, 8);
    return t ? [t, ''] : [];
  }

  // الشغل الخفيف المتكرر (فرز الواتساب، ردود قصيرة، ملخصات): Gemini Flash علشان اشتراك Claude يفضل للشغل التقيل.
  // من غير مفتاح Gemini (أو لو وقع أو وصل للحد) بيرجع لـ Claude لوحده. geminiOnly: بيرجّع null بدل Claude.
  async fastStructured(charId, prompt, schema, { geminiOnly = false, timeoutMs } = {}) {
    let key = '';
    try { key = this.gemini?.key() || ''; } catch { /* مفيش مفتاح أو الحد اليومي خلص */ }
    if (key) {
      try {
        const char = this.chars[charId];
        const system = buildSystem(char, this.store.charState(charId, char), Object.values(this.chars), this.styleLines(charId), 'work');
        const { json } = await gApi.generate({
          key, model: this.gemini.model(), timeoutMs: 30000, retryWaits: [1000],
          body: { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: gApi.schemaOf(schema), maxOutputTokens: 8192 } },
        });
        this.gemini.spend(gApi.costOf('stt', json.usageMetadata));
        const out = JSON.parse(gApi.textOf(json));
        const missing = (schema.required || []).filter((k) => out?.[k] === undefined || out[k] === '');
        if (missing.length) throw new Error(`الرد ناقص: ${missing.join('، ')}`);
        return out;
      } catch (err) {
        this.lastGeminiError = { at: Date.now(), text: String(err?.message || err) };
      }
    }
    return geminiOnly ? null : this.structured(charId, prompt, schema, { effort: 'low', ...(timeoutMs ? { timeoutMs } : {}) });
  }

  // ===== الموظف الشغال بجد: Claude Code بأدواته في فولدر شغل لوحده، وبيفتكر الكلام اللي فات =====
  // opts: { mcpConfig, addDirs, onEvent, onChild, session: true|false, history }
  async agentRun(charId, prompt, files = [], opts = {}) {
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const ws = this.workspace(charId);
    const mem = this.memories(charId);
    const tone = (this.store.data.waTone || {})[charId] || (charId === 'mohra' ? TONE_DEFAULT : '');
    const toneLines = tone ? ['', '## دليل أسلوب الواتساب (اتفقت عليه مع إسلام، التزم بيه في أي رسالة لعميل)', tone] : [];
    const system = [buildSystem(char, state, Object.values(this.chars), [...this.ctxLines(charId), ...this.styleLines(charId)], 'work'), '', ...agentRules(charId, ws), ...toneLines, '', ...this.skillLines(charId), mem].join('\n');
    opts = { ...opts, addDirs: [...(opts.addDirs || []), path.join(path.dirname(ws), '_shared')] };
    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `agent-${charId}-${Date.now()}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');
    const sessions = this.store.data.sessions || (this.store.data.sessions = {});
    const useSession = opts.session !== false;
    const before = snapshot(ws);

    const body = [];
    // مع أي صورة أو ملف بنبعت آخر ٦ رسايل دايمًا (حتى لو الجلسة مكمّلة) علشان المرفق ما يقطعش الموضوع
    const history = opts.history || (files.length ? this.store.chat(charId).slice(-6).map(chatLine) : []);
    const ask = (fresh) => {
      const parts = [];
      const past = fresh ? history : files.length ? history.slice(-6) : [];
      if (past.length) {
        parts.push('## آخر كلام بينك وبين إسلام (للسياق بس)');
        for (const m of past) parts.push(`${m.role === 'user' ? 'إسلام' : char.name}: ${String(m.text).slice(0, 1500)}`);
        parts.push('', '## إسلام بيقولك دلوقتي');
      }
      parts.push(prompt || '(بعتلك ملفات من غير كلام)');
      if (files.length) {
        parts.push('', 'الملفات اللي إسلام بعتها (افتحها بأداة Read):');
        for (const f of files) parts.push(`- ${f.name}: ${f.readPath || f.path}`);
      }
      return parts.join('\n');
    };

    const run = async (resumeId) => {
      let result = null;
      const sid = resumeId || (useSession ? crypto.randomUUID() : '');
      const tools = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebSearch', 'WebFetch'];
      const allowed = [...tools, 'mcp__ibtkar_office', 'mcp__ibtkar_cad',
        ...['save_rule', 'skill_list', 'skill_update', 'set_active_context', 'autocad_export_boq', 'lead_list', 'lead_update', 'assign_task', 'social_draft', 'boq_list', 'boq_template', 'boq_get', 'boq_save', 'wa_chats', 'wa_read', 'wa_send', 'calendar_list', 'calendar_add', 'project_list', 'project_plan_add', 'followup_add', 'followup_list', 'generate_image'].map((t) => `mcp__ibtkar_office__${t}`),
        ...['cad_status', 'assets_list', 'assets_scan', 'plan_check', 'plan_build', 'autocad_info', 'autocad_takeoff', 'autocad_screenshot', 'sketchup_info', 'sketchup_screenshot'].map((t) => `mcp__ibtkar_cad__${t}`)];
      const dirs = [...new Set([ws, ...(opts.addDirs || []), ...files.map((f) => path.dirname(f.readPath || f.path))])].filter((d) => d && fs.existsSync(d));
      const args = [
        ...cli.args, '-p',
        '--output-format', 'stream-json', '--verbose',
        '--setting-sources', 'project',
        '--system-prompt-file', sysFile,
        '--disable-slash-commands', '--strict-mcp-config',
        ...(opts.mcpConfig ? ['--mcp-config', opts.mcpConfig] : []),
        ...(resumeId ? ['--resume', resumeId] : sid ? ['--session-id', sid] : ['--no-session-persistence']),
        '--tools', tools.join(','),
        '--max-turns', '60', '--effort', opts.effort || 'medium',
        ...(opts.model ? ['--model', opts.model] : []),
        '--add-dir', ...dirs,
        '--allowedTools', ...allowed,
      ];
      const out = await runCli(cli.cmd, args, ask(!resumeId), {
        cwd: ws, env: cli.env, timeoutMs: 30 * 60 * 1000, onChild: opts.onChild,
        onLine: (l) => {
          const d = JSON.parse(l);
          if (d.type === 'assistant') {
            for (const b of d.message?.content || []) {
              if (b.type === 'text' && b.text.trim()) body.push(b.text.trim());
              if (b.type === 'tool_use') opts.onEvent?.({ kind: 'tool', id: b.id, name: String(b.name).replace(/^mcp__ibtkar_(cad|office)__/, ''), input: b.input || {} });
            }
          } else if (d.type === 'user') {
            for (const b of Array.isArray(d.message?.content) ? d.message.content : []) {
              if (b.type !== 'tool_result') continue;
              const items = Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content || '') }];
              const txt = items.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
              opts.onEvent?.({ kind: 'tool_result', id: b.tool_use_id, error: !!b.is_error, text: txt.slice(0, 1500), shot: /صورة: (.+?\.png)/.exec(txt)?.[1] || '' });
            }
          } else if (d.type === 'result') result = d;
        },
      });
      if (!result) throw noResultError(out);
      if (result.subtype === 'error_max_turns') return { text: 'خدت خطوات كتير قوي ولسه ما خلصتش. قولّي أكمل؟', incomplete: true, sid: result.session_id || sid };
      if (result.is_error || (result.subtype && result.subtype !== 'success')) throw cliError(String(result.result || result.subtype || 'خطأ'));
      return { text: String(result.result || body[body.length - 1] || '').trim(), sid: result.session_id || sid };
    };

    try {
      let r;
      const old = useSession ? sessions[charId] : '';
      try {
        r = await run(old || '');
      } catch (err) {
        if (['NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) throw err;
        if (!old && err.code !== 'NO_RESULT') throw err;
        // الجلسة القديمة مش موجودة أو باظت: نبدأ واحدة جديدة ومعاها آخر الكلام
        delete sessions[charId];
        r = await run('');
      }
      if (useSession && r.sid) { sessions[charId] = r.sid; this.store.save(); }
      const outputs = changed(ws, before);
      return { text: r.text || 'خلصت 👌', incomplete: !!r.incomplete, outputs, events: [] };
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }
  }

  // قواعد التشغيل + السياق النشط + فهرس المهارات (الملفات نفسها بتتقري بـ Read وقت الحاجة)
  skillLines(charId) {
    if (!this.skills) return [];
    return [this.skills.brainText(['agent-os.md']), this.skills.contextPromptBlock(charId), this.skills.promptIndex(charId)].filter(Boolean).flatMap((t) => [t, '']);
  }

  // الدفتر الشخصي ودفتر الشركة بيتحطوا في دماغ الموظف كل مرة
  memories(charId) {
    const ws = this.workspace(charId);
    const read = (f, max) => { try { const t = fs.readFileSync(f, 'utf8').trim(); return t.length > max ? `${t.slice(0, max)}\n…(الباقي في الملف)` : t; } catch { return ''; } };
    return ['## دفترك (memory.md)', read(path.join(ws, 'memory.md'), 8000) || '(فاضي)', '', '## دفتر الشركة (company.md)', read(path.join(this.store.dir, 'workspace', '_shared', 'company.md'), 8000) || '(فاضي)'].join('\n');
  }

  workspace(charId) {
    const ws = path.join(this.store.dir, 'workspace', charId);
    fs.mkdirSync(path.join(ws, 'out'), { recursive: true });
    const shared = path.join(this.store.dir, 'workspace', '_shared');
    fs.mkdirSync(shared, { recursive: true });
    const char = this.chars[charId] || { name: charId };
    const seed = (f, text) => { if (!fs.existsSync(f)) fs.writeFileSync(f, text, 'utf8'); };
    seed(path.join(ws, 'memory.md'), [`# دفتر ${char.name}`, '', '## عن إسلام وذوقه', '', '## العملاء والمشاريع', '', '## قرارات واتفاقات', '', '## حاجات اتعلمتها', ''].join('\n'));
    seed(path.join(shared, 'company.md'), ['# دفتر شركة ابتكار (الفريق كله بيقرا ويكتب هنا)', '', '- ابتكار: تصميم وتنفيذ إنتيريور، مطابخ، نجارة، دريسنج، شوب دروينج. رئيس مجلس الإدارة المهندس إسلام، والـ Director بوسي.', '', '## العملاء', '', '## المشاريع الشغالة', '', '## قرارات الشركة', '', '## موردين وأسعار', ''].join('\n'));
    // معرفة ثابتة للموظف (طرق حساب الكميات وغيرها)
    const kn = path.join(__dirname, '..', 'assets', 'knowledge');
    const want = { kareem: ['boq-methods.md', 'supplier-prices.json'], mahmoud: ['boq-methods.md', 'supplier-prices.json'], boussy: ['boq-methods.md'] }[charId] || [];
    if (want.length) {
      fs.mkdirSync(path.join(ws, 'knowledge'), { recursive: true });
      for (const f of want) {
        try { fs.copyFileSync(path.join(kn, f), path.join(ws, 'knowledge', f)); } catch { /* ignore */ }
      }
    }
    return ws;
  }

  // كريم بيشتغل بنفسه على الأوتوكاد والسكتش اب المفتوحين على الجهاز (عن طريق سيرفر أدوات cad)
  // onEvent: ({ kind: 'text'|'tool'|'tool_result'|'init', ... }) ; onChild: علشان زرار "وقّف"
  async cadWork({ request, files = [], history = [], mcpConfig, onEvent, onChild }) {
    if (this.engine() !== 'subscription') {
      const e = new Error('شغل كريم على الأوتوكاد والسكتش اب محتاج اشتراك Claude (Claude Code). غيّر طريقة التشغيل من الإعدادات ⚙️.');
      e.code = 'NEED_CLI';
      throw e;
    }
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }
    const char = this.chars.kareem;
    const state = this.store.charState('kareem', char);
    const system = [
      buildSystem(char, state, Object.values(this.chars), this.ctxLines('kareem'), 'work'),
      '',
      '## إنت دلوقتي شغال على الأوتوكاد والسكتش اب المفتوحين على كمبيوتر المكتب، بطريقة ثابتة ومحسوبة',
      '- إنت ما بتكتبش كود رسم خالص. شغلك إنك تطلع "بلان JSON" مظبوط، والبرنامج هو اللي بيرسمه (plan_build).',
      '- الخطوات بالترتيب:',
      '  1. cad_status تشوف إيه المفتوح. لو البرنامج المطلوب مقفول قول لإسلام يفتحه ووقف (أو اعمل DXF بس لو طلب كده).',
      '  2. لو فيه صورة بلان: افتحها بـ Read واقرا منها كل المقاسات. الوحدات كلها مللي، ونقطة (0,0) أسفل شمال البلان.',
      '  3. assets_list تشوف مكتبة بلوكات إسلام. الأثاث والأجهزة الصحية والمطابخ من المكتبة دي بس (asset id). لو حاجة مش موجودة في المكتبة ما ترسمهاش واكتبها في التقرير.',
      '  4. اكتب البلان: walls (خط النص + السُمك: خارجي 250، داخلي 120 لو مش مكتوب)، openings على الحيطان بالـ offset من أول الحيطة، rooms (المضلع الداخلي واسمها بالعربي)، assets (x,y = نص القطعة، rotation بالدرجات).',
      '  5. plan_check وصلّح كل المشاكل اللي يقولها قبل الرسم.',
      '  6. plan_build. وبعدها بص على الصور بعين مهندس: تداخل؟ قطعة طايرة أو برا الأوضة؟ باب بيخبط؟ حيطة ناقصة؟ لو فيه غلط صلّح الـ JSON وارسم تاني. أقصى حاجة ٣ تصليحات.',
      '- كل مقاس خمنته لازم يتكتب في assumptions، وما تألفش أرقام مهمة: لو مقاس أساسي مش باين خالص اسأل إسلام في التقرير.',
      '- plan_build بيمسح بس اللي هو رسمه قبل كده، ورسم إسلام نفسه ما بيتلمسش. وبيعمل ملف DXF ونسخة احتياطية لوحده.',
      '- ممنوع: تحفظ أو تقفل أو تفتح ملفات، أو تكلم النت.',
      '- في الآخر اكتب لإسلام بالمصري وبشخصيتك: عملت إيه بالظبط (في نقط قصيرة)، وإيه اللي محتاج يراجعه أو يقرره. من غير كود.',
    ].join('\n');
    const parts = [];
    if (history.length) {
      parts.push('## آخر شغل عملته على الكمبيوتر (للسياق)');
      for (const h of history) parts.push(`- إسلام طلب: ${h.request}\n  وإنت قلت في الآخر: ${String(h.summary || '').slice(0, 600)}`);
      parts.push('', '## الطلب الجديد من إسلام');
    }
    parts.push(request);
    if (files.length) {
      parts.push('', '## مرفقات من إسلام (افتحها بأداة Read واقرا منها المقاسات والتقسيم قبل ما ترسم):');
      for (const f of files) parts.push(`- ${f.name}: ${f.path}`);
      parts.push('- لو مقاس مش واضح في الصورة، اكتب افتراضك صريح في الآخر عشان إسلام يراجعه.');
    }
    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `cad-${Date.now()}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');
    let result = null;
    const args = [
      ...cli.args, '-p',
      '--output-format', 'stream-json', '--verbose',
      '--no-session-persistence', '--setting-sources', 'project',
      '--system-prompt-file', sysFile,
      '--disable-slash-commands', '--strict-mcp-config', '--mcp-config', mcpConfig,
      '--tools', files.length ? 'Read' : '',
      ...(files.length ? ['--add-dir', ...[...new Set(files.map((f) => path.dirname(f.path)))]] : []),
      '--allowedTools', ...(files.length ? ['Read'] : []), 'mcp__ibtkar_cad', ...['cad_status', 'assets_list', 'assets_scan', 'plan_check', 'plan_build', 'autocad_info', 'autocad_takeoff', 'autocad_screenshot', 'sketchup_info', 'sketchup_screenshot'].map((t) => `mcp__ibtkar_cad__${t}`),
      '--max-turns', '80', '--effort', 'medium',
    ];
    try {
      const out = await runCli(cli.cmd, args, parts.join('\n'), {
        cwd: work, env: cli.env, timeoutMs: 40 * 60 * 1000, onChild,
        onLine: (l) => {
          const d = JSON.parse(l);
          if (d.type === 'system' && d.subtype === 'init') {
            const srv = (d.mcp_servers || []).find((x) => x.name === 'ibtkar_cad');
            onEvent?.({ kind: 'init', ok: !srv || srv.status === 'connected', status: srv?.status || '' });
          } else if (d.type === 'assistant') {
            for (const b of d.message?.content || []) {
              if (b.type === 'text' && b.text.trim()) onEvent?.({ kind: 'text', text: b.text.trim() });
              if (b.type === 'tool_use') onEvent?.({ kind: 'tool', id: b.id, name: String(b.name).replace(/^mcp__ibtkar_cad__/, ''), input: b.input || {} });
            }
          } else if (d.type === 'user') {
            const blocks = Array.isArray(d.message?.content) ? d.message.content : [];
            for (const b of blocks) {
              if (b.type !== 'tool_result') continue;
              const items = Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content || '') }];
              const txt = items.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
              const shot = /صورة: (.+?\.png)/.exec(txt)?.[1] || '';
              onEvent?.({ kind: 'tool_result', id: b.tool_use_id, error: !!b.is_error, text: txt.slice(0, 1500), shot });
            }
          } else if (d.type === 'result') result = d;
        },
      });
      if (!result) throw noResultError(out);
      if (result.is_error || (result.subtype && result.subtype !== 'success')) {
        if (result.subtype === 'error_max_turns') return { text: 'خدت خطوات كتير قوي ولسه ما خلصتش. قولّي أكمل ولا نقف هنا؟', turns: result.num_turns };
        throw cliError(String(result.result || result.subtype || 'خطأ'));
      }
      return { text: String(result.result || '').trim() || 'خلصت 👌', turns: result.num_turns, cost: result.total_cost_usd };
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }
  }

  // المكالمة: رد قصير بالكلام، وبيوصل حتة حتة (onDelta) علشان الصوت يبدأ من أول جملة
  async voiceChat(charId, text, onDelta) {
    const char = this.chars[charId];
    const history = this.store.chat(charId).slice(0, -1).slice(-12).map((m) => ({
      role: m.role === 'islam' ? 'user' : 'assistant',
      text: m.text,
    }));
    const voiceRules = [
      '## إنت دلوقتي في مكالمة صوتية مع إسلام (مهم)',
      '- ردك هيتقري بصوتك على طول، فاتكلم زي ما بتتكلم في التليفون بالمصري.',
      '- جملة لتلات جمل قصيرة بالكتير، إلا لو إسلام طلب تفاصيل.',
      '- من غير إيموجي ولا نقط ولا عناوين ولا لينكات ولا أي تنسيق.',
      '- كلام إسلام جاي من المايك، فلو فيه كلمة غريبة خمّن قصده من السياق.',
    ].join('\n');
    if (this.engine() !== 'subscription') {
      const r = await this.converseAPI(charId, { history, prompt: text }, { effort: 'low', noActions: true, extraSystem: voiceRules });
      onDelta?.(r.text);
      return r;
    }
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }
    const state = this.store.charState(charId, char);
    const system = buildVoiceSystem(char, state, voiceRules);
    const parts = [];
    if (history.length) {
      parts.push('## الكلام اللي فات بينك وبين إسلام (للسياق بس)');
      for (const m of history) parts.push(`${m.role === 'user' ? 'إسلام' : char.name}: ${m.text}`);
      parts.push('', '## إسلام بيقولك دلوقتي (رد عليه هو)');
    }
    parts.push(text);
    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `voice-${charId}-${Date.now()}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');
    let anyDelta = false;
    const run = async (model) => {
      let streamed = '';
      let result = null;
      const args = [
        ...cli.args, '-p',
        '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--no-session-persistence', '--setting-sources', 'project',
        '--system-prompt-file', sysFile,
        ...(model ? ['--model', model] : []),
        '--effort', 'low', '--disable-slash-commands', '--strict-mcp-config', '--tools', '',
      ];
      const out = await runCli(cli.cmd, args, parts.join('\n'), {
        cwd: work, env: cli.env, timeoutMs: 3 * 60 * 1000,
        onLine: (l) => {
          const d = JSON.parse(l);
          if (d.type === 'stream_event' && d.event?.type === 'content_block_delta' && d.event.delta?.type === 'text_delta') {
            streamed += d.event.delta.text;
            anyDelta = true;
            onDelta?.(d.event.delta.text);
          } else if (d.type === 'result') result = d;
        },
      });
      if (!result) throw noResultError(out);
      if (result.is_error || (result.subtype && result.subtype !== 'success')) throw cliError(String(result.result || result.subtype || 'خطأ'));
      const final = String(result.result || streamed).trim();
      if (!streamed && final) onDelta?.(final);
      return { text: final || '(مفيش رد)', events: [] };
    };
    try {
      try {
        return await run('sonnet');
      } catch (err) {
        // لو الموديل السريع مش متاح في الاشتراك، نرجع للموديل العادي
        if (anyDelta || ['NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) throw err;
        return await run(null);
      }
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }
  }

  async chat(charId, text, files) {
    // آخر رسالة في السجل هي رسالة إسلام الجديدة نفسها، فبنستبعدها ونبعتها لوحدها بالمرفقات
    const history = this.store.chat(charId).slice(0, -1).slice(-20).map(chatLine);
    return this.converse(charId, { history, prompt: text, files }, { effort: 'medium' });
  }

  // رد في جروب ابتكار: الشخصية بتشوف آخر الكلام في الجروب وبترد بشخصيتها
  async groupReply(charId, groupLog, files) {
    const names = (who) => (who === 'islam' ? 'إسلام' : this.chars[who]?.name || who);
    const recent = groupLog.slice(-25);
    const last = recent[recent.length - 1];
    const before = recent.slice(0, -1);
    const lines = ['إنت دلوقتي في "جروب ابتكار" على البرنامج: جروب شات فيه إسلام وكل الفريق.'];
    if (before.length) {
      lines.push('', '## آخر الكلام في الجروب');
      for (const m of before) lines.push(`${names(m.who)}: ${m.text}${m.files?.length ? ` [مرفقات: ${m.files.map((f) => f.name).join('، ')}]` : ''}`);
    }
    lines.push('', `## آخر رسالة (${names(last.who)}):`, last.text || '(مرفقات)');
    lines.push('', `اكتب ردك إنت (${this.chars[charId].name}) في الجروب: قصير زي رسايل الواتساب، بشخصيتك، ومن غير ما تكتب اسمك في الأول. لو حد من زمايلك رد قبلك ما تكررش كلامه، كمّل عليه أو اختلف معاه بأدب.`);
    return this.converse(charId, { prompt: lines.join('\n'), files }, { effort: 'low' });
  }

  // ===== أوضة الاجتماعات =====
  meetingContext(m) {
    const nm = (w) => (w === 'islam' ? 'إسلام' : this.chars[w]?.name || w);
    const lines = [m.kind === 'one'
      ? `إنت دلوقتي في اجتماع ون تو ون مع المهندس إسلام في أوضة الاجتماعات${m.topic ? ` عن: ${m.topic}` : ''}.`
      : `إنت دلوقتي في اجتماع الفريق في أوضة الاجتماعات${m.topic ? ` عن: ${m.topic}` : ''}. الحاضرين: إسلام (رئيس الاجتماع)، ${m.members.map(nm).join('، ')}.`];
    const log = m.log.slice(-40);
    if (log.length) { lines.push('', '## الكلام في الاجتماع لحد دلوقتي'); for (const x of log) lines.push(`${nm(x.who)}: ${x.text}`); }
    return lines;
  }

  async meetingReply(charId, m) {
    // عقل الشركة ورادار السوق بيدخلوا كل اجتماع، وهيكل مجلس الإدارة لاجتماعات الخطة والبيزنس بس
    const board = isBoardroom(m);
    const context = this.skills?.meetingContext() || '';
    const lines = [...(context ? [context, ''] : []), ...this.meetingContext(m)];
    lines.push('', `## دورك (${this.chars[charId].name}) تتكلم دلوقتي`);
    lines.push('- اتكلم زي ما بتتكلم في اجتماع حقيقي قدام إسلام: رأيك بصراحة، واقتراحات عملية مرقمة لو ليها لازمة، واسأل لو حاجة مش واضحة.');
    lines.push(board ? '- إنت في وضع مجلس الإدارة: التزم بقوانينه وهيكل المداخلة اللي فوق (٤ لـ ٨ سطور).' : '- من ٢ لـ ٦ سطور.');
    lines.push('- ما تكررش كلام حد قاله قبلك؛ كمّل عليه أو اختلف بأدب. ما تكتبش اسمك في الأول.');
    lines.push('- لو اتفقنا على حاجة هتعملها، قولها في نقطة واضحة (إسلام بيحوّلها تاسك).');
    return this.converse(charId, { prompt: lines.join('\n') }, { effort: 'low', mode: 'meeting' });
  }

  async meetingMinutes(m) {
    const writer = m.kind === 'one' ? m.members[0] : 'boussy';
    const lines = this.meetingContext(m);
    lines.push('', 'الاجتماع خلص. اكتب محضر الاجتماع بالمصري: ملخص قصير، القرارات اللي اتاخدت، والتاسكات (لمين، عنوان قصير، وتفاصيل كفاية إنه يبدأ فيها من غير ما يسأل). ما تألفش قرارات ما اتقالتش.');
    const schema = {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        decisions: { type: 'array', items: { type: 'string' } },
        tasks: { type: 'array', items: { type: 'object', properties: { to: { type: 'string', enum: m.members }, title: { type: 'string' }, details: { type: 'string' } }, required: ['to', 'title', 'details'] } },
        open_questions: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'decisions', 'tasks'],
    };
    return { writer, ...(await this.structured(writer, lines.join('\n'), schema, { effort: 'medium' })) };
  }

  async runTask(task) {
    return this.converse(task.charId, { prompt: this.taskPrompt(task), files: task.files }, { effort: 'high', mode: 'work' });
  }

  taskPrompt(task) {
    const lines = [`تاسك جديد${task.by === 'boussy' ? ' من بوسي' : ' من المهندس إسلام'}: ${task.title}`];
    if (task.details) lines.push('', task.details);
    if (task.result && task.feedback?.length) {
      lines.push('', '--- النسخة اللي فاتت اللي إنت سلمتها ---', task.result);
      lines.push('', '--- ملاحظات إسلام عليها ---');
      task.feedback.forEach((f, i) => lines.push(`${i + 1}. ${f.text}`));
      lines.push('', 'عدّل الشغل بناءً على الملاحظات وسلّم النسخة الجديدة كاملة.');
      lines.push('', `اتعلم من آخر ملاحظة ("${String(task.feedback[task.feedback.length - 1].text).slice(0, 600)}"): لو بتبين طريقة أو تفضيل ينفع تطبقه في شغلك الجاي كله، احفظه قاعدة قصيرة (save_rule أو save_rules حسب اللي متاح عندك) حتى لو إسلام ما قالش "بعد كده". لو تصحيح للشغلة دي بس (اسم، رقم، ميعاد، معلومة عن عميل) ما تحفظش حاجة. وما تكررش قاعدة موجودة في دليل شغلك.`);
    } else {
      lines.push('', 'نفّذ التاسك وسلّم النتيجة جاهزة لمراجعة إسلام. في الآخر اكتب ملاحظاتك أو أسئلتك لو فيه.');
    }
    return lines.join('\n');
  }

  // موظف بيقرا ملف إسلام رفعه ويكتب ملخص ليه
  async readFile(charId, f) {
    const focus = {
      accounts: 'طلّع أهم الأرقام: الداخل والخارج والرصيد، وأي بند غريب أو مصروف كبير، وأي حاجة محتاجة قرار.',
      photos: 'وصف المرحلة اللي المشروع وصلها من الصور، وأي ملاحظة تنفيذية أو مشكلة شايفها.',
      update: 'إيه الجديد في المشروع، وإيه المطلوب بعد كده، ومين في الفريق يتابع.',
    }[f.category] || 'إيه أهم حاجة في الملف وإيه المطلوب منه.';
    const prompt = [
      `إسلام رفع ملف جديد في مكتبة الشركة: "${f.name}"${f.project ? ` (مشروع: ${f.project})` : ''}.`,
      f.note ? `ملاحظة إسلام: ${f.note}` : '',
      `اقرا الملف واكتب ملخص قصير (من ٣ لـ ٦ سطور) هيفضل في ذاكرة كل الفريق. ${focus}`,
      'اكتب الملخص بأسلوبك بس خليه دقيق ومن غير ما تألف أرقام مش موجودة في الملف.',
    ].filter(Boolean).join('\n');
    return this.converse(charId, { prompt, files: [f] }, { effort: 'medium' });
  }

  async banter(aId, bId, situation = '') {
    const a = this.chars[aId];
    const b = this.chars[bId];
    const brief = (c) => `${c.name} (${c.title}): ${(c.personality || []).slice(0, 2).join(' ')} أسلوبه: ${c.style || ''}`;
    const prompt = [
      situation || `إسلام قعّدك جنب ${b.name} في المكتب.`,
      `اكتب مشهد حوار قصير جدًا وطبيعي بينك وبين ${b.name}، من ٢ لـ ٤ سطور، إنت اللي بتبدأ.`,
      `عن ${b.name}: ${brief(b)}`,
      'كل سطر لازم يكون بالشكل ده بالظبط:  الاسم: الكلام',
      `الأسماء المسموحة: ${a.name} و ${b.name} بس. كل سطر جملة أو اتنين بالمصري، بإيموجي خفيف لو يناسب.`,
      'الكلام يبقى من جو المكتب وشغل كل واحد (أو ملفات وتاسكات الشركة لو فيه)، من غير أرقام مخترعة ومن غير مقدمة أو شرح.',
    ].join('\n');
    const { text } = await this.converse(aId, { prompt }, { effort: 'low', noActions: true, timeoutMs: 120000 });
    const ids = { [a.name]: aId, [b.name]: bId, [a.nameEn]: aId, [b.nameEn]: bId };
    const out = [];
    for (const line of String(text).split('\n')) {
      const m = line.replace(/\*\*/g, '').match(/^\s*[-•]?\s*([^:：]{1,20})\s*[:：]\s*(.+)$/);
      if (!m) continue;
      const who = ids[m[1].trim().replace(/[،,.!؟?]/g, '').trim()];
      if (who && m[2].trim()) out.push({ who, text: m[2].trim().slice(0, 220) });
      if (out.length >= 4) break;
    }
    return out;
  }

  async weeklyReport(info) {
    const sec = (title, arr) => (arr.length ? ['', `## ${title}`, ...arr.map((x) => `- ${x}`)] : ['', `## ${title}`, '- مفيش']);
    const lines = [
      'اكتبي لإسلام التقرير الأسبوعي للمكتب (آخر ٧ أيام) بأسلوبك، مترتب بعناوين:',
      '١) الشغل اللي اتعمل، ٢) المشاريع ووصلت لفين، ٣) الفلوس، ٤) العملاء الجداد وعروض الأسعار، ٥) محتاجين قرار منك في إيه، ٦) أهم ٣ حاجات للأسبوع الجاي.',
      'استخدمي الأرقام اللي تحت بس وما تألفيش أي رقم. لو مفيش أرقام فلوس، قولي إن محمود محتاج يسحب أرقام التطبيق.',
      ...sec('التاسكات', info.tasks),
      ...sec('المشاريع', info.projects),
      ...sec('تنبيهات', info.flags),
      ...sec('الفلوس (من تطبيق ابتكار)', info.money),
      ...sec('عملاء جداد وعروض أسعار', info.newClients),
      ...sec('مراجعات كريم وأفكار سارة', [...info.reviews, ...info.moods]),
      '', 'ما تستخدميش أدوات وما توزعيش تاسكات.',
    ];
    return this.converse('boussy', { prompt: lines.join('\n') }, { effort: 'medium', noActions: true });
  }
}

module.exports = { Brain, MODELS, chatLine, isBoardroom, buildSystem, buildVoiceSystem, costOf, runCli, cliError, TONE_DEFAULT };
