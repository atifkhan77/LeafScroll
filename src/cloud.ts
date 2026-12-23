// Optional Supabase layer. With no env vars set it is inert and the SDK is never downloaded.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Book, Card, Pillar, Take, TreeNode, Vine } from './types.ts';
import { PILLAR_IDS } from './types.ts';
import { S, bookCards, bump, hooks, sharedLookup, toast } from './store.ts';
import * as db from './db.ts';
import type { Theirs } from './share.ts';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined, KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
let sb: SupabaseClient | null = null;
const client = async () => (sb ??= (await import('@supabase/supabase-js')).createClient(URL_!, KEY!));

const COLS = 'id, book_id, pillar, title, core_idea, mechanism, example, tags, situations, micro_quiz, chapter_index';
const toCard = (r: any, i: number): Card | null => PILLAR_IDS.includes(r.pillar) ? {
  id: r.id, bookId: r.book_id, pillar: r.pillar, title: r.title, core: r.core_idea, mechanism: r.mechanism ?? undefined, example: r.example ?? undefined,
  tags: r.tags ?? [], when: r.situations ?? undefined, quiz: r.micro_quiz ?? undefined, chapter: r.chapter_index ?? 0, order: i, engine: 'shared' } : null;
const toBook = (r: any): Book => ({ id: r.id, title: r.title, author: r.author, pillar: r.pillar as Pillar, fingerprint: r.fingerprint_hash, source: 'shared', status: 'ready', addedAt: 0, published: true });
const row = (uid: string, id: string, n: TreeNode) => ({ user_id: uid, card_id: id, planted_at: new Date(n.plantedAt).toISOString(), next_review_at: n.nextReviewAt == null ? null : new Date(n.nextReviewAt).toISOString(), recall_stage: n.stage });
const cards = (rows: any[]) => rows.map(toCard).filter((c): c is Card => !!c);

/** Which of these cards the server has. Private cards are unknown to it and must not fail a whole batch. */
async function known(ids: string[]) {
  const c = await client(), have = new Set<string>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await c.from('idea_cards').select('id').in('id', ids.slice(i, i + 150));
    if (error) throw error;
    for (const r of data) have.add(r.id);
  }
  return have;
}

async function push(uid: string, ids: string[]) {
  const c = await client(), have = [...await known(ids)];
  for (let i = 0; i < have.length; i += 150) {
    const rows = have.slice(i, i + 150).flatMap((id) => { const n = S.nodes.get(id); return n ? [row(uid, id, n)] : []; });
    if (!rows.length) continue;
    const { error } = await c.from('user_tree_nodes').upsert(rows, { onConflict: 'user_id,card_id' });
    if (error) throw error;
  }
}

// ---------- edits waiting to be sent ----------
// Every local edit waits here until the server has accepted it. While it waits, the local copy stands; otherwise the
// server's copy does. The server keeps the newest edit and remembers removals, so no device has to compare clocks.
// In localStorage because a mark must be on disk before the edit it describes can be lost. Values: null means removed.
// An edit belongs to the account signed in when it was made or, when signed out, the last one that was. Another person
// who signs in on this browser must not have their leaves removed or receive someone else's notes. Before anyone has
// signed in, edits wait under '' for the first account that does.
// Leaves: 'plant' is a new leaf, 'replant' one removed and planted again before the removal was sent.
// Counter-takes: `alone` means the server does not have the card.
interface Edits {
  leaves: Record<string, { at: number; v: 'plant' | 'replant' | null }>;
  notes: Record<string, { at: number; v: string | null }>;
  vines: Record<string, { at: number; v: Vine | null }>;
}
interface Waiting { last: string; by: Record<string, Edits>; takes: Record<string, { at: number; uid: string; alone?: boolean }> }
const BOX = 'unsynced';
let memory: string | null = null; // private mode
const readBox = (): Waiting | null => { let s = memory; try { s ??= localStorage.getItem(BOX); } catch { /* private mode */ } return s ? JSON.parse(s) : null; };
const none = (): Edits => ({ leaves: {}, notes: {}, vines: {} });
/** Older versions did not record whose edits these were. Additions go to the next account, as they did then. Removals are dropped, because they could hit the wrong one. */
function upgrade(old: Partial<Edits & Waiting>): Waiting {
  const kept = (x: Record<string, any> = {}) => Object.fromEntries(Object.entries(x).filter(([, e]) => e.v));
  const leaves = Object.fromEntries(Object.entries(kept(old.leaves)).map(([id, e]) => [id, { at: e.at, v: 'plant' as const }]));
  return { last: '', by: { '': { leaves, notes: kept(old.notes), vines: kept(old.vines) } }, takes: old.takes ?? {} };
}
const waiting = (): Waiting => { const b = readBox(); return !b ? { last: '', by: {}, takes: {} } : b.by ? b : upgrade(b); };
const editsOf = (w: Waiting, uid: string) => (w.by[uid] ??= none());
const saveBox = (w: Waiting) => { const s = JSON.stringify(w); try { localStorage.setItem(BOX, s); memory = null; } catch { memory = s; } };
const edit = (f: (w: Waiting) => void) => { const w = waiting(); f(w); saveBox(w); };

// One at a time, so an edit cannot be sent and settled between a pull's read and its write.
let chain: Promise<unknown> = Promise.resolve();
const serial = (f: () => Promise<void>) => { const p = chain.then(f); chain = p.catch(() => {}); return p; };

const iso = (t: number) => new Date(t).toISOString();
// Cutting text to length can split an emoji, and Postgres refuses the half that is left.
const clean = (s: string) => s.replace(/[\0\p{Cs}]/gu, '');

const drop = (from: Record<string, { at: number }>, sent: [string, { at: number }][]) => { for (const [id, { at }] of sent) if (from[id]?.at === at) delete from[id]; };
const settle = (uid: string, k: keyof Edits, sent: [string, { at: number }][]) => edit((now) => drop(editsOf(now, uid)[k], sent));

/** Leaves go first: removing one clears its note and vines on the server, so a note written after replanting must follow. */
async function flushLeaves() {
  const uid = cloud.user?.id;
  if (!uid) return;
  const leaves = Object.entries(editsOf(waiting(), uid).leaves);
  if (!leaves.length) return;
  const c = await client(), have = await known(leaves.map(([id]) => id)), up = leaves.filter(([id]) => have.has(id));
  const gone = up.filter(([, { v }]) => v === null), again = up.filter(([, { v }]) => v === 'replant'), grown = up.filter(([, { v }]) => v);
  const cut = [...gone, ...again];
  if (cut.length) {
    const { error } = await c.from('uprooted').upsert(cut.map(([id, { at }]) => ({ user_id: uid, card_id: id, at: iso(at) })), { onConflict: 'user_id,card_id' });
    if (error) throw error;
  }
  settle(uid, 'leaves', gone);
  if (grown.length) {
    const { error } = await c.from('uprooted').delete().eq('user_id', uid).in('card_id', grown.map(([id]) => id));
    if (error) throw error;
    await push(uid, grown.map(([id]) => id));
  }
  // The server never had the private ones. If their book is shared later, publish() sends its leaves.
  settle(uid, 'leaves', [...grown, ...leaves.filter(([id]) => !have.has(id))]);
}

async function flushTakes() {
  const uid = cloud.user?.id, own = Object.entries(waiting().takes).filter(([, t]) => t.uid === uid);
  if (!uid || !own.length) return;
  const c = await client(), takes = own.flatMap(([id]) => S.takes.find((t) => t.id === id) ?? []), have = await known([...new Set(takes.map((t) => t.cardId))]);
  edit((w) => drop(w.takes, own.filter(([id]) => !takes.some((t) => t.id === id))));
  let failed: unknown;
  for (const t of takes) {
    const at = waiting().takes[t.id]?.at;
    if (at === undefined) continue;
    if (!have.has(t.cardId)) { edit((w) => { if (w.takes[t.id]) w.takes[t.id].alone = true; }); continue; }
    // A repeat of one that did arrive is ignored.
    const { error } = await c.from('counter_takes').upsert({ id: t.id, card_id: t.cardId, user_id: uid, tag: t.tag, body: clean(t.body) }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) failed = error; else edit((w) => drop(w.takes, [[t.id, { at }]]));
  }
  bump();
  if (failed) throw failed;
}

async function flush() {
  await flushLeaves();
  const uid = cloud.user?.id;
  if (!uid) return;
  const w = editsOf(waiting(), uid), notes = Object.entries(w.notes), vines = Object.entries(w.vines);
  if (!(notes.length || vines.length)) return;
  const c = await client();
  const have = await known([...new Set([...notes.map(([id]) => id), ...vines.flatMap(([, { v }]) => (v ? [v.a, v.b] : []))])]);

  const up = notes.filter(([id]) => have.has(id));
  if (up.length) {
    const { error } = await c.from('leaf_notes').upsert(up.map(([id, { at, v }]) => ({ user_id: uid, card_id: id, body: clean(v ?? ''), updated_at: iso(at) })), { onConflict: 'user_id,card_id' });
    if (error) throw error;
  }
  // Notes on private cards keep waiting, in case the book is shared later. Their removals have nothing to remove.
  settle(uid, 'notes', notes.filter(([id, { v }]) => have.has(id) || v === null));

  const named = vines.filter(([, { v }]) => v && have.has(v.a) && have.has(v.b)), cut = vines.filter(([, { v }]) => !v);
  if (named.length) {
    const { error } = await c.from('vines').upsert(named.map(([id, { at, v }]) => ({ user_id: uid, id, card_a: v!.a, card_b: v!.b, tag: clean(v!.tag).slice(0, 100), name: clean(v!.name), created_at: iso(at) })), { onConflict: 'user_id,id' });
    if (error) throw error;
    settle(uid, 'vines', named);
  }
  for (const x of cut) {
    const { error } = await c.from('vines').update({ name: '', created_at: iso(x[1].at) }).match({ user_id: uid, id: x[0] });
    if (error) throw error;
    settle(uid, 'vines', [x]);
  }
}

async function rowsOf(table: 'leaf_notes' | 'vines' | 'uprooted', key: string, uid: string) {
  const c = await client(), out: any[] = [];
  for (;;) {
    const { data, error } = await c.from(table).select('*').eq('user_id', uid).order(key).range(out.length, out.length + 499);
    if (error) throw error;
    out.push(...data);
    if (data.length < 500) return out;
  }
}

async function pullPrivate() {
  const uid = cloud.user?.id;
  if (!uid) return;
  await flush();
  const notes = await rowsOf('leaf_notes', 'card_id', uid), vines = await rowsOf('vines', 'id', uid);
  if (cloud.user?.id !== uid) return;
  // No await until the store is updated: an edit made meanwhile is either in the box or comes after.
  const w = editsOf(waiting(), uid), nodes: TreeNode[] = [], grown: Vine[] = [], cut: string[] = [];
  for (const r of notes) {
    const n = S.nodes.get(r.card_id), graft = r.body || undefined;
    if (!n || w.notes[r.card_id] || n.graft === graft) continue;
    const next = { ...n, graft };
    S.nodes.set(n.cardId, next);
    nodes.push(next);
  }
  for (const r of vines) {
    const old = S.vines.get(r.id);
    if (w.vines[r.id]) continue;
    if (!r.name) { if (S.vines.delete(r.id)) cut.push(r.id); continue; }
    if (old?.name === r.name || !S.nodes.has(r.card_a) || !S.nodes.has(r.card_b)) continue;
    const v: Vine = { id: r.id, a: r.card_a, b: r.card_b, tag: r.tag, name: r.name, at: Date.parse(r.created_at) };
    S.vines.set(v.id, v);
    grown.push(v);
  }
  if (nodes.length) await db.put('nodes', ...nodes);
  if (grown.length) await db.put('vines', ...grown);
  if (cut.length) await db.del('vines', ...cut);
}

/** Drops leaves that another device removed, unless they were planted here since. */
async function prune(uid: string) {
  const rows = await rowsOf('uprooted', 'card_id', uid);
  if (cloud.user?.id !== uid) return;
  const by = Object.values(waiting().by), gone: string[] = [], vines: string[] = [];
  for (const r of rows) {
    const n = S.nodes.get(r.card_id);
    // One planted here and not sent yet stays, whoever planted it: this is the only copy.
    if (!n || by.some((w) => w.leaves[r.card_id]?.v) || n.plantedAt > Date.parse(r.at)) continue;
    S.nodes.delete(r.card_id);
    gone.push(r.card_id);
    for (const v of [...S.vines.values()]) if (v.a === r.card_id || v.b === r.card_id) { S.vines.delete(v.id); vines.push(v.id); }
  }
  if (!gone.length) return;
  edit((now) => { const w = editsOf(now, uid); for (const id of gone) delete w.notes[id]; for (const id of vines) delete w.vines[id]; });
  await db.del('nodes', ...gone);
  if (vines.length) await db.del('vines', ...vines);
}

async function pull() {
  const c = await client(), uid = cloud.user!.id;
  await flushLeaves();
  await prune(uid);
  const { data, error } = await c.from('user_tree_nodes').select(`card_id, planted_at, next_review_at, recall_stage, idea_cards(${COLS}, books(id, title, author, pillar, fingerprint_hash))`).eq('user_id', uid).limit(5000);
  if (error) throw error;
  for (const r of (data ?? []) as any[]) {
    if (!r.idea_cards || editsOf(waiting(), uid).leaves[r.card_id]?.v === null) continue; // removed here while this was loading
    if (!S.cards.has(r.card_id)) {
      const card = toCard(r.idea_cards, r.idea_cards.chapter_index ?? 0);
      if (!card) continue;
      S.cards.set(card.id, card);
      await db.put('cards', card);
      if (!S.books.has(card.bookId)) { const b = toBook(r.idea_cards.books); S.books.set(b.id, b); await db.put('books', b); }
    }
    const mine = S.nodes.get(r.card_id);
    if (mine && mine.stage >= r.recall_stage) continue; // the device that reviewed further wins
    const n: TreeNode = { ...mine, cardId: r.card_id, plantedAt: Date.parse(r.planted_at), nextReviewAt: r.next_review_at ? Date.parse(r.next_review_at) : null, stage: r.recall_stage };
    S.nodes.set(n.cardId, n);
    await db.put('nodes', n);
  }
  await push(uid, [...S.nodes.keys()]);
  await pullPrivate();
  bump();
  await flushTakes().catch(() => {}); // each one shows that it is still waiting
}

export const cloud = {
  on: !!(URL_ && KEY),
  user: null as { id: string; email?: string } | null,
  username: null as string | null,

  async start() {
    if (!this.on) return;
    // First run: whatever was written before sync existed has never been sent.
    if (!readBox()) edit((w) => {
      const { notes, vines } = editsOf(w, '');
      for (const n of S.nodes.values()) if (n.graft) notes[n.cardId] = { at: n.plantedAt, v: n.graft };
      for (const v of S.vines.values()) vines[v.id] = { at: v.at, v };
    });
    // Set before the SDK loads, so edits made offline or signed out are marked too.
    const send = () => { if (this.user) serial(flush).catch(() => {}); };
    // What could not be sent goes out when the connection returns.
    addEventListener('online', () => { if (this.user) serial(pull).catch(() => {}); });
    /** The edits of whoever is making them. With no account yet there is nothing to remove from, so a removal only cancels what waits. */
    const note = <K extends keyof Edits>(k: K, id: string, f: (own: Edits) => Edits[K][string]) => {
      edit((w) => {
        const uid = this.user?.id ?? w.last, own = editsOf(w, uid), e = f(own);
        if (uid || e.v) own[k][id] = e; else delete own[k][id];
      });
      send();
    };
    hooks.graft = (id, text) => note('notes', id, () => ({ at: Date.now(), v: text }));
    hooks.vine = (id, v) => note('vines', id, () => ({ at: v?.at ?? Date.now(), v }));
    hooks.node = (id, n, was) => {
      if (n && was) { const uid = this.user?.id; if (uid) serial(() => push(uid, [id])).catch(() => {}); return; } // a review: every pull sends these again
      const w = waiting();
      if (!n && editsOf(w, this.user?.id ?? w.last).notes[id]) hooks.graft!(id, null);
      note('leaves', id, ({ leaves: { [id]: before } }) => n ? { at: n.plantedAt, v: before && before.v !== 'plant' ? 'replant' : 'plant' }
        // Never earlier than the planting it ends, even if that came from a device with a fast clock.
        : { at: Math.max(Date.now(), was?.plantedAt ?? 0), v: null });
    };
    const c = await client();
    const set = async (u: { id: string; email?: string } | undefined) => {
      if (u?.id === this.user?.id) return;
      this.user = u ? { id: u.id, email: u.email } : null;
      this.username = null;
      bump();
      if (!u) return;
      edit((w) => {
        const first = w.by[''], own = editsOf(w, u.id);
        w.last = u.id;
        if (first) { for (const k of ['leaves', 'notes', 'vines'] as const) Object.assign(own[k], first[k]); delete w.by['']; }
      });
      const { data } = await c.from('profiles').select('username').eq('id', u.id).maybeSingle();
      this.username = data?.username ?? null;
      await serial(pull).catch(() => toast('Sync failed. Your changes are safe on this device.'));
    };
    // Deferred: supabase-js holds a lock while this callback runs.
    c.auth.onAuthStateChange((_e, s) => { setTimeout(() => set(s?.user), 0); });
    sharedLookup.find = async (fp) => {
      const { data: b } = await c.from('books').select('*').eq('fingerprint_hash', fp).maybeSingle();
      if (!b) return null;
      const { data } = await c.from('idea_cards').select(COLS).eq('book_id', b.id).order('chapter_index').limit(400);
      return { book: toBook(b), cards: cards(data ?? []) };
    };
  },
  async signIn(email: string) {
    const { error } = await (await client()).auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    return error ? `The link could not be sent: ${error.message}` : `Check ${email} for a sign-in link.`;
  },
  async signOut() { await (await client()).auth.signOut(); },
  async setUsername(name: string) {
    if (!/^[a-z0-9_]{3,30}$/i.test(name)) return 'Use 3 to 30 letters, numbers or underscores.';
    const { error } = await (await client()).from('profiles').update({ username: name }).eq('id', this.user!.id);
    if (error) return error.code === '23505' ? 'That username is taken.' : 'The username could not be saved. Try again.';
    this.username = name; bump();
    return 'Saved.';
  },
  /** Shares idea cards only. The book file never leaves the device. */
  async publish(b: Book) {
    const c = await client(), list = bookCards(b.id);
    const fail = () => toast('Sharing failed. Try again when you are online.');
    const { data: have, error: e0 } = await c.from('books').select('id').eq('fingerprint_hash', b.fingerprint).maybeSingle();
    if (e0) return fail();
    if (!have) {
      const { error } = await c.from('books').insert({ id: b.id, fingerprint_hash: b.fingerprint, title: b.title, author: b.author, pillar: b.pillar });
      if (error) return fail();
      const { error: e2 } = await c.from('idea_cards').insert(list.map((x) => ({ id: x.id, book_id: b.id, pillar: x.pillar, title: x.title, core_idea: x.core, mechanism: x.mechanism, example: x.example, tags: x.tags, situations: x.when, micro_quiz: x.quiz, chapter_index: x.chapter })));
      if (e2) { await c.from('books').delete().eq('id', b.id); return fail(); }
    }
    await c.from('user_uploads').upsert({ user_id: this.user!.id, book_id: have?.id ?? b.id, status: 'ready' }, { onConflict: 'user_id,book_id' });
    b.published = true;
    await db.put('books', b);
    push(this.user!.id, list.filter((x) => S.nodes.has(x.id)).map((x) => x.id)).then(() => serial(flush)).then(() => serial(flushTakes)).catch(() => {});
    toast(have ? 'This book was already in the shared pool.' : 'Its ideas are now in the shared pool.');
  },
  async loadTakes(cardId: string) {
    if (!this.on) return;
    const { data } = await (await client()).from('counter_takes').select('id, card_id, user_id, tag, body, helpful_score, created_at, profiles(username)').eq('card_id', cardId).order('helpful_score', { ascending: false }).limit(50);
    for (const r of (data ?? []) as any[]) {
      const old = S.takes.find((t) => t.id === r.id);
      if (old) { old.helpful = r.helpful_score; continue; }
      S.takes.push({ id: r.id, cardId, tag: r.tag, body: r.body, by: r.profiles?.username ?? 'A reader', helpful: r.helpful_score, at: Date.parse(r.created_at), mine: r.user_id === this.user?.id });
    }
    bump();
  },
  /** Signed out, a counter-take stays on this device for good, as the form says. */
  async postTake(t: Take) {
    const uid = this.user?.id;
    if (!uid) return;
    edit((w) => { w.takes[t.id] = { at: t.at, uid }; });
    await serial(flushTakes).catch(() => toast('Your counter-take is saved here, but could not be shared yet.'));
  },
  /** Why one of the reader's own takes is not public yet, or ''. */
  takeState(id: string) {
    const t = this.on ? waiting().takes[id] : undefined;
    return !t ? '' : t.alone ? 'Only on this device, because this book is not shared' : 'Not shared yet';
  },
  async vote(t: Take) {
    const { error } = await (await client()).from('counter_take_votes').insert({ take_id: t.id, user_id: this.user!.id });
    if (!error) { t.helpful++; bump(); } else toast('You already marked this one.');
  },
  async tree(username: string): Promise<Theirs> {
    if (!this.on) throw new Error('offline build');
    const { data, error } = await (await client()).from('user_tree_nodes').select(`idea_cards(${COLS}, books(id, title, author, pillar, fingerprint_hash)), profiles!inner(username)`).eq('profiles.username', username).limit(2000);
    if (error || !data?.length) throw new Error('no tree');
    const rows = (data as any[]).map((r) => r.idea_cards).filter(Boolean);
    return { name: username, cards: cards(rows), books: new Map(rows.map((r) => [r.book_id, toBook(r.books)])) };
  },
};
