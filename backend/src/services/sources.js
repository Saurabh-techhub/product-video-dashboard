import { cfg } from '../config.js';
import { withTimeout } from './util.js';

async function runActor(actor, input, ms = 150000) {
  if (!cfg.apifyToken) throw new Error('APIFY_TOKEN not configured');
  return withTimeout(async (signal) => {
    const r = await fetch(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?token=${cfg.apifyToken}`, {
      method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    if (r.status === 429) throw new Error('Apify rate limited (429)');
    if (r.status === 402) throw new Error('Apify credits exhausted (402)');
    if (!r.ok) throw new Error(`Apify HTTP ${r.status}`);
    const d = await r.json();
    return Array.isArray(d) ? d : [];
  }, ms, `apify:${actor}`);
}

const tag = (q) => q.toLowerCase().replace(/[^a-z0-9]/g, '');

// Instagram Reels via hashtag scrape. Each "query" is turned into a hashtag.
export async function fetchInstagram(query, limit = 40) {
  const items = await runActor(cfg.igActor, { hashtags: [tag(query)], resultsType: 'reels', resultsLimit: limit });
  return items.filter(i => i && !i.error && (i.videoUrl || i.type === 'Video' || i.productType === 'clips')).map(i => ({
    uid: `ig:${i.shortCode || i.id}`, platform: 'instagram',
    url: i.url || (i.shortCode ? `https://www.instagram.com/reel/${i.shortCode}/` : null),
    video_url: i.videoUrl || null, thumb: i.displayUrl || i.thumbnailUrl || null,
    caption: i.caption || '', posted_at: i.timestamp || null, page: i.ownerUsername || '',
  })).filter(v => v.url && v.uid !== 'ig:undefined');
}

// Meta Ad Library (video ads only) via a scraping provider; the official API only exposes political/EU ads.
export async function fetchMeta(query, limit = 30) {
  const url = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${cfg.adsCountry}&media_type=video&q=${encodeURIComponent(query)}&search_type=keyword_unordered`;
  const items = await runActor(cfg.metaActor, { startUrls: [{ url }], resultsLimit: limit });
  const pick = (o, ...keys) => { for (const k of keys) if (o && o[k]) return o[k]; return null; };
  const findUrl = (o, re) => Object.values(o || {}).find(v => typeof v === 'string' && /^https?:/.test(v) && re.test(v)) || null;
  return items.map(i => {
    const s = i.snapshot || {};
    const vid = (s.videos || [])[0] || (s.cards || []).find(c => findUrl(c, /\.mp4/)) || {};
    const id = i.adArchiveID || i.ad_archive_id || i.adArchiveId;
    const body = s.body;
    return {
      uid: `meta:${id}`, platform: 'meta', url: id ? `https://www.facebook.com/ads/library/?id=${id}` : null,
      video_url: pick(vid, 'videoHdUrl', 'video_hd_url', 'videoSdUrl', 'video_sd_url') || findUrl(vid, /\.mp4/),
      thumb: pick(vid, 'videoPreviewImageUrl', 'video_preview_image_url', 'videoPreviewImage') || findUrl(vid, /\.(jpe?g|png|webp)/),
      caption: (typeof body === 'string' ? body : body?.text) || s.title || s.linkDescription || '',
      posted_at: i.startDateFormatted || i.startDate || null,
      page: s.pageName || s.page_name || i.pageName || '',
    };
  }).filter(v => v.url && v.video_url && v.uid !== 'meta:undefined');
}