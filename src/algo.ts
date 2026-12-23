import type { Card, Pillar, TreeNode } from './types.ts';
import { PILLAR_IDS } from './types.ts';

export const DAY = 86_400_000;
export const DECK_SIZE = 8;
export const SCHEDULE = [3, 7, 21];

/** Stage n is waiting for review n+1. After the 21-day review the idea is rooted and stops coming back. */
export function review(n: TreeNode, correct: boolean, now: number): TreeNode {
  const stage = correct ? n.stage + 1 : 0;
  return { ...n, stage, nextReviewAt: stage >= SCHEDULE.length ? null : now + SCHEDULE[stage] * DAY };
}
export const plantNode = (cardId: string, now: number): TreeNode => ({ cardId, plantedAt: now, nextReviewAt: now + SCHEDULE[0] * DAY, stage: 0 });
export const isDue = (n: TreeNode | undefined, now: number) => !!n && n.nextReviewAt != null && n.nextReviewAt <= now;

export interface Profile { pillars: Record<Pillar, number>; books: Map<string, number>; tags: Map<string, Set<Pillar>>; max: number }
export function profile(cards: Map<string, Card>, nodes: Map<string, TreeNode>): Profile {
  const p: Profile = { pillars: Object.fromEntries(PILLAR_IDS.map((x) => [x, 0])) as Record<Pillar, number>, books: new Map(), tags: new Map(), max: 1 };
  for (const id of nodes.keys()) {
    const c = cards.get(id);
    if (!c) continue;
    p.max = Math.max(p.max, ++p.pillars[c.pillar]);
    p.books.set(c.bookId, (p.books.get(c.bookId) ?? 0) + 1);
    for (const t of c.tags) (p.tags.get(t) ?? p.tags.set(t, new Set()).get(t)!).add(c.pillar);
  }
  return p;
}

export interface Score { gap: number; bridge: number; recall: number; novelty: number; total: number }
export function score(c: Card, p: Profile, node: TreeNode | undefined, now: number): Score {
  const gap = 0.7 * (1 - p.pillars[c.pillar] / p.max) + 0.3 * (1 - Math.min(1, (p.books.get(c.bookId) ?? 0) / 4));
  let links = 0;
  for (const t of c.tags) {
    const s = p.tags.get(t);
    if (s && (s.size > 1 || !s.has(c.pillar))) links++;
  }
  const bridge = Math.min(1, links / 2);
  const recall = isDue(node, now) ? 1 : 0;
  const novelty = (p.books.has(c.bookId) ? 0 : 0.5) + (p.pillars[c.pillar] ? 0 : 0.5);
  return { gap, bridge, recall, novelty, total: 0.4 * gap + 0.3 * bridge + 0.2 * recall + 0.1 * novelty };
}

/** Today's finite deck. Greedy: each pick lowers the score of cards like it, so one book cannot fill the deck. */
export function buildDeck(cards: Map<string, Card>, nodes: Map<string, TreeNode>, seen: Record<string, number>, now: number, size = DECK_SIZE): string[] {
  const p = profile(cards, nodes);
  const jitter = (id: string) => (parseInt(id.slice(0, 6), 16) ^ Math.floor(now / DAY) * 2654435761 >>> 8) % 1000 / 1000;
  const pool: { c: Card; s: number; due: boolean }[] = [];
  for (const c of cards.values()) {
    const n = nodes.get(c.id), due = isDue(n, now);
    if (n && !due) continue;
    const stale = seen[c.id] && !due ? 0.35 * Math.max(0, 1 - (now - seen[c.id]) / (30 * DAY)) : 0;
    pool.push({ c, due, s: score(c, p, n, now).total - stale + 0.06 * jitter(c.id) });
  }
  const out: Card[] = [];
  let recalls = 0;
  const pil = new Map<string, number>(), bk = new Map<string, number>();
  const take = (x: (typeof pool)[number]) => {
    out.push(x.c);
    pool.splice(pool.indexOf(x), 1);
    pil.set(x.c.pillar, (pil.get(x.c.pillar) ?? 0) + 1);
    bk.set(x.c.bookId, (bk.get(x.c.bookId) ?? 0) + 1);
    if (x.due) recalls++;
  };
  // Due ideas come first in the queue but are capped, so a break never turns into a backlog.
  for (const x of pool.filter((x) => x.due).sort((a, b) => nodes.get(a.c.id)!.nextReviewAt! - nodes.get(b.c.id)!.nextReviewAt!).slice(0, 3)) take(x);
  while (out.length < size) {
    let best: (typeof pool)[number] | null = null, bs = -Infinity;
    for (const x of pool) {
      if (x.due && recalls >= 3) continue;
      const v = x.s - 0.14 * (pil.get(x.c.pillar) ?? 0) - 0.2 * (bk.get(x.c.bookId) ?? 0);
      if (v > bs) { bs = v; best = x; }
    }
    if (!best) break;
    take(best);
  }
  // Spread recall cards through the deck instead of opening with a test.
  const fresh = out.filter((c) => !isDue(nodes.get(c.id), now)), due = out.filter((c) => isDue(nodes.get(c.id), now));
  due.forEach((c, i) => fresh.splice(Math.min(fresh.length, 1 + i * 3), 0, c));
  return fresh.map((c) => c.id);
}
