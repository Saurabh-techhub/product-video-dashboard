export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
export async function withTimeout(fn, ms, label = 'op') {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fn(ac.signal); }
  catch (e) { if (ac.signal.aborted) throw new Error(`${label} timed out after ${ms}ms`); throw e; }
  finally { clearTimeout(t); }
}
export async function retry(fn, { tries = 2, delay = 1500 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; if (i < tries - 1) await sleep(delay * (i + 1)); }
  }
  throw last;
}
