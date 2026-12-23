// A whole tree packed into a link. It lives after the '#', so it never reaches a server.
import type { Book, Card, Pillar } from './types.ts';
import { PILLAR_IDS } from './types.ts';
import { bookId, cardId } from './ids.ts';
import { SEED_BOOKS, SEED_CARDS } from './seed.ts';
import { S } from './store.ts';

export interface Theirs { name: string; cards: Card[]; books: Map<string, Book> }
const MAX = 60;
type Packed = { v: 1; n: string; s: string[]; c: [string, string, number, number, string[]][]; b: [string, string][] };

export async function makeLink(): Promise<{ url: string; dropped: number }> {
  const { deflateSync } = await import('fflate');
  const seed = new Set(SEED_CARDS.map((c) => c.id));
  const p: Packed = { v: 1, n: S.prefs.name, s: [], c: [], b: [] };
  const bi = new Map<string, number>();
  let dropped = 0;
  for (const id of S.nodes.keys()) {
    const c = S.cards.get(id);
    if (!c) continue;
    if (seed.has(id)) { p.s.push(id.slice(0, 8)); continue; }
    if (p.c.length >= MAX) { dropped++; continue; }
    const b = S.books.get(c.bookId);
    if (!b) continue;
    if (!bi.has(b.id)) { bi.set(b.id, p.b.length); p.b.push([b.title, b.author]); }
    p.c.push([c.title, c.core, PILLAR_IDS.indexOf(c.pillar), bi.get(b.id)!, c.tags]);
  }
  const z = deflateSync(new TextEncoder().encode(JSON.stringify(p)), { level: 9 });
  let s = '';
  for (const x of z) s += String.fromCharCode(x);
  return { url: `${location.origin}${location.pathname}#compare=${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`, dropped };
}

export async function readLink(code: string): Promise<Theirs> {
  const { inflateSync } = await import('fflate');
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  // A fixed output buffer means a hostile link cannot expand without limit.
  const raw = inflateSync(Uint8Array.from(bin, (c) => c.charCodeAt(0)), { out: new Uint8Array(400_000) });
  const p = JSON.parse(new TextDecoder().decode(raw)) as Packed;
  if (p?.v !== 1 || !Array.isArray(p.s) || !Array.isArray(p.c) || !Array.isArray(p.b)) throw new Error('bad link');
  const txt = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  const out: Theirs = { name: txt(p.n, 40) || 'a friend', cards: [], books: new Map(SEED_BOOKS.map((b) => [b.id, b])) };
  const ids = new Set(p.s);
  out.cards.push(...SEED_CARDS.filter((c) => ids.has(c.id.slice(0, 8))));
  for (const row of p.c.slice(0, MAX)) {
    if (!Array.isArray(row)) continue;
    const [t, core, pi, b, tags] = row;
    const pillar = PILLAR_IDS[pi] as Pillar | undefined, bk = p.b[b];
    if (!pillar || !bk || !txt(t, 90) || !txt(core, 500)) continue;
    const title = txt(bk[0], 200) || 'Untitled', author = txt(bk[1], 120) || 'Unknown author', id = bookId(title, author);
    if (!out.books.has(id)) out.books.set(id, { id, title, author, pillar, fingerprint: '', source: 'shared', status: 'ready', addedAt: 0 });
    out.cards.push({ id: cardId(id, txt(t, 90), txt(core, 500)), bookId: id, title: txt(t, 90), core: txt(core, 500), pillar, tags: (Array.isArray(tags) ? tags : []).map((x) => txt(x, 30)).filter(Boolean).slice(0, 5), chapter: 0, order: out.cards.length, engine: 'shared' });
  }
  return out;
}

export function compare(mine: Set<string>, theirs: Set<string>) {
  const shared = [...theirs].filter((x) => mine.has(x)).length;
  const union = mine.size + theirs.size - shared;
  return { shared, onlyTheirs: theirs.size - shared, onlyMine: mine.size - shared, overlap: union ? Math.round((shared / union) * 100) : 0 };
}
