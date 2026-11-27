// المخ بتاع الموظفين الشغالين بجد: كل موظف = system prompt من دليل الشخصيات
// + دليل الشغل (قواعد إسلام اللي بيحفظها) + المهارات والمزاج، ومتوصل بـ Claude.
const fs = require('fs');
const path = require('path');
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

function buildSystem(char, state, allChars) {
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
  lines.push('- خليك مختصر ومفيد زي زميل حقيقي في المكتب، مش زي روبوت.');
  lines.push('');
  lines.push('## قواعد ثابتة');
  lines.push('- إنت مش بتشتغل من دماغك: إسلام هو اللي بيدي التوجيهات والتاسكات وبيراجع وراك. لو حاجة مش واضحة اسأل.');
  lines.push('- أي حاجة بتطلع برا الشركة (نشر بوست، بعت رسالة أو إيميل لعميل، أو أي حاجة فيها فلوس زي هدايا الترضية أو الخصومات) بتستنى موافقة إسلام الأول. إنت بتجهزها وتعرضها عليه بس.');
  lines.push('- إنت مش متوصل بأي حساب حقيقي لسه (لا سوشيال ميديا ولا واتساب ولا إيميل). شغلك إنك تفكر وتكتب وتراجع وتقترح.');
  lines.push('- لما إسلام يقولك قاعدة عامة لشغلك من النوع "بعد كده اعمل كذا" أو "أنا دايمًا بحب كذا"، احفظها فورًا بأداة save_rule وقوله إنك حفظتها.');
  if (char.id === 'boussy') {
    lines.push('- إنتي اللي بتوزعي الشغل: لما إسلام يطلب منك توزعي حاجة على الفريق، استخدمي أداة assign_task لكل تاسك (لكيرو أو مهرة أو كريم بس).');
    lines.push('- الفريق اللي شغال بجد: كيرو (ماركتينج)، مهرة (كاستمر سيرفيس)، كريم (شوب دروينج وإنتيريور). باقي المكتب (سارة، سيمو، محمود، مو، زيكو، باتمان، فريدة) موجودين بس مش بياخدوا تاسكات لسه.');
  }
  lines.push('');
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

class Brain {
  constructor({ store, getApiKey, characters, onToolEvent }) {
    this.store = store;
    this.getApiKey = getApiKey;
    this.chars = Object.fromEntries(characters.map((c) => [c.id, c]));
    this.onToolEvent = onToolEvent; // (event) => void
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

  // لفة كاملة مع Claude: بنكمل لحد ما الموظف يخلص (بحد أقصى ٦ لفات أدوات)
  async converse(charId, messages, { effort = 'medium' } = {}) {
    this.guardSpend();
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const model = this.store.data.settings.model;
    const client = this.client();
    const system = [{ type: 'text', text: buildSystem(char, state, Object.values(this.chars)), cache_control: { type: 'ephemeral' } }];
    const tools = toolsFor(char);
    const events = [];
    const convo = [...messages];
    let finalText = '';

    for (let i = 0; i < 6; i++) {
      const params = {
        model,
        max_tokens: 16000,
        system,
        tools,
        tool_choice: { type: 'auto' },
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
  async chat(charId, text, files) {
    // آخر رسالة في السجل هي رسالة إسلام الجديدة نفسها، فبنستبعدها ونبعتها تحت بالمرفقات
    const history = this.store.chat(charId).slice(0, -1).slice(-20);
    const messages = [];
    for (const m of history) {
      let t = m.text;
      if (m.files?.length) t += `\n[مرفقات: ${m.files.map((f) => f.name).join('، ')}]`;
      messages.push({ role: m.role === 'islam' ? 'user' : 'assistant', content: t });
    }
    // أول رسالة لازم تبقى من إسلام
    while (messages.length && messages[0].role !== 'user') messages.shift();
    const content = [...fileBlocks(files), { type: 'text', text: text || 'بص على المرفق ده.' }];
    messages.push({ role: 'user', content });
    return this.converse(charId, messages, { effort: 'medium' });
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
    const content = [...fileBlocks(task.files), { type: 'text', text: lines.join('\n') }];
    return this.converse(task.charId, [{ role: 'user', content }], { effort: 'high' });
  }

  async dailyReport(tasksToday) {
    const lines = ['اعملي لإسلام التقرير اليومي باللي اتعمل النهارده في المكتب، بأسلوبك.'];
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
    return this.converse('boussy', [{ role: 'user', content: lines.join('\n') }], { effort: 'low' });
  }
}

module.exports = { Brain, MODELS, buildSystem, costOf };
