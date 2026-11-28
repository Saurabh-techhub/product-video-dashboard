import test from 'node:test';
import assert from 'node:assert/strict';
import { heuristicScore, partition } from '../src/services/scoring.js';

const product = { title: 'Black oversized graphic tee' };
const attrs = { productType: 'tshirt', colors: ['black'] };

test('relevant caption scores higher than unrelated one', () => {
  const a = heuristicScore(product, attrs, 'Black oversized graphic tee haul');
  const b = heuristicScore(product, attrs, 'my cat sleeping on sofa');
  assert.ok(a.score > b.score); assert.equal(b.score, 0);
});
test('heuristic never exceeds 60 (cannot claim exact match without vision)', () => {
  assert.ok(heuristicScore(product, attrs, 'black oversized graphic tee tshirt').score <= 60);
});
test('partition splits on threshold', () => {
  const { kept, low } = partition([{ score: 80 }, { score: 50 }, { score: 49 }], 50);
  assert.equal(kept.length, 2); assert.equal(low.length, 1);
});
