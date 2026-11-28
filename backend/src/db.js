import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { cfg } from './config.js';

fs.mkdirSync(path.dirname(cfg.dbPath), { recursive: true });
export const db = new DatabaseSync(cfg.dbPath);
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS searches(
  id TEXT PRIMARY KEY, input TEXT, kind TEXT, status TEXT, product TEXT, progress TEXT,
  summary TEXT, error TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS videos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, search_id TEXT, uid TEXT, platform TEXT, url TEXT,
  video_url TEXT, thumb TEXT, caption TEXT, posted_at TEXT, score INTEGER, reason TEXT,
  low_match INTEGER DEFAULT 0, seen_before INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_videos_uid ON videos(uid);
CREATE INDEX IF NOT EXISTS idx_videos_search ON videos(search_id);
CREATE TABLE IF NOT EXISTS cache(key TEXT PRIMARY KEY, value TEXT, created_at INTEGER);
`);

const j = (v) => (v == null ? null : JSON.stringify(v));
const p = (v) => (v ? JSON.parse(v) : null);

export const store = {
  createSearch(s) {
    db.prepare('INSERT INTO searches(id,input,kind,status,created_at) VALUES(?,?,?,?,?)')
      .run(s.id, s.input, s.kind, 'queued', Date.now());
  },
  update(id, patch) {
    const map = { status: v => v, product: j, progress: j, summary: j, error: v => v };
    for (const [k, v] of Object.entries(patch))
      db.prepare(`UPDATE searches SET ${k}=? WHERE id=?`).run(map[k](v), id);
  },
  get(id) {
    const r = db.prepare('SELECT * FROM searches WHERE id=?').get(id);
    return r && { ...r, product: p(r.product), progress: p(r.progress), summary: p(r.summary) };
  },
  history(limit = 50) {
    return db.prepare('SELECT id,input,kind,status,summary,created_at FROM searches ORDER BY created_at DESC LIMIT ?')
      .all(limit).map(r => ({ ...r, summary: p(r.summary) }));
  },
  seenBefore(uid, searchId) {
    return !!db.prepare('SELECT 1 FROM videos WHERE uid=? AND search_id!=? LIMIT 1').get(uid, searchId);
  },
  saveVideos(searchId, rows) {
    const st = db.prepare(`INSERT INTO videos(search_id,uid,platform,url,video_url,thumb,caption,posted_at,score,reason,low_match,seen_before)
      VALUES(@search_id,@uid,@platform,@url,@video_url,@thumb,@caption,@posted_at,@score,@reason,@low_match,@seen_before)`);
    db.exec('BEGIN');
    try { rows.forEach(r => st.run({ ...r, search_id: searchId })); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
  videos(searchId) {
    return db.prepare('SELECT * FROM videos WHERE search_id=? ORDER BY score DESC').all(searchId);
  },
  cacheGet(key) { const r = db.prepare('SELECT value FROM cache WHERE key=?').get(key); return r && p(r.value); },
  cacheSet(key, v) { db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?,?)').run(key, j(v), Date.now()); },
};
