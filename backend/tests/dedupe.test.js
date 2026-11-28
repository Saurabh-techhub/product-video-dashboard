import test from 'node:test';
import assert from 'node:assert/strict';
import { SetDeduper, mediaKey, jaccard, shingles } from '../src/services/dedupe.js';

const v = (o) => ({ uid: 'x', video_url: null, thumb: null, caption: '', page: '', ...o });

test('same id is duplicate', () => {
  const d = new SetDeduper(); assert.equal(d.check(v({ uid: 'a' })), null); assert.equal(d.check(v({ uid: 'a' })), 'same-id');
});
test('same media with different CDN query string is duplicate', () => {
  const d = new SetDeduper();
  assert.equal(d.check(v({ uid: 'a', video_url: 'https://cdn1.x.com/v/abc.mp4?sig=1' })), null);
  assert.equal(d.check(v({ uid: 'b', video_url: 'https://cdn2.x.com/v/abc.mp4?sig=2' })), 'same-media');
  assert.equal(mediaKey('https://a.com/p.jpg?x=1'), mediaKey('https://b.com/p.jpg?x=2'));
});
test('re-uploaded caption is a near-duplicate, different caption is not', () => {
  const d = new SetDeduper();
  const c1 = 'Brand new oversized graphic tee drop now live shop the link in bio limited stock only today';
  const c2 = 'Brand new oversized graphic tee drop now live shop the link in bio limited stock only today!!';
  assert.equal(d.check(v({ uid: 'a', caption: c1, page: 'p' })), null);
  assert.equal(d.check(v({ uid: 'b', caption: c2, page: 'p' })), 'near-duplicate-copy');
  assert.equal(d.check(v({ uid: 'c', caption: 'Totally different review of a dark chocolate protein bar with honest taste test notes', page: 'q' })), null);
});
test('short captions are not fingerprinted', () => { assert.equal(shingles('nice tee'), null); });
test('jaccard bounds', () => { assert.equal(jaccard(new Set(['a']), new Set(['a'])), 1); assert.equal(jaccard(new Set(['a']), new Set(['b'])), 0); });
