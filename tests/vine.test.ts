import test from 'node:test';
import assert from 'node:assert/strict';
import { plantNode } from '../src/algo.ts';
import { vineId } from '../src/ids.ts';
import { SEED_CARDS } from '../src/seed.ts';
import { findPair, type Pair } from '../src/vine.ts';
import type { Card, Pillar, TreeNode, Vine } from '../src/types.ts';

const now = Date.UTC(2026, 11, 23);
const card = (id: string, bookId: string, tags: string, core = `alpha${id} beta${id} gamma${id} delta${id}`, pillar: Pillar = 'phil'): Card =>
  ({ id, bookId, pillar, title: id, core, tags: tags.split(','), chapter: 0, order: 0, engine: 'local' });
const deck = (...cs: Card[]) => new Map(cs.map((c) => [c.id, c]));
const plant = (cs: Iterable<string>) => new Map<string, TreeNode>([...cs].map((id) => [id, plantNode(id, now)]));
const vine = (a: string, b: string): [string, Vine] => [vineId(a, b), { id: vineId(a, b), a, b, tag: 't', name: 'n', at: now }];
const find = (cs: Card[], just?: string, vs: [string, Vine][] = []) => findPair(deck(...cs), plant(cs.map((c) => c.id)), new Map(vs), just);
const ids = (p: Pair | null) => p && [p.a, p.b].sort().join('+');

test('a pair needs two books, a shared tag, two planted leaves and no vine yet', () => {
  const a = card('a', 'A', 'habit'), b = card('b', 'B', 'habit');
  assert.deepEqual(find([a, b], 'a'), { a: 'a', b: 'b', tag: 'habit' });
  assert.equal(find([]), null);
  assert.equal(find([a, card('b', 'A', 'habit')]), null, 'same book');
  assert.equal(find([a, card('b', 'B', 'power')]), null, 'no shared tag');
  assert.equal(findPair(deck(a, b), plant(['a']), new Map()), null, 'not planted');
  assert.equal(findPair(deck(a), plant(['a', 'b']), new Map()), null, 'card is gone');
  assert.equal(find([a, b], 'a', [vine('b', 'a')]), null, 'already joined');
});

test('singular and plural match, and the tag stays readable', () => {
  for (const [x, y, tag] of [['habits', 'habit', 'habit'], ['stories', 'story', 'story'], ['feelings', 'feeling', 'feeling'], ['decision-making', 'decision making', 'decision making'], ['Company’s', 'companies', 'Company']])
    assert.equal(find([card('a', 'A', x), card('b', 'B', y)])?.tag, tag, `${x} / ${y}`);
});

test('words that say nothing are not a shared idea', () => {
  for (const t of ['people', 'certain', 'question', 'questions', 'thing', 'things', 'means', 'years', 'merely', "don't", '1900', '', 'other people'])
    assert.equal(find([card('a', 'A', t), card('b', 'B', t)]), null, t);
  for (const t of ['meaning', 'family', 'ai', 'thinking', 'human nature'])
    assert.equal(find([card('a', 'A', t), card('b', 'B', t)])?.tag, t);
  assert.equal(find([card('a', 'A', 'people,power'), card('b', 'B', 'people,power')])?.tag, 'power');
});

test('the same passage under two book ids is not a pair', () => {
  const core = 'Adding people late to a software project makes the project later than before.';
  assert.equal(find([card('a', 'A', 'team', core), card('b', 'B', 'team', core.toUpperCase())]), null);
  assert.equal(find([card('a', 'A', 'team', core), card('b', 'B', 'team', core.replace('than before', 'still'))]), null, 'lightly edited');
});

test('a re-uploaded book is recognised even when different leaves were planted', () => {
  const twin = (b: string) => ['one', 'two', 'three'].map((n) => card(b + n, b, 'team', `${n} claim about ${n} harbour ${n}ish lantern`));
  const all = deck(...twin('A'), ...twin('B'));
  assert.equal(findPair(all, plant(['Aone', 'Btwo']), new Map(), 'Aone'), null);
  all.set('c', card('c', 'C', 'team'));
  assert.equal(ids(findPair(all, plant(['Aone', 'Btwo', 'c']), new Map(), 'Aone')), 'Aone+c');
});

test('the leaf just planted comes first, with a fallback to the rest of the tree', () => {
  const cs = [card('a', 'A', 'envy'), card('b', 'B', 'envy'), card('c', 'C', 'power'), card('d', 'D', 'power'), card('e', 'E', 'power')];
  assert.match(ids(find(cs, 'c'))!, /c/, 'even though envy is rarer');
  assert.equal(ids(find(cs)), 'a+b', 'rarest without a planted leaf');
  assert.equal(ids(find([...cs, card('z', 'Z', 'lonely')], 'z')), 'a+b');
  assert.equal(ids(find(cs, 'gone')), 'a+b');
});

test('prefers rarer tags, then more tags, other pillars and leaves with fewer vines', () => {
  const p = card('p', 'P', 'power,envy');
  const rare = find([p, card('a', 'A', 'power'), card('b', 'B', 'power'), card('c', 'C', 'power'), card('d', 'D', 'envy')], 'p');
  assert.deepEqual([ids(rare), rare!.tag], ['d+p', 'envy']);
  assert.equal(ids(find([p, card('a', 'A', 'power'), card('b', 'B', 'power,envy'), card('c', 'C', 'envy')], 'p')), 'b+p');
  assert.equal(ids(find([p, card('a', 'A', 'power'), card('b', 'B', 'power', undefined, 'econ')], 'p')), 'b+p');
  assert.equal(ids(find([p, card('a', 'A', 'power'), card('b', 'B', 'power'), card('x', 'X', 'other')], 'p', [vine('a', 'x')])), 'b+p');
});

test('the answer does not depend on map order', () => {
  const cs = SEED_CARDS, back = [...cs].reverse();
  assert.deepEqual(find(cs), find(back));
  for (const c of cs) assert.deepEqual(find(cs, c.id), find(back, c.id));
});

test('seed cards: every offer is a true pair, until every true pair is named', () => {
  const by = deck(...SEED_CARDS);
  const vs = new Map<string, Vine>();
  const real = SEED_CARDS.flatMap((a, i) => SEED_CARDS.slice(i + 1).filter((b) => a.bookId !== b.bookId && a.tags.some((t) => b.tags.includes(t))));
  let p: Pair | null, n = 0;
  while ((p = findPair(by, plant(by.keys()), vs))) {
    const a = by.get(p.a)!, b = by.get(p.b)!;
    assert.notEqual(a.bookId, b.bookId);
    assert.ok(a.tags.includes(p.tag) && b.tags.includes(p.tag));
    assert.ok(!vs.has(vineId(p.a, p.b)));
    vs.set(...vine(p.a, p.b));
    assert.ok(++n <= real.length);
  }
  assert.equal(n, real.length);
});

// Typical runs take a few ms; the limit is loose so a busy machine does not fail it.
test('2,000 planted leaves stay fast', (t) => {
  const mk = (tags: (i: number) => string, book: (i: number) => string) => Array.from({ length: 2000 }, (_, i) => card('c' + i, book(i), tags(i)));
  const shapes: Record<string, Card[]> = {
    mixed: mk((i) => `power,word${(i * 7) % 900}x,word${(i * 31) % 400}x,word${(i * 13) % 1500}x`, (i) => 'B' + (i % 40)),
    'one tag everywhere': mk(() => 'power', (i) => 'B' + i),
    'one book': mk(() => 'power', () => 'B'),
    'one work, two ids': Array.from({ length: 2000 }, (_, i) => card('c' + i, 'B' + (i % 2), 'power,envy', `alpha${i >> 1} beta gamma${i >> 1} delta`)),
  };
  for (const [name, cs] of Object.entries(shapes)) {
    const by = deck(...cs), nodes = plant(by.keys());
    const vs = new Map(Array.from({ length: 600 }, (_, i) => vine('c0', 'c' + (i + 1))));
    for (const just of [undefined, 'c0', 'c1999']) {
      const runs = Array.from({ length: 7 }, () => { const s = performance.now(); findPair(by, nodes, vs, just); return performance.now() - s; });
      const first = runs[0], mid = runs.sort((a, b) => a - b)[3];
      t.diagnostic(`${name}, ${just ?? 'none'}: first ${first.toFixed(1)} ms, median ${mid.toFixed(1)} ms`);
      assert.ok(mid < 60, `${name}: ${mid} ms`);
    }
  }
});
