import type { Book, Card, Pillar, TreeNode } from './types.ts';
import { PILLARS } from './types.ts';
import { normalize } from './ids.ts';

export interface Leaf { card: Card; node: TreeNode; book?: Book }
export interface Filter { text: string; pillar: Pillar | ''; bookId: string; noted: boolean }

/** Planted leaves that match every word and filter, newest first. A word matches any part of a longer one. */
export function findLeaves(cards: Map<string, Card>, books: Map<string, Book>, nodes: Map<string, TreeNode>, f: Filter): Leaf[] {
  const want = normalize(f.text).split(' ').filter(Boolean), out: Leaf[] = [];
  for (const node of nodes.values()) {
    const card = cards.get(node.cardId);
    if (!card || (f.pillar && card.pillar !== f.pillar) || (f.bookId && card.bookId !== f.bookId) || (f.noted && !node.graft)) continue;
    const book = books.get(card.bookId);
    if (want.length) {
      const hay = normalize([card.title, card.core, card.mechanism, card.example, card.tags.join(' '), node.graft, book?.title, book?.author, PILLARS[card.pillar]].filter(Boolean).join(' '));
      if (!want.every((w) => hay.includes(w))) continue;
    }
    out.push({ card, node, book });
  }
  return out.sort((a, b) => b.node.plantedAt - a.node.plantedAt || (a.card.id < b.card.id ? -1 : 1));
}
