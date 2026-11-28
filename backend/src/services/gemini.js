import { cfg } from '../config.js';
import { retry, sleep, withTimeout } from './util.js';

export const hasVision = () => !!cfg.geminiKey;

// Free tier allows ~5 requests/minute, so space calls out (one at a time, ~13 s apart).
const MIN_GAP_MS = 13000;
let lastCall = 0;
let chain = Promise.resolve();
function schedule(fn) {
  const run = chain.then(async () => {
    const wait = Math.max(0, lastCall + MIN_GAP_MS - Date.now());
    if (wait) await sleep(wait);
    lastCall = Date.now();
    return fn();
  });
  chain = run.catch(() => {});
  return run;
}

export async function geminiJson(parts, ms = 45000) {
  return retry(() => schedule(() => withTimeout(async (signal) => {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:generateContent`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.geminiKey },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } }),
    });
    if (!r.ok) throw new Error(`Gemini HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json();
    const txt = d.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
    return JSON.parse(txt.replace(/^```json|```$/g, '').trim());
  }, ms, 'gemini')), { tries: 4, delay: 4000 });
}
export const imgPart = (b64, mime) => ({ inline_data: { mime_type: mime, data: b64 } });