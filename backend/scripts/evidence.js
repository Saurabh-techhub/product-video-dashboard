// Runs 5 products through a running server and writes EVIDENCE.md (counts per source + best/worst matches).
// Usage: npm run evidence            (server must be running on :8080)
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:8080';
const products = process.argv.slice(2).length ? process.argv.slice(2) : [
  'oversized graphic tee', 'protein dark chocolate', 'stainless steel water bottle', 'wireless earbuds', 'running shoes'];
let md = '# Test evidence\n\n| Product | IG matched | Meta matched | IG shortfall | Meta shortfall |\n|---|---|---|---|---|\n', detail = '';
for (const p of products) {
  const { id } = await (await fetch(`${BASE}/api/search`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: p }) })).json();
  let d; do { await new Promise(r => setTimeout(r, 5000)); d = await (await fetch(`${BASE}/api/search/${id}`)).json(); } while (!['done', 'error'].includes(d.search.status));
  const s = d.search.summary || {};
  md += `| ${p} | ${s.instagram?.matched ?? 0} | ${s.meta?.matched ?? 0} | ${s.instagram?.shortfall ?? '-'} | ${s.meta?.shortfall ?? '-'} |\n`;
  const vids = d.videos.filter(v => !v.seen_before).sort((a, b) => b.score - a.score);
  const fmt = (v) => `- [${v.platform} ${v.score}] ${v.url} — ${v.reason}`;
  detail += `\n## ${p}\nGood matches:\n${vids.slice(0, 3).map(fmt).join('\n')}\nBad matches:\n${vids.slice(-3).map(fmt).join('\n')}\n`;
  console.log(p, s.instagram?.matched, s.meta?.matched);
}
fs.writeFileSync('../EVIDENCE.md', md + detail); console.log('wrote EVIDENCE.md');
