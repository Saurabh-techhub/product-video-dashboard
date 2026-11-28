import * as cheerio from 'cheerio';
import { safeFetch } from './safeUrl.js';

export async function extractProduct(url) {
  const { buf, finalUrl } = await safeFetch(url, { accept: 'text/html' });
  const $ = cheerio.load(buf.toString('utf8'));
  const meta = (n) => $(`meta[property="${n}"],meta[name="${n}"]`).attr('content');
  let ld = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const d = JSON.parse($(el).contents().text());
      const arr = Array.isArray(d) ? d : d['@graph'] || [d];
      const prod = arr.find(x => [].concat(x['@type'] || []).includes('Product'));
      if (prod && !ld) ld = prod;
    } catch {}
  });
  const ldImg = ld && (Array.isArray(ld.image) ? ld.image[0] : ld.image);
  const title = (ld?.name || meta('og:title') || $('title').text() || '').trim().slice(0, 300);
  const description = (ld?.description || meta('og:description') || meta('description') || '').trim().slice(0, 1000);
  let image = (typeof ldImg === 'string' ? ldImg : ldImg?.url) || meta('og:image') || meta('twitter:image') || $('#landingImage').attr('src');
  if (image) image = new URL(image, finalUrl).toString();
  if (!title) throw new Error('Could not read a product title from that page (site may block bots). Try pasting the product name instead.');
  return { title, description, image, url: finalUrl };
}

export async function downloadImage(url) {
  const { buf, type } = await safeFetch(url, { maxBytes: 6_000_000, accept: 'image/*' });
  const mime = type.split(';')[0].startsWith('image/') ? type.split(';')[0] : 'image/jpeg';
  return { base64: buf.toString('base64'), mime };
}
