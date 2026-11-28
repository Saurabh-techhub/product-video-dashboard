import { geminiJson, imgPart, hasVision } from './gemini.js';

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30);
const words = (s) => (s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2);

// Step 1 of the brain: read the product image + text, return attributes and platform-specific queries.
export async function analyseProduct({ title, description, image }) {
  if (!hasVision()) return fallbackAnalysis({ title });
  const parts = [{ text:
`You analyse a product so we can find short-form videos that show this EXACT product.
Product title: ${title}
Description: ${description || 'n/a'}
Return ONLY JSON: {"productType":str,"colors":[str],"prints":str,"logos":str,"textOnProduct":str,"material":str,"shape":str,
"hashtags":[8-12 lowercase hashtags without #, from specific to broad],
"instagramQueries":[4-6 hashtag-ready keyword phrases, specific first],
"metaQueries":[4-6 short ad-library keyword phrases, specific first]}
Use "unknown" when not visible.` }];
  if (image) parts.push(imgPart(image.base64, image.mime));
  try {
    const a = await geminiJson(parts);
    return normalise(a, title);
  } catch (e) {
    const f = fallbackAnalysis({ title }); f.note = `Vision failed (${e.message}); used text-only fallback`; return f;
  }
}

function normalise(a, title) {
  const arr = (x) => (Array.isArray(x) ? x.filter(Boolean).map(String) : []);
  const fb = fallbackAnalysis({ title });
  return {
    productType: a.productType || 'unknown', colors: arr(a.colors), prints: a.prints || 'unknown',
    logos: a.logos || 'unknown', textOnProduct: a.textOnProduct || 'unknown', material: a.material || 'unknown',
    shape: a.shape || 'unknown', hashtags: arr(a.hashtags).map(h => h.replace(/^#/, '').replace(/\s+/g, '')).slice(0, 12),
    instagramQueries: arr(a.instagramQueries).length ? arr(a.instagramQueries) : fb.instagramQueries,
    metaQueries: arr(a.metaQueries).length ? arr(a.metaQueries) : fb.metaQueries,
  };
}

export function fallbackAnalysis({ title }) {
  const w = words(title).slice(0, 6);
  const full = w.join(' '), short = w.slice(0, 2).join(' ');
  return {
    productType: w.slice(-2).join(' ') || title, colors: [], prints: 'unknown', logos: 'unknown', textOnProduct: 'unknown',
    material: 'unknown', shape: 'unknown', hashtags: [slug(full), slug(short), slug(w.slice(-1).join(''))].filter(Boolean),
    instagramQueries: [full, short, w.slice(-1).join('')].filter(Boolean),
    metaQueries: [full, short].filter(Boolean), note: 'Text-only analysis (no vision key configured)',
  };
}
