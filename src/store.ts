import { useEffect, useReducer } from 'react';
import type { Book, Card, EngineConfig, FromWorker, Take, ToWorker, TreeNode, Vine } from './types.ts';
import * as db from './db.ts';
import { SEED_BOOKS, SEED_CARDS, SEED_TAKES } from './seed.ts';
import { vineId } from './ids.ts';
import { findPair, type Pair } from './vine.ts';
import { buildDeck, DECK_SIZE, isDue, plantNode, review } from './algo.ts';

export interface Prefs { theme: string; name: string; engine: EngineConfig['mode']; key: string; model: string }
export interface Deck { day: string; ids: string[]; pos: number; planted: number; bookId?: string }
export interface Job { id: string; name: string; bookId?: string; done: number; label: string; count: number; started: number; ms?: number; error?: string; note?: string; cost?: number }

export const S = {
  ready: false,
  cards: new Map<string, Card>(SEED_CARDS.map((c) => [c.id, c])),
  books: new Map<string, Book>(SEED_BOOKS.map((b) => [b.id, b])),
  nodes: new Map<string, TreeNode>(),
  takes: [...SEED_TAKES] as Take[],
  vines: new Map<string, Vine>(),
  plants: 0, // plantings ever made; every third one looks for a vine
  vineOffer: null as Pair | null, // found, waiting for a natural pause
  vineFrom: '', // the leaf whose planting found it
  vineOpen: false, // the pause has come: show it
  prefs: { theme: document.documentElement.dataset.theme ?? 'linear-violet', name: '', engine: 'local', key: '', model: 'claude-opus-5-6' } as Prefs,
  deck: null as Deck | null, // today's deck
  side: null as Deck | null, // a deck opened from a book
  seen: {} as Record<string, number>,
  jobs: [] as Job[],
  toast: '' as string,
  toastAct: null as { label: string; run: () => void } | null,
  hidden: {} as Record<string, number>, // cards the reader rejected, and when. A planted card is never hidden.
  asked: false, // whether the browser was asked to keep this app's data
  edits: 0, // cards edited since the app opened, so the tree knows to redraw their titles
  storageError: false,
};

const subs = new Set<() => void>();
let queued = false;
export function bump() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; subs.forEach((f) => f()); });
}
export function useStore() {
  const [, f] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { subs.add(f as () => void); return () => void subs.delete(f as () => void); }, []);
  return S;
}
const save = (p: Promise<unknown>) => p.catch(() => { if (!S.storageError) { S.storageError = true; bump(); } });

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export const activeDeck = () => S.side ?? S.deck;

export function ensureDeck() {
  if (S.deck?.day === today() && S.deck.ids.every((id) => S.cards.has(id))) return;
  S.deck = { day: today(), ids: buildDeck(S.cards, S.nodes, S.seen, Date.now()), pos: 0, planted: 0 };
  save(db.setKv('deck', S.deck));
}

export async function boot() {
  try {
    const d = await db.loadAll();
    for (const c of d.cards) S.cards.set(c.id, c);
    for (const b of d.books) {
      if (b.status === 'processing') { b.status = 'failed'; b.error = 'Interrupted before it finished. Upload the file again to complete it.'; save(db.put('books', b)); }
      S.books.set(b.id, b);
    }
    for (const n of d.nodes) S.nodes.set(n.cardId, n);
    S.takes.push(...d.takes);
    for (const v of d.vines) S.vines.set(v.id, v);
    S.plants = (d.kv.get('plants') as number) ?? 0;
    Object.assign(S.prefs, d.kv.get('prefs'));
    S.deck = (d.kv.get('deck') as Deck) ?? null;
    S.asked = d.kv.get('asked') === true;
    S.seen = (d.kv.get('seen') as Record<string, number>) ?? {};
    S.hidden = (d.kv.get('hidden') as Record<string, number>) ?? {};
    for (const id of Object.keys(S.hidden)) if (isHidden(id)) S.cards.delete(id);
  } catch { S.storageError = true; }
  ensureDeck();
  applyTheme(S.prefs.theme);
  S.ready = true;
  bump();
}

export function applyTheme(t: string) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch { /* private mode */ }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
}
export function setPrefs(p: Partial<Prefs>) {
  Object.assign(S.prefs, p);
  if (p.theme) applyTheme(p.theme);
  save(db.setKv('prefs', { ...S.prefs }));
  bump();
}

let toastTimer = 0;
export function toast(t: string, act: typeof S.toastAct = null) {
  S.toast = t;
  S.toastAct = act;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(clearToast, act ? 8000 : 3200);
  bump();
}
export function clearToast() { S.toast = ''; S.toastAct = null; bump(); }

/** Browsers may clear a site's data when space runs low. Asked once, when there is first something to lose. A refusal changes nothing. */
export function keepData() {
  if (S.asked) return;
  S.asked = true;
  save(db.setKv('asked', true));
  navigator.storage?.persist?.().catch(() => {});
}

/** Listeners fire after a local change, so the optional cloud module can sync without the core knowing it exists. */
export const hooks: { /** `was` is the leaf before the change: absent when newly planted. */ node?: (id: string, n: TreeNode | null, was?: TreeNode) => void; graft?: (id: string, text: string | null) => void; vine?: (id: string, v: Vine | null) => void } = {};

export function plant(id: string) {
  if (S.nodes.has(id)) return;
  const n = plantNode(id, Date.now());
  S.nodes.set(id, n);
  const d = activeDeck();
  if (d?.ids.includes(id)) { d.planted++; if (d === S.deck) save(db.setKv('deck', d)); }
  save(db.put('nodes', n));
  const c = S.cards.get(id);
  if (c?.engine === 'shared') { save(db.put('cards', c)); const b = S.books.get(c.bookId); if (b && b.source !== 'seed') save(db.put('books', b)); }
  hooks.node?.(id, n);
  S.plants++;
  save(db.setKv('plants', S.plants));
  if (S.plants % 3 === 0) { S.vineOffer = findPair(S.cards, S.nodes, S.vines, id); S.vineFrom = id; }
  keepData();
  navigator.vibrate?.(12);
  bump();
}
/** The reader's note on a planted leaf. Empty text removes it. */
export function setGraft(id: string, text: string) {
  const n = S.nodes.get(id);
  if (!n) return;
  const graft = text.replace(/\s+/g, ' ').trim().slice(0, 140) || undefined;
  if (graft === n.graft) return;
  const next = { ...n, graft };
  S.nodes.set(id, next);
  save(db.put('nodes', next));
  hooks.graft?.(id, graft ?? null);
  bump();
}
/** Called at a natural pause (note finished, next card, sheet closed), so a vine never interrupts typing. */
export function releaseVine() {
  if (!S.vineOffer || S.vineOpen) return;
  if (!S.nodes.has(S.vineOffer.a) || !S.nodes.has(S.vineOffer.b)) { S.vineOffer = null; return; }
  S.vineOpen = true;
  bump();
}
export function closeVine() { S.vineOffer = null; S.vineOpen = false; bump(); }
export function nameVine(p: Pair, name: string) {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!clean || !S.nodes.has(p.a) || !S.nodes.has(p.b)) return;
  const v: Vine = { id: vineId(p.a, p.b), a: p.a, b: p.b, tag: p.tag, name: clean, at: Date.now() };
  S.vines.set(v.id, v);
  save(db.put('vines', v));
  hooks.vine?.(v.id, v);
  bump();
}
export function cutVine(id: string) {
  if (!S.vines.delete(id)) return;
  save(db.del('vines', id));
  hooks.vine?.(id, null);
  bump();
}
const cutVinesOf = (cardId: string) => { for (const v of [...S.vines.values()]) if (v.a === cardId || v.b === cardId) cutVine(v.id); };

export function uproot(id: string) {
  cutVinesOf(id);
  if (S.vineOffer?.a === id || S.vineOffer?.b === id) S.vineOffer = null;
  const d = activeDeck(), was = S.nodes.get(id);
  if (S.nodes.delete(id) && d?.ids.includes(id)) d.planted = Math.max(0, d.planted - 1);
  save(db.del('nodes', id));
  hooks.node?.(id, null, was);
  bump();
}
export function answerRecall(id: string, correct: boolean) {
  const n = S.nodes.get(id);
  if (!n || !isDue(n, Date.now())) return;
  const next = review(n, correct, Date.now());
  S.nodes.set(id, next);
  save(db.put('nodes', next));
  hooks.node?.(id, next, n);
  bump();
}
export function attachTake(cardId: string, takeId: string | undefined) {
  const n = S.nodes.get(cardId);
  if (!n) return;
  n.takeId = takeId;
  save(db.put('nodes', n));
  bump();
}
export function addTake(t: Take) { S.takes.push(t); save(db.put('takes', t)); bump(); }

// ---------- fixing cards ----------
export const isHidden = (id: string) => id in S.hidden && !S.nodes.has(id);
/** Removes a poor card for good: it stays away even if the book is read again. */
export function hideCard(id: string) {
  const c = S.cards.get(id);
  if (!c || S.nodes.has(id)) return;
  const decks = [S.deck, S.side].flatMap((d) => { const i = d?.ids.indexOf(id) ?? -1; return i < 0 ? [] : [{ d: d!, i }]; });
  S.hidden[id] = Date.now();
  S.cards.delete(id);
  for (const { d, i } of decks) { d.ids.splice(i, 1); if (i < d.pos) d.pos--; }
  const keep = () => { save(db.setKv('hidden', { ...S.hidden })); if (S.deck) save(db.setKv('deck', S.deck)); };
  save(db.del('cards', id));
  keep();
  toast('Card removed. It will not come back.', { label: 'Undo', run: () => {
    delete S.hidden[id];
    S.cards.set(id, c);
    for (const { d, i } of decks) if ((d === S.deck || d === S.side) && !d.ids.includes(id)) d.ids.splice(i, 0, id);
    if (c.engine !== 'seed' || c.edited) save(db.put('cards', c));
    keep();
    clearToast();
  } });
}
export const TITLE_MAX = 90, CORE_MAX = 500;
/** The id stays, so the leaf, its note, its vines and its counter-takes stay with it. */
export function editCard(id: string, title: string, core: string) {
  const c = S.cards.get(id), t = title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX), x = core.replace(/\s+/g, ' ').trim().slice(0, CORE_MAX);
  if (!c || !t || !x || (t === c.title && x === c.core)) return;
  // An on-device question is the old sentence with a word missing, so it goes when the sentence changes.
  const next: Card = { ...c, title: t, core: x, edited: true, quiz: c.engine === 'local' && x !== c.core ? undefined : c.quiz };
  S.cards.set(id, next);
  S.edits++;
  save(db.put('cards', next));
  bump();
}

export function setPos(i: number) {
  const d = activeDeck();
  if (!d || i === d.pos) return;
  d.pos = i;
  const id = d.ids[i];
  // The position can arrive just after a quick planting. That is not leaving the leaf, and its note is still open.
  if (id !== S.vineFrom) releaseVine();
  if (id && !S.seen[id]) { S.seen[id] = Date.now(); save(db.setKv('seen', S.seen)); }
  if (d === S.deck) save(db.setKv('deck', d));
  bump();
}

export const bookCards = (bookId: string) => [...S.cards.values()].filter((c) => c.bookId === bookId).sort((a, b) => +(b.engine === 'seed') - +(a.engine === 'seed') || a.order - b.order);
/** A finite deck from one book: the next ideas not yet seen, in reading order. */
export function openBook(bookId: string, from?: string) {
  const all = bookCards(bookId);
  let start = from ? all.findIndex((c) => c.id === from) : all.findIndex((c) => !S.seen[c.id] && !S.nodes.has(c.id));
  if (start < 0) start = 0;
  S.side = { day: today(), ids: all.slice(start, start + DECK_SIZE).map((c) => c.id), pos: 0, planted: 0, bookId };
  location.hash = 'today';
  bump();
}
export function closeSide() { S.side = null; bump(); }

// ---------- ingest ----------
let worker: Worker | null = null;
const send = (m: ToWorker, t: Transferable[] = []) => worker!.postMessage(m, t);
/** Spin the worker up while the file picker is open, so parsing starts the moment a file lands. */
export function warmWorker() {
  if (worker) return;
  worker = new Worker(new URL('./ingest/worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<FromWorker>) => onWorker(e.data);
  worker.onerror = () => {
    for (const j of S.jobs) if (!j.ms && !j.error) failJob(j, 'The reader stopped unexpectedly. Try the file again.');
    worker?.terminate();
    worker = null;
    bump();
  };
}
function failJob(j: Job, message: string) {
  j.error = message;
  const b = j.bookId && S.books.get(j.bookId);
  if (b && b.status === 'processing') { b.status = 'failed'; b.error = message; save(db.put('books', b)); }
}
export const sharedLookup: { find?: (fp: string) => Promise<{ book: Book; cards: Card[] } | null> } = {};

export async function upload(files: Iterable<File>) {
  warmWorker();
  for (const f of files) {
    const id = crypto.randomUUID();
    const job: Job = { id, name: f.name, done: 0, label: '', count: 0, started: performance.now() };
    S.jobs.unshift(job);
    bump();
    if (f.size > 200 * 1024 * 1024) { failJob(job, 'This file is over 200 MB. Try a smaller edition.'); continue; }
    const buf = await f.arrayBuffer();
    send({ type: 'ingest', job: id, name: f.name, buf, engine: { mode: S.prefs.engine === 'claude' && S.prefs.key ? 'claude' : 'local', key: S.prefs.key, model: S.prefs.model } }, [buf]);
  }
}
export function cancelJob(id: string) {
  const j = S.jobs.find((x) => x.id === id);
  if (j && !j.ms && !j.error) {
    send({ type: 'cancel', job: id });
    const b = j.bookId && S.books.get(j.bookId);
    if (b) { if (j.count) { b.status = 'ready'; save(db.put('books', b)); } else { S.books.delete(b.id); save(db.del('books', b.id)); } }
  }
  S.jobs = S.jobs.filter((x) => x.id !== id);
  bump();
}
/** Not one the reader removed, and not one they have rewritten. */
const wanted = (c: Card) => !isHidden(c.id) && !S.cards.get(c.id)?.edited;
async function onWorker(m: FromWorker) {
  const j = S.jobs.find((x) => x.id === m.job);
  if (!j) return;
  if (m.type === 'meta') {
    const old = S.books.get(m.book.id);
    j.bookId = m.book.id;
    // Same title and author: reuse the deck, unless Claude can now improve an on-device one.
    // Starter and shared entries hold only a few cards, so the full book is still read.
    const full = old?.source === 'upload' ? old : undefined;
    if (old && full && old.status === 'ready' && !(m.book.engine === 'claude' && old.engine === 'local')) {
      send({ type: 'cancel', job: j.id });
      j.ms = performance.now() - j.started;
      j.count = bookCards(old.id).length;
      j.note = 'Already in your library, so nothing was read twice.';
      return bump();
    }
    if (sharedLookup.find && !full) {
      const hit = await Promise.race([sharedLookup.find(m.book.fingerprint).catch(() => null), new Promise<null>((r) => setTimeout(r, 1500, null))]);
      if (hit?.cards.length) {
        send({ type: 'cancel', job: j.id });
        const b: Book = { ...m.book, pillar: hit.book.pillar, status: 'ready', published: true };
        S.books.set(b.id, b);
        const cards = hit.cards.map((c) => ({ ...c, bookId: b.id })).filter(wanted);
        cards.forEach((c) => S.cards.set(c.id, c));
        save(db.put('books', b)); save(db.put('cards', ...cards));
        j.ms = performance.now() - j.started; j.count = cards.length; j.note = 'Found in the shared pool, so its ideas were ready at once.';
        return bump();
      }
    }
    if (old) {
      // Re-reading: clear cards that were never planted, so the new set replaces them.
      const gone = bookCards(old.id).filter((c) => c.engine !== 'seed' && !c.edited && !S.nodes.has(c.id)).map((c) => c.id);
      gone.forEach((id) => S.cards.delete(id));
      save(db.del('cards', ...gone));
    }
    S.books.set(m.book.id, m.book);
    save(db.put('books', m.book));
    send({ type: 'go', job: j.id });
  } else if (m.type === 'cards') {
    const fresh = m.cards.filter(wanted);
    for (const c of fresh) S.cards.set(c.id, c);
    j.count += fresh.length;
    save(db.put('cards', ...fresh));
  } else if (m.type === 'progress') {
    j.done = Math.max(j.done, m.done); j.label = m.label; j.cost = m.cost ?? j.cost;
  } else if (m.type === 'done') {
    const b = S.books.get(j.bookId!);
    if (b) { b.status = 'ready'; b.pillar = m.pillar; save(db.put('books', b)); }
    Object.assign(j, { done: 1, ms: m.ms, note: m.note, cost: m.cost });
  } else failJob(j, m.message);
  bump();
}
export function removeBook(id: string) {
  const ids = bookCards(id).map((c) => c.id);
  ids.forEach((c) => { cutVinesOf(c); S.cards.delete(c); const was = S.nodes.get(c); if (S.nodes.delete(c)) hooks.node?.(c, null, was); });
  S.books.delete(id);
  S.jobs = S.jobs.filter((j) => j.bookId !== id);
  save(db.del('cards', ...ids)); save(db.del('nodes', ...ids)); save(db.del('books', id));
  const seed = SEED_BOOKS.find((b) => b.id === id);
  if (seed) { S.books.set(id, seed); SEED_CARDS.filter((c) => c.bookId === id && !isHidden(c.id)).forEach((c) => S.cards.set(c.id, c)); }
  if (S.side?.bookId === id) S.side = null;
  S.deck = S.deck && S.deck.ids.every((c) => S.cards.has(c)) ? S.deck : null;
  ensureDeck();
  bump();
}
/** Keep a card met in someone else's tree. It is saved to disk only when it is planted. */
export function addForeign(c: Card, b: Book | undefined) {
  if (S.cards.has(c.id) || !b) return;
  S.cards.set(c.id, c);
  if (!S.books.has(b.id)) S.books.set(b.id, { ...b, source: 'shared', addedAt: Date.now() });
}
