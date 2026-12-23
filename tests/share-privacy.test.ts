// A share link carries ideas, never what the reader wrote about them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { inflateSync } from 'fflate';

registerHooks({ resolve: (s, ctx, next) => next(s === 'react' ? 'preact/compat' : s, ctx) }); // the alias Vite applies
// The store reads these as it loads.
const stub = (k: string, v: unknown) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
stub('localStorage', { getItem: () => null, setItem() {} });
stub('document', { documentElement: { dataset: {} }, querySelector: () => null });
stub('location', { origin: 'https://leaf.test', pathname: '/', hash: '' });
const { S, plant, setGraft, nameVine } = await import('../src/store.ts');
const { makeLink, readLink } = await import('../src/share.ts');

test('a note or vine name never enters a share link', async () => {
  const [a, b] = [...S.cards.values()], book = { ...S.books.get(a.bookId)!, id: 'own-book', title: 'Own book', source: 'upload' as const };
  S.books.set(book.id, book);
  S.cards.set('own-card', { ...b, id: 'own-card', bookId: book.id, engine: 'local' });
  const NOTE = 'zqnote my private worry', VINE = 'zqvine my private link';
  for (const id of [a.id, b.id, 'own-card']) { plant(id); setGraft(id, NOTE); }
  nameVine({ a: a.id, b: 'own-card', tag: 'zqtag' }, VINE);
  assert.equal(S.nodes.get('own-card')!.graft, NOTE);
  assert.equal([...S.vines.values()][0].name, VINE);

  const { url } = await makeLink(), code = url.split('#compare=')[1];
  const raw = new TextDecoder().decode(inflateSync(Buffer.from(code, 'base64url')));
  assert.ok(raw.includes('Own book'), 'the link really was decoded');
  assert.doesNotMatch(raw, /zq|private|graft|vine/i);
  const p = JSON.parse(raw);
  assert.deepEqual(Object.keys(p).sort(), ['b', 'c', 'n', 's', 'v'], 'a new field in the link needs a privacy check');
  assert.ok(p.c.every((r: unknown[]) => r.length === 5));

  const theirs = await readLink(code);
  assert.equal(theirs.cards.length, 3);
  assert.doesNotMatch(JSON.stringify([theirs.cards, [...theirs.books.values()]]), /zq|graft/);
});
