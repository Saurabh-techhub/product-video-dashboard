import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cfg } from './config.js';
import { log } from './logger.js';
import { store } from './db.js';
import { Queue } from './queue.js';
import { runSearch, bus } from './pipeline.js';
import { assertSafeUrl } from './services/safeUrl.js';

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '9mb' }));
app.use((req, _res, next) => { log.info({ m: req.method, u: req.url }, 'req'); next(); });
const queue = new Queue(cfg.concurrency);
app.use('/api/search', rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, skip: r => r.method === 'GET' }));

app.get('/api/health', (_q, r) => r.json({ ok: true, vision: !!cfg.geminiKey, collector: !!cfg.apifyToken }));

app.post('/api/search', async (req, res) => {
  try {
    const { imageBase64, imageMime } = req.body || {};
    const input = String(req.body?.input || '').trim();
    if (input.length < 2 || input.length > 2000) return res.status(400).json({ error: 'Enter a product name (2+ chars) or a product URL.' });
    const kind = /^https?:\/\//i.test(input) ? 'url' : 'keyword';
    if (kind === 'url') { try { await assertSafeUrl(input); } catch (e) { return res.status(400).json({ error: `Unsafe or invalid URL: ${e.message}` }); } }
    let uploaded = null;
    if (imageBase64) {
      if (!/^image\/(png|jpe?g|webp)$/.test(imageMime || '')) return res.status(400).json({ error: 'Image must be PNG, JPEG or WebP.' });
      uploaded = { base64: String(imageBase64).replace(/^data:[^,]+,/, ''), mime: imageMime };
    }
    const id = crypto.randomUUID();
    store.createSearch({ id, input, kind });
    queue.add(() => runSearch({ id, input, kind, uploaded }));
    res.status(202).json({ id });
  } catch (e) { log.error(e); res.status(500).json({ error: 'Internal error' }); }
});

app.get('/api/search/:id', (req, res) => {
  const s = store.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Search not found' });
  res.json({ search: s, videos: store.videos(s.id) });
});

app.get('/api/search/:id/events', (req, res) => {
  const s = store.get(req.params.id);
  if (!s) return res.status(404).end();
  res.set({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  res.flushHeaders();
  const send = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
  if (s.progress) send(s.progress);
  if (s.status === 'done' || s.status === 'error') { send({ step: s.status, message: s.error || 'Search complete', summary: s.summary }); return res.end(); }
  const h = (ev) => { send(ev); if (ev.step === 'done' || ev.step === 'error') { bus.off(s.id, h); res.end(); } };
  bus.on(s.id, h);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => { clearInterval(ping); bus.off(s.id, h); });
});

app.get('/api/history', (_q, r) => r.json(store.history()));

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
if (fs.existsSync(pub)) { app.use(express.static(pub)); app.get('*', (_q, r) => r.sendFile(path.join(pub, 'index.html'))); }

app.use((err, _req, res, _next) => { log.error(err); res.status(err.status || 500).json({ error: err.status ? err.message : 'Internal error' }); });
app.listen(cfg.port, () => log.info(`API on :${cfg.port}`));
