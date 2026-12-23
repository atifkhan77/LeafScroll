import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, plantNode, review } from '../src/algo.ts';
import { dueIds, seasonLine, seasonOf, whenLine } from '../src/seasons.ts';
import type { TreeNode } from '../src/types.ts';

process.env.TZ = 'America/New_York'; // has clock changes: 8 March and 1 November 2026
const HOUR = DAY / 24;
const now = new Date(2026, 5, 10, 12).getTime();
const at = (nextReviewAt: number | null, cardId = 'x'): TreeNode => ({ cardId, plantedAt: 0, nextReviewAt, stage: 0 });
const tree = (...t: (number | null)[]) => new Map(t.map((x, i) => [`n${i}`, at(x, `n${i}`)]));

test('a leaf turns amber exactly when it is due, not one ms before', () => {
  assert.equal(seasonOf(undefined, now), null);
  assert.equal(seasonOf(at(now), now), 'due');
  assert.equal(seasonOf(at(now + 1), now), 'growing');
  assert.equal(seasonOf(at(null), now), 'rooted');
  assert.equal(seasonOf(at(0), now), 'due', 'time zero is a time, not "never"');
  assert.deepEqual(dueIds(tree(now + 1), now), []);
  assert.deepEqual(dueIds(tree(now), now), ['n0']);
});

test('a clock moved backwards leaves a planted idea growing', () => {
  const n = plantNode('x', now), before = now - 40 * DAY;
  assert.equal(seasonOf(n, before), 'growing');
  assert.equal(whenLine(n, before), 'Comes back in 43 days');
  assert.equal(seasonLine(new Map([['x', n]]), before), '');
});

test('3, 7, 21 days, then rooted', () => {
  let n = plantNode('x', now), t = now;
  for (const d of [3, 7, 21]) {
    assert.equal(whenLine(n, t), `Comes back in ${d} days`);
    assert.equal(seasonOf(n, t + d * DAY - 1), 'growing');
    t += d * DAY;
    assert.equal(seasonOf(n, t), 'due');
    n = review(n, true, t);
  }
  assert.equal(seasonOf(n, t + 9999 * DAY), 'rooted');
  assert.match(whenLine(n, t), /^Rooted/);
});

test('a wrong answer at any stage returns in 3 days', () => {
  for (const stage of [0, 1, 2]) {
    const n = review({ ...at(now), stage }, false, now);
    assert.equal(n.stage, 0);
    assert.equal(seasonOf(n, now), 'growing');
    assert.equal(whenLine(n, now), 'Comes back in 3 days');
  }
});

test('due leaves are listed longest-waiting first', () => {
  const nodes = tree(now - 1, now - 9 * DAY, now + 1, null, now - DAY);
  assert.deepEqual(dueIds(nodes, now), ['n1', 'n4', 'n0']);
  assert.deepEqual([...nodes.keys()], ['n0', 'n1', 'n2', 'n3', 'n4'], 'the tree is not reordered');
});

test('the header line is empty, singular, counted, then vague', () => {
  const line = (k: number) => seasonLine(tree(null, now + 1, ...Array(k).fill(now)), now);
  assert.equal(seasonLine(new Map(), now), '');
  assert.equal(line(0), '');
  assert.equal(line(1), 'One leaf has turned amber. Revisit it whenever you like.');
  assert.equal(line(2), 'Two leaves have turned amber. Revisit them whenever you like.');
  assert.match(line(5), /^Five leaves have/);
  assert.match(line(6), /^Several leaves have/);
  assert.equal(line(6), line(5000));
});

test('"tomorrow" follows the local calendar, not 24 hours', () => {
  const late = new Date(2026, 5, 10, 23, 50).getTime(), early = new Date(2026, 5, 10, 0, 5).getTime();
  assert.equal(whenLine(at(late + 5 * 60_000), late), 'Comes back later today');
  assert.equal(whenLine(at(late + 10 * 60_000), late), 'Comes back tomorrow', 'midnight belongs to the next day');
  assert.equal(whenLine(at(early + 23 * HOUR), early), 'Comes back later today');
  assert.equal(whenLine(at(early + 47 * HOUR), early), 'Comes back tomorrow');
  assert.equal(whenLine(at(new Date(2027, 0, 1, 9).getTime()), new Date(2026, 11, 31, 22).getTime()), 'Comes back tomorrow');
});

test('clock changes do not shift the day', () => {
  for (const [m, d, hours] of [[2, 8, 23], [10, 1, 25]]) {
    const start = new Date(2026, m, d).getTime(), end = new Date(2026, m, d + 1).getTime();
    assert.equal((end - start) / HOUR, hours, 'the time zone took effect');
    assert.equal(whenLine(at(end - 1), start), 'Comes back later today');
    assert.equal(whenLine(at(end), start), 'Comes back tomorrow');
    assert.equal(whenLine(at(end), start - 1), 'Comes back in 2 days');
    assert.equal(whenLine(at(end), end - 1), 'Comes back tomorrow');
  }
});

test('no line ever scolds, scores or shouts', () => {
  const bad = /streak|score|overdue|missed|\blate\b|behind|backlog|forg[oe]t|fail|wrong|should|must|only|still|!|%|badge|points|sorry|NaN|undefined|-\d/i;
  const lines = new Set<string>();
  for (let k = 0; k <= 300; k++) lines.add(seasonLine(tree(...Array(k).fill(now - k * DAY)), now));
  for (let h = -9000; h <= 9000; h += 5) lines.add(whenLine(at(now + h * HOUR), now));
  lines.add(whenLine(at(null), now));
  for (const l of lines) assert.doesNotMatch(l, bad);
  assert.ok(![...lines].some((l) => /amber/.test(l) && /\d/.test(l)), 'the header never shows a digit');
});
