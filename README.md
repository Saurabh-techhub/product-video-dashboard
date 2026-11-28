# Product Video Discovery Dashboard

Type a product name or paste a product URL (optionally upload a photo) and get **20 Instagram Reels + 20 Meta Ad Library video ads**, each scored 0-100 on how closely it shows *that exact product*.

**Stack:** Node.js (Express) · React (Vite) · SQLite · Gemini vision · Apify collectors · SSE for live progress.

## Run locally
```bash
cp backend/.env.example backend/.env      # fill GEMINI_API_KEY and APIFY_TOKEN
cd backend && npm install && npm run dev   # API on :8080
cd frontend && npm install && npm run dev  # UI on :5173 (proxies /api)
```
One command (Docker): `docker compose up --build` then open http://localhost:8080
Tests: `cd backend && npm test` (de-dup, scoring, SSRF).  Evidence: `npm run evidence` (server running) writes `EVIDENCE.md`.

## Architecture
```
React ──POST /api/search──▶ Express ──▶ in-process job queue (bounded concurrency)
  ▲  SSE /events                           │
  │                                        ▼
  │      input ─▶ (URL? SSRF-safe fetch ─▶ title/desc/image) ─▶ Image brain (attributes + queries)  [cached]
  │                                        │
  │                      ┌─────────────────┴──────────────────┐   (parallel, allSettled)
  │                      ▼                                    ▼
  │            Instagram collector                    Meta Ad Library collector
  │            query loop: fetch → in-set de-dup → history filter → vision score → threshold
  │                      └─────────────────┬──────────────────┘
  └──────────── SQLite (searches, videos, cache) ◀───────────┘
```
Layout: `src/server.js` (API) · `pipeline.js` (orchestration) · `services/` (`safeUrl`, `productPage`, `brain`, `scoring`, `dedupe`, `sources`, `gemini`) · `db.js` · `queue.js`.

## Video sourcing (per source)
| Source | Method | Why |
|---|---|---|
| Instagram Reels | Apify hashtag scraper (`APIFY_IG_ACTOR`) with brain-generated hashtags | Instagram has no public search API; Graph API hashtag search is limited to your own business account/30 hashtags a week. |
| Meta Ad Library | Apify Facebook Ads scraper (`APIFY_META_ACTOR`) on Ad Library URLs with `media_type=video` | The official Ad Library API only returns political/issue ads (and EU-wide ads); commercial ads in India are not available through it. |

**Rate limits / blocks / login walls:** each actor call has a 150 s timeout and 2 retries with backoff; 429 (rate limit) and 402 (credits) are surfaced as readable errors; failures are per query and per source (`Promise.allSettled`), so one broken source never fails the search. Items without a video URL or ID are dropped.
**Shortfall handling:** if a source has < 20 matched videos after a query, the pipeline moves to the next, broader query (specific phrase → shorter phrase → single noun → hashtags), up to `MAX_ROUNDS`. If it still falls short, the UI shows an amber banner with fetched / duplicate / seen-before / low-match counts and the errors. It never fails silently.
TikTok: not built (optional); it would be a third collector behind an env/UI toggle.

## Image brain
1. **Analyse** product photo + title with Gemini (`gemini-2.5-flash`, free tier, multimodal, JSON output): type, colours, prints, logos, text, material, shape → plus ranked Instagram hashtags and Meta keyword queries (specific → broad). Cached by page URL / image hash.
2. **Score** every candidate: thumbnail(s) + caption sent in batches of 6 alongside the reference photo; model returns `{score 0-100, reason}` using a fixed rubric (90+ same product, 70-89 very close variant, 40-69 same category different design, <40 unrelated). The reason is shown on each card.
3. **Threshold:** `MATCH_THRESHOLD=50`. Below it, a video is stored as *low match* and hidden unless "Low matches" is ticked; it does not count toward the 20.
4. **Fallbacks:** no vision key / vision error → keyword-overlap score capped at 60 (so it can never claim an "exact" match) and the card says so. No image (keyword search) → judged against the generated attributes.
Why Gemini: strong multi-image reasoning, free tier, one API for both analysis and scoring.

## De-duplication
- **Stable ID:** `ig:<shortCode>` / `meta:<adArchiveID>` stored per search in `videos`.
- **Across searches:** before scoring, any `uid` already in an earlier search is flagged `seen_before` and hidden by default ("Show previously seen" reveals it). Shortfalls trigger more queries, so the 20 are topped up with *new* videos.
- **Inside a search:** (1) same ID, (2) same media: hash of the video/thumbnail URL *path* (CDN host and signed query string are ignored), (3) near-duplicate copy: 3-word shingles of the caption, Jaccard ≥ 0.8 for the same page or ≥ 0.92 across pages (catches reposts and the same ad under many IDs). Captions under ~6 words aren't fingerprinted to avoid false positives.

## Security
SSRF guard (http/https only, no credentials, DNS-resolved IPs checked against private/loopback/link-local ranges, re-checked on every redirect, size and time limits) · input validation · image type allow-list · rate limit on `POST /api/search` · all secrets from env, `.env` git-ignored · structured logs (pino).

## Test evidence
Run `npm run evidence` against your deployment and paste `EVIDENCE.md` here (5 products: counts per source + good/bad matches).

## Known limitations (honest list)
- Scraper field names can change; mapping lives in `services/sources.js` only.
- Instagram/Meta CDN thumbnails may expire or block hotlinking; inline playback can fail, the "Open original" link always works.
- Scoring uses thumbnails, not full video frames; a product shown only mid-video may score low.
- Queue is in-process (jobs lost on restart); SQLite on free hosting may be ephemeral. Production: Redis/BullMQ + Postgres.
- Cost: every query is an Apify run (free credits are limited) and a Gemini call per 6 videos.

## Next
TikTok toggle, ffmpeg multi-frame scoring, perceptual image hash for visual near-duplicates, BullMQ + Postgres, auth.
