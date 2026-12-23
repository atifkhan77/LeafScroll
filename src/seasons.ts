import type { TreeNode } from './types.ts';
import { DAY, isDue } from './algo.ts';

export type Season = 'growing' | 'due' | 'rooted';
export function seasonOf(n: TreeNode | undefined, now: number): Season | null {
  if (!n) return null;
  if (n.nextReviewAt == null) return 'rooted';
  return isDue(n, now) ? 'due' : 'growing';
}
/** Longest-waiting first. */
export function dueIds(nodes: Map<string, TreeNode>, now: number): string[] {
  return [...nodes].filter(([, n]) => isDue(n, now)).sort(([, a], [, b]) => a.nextReviewAt! - b.nextReviewAt!).map(([id]) => id);
}

const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five'];
/** Calm one-line status for the tree header, or '' when nothing is due. Past five it stops counting, so a break never reads as a backlog. */
export function seasonLine(nodes: Map<string, TreeNode>, now: number): string {
  let k = 0;
  for (const n of nodes.values()) if (isDue(n, now)) k++;
  if (!k) return '';
  return k === 1 ? 'One leaf has turned amber. Revisit it whenever you like.' : `${WORDS[k] ?? 'Several'} leaves have turned amber. Revisit them whenever you like.`;
}

// Local calendar dates compared in UTC, where every day is 24 hours, so clock changes cannot shift the count.
const dayNo = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };
/** Plain words for one leaf, e.g. "Comes back in 4 days". */
export function whenLine(n: TreeNode, now: number): string {
  if (n.nextReviewAt == null) return 'Rooted. It stays in your tree and no longer comes back.';
  if (isDue(n, now)) return 'Ready to revisit whenever you like';
  const days = dayNo(n.nextReviewAt) - dayNo(now);
  return days < 1 ? 'Comes back later today' : days === 1 ? 'Comes back tomorrow' : `Comes back in ${days} days`;
}
