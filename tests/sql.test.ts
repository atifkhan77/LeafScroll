// Runs the real migration and seed in an in-memory Postgres and attacks the row-level security.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
const BOOK = '00000000-0000-4000-8000-0000000000b1', CARD = '00000000-0000-4000-8000-0000000000c1', TAKE = '00000000-0000-4000-8000-0000000000d1';
const db = new PGlite();
await db.exec(`create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create role authenticated; create role anon; grant usage on schema auth, public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated, anon;`);
await db.exec(readFileSync('supabase/migrations/0001_init.sql', 'utf8'));
await db.exec(readFileSync('supabase/seed.sql', 'utf8'));
await db.exec(`insert into auth.users values ('${A}'), ('${B}')`);
const as = (uid: string | null, sql: string) => db.transaction(async (tx) => {
  await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}; set local test.uid = '${uid ?? ''}'`);
  return tx.query<any>(sql);
});
const denied = (uid: string | null, sql: string) => assert.rejects(as(uid, sql), /row-level security|violates/);

test('schema, policies and votes', async () => {
  assert.equal((await as(null, 'select count(*)::int n from idea_cards')).rows[0].n, 32);
  assert.equal((await as(null, 'select count(*)::int n from profiles')).rows[0].n, 2, 'signup creates a profile');

  await as(A, `insert into books (id, fingerprint_hash, title, author, pillar) values ('${BOOK}', 'fp', 'T', 'W', 'hist')`);
  const card = (id: string) => `insert into idea_cards (id, book_id, pillar, title, core_idea) values ('${id}', '${BOOK}', 'hist', 'T', 'C')`;
  await denied(B, card(CARD)); // cannot plant cards in someone else's book
  await as(A, card(CARD));
  await denied(A, `insert into idea_cards (book_id, pillar, title, core_idea) values ('${BOOK}', 'hist', 'T', repeat('x', 501))`);
  await denied(B, `insert into books (fingerprint_hash, title, author, pillar, created_by) values ('z', 'T', 'W', 'hist', '${A}')`);
  await denied(null, `insert into books (fingerprint_hash, title, author, pillar) values ('y', 'T', 'W', 'hist')`);

  await as(A, `insert into user_tree_nodes (user_id, card_id) values ('${A}', '${CARD}')`);
  await denied(B, `insert into user_tree_nodes (user_id, card_id) values ('${A}', '${CARD}')`);
  assert.equal((await as(B, `delete from user_tree_nodes where user_id = '${A}'`)).affectedRows, 0);
  assert.equal((await as(B, `update profiles set username = 'stolen' where id = '${A}'`)).affectedRows, 0);

  await as(A, `insert into counter_takes (id, card_id, user_id, tag, body) values ('${TAKE}', '${CARD}', '${A}', 'nuance', 'b')`);
  assert.equal((await as(A, `update counter_takes set helpful_score = 99`)).affectedRows, 0);
  await denied(A, `insert into counter_takes (card_id, user_id, tag, body, helpful_score) values ('${CARD}', '${A}', 'nuance', 'b', 50)`);
  await as(B, `insert into counter_take_votes values ('${TAKE}', '${B}')`);
  await denied(B, `insert into counter_take_votes values ('${TAKE}', '${B}')`);
  assert.equal((await as(null, 'select helpful_score s from counter_takes')).rows[0].s, 1);
});
