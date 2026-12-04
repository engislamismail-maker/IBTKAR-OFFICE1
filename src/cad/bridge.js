// الوصلة بين كريم وبرامج الرسم على الجهاز: الأوتوكاد (PowerShell + COM) والسكتش اب (إضافة بتقرا من فولدر).
// من غير أي مكتبات خارجية، علشان تشتغل جوه سيرفر الأدوات اللي Claude Code بيشغّله.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const DATA = process.env.IBTKAR_DATA || path.join(os.tmpdir(), 'ibtkar-office');
const CAD_DIR = path.join(DATA, 'cad');
const SHOTS = path.join(CAD_DIR, 'shots');
const SKP_DIR = process.env.IBTKAR_SKP_DIR || path.join(process.env.APPDATA || os.homedir(), 'Ibtkar Office', 'sketchup-bridge');
const PS1 = path.join(__dirname, 'autocad.ps1');

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
fs.mkdirSync(SHOTS, { recursive: true });

// ===== الأوتوكاد =====
function ps(op, { code = '', maxW = 1400, zoom = false, timeoutSec = 120 } = {}) {
  if (process.platform !== 'win32' && !process.env.IBTKAR_FAKE_ACAD) return Promise.resolve({ ok: true, open: false });
  const id = stamp();
  const inFile = path.join(CAD_DIR, `lisp-${id}.lsp`);
  const outFile = op === 'shot' ? path.join(SHOTS, `acad-${id}.png`) : path.join(CAD_DIR, `res-${id}.txt`);
  if (code) fs.writeFileSync(inFile, code, 'utf8');
  const exe = process.env.IBTKAR_FAKE_ACAD || 'powershell.exe';
  const args = process.env.IBTKAR_FAKE_ACAD ? [op, inFile, outFile]
    : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS1, '-Op', op, '-InFile', inFile, '-OutFile', outFile, '-MaxW', String(maxW), '-Zoom', zoom ? '1' : '0', '-TimeoutSec', String(timeoutSec)];
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    const child = spawn(exe, args, { windowsHide: true });
    const t = setTimeout(() => child.kill(), (timeoutSec + 30) * 1000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(t); resolve({ ok: false, error: `مش قادر أشغّل PowerShell: ${e.message}` }); });
    child.on('close', () => {
      clearTimeout(t);
      fs.rm(inFile, { force: true }, () => {});
      if (op !== 'shot') fs.rm(outFile, { force: true }, () => {});
      try { resolve(JSON.parse(out.trim().replace(/^﻿/, ''))); } catch { resolve({ ok: false, error: (err || out || 'PowerShell ما ردش').slice(0, 500) }); }
    });
  });
}

// بنشيل تعليقات الليسب (;) برا النصوص، علشان الكود كله بيتبعت في سطر واحد
function stripLisp(code) {
  let o = '';
  let inStr = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      o += ch;
      if (ch === '\\') { o += code[++i] || ''; continue; }
      if (ch === '"') inStr = false;
    } else if (ch === '"') { inStr = true; o += ch; }
    else if (ch === ';') { while (i < code.length && code[i] !== '\n') i++; o += ' '; }
    else o += ch === '\n' || ch === '\r' || ch === '\t' ? ' ' : ch;
  }
  return o.trim();
}

function parensOk(code) {
  let d = 0;
  let inStr = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '(') d++;
    else if (ch === ')') { d--; if (d < 0) return false; }
  }
  return d === 0 && !inStr;
}

const acad = {
  status: () => ps('status', { timeoutSec: 20 }),
  info: () => ps('info', { timeoutSec: 60 }),
  takeoff: async () => {
    const r = await ps('takeoff', { timeoutSec: 240 });
    if (!r.ok) return r;
    if (r.open === false) return { ok: false, error: 'الأوتوكاد مش مفتوح.' };
    try { return { ok: true, result: require('./takeoff').summarize(r) }; } catch (e) { return { ok: false, error: `ما عرفتش أقرا الرسمة: ${e.message}` }; }
  },
  lisp: (code) => {
    const c = stripLisp(String(code || ''));
    if (!c) return Promise.resolve({ ok: false, error: 'الكود فاضي' });
    if (!parensOk(c)) return Promise.resolve({ ok: false, error: 'الأقواس مش مقفولة صح في كود الليسب' });
    return ps('lisp', { code: c });
  },
  shot: (zoom) => ps('shot', { zoom, timeoutSec: 40 }),
  // البلان: الكود اتولّد من JSON في plan.js، بيتحفظ في ملف ويتعمله load (مش كود حر من كريم)
  plan: (lspFile) => ps('lisp', { code: `(load ${JSON.stringify(lspFile.replace(/\\/g, '/'))}) (ibk:plan-build)`, timeoutSec: 300 }),
  // مقاسات بلوكات dwg: إدخال مؤقت عند 0,0 ← GetBoundingBox ← مسح
  bboxes: async (files) => {
    const one = (f) => `(progn (setq o (vl-catch-all-apply (quote vla-InsertBlock) (list ms (vlax-3d-point 0 0 0) ${JSON.stringify(f.replace(/\\/g, '/'))} 1.0 1.0 1.0 0.0))) (if (vl-catch-all-error-p o) (list "ERR") (progn (vla-GetBoundingBox o (quote mn) (quote mx)) (setq r (list (vlax-safearray->list mn) (vlax-safearray->list mx))) (setq nm (vla-get-Name o)) (vla-Delete o) (vl-catch-all-apply (quote vla-Delete) (list (vla-Item (vla-get-Blocks doc) nm))) r)))`;
    const code = `(setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc)) (list (getvar "INSUNITS") ${files.map(one).join(' ')})`;
    const r = await ps('lisp', { code, timeoutSec: 60 + files.length * 10 });
    if (!r.ok) return r;
    const toks = String(r.result).match(/"ERR"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g) || [];
    const units = +toks.shift();
    const out = [];
    for (const f of files) {
      if (toks[0] === '"ERR"') { toks.shift(); out.push({ file: f, ok: false }); continue; }
      const v = toks.splice(0, 6).map(Number);
      out.push({ file: f, ok: v.length === 6, min: [v[0], v[1], v[2]], max: [v[3], v[4], v[5]] });
    }
    return { ok: true, units, result: out };
  },
  captest: () => ps('captest', { timeoutSec: 60 }),
};

// ===== السكتش اب =====
function skpAlive() {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(SKP_DIR, 'alive.json'), 'utf8'));
    return Date.now() - a.at < 8000 ? a : null;
  } catch { return null; }
}

async function skpJob(job, timeoutSec = 120) {
  if (!skpAlive()) return { ok: false, error: 'السكتش اب مش مفتوح، أو إضافة مكتب ابتكار مش متسطبة فيه (من تاب كريم دوس "ركّب إضافة السكتش اب" وافتح السكتش اب من جديد).' };
  const id = stamp();
  const inDir = path.join(SKP_DIR, 'in');
  const outFile = path.join(SKP_DIR, 'out', `${id}.json`);
  fs.mkdirSync(inDir, { recursive: true });
  const tmp = path.join(inDir, `${id}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ id, ...job }), 'utf8');
  fs.renameSync(tmp, path.join(inDir, `${id}.json`));
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutSec * 1000) {
    if (fs.existsSync(outFile)) {
      await sleep(50);
      const r = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      fs.rm(outFile, { force: true }, () => {});
      return r;
    }
    await sleep(150);
  }
  fs.rm(path.join(inDir, `${id}.json`), { force: true }, () => {});
  return { ok: false, error: 'السكتش اب ما ردش. ممكن يكون فيه شباك مفتوح مستني رد، أو الأمر تقيل.' };
}

const SKP_INFO = `
u = model.options['UnitsOptions']
units = %w[inch feet mm cm m][u['LengthUnit']] rescue '?'
cnt = Hash.new(0); ents.each { |e| cnt[e.typename] += 1 }
b = model.bounds
{ title: model.title, path: model.path, units: units, active: ents.size, types: cnt,
  bounds_mm: [b.width.to_mm.round, b.height.to_mm.round, b.depth.to_mm.round],
  tags: layers.map(&:name).first(80), materials: mats.map(&:name).first(80),
  components: defs.reject(&:group?).reject(&:image?).map { |d| [d.name, d.instances.size] }.first(80),
  selection: sel.size, scenes: model.pages.map(&:name).first(40) }`;

const skp = {
  status: async () => { const a = skpAlive(); return a ? { ok: true, open: true, version: a.version, title: a.title, path: a.path } : { ok: true, open: false }; },
  info: () => skpJob({ op: 'ruby', code: SKP_INFO, label: 'قراية الموديل' }),
  ruby: (code, label) => skpJob({ op: 'ruby', code: String(code || ''), label: label ? `كريم: ${label}` : 'كريم - مكتب ابتكار' }),
  shot: (zoom, view) => skpJob({ op: 'shot', zoom: !!zoom, view, maxW: 1400, path: path.join(SHOTS, `skp-${stamp()}.png`) }, 60),
  plan: async (data) => {
    const a = skpAlive();
    if (a && Number(a.bridge || 0) < 3) return { ok: false, error: 'إضافة السكتش اب قديمة (النسخة الجديدة بتعمل حيطان مقفولة وأبواب وشبابيك). اقفل السكتش اب وافتحه تاني علشان تتحمّل.' };
    const r = await skpJob({ op: 'plan', data }, 300);
    if (r.ok && !String(r.result || '').startsWith('{')) return { ok: false, error: 'إضافة السكتش اب قديمة. اقفل السكتش اب وافتحه تاني علشان النسخة الجديدة تشتغل.' };
    return r.ok ? { ok: true, result: JSON.parse(r.result) } : r;
  },
  bbox: async (files) => {
    const r = await skpJob({ op: 'bbox', files }, 60 + files.length * 15);
    if (r.ok && !String(r.result || '').startsWith('[')) return { ok: false, error: 'إضافة السكتش اب قديمة. اقفل السكتش اب وافتحه تاني.' };
    return r.ok ? { ok: true, result: JSON.parse(r.result) } : r;
  },
};

// تركيب الإضافة في كل نسخ السكتش اب اللي على الجهاز
function installSketchup() {
  const base = path.join(process.env.APPDATA || os.homedir(), 'SketchUp');
  const src = path.join(__dirname, 'ibtkar_bridge.rb');
  const done = [];
  let vers = [];
  try { vers = fs.readdirSync(base).filter((d) => /^SketchUp 20\d\d$/.test(d)); } catch { /* no sketchup */ }
  for (const v of vers) {
    const plugins = path.join(base, v, 'SketchUp', 'Plugins');
    try {
      fs.mkdirSync(plugins, { recursive: true });
      fs.copyFileSync(src, path.join(plugins, 'ibtkar_bridge.rb'));
      done.push(v.replace('SketchUp ', ''));
    } catch { /* ignore */ }
  }
  fs.mkdirSync(path.join(SKP_DIR, 'in'), { recursive: true });
  fs.mkdirSync(path.join(SKP_DIR, 'out'), { recursive: true });
  return { ok: done.length > 0, versions: done, error: done.length ? '' : 'مش لاقي السكتش اب على الجهاز ده (لازم يكون اتفتح مرة واحدة على الأقل).' };
}

// لو الإضافة متركبة ونسختها قديمة نحدّثها لوحدها (تشتغل لما السكتش اب يتفتح تاني)
function refreshSketchup() {
  const base = path.join(process.env.APPDATA || os.homedir(), 'SketchUp');
  const src = fs.readFileSync(path.join(__dirname, 'ibtkar_bridge.rb'));
  let n = 0;
  try {
    for (const d of fs.readdirSync(base)) {
      const f = path.join(base, d, 'SketchUp', 'Plugins', 'ibtkar_bridge.rb');
      try { if (fs.existsSync(f) && !fs.readFileSync(f).equals(src)) { fs.copyFileSync(path.join(__dirname, 'ibtkar_bridge.rb'), f); n++; } } catch { /* ignore */ }
    }
  } catch { /* no sketchup */ }
  return n;
}

function skpInstalled() {
  const base = path.join(process.env.APPDATA || os.homedir(), 'SketchUp');
  try { return fs.readdirSync(base).filter((d) => fs.existsSync(path.join(base, d, 'SketchUp', 'Plugins', 'ibtkar_bridge.rb'))).map((d) => d.replace('SketchUp ', '')); } catch { return []; }
}

module.exports = { acad, skp, installSketchup, refreshSketchup, skpInstalled, stripLisp, parensOk, SHOTS, SKP_DIR };
