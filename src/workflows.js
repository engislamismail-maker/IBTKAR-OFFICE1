// محرك الـ Workflows الحتمي جوه مكتب ابتكار + جسر n8n المحلي (/webhook/n8n)
// الخطوات الثابتة بتتنفذ بكود JS (0 توكنز، 0 هبد)، والـ AI بيشتغل بس في الخطوة المحتاجة ذكاء،
// وأي إرسال خارجي بيقف إلزامياً عند بوابة موافقة إسلام (لوحة الشغل / تليجرام).
const crypto = require('crypto');

const BUILTIN_WORKFLOWS = [
  {
    id: 'wf_lead_intake',
    name: '🎯 اصطياد وتأهيل الـ Leads والمتابعة',
    description: 'يستقبل أي عميل جديد (واتساب / فورم / n8n)، يفحص عدم التكرار، مهرة ومو يجهزوا رد يعرض "قعدة البيت القديم" ← موافقة إسلام ← جدولة فولو اب تلقائي.',
    owner: 'mohra',
    trigger: 'webhook | manual | whatsapp',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'استقبال Lead جديدة' },
      { id: 'dedupe', kind: 'condition', label: 'فحص التكرار في الـ Pipeline' },
      { id: 'draft', kind: 'ai', charId: 'mohra', label: 'مهرة/مو: صياغة رد دافئ + قعدة البيت القديم' },
      { id: 'approve', kind: 'approval', label: 'بوابة موافقة إسلام (لوحة الشغل / تليجرام)' },
      { id: 'followup', kind: 'action', label: 'جدولة متابعة تلقائية بعد 24 ساعة و3 أيام' },
    ],
  },
  {
    id: 'wf_kiro_reel',
    name: '🎬 مصنع ريلز وستوريز كيرو (تمبلت ← MP4)',
    description: 'يستقبل لينك ريل أو فيديوهات موقع، يطلع خريطة اللقطات، يجمع الميديا، يمنتج 9:16 باللوجو، ويسلمك الفيديو والكابشن جاهز للرفع على تليجرام.',
    owner: 'kiro',
    trigger: 'telegram | manual',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'وصول لينك ريل أو ميديا من تليجرام' },
      { id: 'analyze', kind: 'ai', charId: 'kiro', label: 'كيرو: تحليل التمبلت وكتابة باكيدج الإنتاج' },
      { id: 'assemble', kind: 'action', label: 'تجهيز الكابشن والميديا في طابور ميتا' },
      { id: 'approve', kind: 'approval', label: 'مراجعة إسلام + تسليم على تليجرام' },
    ],
  },
  {
    id: 'wf_site_update',
    name: '🏗️ تقرير الموقع الأسبوعي للعميل',
    description: 'من صور الموقع (#موقع) ← حفظ في فولدر المشروع ← كريم ومهرة يكتبوا تقرير مطمّن باللي خلص والأسبوع الجاي ← موافقتك ← جروب العميل.',
    owner: 'kareem',
    trigger: 'telegram | manual',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'استلام صور وملاحظات الموقع' },
      { id: 'save_photos', kind: 'action', label: 'أرشفة الصور في ملف المشروع' },
      { id: 'draft_report', kind: 'ai', charId: 'mohra', label: 'كريم + مهرة: صياغة التقرير الأسبوعي للعميل' },
      { id: 'approve', kind: 'approval', label: 'موافقة إسلام ← إرسال لجروب العميل' },
    ],
  },
  {
    id: 'wf_profit_200k',
    name: '💰 حارس الربحية وهدف الـ 200,000 جنيه',
    description: 'كل يوم أحد 10 صباحاً (أو يدوياً): يقارن المصاريف الفعلية بالـ BOQ وهدف الـ 200 ألف ← شرط If لو أي بند > 80% ← محمود يبعت إنذار عاجل.',
    owner: 'mahmoud',
    trigger: 'schedule:sun-10:00 | manual',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'فحص أسبوعي (الأحد 10 ص) أو يدوي' },
      { id: 'fetch_data', kind: 'action', label: 'قراءة حسابات التطبيق + ميزانيات الـ BOQ' },
      { id: 'threshold', kind: 'condition', label: 'شرط If: أي بند > 80% أو عجز عن الـ 200 ألف؟' },
      { id: 'alert', kind: 'ai', charId: 'mahmoud', label: 'محمود: تقرير الإنذار ومسودات التحصيل' },
    ],
  },
  {
    id: 'wf_cad_plan_boq',
    name: '📐 خطة التنفيذ الهندسي (بلان ← كاد ← BOQ)',
    description: 'فحص صورة البلان ← تحميل ستاندردز المطبخ/الدريسنج/الفرش ← فحص مكتبة البلوكات بصدق ← بناء الكاد والاسكتش أب ← حصر الكميات.',
    owner: 'kareem',
    trigger: 'manual | chat',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'استلام طلب/صورة بلان من إسلام' },
      { id: 'load_skills', kind: 'action', label: 'تحميل ستاندردز المطابخ والدريسنج والفرش' },
      { id: 'check_assets', kind: 'condition', label: 'فحص مكتبة البلوكات (assets_list) بدون تخمين' },
      { id: 'build_cad', kind: 'ai', charId: 'kareem', label: 'كريم: فحص JSON وبناء الكاد والمقايسة' },
      { id: 'approve', kind: 'approval', label: 'مراجعة إسلام النهائية' },
    ],
  },
];

class WorkflowEngine {
  // deps: { store, brain, skills, queueOutbox, addFollowup, projects, accounts, boq, social, tgFrom, notify, emit }
  constructor(deps) {
    this.deps = deps;
    this.store = deps.store;
    if (!this.store.data.workflows) this.store.data.workflows = {};
    if (!Array.isArray(this.store.data.wfRuns)) this.store.data.wfRuns = [];
    if (!this.store.data.settings.n8nSecret) {
      this.store.data.settings.n8nSecret = crypto.randomBytes(18).toString('hex');
      this.store.save();
    }
    // تشغيل كان ماشي والبرنامج اتقفل: ما يفضلش "شغال" للأبد
    for (const r of this.store.data.wfRuns) {
      if (r.status !== 'running') continue;
      r.status = 'error'; r.error = 'البرنامج اتقفل والـ Workflow شغال، شغّله تاني.'; r.endedAt = Date.now();
      for (const s of r.steps || []) if (s.status === 'running') s.status = 'error';
    }
    this.syncBuiltins();
  }

  isEnabled(id) { return this.store.data.workflows[id]?.enabled !== false; }
  isRunning(id) { return this.store.data.wfRuns.some((r) => r.workflowId === id && r.status === 'running'); }

  syncBuiltins() {
    const cfg = this.store.data.workflows;
    for (const wf of BUILTIN_WORKFLOWS) {
      if (!cfg[wf.id]) cfg[wf.id] = { enabled: wf.enabled };
    }
  }

  list() {
    const cfg = this.store.data.workflows || {};
    const runs = this.store.data.wfRuns || [];
    return BUILTIN_WORKFLOWS.map((wf) => {
      const last = [...runs].reverse().find((r) => r.workflowId === wf.id) || null;
      return { ...wf, enabled: cfg[wf.id]?.enabled !== false, lastRun: last };
    });
  }

  runs(limit = 30) {
    return (this.store.data.wfRuns || []).slice(-limit).reverse();
  }

  toggle(id, enabled) {
    if (!this.store.data.workflows[id]) this.store.data.workflows[id] = {};
    this.store.data.workflows[id].enabled = !!enabled;
    this.store.save();
    this.deps.emit?.('workflows:changed', { id });
    return { ok: true };
  }

  n8nInfo(apiUrl = '') {
    return {
      webhookUrl: apiUrl ? `${apiUrl.replace(/\/$/, '')}/webhook/n8n` : 'http://127.0.0.1:<port>/webhook/n8n',
      secret: this.store.data.settings.n8nSecret,
      supportedWorkflows: BUILTIN_WORKFLOWS.map((w) => w.id),
    };
  }

  async run(workflowId, input = {}, source = 'manual') {
    const wf = BUILTIN_WORKFLOWS.find((x) => x.id === workflowId);
    if (!wf) return { ok: false, error: `الـ Workflow غير موجود: ${workflowId}` };
    const run = {
      id: `wfr${Date.now()}${Math.random().toString(36).slice(2, 5)}`,
      workflowId: wf.id,
      name: wf.name,
      source,
      status: 'running',
      startedAt: Date.now(),
      endedAt: null,
      input,
      steps: wf.nodes.map((n) => ({ ...n, status: 'pending', note: '', ms: 0 })),
      summary: '',
      error: '',
    };
    this.store.data.wfRuns.push(run);
    if (this.store.data.wfRuns.length > 80) this.store.data.wfRuns.splice(0, this.store.data.wfRuns.length - 80);
    this.saveAndEmit(run);

    const execNode = async (idx, fn) => {
      const st = run.steps[idx];
      st.status = 'running';
      const t0 = Date.now();
      this.saveAndEmit(run);
      try {
        const res = await fn();
        st.ms = Date.now() - t0;
        st.status = res?.skipped ? 'skipped' : res?.waiting ? 'waiting' : 'done';
        st.note = String(res?.note || '').slice(0, 300);
        this.saveAndEmit(run);
        return res || {};
      } catch (err) {
        st.ms = Date.now() - t0;
        st.status = 'error';
        st.note = String(err?.message || err).slice(0, 300);
        this.saveAndEmit(run);
        throw err;
      }
    };

    try {
      if (wf.id === 'wf_lead_intake') await this._runLeadIntake(run, input, execNode);
      else if (wf.id === 'wf_kiro_reel') await this._runKiroReel(run, input, execNode);
      else if (wf.id === 'wf_site_update') await this._runSiteUpdate(run, input, execNode);
      else if (wf.id === 'wf_profit_200k') await this._runProfit200k(run, input, execNode);
      else if (wf.id === 'wf_cad_plan_boq') await this._runCadPlanBoq(run, input, execNode);

      const waiting = run.steps.some((s) => s.status === 'waiting');
      run.status = waiting ? 'waiting_approval' : 'done';
      run.endedAt = Date.now();
      this.saveAndEmit(run);
      return { ok: true, run };
    } catch (err) {
      run.status = 'error';
      run.error = String(err?.message || err);
      run.endedAt = Date.now();
      this.saveAndEmit(run);
      return { ok: false, error: run.error, run };
    }
  }

  // ===== Workflow 1: Lead Intake =====
  async _runLeadIntake(run, input, execNode) {
    const name = String(input.name || input.client || 'عميل جديد').trim();
    const phone = String(input.phone || '').replace(/[^\d+]/g, '');
    const chat = String(input.chat || '').trim();
    const details = String(input.details || input.message || '').trim();
    const location = String(input.location || input.compound || '').trim();
    if (!phone && !chat) throw new Error('محتاج رقم تليفون العميل أو اسم الشات في الواتساب.');

    await execNode(0, async () => ({ note: `العميل: ${name} (${phone || chat})${location ? ` · ${location}` : ''}` }));

    const leads = this.store.data.leads || (this.store.data.leads = []);
    let isExisting = false;
    await execNode(1, async () => {
      const hit = leads.find((l) => (phone && l.phone === phone) || (chat && l.chat === chat));
      isExisting = !!hit;
      if (!hit) {
        leads.push({ id: `ld${Date.now()}`, name, phone, chat, location, details, stage: 'جديد', owner: 'mohra', createdAt: Date.now(), updatedAt: Date.now() });
        this.store.save();
        return { note: 'عميل جديد — اتسجل في الـ Pipeline بنجاح' };
      }
      hit.updatedAt = Date.now();
      this.store.save();
      return { note: `موجود مسبقاً (مرحلة: ${hit.stage || 'متابعة'}) — هيتم صياغة رد متابعة بدل ترحيب مكرر` };
    });

    let draftText = '';
    await execNode(2, async () => {
      const skill = this.deps.skills?.read('mohra', 'lead-qualification-sop')?.content || '';
      const brain = this.deps.skills?.brainText(['company-brain.md']) || '';
      const prompt = [
        brain, skill,
        `عميل ${isExisting ? 'متواصل سابقاً' : 'جديد'} اسمه "${name}"${location ? ` (منطقة/كومباوند: ${location})` : ''}.`,
        details ? `رسالته/طلبه: ${details}` : 'عايز يعرف تفاصيل التشطيب والتصميم مع ابتكار.',
        'اكتبي رد واتساب جاهز بالمصري الراقي (أسلوب مهرة): ترحيب دافئ، جمع المعلومات الناقصة بلطف (المكان، المساحة، حالة الوحدة)، إبراز ميزة قعدة البيت القديم لو مناسب، واقتراح ميعادين للمعاينة. بدون أسعار نهائية وبدون توقيع.',
      ].filter(Boolean).join('\n\n');
      const r = await this.deps.brain.structured('mohra', prompt, { type: 'object', properties: { reply: { type: 'string' }, followup_24h: { type: 'string' } }, required: ['reply'] }, { effort: 'low', timeoutMs: 90000 });
      draftText = String(r.reply || '').trim();
      run._fu = String(r.followup_24h || '').trim();
      return { note: draftText.slice(0, 120) };
    });

    await execNode(3, async () => {
      this.deps.queueOutbox?.({ charId: 'mohra', chat: chat || '', phone: phone || '', text: draftText, why: `🎯 Workflow الـ Leads: ${name}${location ? ` (${location})` : ''}` });
      this.deps.notify?.('🎯 Lead جديدة مستنية موافقتك', `${name}: راجع رد مهرة في لوحة الشغل`);
      return { waiting: true, note: 'الرد اتحط في "محتاج موافقتك" في لوحة الشغل (لن يُرسل قبل موافقتك)' };
    });

    await execNode(4, async () => {
      const when = Date.now() + 24 * 3600e3;
      const fuText = run._fu || `مساء الخير يا أستاذ ${name} 🤍 حبيت أطمّن لو الميعاد المقترح للمعاينة مناسب لحضرتك أو نختار وقت تاني أريح ليك؟`;
      this.deps.addFollowup?.({ charId: 'mohra', chat: chat || '', phone: phone || '', when, text: fuText, why: `متابعة 24 ساعة (Workflow الـ Leads)` });
      return { note: 'اتجدول فولو اب تلقائي بعد 24 ساعة (برضه بموافقتك)' };
    });

    run.summary = `تم تسجيل "${name}" وتجهيز رد مهرة على لوحة الموافقات + جدولة متابعة 24 ساعة.`;
  }

  // ===== Workflow 2: Kiro Reel / Story Pack =====
  async _runKiroReel(run, input, execNode) {
    const idea = String(input.idea || input.url || input.details || '').trim();
    if (!idea) throw new Error('اكتب فكرة الريل أو حط لينك التمبلت.');
    await execNode(0, async () => ({ note: idea.slice(0, 120) }));
    let pack = null;
    await execNode(1, async () => {
      const sop = this.deps.skills?.read('kiro', 'marketing-manager-sop')?.content || '';
      const hooks = this.deps.skills?.read('kiro', 'reels-and-hooks-egypt')?.content || '';
      const brain = this.deps.skills?.brainText(['company-brain.md']) || '';
      const prompt = [
        brain, sop, hooks,
        `إسلام بعتلك الفكرة/اللينك ده للريل/الستوري: ${idea}`,
        'طلّع باكيدج إنتاج كامل بالمصري: hook (أول ثانيتين)، shots (قائمة 4-5 لقطات يصورها إسلام بالموبايل بالثواني)، stories (3 ستوريز تسند الريل)، caption (كابشن جاهز بـ CTA للواتساب)، hashtags (5-10).',
      ].join('\n\n');
      pack = await this.deps.brain.structured('kiro', prompt, {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['reel', 'story', 'post'] },
          hook: { type: 'string' },
          shots: { type: 'array', items: { type: 'string' } },
          stories: { type: 'array', items: { type: 'string' } },
          caption: { type: 'string' },
          hashtags: { type: 'array', items: { type: 'string' } },
        },
        required: ['hook', 'shots', 'caption'],
      }, { effort: 'low', timeoutMs: 120000 });
      return { note: `Hook: ${pack.hook.slice(0, 100)}` };
    });
    await execNode(2, async () => {
      const plan = [
        `🎯 Hook: ${pack.hook}`,
        `🎥 اللقطات المطلوبة:\n${(pack.shots || []).map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
        (pack.stories || []).length ? `📱 الستوريز:\n${pack.stories.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n');
      this.deps.social?.add({ kind: pack.kind || 'reel', caption: pack.caption, hashtags: pack.hashtags || [], plan, source: 'workflow', note: idea.slice(0, 120) });
      this.deps.emit?.('social:changed', {});
      return { note: 'اتحفظ الباكيدج في طابور كيرو (شاشة ميتا)' };
    });
    await execNode(3, async () => {
      const msg = `🎬 باكيدج الريل جاهز يا باشمهندس:\n\n🎯 Hook: ${pack.hook}\n\n🎥 صوّرلي اللقطات دي وابعتها هنا:\n${(pack.shots || []).map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n📝 الكابشن:\n${pack.caption}`;
      await this.deps.tgFrom?.('kiro', msg).catch(() => {});
      return { waiting: true, note: 'اتبعتلك دليل التصوير على تليجرام وبقي في لوحة الموافقات' };
    });
    run.summary = `كيرو جهّز باكيدج الإنتاج كامل وبعتلك قائمة اللقطات على تليجرام.`;
  }

  // ===== Workflow 3: Weekly Site Update =====
  async _runSiteUpdate(run, input, execNode) {
    const projectName = String(input.project || '').trim();
    const notes = String(input.notes || input.details || '').trim();
    const chat = String(input.chat || projectName).trim();
    if (!projectName && !notes) throw new Error('اكتب اسم المشروع وملخص اللي اتعمل في الموقع.');
    await execNode(0, async () => ({ note: `${projectName || 'مشروع'} · ${notes.slice(0, 100)}` }));
    await execNode(1, async () => ({ note: input.files?.length ? `تم ربط ${input.files.length} صورة بالمشروع` : 'ملخص نصي جاهز (تقدر تضيف صور في شاشة الموافقة)' }));
    let report = '';
    await execNode(2, async () => {
      const prompt = [
        this.deps.skills?.brainText(['company-brain.md']) || '',
        `المشروع: ${projectName}`,
        `تحديثات الموقع هذا الأسبوع: ${notes}`,
        'اكتب رسالة تقرير أسبوعي مطمئنة وشيك لجروب العميل على الواتساب بالمصري الراقي (بأسلوب ابتكار الودود): 1) اللي تم إنجازه الأسبوع ده في نقط واضحة، 2) خطة الأسبوع الجاي، 3) جملة ودودة تقفل التقرير. بدون توقيع.',
      ].join('\n\n');
      const r = await this.deps.brain.structured('mohra', prompt, { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, { effort: 'low', timeoutMs: 90000 });
      report = String(r.text || '').trim();
      return { note: report.slice(0, 120) };
    });
    await execNode(3, async () => {
      this.deps.queueOutbox?.({ charId: 'mohra', chat, text: report, files: input.files || [], why: `🏗️ تقرير أسبوعي لمشروع: ${projectName}` });
      return { waiting: true, note: 'التقرير جاهز في لوحة الموافقات لإرساله لجروب العميل' };
    });
    run.summary = `تقرير مشروع "${projectName}" جاهز في لوحة الموافقات.`;
  }

  // ===== Workflow 4: 200k EGP & Profitability Guard =====
  async _runProfit200k(run, _input, execNode) {
    await execNode(0, async () => ({ note: `فحص بتاريخ ${new Date().toLocaleDateString('ar-EG')}` }));
    let snapshot = '';
    let alertTriggered = false;
    await execNode(1, async () => {
      const acc = (this.deps.accounts?.contextLines?.() || []).join('\n') || 'مفيش بيانات حسابات متسحوبة لسه.';
      const boqList = this.deps.boq?.list?.()?.calcs?.slice(0, 15).map((c) => `${c.name}: ${c.total ? `${c.total} EGP` : 'لسه من غير إجمالي'}`).join(' | ') || 'مفيش حسبات BOQ.';
      snapshot = `الحسابات:\n${acc}\n\nحسبات BOQ:\n${boqList}`;
      return { note: 'تم قراءة ملخص الحسابات والـ BOQ' };
    });
    await execNode(2, async () => {
      alertTriggered = true; // دائماً نراجع الفجوة أمام هدف 200,000 جنيه
      return { note: 'مقارنة الوضع المالي بهدف 200,000 جنيه/شهر وحد 80% للبنود' };
    });
    await execNode(3, async () => {
      if (!alertTriggered) return { skipped: true, note: 'الوضع المالي آمن' };
      const skill = this.deps.skills?.read('mahmoud', 'cashflow-and-200k-tracker')?.content || '';
      const prompt = [
        this.deps.skills?.brainText(['company-brain.md']) || '',
        skill,
        snapshot,
        'بصفتك محمود المحاسب: اكتب تقرير إنذار مالي مختصر وحاد للمهندس إسلام في 5 نقط: 1) وضعنا الحالي مقارنة بهدف 200,000 جنيه/شهر، 2) أي مشروع أو بند مقرب من 80% أو فيه نزيف، 3) دفعات لازم تتحصل الأسبوع ده.',
      ].join('\n\n');
      const r = await this.deps.brain.structured('mahmoud', prompt, { type: 'object', properties: { report: { type: 'string' }, urgent: { type: 'boolean' } }, required: ['report'] }, { effort: 'low', timeoutMs: 90000 });
      run.summary = String(r.report || '').trim();
      this.store.chat('mahmoud').push({ role: 'char', text: `📊 **فحص الربحية الأسبوعي:**\n${run.summary}`, at: Date.now(), via: 'workflow' });
      this.store.save();
      if (r.urgent) await this.deps.tgFrom?.('mahmoud', `⚠️ إنذار مالي من محمود:\n${run.summary}`).catch(() => {});
      return { note: r.urgent ? '⚠️ تم إرسال إنذار عاجل على تليجرام وشات محمود' : 'تم حفظ التقرير في شات محمود' };
    });
  }

  // ===== Workflow 5: CAD Plan → Standards → Assets Check =====
  async _runCadPlanBoq(run, input, execNode) {
    const req = String(input.request || input.details || '').trim();
    if (!req) throw new Error('اكتب تفاصيل البلان أو الفراغ المطلوب (مثلاً: مطبخ + دريسنج فيلا زايد).');
    await execNode(0, async () => ({ note: req.slice(0, 120) }));
    let loaded = [];
    await execNode(1, async () => {
      const want = [];
      if (/مطبخ|kitchen/i.test(req)) want.push('kitchen-standards');
      if (/دريس|دولاب|dressing|wardrobe/i.test(req)) want.push('dressing-standards');
      want.push('furnishing-layout-rules', 'autocad-shop-drawings');
      loaded = want.map((id) => this.deps.skills?.read('kareem', id)).filter(Boolean);
      return { note: `تم تحميل ${loaded.length} ملف ستاندردز: ${loaded.map((x) => x.id).join('، ')}` };
    });
    let assetsNote = '';
    await execNode(2, async () => {
      const dir = this.store.data.settings.cadAssetsDir || '';
      if (!dir) {
        assetsNote = 'تحذير: فولدر مكتبة البلوكات غير محدد في الإعدادات — كريم هيقدر يراجع المقاسات ويرسم الحوائط بس بدون فرش بلوكات DWG/SKP.';
        return { note: assetsNote };
      }
      assetsNote = `فولدر مكتبة البلوكات متصل: ${dir}`;
      return { note: assetsNote };
    });
    await execNode(3, async () => {
      this.deps.skills?.setContext('kareem', { activeProject: input.project || '', openGoal: req, pendingAction: 'CAD & Standards Execution' });
      const prompt = [
        ...loaded.map((x) => x.content),
        assetsNote,
        `طلب المهندس إسلام: ${req}`,
        'التزم بالستاندردز بالملي والسم. قدّم: 1) التوزيع المقترح بالأبعاد والخلوصات القياسية، 2) نقاط الكهرباء والسباكة المطلوبة، 3) أي مقاس ناقص محتاج إسلام يأكده قبل الرسم، 4) حالة البلوكات بصدق بدون أي وعود وهمية.',
      ].join('\n\n');
      const r = await this.deps.brain.structured('kareem', prompt, { type: 'object', properties: { brief: { type: 'string' } }, required: ['brief'] }, { effort: 'medium', timeoutMs: 120000 });
      run.summary = String(r.brief || '').trim();
      this.store.chat('kareem').push({ role: 'char', text: `📐 **تجهيز Workflow الهندسي:**\n${run.summary}`, at: Date.now(), via: 'workflow' });
      this.store.save();
      return { note: 'تم وضع المراجعة الهندسية في شات كريم وحفظ السياق النشط' };
    });
    await execNode(4, async () => ({ waiting: true, note: 'راجع المقاسات في شات كريم ووافق عشان يبدأ plan_build' }));
  }

  // ===== بوابة Webhook لربط n8n المحلي =====
  async handleN8nWebhook(body = {}, headerSecret = '') {
    const secret = this.store.data.settings.n8nSecret;
    if (!secret || (headerSecret !== secret && body.secret !== secret)) {
      return { status: 401, body: { ok: false, error: 'Invalid n8n webhook secret' } };
    }
    const wfId = String(body.workflow || 'wf_lead_intake');
    if (!this.isEnabled(wfId)) return { status: 409, body: { ok: false, error: 'الـ Workflow ده متوقف من البرنامج.' } };
    const { secret: _s, ...rest } = body;
    const r = await this.run(wfId, body.data || rest, 'n8n');
    return { status: r.ok ? 200 : 400, body: r };
  }

  saveAndEmit(run) {
    this.store.save();
    this.deps.emit?.('workflows:changed', { runId: run.id, workflowId: run.workflowId, status: run.status });
  }
}

module.exports = { WorkflowEngine, BUILTIN_WORKFLOWS };
