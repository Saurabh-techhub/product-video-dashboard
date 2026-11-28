// Run:  node scripts/check.js   (from the backend folder)
import 'dotenv/config';
const G = process.env.GEMINI_API_KEY, A = process.env.APIFY_TOKEN;
const M = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const META = process.env.APIFY_META_ACTOR || 'apify~facebook-ads-scraper';
const line = (s) => console.log('\n=== ' + s + ' ===');

line('1. Gemini key (header style)');
for (const mode of ['header', 'query']) {
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${M}:generateContent` + (mode === 'query' ? `?key=${G}` : '');
    const r = await fetch(url, { method: 'POST',
      headers: { 'content-type': 'application/json', ...(mode === 'header' ? { 'x-goog-api-key': G } : {}) },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with the single word: OK' }] }] }) });
    const t = await r.text();
    console.log(`[${mode}] HTTP ${r.status}`, r.ok ? 'WORKS' : t.slice(0, 300));
  } catch (e) { console.log(`[${mode}] error:`, e.message); }
}

line('2. Apify token');
try {
  const r = await fetch(`https://api.apify.com/v2/users/me?token=${A}`);
  console.log('HTTP', r.status, r.ok ? 'token OK' : (await r.text()).slice(0, 200));
} catch (e) { console.log('error:', e.message); }

line('3. Meta Ad Library actor (small test, uses a few credits)');
try {
  const url = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${process.env.ADS_COUNTRY || 'IN'}&media_type=video&q=graphic%20tee&search_type=keyword_unordered`;
  const r = await fetch(`https://api.apify.com/v2/acts/${META}/run-sync-get-dataset-items?token=${A}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ startUrls: [{ url }], resultsLimit: 5 }) });
  const t = await r.text();
  console.log('HTTP', r.status);
  if (!r.ok) console.log(t.slice(0, 500));
  else {
    const d = JSON.parse(t);
    console.log('items returned:', d.length);
    if (d[0]) {
      console.log('top-level keys:', Object.keys(d[0]).join(', '));
      const s = d[0].snapshot || {};
      console.log('snapshot keys:', Object.keys(s).join(', '));
      console.log('has videos array:', Array.isArray(s.videos), 'count:', (s.videos || []).length);
      console.log('first item id fields:', d[0].adArchiveID, d[0].ad_archive_id, d[0].adArchiveId);
    }
  }
} catch (e) { console.log('error:', e.message); }
console.log('\nDONE. Copy everything above and send it.');