// The leaf picker: scores how well a sentence would stand as a leaf, from its wording, its words and where it sits.
// Imported by BOTH model/picker.ts and the browser worker, so training and inference cannot drift apart.
import { dense } from './features.ts';
import { words } from './text.ts';

export const BUCKETS = 32768;
const has = (re: RegExp, s: string) => (re.test(s) ? 1 : 0);

export interface PickInput {
  t: string; // the sentence as the leaf shows it
  p: number[]; // core / mechanism / example / noise, from the idea model
  central: number; pos: number; len: number; // vocabulary centrality, position in the paragraph, paragraph length
  prev: string; next: string; // neighbouring sentences, or ''
}

/** Order matters: weights are positional. */
export function pickDense(x: PickInput, w: string[]): number[] {
  const { t, prev, next, pos, len } = x;
  const n = t.length, lw = t.toLowerCase();
  const pw = words(prev).length, nw = words(next).length;
  return [
    ...dense(t, w), ...x.p,
    x.central, pos === 0 ? 1 : 0, pos === len - 1 && len > 2 ? 1 : 0, len === 1 ? 1 : 0, Math.min(1, len / 12), pos / (len || 1),
    n / 300, Math.max(0, n - 170) / 130, Math.max(0, 60 - n) / 22, Math.min(3, t.slice(1).match(/[ (][A-Z][a-z]+/g)?.length ?? 0) / 3,
    has(/\b(this|these|those|such)\b/i, t), has(/\b(it|they|them|their|its)\b/i, t), has(/\b(he|she|him|her|his)\b/i, t), has(/\b(man|prince|who|person|leader|ruler|general)\b/i, t),
    has(/\b(is|are)\b/, lw), has(/\b(can|may|might|could|would|should)\b/, lw), has(/\b(seems?|perhaps|probably|apparently|possibly)\b/, lw),
    w.reduce((a, y) => a + y.length, 0) / (w.length || 1) / 8, w.filter((y) => /(tion|sion|ness|ment|ity|ism|ance|ence|ship|dom)s?$/.test(y)).length / 4,
    has(/^(for|because|thus|therefore|hence|so|this|that|it|they|such)\b/i, next), has(/^(for example|for instance|thus|if|when|in|suppose|consider)\b/i, next),
    has(/\?["”]?$/, prev), has(/:$/, prev), pw ? 0 : 1, nw ? 0 : 1, Math.min(1, pw / 50), Math.min(1, nw / 50),
    has(/\b(the|this) (author|writer|former|latter|present|case|question|subject|passage|matter)\b/, lw), has(/\b(last|next|here|now|today|to-day|recently|yesterday)\b/, lw),
  ];
}

export function bucket(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) % BUCKETS;
}

/** One bucket for each word and each pair of neighbouring words. */
export function pickBuckets(w: string[]): number[] {
  const out = w.map(bucket);
  for (let i = 0; i + 1 < w.length; i++) out.push(bucket(w[i] + ' ' + w[i + 1]));
  return out;
}

export interface PickWeights { dense: ArrayLike<number>; mean: ArrayLike<number>; sd: ArrayLike<number>; bias: number; scale: number; table: Int8Array }

export function pickScore(x: PickInput, m: PickWeights): number {
  const w = words(x.t);
  const d = pickDense(x, w);
  let z = m.bias;
  for (let i = 0; i < d.length; i++) z += m.dense[i] * Math.max(-4, Math.min(4, (d[i] - m.mean[i]) / m.sd[i]));
  const b = pickBuckets(w);
  let s = 0;
  for (const j of b) s += m.table[j];
  return z + (s * m.scale) / Math.sqrt(b.length || 1);
}
