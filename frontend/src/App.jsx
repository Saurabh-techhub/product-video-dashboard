import React, { useEffect, useRef, useState } from 'react';

const STEPS = [['fetch_page', 'Fetching page'], ['analyse', 'Analysing image'], ['search_instagram', 'Searching Instagram'],
  ['search_meta', 'Searching Meta'], ['scoring', 'Scoring'], ['done', 'Done']];
const api = async (url, opts) => {
  const r = await fetch(url, opts); const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`); return d;
};
const toB64 = (file) => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(file); });

export default function App() {
  const [input, setInput] = useState(''); const [file, setFile] = useState(null);
  const [searchId, setSearchId] = useState(null); const [data, setData] = useState(null);
  const [progress, setProgress] = useState(null); const [error, setError] = useState('');
  const [busy, setBusy] = useState(false); const [history, setHistory] = useState([]);
  const [tab, setTab] = useState('instagram'); const [sort, setSort] = useState('score');
  const [showSeen, setShowSeen] = useState(false); const [showLow, setShowLow] = useState(false);
  const [shortlist, setShortlist] = useState({}); const es = useRef(null);

  const loadHistory = () => api('/api/history').then(setHistory).catch(() => {});
  useEffect(() => { loadHistory(); }, []);

  const load = async (id) => {
    const d = await api(`/api/search/${id}`); setData(d); setSearchId(id);
    if (d.search.status === 'error') setError(d.search.error || 'Search failed');
    return d;
  };
  const listen = (id) => {
    es.current?.close(); const s = new EventSource(`/api/search/${id}/events`); es.current = s;
    s.onmessage = async (m) => {
      const ev = JSON.parse(m.data); setProgress(ev);
      if (ev.step === 'analyse' || ev.step === 'search_instagram') load(id).catch(() => {});
      if (ev.step === 'done' || ev.step === 'error') { s.close(); setBusy(false); await load(id).catch(() => {}); loadHistory(); }
    };
    s.onerror = () => { s.close(); setBusy(false); load(id).catch(() => {}); loadHistory(); };
  };
  const submit = async (e) => {
    e?.preventDefault(); setError(''); setData(null); setProgress(null);
    if (input.trim().length < 2) return setError('Type a product name or paste a product URL.');
    setBusy(true);
    try {
      const body = { input: input.trim() };
      if (file) { body.imageBase64 = await toB64(file); body.imageMime = file.type; }
      const { id } = await api('/api/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      setSearchId(id); listen(id);
    } catch (err) { setError(err.message); setBusy(false); }
  };

  const videos = data?.videos || [];
  const sum = data?.search?.summary;
  const view = (p) => videos.filter(v => v.platform === p && (showSeen || !v.seen_before) && (showLow || !v.low_match || v.seen_before))
    .sort((a, b) => sort === 'newest' ? new Date(b.posted_at || 0) - new Date(a.posted_at || 0) : b.score - a.score);
  const count = (p) => videos.filter(v => v.platform === p && !v.low_match && !v.seen_before).length;
  const exportCsv = () => {
    const rows = Object.values(shortlist); if (!rows.length) return;
    const csv = ['platform,score,url,caption', ...rows.map(v => [v.platform, v.score, v.url, JSON.stringify((v.caption || '').slice(0, 200))].join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'shortlist.csv'; a.click();
  };
  const curStep = progress?.step; const idx = STEPS.findIndex(s => s[0] === curStep);
  const prod = data?.search?.product; const attrs = prod?.attributes;

  return (
    <div className="app">
      <header><h1>Product Video Discovery</h1><span className="muted">Instagram Reels + Meta Ad Library, matched to your product</span></header>
      <form className="bar" onSubmit={submit}>
        <input value={input} onChange={e => setInput(e.target.value)} placeholder="Product name or product URL (Shopify / Amazon / brand site)" />
        <label className="file">{file ? file.name.slice(0, 18) : 'Upload image (optional)'}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => setFile(e.target.files[0] || null)} /></label>
        <button disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
      </form>
      {error && <div className="alert err"><b>Something went wrong:</b> {error}<br /><small>Try a simpler product name, a different URL, or upload the product image directly.</small></div>}
      {busy && (<div className="steps">{STEPS.slice(0, 5).map(([k, l], i) => (
        <span key={k} className={i < idx ? 'step done' : i === idx || (curStep === 'scoring' && i === 4) ? 'step on' : 'step'}>{l}</span>))}
        <div className="muted msg">{progress?.message || 'Queued…'}</div></div>)}

      <div className="layout">
        <main>
          {prod && (<section className="panel product">
            {data.search.product.image && <img src={`${data.search.product.image}`} alt="" referrerPolicy="no-referrer" />}
            <div><h2>{prod.title}</h2>
              {attrs ? (<ul className="attrs">
                {[['Type', attrs.productType], ['Colours', (attrs.colors || []).join(', ')], ['Prints', attrs.prints], ['Logos', attrs.logos],
                  ['Text', attrs.textOnProduct], ['Material', attrs.material], ['Shape', attrs.shape]].map(([k, v]) => v && <li key={k}><b>{k}:</b> {v}</li>)}
                {attrs.note && <li className="muted">{attrs.note}</li>}
                <li className="tags">{(attrs.hashtags || []).map(h => <span key={h}>#{h}</span>)}</li></ul>) : <p className="muted">Analysing…</p>}
            </div></section>)}

          {data && (<>
            <div className="tabs">
              {[['instagram', 'Instagram Reels'], ['meta', 'Meta Ad Library']].map(([k, l]) => (
                <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => setTab(k)}>{l}
                  <span className={count(k) >= 20 ? 'badge ok' : 'badge warn'}>{count(k)}/20</span></button>))}
              <span className="spacer" />
              <select value={sort} onChange={e => setSort(e.target.value)}><option value="score">Best match</option><option value="newest">Newest first</option></select>
              <label><input type="checkbox" checked={showLow} onChange={e => setShowLow(e.target.checked)} /> Low matches</label>
              <label><input type="checkbox" checked={showSeen} onChange={e => setShowSeen(e.target.checked)} /> Show previously seen</label>
              <button className="ghost" onClick={exportCsv}>Export shortlist ({Object.keys(shortlist).length})</button>
            </div>
            {sum?.[tab] && sum[tab].shortfall > 0 && data.search.status === 'done' && (
              <div className="alert warn">Only {sum[tab].matched} of {sum[tab].target} matching videos found for this source
                (fetched {sum[tab].fetched}, {sum[tab].duplicates} duplicates, {sum[tab].previouslySeen} seen before, {sum[tab].lowMatch} low match).
                {sum[tab].errors?.length > 0 && <> Errors: {sum[tab].errors.slice(0, 2).join(' | ')}</>}</div>)}
            <div className="grid">
              {view(tab).map(v => (
                <article key={v.id} className="card">
                  <a href={v.url} target="_blank" rel="noreferrer" className="thumb">
                    {v.thumb ? <img src={v.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <div className="noimg">No thumbnail</div>}
                    <span className={`plat ${v.platform}`}>{v.platform === 'instagram' ? 'Reel' : 'Meta Ad'}</span>
                    <span className={`score ${v.score >= 75 ? 'hi' : v.score >= 50 ? 'mid' : 'lo'}`}>{v.score}</span>
                  </a>
                  <div className="body"><p className="cap">{(v.caption || '—').slice(0, 140)}</p>
                    <p className="why" title={v.reason}>{v.reason}</p>
                    {v.video_url && <details><summary>Play inline</summary><video src={v.video_url} controls preload="none" playsInline /></details>}
                    <div className="row"><a href={v.url} target="_blank" rel="noreferrer">Open original</a>
                      <button className="ghost sm" onClick={() => setShortlist(s => { const n = { ...s }; n[v.uid] ? delete n[v.uid] : (n[v.uid] = v); return n; })}>
                        {shortlist[v.uid] ? '★ Saved' : '☆ Save'}</button></div></div>
                </article>))}
            </div>
            {!busy && view(tab).length === 0 && <div className="alert">No videos to show in this tab. Try enabling “Low matches” / “Show previously seen”, or search with a broader product name.</div>}
          </>)}
          {!data && !busy && !error && <div className="empty">Search a product to get 20 Instagram Reels + 20 Meta video ads, ranked by how closely they show your exact product.</div>}
        </main>
        <aside className="panel"><h3>Search history</h3>
          {history.length === 0 && <p className="muted">No searches yet.</p>}
          {history.map(h => (<button key={h.id} className={h.id === searchId ? 'hist on' : 'hist'} onClick={() => { setError(''); setProgress(null); load(h.id).catch(e => setError(e.message)); }}>
            <b>{h.input.slice(0, 40)}</b><small>{h.status} · IG {h.summary?.instagram?.matched ?? '-'} · Meta {h.summary?.meta?.matched ?? '-'}</small></button>))}
        </aside>
      </div>
    </div>
  );
}
