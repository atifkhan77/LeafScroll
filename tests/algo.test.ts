import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDeck, DAY, plantNode, profile, review, score } from '../src/algo.ts';
import { SEED_CARDS } from '../src/seed.ts';
import type { TreeNode } from '../src/types.ts';

const cards = new Map(SEED_CARDS.map((c) => [c.id, c]));
const now = Date.UTC(2026, 11, 23);

test('recall runs 3, 7, 21 days, then the idea is rooted', () => {
  let n = plantNode('x', now);
  assert.equal(n.nextReviewAt, now + 3 * DAY);
  n = review(n, true, now); assert.equal(n.nextReviewAt, now + 7 * DAY);
  n = review(n, true, now); assert.equal(n.nextReviewAt, now + 21 * DAY);
  assert.equal(review(n, false, now).nextReviewAt, now + 3 * DAY, 'a miss starts over');
  assert.equal(review(n, true, now).nextReviewAt, null);
});

test('a new reader gets 8 different ideas across at least 6 topics', () => {
  const d = buildDeck(cards, new Map(), {}, now);
  assert.equal(new Set(d).size, 8);
  assert.ok(new Set(d.map((id) => cards.get(id)!.pillar)).size >= 6);
});

test('the deck leans toward topics missing from the tree', () => {
  const nodes = new Map(SEED_CARDS.filter((c) => c.pillar === 'psych').map((c) => [c.id, plantNode(c.id, now)]));
  const d = buildDeck(cards, nodes, {}, now);
  assert.ok(d.every((id) => cards.get(id)!.pillar !== 'psych'));
});

test('score uses the 40/30/20/10 weights', () => {
  const c = SEED_CARDS[0], n: TreeNode = { cardId: c.id, plantedAt: 0, stage: 0, nextReviewAt: now - 1 };
  const s = score(c, profile(cards, new Map()), n, now);
  assert.ok(Math.abs(s.total - (0.4 * s.gap + 0.3 * s.bridge + 0.2 * s.recall + 0.1 * s.novelty)) < 1e-9);
  assert.equal(s.recall, 1);
});

test('due ideas return, never more than three, and never first', () => {
  const nodes = new Map(SEED_CARDS.slice(0, 10).map((c) => [c.id, { ...plantNode(c.id, now - 9 * DAY) }]));
  const d = buildDeck(cards, nodes, {}, now);
  assert.equal(d.filter((id) => nodes.has(id)).length, 3);
  assert.ok(!nodes.has(d[0]));
});

test('starter cards are well formed', () => {
  assert.equal(new Set(SEED_CARDS.map((c) => c.id)).size, 32);
  for (const c of SEED_CARDS) assert.ok(c.quiz!.options.length === 3 && c.quiz!.options[c.quiz!.answerIndex] && c.core.length < 220, c.title);
});

test('a due idea without a quiz still comes back', () => {
  const c = { ...SEED_CARDS[0], quiz: undefined };
  const nodes = new Map([[c.id, plantNode(c.id, now - 4 * DAY)]]);
  assert.ok(buildDeck(new Map(cards).set(c.id, c), nodes, {}, now).includes(c.id));
});
