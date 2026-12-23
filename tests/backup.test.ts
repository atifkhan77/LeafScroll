// Backup, fixing cards and search, on the real store.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { device } from './helpers/devices.ts';
import { SEED_CARDS } from '../src/seed.ts';
import { cardId, bookId } from '../src/ids.ts';
import { findLeaves } from '../src/search.ts';
import type { Book, Card } from '../src/types.ts';

after(() => { setTimeout(() => process.exit(), 50).unref(); });
const X = SEED_CARDS[0].id, Y = SEED_CARDS.find((c) => c.bookId !== SEED_CARDS[0].bookId)!.id;
const book: Book = { id: bookId('Mine', 'Me'), title: 'Mine', author: 'Me', pillar: 'strat', fingerprint: 'f'.repeat(64), source: 'upload', status: 'ready', engine: 'local', addedAt: 5 };
const mk = (title: string): Card => ({ id: cardId(book.id, title, title + ' core'), bookId: book.id, pillar: 'strat', title, core: title + ' core', tags: ['café'], chapter: 0, order: 0, engine: 'local', quiz: { question: '_____ core', options: ['a', 'b', 'c'], answerIndex: 0 } });
const [P, Q, R] = [mk('Alpha'), mk('Beta'), mk('Gamma')];
const plain = (m: Map<string, unknown>) => JSON.parse(JSON.stringify([...m].sort()));
async function full() {
  const d = await device(null);
  d.S.books.set(book.id, { ...book });
  for (const c of [P, Q, R]) d.S.cards.set(c.id, { ...c });
  d.setPrefs({ key: 'sk-ant-SECRET', engine: 'claude', name: 'Sam' });
  d.plant(P.id); d.plant(X); d.setGraft(P.id, 'private thought'); d.nameVine({ a: P.id, b: X, tag: 't' } as any, 'joined');
  d.addTake({ id: crypto.randomUUID(), cardId: X, tag: 'nuance', body: 'mine', by: 'You', helpful: 0, at: 5, mine: true });
  d.S.takes.push({ id: crypto.randomUUID(), cardId: X, tag: 'nuance', body: 'a stranger’s', by: 'reader_9', helpful: 0, at: 5 });
  d.editCard(Q.id, 'Better', 'A better sentence.'); d.hideCard(R.id);
  return d;
}

test('a backup moves everything to an empty device, without the API key or other people’s words', async () => {
  const a = await full(), text = JSON.stringify(a.backup.makeBackup());
  assert.doesNotMatch(text, /SECRET|sk-ant|stranger/);
  const b = await device(null), r = await b.backup.restore(b.backup.parseBackup(text));
  assert.deepEqual(r, { books: 1, cards: 2, leaves: 2, notes: 1, vines: 1, takes: 1, skipped: 0 });
  const c = await device(null, b); // read back from disk
  for (const d of [b, c]) {
    assert.deepEqual(plain(d.S.nodes), plain(a.S.nodes));
    assert.deepEqual(plain(d.S.vines), plain(a.S.vines));
    assert.equal(d.S.cards.get(Q.id)!.title, 'Better');
    assert.ok(!d.S.cards.has(R.id), 'a rejected card stays away');
    assert.ok(d.S.takes.some((t) => t.body === 'mine'));
    assert.deepEqual([d.S.prefs.key, d.S.prefs.name, d.S.prefs.engine, d.S.plants], ['', 'Sam', 'claude', 2]);
  }
  assert.deepEqual(Object.values(await b.backup.restore(b.backup.parseBackup(text))), [0, 0, 0, 0, 0, 0, 0], 'restoring twice adds nothing');
});

test('restoring keeps what is already here', async () => {
  const a = await full(), b = await device(null), file = a.backup.makeBackup();
  b.plant(X); b.setGraft(X, 'newer note'); b.plant(Y); b.setPrefs({ name: 'Here' });
  b.S.nodes.set(X, { ...b.S.nodes.get(X)!, stage: 2 });
  file.leaves.find((n) => n.cardId === X)!.graft = 'older note';
  file.leaves.find((n) => n.cardId === P.id)!.stage = 1;
  await b.backup.restore(b.backup.parseBackup(JSON.stringify(file)));
  assert.equal(b.S.nodes.get(X)!.graft, 'newer note');
  assert.equal(b.S.nodes.get(X)!.stage, 2);
  assert.equal(b.S.nodes.get(P.id)!.stage, 1);
  assert.ok(b.S.nodes.has(Y));
  assert.equal(b.S.prefs.name, 'Here', 'settings in use are not replaced');
});

test('wrong, newer and damaged files are refused, and bad records are left out', async () => {
  const a = await full(), { parseBackup } = a.backup, good = a.backup.makeBackup();
  assert.throws(() => parseBackup('{"app":"leafscr'), /part of it is missing/);
  for (const x of ['null', '[]', '{}', '"x"', '{"app":"other"}']) assert.throws(() => parseBackup(x), /not a LeafScroll backup/);
  assert.throws(() => parseBackup(JSON.stringify({ ...good, version: 2 })), /newer version/);
  const bad: any = structuredClone(good);
  bad.leaves.push({ cardId: 'x', stage: 0 }, null, { cardId: Y, stage: 9 }, { cardId: Y, stage: 1, plantedAt: 1e300, nextReviewAt: 1e300, graft: 'n'.repeat(999) });
  bad.cards.push({ ...P, id: crypto.randomUUID(), pillar: 'magic' }, 7, { ...P, id: crypto.randomUUID(), bookId: crypto.randomUUID() });
  bad.vines.push({ id: crypto.randomUUID(), a: X, b: X, name: 'self' }); bad.takes = 'none'; bad.hidden = [1]; delete bad.seen;
  bad.settings = { theme: '<x>', name: 'n'.repeat(99), engine: 'x', model: 7, key: 'sk-ant-SECRET' }; bad.plants = 'many';
  const b = await device(null);
  assert.deepEqual(await b.backup.restore(b.backup.parseBackup(JSON.stringify(bad))), { books: 1, cards: 2, leaves: 3, notes: 2, vines: 1, takes: 0, skipped: 7 });
  assert.deepEqual(b.S.prefs, { theme: 'linear-violet', name: 'n'.repeat(40), engine: 'local', key: '', model: 'claude-opus-5-6' });
  const n = b.S.nodes.get(Y)!;
  assert.ok(new Date(n.plantedAt).toISOString() && new Date(n.nextReviewAt!).toISOString() && n.graft!.length === 140);
});

test('if the disk is full, nothing changes', async () => {
  const a = await full(), b = await device(null), f = b.backup.parseBackup(JSON.stringify(a.backup.makeBackup()));
  b.me.full = true;
  await assert.rejects(b.backup.restore(f));
  assert.equal(b.S.nodes.size, 0);
  assert.ok(!b.S.books.has(book.id));
});

test('a removed card stays away after a restart, and Undo brings it back', async () => {
  const a = await device(null), id = a.S.deck!.ids[1], ids = [...a.S.deck!.ids];
  a.hideCard(id);
  assert.ok(!a.S.deck!.ids.includes(id));
  assert.ok(!(await device(null, a)).S.cards.has(id));
  a.S.toastAct!.run();
  assert.deepEqual(a.S.deck!.ids, ids);
  assert.ok((await device(null, a)).S.cards.has(id));
  a.plant(id); a.hideCard(id);
  assert.ok(a.S.cards.has(id), 'a planted card is never hidden');
});

test('an edited card keeps its id, leaf and note, and survives a restart', async () => {
  const a = await full();
  a.editCard(P.id, '  New   title ', 'New idea.');
  const c = (await device(null, a)).S.cards.get(P.id)!;
  assert.deepEqual([c.title, c.core, c.edited, c.quiz], ['New title', 'New idea.', true, undefined]);
  assert.equal(a.S.nodes.get(P.id)!.graft, 'private thought');
  a.editCard(P.id, ' ', 'x'); assert.equal(a.S.cards.get(P.id)!.title, 'New title');
});

test('search finds leaves by word, note, book and subject, whatever the accents or case', async () => {
  const { S } = await full(), f = { text: '', pillar: '' as const, bookId: '', noted: false };
  const find = (p: object) => findLeaves(S.cards, S.books, S.nodes, { ...f, ...p }).map((l) => l.card.id).sort();
  assert.deepEqual(find({}), [P.id, X].sort());
  for (const p of [{ text: 'ALPHA' }, { text: 'cafe' }, { text: 'thought  priv' }, { text: 'mine alph' }, { bookId: book.id }, { noted: true }, { text: 'strategy' }]) assert.deepEqual(find(p), [P.id], JSON.stringify(p));
  assert.deepEqual(find({ text: 'beta' }), [], 'only planted cards');
  assert.deepEqual(find({ noted: true, bookId: SEED_CARDS[0].bookId }), []);
  assert.equal(find({ text: '???' }).length, 2);
});
