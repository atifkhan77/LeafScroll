// The questions in ask-blind.ts were written from the cards alone, and the matcher was tuned without reading them.
// Only totals are printed, so it can stay that way. Look at the misses once and this stops measuring anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEV, NO } from './ask-blind.ts';
import { askTree } from '../src/ask.ts';
import { plantNode } from '../src/algo.ts';
import { SEED_CARDS } from '../src/seed.ts';

test('askTree on blind questions', () => {
  const cards = new Map(SEED_CARDS.map((c) => [c.id, c])), nodes = new Map(SEED_CARDS.map((c) => [c.id, plantNode(c.id, 0)]));
  let hits = 0, shown = 0, wrong = 0;
  for (const [q, ok] of DEV) {
    const got = askTree(q, cards, nodes).map((m) => m.card.title);
    shown += got.length; wrong += got.filter((t) => !ok.includes(t)).length;
    if (got.some((t) => ok.includes(t))) hits++;
  }
  const spoke = NO.filter((q) => askTree(q, cards, nodes).length).length;
  console.log(`blind: hits ${hits}/${DEV.length}, cards off the label ${wrong}/${shown}, spoke when it should not ${spoke}/${NO.length}`);
  assert.ok(spoke / NO.length <= 0.05, 'answers questions it should refuse');
  assert.ok(wrong / shown <= 0.25, 'shows too many unrelated cards');
  assert.ok(hits / DEV.length >= 0.45, 'finds too few');
});
