// طابور السوشيال بتاع كيرو (بوستات، ستوريز، ريلز) + صندوق الميديا اللي بتوصل من تليجرام.
// مفيش أي نشر أوتوماتيك: إسلام بينشر بإيده من Meta Business Suite ويدوس "اتنشر".
const fs = require('fs');
const path = require('path');

const KINDS = { post: '🖼️ بوست', story: '⏱️ ستوري', reel: '🎬 ريلز' };
const STATUS = { pending: 'مستني موافقتك', approved: 'جاهز للنشر', published: 'اتنشر', rejected: 'اتلغى' };
const MEDIA = /\.(jpe?g|png|webp|gif|heic|mp4|mov|m4v|webm|3gp)$/i;
const isVideo = (f) => /\.(mp4|mov|m4v|webm|3gp)$/i.test(f);

class Social {
  constructor(store, inboxDir) {
    this.store = store;
    this.inbox = inboxDir;
    if (!Array.isArray(store.data.social)) store.data.social = [];
  }

  get list() { return this.store.data.social; }
  get(id) { return this.list.find((x) => x.id === id); }

  // ملف وصل من تليجرام: يتنقل لصندوق الميديا
  keep(file) {
    fs.mkdirSync(this.inbox, { recursive: true });
    const out = path.join(this.inbox, path.basename(file));
    if (path.resolve(out) !== path.resolve(file)) fs.copyFileSync(file, out);
    return out;
  }

  add({ kind, caption, hashtags, media, plan, source, note, by }) {
    const it = {
      id: `so${Date.now()}${Math.random().toString(36).slice(2, 5)}`,
      kind: KINDS[kind] ? kind : (media || []).some(isVideo) ? 'reel' : 'post',
      caption: String(caption || '').trim().slice(0, 4000),
      hashtags: (Array.isArray(hashtags) ? hashtags : String(hashtags || '').split(/[\s,،]+/)).map((h) => String(h).trim()).filter(Boolean).map((h) => (h.startsWith('#') ? h : `#${h}`)).slice(0, 30),
      media: (media || []).filter((f) => f && fs.existsSync(f)),
      plan: String(plan || '').slice(0, 1500),
      note: String(note || '').slice(0, 500),
      source: source || 'agent',
      by: by || 'kiro',
      status: 'pending',
      at: Date.now(),
      updatedAt: Date.now(),
    };
    this.list.push(it);
    if (this.list.length > 300) this.list.splice(0, this.list.length - 300);
    this.store.save();
    return it;
  }

  update(id, patch = {}) {
    const it = this.get(id);
    if (!it) return null;
    for (const k of ['kind', 'caption', 'plan', 'note']) if (patch[k] !== undefined) it[k] = String(patch[k]);
    if (patch.hashtags !== undefined) it.hashtags = (Array.isArray(patch.hashtags) ? patch.hashtags : String(patch.hashtags).split(/[\s,،]+/)).map((h) => h.trim()).filter(Boolean).map((h) => (h.startsWith('#') ? h : `#${h}`));
    if (patch.status && STATUS[patch.status]) {
      it.status = patch.status;
      if (patch.status === 'published') it.publishedAt = Date.now();
    }
    it.updatedAt = Date.now();
    this.store.save();
    return it;
  }

  remove(id) { this.store.data.social = this.list.filter((x) => x.id !== id); this.store.save(); }

  // الكابشن جاهز للنسخ
  text(it) { return [it.caption, it.hashtags.join(' ')].filter(Boolean).join('\n\n'); }

  // فولدر للبوست ده بس فيه الميديا بتاعته (علشان السحب والإفلات في Meta يبقى سهل)
  folder(it) {
    const dir = path.join(this.inbox, '..', 'ready', it.id);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of it.media) { const out = path.join(dir, path.basename(f)); if (!fs.existsSync(out) && fs.existsSync(f)) fs.copyFileSync(f, out); }
    fs.writeFileSync(path.join(dir, 'caption.txt'), this.text(it), 'utf8');
    return dir;
  }

  publicList() { return this.list.slice(-120).map((x) => ({ ...x, media: x.media.map((f) => ({ path: f, video: isVideo(f), url: `file:///${f.replace(/\\/g, '/')}` })) })); }
}

module.exports = { Social, KINDS, STATUS, MEDIA, isVideo };
