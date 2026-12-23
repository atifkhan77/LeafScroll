// One JSON file with everything the reader made or added. The Claude API key is never part of it.
import type { Book, Card, Pillar, Quiz, Take, TakeTag, TreeNode, Vine } from './types.ts';
import { PILLAR_IDS } from './types.ts';
import * as db from './db.ts';
import { SEED_CARDS } from './seed.ts';
import { DAY, SCHEDULE } from './algo.ts';
import { S, applyTheme, bump, ensureDeck, hooks, isHidden, keepData, type Prefs } from './store.ts';

/** Fields are listed one by one, here and below, so that nothing secret added to the settings later can slip into a file. */
type Settings = Pick<Prefs, 'theme' | 'name' | 'engine' | 'model'>;
export interface BackupFile { app: 'leafscroll'; version: 1; savedAt: string; settings?: Settings; plants: number; books: Book[]; cards: Card[]; leaves: TreeNode[]; vines: Vine[]; takes: Take[]; hidden: Record<string, number>; seen: Record<string, number> }

export function makeBackup(): BackupFile {
  // Cards met in someone else's tree but not planted were never saved, so they are left out here too.
  const passing = (c: Card) => c.engine === 'shared' && !S.nodes.has(c.id) && S.books.get(c.bookId)?.source === 'shared';
  const cards = [...S.cards.values()].filter((c) => (c.engine !== 'seed' || c.edited) && !passing(c));
  const used = new Set(cards.map((c) => c.bookId));
  return {
    app: 'leafscroll', version: 1, savedAt: new Date().toISOString(), plants: S.plants,
    settings: { theme: S.prefs.theme, name: S.prefs.name, engine: S.prefs.engine, model: S.prefs.model },
    books: [...S.books.values()].filter((b) => b.source !== 'seed' && (b.source === 'upload' || used.has(b.id))),
    cards, leaves: [...S.nodes.values()], vines: [...S.vines.values()], takes: S.takes.filter((t) => t.mine), // other readers' are only on loan from the server
    hidden: { ...S.hidden }, seen: { ...S.seen },
  };
}

// ---------- reading a file ----------
// The file may be old, cut short or edited by hand. Records are rebuilt field by field, and any that make no sense are left out.
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
// Ids and dates go to the server later, where one bad value would stop every sync.
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : '');
const past = (v: unknown) => Math.min(Date.now(), Math.max(0, num(v)));
const list = (v: unknown): any[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const strs = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, n).map((x) => x.slice(0, max)) : []);
const pillar = (v: unknown): Pillar | null => (PILLAR_IDS.includes(v as Pillar) ? (v as Pillar) : null);
const times = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])));

function quizOf(q: any): Quiz | undefined {
  const options = strs(q?.options, 5, 500), question = str(q?.question, 1500);
  return question && options.length >= 2 && Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < options.length ? { question, options, answerIndex: q.answerIndex } : undefined;
}
const TAKE_TAGS: TakeTag[] = ['contradiction', 'nuance', 'book-link', 'example'];

const THEMES = ['linear-violet', 'electric-emerald', 'warm-parchment', 'clean-editorial', 'warm-obsidian'], MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'];
function settingsOf(s: any): Settings | undefined {
  if (!s || typeof s !== 'object') return undefined;
  const one = (v: unknown, of: string[]) => (of.includes(v as string) ? (v as string) : of[0]);
  return { theme: one(s.theme, THEMES), name: str(s.name, 40), engine: s.engine === 'claude' ? 'claude' : 'local', model: one(s.model, MODELS) };
}

export const MAX_BYTES = 50 * 1024 * 1024; // thousands of leaves come to a few megabytes
/** `skipped` counts the records that were left out. */
export function parseBackup(text: string): BackupFile & { skipped: number } {
  let d: any;
  try { d = JSON.parse(text); } catch { throw new Error('This file is not a LeafScroll backup, or part of it is missing.'); }
  if (d?.app !== 'leafscroll') throw new Error('This file is not a LeafScroll backup.');
  if (d.version !== 1) throw new Error('This backup comes from a newer version of LeafScroll. Update the app, then try again.');
  const books = list(d.books).flatMap((b): Book[] => {
    const p = pillar(b.pillar), id = uuid(b.id), title = str(b.title, 500);
    if (!p || !id || !title) return [];
    const cut = b.status !== 'ready';
    return [{ id, title, author: str(b.author, 300) || 'Unknown author', pillar: p, fingerprint: str(b.fingerprint, 64), source: b.source === 'shared' ? 'shared' : 'upload', status: cut ? 'failed' : 'ready',
      error: cut ? str(b.error, 300) || 'Interrupted before it finished. Upload the file again to complete it.' : undefined, engine: b.engine === 'claude' ? 'claude' : 'local', addedAt: past(b.addedAt), published: b.published === true || undefined }];
  });
  const cards = list(d.cards).flatMap((c): Card[] => {
    const p = pillar(c.pillar), id = uuid(c.id), bookId = uuid(c.bookId), title = str(c.title, 120), core = str(c.core, 600);
    if (!p || !id || !bookId || !title || !core) return [];
    return [{ id, bookId, pillar: p, title, core, mechanism: str(c.mechanism, 1000) || undefined, example: str(c.example, 1000) || undefined, tags: strs(c.tags, 8, 100), when: Array.isArray(c.when) ? strs(c.when, 10, 60) : undefined, quiz: quizOf(c.quiz),
      chapter: num(c.chapter), order: num(c.order), engine: ['seed', 'local', 'claude', 'shared'].includes(c.engine) ? c.engine : 'local', edited: c.edited === true || undefined }];
  });
  const leaves = list(d.leaves).flatMap((n): TreeNode[] => {
    const cardId = uuid(n.cardId), stage = num(n.stage, -1);
    if (!cardId || !Number.isInteger(stage) || stage < 0 || stage > SCHEDULE.length) return [];
    return [{ cardId, plantedAt: past(n.plantedAt), nextReviewAt: stage === SCHEDULE.length ? null : Math.min(Date.now() + Math.max(...SCHEDULE) * DAY, Math.max(0, num(n.nextReviewAt))), stage, takeId: uuid(n.takeId) || undefined, graft: str(n.graft, 140) || undefined }];
  });
  const vines = list(d.vines).flatMap((v): Vine[] => {
    const x = { id: uuid(v.id), a: uuid(v.a), b: uuid(v.b), tag: str(v.tag, 100), name: str(v.name, 60), at: past(v.at) };
    return x.id && x.a && x.b && x.a !== x.b && x.name ? [x] : [];
  });
  const takes = list(d.takes).flatMap((t): Take[] => {
    const x = { id: uuid(t.id), cardId: uuid(t.cardId), tag: t.tag as TakeTag, body: str(t.body, 600), by: str(t.by, 60) || 'You', helpful: num(t.helpful), at: past(t.at), mine: true };
    return x.id && x.cardId && x.body && TAKE_TAGS.includes(x.tag) ? [x] : [];
  });
  const size = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  const skipped = size(d.books) + size(d.cards) + size(d.leaves) + size(d.vines) + size(d.takes) - books.length - cards.length - leaves.length - vines.length - takes.length;
  return { app: 'leafscroll', version: 1, savedAt: str(d.savedAt, 40), settings: settingsOf(d.settings), plants: Math.max(0, Math.trunc(num(d.plants))), skipped, books, cards, leaves, vines, takes, hidden: times(d.hidden), seen: times(d.seen) };
}

export interface Restored { books: number; cards: number; leaves: number; notes: number; vines: number; takes: number; skipped: number }
/** Adds what is missing. Leaves, notes, vines and edited cards already here are kept; of two copies of a leaf, the one reviewed further wins. */
export async function restore(f: BackupFile & { skipped?: number }): Promise<Restored> {
  const books = f.books.filter((b) => !S.books.has(b.id) || S.books.get(b.id)!.source === 'seed' || (S.books.get(b.id)!.status === 'failed' && b.status === 'ready'));
  const known = (id: string) => S.books.has(id) || books.some((b) => b.id === id);
  const planted = new Set(f.leaves.map((n) => n.cardId));
  // A card rejected here stays away, unless the file has it as a leaf.
  const cards = f.cards.filter((c) => known(c.bookId) && (planted.has(c.id) || !isHidden(c.id)) && (!S.cards.has(c.id) || (c.edited && !S.cards.get(c.id)!.edited)));
  const seeds = SEED_CARDS.filter((c) => planted.has(c.id) && !S.cards.has(c.id) && !cards.some((x) => x.id === c.id)); // rejected here, a leaf there
  const cardIds = new Set([...S.cards.keys(), ...cards.map((c) => c.id), ...seeds.map((c) => c.id)]);
  const grown: { was?: TreeNode; n: TreeNode }[] = [];
  let notes = 0;
  for (const n of f.leaves) {
    if (!cardIds.has(n.cardId)) continue;
    const was = S.nodes.get(n.cardId), graft = was?.graft ?? n.graft;
    if (!was) grown.push({ n });
    else if (n.stage > was.stage || graft !== was.graft) grown.push({ was, n: { ...(n.stage > was.stage ? n : was), plantedAt: was.plantedAt, takeId: was.takeId ?? n.takeId, graft } });
    else continue;
    if (graft && !was?.graft) notes++;
  }
  const leafIds = new Set([...S.nodes.keys(), ...grown.map((g) => g.n.cardId)]);
  const vines = f.vines.filter((v) => !S.vines.has(v.id) && leafIds.has(v.a) && leafIds.has(v.b));
  const have = new Set(S.takes.map((t) => t.id)), takes = f.takes.filter((t) => !have.has(t.id));
  const hidden = { ...Object.fromEntries(Object.entries(f.hidden).filter(([id]) => !leafIds.has(id) && !(S.cards.has(id) && S.cards.get(id)!.edited))), ...S.hidden };
  for (const id of leafIds) delete hidden[id];
  const seen = { ...f.seen, ...S.seen };
  // Records that point at something neither the file nor this device has.
  const skipped = (f.skipped ?? 0) + f.cards.filter((c) => !known(c.bookId)).length + f.leaves.filter((n) => !cardIds.has(n.cardId)).length + f.vines.filter((v) => !leafIds.has(v.a) || !leafIds.has(v.b)).length;
  // Settings come along only to a device that has not been used yet.
  const prefs = !S.nodes.size && f.settings ? { ...S.prefs, ...f.settings } : null, plants = S.nodes.size ? S.plants : Math.max(S.plants, f.plants);

  // Written first, in one go: if the disk refuses, nothing on screen has changed.
  await db.putAll({ books, cards, nodes: grown.map((g) => g.n), vines, takes, kv: [{ k: 'hidden', v: hidden }, { k: 'seen', v: seen }, { k: 'plants', v: plants }, ...(prefs ? [{ k: 'prefs', v: prefs }] : [])] });
  for (const b of books) S.books.set(b.id, b);
  for (const c of [...seeds, ...cards]) S.cards.set(c.id, c);
  for (const { n } of grown) S.nodes.set(n.cardId, n);
  for (const v of vines) S.vines.set(v.id, v);
  S.takes.push(...takes);
  S.hidden = hidden; S.seen = seen; S.plants = plants;
  if (prefs) { Object.assign(S.prefs, prefs); applyTheme(prefs.theme); }
  if (S.nodes.size) keepData();
  for (const id of Object.keys(hidden)) if (isHidden(id)) S.cards.delete(id);
  if (S.side?.ids.some((id) => !S.cards.has(id))) S.side = null;
  ensureDeck();
  // To the sync layer these are ordinary edits, so a restored leaf also returns to the reader's other devices.
  for (const { was, n } of grown) { hooks.node?.(n.cardId, n, was); if (n.graft && !was?.graft) hooks.graft?.(n.cardId, n.graft); }
  // Dated now: the server keeps the newest edit, and the vine may have been cut since it was named.
  for (const v of vines) hooks.vine?.(v.id, { ...v, at: Date.now() });
  bump();
  return { books: books.length, cards: cards.length, leaves: grown.filter((g) => !g.was).length, notes, vines: vines.length, takes: takes.length, skipped };
}
