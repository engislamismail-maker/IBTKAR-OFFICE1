// نظام المهارات القابلة للتحديث الذاتي + عقل الشركة + رادار السوق + الذاكرة النشطة (active_context.json)
// Pure JS — zero native modules.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BRAIN_FILES = ['company-brain.md', 'business-dev.md', 'agent-os.md', 'market-intelligence-sop.md'];
const SAFE_NAME = (s) => String(s || 'skill').toLowerCase().replace(/\.md$/i, '').replace(/[^a-z0-9\u0600-\u06ff_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'skill';

// ملفات اتغيرت في نسخة جديدة: لو اللي على الجهاز هو القديم بالحرف (محدش عدّله) بيتحدّث، غير كده بيفضل زي ما هو
const OLD_SHIPPED = {
  'kiro/competitor-trend-radar.md': '070ac339e9fd5c3732783c8759866b8c8b6408ad', // 0.28
  'mohra/lead-qualification-sop.md': '30545f7851c63352cce565f0972c146bb9c93404', // 0.28
};
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f, 'utf8').replace(/\r/g, '')).digest('hex');

class SkillsManager {
  constructor({ storeDir, assetsDir }) {
    this.storeDir = storeDir;
    this.assetsDir = assetsDir;
    this.wsRoot = path.join(storeDir, 'workspace');
    this.sharedDir = path.join(this.wsRoot, '_shared');
  }

  seedAll(charIds = []) {
    fs.mkdirSync(this.sharedDir, { recursive: true });
    const brainSrc = path.join(this.assetsDir, 'knowledge', 'brain');
    if (fs.existsSync(brainSrc)) {
      for (const f of fs.readdirSync(brainSrc).filter((x) => x.endsWith('.md'))) {
        const dest = path.join(this.sharedDir, f);
        if (!fs.existsSync(dest)) fs.copyFileSync(path.join(brainSrc, f), dest);
      }
    }
    const starterRoot = path.join(this.assetsDir, 'knowledge', 'starter-skills');
    if (fs.existsSync(starterRoot)) {
      const dirs = new Set([...charIds, ...fs.readdirSync(starterRoot)]);
      for (const id of dirs) {
        const srcDir = path.join(starterRoot, id);
        if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) continue;
        const destDir = this.skillsDir(id);
        fs.mkdirSync(destDir, { recursive: true });
        for (const f of fs.readdirSync(srcDir).filter((x) => x.endsWith('.md'))) {
          const dest = path.join(destDir, f);
          if (!fs.existsSync(dest) || (OLD_SHIPPED[`${id}/${f}`] && sha(dest) === OLD_SHIPPED[`${id}/${f}`])) fs.copyFileSync(path.join(srcDir, f), dest);
        }
      }
    }
  }

  skillsDir(charId) {
    const d = path.join(this.wsRoot, charId, 'skills');
    fs.mkdirSync(d, { recursive: true });
    return d;
  }

  brainText(names = BRAIN_FILES, maxCharsEach = 4500) {
    const out = [];
    for (const f of names) {
      const p = path.join(this.sharedDir, f);
      try {
        const txt = fs.readFileSync(p, 'utf8').trim();
        if (txt) out.push(txt.slice(0, maxCharsEach));
      } catch { /* missing */ }
    }
    return out.join('\n\n');
  }

  // ملف رادار السوق المشترك (بيتحدّث من Workflow رادار البيزنس وبيتحقن تلقائياً في الاجتماعات)
  radarPath() {
    fs.mkdirSync(this.sharedDir, { recursive: true });
    return path.join(this.sharedDir, 'market-radar.md');
  }

  readRadar(maxChars = 5000) {
    try { return fs.readFileSync(this.radarPath(), 'utf8').trim().slice(0, maxChars); } catch { return ''; }
  }

  writeRadar(markdown) {
    const p = this.radarPath();
    fs.writeFileSync(`${p}.tmp`, String(markdown || '').trim() + '\n', 'utf8');
    fs.renameSync(`${p}.tmp`, p);
    return p;
  }

  // حزمة السياق الكاملة للاجتماعات (وضع مجلس الإدارة): عقل الشركة + مهارة البيزنس + أحدث رادار سوق
  meetingContext() {
    const base = this.brainText(['company-brain.md', 'business-dev.md', 'market-intelligence-sop.md'], 3800);
    const radar = this.readRadar(3500);
    return [base, radar ? `## أحدث رادار للسوق والمنافسين (تم جمعه من الويب)\n${radar}` : ''].filter(Boolean).join('\n\n');
  }

  list(charId) {
    const dir = this.skillsDir(charId);
    const out = [];
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) {
      const full = path.join(dir, f);
      try {
        const raw = fs.readFileSync(full, 'utf8');
        const stat = fs.statSync(full);
        const title = (/^#\s+(.+)$/m.exec(raw)?.[1] || f.replace(/\.md$/, '')).trim();
        const updatedLine = (/^>\s*(.+)$/m.exec(raw)?.[1] || '').trim();
        out.push({ id: f.replace(/\.md$/, ''), file: f, path: full, title, meta: updatedLine, updatedAt: stat.mtimeMs, bytes: stat.size });
      } catch { /* ignore */ }
    }
    return out;
  }

  read(charId, name) {
    const id = SAFE_NAME(name);
    const p = path.join(this.skillsDir(charId), `${id}.md`);
    if (!fs.existsSync(p)) return null;
    return { id, path: p, content: fs.readFileSync(p, 'utf8') };
  }

  update(charId, { name, title, content, sources = [] }) {
    const id = SAFE_NAME(name || title);
    const p = path.join(this.skillsDir(charId), `${id}.md`);
    const today = new Date().toISOString().slice(0, 10);
    // من غير عنوان أو مصادر جديدة (زي التعديل بالإيد من البرنامج): نحافظ على اللي مكتوب
    const old = `${content || ''}\n${this.read(charId, id)?.content || ''}`;
    title = title || /^#\s+(.+)$/m.exec(old)?.[1];
    let srcList = Array.isArray(sources) ? sources.filter(Boolean) : (sources ? [String(sources)] : []);
    if (!srcList.length) srcList = [/^>.*?(?:المصدر|المصادر):\s*(.+)$/m.exec(old)?.[1]].filter(Boolean);
    const header = [
      `# ${String(title || id).trim()}`,
      `> آخر تحديث: ${today}${srcList.length ? ` | المصادر: ${srcList.join(' ، ')}` : ''}`,
      '',
    ].join('\n');
    const body = String(content || '').trim().replace(/^#\s+[^\n]+\n+(?:>\s*[^\n]+\n+)?/, '');
    fs.writeFileSync(`${p}.tmp`, `${header}${body}\n`, 'utf8');
    fs.renameSync(`${p}.tmp`, p);
    return { id, path: p, updatedAt: Date.now() };
  }

  promptIndex(charId) {
    const items = this.list(charId);
    if (!items.length) return '';
    return [
      '## مكتبة مهاراتك التخصصية (افتح الملف بأداة Read قبل أي شغل يخصه، وحدّثه بـ skill_update بعد أي بحث جديد)',
      ...items.map((x) => `- **${x.title}** → \`${x.path}\`${x.meta ? ` (${x.meta})` : ''}`),
    ].join('\n');
  }

  contextPath(charId) {
    const dir = path.join(this.wsRoot, charId);
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, 'active_context.json');
  }

  getContext(charId) {
    try { return JSON.parse(fs.readFileSync(this.contextPath(charId), 'utf8')); } catch { return null; }
  }

  setContext(charId, patch = {}) {
    const cur = this.getContext(charId) || {};
    const next = {
      activeProject: patch.activeProject !== undefined ? String(patch.activeProject || '') : (cur.activeProject || ''),
      activeFile: patch.activeFile !== undefined ? String(patch.activeFile || '') : (cur.activeFile || ''),
      openGoal: patch.openGoal !== undefined ? String(patch.openGoal || '') : (cur.openGoal || ''),
      pendingAction: patch.pendingAction !== undefined ? String(patch.pendingAction || '') : (cur.pendingAction || ''),
      missingSlot: patch.missingSlot !== undefined ? String(patch.missingSlot || '') : (cur.missingSlot || ''),
      updatedAt: new Date().toISOString(),
    };
    const p = this.contextPath(charId);
    fs.writeFileSync(`${p}.tmp`, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(`${p}.tmp`, p);
    return next;
  }

  clearContext(charId) {
    try { fs.rmSync(this.contextPath(charId), { force: true }); } catch { /* ignore */ }
  }

  contextPromptBlock(charId) {
    const ctx = this.getContext(charId);
    if (!ctx) return '';
    const bits = [];
    if (ctx.activeProject) bits.push(`- المشروع النشط: ${ctx.activeProject}`);
    if (ctx.activeFile) bits.push(`- الملف النشط: ${ctx.activeFile}`);
    if (ctx.openGoal) bits.push(`- الهدف الحالي: ${ctx.openGoal}`);
    if (ctx.pendingAction) bits.push(`- أمر منتظر التنفيذ: ${ctx.pendingAction}`);
    if (ctx.missingSlot) bits.push(`- المعلومة اللي كانت ناقصة: ${ctx.missingSlot}`);
    if (!bits.length) return '';
    return ['## سياق الشغل النشط الآن (لا تنساه أبداً)', ...bits].join('\n');
  }

  slotFillHint(charId, userText, lastCharMsg = '') {
    if (!['mohra', 'kiro', 'mo'].includes(charId)) return '';
    const text = String(userText || '').trim();
    const hasPhone = /(?:\+?2)?01[0125]\d{8}/.test(text.replace(/[\s-]/g, ''));
    const askedPhone = /رقم|تليفون|واتساب|الشات|العميل/.test(lastCharMsg || '') || /phone|رقم/i.test(this.getContext(charId)?.missingSlot || '');
    if (hasPhone && text.length < 90 && askedPhone) {
      return '[تلميح نظام مهم: إسلام أرسل الرقم المطلوب للأمر المفتوح السابق — نفّذ أداة wa_send فوراً للرقم ده وجهّز الرسالة على لوحة الموافقات في نفس الرد بدون ما ترجع تسأله.]';
    }
    return '';
  }
}

module.exports = { SkillsManager, BRAIN_FILES };
