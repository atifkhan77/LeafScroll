// The real sync code on several devices at once, against the real database rules.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { device, pg, reader } from './helpers/devices.ts';
import { SEED_CARDS } from '../src/seed.ts';
import { vineId } from '../src/ids.ts';

after(() => { setTimeout(() => process.exit(), 50).unref(); }); // toast timers
const [X, Y, Z] = [SEED_CARDS[0], SEED_CARDS.find((c) => c.bookId !== SEED_CARDS[0].bookId)!, SEED_CARDS.at(-1)!].map((c) => c.id);
const has = (d: any, id: string) => d.S.nodes.has(id) && d.disk.nodes.has(id);
const server = async (table: string, uid: string) => (await pg.query<any>(`select * from ${table} where user_id = $1`, [uid])).rows;
const leaves = async (uid: string) => (await server('user_tree_nodes', uid)).map((r) => r.card_id).sort();

test('a leaf removed on one device goes from the other, and stays gone', async () => {
  const me = await reader(), a = await device(me);
  a.plant(X); a.plant(Y); a.setGraft(X, 'my note'); a.nameVine({ a: X, b: Y, tag: 't' } as any, 'joined'); await a.idle();
  const b = await device(me);
  assert.ok(has(b, X) && has(b, Y));
  assert.equal(b.S.nodes.get(X)!.graft, 'my note');
  assert.equal(b.S.vines.size, 1);
  a.uproot(X); await a.idle();
  assert.deepEqual(await leaves(me), [Y]);
  await b.sync();
  assert.ok(!has(b, X) && has(b, Y));
  assert.equal(b.S.vines.size + b.disk.vines.size, 0);
  for (const d of [a, b, a]) await d.sync();
  assert.deepEqual(await leaves(me), [Y]);
  assert.ok(!has(a, X) && !has(b, X));
});

test('a leaf removed offline is remembered through a restart and sent later', async () => {
  const me = await reader(), a = await device(me);
  a.plant(X); a.plant(Y); await a.idle();
  const b = await device(me);
  a.net.offline = true; a.uproot(X); await a.idle();
  assert.deepEqual(await leaves(me), [X, Y].sort());
  const again = await device(null, a);
  assert.ok(!has(again, X));
  await again.signIn(me);
  assert.deepEqual(await leaves(me), [Y]);
  assert.ok(!has(again, X), 'the server did not hand it back');
  await b.sync();
  assert.ok(!has(b, X));
});

test('a leaf removed while signed out is removed from the account at the next sign-in', async () => {
  const me = await reader(), a = await device(me);
  a.plant(X); await a.idle();
  await a.signIn(null);
  a.uproot(X); await a.idle();
  assert.deepEqual(await leaves(me), [X]);
  await a.signIn(me);
  assert.deepEqual(await leaves(me), []);
  assert.ok(!has(a, X));
});

test('planting again after a removal wins everywhere', async () => {
  const me = await reader(), a = await device(me);
  a.plant(X); a.setGraft(X, 'old'); await a.idle();
  const b = await device(me);
  a.net.offline = true;
  a.uproot(X); await new Promise((r) => setTimeout(r, 5)); a.plant(X); a.setGraft(X, 'new'); await a.idle();
  await a.sync();
  assert.deepEqual(await leaves(me), [X]);
  await b.sync();
  assert.ok(has(b, X) && has(a, X));
  assert.equal(b.S.nodes.get(X)!.graft, 'new');
  a.uproot(X); await a.idle(); await b.sync(); assert.ok(!has(b, X));
  await new Promise((r) => setTimeout(r, 5));
  b.plant(X); await b.idle(); await a.sync();
  assert.ok(has(a, X), 'planted again on the other device');
});

test('leaves from before sign-in are uploaded, and two accounts never mix', async () => {
  const me = await reader(), other = await reader(), a = await device(null);
  a.plant(Z); await a.signIn(me);
  assert.deepEqual(await leaves(me), [Z]);
  assert.deepEqual(await leaves(other), []);
});

test('a counter-take that could not be sent says so, and goes out later once', async () => {
  const me = await reader(), a = await device(me), id = crypto.randomUUID();
  const take = { id, cardId: X, tag: 'nuance', body: 'Not always.', by: 'You', helpful: 0, at: Date.now(), mine: true } as const;
  a.net.refuse = 'counter_takes';
  a.addTake({ ...take }); await a.cloud.postTake({ ...take });
  assert.match(a.S.toast, /could not be shared yet/);
  assert.equal(a.cloud.takeState(id), 'Not shared yet');
  assert.equal((await server('counter_takes', me)).length, 0);
  a.net.refuse = '';
  const again = await device(me, a);
  assert.equal(again.cloud.takeState(id), '');
  await again.sync();
  assert.deepEqual((await server('counter_takes', me)).map((t) => t.id), [id]);
});

test('a counter-take on a private book says why it stays here', async () => {
  const me = await reader(), a = await device(me), id = crypto.randomUUID(), cardId = crypto.randomUUID();
  const take = { id, cardId, tag: 'nuance', body: 'x', by: 'You', helpful: 0, at: Date.now(), mine: true } as const;
  a.addTake({ ...take }); await a.cloud.postTake({ ...take });
  assert.match(a.cloud.takeState(id), /this book is not shared/);
});

test('a restored leaf comes back on every device, with its note and vine', async () => {
  const me = await reader(), a = await device(me);
  a.plant(X); a.plant(Y); a.setGraft(X, 'kept'); a.nameVine({ a: X, b: Y, tag: 't' } as any, 'joined'); await a.idle();
  const b = await device(me), file = JSON.stringify(a.backup.makeBackup());
  a.uproot(X); await a.idle(); await b.sync();
  assert.ok(!has(b, X));
  const r = await a.backup.restore(a.backup.parseBackup(file)); await a.idle();
  assert.deepEqual(r, { books: 0, cards: 0, leaves: 1, notes: 1, vines: 1, takes: 0, skipped: 0 });
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) {
    assert.ok(has(d, X));
    assert.equal(d.S.nodes.get(X)!.graft, 'kept');
    assert.equal(d.S.vines.get(vineId(X, Y))?.name, 'joined');
  }
});

for (const how of ['signed out', 'offline, then signed out'] as const) test(`a leaf removed ${how} never reaches the next account on the same browser`, async () => {
  const [ann, bob] = [await reader(), await reader()], other = await device(bob);
  other.plant(X); other.plant(Y); other.setGraft(X, 'Bob’s note'); other.nameVine({ a: X, b: Y, tag: 't' } as any, 'Bob’s vine'); await other.idle();
  const d = await device(ann);
  d.plant(X); d.plant(Y); d.setGraft(X, 'Ann’s note'); d.nameVine({ a: X, b: Y, tag: 't' } as any, 'Ann’s vine'); await d.idle();
  if (how === 'signed out') { await d.signIn(null); d.uproot(X); }
  else { d.net.offline = true; d.uproot(X); await d.idle(); await d.signIn(null); d.net.offline = false; }
  await d.signIn(bob);
  assert.deepEqual(await leaves(bob), [X, Y].sort());
  assert.equal((await server('leaf_notes', bob)).find((r) => r.card_id === X)?.body, 'Bob’s note');
  assert.equal((await server('vines', bob))[0].name, 'Bob’s vine');
  assert.ok(has(d, X), 'and Bob sees his own leaf here');
  assert.equal(d.S.nodes.get(X)!.graft, 'Bob’s note');
  // It still reaches the account it was meant for, even after a restart.
  await d.signIn(null);
  const again = await device(null, d); await again.signIn(ann);
  assert.deepEqual(await leaves(ann), [Y]);
  assert.deepEqual(await leaves(bob), [X, Y].sort());
});

test('a note written after signing out waits for its own account', async () => {
  const [ann, bob] = [await reader(), await reader()], d = await device(ann);
  d.plant(X); await d.idle(); await d.signIn(null);
  d.setGraft(X, 'for Ann only'); await d.signIn(bob);
  assert.ok(!(await server('leaf_notes', bob)).some((r) => r.body));
  await d.signIn(null); await d.signIn(ann);
  assert.equal((await server('leaf_notes', ann))[0].body, 'for Ann only');
});

test('edits waiting from an older version: additions are sent, removals with no account are dropped', async () => {
  const me = await reader(), a = await device(me);
  a.plant(X); a.plant(Y); await a.idle();
  const b = await device(null);
  b.plant(Z); b.setGraft(Z, 'kept');
  b.box.unsynced = JSON.stringify({ leaves: { [X]: { at: Date.now(), v: null }, [Z]: { at: Date.now(), v: 'plant' } }, notes: { [Z]: { at: Date.now(), v: 'kept' } }, vines: {}, takes: {} });
  const next = await device(null, b); await next.signIn(me);
  assert.deepEqual(await leaves(me), [X, Y, Z].sort());
  assert.equal((await server('leaf_notes', me))[0].body, 'kept');
});
