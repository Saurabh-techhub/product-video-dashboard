import { geminiJson, imgPart, hasVision } from './gemini.js';
import { safeFetch } from './safeUrl.js';
import { cfg } from '../config.js';

const tok = (s) => new Set((s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2));

// Pure keyword fallback (used when no vision key, or a vision call fails). Capped at 60 so it never claims "exact match".
export function heuristicScore(product, attrs, caption) {
  const want = new Set([...tok(product.title), ...tok(attrs.productType), ...(attrs.colors || []).flatMap(c => [...tok(c)])]);
  if (!want.size) return { score: 0, reason: 'No product terms to compare' };
  const have = tok(caption);
  let hit = 0; want.forEach(w => have.has(w) && hit++);
  const score = Math.min(60, Math.round((hit / want.size) * 100));
  return { score, reason: `Caption/ad text overlap only (${hit}/${want.size} product terms); visual check unavailable` };
}

export function partition(videos, threshold = cfg.threshold) {
  return { kept: videos.filter(v => v.score >= threshold), low: videos.filter(v => v.score < threshold) };
}

async function thumbB64(url) {
  try { const { buf, type } = await safeFetch(url, { maxBytes: 3_000_000, timeoutMs: 8000, accept: 'image/*' });
    return { b64: buf.toString('base64'), mime: type.split(';')[0] || 'image/jpeg' };
  } catch { return null; }
}

// Step 3 of the brain: score each video thumbnail against the product image (0-100) with a reason.
export async function scoreVideos(product, attrs, productImage, videos) {
  const out = [];
  for (let i = 0; i < videos.length; i += 6) {
    const batch = videos.slice(i, i + 6);
    let scored = null;
    if (hasVision()) {
      try {
        const thumbs = await Promise.all(batch.map(v => (v.thumb ? thumbB64(v.thumb) : null)));
        const parts = [{ text:
`Score how well each candidate video thumbnail shows the EXACT product (same item, colour, print/graphic, logo, shape), not just the same category.
Product: ${product.title}. Attributes: ${JSON.stringify({ type: attrs.productType, colors: attrs.colors, prints: attrs.prints, logos: attrs.logos, text: attrs.textOnProduct, material: attrs.material, shape: attrs.shape })}
${productImage ? 'The first image is the reference product photo.' : 'No reference photo: judge by attributes.'}
Scale: 90-100 same product; 70-89 very close variant; 40-69 same category, different design; 0-39 unrelated.
Return ONLY JSON array: [{"i":number,"score":0-100,"reason":"<=18 words citing visible attributes"}] for every candidate.` }];
        if (productImage) parts.push(imgPart(productImage.base64, productImage.mime));
        batch.forEach((v, k) => {
          parts.push({ text: `Candidate ${k}. Caption: ${(v.caption || '').slice(0, 200)}` });
          if (thumbs[k]) parts.push(imgPart(thumbs[k].b64, thumbs[k].mime)); else parts.push({ text: '(thumbnail unavailable)' });
        });
        const res = await geminiJson(parts, 60000);
        scored = Array.isArray(res) ? res : res.results;
      } catch { scored = null; }
    }
    batch.forEach((v, k) => {
      const m = scored?.find(x => Number(x.i) === k);
      const r = m ? { score: Math.max(0, Math.min(100, Math.round(Number(m.score) || 0))), reason: String(m.reason || '').slice(0, 200) }
        : heuristicScore(product, attrs, v.caption);
      out.push({ ...v, ...r });
    });
  }
  return out;
}
