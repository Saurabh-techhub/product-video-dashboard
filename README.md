# Product Video Discovery Dashboard

Type a product name or paste a product URL (optionally upload a photo) and get **20 Instagram Reels + 20 Meta Ad Library video ads**, each scored 0-100 on how closely it shows *that exact product*.

**Live demo:** https://product-video-dashboard.onrender.com/
(Free Render plan: the first load can take 30-60 seconds if the server is asleep.)
**Demo video:** DEMO_VIDEO_LINK_HERE

**Stack:** Node.js (Express) · React (Vite) · SQLite · Gemini vision · Apify collectors · SSE for live progress · Docker.

## Run locally
```bash
cp backend/.env.example backend/.env      # fill GEMINI_API_KEY and APIFY_TOKEN
cd backend && npm install && npm run dev   # API on :8080
cd frontend && npm install && npm run dev  # UI on :5173 (proxies /api)
```
One command (Docker): `docker compose up --build`, then open http://localhost:8080

Tests: `cd backend && npm test` (de-dup, scoring, SSRF).
Evidence script: `npm run evidence` (server running) writes `EVIDENCE.md`.

Environment variables are listed in `backend/.env.example`. No secrets are committed; `.env` is git-ignored.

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
| Instagram Reels | Apify hashtag scraper (`APIFY_IG_ACTOR`) with brain-generated hashtags | Instagram has no public search API; the Graph API hashtag search is limited to your own business account and 30 hashtags a week. |
| Meta Ad Library | Apify Facebook Ads scraper (`APIFY_META_ACTOR`) on Ad Library URLs with `media_type=video` | The official Ad Library API only returns political/issue ads (and EU-wide ads); commercial ads in India are not available through it. |

**Rate limits / blocks / login walls:** each actor call has a 150 s timeout. HTTP 429 (rate limit) and 402 (credits exhausted) are surfaced as readable errors. Failures are handled per query and per source (`Promise.allSettled`), so one broken source never fails the whole search. Items without a video URL or ID are dropped.

**Shortfall handling:** if a source has fewer than 20 matched videos after a query, the pipeline moves to the next, broader query (specific phrase → shorter phrase → single noun → hashtags), up to `MAX_ROUNDS`. If it still falls short, the UI shows an amber banner with fetched / duplicate / seen-before / low-match counts and the errors. It never fails silently.

**TikTok:** not built (optional bonus). It would be a third collector behind its own env/UI toggle so it can never block the two required sources.

## Image brain
1. **Analyse** the product photo + title with Gemini (multimodal, JSON output). The model is set with `GEMINI_MODEL` (currently `gemini-3.8-flash`; Google retired `gemini-2.5-flash` for new users, so the name is configurable, not hard-coded). It extracts type, colours, prints, logos, text, material and shape, and generates ranked Instagram hashtags and Meta keyword queries (specific → broad). Results are cached by page URL / image hash.
2. **Score** every candidate: thumbnail(s) + caption are sent in batches of 6 alongside the reference photo. The model returns `{score 0-100, reason}` using a fixed rubric (90+ same product, 70-89 very close variant, 40-69 same category but different design, <40 unrelated). The reason is shown on each card.
3. **Threshold:** `MATCH_THRESHOLD=50`. Below it, a video is stored as *low match* and hidden unless "Low matches" is ticked; it does not count toward the 20.
4. **Fallbacks:** with no vision key or on a vision error, a keyword-overlap score capped at 60 is used (so it can never claim an "exact" match) and the card says so. With no image (keyword search), videos are judged against the generated attributes.

**Why Gemini:** strong multi-image reasoning, a free tier, and one API for both analysis and scoring.

## De-duplication
- **Stable ID:** `ig:<shortCode>` / `meta:<adArchiveID>` stored per search in the `videos` table.
- **Across searches:** before scoring, any `uid` already returned in an earlier search is flagged `seen_before` and hidden by default ("Show previously seen" reveals it). Shortfalls trigger more queries, so the 20 are topped up with *new* videos.
- **Inside a search:** (1) same ID, (2) same media: hash of the video/thumbnail URL *path* (CDN host and signed query string are ignored), (3) near-duplicate copy: 3-word shingles of the caption, Jaccard ≥ 0.8 for the same page or ≥ 0.92 across pages (catches reposts and the same ad under many IDs). Captions under ~6 words are not fingerprinted, to avoid false positives.

## Security
SSRF guard (http/https only, no credentials, DNS-resolved IPs checked against private/loopback/link-local ranges, re-checked on every redirect, size and time limits) · input validation · image type allow-list · rate limit on `POST /api/search` · all secrets from env, `.env` git-ignored · structured logs (pino).

## Test evidence
Data-provider credits (Apify free tier, $5) were very limited, so I ran **one full end-to-end test** on the live deployment instead of five.

| Product | Input | Instagram Reels | Meta Ad Library | Brain detected |
|---|---|---|---|---|
| oversized graphic tee | keyword | __ / 20 | __ / 20 | (colours / prints from the product box) |

- **Good match:** (score + reason from a card)
- **Weaker match:** (score + reason from a card)
- **Warnings shown in the UI:** (none / paste the text)

**Not tested at scale:** product-URL input, protein dark chocolate, black cotton hoodie, stainless steel water bottle. These flows are implemented, but I could not run them because the provider credits ran out. I can run them live in a call, and can add the full 5-product evidence (`npm run evidence`) once credits are topped up.

## Known limitations (honest list)
- Scraper field names can change; the mapping lives in `services/sources.js` only.
- Instagram/Meta CDN thumbnails may expire or block hotlinking; inline playback can fail, the "Open original" link always works.
- Scoring uses thumbnails, not full video frames; a product shown only mid-video may score low.
- The queue is in-process (jobs are lost on restart).
- **The live deployment runs on Render's free plan, where the SQLite file is not persistent.** Search history and de-duplication memory reset when the server restarts or redeploys. Locally and with docker-compose (volume mounted) the data persists, so the "repeat search returns new videos" behaviour is best shown locally.
- Cost: every query is an Apify run (credits are limited) and a Gemini call per 6 videos.
- Test coverage of real searches is limited to one product (see above).

## Next
TikTok toggle, ffmpeg multi-frame scoring, perceptual image hash for visual near-duplicates, BullMQ + Postgres (or a persistent disk), auth, shortlist export.
