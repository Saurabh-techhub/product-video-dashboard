import crypto from 'node:crypto';

export const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);

// Stable key for a media URL: drop host + query string (CDN signatures change per request).
export function mediaKey(u) {
  if (!u) return null;
  try { const x = new URL(u); return hash(x.pathname); } catch { return hash(u); }
}

export function shingles(text, n = 3) {
  const w = (text || '').toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (w.length < n + 3) return null; // too short to fingerprint reliably
  const s = new Set();
  for (let i = 0; i <= w.length - n; i++) s.add(w.slice(i, i + n).join(' '));
  return s;
}
export function jaccard(a, b) {
  let inter = 0; a.forEach(x => b.has(x) && inter++);
  return inter / (a.size + b.size - inter || 1);
}

// Tracks what's already in the current result set. Returns reason string if duplicate, else null and registers it.
export class SetDeduper {
  constructor(threshold = 0.8) { this.uids = new Set(); this.media = new Set(); this.fps = []; this.t = threshold; }
  check(v) {
    if (this.uids.has(v.uid)) return 'same-id';
    const mk = mediaKey(v.video_url) || mediaKey(v.thumb);
    if (mk && this.media.has(mk)) return 'same-media';
    const fp = shingles(v.caption);
    if (fp && this.fps.some(o => o.page === (v.page || '') && jaccard(o.fp, fp) >= this.t)) return 'near-duplicate-copy';
    if (fp && this.fps.some(o => jaccard(o.fp, fp) >= 0.92)) return 'near-duplicate-copy';
    this.uids.add(v.uid); if (mk) this.media.add(mk); if (fp) this.fps.push({ fp, page: v.page || '' });
    return null;
  }
}
