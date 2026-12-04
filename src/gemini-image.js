// صور بـ Gemini (Nano Banana): من وصف بس، أو تعديل/إعادة تصميم من صورة أو أكتر (صورة أوضة، صورة موقع...).
// الصور بتتحفظ PNG/JPG في فولدر out بتاع الموظف علشان تظهر في الشات على طول.
const fs = require('fs');
const path = require('path');
const api = require('./gemini-api');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.heic': 'image/heic', '.heif': 'image/heif' };
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
const MAX_REFS = 6;
const MAX_BYTES = 15 * 1024 * 1024;

const isImage = (p) => !!MIME[path.extname(String(p || '')).toLowerCase()];

function safeName(s) {
  return String(s || '').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'image';
}

// images: مسارات صور على الجهاز. aspect: "1:1" | "4:5" | "16:9" | "9:16" ...
async function generate({ key, model = api.MODELS.image, prompt, images = [], outDir, name = '', aspect = '' }) {
  if (!String(prompt || '').trim()) throw new Error('اكتب وصف الصورة.');
  if (!outDir) throw new Error('مفيش فولدر للصور.');
  const refs = [...new Set(images.map(String))].filter((p) => isImage(p) && fs.existsSync(p)).slice(0, MAX_REFS);
  const parts = [];
  let total = 0;
  for (const p of refs) {
    const buf = fs.readFileSync(p);
    total += buf.length;
    if (total > MAX_BYTES) break;
    parts.push({ inlineData: { mimeType: MIME[path.extname(p).toLowerCase()], data: buf.toString('base64') } });
  }
  const guide = refs.length
    ? 'Use the attached reference image(s) as the base: keep the real room geometry, openings, perspective and camera angle unless asked otherwise, and apply the requested design/edit. Photorealistic, professional interior photography quality.'
    : 'Photorealistic, professional quality.';
  parts.push({ text: `${String(prompt).trim()}\n\n${guide} Any Arabic text in the image must be spelled correctly and written right-to-left; avoid text unless asked.` });
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(aspect ? { imageConfig: { aspectRatio: String(aspect) } } : {}) },
  };
  const { json, ms } = await api.generate({ key, model, body, timeoutMs: 180000 });
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const files = [];
  for (const p of api.partsOf(json)) {
    const d = p.inlineData || p.inline_data;
    if (!d?.data || !/^image\//.test(d.mimeType || d.mime_type || '')) continue;
    const ext = EXT[d.mimeType || d.mime_type] || '.png';
    const file = path.join(outDir, `${safeName(name || 'صورة')}-${stamp}${files.length ? `-${files.length + 1}` : ''}${ext}`);
    fs.writeFileSync(file, Buffer.from(d.data, 'base64'));
    files.push(file);
  }
  const text = api.textOf(json);
  if (!files.length) {
    const why = json?.candidates?.[0]?.finishReason || json?.promptFeedback?.blockReason || '';
    throw new Error(`Gemini ما رجّعش صورة${why ? ` (${why})` : ''}${text ? `: ${text.slice(0, 200)}` : ''}`);
  }
  return { files, text, ms, refs, usage: json.usageMetadata || {}, usd: Math.max(0.04 * files.length, api.costOf('image', json.usageMetadata)) };
}

module.exports = { generate, isImage, MAX_REFS };
