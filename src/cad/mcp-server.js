// سيرفر أدوات (MCP) صغير: Claude Code بيشغّله لما كريم يشتغل على الأوتوكاد أو السكتش اب.
// بيتكلم JSON-RPC سطر بسطر على stdin/stdout.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { acad, skp } = require('./bridge');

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

const TOOLS = [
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
    name: 'autocad_lisp',
    description: [
      'Run AutoLISP in the active AutoCAD drawing and get the value of the last expression back.',
      'The code runs inside (lambda () ...) as ONE undo step, so Islam can undo it with a single Ctrl+Z.',
      'Use English command names with "_." prefix, e.g. (command "_.LINE" \'(0 0) \'(1000 0) ""). Prefer entmake/vla for speed.',
      'Return a short value that proves what happened (e.g. a count or handle list). Do not use comments. Never save, close or open files, and never write/delete files on disk.',
    ].join(' '),
    inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'AutoLISP expressions' }, why: { type: 'string', description: 'one line in Egyptian Arabic: what this step does' } }, required: ['code'] },
    run: async ({ code, why }) => {
      const st = await acad.status();
      if (!st.open) return fail('الأوتوكاد مش مفتوح. اطلب من إسلام يفتحه ويفتح الرسمة.');
      const b = backup(st.path);
      log({ app: 'autocad', why, code });
      const r = await acad.lisp(code);
      if (!r.ok) return fail(`AutoLISP error: ${r.error}`);
      return text(`${b ? `(اتعملت نسخة احتياطية: ${b})\n` : ''}result: ${r.result}`);
    },
  },
  {
    name: 'autocad_screenshot',
    description: 'Screenshot of the AutoCAD window to check your work visually. zoom_extents=true zooms to show the whole drawing first.',
    inputSchema: { type: 'object', properties: { zoom_extents: { type: 'boolean' } } },
    run: async ({ zoom_extents: z }) => image(await acad.shot(!!z)),
  },
  {
    name: 'sketchup_info',
    description: 'Read the active SketchUp model: title, path, display units, bounds in mm, entity counts, tags, materials, components, scenes and selection size.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => { const r = await skp.info(); return r.ok ? text(r.result) : fail(r.error); },
  },
  {
    name: 'sketchup_ruby',
    description: [
      'Run Ruby in the open SketchUp model (SketchUp Ruby API) as ONE undo step and get result.inspect plus anything printed with puts.',
      'Ready locals: model, ents (active_entities), sel, mats, defs, layers (tags), view.',
      'Lengths are internal inches: always write sizes with .mm (e.g. 600.mm). Put each new object in its own named group or component, and give it a tag.',
      'Never save, close or open models, and never write/delete files on disk.',
    ].join(' '),
    inputSchema: { type: 'object', properties: { code: { type: 'string' }, why: { type: 'string', description: 'one line in Egyptian Arabic: what this step does' } }, required: ['code'] },
    run: async ({ code, why }) => {
      const st = await skp.status();
      if (!st.open) return fail('السكتش اب مش مفتوح أو الإضافة مش متسطبة. اطلب من إسلام يفتحه.');
      const b = backup(st.path);
      log({ app: 'sketchup', why, code });
      const r = await skp.ruby(code, why);
      if (!r.ok) return fail(`Ruby error: ${r.error}${r.at?.length ? `\n${r.at.join('\n')}` : ''}${r.output ? `\noutput: ${r.output}` : ''}`);
      return text(`${b ? `(اتعملت نسخة احتياطية: ${b})\n` : ''}result: ${r.result}${r.output ? `\noutput: ${r.output}` : ''}`);
    },
  },
  {
    name: 'sketchup_screenshot',
    description: 'Image of the current SketchUp view to check your work visually. zoom_extents=true shows the whole model first (this changes the camera).',
    inputSchema: { type: 'object', properties: { zoom_extents: { type: 'boolean' } } },
    run: async ({ zoom_extents: z }) => image(await skp.shot(!!z)),
  },
];

function reply(id, result) { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`); }
function error(id, code, message) { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`); }

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  const { id, method, params } = m;
  if (id === undefined || id === null) return; // notifications
  try {
    if (method === 'initialize') return reply(id, { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ibtkar-cad', version: '1.0.0' } });
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    if (method === 'tools/call') {
      const t = TOOLS.find((x) => x.name === params?.name);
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
