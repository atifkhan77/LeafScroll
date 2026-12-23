import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONCEPTS } from '../src/ask-concepts.ts';
import { STOP, stem } from '../src/ingest/text.ts';
import { SEED_CARDS } from '../src/seed.ts';

const entries = Object.entries(CONCEPTS).map(([tag, s]) => ({ tag, list: s.split(' ') }));

test('every seed tag has everyday words', () => {
  const missing = [...new Set(SEED_CARDS.flatMap((c) => c.tags))].filter((t) => !Object.hasOwn(CONCEPTS, t));
  assert.deepEqual(missing, []);
});

test('tags and words are well formed, 8 to 20 words each', () => {
  for (const { tag, list } of entries) {
    assert.match(tag, /^[a-z]+([ -][a-z]+)*$/);
    assert.ok(list.length >= 8 && list.length <= 20, `${tag} has ${list.length} words`);
    for (const w of list) assert.match(w, /^[a-z]{2,}(-[a-z]+)*$/, `${tag}: "${w}"`);
  }
});

test('no stop words or words too vague to be evidence', () => {
  const vague = new Set('work working job time people person want feel feeling life start stop help problem situation run day year hard bad best better right wrong'.split(' '));
  const bad = entries.flatMap(({ tag, list }) => list.filter((w) => w.length < 3 || STOP.has(w) || STOP.has(stem(w)) || vague.has(w)).map((w) => `${tag}: ${w}`));
  assert.deepEqual(bad, []);
});

test('no word repeats within a tag after stemming', () => {
  const bad = entries.flatMap(({ tag, list }) => {
    const stems = list.map(stem);
    return list.filter((_, i) => stems.indexOf(stems[i]) !== i).map((w) => `${tag}: ${w}`);
  });
  assert.deepEqual(bad, []);
});

test('no word points at more than 5 tags', () => {
  const uses = new Map<string, string[]>();
  for (const { tag, list } of entries) for (const w of list) uses.set(stem(w), [...(uses.get(stem(w)) ?? []), tag]);
  assert.deepEqual([...uses].filter(([, tags]) => tags.length > 5), []);
});

test('the file stays small', () => {
  assert.ok(readFileSync(new URL('../src/ask-concepts.ts', import.meta.url)).length < 14_000);
});
