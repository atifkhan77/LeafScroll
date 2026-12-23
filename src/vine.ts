import type { Card, TreeNode, Vine } from './types.ts';
import { normalize, vineId } from './ids.ts';
import { stem, STOP } from './ingest/text.ts';

/** Two planted leaves from different books that share `tag`. */
export interface Pair { a: string; b: string; tag: string }

/** On-device tags are raw words from the book. These name no idea, so sharing one means nothing. Plurals are covered. */
const GENERIC = new Set(`
  people person someone somebody anyone anybody everyone everybody woman women human
  question answer thing something matter case fact point kind sort type form example instance aspect detail item piece bit lot number amount set group side end start begin beginning middle top bottom rest
  way manner means mean method sense word name term line page section sentence subject topic object issue
  time day week month year hour minute moment today tomorrow yesterday age period place world area
  hundred thousand million dozen half pair couple single double several ten seven eight nine twenty fourth last next previous
  able unable possible impossible likely unlikely necessary important main major minor general common particular special specific similar various whole entire full complete real true actual present past recent current usual normal simple easy hard difficult big small large short high low old young early late best better worst worse bad right wrong nice fine sure clear obvious available ready free united
  find found finding think thought know known want wanted need needed look looking come coming came gone going take taken taking bring brought keep kept keeping tell told ask asked talk speak spoke call called show shown turn turned try tried trying work working help leave left seek hold held stand happen happened occur appear appeared remain consider considered considering suppose supposed include included including follow followed following require required become provide allow cause result reason use using user useful mention describe explain regard regarding concerning according depend add added move run live lived
  order effect idea view opinion interesting interested
  away back around ago ever never sometimes always often usually soon later already enough else maybe perhaps simply instead besides likewise moreover therefore except despite whenever wherever whoever yes okay please
`.trim().split(/\s+/));
const LY_NOUNS = new Set('family monopoly oligopoly anomaly assembly supply reply melancholy folly bully butterfly'.split(' '));

/** Same key for the same idea ("habit"/"habits", "decision-making"/"decision making"); '' when the tag says nothing. */
const keys = new Map<string, string>();
function tagKey(tag: string): string {
  let key = keys.get(tag);
  if (key !== undefined) return key;
  const bare = tag.toLowerCase().trim().replace(/['’]s?$/, '');
  const parts = (/^[a-z]+$/.test(bare) ? bare : normalize(bare)).split(' ').filter(Boolean);
  const one = parts.length === 1;
  const empty = (w: string) => {
    const singular = w.endsWith('s') ? stem(w) : w;
    return w.length < 2 || /^\p{N}+$/u.test(w) || STOP.has(w) || GENERIC.has(w) || STOP.has(singular) || GENERIC.has(singular)
      || (one && w.length > 5 && w.endsWith('ly') && !LY_NOUNS.has(w));
  };
  // Twice, so "feelings" meets "feeling".
  key = STOP.has(bare) || parts.every(empty) ? '' : parts.map((w) => stem(stem(w))).join(' ');
  keys.set(tag, key);
  return key;
}
const readable = (tag: string) => tag.trim().replace(/['’]s?$/, '');

const coreStems = (s: string) => new Set(normalize(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w)).map(stem));
/** Same sentence, give or take a few words, or one trimmed out of the other. */
function sameCore(a: string, b: string): boolean {
  if (normalize(a) === normalize(b)) return true;
  const x = coreStems(a), y = coreStems(b);
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n > 0 && (n / (x.size + y.size - n) >= 0.7 || (n >= 5 && n / Math.min(x.size, y.size) >= 0.9));
}

interface Leaf { id: string; card: Card; at: number; vines: number; tags: Map<string, string> }

// Once some pair is found, stop looking after this many candidates. Until then the search is exhaustive.
const BUDGET = 1500, PER_TAG = 200;

export function findPair(cards: Map<string, Card>, nodes: Map<string, TreeNode>, vines: Map<string, Vine>, justPlanted?: string): Pair | null {
  const joined = new Map<string, number>();
  for (const v of vines.values()) for (const id of [v.a, v.b]) joined.set(id, (joined.get(id) ?? 0) + 1);

  const leaves: Leaf[] = [];
  for (const [id, n] of nodes) {
    const card = cards.get(id);
    if (!card) continue;
    const tags = new Map<string, string>();
    for (const t of card.tags) { const k = tagKey(t); if (k && !tags.has(k)) tags.set(k, readable(t)); }
    if (tags.size) leaves.push({ id, card, at: n.plantedAt, vines: joined.get(id) ?? 0, tags });
  }
  // Ties go to whichever comes first here, so the result never depends on map order.
  leaves.sort((x, y) => x.vines - y.vines || y.at - x.at || (x.id < y.id ? -1 : 1));

  const byTag = new Map<string, Leaf[]>();
  for (const l of leaves) for (const k of l.tags.keys()) { const g = byTag.get(k); if (g) g.push(l); else byTag.set(k, [l]); }
  const rarity = (k: string) => Math.log(1 + leaves.length / byTag.get(k)!.length);

  // One work under two book ids: the same file yields the same cores, so two exact repeats give it away.
  let cores: Map<string, Set<string>> | undefined;
  const works = new Map<string, boolean>();
  const sameWork = (a: string, b: string) => {
    const k = a < b ? a + '|' + b : b + '|' + a;
    let same = works.get(k);
    if (same !== undefined) return same;
    if (!cores) {
      cores = new Map();
      for (const c of cards.values()) { const s = cores.get(c.bookId); if (s) s.add(c.core); else cores.set(c.bookId, new Set([c.core])); }
    }
    let x = cores.get(a)!, y = cores.get(b)!, n = 0;
    if (x.size > y.size) [x, y] = [y, x];
    for (const c of x) if (y.has(c) && ++n > 1) break;
    works.set(k, (same = n > 1));
    return same;
  };

  let best: Pair | null = null, top = -Infinity;
  const consider = (x: Leaf, y: Leaf) => {
    if (x.card.bookId === y.card.bookId) return;
    let lead = '', high = 0, sum = 0;
    for (const k of x.tags.keys()) if (y.tags.has(k)) {
      const r = rarity(k);
      sum += r;
      if (r > high || (r === high && k < lead)) { high = r; lead = k; }
    }
    if (!lead) return;
    const score = high + 0.25 * (sum - high) + (x.card.pillar !== y.card.pillar ? 0.3 : 0) - 0.25 * (x.vines + y.vines);
    // The costly checks run only for a pair that would win.
    if (score <= top || vines.has(vineId(x.id, y.id)) || sameWork(x.card.bookId, y.card.bookId) || sameCore(x.card.core, y.card.core)) return;
    const s = x.tags.get(lead)!, t = y.tags.get(lead)!;
    top = score;
    best = { a: x.id, b: y.id, tag: s.length < t.length || (s.length === t.length && s <= t) ? s : t };
  };

  const fresh = leaves.find((l) => l.id === justPlanted);
  if (fresh) {
    const near = new Set<Leaf>();
    for (const k of fresh.tags.keys()) for (const l of byTag.get(k)!) near.add(l);
    for (const l of near) consider(fresh, l);
    if (best) return best;
  }

  const shared = [...byTag].filter(([, g]) => g.length > 1).sort((x, y) => x[1].length - y[1].length || (x[0] < y[0] ? -1 : 1));
  let seen = 0;
  for (const [, group] of shared) {
    if (best && seen >= BUDGET) break;
    const stop = seen + PER_TAG;
    // By book, so a tag that fills one book costs nothing.
    const books = new Map<string, Leaf[]>();
    for (const l of group) { const g = books.get(l.card.bookId); if (g) g.push(l); else books.set(l.card.bookId, [l]); }
    const list = [...books.values()];
    scan: for (let j = 1; j < list.length; j++) for (let i = 0; i < j; i++) {
      if (sameWork(list[i][0].card.bookId, list[j][0].card.bookId)) continue;
      for (const x of list[i]) for (const y of list[j]) {
        consider(x, y);
        seen++;
        if (best && seen >= stop) break scan;
      }
    }
  }
  return best;
}
