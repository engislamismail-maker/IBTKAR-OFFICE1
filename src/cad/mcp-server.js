// سيرفر أدوات (MCP) صغير: Claude Code بيشغّله لما كريم يشتغل على الأوتوكاد أو السكتش اب.
// بيتكلم JSON-RPC سطر بسطر على stdin/stdout.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { acad, skp } = require('./bridge');
const planLib = require('./plan');
const assetLib = require('./assets');
const ASSETS_DIR = process.env.IBTKAR_ASSETS_DIR || '';
const MAX_BUILDS = 4; // أول رسمة + ٣ تصليحات بالكتير
let builds = 0;

const DATA = process.env.IBTKAR_DATA || '';
const LOG = process.env.IBTKAR_CAD_LOG || '';
const backedUp = new Set();

function log(o) { if (LOG) try { fs.appendFileSync(LOG, `${JSON.stringify({ at: Date.now(), ...o })}\n`); } catch { /* ignore */ } }

// نسخة احتياطية من الملف الأصلي قبل أول تعديل (مرة واحدة لكل ملف في الشغلانة)
function backup(file) {
  if (!file || backedUp.has(file) || !DATA || !fs.existsSync(file)) return '';
  backedUp.add(file);
  try {
    const dir = path.join(DATA, 'cad', 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${path.basename(file)}`);
    fs.copyFileSync(file, dest);
    return dest;
  } catch { return ''; }
}

const text = (t) => ({ content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 1) }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });
function image(r) {
  if (!r.ok) return fail(r.error || 'ما قدرتش آخد صورة');
  const data = fs.readFileSync(r.path).toString('base64');
  log({ shot: r.path });
  return { content: [{ type: 'text', text: `صورة: ${r.path} (${r.w}x${r.h})` }, { type: 'image', data, mimeType: 'image/png' }] };
}

// أدوات المكتب: بتكلم البرنامج الرئيسي على 127.0.0.1
const CHAR = process.env.IBTKAR_CHAR || '';
function office(name, input, timeout = 180000) {
  const http = require('http');
  const body = JSON.stringify({ token: process.env.IBTKAR_TOKEN, char: CHAR, name, input });
  const u = new URL(process.env.IBTKAR_API || 'http://127.0.0.1:1');
  return new Promise((ok) => {
    const req = http.request({ hostname: u.hostname, port: u.port, path: '/tool', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }, timeout }, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => { try { const j = JSON.parse(d); ok(j.ok ? text(j.text) : fail(j.error || 'خطأ')); } catch { ok(fail(`رد غريب من البرنامج: ${d.slice(0, 200)}`)); } });
    });
    req.on('error', (e) => ok(fail(`مش قادر أكلم برنامج المكتب: ${e.message}`)));
    req.on('timeout', () => { req.destroy(); ok(fail('برنامج المكتب ما ردش')); });
    req.end(body);
  });
}

const TEAM = ['kiro', 'mohra', 'kareem', 'sarah', 'mahmoud', 'mo']; // نفس REAL_TEAM في agent.js (الملف ده بيتنسخ لوحده برا البرنامج)
const OFFICE_TOOLS = [
  {
    name: 'save_rule',
    description: 'Save a standing rule/preference Islam just told you (e.g. "from now on...") into your work guide, so you always follow it.',
    inputSchema: { type: 'object', properties: { rule: { type: 'string' } }, required: ['rule'] },
    run: (a) => office('save_rule', a),
  },
  {
    name: 'skill_list',
    description: 'List your saved skill files (specialist playbooks): name, title, full path and last update. Open the file with Read before doing work it covers.',
    inputSchema: { type: 'object', properties: {} },
    run: (a) => office('skill_list', a),
  },
  {
    name: 'skill_update',
    description: 'Create or REPLACE one of your skill files after new research or a lesson learned. content = the complete markdown body (keep the parts of the old file that are still right). name = existing skill name from skill_list, or a new short english-dashes name. sources = links you really used; the date is added automatically.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, title: { type: 'string', description: 'Arabic title' }, content: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } } }, required: ['name', 'content'] },
    run: (a) => office('skill_update', a),
  },
  {
    name: 'set_active_context',
    description: 'Remember what you are working on right now, so you never lose it if the conversation is cut: active project, active file, open goal, pending action, and the detail you are waiting for Islam to send. Only the fields you pass change; pass an empty string to clear a field once it is done.',
    inputSchema: { type: 'object', properties: { active_project: { type: 'string' }, active_file: { type: 'string' }, open_goal: { type: 'string' }, pending_action: { type: 'string' }, missing_slot: { type: 'string', description: 'e.g. phone number of the client' } } },
    run: (a) => office('set_active_context', a),
  },
  {
    name: 'assign_task',
    only: ['boussy'],
    description: 'Boussy only: hand a task to a working teammate (kiro = marketing, mohra = customer service, kareem = shop drawings/BOQ, sarah = interior design/mood boards, mahmoud = accounting/collections, mo = sales/new leads). Every task goes into the company calendar and MUST have due_at (ISO local deadline like 2026-12-07T17:00) or a recurrence (daily = every day except Friday, weekdays = Sun–Thu, weekly with days_of_week 0=Sun..6=Sat, monthly) with time "HH:MM". One-off tasks start immediately; recurring ones wait for Islam\'s approval. notify_telegram + telegram_message = at each occurrence that employee\'s own Telegram bot messages Islam (e.g. Kiro asking every morning for today\'s story videos).',
    inputSchema: { type: 'object', properties: { to: { type: 'string', enum: TEAM }, title: { type: 'string' }, details: { type: 'string' }, due_at: { type: 'string', description: 'ISO local deadline, or empty string when recurrence is set' }, recurrence: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly', 'monthly'] }, time: { type: 'string', description: 'HH:MM for recurring tasks' }, days_of_week: { type: 'array', items: { type: 'number' } }, notify_telegram: { type: 'boolean' }, telegram_message: { type: 'string' } }, required: ['to', 'title', 'details', 'due_at'] },
    run: (a) => office('assign_task', a),
  },
  {
    name: 'social_draft',
    only: ['kiro'],
    description: 'Kiro only: put a ready Instagram/Facebook item in the Meta queue for Islam to approve and publish by hand from Meta Business Suite. kind: post | story | reel. caption in Egyptian Arabic, hashtags list, media = absolute paths of the images/videos (from your out/ or instagram-inbox/ folders). Nothing is ever auto-published.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['post', 'story', 'reel'] }, caption: { type: 'string' }, hashtags: { type: 'array', items: { type: 'string' } }, media: { type: 'array', items: { type: 'string' } }, plan: { type: 'string', description: 'short publishing notes: best time, story stickers, cover frame...' } }, required: ['kind', 'caption'] },
    run: (a) => office('social_draft', a),
  },
  {
    name: 'autocad_export_boq',
    only: ['kareem'],
    description: 'Kareem only: full quantity takeoff of the drawing open in AutoCAD (or, if AutoCAD is closed, the latest saved plan) into an Excel .xlsx BOQ + Markdown report in out/, delivered to Islam in your chat. Every item has an indicative supplier price where one is known (material only) next to an empty price column for Islam. If project is given, a summary calculation is also saved in the BOQ calculator. Pass ceiling_height_m only if Islam gave it or it is written on the drawing; otherwise 3.0 m is used and marked as an assumption. coastal=true for North Coast projects (green gypsum everywhere).',
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, ceiling_height_m: { type: 'number' }, coastal: { type: 'boolean' } } },
    run: (a) => office('autocad_export_boq', a, 10 * 60 * 1000), // قراءة اللوحة + المراجعة ممكن يعدّوا ٣ دقايق
  },
  {
    name: 'lead_list',
    only: ['mo', 'mohra', 'boussy'],
    description: 'The sales pipeline (leads): name, phone, chat, stage, details, last update. stage filters by one stage.',
    inputSchema: { type: 'object', properties: { stage: { type: 'string' } } },
    run: (a) => office('lead_list', a),
  },
  {
    name: 'lead_update',
    only: ['mo', 'mohra', 'boussy'],
    description: 'Add a lead or update an existing one (pass id from lead_list to update; without id it matches by phone or chat, or creates a new lead). stage: جديد | تواصل | معاينة | عرض سعر | متابعة | تعاقد | مرفوض. notes = what happened, short.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, phone: { type: 'string' }, chat: { type: 'string' }, location: { type: 'string' }, details: { type: 'string' }, notes: { type: 'string' }, stage: { type: 'string', enum: ['جديد', 'تواصل', 'معاينة', 'عرض سعر', 'متابعة', 'تعاقد', 'مرفوض'] } } },
    run: (a) => office('lead_update', a),
  },
  {
    name: 'boq_list',
    description: 'List the BOQ (quantity takeoff) projects and their saved calculations in the office calculator (🧮).',
    inputSchema: { type: 'object', properties: {} },
    run: (a) => office('boq_list', a),
  },
  {
    name: 'boq_template',
    description: 'Get the full default input structure of the quantity calculator (sections: paint, plumb, wire, tile, mas, pla, prices, sizes). Read it before boq_save so you only change the right keys.',
    inputSchema: { type: 'object', properties: {} },
    run: (a) => office('boq_template', a),
  },
  {
    name: 'boq_get',
    description: 'Read a saved BOQ calculation: its inputs and the computed summary/total exactly as the calculator shows it.',
    inputSchema: { type: 'object', properties: { calc_id: { type: 'string' } }, required: ['calc_id'] },
    run: (a) => office('boq_get', a),
  },
  {
    name: 'boq_save',
    description: 'Create a NEW calculation (never overwrites older ones) in a BOQ project (created if missing), with calculator inputs. data = partial calculator state, merged over the defaults from boq_template (e.g. {"paint": {"area": 120, "h": 2.8}}). Returns the computed summary and total. Pass calc_id only to update a calculation you created in this conversation.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: 'project name, e.g. نيو جيزة' }, name: { type: 'string', description: 'calculation name, e.g. نقاشة الدور الأول' }, data: { type: 'object' }, calc_id: { type: 'string' } }, required: ['project', 'data'] },
    run: (a) => office('boq_save', a),
  },
  {
    name: 'calendar_list',
    description: 'Company calendar: upcoming meetings, site visits, deadlines, calls and posting dates (next N days, default 14).',
    inputSchema: { type: 'object', properties: { days: { type: 'number' } } },
    run: (a) => office('calendar_list', a),
  },
  {
    name: 'calendar_add',
    description: 'PROPOSE an item in the company calendar (Islam must approve it on his board). Either an event: at = ISO local date-time like 2026-12-07T11:00, kind: meeting | visit (site visit/معاينة) | deadline | call | post | other. Or a recurring task for one employee: set assignee (kiro | mohra | kareem | sarah | mahmoud | mo) + recurrence (daily | weekdays | weekly | monthly) + time "HH:MM" (+ days_of_week for weekly, 0=Sun..6=Sat; Friday is skipped unless included), optionally notify_telegram + telegram_message.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, at: { type: 'string' }, kind: { type: 'string', enum: ['meeting', 'visit', 'deadline', 'call', 'post', 'other'] }, members: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' }, assignee: { type: 'string', enum: TEAM }, recurrence: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly', 'monthly'] }, time: { type: 'string' }, days_of_week: { type: 'array', items: { type: 'number' } }, notify_telegram: { type: 'boolean' }, telegram_message: { type: 'string' } }, required: ['title', 'kind'] },
    run: (a) => office('calendar_add', a),
  },
  {
    name: 'followup_add',
    only: ['mohra', 'mo'],
    description: 'Schedule a WhatsApp follow-up to a client (chat = exact WhatsApp chat name, or phone). when = ISO local date-time like 2026-12-07T11:00. text = the ready message in the agreed tone. At that time it goes to Islam for approval; it is never sent on its own.',
    inputSchema: { type: 'object', properties: { chat: { type: 'string' }, phone: { type: 'string' }, when: { type: 'string' }, text: { type: 'string' }, why: { type: 'string' } }, required: ['when', 'text'] },
    run: (a) => office('followup_add', a),
  },
  {
    name: 'followup_list',
    only: ['mohra', 'mo', 'boussy'],
    description: 'The WhatsApp follow-up schedule (who, when, message, status). all=true includes sent/cancelled.',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean' } } },
    run: (a) => office('followup_list', a),
  },
  {
    name: 'project_list',
    description: 'Office projects (from 🏗️ Projects): stage, delivery date and each project\'s action plan (items with stage, owner and status).',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean', description: 'include delivered projects' } } },
    run: (a) => office('project_list', a),
  },
  {
    name: 'project_plan_add',
    description: 'Add action-plan items to a project (by exact name from project_list). Each item: title, stage (design|approval|shop|workshop|install|finish|handover), owner (kareem|kiro|mohra|mahmoud|boussy or an outside contractor name), due (ISO date like 2026-12-20). Islam turns items into tasks himself.',
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, stage: { type: 'string' }, owner: { type: 'string' }, due: { type: 'string' } }, required: ['title'] } } }, required: ['project', 'items'] },
    run: (a) => office('project_plan_add', a),
  },
  {
    name: 'wa_chats',
    only: ['kiro', 'mohra', 'mo', 'mahmoud', 'boussy'],
    description: 'Company WhatsApp (open inside the office app): list the most recent chats with last message, time and unread count.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
    run: (a) => office('wa_chats', a),
  },
  {
    name: 'wa_read',
    only: ['kiro', 'mohra', 'mo', 'mahmoud', 'boussy'],
    description: 'Company WhatsApp: open a chat by its exact name (as in wa_chats) and read its last messages (time, sender, text; image=true for photos).',
    inputSchema: { type: 'object', properties: { chat: { type: 'string' }, limit: { type: 'number' } }, required: ['chat'] },
    run: (a) => office('wa_read', a),
  },
  {
    name: 'wa_send',
    only: ['kiro', 'mohra', 'mo', 'mahmoud'],
    description: 'Company WhatsApp: PREPARE a message to a chat (exact name) or a phone number. It is NOT sent: it goes to Islam\'s approval list and is sent only when he presses Send. Write the final ready-to-send text in Egyptian Arabic.',
    inputSchema: { type: 'object', properties: { chat: { type: 'string' }, phone: { type: 'string', description: 'Egyptian mobile like 01xxxxxxxxx, only for a new contact' }, text: { type: 'string' }, why: { type: 'string', description: 'one line for Islam: why this message' } }, required: ['text'] },
    run: (a) => office('wa_send', a),
  },
  {
    name: 'generate_image',
    only: ['kiro', 'sarah'],
    description: 'Make a real image with Gemini (Nano Banana): social media posts/visuals, interior concept renders, mood boards, or EDIT/RESTYLE existing photos (room photos, site photos). prompt = detailed English or Arabic description (subject, style, materials, colors, lighting, camera angle, composition; for posts say the format). images = full local paths of reference photos to edit or use as the base (from files Islam sent). The PNG is saved in your out/ folder and shown to Islam under your reply.',
    inputSchema: { type: 'object', properties: { prompt: { type: 'string' }, images: { type: 'array', items: { type: 'string' }, description: 'optional local paths of 1-6 reference images' }, name: { type: 'string', description: 'short file name, e.g. بوست-ريسبشن' }, aspect_ratio: { type: 'string', enum: ['1:1', '4:5', '3:4', '4:3', '9:16', '16:9'], description: 'Instagram post 4:5 or 1:1, story 9:16, render 16:9' } }, required: ['prompt'] },
    run: (a) => office('generate_image', a),
  },
];

function imgPart(file, label) {
  try { return [{ type: 'text', text: `${label}: ${file}` }, { type: 'image', data: fs.readFileSync(file).toString('base64'), mimeType: 'image/png' }]; } catch { return [{ type: 'text', text: `${label}: ما قدرتش آخد صورة` }]; }
}
let lastPreview = '';
function savePlanFiles(plan, lib) {
  const dir = path.join(DATA || require('os').tmpdir(), 'cad', 'plans');
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(plan.name || 'plan').replace(/[^\w\u0600-\u06ff-]+/g, '_').slice(0, 40)}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify(plan, null, 1), 'utf8');
  fs.writeFileSync(`${base}.dxf`, planLib.toDxf(plan, lib), 'latin1');
  fs.writeFileSync(`${base}.png`, planLib.toPng(plan, lib));
  lastPreview = `${base}.png`;
  return base;
}

const PLAN_TOOLS = [
  {
    name: 'assets_list',
    description: 'List Islam\'s furniture/fixture block library (assets_index.json): id, name, category, w/d/h in mm, which formats exist (dwg for AutoCAD, skp for SketchUp). You may ONLY place assets from this list. Optional filter text.',
    inputSchema: { type: 'object', properties: { filter: { type: 'string' } } },
    run: async ({ filter }) => {
      if (!ASSETS_DIR) return text({ assets: [], note: 'مفيش فولدر مكتبة بلوكات متحدد. قول لإسلام يختاره من الإعدادات ⚙️ (مكتبة البلوكات). ارسم الحيطان والفتحات بس.' });
      const f = String(filter || '').toLowerCase();
      const list = assetLib.load(ASSETS_DIR).assets.filter((a) => !f || `${a.id} ${a.name} ${a.category} ${a.notes || ''}`.toLowerCase().includes(f)).map(assetLib.brief);
      return text({ count: list.length, assets: list.slice(0, 300), unmeasured: list.filter((a) => !a.w).map((a) => a.id) });
    },
  },
  {
    name: 'assets_scan',
    description: 'Re-scan the library folder for new .dwg/.skp files and measure missing bounding boxes using the open AutoCAD/SketchUp. Use when assets_list says items are unmeasured.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      if (!ASSETS_DIR) return fail('مفيش فولدر مكتبة بلوكات متحدد.');
      assetLib.scan(ASSETS_DIR);
      const r = await assetLib.measure(ASSETS_DIR, { acad, skp });
      return text({ measured_dwg: r.dwg, measured_skp: r.skp, errors: r.errors, total: r.assets.length });
    },
  },
  {
    name: 'plan_check',
    description: 'Validate a floor-plan JSON WITHOUT drawing: deterministic geometry checks (openings on walls, overlapping assets, assets outside rooms or inside walls, door swing blocked, unknown assets) plus a 2D preview image. Use it while building the JSON from Islam\'s image.',
    inputSchema: { type: 'object', properties: { plan: planLib.PLAN_SCHEMA }, required: ['plan'] },
    run: async ({ plan }) => {
      const lib = ASSETS_DIR ? assetLib.libMap(ASSETS_DIR) : {};
      const c = planLib.check(plan, lib);
      const base = savePlanFiles(plan, lib);
      return { content: [{ type: 'text', text: JSON.stringify(c, null, 1) }, ...imgPart(`${base}.png`, 'معاينة 2D (أحمر = قطعة فيها مشكلة)')] };
    },
  },
  {
    name: 'plan_build',
    description: [
      'Draw the floor-plan JSON with fixed generators (no free-form code): AutoCAD (generated AutoLISP, layers IBK-WALL/DOOR/WIN/ROOM/FURN, library dwg blocks via INSERT) and/or SketchUp (fixed Ruby: extruded walls with openings, floors, library skp components).',
      'Re-running replaces only what this tool drew before (Islam\'s own geometry is never touched). Also saves plan .json + .dxf + preview .png.',
      `Returns the geometry check and preview images (AutoCAD 2D, SketchUp top + 3D). Inspect them for overlaps, floating objects, wrong walls/openings. If wrong, fix the JSON and call again. Max ${MAX_BUILDS} builds per job (first + 3 corrections).`,
    ].join(' '),
    inputSchema: { type: 'object', properties: { plan: planLib.PLAN_SCHEMA, target: { type: 'string', enum: ['autocad', 'sketchup', 'both'] }, why: { type: 'string' } }, required: ['plan', 'target'] },
    run: async ({ plan, target, why }) => {
      if (builds >= MAX_BUILDS) return fail(`وصلت لأقصى عدد (${MAX_BUILDS}: رسمة + ٣ تصليحات). وقّف واكتب لإسلام اللي اتعمل والمشاكل اللي لسه موجودة.`);
      builds++;
      const lib = ASSETS_DIR ? assetLib.libMap(ASSETS_DIR) : {};
      const c = planLib.check(plan, lib);
      const base = savePlanFiles(plan, lib);
      log({ app: 'plan', why, build: builds, issues: c.issues.length });
      const parts = [];
      const res = { build: `${builds}/${MAX_BUILDS}`, check: c, files: { json: `${base}.json`, dxf: `${base}.dxf` } };
      if (target === 'autocad' || target === 'both') {
        const st = await acad.status();
        if (!st.open) res.autocad = 'الأوتوكاد مش مفتوح: اتعمل ملف DXF بس.';
        else {
          backup(st.path);
          const info = await acad.info();
          const k = 1 / (assetLib.MM_PER_UNIT[info.units] || 1);
          fs.writeFileSync(`${base}.lsp`, planLib.toLisp(plan, lib, { k }), 'utf8');
          const r = await acad.plan(`${base}.lsp`);
          res.autocad = r.ok ? { result: r.result, units: info.units } : `خطأ: ${r.error}`;
          if (r.ok) {
            const sh = await acad.shot(true);
            if (sh.ok && !sh.black) parts.push(...imgPart(sh.path, sh.mode === 'plot' ? 'الأوتوكاد بعد الرسم (بلوت PNG)' : 'الأوتوكاد بعد الرسم'));
            else res.autocad_shot = 'صورة شاشة الأوتوكاد طلعت سودا أو ما اتاخدتش؛ اعتمد على معاينة الـ 2D المحسوبة من البلان.';
          }
        }
      }
      if (target === 'sketchup' || target === 'both') {
        const st = await skp.status();
        if (!st.open) res.sketchup = 'السكتش اب مش مفتوح.';
        else {
          backup(st.path);
          const r = await skp.plan(planLib.toSkp(plan, lib));
          res.sketchup = r.ok ? r.result : `خطأ: ${r.error}`;
          if (r.ok) {
            const top = await skp.shot(true, 'top'); if (top.ok) parts.push(...imgPart(top.path, 'السكتش اب من فوق'));
            const iso = await skp.shot(true, 'iso'); if (iso.ok) parts.push(...imgPart(iso.path, 'السكتش اب 3D'));
          }
        }
      }
      parts.unshift({ type: 'text', text: JSON.stringify(res, null, 1) }, ...imgPart(`${base}.png`, 'معاينة 2D من البلان'));
      parts.push({ type: 'text', text: builds >= MAX_BUILDS ? 'دي آخر محاولة: اكتب التقرير لإسلام دلوقتي.' : 'بص على الصور كويس: فيه تداخل؟ حاجة طايرة؟ حيطة أو فتحة غلط؟ لو آه صلّح الـ JSON وارسم تاني، لو لأ اكتب التقرير.' });
      return { content: parts };
    },
  },
];

const TOOLS = [
  ...PLAN_TOOLS,
  {
    name: 'cad_status',
    description: 'Which drawing programs are open on the office PC right now (AutoCAD via COM, SketchUp via the Ibtkar extension), with the active file names. Call this first.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      const [a, s] = await Promise.all([acad.status(), skp.status()]);
      return text({ autocad: a.ok ? a : { open: false, error: a.error }, sketchup: s });
    },
  },
  {
    name: 'autocad_info',
    description: 'Read the active AutoCAD drawing: file, INSUNITS (4=mm, 5=cm, 6=m, 1=inch), drawing extents, layers, block names, layouts and entity counts by type.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => { const r = await acad.info(); return r.ok ? text(r) : fail(r.error); },
  },
  {
    name: 'autocad_takeoff',
    description: [
      'Read-only quantity take-off of the active AutoCAD drawing, already converted to meters:',
      'rooms (closed polylines on room layers, named by the text inside them: area m2, perimeter m, type حمام/مطبخ/أوضة...),',
      'wall line length per wall layer, openings (window/door blocks with width x height cm, grouped by size, plus size texts like W1 120x150),',
      'ceiling areas and gypsum lines, and a per-layer summary. Use it to fill the BOQ calculator. Check names/areas against a screenshot, and write "افتراضي" next to anything you assume.',
    ].join(' '),
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      const st = await acad.status();
      if (!st.open) return fail('الأوتوكاد مش مفتوح. اطلب من إسلام يفتحه ويفتح الرسمة.');
      const r = await acad.takeoff();
      return r.ok ? text(r.result) : fail(r.error);
    },
  },
  {
    name: 'autocad_screenshot',
    description: 'Clean high-res PNG of the active AutoCAD drawing (plotted to PNG on extents, no ribbons). Falls back to a window capture; if that is black (DirectX viewport) you get the latest 2D plan preview instead. zoom_extents=true zooms to the whole drawing first.',
    inputSchema: { type: 'object', properties: { zoom_extents: { type: 'boolean' } } },
    run: async ({ zoom_extents: z }) => {
      const r = await acad.shot(!!z);
      if (r.ok && r.black) {
        const note = { type: 'text', text: 'صورة شباك الأوتوكاد طلعت سودا (DirectX).' };
        return lastPreview && fs.existsSync(lastPreview) ? { content: [note, ...imgPart(lastPreview, 'آخر معاينة 2D من البلان بدلها')] } : { content: [note] };
      }
      return image(r);
    },
  },
  {
    name: 'sketchup_info',
    description: 'Read the active SketchUp model: title, path, display units, bounds in mm, entity counts, tags, materials, components, scenes and selection size.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => { const r = await skp.info(); return r.ok ? text(r.result) : fail(r.error); },
  },
  {
    name: 'sketchup_screenshot',
    description: 'Image of the current SketchUp view to check your work visually. zoom_extents=true shows the whole model first (this changes the camera).',
    inputSchema: { type: 'object', properties: { zoom_extents: { type: 'boolean' } } },
    run: async ({ zoom_extents: z }) => image(await skp.shot(!!z)),
  },
];

const SETS = (process.env.IBTKAR_TOOLSETS || 'cad').split(',');
// مفيش رسم بكود حر: كريم بيكتب بلان JSON بس، والرسم من plan_build
const ACTIVE = [...(SETS.includes('cad') ? TOOLS : []), ...(SETS.includes('office') ? OFFICE_TOOLS.filter((t) => !t.only || t.only.includes(CHAR)) : [])];

function reply(id, result) { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`); }
function error(id, code, message) { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`); }

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  const { id, method, params } = m;
  if (id === undefined || id === null) return; // notifications
  try {
    if (method === 'initialize') return reply(id, { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: SETS.includes('office') ? 'ibtkar-office' : 'ibtkar-cad', version: '1.0.0' } });
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: ACTIVE.map(({ run, only, ...t }) => t) });
    if (method === 'tools/call') {
      const t = ACTIVE.find((x) => x.name === params?.name);
      if (!t) return error(id, -32602, `unknown tool ${params?.name}`);
      let r;
      try { r = await t.run(params.arguments || {}); } catch (e) { r = fail(String(e?.message || e)); }
      return reply(id, r);
    }
    if (method === 'resources/list') return reply(id, { resources: [] });
    if (method === 'prompts/list') return reply(id, { prompts: [] });
    return error(id, -32601, `method not found: ${method}`);
  } catch (e) {
    return error(id, -32603, String(e?.message || e));
  }
});
