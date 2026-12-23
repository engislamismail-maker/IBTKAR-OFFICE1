// فهم الكلام بـ Gemini Flash: الصوت (webm من المايك أو ogg من تليجرام) بيتبعت inline،
// والموديل بيكتبه نضيف بعلامات ترقيم ومن غير تهتهة، من غير ما يألف أي حاجة.
const api = require('./gemini-api');

const VOCAB = 'ابتكار، بوسي، كيرو، مهرة، كريم، سارة، محمود، أوتوكاد، سكتش أب، شوب دروينج، مقايسة، حصر كميات، جيبسون بورد، بيت نور، محارة، نقاشة، سيراميك، بورسلين، رخام كرارة، ألوميتال، شاترز، تكييف كونسيلد، مطبخ، دريسنج، ريسبشن، ماستر، حمام، بلان، كاد، موديلينج، AutoCAD, SketchUp, BOQ, 3D, render, layout, DWG, SKP, PDF';

function instruction(vocab = VOCAB) {
  return [
    'You are a precise speech-to-text transcriber for Eng. Islam, owner of "Ibtkar" (ابتكار), an Egyptian interior design and finishing company.',
    'Transcribe the attached audio exactly as spoken, in Egyptian Arabic (عامية مصرية) written in Arabic script. Keep English technical words in English letters when spoken in English (AutoCAD, SketchUp, BOQ, 3D, render, layout, DWG, SKP, PDF).',
    `Vocabulary you must spell exactly like this when you hear it: ${vocab}`,
    'Cleanup rules:',
    '- Add natural punctuation (، . ؟ !) and split into sentences.',
    '- Remove filler sounds and stutters (اه، امم، يعني يعني، repeated words from hesitation, false starts) but keep every real word and meaning.',
    '- Never add, guess, summarize, translate or answer anything. Never invent numbers, names or facts. Write numbers as spoken (digits are fine for measurements and prices).',
    '- If a word is unclear, write your best phonetic guess; do not drop the sentence.',
    '- If there is no speech at all, return an empty string.',
    'Output ONLY the final transcript text, nothing else (no quotes, no labels, no notes).',
  ].join('\n');
}

async function transcribe(buf, { key, model = api.MODELS.stt, mime = 'audio/webm', vocab, retry = true } = {}) {
  const type = String(mime || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
  const body = {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: type, data: Buffer.from(buf).toString('base64') } }, { text: 'Transcribe this voice note.' }] }],
    systemInstruction: { parts: [{ text: instruction(vocab) }] },
    generationConfig: { temperature: 0, maxOutputTokens: 4096 },
  };
  const { json, ms } = await api.generate({ key, model, body, timeoutMs: 25000, noFallback: true, retryWaits: retry ? [1000] : [] });
  const text = api.textOf(json).replace(/^["'«]+|["'»]+$/g, '').trim();
  return { text, ms, usage: json.usageMetadata || {}, usd: api.costOf('stt', json.usageMetadata) };
}

module.exports = { transcribe, instruction, VOCAB };
