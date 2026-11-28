import 'dotenv/config';
const n = (v, d) => (v === undefined || v === '' ? d : Number(v));
export const cfg = {
  port: n(process.env.PORT, 8080),
  dbPath: process.env.DB_PATH || './data/app.db',
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  apifyToken: process.env.APIFY_TOKEN || '',
  igActor: process.env.APIFY_IG_ACTOR || 'apify~instagram-hashtag-scraper',
  metaActor: process.env.APIFY_META_ACTOR || 'apify~facebook-ads-scraper',
  adsCountry: process.env.ADS_COUNTRY || 'IN',
  target: n(process.env.TARGET_PER_SOURCE, 20),
  threshold: n(process.env.MATCH_THRESHOLD, 50),
  maxRounds: n(process.env.MAX_ROUNDS, 4),
  concurrency: n(process.env.QUEUE_CONCURRENCY, 2),
};
