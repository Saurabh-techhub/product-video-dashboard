import { EventEmitter } from 'node:events';
import { cfg } from './config.js';
import { store } from './db.js';
import { log } from './logger.js';
import { extractProduct, downloadImage } from './services/productPage.js';
import { analyseProduct } from './services/brain.js';
import { scoreVideos, partition } from './services/scoring.js';
import { SetDeduper, hash } from './services/dedupe.js';
import { fetchInstagram, fetchMeta } from './services/sources.js';
import { retry } from './services/util.js';

export const bus = new EventEmitter();
bus.setMaxListeners(100);
const emit = (id, step, message, extra = {}) => {
  const ev = { step, message, ...extra, at: Date.now() };
  store.update(id, { progress: ev }); bus.emit(id, ev);
};

// One source: loop over progressively broader queries until TARGET matched videos are collected.
async function collect({ name, label, queries, fetcher, searchId, product, attrs, image }) {
  const dd = new SetDeduper(), kept = [], extra = [];
  const stats = { fetched: 0, duplicates: 0, previouslySeen: 0, lowMatch: 0, queriesUsed: [], errors: [] };
  for (const q of queries.slice(0, cfg.maxRounds)) {
    if (kept.length >= cfg.target) break;
    emit(searchId, `search_${name}`, `Searching ${label}: "${q}" (${kept.length}/${cfg.target} so far)`, { source: name, count: kept.length });
    let raw;
    try { raw = await retry(() => fetcher(q), { tries: 2 }); }
    catch (e) { stats.errors.push(`"${q}": ${e.message}`); log.warn({ searchId, source: name, err: e.message }, 'source query failed'); continue; }
    stats.queriesUsed.push(q); stats.fetched += raw.length;
    const fresh = [];
    for (const v of raw) {
      if (dd.check(v)) { stats.duplicates++; continue; }
      if (store.seenBefore(v.uid, searchId)) { stats.previouslySeen++; extra.push({ ...v, score: 0, reason: 'Returned in an earlier search', low_match: 0, seen_before: 1 }); continue; }
      fresh.push(v);
    }
    emit(searchId, 'scoring', `Scoring ${fresh.length} new ${label} videos against the product`, { source: name });
    const scored = await scoreVideos(product, attrs, image, fresh);
    const { kept: ok, low } = partition(scored);
    stats.lowMatch += low.length;
    kept.push(...ok.map(v => ({ ...v, low_match: 0, seen_before: 0 })));
    extra.push(...low.map(v => ({ ...v, low_match: 1, seen_before: 0 })));
  }
  stats.shortfall = Math.max(0, cfg.target - kept.length);
  return { kept, extra, stats };
}

export async function runSearch({ id, input, kind, uploaded }) {
  try {
    store.update(id, { status: 'running' });
    let product, image = uploaded || null;
    if (kind === 'url') {
      emit(id, 'fetch_page', 'Fetching product page');
      const key = 'page:' + hash(input);
      product = store.cacheGet(key);
      if (!product) { product = await extractProduct(input); store.cacheSet(key, product); }
      if (!image && product.image) { try { image = await downloadImage(product.image); } catch (e) { log.warn({ err: e.message }, 'image download failed'); } }
    } else product = { title: input, description: '', image: null };
    store.update(id, { product: { ...product, hasImage: !!image } });

    emit(id, 'analyse', image ? 'Analysing product image' : 'Analysing product text (no image available)');
    const akey = 'brain:' + hash(`${product.title}|${image ? hash(image.base64.slice(0, 5000) + image.base64.length) : 'noimg'}`);
    let attrs = store.cacheGet(akey);
   if (!attrs) { attrs = await analyseProduct({ ...product, image }); if (!attrs.note) store.cacheSet(akey, attrs); }
    store.update(id, { product: { ...product, hasImage: !!image, attributes: attrs } });

    const igQ = [...attrs.instagramQueries, ...attrs.hashtags];
    const metaQ = [...attrs.metaQueries, product.title];
    const ctx = { searchId: id, product, attrs, image };
    const [ig, meta] = await Promise.allSettled([
      collect({ ...ctx, name: 'instagram', label: 'Instagram Reels', queries: [...new Set(igQ)], fetcher: fetchInstagram }),
      collect({ ...ctx, name: 'meta', label: 'Meta Ad Library', queries: [...new Set(metaQ)], fetcher: fetchMeta }),
    ]);
    const summary = {};
    const rows = [];
    for (const [name, r] of [['instagram', ig], ['meta', meta]]) {
      if (r.status === 'fulfilled') {
        rows.push(...r.value.kept, ...r.value.extra);
        summary[name] = { matched: r.value.kept.length, target: cfg.target, ...r.value.stats };
      } else summary[name] = { matched: 0, target: cfg.target, shortfall: cfg.target, errors: [r.reason?.message], fetched: 0 };
    }
    store.saveVideos(id, rows.map(v => ({ uid: v.uid, platform: v.platform, url: v.url, video_url: v.video_url, thumb: v.thumb,
      caption: v.caption, posted_at: v.posted_at, score: v.score, reason: v.reason, low_match: v.low_match, seen_before: v.seen_before })));
    store.update(id, { summary, status: 'done' });
    emit(id, 'done', 'Search complete', { summary });
  } catch (e) {
    log.error({ id, err: e.message }, 'search failed');
    store.update(id, { status: 'error', error: e.message });
    emit(id, 'error', e.message);
  }
}
