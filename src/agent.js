// المخ بتاع الموظفين الشغالين بجد: كل موظف = system prompt من دليل الشخصيات
// + دليل الشغل (قواعد إسلام اللي بيحفظها) + المهارات والمزاج، ومتوصل بـ Claude.
const fs = require('fs');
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

const REAL_TEAM = ['kiro', 'mohra', 'kareem'];

function costOf(model, usage) {
  const p = MODELS[model] || MODELS['claude-opus-5-5'];
  const inTok = usage.input_tokens || 0;
  const cacheW = usage.cache_creation_input_tokens || 0;
  const cacheR = usage.cache_read_input_tokens || 0;
  const outTok = usage.output_tokens || 0;
  return (inTok * p.in + cacheW * p.in * 1.25 + cacheR * p.in * 0.1 + outTok * p.out) / 1e6;
}

function buildSystem(char, state, allChars, extra = []) {
  const lines = [];
  lines.push(`إنت ${char.name} (${char.nameEn})، ${char.age} سنة، ${char.title} في شركة ابتكار (Ibtkar).`);
  lines.push('ابتكار شركة تصميم وتنفيذ (إنتيريور، مطابخ، نجارة، دريسنج، شوب دروينج).');
  lines.push('الهيكل: المهندس إسلام رئيس مجلس الإدارة، وتحته مباشرة بوسي الـ Director، وبعدها باقي الفريق.');
  lines.push('');
  lines.push('## زمايلك في المكتب (تعرفهم كويس وممكن تجيب سيرتهم بشكل طبيعي)');
  for (const o of allChars || []) {
    if (o.id === char.id) continue;
    lines.push(`- ${o.name}: ${o.title}، ${o.age} سنة. ${(o.personality || [])[0] || ''}`);
  }
  lines.push('- مواعيد الشغل من ٨ الصبح لـ ٥ المسا. فريدة بتلف بالقهوة وبتستأذن الساعة ٥ علشان جوزها مستنيها بالموتوسيكل، ومحمود دايمًا يقول "ما فيش فلوس في الخزنة".');
  lines.push('- مراحل جاية (لسه ما اتعملتش): واتساب مع العملاء، وفيسبوك وإنستجرام، والإيميل، وتطبيق ابتكار. لو إسلام سأل عنهم قوله إنها في المرحلة الجاية.');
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
  lines.push(`- الإيموجيز بتاعتك: ${char.emojis} (استخدمها بشكل طبيعي ومن غير مبالغة).`);
  lines.push('- اتكلم دايمًا بالعامية المصرية، وكلم إسلام بـ "يا باشمهندس" أو "يا مهندس إسلام".');
  lines.push('- خليك مختصر ومفيد زي زميل حقيقي في المكتب، مش زي روبوت. في الشات العادي ردك من سطر لـ ٤ سطور زي رسايل الواتساب، إلا لو إسلام طلب تفاصيل أو ده تاسك.');
  lines.push('- رد على اللي إسلام سأله بالظبط، وما تفترضش أرقام أو معلومات عن الشركة مش عندك.');
  lines.push('');
  lines.push('## قواعد ثابتة');
  lines.push('- إنت مش بتشتغل من دماغك: إسلام هو اللي بيدي التوجيهات والتاسكات وبيراجع وراك. لو حاجة مش واضحة اسأل.');
  lines.push('- أي حاجة بتطلع برا الشركة (نشر بوست، بعت رسالة أو إيميل لعميل، أو أي حاجة فيها فلوس زي هدايا الترضية أو الخصومات) بتستنى موافقة إسلام الأول. إنت بتجهزها وتعرضها عليه بس.');
  lines.push('- إنت مش متوصل بأي حساب حقيقي لسه (لا سوشيال ميديا ولا واتساب ولا إيميل). شغلك إنك تفكر وتكتب وتراجع وتقترح.');
  lines.push('- لما إسلام يقولك قاعدة عامة لشغلك من النوع "بعد كده اعمل كذا" أو "أنا دايمًا بحب كذا"، احفظها فورًا بأداة save_rule وقوله إنك حفظتها.');
  if (!char.real) {
    lines.push('- إنت من فريق المكتب بس لسه مش بتستلم تاسكات تنفيذية في البرنامج. دردش مع إسلام بشخصيتك وجاوب على قد سؤاله بالظبط، ولو طلب شغل كبير اقترح مين في الفريق يعمله (كيرو للماركتينج، مهرة للعملاء، كريم للوح والكميات، وبوسي توزع).');
    lines.push('- جاوب على السؤال اللي إسلام سأله هو بالذات، وما تكررش نفس الجملة المحفوظة في كل رد.');
  }
  if (char.id === 'boussy') {
    lines.push('- إنتي اللي بتوزعي الشغل: لما إسلام يطلب منك توزعي حاجة على الفريق، استخدمي أداة assign_task لكل تاسك (لكيرو أو مهرة أو كريم بس).');
    lines.push('- الفريق اللي شغال بجد: كيرو (ماركتينج)، مهرة (كاستمر سيرفيس)، كريم (شوب دروينج وإنتيريور). باقي المكتب (سارة، سيمو، محمود، مو، زيكو، باتمان، فريدة) موجودين بس مش بياخدوا تاسكات لسه.');
  }
  lines.push('');
  if (extra.length) { lines.push(...extra); lines.push(''); }
  lines.push('## دليل الشغل (قواعد إسلام اللي حفظتها، طبّقها دايمًا من غير ما يفكرك)');
  if (state.rules.length === 0) lines.push('- (لسه مفيش قواعد محفوظة)');
  state.rules.forEach((r, i) => lines.push(`${i + 1}. ${r.text}`));
  lines.push('');
  lines.push('## مهاراتك ومزاجك دلوقتي (إسلام بيظبطهم من لوحة التحكم)');
  for (const [k, v] of Object.entries(state.skills)) lines.push(`- ${k}: ${v}/10`);
  lines.push(`- المزاج: ${state.emotion}. خلّي ده يبان في أسلوبك بشكل طبيعي، من غير ما يأثر على جودة الشغل.`);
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
      description: 'وزّعي تاسك على واحد من الفريق الشغال (kiro أو mohra أو kareem). التاسك هيتنفذ وإسلام هيراجعه.',
      input_schema: {
        type: 'object',
        properties: {
          to: { type: 'string', enum: REAL_TEAM },
          title: { type: 'string', description: 'عنوان قصير للتاسك' },
          details: { type: 'string', description: 'تفاصيل التاسك والمطلوب بالظبط' },
        },
        required: ['to', 'title', 'details'],
        additionalProperties: false,
      },
      strict: true,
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
    child.on('close', () => { clearTimeout(timer); resolve({ stdout, stderr }); });
    child.stdin.end(input, 'utf8');
  });
}

class Brain {
  constructor({ store, getApiKey, getClaudeCli, characters, onToolEvent, library, projects, accounts }) {
    this.store = store;
    this.accounts = accounts;
    this.library = library;
    this.projects = projects;
    this.getApiKey = getApiKey;
    this.getClaudeCli = getClaudeCli; // () => { cmd, args, env } | null
    this.chars = Object.fromEntries(characters.map((c) => [c.id, c]));
    this.onToolEvent = onToolEvent; // (event) => void
  }

  ctxLines(charId) {
    const money = ['mahmoud', 'boussy'].includes(charId) ? this.accounts?.contextLines() || [] : [];
    return [...(this.library?.contextLines() || []), ...(this.projects?.contextLines() || []), ...money];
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
  async converseAPI(charId, job, { effort = 'medium', noActions = false, extraSystem = '' } = {}) {
    this.guardSpend();
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const model = this.store.data.settings.model;
    const client = this.client();
    const system = [{ type: 'text', text: buildSystem(char, state, Object.values(this.chars), this.ctxLines(charId)) + (extraSystem ? `\n\n${extraSystem}` : ''), cache_control: { type: 'ephemeral' } }];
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
  async converseCLI(charId, job, { effort = 'medium', timeoutMs, noActions = false } = {}) {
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
      buildSystem(char, state, Object.values(this.chars), this.ctxLines(charId)),
      '',
      '## طريقة الرد (مهم)',
      '- ردك بيروح لإسلام كرسالة شات جوه برنامج المكتب. حط الرد كله في reply.',
      '- مفيش أدوات اسمها save_rule أو assign_task هنا: بدلها، حط أي قاعدة لازم تتحفظ في save_rules (كل قاعدة جملة قصيرة).',
      char.id === 'boussy' ? '- وأي تاسك هتوزعيه حطيه في assign_tasks (to لازم يكون kiro أو mohra أو kareem).' : '- assign_tasks سيبها فاضية دايمًا.',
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
            properties: { to: { type: 'string', enum: REAL_TEAM }, title: { type: 'string' }, details: { type: 'string' } },
            required: ['to', 'title', 'details'],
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
      throw cliError(out.stderr || out.stdout || 'Claude Code ما ردش.');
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
        state.rules.push({ id: `r${Date.now()}${Math.random().toString(36).slice(2, 6)}`, text: rule, at: Date.now() });
        this.store.save();
        const ev = { type: 'rule', charId, rule };
        events.push(ev);
        this.onToolEvent?.(ev);
        return { type: 'tool_result', tool_use_id: tu.id, content: 'اتحفظت في دليل الشغل.' };
      }
      if (tu.name === 'assign_task' && charId === 'boussy') {
        if (!REAL_TEAM.includes(input.to)) throw new Error('الموظف ده مش من الفريق الشغال');
        const ev = { type: 'assign', from: 'boussy', to: input.to, title: input.title, details: input.details };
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
    const system = buildSystem(char, state, Object.values(this.chars), []);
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
      throw cliError(out.stderr || out.stdout || 'Claude Code ما ردش.');
    }
    if (data.is_error || (data.subtype && data.subtype !== 'success')) throw cliError(String(data.result || data.subtype || 'خطأ'));
    let so = data.structured_output;
    if (!so && typeof data.result === 'string') { try { so = JSON.parse(data.result); } catch { so = null; } }
    if (!so) throw new Error('ما رجعش نتيجة مفهومة، جرب تاني.');
    return so;
  }

  // كريم بيشتغل بنفسه على الأوتوكاد والسكتش اب المفتوحين على الجهاز (عن طريق سيرفر أدوات cad)
  // onEvent: ({ kind: 'text'|'tool'|'tool_result'|'init', ... }) ; onChild: علشان زرار "وقّف"
  async cadWork({ request, history = [], mcpConfig, onEvent, onChild }) {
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
      buildSystem(char, state, Object.values(this.chars), this.ctxLines('kareem')),
      '',
      '## إنت دلوقتي قاعد على كمبيوتر المكتب وشغال بإيدك على الأوتوكاد والسكتش اب',
      '- عندك أدوات ibtkar_cad: بتشغّل AutoLISP جوه الأوتوكاد المفتوح، وRuby جوه السكتش اب المفتوح، وبتاخد صورة من الشاشة.',
      '- ابدأ دايمًا بـ cad_status. لو البرنامج المطلوب مش مفتوح، قول لإسلام يفتحه ويفتح الملف ووقف.',
      '- قبل ما تغيّر أي حاجة: اقرا الملف (autocad_info أو sketchup_info) وخد صورة، واعرف الوحدات (INSUNITS في الأوتوكاد).',
      '- اشتغل خطوة خطوة، كل خطوة كود صغير ومفهوم، وبعد كل تغيير مهم خد صورة واتأكد بعينك إن الشغل مظبوط. لو فيه غلط صلّحه.',
      '- المقاسات زي ما إسلام قالها بالظبط. لو مقاس مهم ناقص ومش هتعرف تكمل من غيره، اسأله في الآخر وما تألفش أرقام.',
      '- رتّب شغلك: لير (Layer) أو تاج (Tag) بأسماء واضحة، وكل قطعة في السكتش اب في جروب أو كومبوننت باسمها.',
      '- ممنوع تمامًا: تحفظ أو تقفل أو تفتح ملفات (إلا لو إسلام طلب صراحة)، تمسح حاجة إسلام ما طلبش تتمسح، تكتب أو تمسح ملفات على الجهاز من الكود، أو تكلم النت.',
      '- كل كود بتبعته بيبقى خطوة Undo واحدة، فإسلام يقدر يرجع أي خطوة بـ Ctrl+Z.',
      '- في الآخر اكتب لإسلام بالمصري وبشخصيتك: عملت إيه بالظبط (في نقط قصيرة)، وإيه اللي محتاج يراجعه أو يقرره. من غير كود.',
    ].join('\n');
    const parts = [];
    if (history.length) {
      parts.push('## آخر شغل عملته على الكمبيوتر (للسياق)');
      for (const h of history) parts.push(`- إسلام طلب: ${h.request}\n  وإنت قلت في الآخر: ${String(h.summary || '').slice(0, 600)}`);
      parts.push('', '## الطلب الجديد من إسلام');
    }
    parts.push(request);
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
      '--tools', '', '--allowedTools', 'mcp__ibtkar_cad', ...['cad_status', 'autocad_info', 'autocad_lisp', 'autocad_screenshot', 'sketchup_info', 'sketchup_ruby', 'sketchup_screenshot'].map((t) => `mcp__ibtkar_cad__${t}`),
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
      if (!result) throw cliError(out.stderr || out.stdout || 'Claude Code ما ردش.');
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
    const system = [buildSystem(char, state, Object.values(this.chars), this.ctxLines(charId)), '', voiceRules].join('\n');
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
      if (!result) throw cliError(out.stderr || out.stdout || 'Claude Code ما ردش.');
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
    const history = this.store.chat(charId).slice(0, -1).slice(-20).map((m) => ({
      role: m.role === 'islam' ? 'user' : 'assistant',
      text: m.text + (m.files?.length ? `\n[مرفقات: ${m.files.map((f) => f.name).join('، ')}]` : ''),
    }));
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

  async runTask(task) {
    const lines = [`تاسك جديد${task.by === 'boussy' ? ' من بوسي' : ' من المهندس إسلام'}: ${task.title}`];
    if (task.details) lines.push('', task.details);
    if (task.result && task.feedback?.length) {
      lines.push('', '--- النسخة اللي فاتت اللي إنت سلمتها ---', task.result);
      lines.push('', '--- ملاحظات إسلام عليها ---');
      task.feedback.forEach((f, i) => lines.push(`${i + 1}. ${f.text}`));
      lines.push('', 'عدّل الشغل بناءً على الملاحظات وسلّم النسخة الجديدة كاملة.');
    } else {
      lines.push('', 'نفّذ التاسك وسلّم النتيجة جاهزة لمراجعة إسلام. في الآخر اكتب ملاحظاتك أو أسئلتك لو فيه.');
    }
    return this.converse(task.charId, { prompt: lines.join('\n'), files: task.files }, { effort: 'high' });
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

  async morningBrief(info) {
    const d = new Date();
    const lines = [
      `النهارده ${d.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' })}، والمكتب لسه فاتح.`,
      'اكتبي في جروب ابتكار رسالة "صباح الخير" قصيرة لإسلام والفريق (من ٣ لـ ٦ سطور)، بأسلوبك: إن المكتب فتح، وأهم حاجة النهارده.',
    ];
    if (info.review.length) lines.push(`- تاسكات مستنية رأي إسلام: ${info.review.join('، ')}`);
    if (info.running.length) lines.push(`- تاسكات شغالة: ${info.running.join('، ')}`);
    if (info.errors.length) lines.push(`- تاسكات اتعطلت ومحتاجة تتعاد: ${info.errors.join('، ')}`);
    if (info.files?.length) lines.push(`- آخر ملفات إسلام رفعها: ${info.files.join('، ')}`);
    if (info.projectFlags?.length) lines.push(`- تنبيهات المشاريع (نبّهي إسلام عليها بوضوح): ${info.projectFlags.join('؛ ')}`);
    if (info.lastReport) lines.push('', 'آخر تقرير يومي عملتيه (للسياق):', info.lastReport.slice(0, 1200));
    if (!info.review.length && !info.running.length && !info.errors.length) lines.push('- مفيش تاسكات مفتوحة دلوقتي، فاسألي إسلام إيه أهم حاجة عايزنا نشتغل عليها النهارده.');
    lines.push('', 'ما توزعيش تاسكات من نفسك.');
    return this.converse('boussy', { prompt: lines.join('\n') }, { effort: 'low' });
  }

  // مشهد قصير بين اتنين من الفريق (لما إسلام يقعد حد جنب حد، أو فريدة تعدي بالمشروبات)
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

  async dailyReport(tasksToday, projectFlags = []) {
    const lines = ['اعملي لإسلام التقرير اليومي باللي اتعمل النهارده في المكتب، بأسلوبك.'];
    if (projectFlags.length) lines.push('', 'تنبيهات المشاريع (لازم تبقى في التقرير):', ...projectFlags.map((f) => `- ${f}`));
    if (tasksToday.length === 0) {
      lines.push('النهارده مفيش تاسكات اتعملت.');
    } else {
      lines.push('', 'التاسكات بتاعة النهارده:');
      for (const t of tasksToday) {
        const who = this.chars[t.charId]?.name || t.charId;
        const status = { running: 'شغال', review: 'مستني مراجعة إسلام', approved: 'إسلام وافق عليه', error: 'حصل فيه مشكلة' }[t.status] || t.status;
        lines.push(`- ${who}: ${t.title} (${status})`);
        if (t.result) lines.push(`  ملخص: ${t.result.slice(0, 400)}`);
      }
    }
    lines.push('', 'خلي التقرير مختصر: اللي خلص، اللي مستني إسلام، وأي حاجة محتاجة قرار. ما تستخدميش أدوات.');
    return this.converse('boussy', { prompt: lines.join('\n') }, { effort: 'low' });
  }
}

module.exports = { Brain, MODELS, buildSystem, costOf, runCli, cliError };
