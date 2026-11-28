# Product Video Discovery Dashboard

Type a product name or paste a product URL (optionally upload a photo) and get **20 Instagram Reels + 20 Meta Ad Library video ads**, each scored 0-100 on how closely it shows *that exact product*.

**Live demo:** https://product-video-dashboard.onrender.com/
(Free Render plan: the first load can take 30-60 seconds if the server is asleep.)

**Demo video:** can be shown live in the interview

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
4. **Resilience and fallbacks:** Gemini calls are retried (4 tries with increasing backoff). With no vision key or on a persistent vision error (e.g. HTTP 503 or 429), a keyword-overlap score capped at 60 is used (so it can never claim an "exact" match), the reason is shown in the UI, and failed results are not cached. With no image (keyword search), videos are judged against the generated attributes.

**Why Gemini:** strong multi-image reasoning, a free tier, and one API for both analysis and scoring.

## De-duplication
- **Stable ID:** `ig:<shortCode>` / `meta:<adArchiveID>` stored per search in the `videos` table.
- **Across searches:** before scoring, any `uid` already returned in an earlier search is flagged `seen_before` and hidden by default ("Show previously seen" reveals it). Shortfalls trigger more queries, so the 20 are topped up with *new* videos.
- **Inside a search:** (1) same ID, (2) same media: hash of the video/thumbnail URL *path* (CDN host and signed query string are ignored), (3) near-duplicate copy: 3-word shingles of the caption, Jaccard ≥ 0.8 for the same page or ≥ 0.92 across pages (catches reposts and the same ad under many IDs). Captions under ~6 words are not fingerprinted, to avoid false positives.

## Security
SSRF guard (http/https only, no credentials, DNS-resolved IPs checked against private/loopback/link-local ranges, re-checked on every redirect, size and time limits) · input validation · image type allow-list · rate limit on `POST /api/search` · all secrets from env, `.env` git-ignored · structured logs (pino).

## Cost per search (estimate)
All figures are **estimates in USD**, based on the public pricing pages of each provider at the time of writing. Please verify them on the provider pages before relying on them. Real spend depends on the actor you configure, how many results each run returns, and the Gemini model you pick.

| Cost item | Assumption per search | Est. cost |
|---|---|---|
| Instagram collection (Apify hashtag scraper, pay per result, about $2.30 per 1,000 results) | up to `MAX_ROUNDS=2` runs x 40 results = up to 80 results | $0.10 - $0.20 |
| Meta Ad Library collection (Apify Facebook Ads scraper, roughly $5 - $6 per 1,000 ads) | up to 2 runs x 30 ads = up to 60 ads | $0.15 - $0.35 |
| Gemini vision (1 product analysis + 1 scoring call per batch of 6 videos) | about 10 - 15 calls, roughly 75k input and 7k output tokens in total | $0.03 - $0.15 |
| Hosting (Render free plan) | free tier | $0.00 |
| Product-page fetch, SQLite, SSE | self-hosted in the same process | $0.00 |
| **Total per fresh search** | | **about $0.30 - $0.70** |

Notes:
- **Repeat or cached searches are cheaper.** Product analysis is cached (by URL / image hash), and videos already seen are filtered before scoring, so repeat searches spend less on Gemini.
- **Observed in testing:** about $1 of the $5 free Apify credit was used across several test runs (including partial searches and a diagnostic script), which is in line with the range above.
- **Rough capacity:** $5 of provider credit is about 10 - 15 full searches; 100 searches a month is about $30 - $70 of API spend, plus hosting if you move off the free plan.
- **Ways to reduce cost:** lower `MAX_ROUNDS` and the per-run `limit`, use a cheaper Gemini Flash-Lite model, score fewer videos per search, pick a cheaper Apify actor, cache more aggressively, and move to a paid Render instance with a persistent disk only when needed.
- Failed or quota-limited Gemini calls (HTTP 429/503) do not produce scores and fall back to text-only scoring, so they do not add to token spend on that call.

## Test evidence
Data-provider and model quotas were very limited (Apify free credits, Gemini free tier), so I ran **one product** end to end on the live deployment instead of five.

| Product | Input | Instagram Reels | Meta Ad Library | Notes |
|---|---|---|---|---|
| oversized graphic tee | keyword | 7 / 20 | 20 / 20 | Gemini vision failed in the test runs (HTTP 503 "high demand" in one run, HTTP 429 "quota exceeded" in the next), so scoring used the text-only fallback (scores capped at 60). |

- **Instagram:** 19 fetched, 1 duplicate, 0 seen before, 11 low match, 7 kept. The UI showed the amber shortfall banner as designed instead of failing silently.
- **Meta Ad Library:** 20 / 20 reached.
- **Warning shown in the UI:** `Vision failed (Gemini HTTP 429: You exceeded your current quota...); used text-only fallback`.
- **Match quality:** because image scoring did not run, I am not claiming exact-product accuracy for this run. The scoring prompt, rubric and threshold are documented above, and the scoring/de-dup logic is covered by unit tests (`npm test`).

**Not tested:** product-URL input, protein dark chocolate, black cotton hoodie, stainless steel water bottle. These flows are implemented, but I could not run them because provider quotas ran out. I can run them live in a call, and can generate full 5-product evidence with `npm run evidence` once quotas or billing are available.

## Known limitations (honest list)
- Scraper field names can change; the mapping lives in `services/sources.js` only.
- Instagram/Meta CDN thumbnails may expire or block hotlinking; inline playback can fail, the "Open original" link always works.
- Scoring uses thumbnails, not full video frames; a product shown only mid-video may score low.
- The Gemini free tier is rate/quota limited. On HTTP 503 or 429 the app retries, then falls back to text-only scoring (capped at 60) and shows the reason in the UI. With a higher quota or billing enabled, full image scoring runs.
- The queue is in-process (jobs are lost on restart).
- **The live deployment runs on Render's free plan, where the SQLite file is not persistent.** Search history and de-duplication memory reset when the server restarts or redeploys. Locally and with docker-compose (volume mounted) the data persists, so the "repeat search returns new videos" behaviour is best shown locally.
- Cost: every query is an Apify run (credits are limited) and a Gemini call per 6 videos.
- Test coverage of real searches is limited to one product (see above).
- The Gemini free tier allows about 5 requests per minute per model, so Gemini calls are spaced about 13 seconds apart and a full search can take a few minutes.

## Next
TikTok toggle, ffmpeg multi-frame scoring, perceptual image hash for visual near-duplicates, BullMQ + Postgres (or a persistent disk), auth, shortlist export.