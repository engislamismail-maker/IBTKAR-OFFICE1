// محرك الـ Workflows الحتمي جوه مكتب ابتكار + جسر n8n المحلي (/webhook/n8n)
// يضم الآن 8 Workflows جاهزة، منها:
// 1) رادار المنافسين والترند اليومي لكيرو
// 2) حصر كميات الأوتوكاد وإخراج ملف Excel BOQ لكريم
// 3) رادار البيزنس والسوق المستمر لكل الفريق (قبل الاجتماعات)
// + Workflows الـ Leads والريلز وتقرير الموقع والربحية والـ CAD.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const boqExport = require('./cad/boq-export');

const BUILTIN_WORKFLOWS = [
  {
    id: 'wf_kiro_competitor_radar',
    name: '🔍 رادار المنافسين والترند اليومي (كيرو)',
    description: 'يومياً 9:30 صباحاً (أو يدوياً): كيرو يبحث على الويب في منافسين التشطيب والديكور في مصر والخليج، ويطلعلك تقرير يومي بأحلى البوستات والترندات + فكرتين جاهزين لابتكار.',
    owner: 'kiro',
    trigger: 'schedule:daily-09:30 | manual',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'تقرير يومي (9:30 ص) أو تشغيل فوري' },
      { id: 'search', kind: 'ai', charId: 'kiro', label: 'كيرو: بحث ويب في المنافسين وترندات الديكور' },
      { id: 'save_report', kind: 'action', label: 'حفظ التقرير اليومي في ملف (out/) وتحديث سجل كيرو' },
      { id: 'deliver', kind: 'approval', label: 'إرسال الملخص لتليجرام + شات كيرو' },
    ],
  },
  {
    id: 'wf_kareem_cad_boq',
    name: '📊 حصر كميات الأوتوكاد ← ملف BOQ إكسيل (كريم)',
    description: 'يقرأ لوحة الأوتوكاد المفتوحة (أو آخر بلان JSON)، يحسب الكميات هندسياً بالكود (دهانات، محارة، حوائط، سيراميك، جبس، ألوميتال، أبواب، تكييفات، سبوتات)، ويطلعلك ملف Excel (.xlsx) وتقرير Markdown جاهز.',
    owner: 'kareem',
    trigger: 'manual | autocad',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'فحص لوحة الأوتوكاد المفتوحة (أو بلان JSON)' },
      { id: 'takeoff', kind: 'action', label: 'سحب المساحات والمحيط والحوائط والفتحات (takeoff)' },
      { id: 'calc_export', kind: 'action', label: 'حساب الـ BOQ بالهالك + توليد ملف Excel (.xlsx) وتقرير' },
      { id: 'review', kind: 'ai', charId: 'kareem', label: 'كريم: مراجعة هندسية وكشف أي افتراضات أو بنود ناقصة' },
      { id: 'approve', kind: 'approval', label: 'تسليم ملف الـ BOQ في شات كريم ولوحة الشغل' },
    ],
  },
  {
    id: 'wf_business_radar',
    name: '🌍 رادار البيزنس والسوق المستمر (لكل الفريق)',
    description: 'مرتين أسبوعياً (الأحد والأربعاء 8:30 ص) أو قبل أي اجتماع: الفريق يبحث في جديد سوق التشطيب والخامات والكومباوندات والمنافسين ويحدّث ملف market-radar.md المشترك عشان يدخلوا الاجتماعات بحلول حقيقية.',
    owner: 'boussy',
    trigger: 'schedule:sun-wed-08:30 | manual',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'تحديث رادار السوق (أسبوعي أو قبل اجتماع)' },
      { id: 'research', kind: 'ai', charId: 'boussy', label: 'بحث ويب: سوق العقار، أسعار الخامات، ترندات العملاء' },
      { id: 'update_brain', kind: 'action', label: 'تحديث ذاكرة الشركة المشتركة (market-radar.md)' },
      { id: 'brief', kind: 'approval', label: 'إشعار إسلام + تجهيز الموظفين لوضع مجلس الإدارة' },
    ],
  },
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
      { id: 'followup', kind: 'action', label: 'جدولة متابعة تلقائية بعد 24 ساعة' },
    ],
  },
  {
    id: 'wf_kiro_reel',
    name: '🎬 مصنع ريلز وستوريز كيرو (تمبلت ← باكيدج إنتاج)',
    description: 'يستقبل فكرة أو لينك ريل، يطلع Hook ودليل لقطات بالثواني وستوريز وكابشن جاهز، ويبعتهولك على تليجرام وطابور ميتا.',
    owner: 'kiro',
    trigger: 'telegram | manual',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'وصول فكرة أو لينك تمبلت' },
      { id: 'analyze', kind: 'ai', charId: 'kiro', label: 'كيرو: كتابة باكيدج الإنتاج واللقطات' },
      { id: 'assemble', kind: 'action', label: 'حفظ في طابور كيرو (شاشة ميتا)' },
      { id: 'approve', kind: 'approval', label: 'مراجعة إسلام + إرسال دليل التصوير على تليجرام' },
    ],
  },
  {
    id: 'wf_site_update',
    name: '🏗️ تقرير الموقع الأسبوعي للعميل',
    description: 'من صور وملاحظات الموقع ← كريم ومهرة يكتبوا تقرير أسبوعي شيك ومطمّن ← موافقتك ← جروب العميل على الواتساب.',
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
    name: '📐 مراجعة الفرش والستاندردز قبل الرسم (كريم)',
    description: 'يحمّل ستاندردز المطابخ والدريسنج والفرش والكهرباء تلقائياً + يفحص مكتبة البلوكات بصدق قبل ما يبدأ الرسم.',
    owner: 'kareem',
    trigger: 'manual | chat',
    enabled: true,
    nodes: [
      { id: 'trigger', kind: 'trigger', label: 'استلام طلب تصميم/فرش فراغ' },
      { id: 'load_skills', kind: 'action', label: 'تحميل ستاندردز المطابخ والدريسنج والفرش' },
      { id: 'check_assets', kind: 'condition', label: 'فحص مكتبة البلوكات (assets_list) بصدق' },
      { id: 'build_cad', kind: 'ai', charId: 'kareem', label: 'كريم: تقديم التوزيع والأبعاد ونقاط الكهرباء' },
      { id: 'approve', kind: 'approval', label: 'مراجعة إسلام قبل plan_build' },
    ],
  },
];

class WorkflowEngine {
  // deps: { store, brain, agentChat, cadBridge, skills, queueOutbox, addFollowup, projects, accounts, boq, social, tgFrom, notify, emit }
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

  isRunning(id) { return this.store.data.wfRuns.some((r) => r.workflowId === id && r.status === 'running'); }

  syncBuiltins() {
    const cfg = this.store.data.workflows;
    for (const wf of BUILTIN_WORKFLOWS) {
      if (!cfg[wf.id]) cfg[wf.id] = { enabled: wf.enabled };
    }
  }

  isEnabled(id) {
    return this.store.data.workflows?.[id]?.enabled !== false;
  }

  list() {
    const runs = this.store.data.wfRuns || [];
    return BUILTIN_WORKFLOWS.map((wf) => {
      const last = [...runs].reverse().find((r) => r.workflowId === wf.id) || null;
      return { ...wf, enabled: this.isEnabled(wf.id), lastRun: last };
    });
  }

  runs(limit = 40) {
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

  // استدعاء دوري من startScheduler() كل دقيقة لتشغيل الـ Workflows المجدولة
  tickSchedule(now = new Date()) {
    const day = now.getDay(); // 0=Sun..5=Fri..6=Sat
    const t = now.getHours() * 60 + now.getMinutes();
    // رادار المنافسين لكيرو: السبت-الخميس 9:30 (سماحية لحد 12 الضهر لو الجهاز اتفتح متأخر)
    if (day !== 5 && t >= 570 && t < 720) this._fire('kiroRadar', 'wf_kiro_competitor_radar', now);
    // رادار السوق لكل الفريق: الأحد والأربعاء 8:30
    if ((day === 0 || day === 3) && t >= 510 && t < 720) this._fire('bizRadar', 'wf_business_radar', now);
    // حارس الربحية: الأحد 10:00
    if (day === 0 && t >= 600 && t < 840) this._fire('profit200k', 'wf_profit_200k', now);
  }

  // مرة واحدة في اليوم. بيتسجل إنه اتعمل بعد ما ينجح بس، ولو فشل بيحاول تاني بعد نص ساعة
  _fire(key, id, now) {
    const meta = this.store.data.wfSched || (this.store.data.wfSched = {});
    const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    this.retryAt = this.retryAt || {};
    if (meta[key] === today || !this.isEnabled(id) || this.isRunning(id) || now.getTime() < (this.retryAt[key] || 0)) return;
    this.run(id, {}, 'schedule').then((r) => {
      if (r.ok) { meta[key] = today; this.store.save(); } else this.retryAt[key] = now.getTime() + 30 * 60 * 1000;
    });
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
      outputs: [],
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
        st.note = String(res?.note || '').slice(0, 350);
        this.saveAndEmit(run);
        return res || {};
      } catch (err) {
        st.ms = Date.now() - t0;
        st.status = 'error';
        st.note = String(err?.message || err).slice(0, 350);
        this.saveAndEmit(run);
        throw err;
      }
    };

    try {
      if (wf.id === 'wf_kiro_competitor_radar') await this._runKiroCompetitorRadar(run, input, execNode);
      else if (wf.id === 'wf_kareem_cad_boq') await this._runKareemCadBoq(run, input, execNode);
      else if (wf.id === 'wf_business_radar') await this._runBusinessRadar(run, input, execNode);
      else if (wf.id === 'wf_lead_intake') await this._runLeadIntake(run, input, execNode);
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

  // ===== NEW Workflow 1: Kiro Daily Competitor & Trend Intelligence =====
  async _runKiroCompetitorRadar(run, input, execNode) {
    const focus = String(input.focus || 'شركات التشطيب والتصميم الداخلي في مصر والخليج، ريلز ديكور، مطابخ، دريسنج، وفيلات').trim();
    const today = new Date().toISOString().slice(0, 10);
    await execNode(0, async () => ({ note: `تاريخ التقرير: ${today} · التركيز: ${focus.slice(0, 100)}` }));

    let reportText = '';
    await execNode(1, async () => {
      const skill = this.deps.skills?.read('kiro', 'competitor-trend-radar')?.content || '';
      const brain = this.deps.skills?.brainText(['company-brain.md']) || '';
      const prompt = [
        brain, skill,
        `المطلوب الآن (تاريخ اليوم ${today}): اعمل بحث ويب حقيقي بـ WebSearch عن أحدث ترندات المحتوى وبوستات/ريلز المنافسين في مجال: ${focus}.`,
        'اكتب تقرير يومي منظم بالعربي المصري للمهندس إسلام يشمل بالظبط:',
        '1) 🔥 أقوى 3–5 بوستات/أفكار ريلز لمنافسين أو شركات شبيهة (اسم الشركة/المصدر + الفكرة/الهوك + ليه نجحت + الرابط لو متاح — ممنوع تأليف روابط).',
        '2) 📈 إيه الترند الماشي دلوقتي في الديكور والتشطيب في مصر (3 نقط عملية).',
        '3) 💡 فكرتين جاهزين نعملهم لابتكار الأسبوع ده (بروح قعدة البيت القديم أو سابقة أعمالنا) مع Hook مقترح وCTA للواتساب.',
        'قبل ما تكتب بص على آخر تقارير competitor-trend-report-*.md في فولدر out بتاعك علشان ما تكررش نفس الأفكار.',
        'لو لقيت ترند جديد مهم يفضل نحتفظ بيه، حدّث مهارتك reels-and-hooks-egypt بـ skill_update.',
      ].filter(Boolean).join('\n\n');

      if (this.deps.agentChat) {
        const r = await this.deps.agentChat('kiro', prompt, [], { session: false, model: 'sonnet', effort: 'medium' });
        if (r.incomplete) throw new Error('كيرو خد خطوات كتير وما خلصش التقرير. جرّب محور أضيق.');
        reportText = String(r.text || '').trim();
      } else {
        const r = await this.deps.brain.structured('kiro', prompt, { type: 'object', properties: { report: { type: 'string' } }, required: ['report'] }, { effort: 'medium', timeoutMs: 180000 });
        reportText = String(r.report || '').trim();
      }
      if (!reportText) throw new Error('كيرو ما طلعش نص للتقرير.');
      return { note: reportText.slice(0, 150) };
    });

    let filePath = '';
    await execNode(2, async () => {
      const outDir = path.join(this.store.dir, 'workspace', 'kiro', 'out');
      fs.mkdirSync(outDir, { recursive: true });
      filePath = path.join(outDir, `competitor-trend-report-${today}.md`);
      fs.writeFileSync(filePath, `# تقرير المنافسين والترند اليومي — ${today}\n\n${reportText}\n`, 'utf8');
      run.outputs.push(filePath);
      return { note: `اتحفظ التقرير في: ${path.basename(filePath)}` };
    });

    await execNode(3, async () => {
      this.store.chat('kiro').push({ role: 'char', text: `🔍 **تقرير المنافسين والترند اليومي (${today}):**\n\n${reportText}`, at: Date.now(), via: 'workflow', files: [{ name: path.basename(filePath), path: filePath }] });
      this.store.save();
      await this.deps.tgFrom?.('kiro', `🔍 تقرير المنافسين والترند النهارده (${today}):\n\n${reportText.slice(0, 3400)}`).catch(() => {});
      this.deps.notify?.('🔍 تقرير كيرو اليومي جاهز', 'أحلى بوستات المنافسين والترندات النهارده وصلت في شات كيرو وتليجرام');
      return { note: 'وصل على تليجرام وشات كيرو بنجاح' };
    });

    run.summary = reportText;
  }

  // ===== NEW Workflow 2: Kareem AutoCAD Takeoff -> Excel BOQ File =====
  async _runKareemCadBoq(run, input, execNode) {
    const project = String(input.project || '').trim();
    const ceilingHeightM = Number(input.ceilingHeightM) || 0; // 0 = إسلام ما حددش، فيتحسب 3 م ويتكتب إنه افتراضي
    const coastal = !!input.coastal;
    let rawTakeoff = null;
    let sourceLabel = '';

    await execNode(0, async () => {
      const bridge = this.deps.cadBridge?.();
      if (bridge?.acad) {
        const st = await bridge.acad.status().catch(() => ({ open: false }));
        if (st?.open) {
          sourceLabel = `أوتوكاد مفتوح: ${st.active || st.path || 'رسمة حالية'}`;
          return { note: sourceLabel };
        }
      }
      // بديل: آخر plan.json محفوظ في cad/plans لو الأوتوكاد مقفول
      const plansDir = path.join(this.store.dir, 'cad', 'plans');
      if (fs.existsSync(plansDir)) {
        const jsons = fs.readdirSync(plansDir).filter((f) => f.endsWith('.json')).sort().reverse();
        if (jsons.length) {
          sourceLabel = `آخر بلان محفوظ: ${jsons[0]}`;
          run._fallbackPlan = path.join(plansDir, jsons[0]);
          return { note: `الأوتوكاد مقفول — هستخدم ${sourceLabel}` };
        }
      }
      throw new Error('الأوتوكاد مش مفتوح ومفيش بلان محفوظ. افتح اللوحة في الأوتوكاد وجرب تاني.');
    });

    await execNode(1, async () => {
      if (run._fallbackPlan) {
        const plan = JSON.parse(fs.readFileSync(run._fallbackPlan, 'utf8'));
        rawTakeoff = boqExport.takeoffFromPlan(plan);
        return { note: `تم قراءة ${rawTakeoff.rooms.length} فراغ بإجمالي ${rawTakeoff.rooms_total_m2} م² من البلان` };
      }
      const bridge = this.deps.cadBridge();
      const r = await bridge.acad.takeoff();
      if (!r.ok) throw new Error(r.error || 'ما قدرتش أسحب العناصر من لوحة الأوتوكاد.');
      rawTakeoff = r.result;
      if (!(rawTakeoff.rooms || []).length && !(rawTakeoff.walls?.total_line_length_m > 0)) {
        throw new Error('اللوحة المفتوحة مفيهاش بوليلاين غرف مقفولة أو ليرات حوائط مفهومة. راجع الليرات (IBK-ROOM / IBK-WALL).');
      }
      return { note: `تم سحب ${rawTakeoff.rooms.length} فراغ (${rawTakeoff.rooms_total_m2} م²) · فتحات: ${(rawTakeoff.openings || []).length} · طول خطوط حوائط: ${rawTakeoff.walls?.total_line_length_m || 0} م` };
    });

    let boqData = null;
    let exported = null;
    await execNode(2, async () => {
      boqData = boqExport.computeBoq(rawTakeoff, { project: project || rawTakeoff.file, ceilingHeightM, coastal });
      if (run._fallbackPlan) boqData.assumptions.unshift(`الأوتوكاد كان مقفول، فالحصر من ${sourceLabel}. اتأكد إنه نفس المشروع.`);
      const outDir = path.join(this.store.dir, 'workspace', 'kareem', 'out');
      exported = boqExport.exportBoqFiles(boqData, outDir);
      if (exported.xlsxPath) run.outputs.push(exported.xlsxPath);
      run.outputs.push(exported.mdPath);
      return { note: exported.xlsxPath ? `اتعمل ملف Excel (${path.basename(exported.xlsxPath)}) فيه ${boqData.boqItems.length} بند` : `ملف الـ Excel ما اتعملش (${exported.xlsxError})، والتقرير بس جاهز: ${path.basename(exported.mdPath)}` };
    });

    let reviewText = '';
    await execNode(3, async () => {
      const sop = this.deps.skills?.read('kareem', 'autocad-takeoff-boq-sop')?.content || '';
      const mat = this.deps.skills?.read('kareem', 'finishing-materials-boq')?.content || '';
      const compactItems = boqData.boqItems.map((x) => `- ${x.item}: ${x.qty} ${x.unit} (${x.note})`).join('\n');
      const prompt = [
        sop, mat,
        `تم سحب حصر الكميات من "${sourceLabel}" والملف اسمه ${path.basename(exported.xlsxPath || exported.mdPath)}${exported.xlsxPath ? '' : ' (ملف الـ Excel ما اتعملش، التقرير بس)'}.`,
        `إجمالي المسطح: ${boqData.totalRoomAreaM2} م² | ارتفاع السقف: ${boqData.ceilingHeightM} م`,
        `البنود المحسوبة:\n${compactItems}`,
        `الافتراضات المرصودة:\n${boqData.assumptions.join('\n') || 'لا يوجد'}`,
        'بصفتك المهندس كريم: اكتب ملخص تنفيذي قصير وحاد لإسلام بالمصري: 1) أهم أرقام الحصر (دهانات، حوائط، أرضيات، سيراميك، جبس، فتحات)، 2) أي افتراضات أو نواقص في اللوحة لازم يراجعها قبل التسعير النهائي، 3) أين يجد الملف.',
      ].join('\n\n');
      const r = await this.deps.brain.structured('kareem', prompt, { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] }, { effort: 'low', timeoutMs: 120000 });
      reviewText = String(r.summary || '').trim();
      return { note: reviewText.slice(0, 140) };
    });

    await execNode(4, async () => {
      this.deps.skills?.setContext('kareem', { activeProject: boqData.project, activeFile: exported.xlsxPath || exported.mdPath, openGoal: 'مراجعة وتسعير ملف الـ BOQ' });
      const files = [exported.xlsxPath, exported.mdPath].filter(Boolean).map((p) => ({ name: path.basename(p), path: p }));
      this.store.chat('kareem').push({
        role: 'char',
        text: `📊 **ملف حصر الكميات (BOQ) جاهز — ${boqData.project}:**\n\n${reviewText}`,
        at: Date.now(),
        via: 'workflow',
        files,
      });
      this.store.save();
      this.deps.notify?.('📊 كريم خلّص حصر الكميات (BOQ)', `ملف الكميات جاهز لمشروع ${boqData.project} في شات كريم`);
      return { waiting: true, note: `تم تسليم ملف ${path.basename(exported.xlsxPath || exported.mdPath)} في شات كريم للمراجعة` };
    });

    run.summary = `${reviewText}\n\n📁 الملفات: ${[exported.xlsxPath, exported.mdPath].filter(Boolean).join(' | ')}`;
  }

  // ===== NEW Workflow 3: Shared Business & Market Radar (All Employees -> Boardroom Meetings) =====
  async _runBusinessRadar(run, input, execNode) {
    const topic = String(input.topic || 'أحدث تطورات سوق التشطيب والديكور في مصر، أسعار الخامات الرئيسية، استلامات الكومباوندات الجديدة، وأفكار جلب Leads لشركات الإنتيريور').trim();
    const today = new Date().toISOString().slice(0, 10);
    await execNode(0, async () => ({ note: `تحديث رادار البيزنس (${today}) · المحور: ${topic.slice(0, 100)}` }));

    let radarMd = '';
    await execNode(1, async () => {
      const brain = this.deps.skills?.brainText(['company-brain.md', 'business-dev.md', 'market-intelligence-sop.md']) || '';
      const prompt = [
        brain,
        `المطلوب الآن (تاريخ ${today}): اعمل بحث ويب شامل بـ WebSearch في السوق المصري حول: ${topic}.`,
        'جهّز ملف ذكاء سوقي مشترك (market-radar.md) لكل موظفي ابتكار يستخدمونه في الاجتماعات، منظم في 4 أقسام حادة ومختصرة:',
        '1) **السوق العقاري وفرص الـ Leads الآن** (كومباوندات بتسلم في زايد/أكتوبر/الساحل/التجمع + فرص جيمات وتجاري).',
        '2) **تحركات الخامات والأسعار الهندسية** (سيراميك، دهانات، جبس، ألوميتال، تكييفات) وتأثيرها على تسعير ابتكار.',
        '3) **توجهات العملاء والمنافسين** (إيه اللي العملاء بيدوروا عليه وبيخافوا منه دلوقتي وإزاي ميزة "قعدة البيت القديم" تكسبهم).',
        '4) **3 توصيات عاجلة لاجتماع مجلس الإدارة القادم** لرفع المبيعات وتغطية الـ 200,000 جنيه/شهر.',
      ].join('\n\n');

      if (this.deps.agentChat) {
        const r = await this.deps.agentChat('boussy', prompt, [], { session: false, model: 'sonnet', effort: 'medium' });
        if (r.incomplete) throw new Error('البحث خد خطوات كتير وما خلصش. جرّب محور أضيق.');
        radarMd = String(r.text || '').trim();
      } else {
        const r = await this.deps.brain.structured('boussy', prompt, { type: 'object', properties: { radar: { type: 'string' } }, required: ['radar'] }, { effort: 'medium', timeoutMs: 180000 });
        radarMd = String(r.radar || '').trim();
      }
      if (!radarMd) throw new Error('لم يتم توليد ملخص رادار السوق.');
      return { note: radarMd.slice(0, 150) };
    });

    await execNode(2, async () => {
      const full = `# رادار البيزنس والسوق المصري — ابتكار\n> آخر تحديث: ${today}\n\n${radarMd}`;
      const p = this.deps.skills?.writeRadar(full);
      if (p) run.outputs.push(p);
      return { note: 'تم تحديث workspace/_shared/market-radar.md لكل الفريق (جاهز للاجتماعات)' };
    });

    await execNode(3, async () => {
      this.store.chat('boussy').push({ role: 'char', text: `🌍 **رادار السوق والبيزنس اتحدّث (${today}) — الفريق كله جاهز للاجتماع:**\n\n${radarMd}`, at: Date.now(), via: 'workflow' });
      this.store.save();
      await this.deps.tgFrom?.('boussy', `🌍 يا باشمهندس حدّثنا رادار السوق والبيزنس للفريق كله (${today}). بقينا جاهزين لاجتماع الخطة بحلول وأرقام جديدة.`).catch(() => {});
      this.deps.notify?.('🌍 رادار البيزنس اتحدّث', 'كل الموظفين معاهم أحدث بيانات السوق جاهزين لاجتماع مجلس الإدارة');
      return { note: 'تم حقن التحديث تلقائياً في سياق وضع مجلس الإدارة للاجتماعات' };
    });

    run.summary = radarMd;
  }

  // ===== Workflow 4: Lead Intake =====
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
      return { waiting: true, note: 'الرد اتحط في "محتاج موافقتك" في لوحة الشغل' };
    });

    await execNode(4, async () => {
      const when = Date.now() + 24 * 3600e3;
      const fuText = run._fu || `مساء الخير يا أستاذ ${name} 🤍 حبيت أطمّن لو الميعاد المقترح للمعاينة مناسب لحضرتك أو نختار وقت تاني أريح ليك؟`;
      this.deps.addFollowup?.({ charId: 'mohra', chat: chat || '', phone: phone || '', when, text: fuText, why: 'متابعة 24 ساعة (Workflow الـ Leads)' });
      return { note: 'اتجدول فولو اب تلقائي بعد 24 ساعة (برضه بموافقتك)' };
    });

    run.summary = `تم تسجيل "${name}" وتجهيز رد مهرة على لوحة الموافقات + جدولة متابعة 24 ساعة.`;
  }

  // ===== Workflow 5: Kiro Reel / Story Pack =====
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
    run.summary = 'كيرو جهّز باكيدج الإنتاج كامل وبعتلك قائمة اللقطات على تليجرام.';
  }

  // ===== Workflow 6: Weekly Site Update =====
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
        'اكتب رسالة تقرير أسبوعي مطمئنة وشيك لجروب العميل على الواتساب بالمصري الراقي: 1) اللي تم إنجازه الأسبوع ده في نقط واضحة، 2) خطة الأسبوع الجاي، 3) جملة ودودة تقفل التقرير. بدون توقيع.',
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

  // ===== Workflow 7: 200k EGP & Profitability Guard =====
  async _runProfit200k(run, _input, execNode) {
    await execNode(0, async () => ({ note: `فحص بتاريخ ${new Date().toLocaleDateString('ar-EG')}` }));
    let snapshot = '';
    await execNode(1, async () => {
      const acc = (this.deps.accounts?.contextLines?.() || []).join('\n') || 'مفيش بيانات حسابات متسحوبة لسه.';
      const boqList = this.deps.boq?.list?.()?.calcs?.slice(0, 15).map((c) => `${c.name}: ${c.total ? `${c.total} EGP` : 'لسه من غير إجمالي'}`).join(' | ') || 'مفيش حسبات BOQ.';
      snapshot = `الحسابات:\n${acc}\n\nحسبات BOQ:\n${boqList}`;
      return { note: 'تم قراءة ملخص الحسابات والـ BOQ' };
    });
    await execNode(2, async () => ({ note: 'مقارنة الوضع المالي بهدف 200,000 جنيه/شهر وحد 80% للبنود' }));
    await execNode(3, async () => {
      const skill = this.deps.skills?.read('mahmoud', 'cashflow-and-200k-tracker')?.content || '';
      const prompt = [
        this.deps.skills?.brainText(['company-brain.md']) || '',
        skill, snapshot,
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

  // ===== Workflow 8: CAD Standards & Furnishing Check =====
  async _runCadPlanBoq(run, input, execNode) {
    const req = String(input.request || input.details || '').trim();
    if (!req) throw new Error('اكتب تفاصيل الفراغ المطلوب (مثلاً: مطبخ + دريسنج فيلا زايد).');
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
      assetsNote = dir ? `فولدر مكتبة البلوكات متصل: ${dir}` : 'تحذير: فولدر مكتبة البلوكات غير محدد في الإعدادات — كريم هيراجع المقاسات بدون فرش بلوكات DWG/SKP.';
      return { note: assetsNote };
    });
    await execNode(3, async () => {
      this.deps.skills?.setContext('kareem', { activeProject: input.project || '', openGoal: req, pendingAction: 'CAD & Standards Execution' });
      const prompt = [
        ...loaded.map((x) => x.content), assetsNote,
        `طلب المهندس إسلام: ${req}`,
        'التزم بالستاندردز بالملي والسم. قدّم: 1) التوزيع المقترح بالأبعاد والخلوصات القياسية، 2) نقاط الكهرباء والسباكة المطلوبة، 3) أي مقاس ناقص محتاج إسلام يأكده قبل الرسم، 4) حالة البلوكات بصدق.',
      ].join('\n\n');
      const r = await this.deps.brain.structured('kareem', prompt, { type: 'object', properties: { brief: { type: 'string' } }, required: ['brief'] }, { effort: 'medium', timeoutMs: 120000 });
      run.summary = String(r.brief || '').trim();
      this.store.chat('kareem').push({ role: 'char', text: `📐 **تجهيز Workflow الهندسي:**\n${run.summary}`, at: Date.now(), via: 'workflow' });
      this.store.save();
      return { note: 'تم وضع المراجعة الهندسية في شات كريم وحفظ السياق النشط' };
    });
    await execNode(4, async () => ({ waiting: true, note: 'راجع المقاسات في شات كريم ووافق عشان يبدأ plan_build' }));
  }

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
