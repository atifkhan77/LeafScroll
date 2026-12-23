// Runs all migrations and the seed in an in-memory Postgres and attacks the private tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', V = '00000000-0000-4000-8000-0000000000e1';
const db = new PGlite();
await db.exec(`create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create role authenticated; create role anon; grant usage on schema auth, public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated, anon;`);
for (const f of ['migrations/0001_init.sql', 'migrations/0002_v2.sql', 'migrations/0003_uprooted.sql', 'migrations/0004_newest_removal.sql', 'seed.sql']) await db.exec(readFileSync('supabase/' + f, 'utf8'));
await db.exec(`insert into auth.users values ('${A}'), ('${B}')`);
const [C1, C2, C3] = (await db.query<any>('select id from idea_cards order by id limit 3')).rows.map((r) => r.id as string);

const as = (uid: string | null, sql: string) => db.transaction(async (tx) => {
  await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}; set local test.uid = '${uid ?? ''}'`);
  return tx.query<any>(sql);
});
const rejects = (uid: string | null, sql: string, why: RegExp) => assert.rejects(as(uid, sql), why);
const RLS = /row-level security/, ANON = /permission denied/, CHECK = /violates check/;
const note = (u: string, c: string, body: string, at = 'now()') => `insert into leaf_notes values ('${u}', '${c}', ${body}, ${at})
  on conflict (user_id, card_id) do update set body = excluded.body, updated_at = excluded.updated_at`;
const vine = (u: string, name: string, at = 'now()', a = C1, b = C2, tag = `'t'`) => `insert into vines values ('${u}', '${V}', '${a}', '${b}', ${tag}, ${name}, ${at})
  on conflict (user_id, id) do update set name = excluded.name, created_at = excluded.created_at`;
const body = async (u: string, c: string) => (await as(u, `select body from leaf_notes where card_id = '${c}'`)).rows[0]?.body;
const name = async (u: string) => (await as(u, 'select name from vines')).rows[0]?.name;
const count = async (t: string, u: string) => (await db.query<any>(`select count(*)::int n from ${t} where user_id = '${u}'`)).rows[0].n;

test('notes and vines are for their owner only', async () => {
  await as(A, note(A, C1, `'secret'`));
  await as(A, vine(A, `'secret'`));
  assert.equal(await body(A, C1), 'secret');
  assert.equal(await name(A), 'secret');
  for (const [t, col] of [['leaf_notes', 'body'], ['vines', 'name']]) {
    assert.equal((await as(B, `select * from ${t}`)).rows.length, 0);
    assert.equal((await as(B, `update ${t} set ${col} = 'x'`)).affectedRows, 0);
    assert.equal((await as(B, `delete from ${t}`)).affectedRows, 0);
    for (const q of [`select * from ${t}`, `update ${t} set ${col} = 'x'`, `delete from ${t}`]) await rejects(null, q, ANON);
    await rejects(A, `update ${t} set user_id = '${B}'`, RLS); // cannot be pushed onto someone else
  }
  await rejects(B, note(A, C1, `'x'`), RLS);
  await rejects(B, note(A, C2, `'x'`), RLS);
  await rejects(B, vine(A, `'x'`), RLS);
  await rejects(null, note(A, C2, `'x'`), ANON);
  await rejects(null, vine(A, `'x'`), ANON);
  assert.equal(await body(A, C1), 'secret');
  assert.equal(await name(A), 'secret');
});

test('two readers can name the same vine', async () => {
  await as(B, vine(B, `'mine'`));
  assert.equal(await name(A), 'secret');
  assert.equal(await name(B), 'mine');
});

test('limits hold', async () => {
  await as(A, note(A, C1, `repeat('é', 140)`));
  await rejects(A, note(A, C1, `repeat('x', 141)`), CHECK);
  await as(A, vine(A, `repeat('é', 60)`));
  await rejects(A, vine(A, `repeat('x', 61)`), CHECK);
  await rejects(A, vine(A, `'x'`, 'now()', C1, C2, `repeat('x', 101)`), CHECK);
  await rejects(A, `insert into vines values ('${A}', gen_random_uuid(), '${C1}', '${C1}', 't', 'x')`, CHECK);
  await rejects(A, note(A, V, `'x'`), /foreign key/);
});

test('an old edit never replaces a newer one, and a removal stays', async () => {
  const ago = (m: number) => `now() - interval '${m} minutes'`;
  await as(B, note(B, C3, `'first'`, ago(30)));
  await as(B, note(B, C3, `''`, ago(20)));
  await as(B, note(B, C3, `'stale'`, ago(25)));
  assert.equal(await body(B, C3), '');
  await as(B, note(B, C3, `'newer'`, ago(10)));
  assert.equal(await body(B, C3), 'newer');
  await as(B, note(B, C3, `'fast clock'`, `now() + interval '1 day'`));
  await as(B, note(B, C3, `'later'`));
  assert.equal(await body(B, C3), 'later', 'a fast clock cannot lock a note');

  await as(B, vine(B, `''`));
  await as(B, vine(B, `'stale'`, ago(5)));
  assert.equal(await name(B), '');
});

test('uprooting clears the note and its vines, for that reader only', async () => {
  for (const u of [A, B]) {
    await as(u, `insert into user_tree_nodes (user_id, card_id) values ('${u}', '${C1}')`);
    await as(u, note(u, C1, `'n'`));
    await as(u, vine(u, `'v'`));
  }
  await as(A, `delete from user_tree_nodes where card_id = '${C1}'`);
  assert.equal(await body(A, C1), '');
  assert.equal(await name(A), '');
  assert.equal(await body(B, C1), 'n');
  assert.equal(await name(B), 'v');
  await as(A, note(A, C1, `'replanted'`));
  assert.equal(await body(A, C1), 'replanted');
});

test('removed leaves are remembered, for their owner only', async () => {
  const ago = (m: number) => `now() - interval '${m} minutes'`;
  const leaf = (at: string) => as(A, `insert into user_tree_nodes (user_id, card_id, planted_at) values ('${A}', '${C3}', ${at}) on conflict (user_id, card_id) do update set planted_at = excluded.planted_at`);
  const cut = (at: string) => as(A, `insert into uprooted values ('${A}', '${C3}', ${at}) on conflict (user_id, card_id) do update set at = excluded.at`);
  const planted = async () => (await as(A, `select 1 from user_tree_nodes where user_id = '${A}' and card_id = '${C3}'`)).rows.length;
  const marks = async (u: string) => (await as(u, `select 1 from uprooted where card_id = '${C3}'`)).rows.length;
  await leaf(ago(30)); await cut(ago(20));
  assert.equal(await planted(), 0);
  assert.equal(await marks(A), 1);
  assert.equal(await marks(B), 0);
  await rejects(null, 'select * from uprooted', ANON);
  await rejects(B, `insert into uprooted values ('${A}', '${C2}')`, RLS);
  await leaf(ago(30)); assert.equal(await planted(), 0, 'a stale copy is refused');
  await leaf(ago(10)); assert.equal(await planted(), 1, 'planting again is accepted');
  assert.equal(await marks(A), 0);
  await cut(ago(20)); assert.equal(await planted(), 1, 'a late, older removal does not touch it');
  await as(A, `delete from user_tree_nodes where card_id = '${C3}'`);
  assert.equal(await marks(A), 1, 'an older app version is remembered too');
  await leaf(ago(10)); assert.equal(await planted(), 0);

  const at = async () => (await as(A, `select extract(epoch from now() - at)::int s from uprooted where card_id = '${C3}'`)).rows[0].s as number;
  await cut(ago(5)); await cut(ago(50));
  await leaf(ago(20)); assert.equal(await planted(), 0, 'an older removal arriving late does not replace a newer one');
  await cut(`now() + interval '1 day'`); assert.ok(await at() >= 0, 'a removal is never dated in the future');
  await as(A, `delete from uprooted where card_id = '${C3}'`);
  await leaf(`now() + interval '1 day'`); await cut(`now() + interval '1 day'`);
  assert.equal(await planted(), 0, 'a leaf from a device with a fast clock can still be removed');
  await leaf(`now() + interval '1 day' - interval '1 minute'`); assert.equal(await planted(), 0, 'and its stale copy is refused');
});

test('cascades leave nothing behind', async () => {
  await as(B, `insert into user_tree_nodes (user_id, card_id) values ('${B}', '${C2}')`);
  await db.exec(`delete from idea_cards where id = '${C2}'`);
  assert.equal(await count('vines', B), 0);
  await db.exec(`delete from auth.users where id = '${B}'`);
  assert.equal(await count('leaf_notes', B), 0);
  assert.equal(await count('uprooted', B), 0);
  assert.ok(await count('leaf_notes', A));
});
