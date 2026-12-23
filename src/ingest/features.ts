// Feature extraction for the idea model. Imported by BOTH model/train.ts and the
// browser worker, so training and inference can never drift apart.
import { words, STOP } from './text.ts';

export const HASH = 1024;
export const CLASSES = ['core', 'mechanism', 'example', 'noise'] as const;

const has = (re: RegExp, s: string) => (re.test(s) ? 1 : 0);
const cap = (n: number) => (n > 1 ? 1 : n);

/** Dense, interpretable signals. Order matters: weights are positional. */
export function dense(s: string, w: string[]): number[] {
  const n = w.length || 1;
  const lower = s.toLowerCase();
  const mid = s.slice(1);
  const caps = mid.match(/(?<![.!?]\s)\b[A-Z][a-z]{2,}/g)?.length ?? 0;
  const stop = w.reduce((a, x) => a + (STOP.has(x) ? 1 : 0), 0);
  return [
    1,
    cap(n / 40),
    has(/^.{0,45}$/, s),
    n >= 8 && n <= 28 ? 1 : 0,
    n > 45 ? 1 : 0,
    cap(caps / 4),
    cap((s.match(/\d/g)?.length ?? 0) / 6),
    has(/\b1[0-9]\d\d\b|\b20\d\d\b/, s),
    stop / n,
    // generalising / definitional
    has(/\b(is|are) (not |never |always |only |merely |nothing but |but |the |an? )/, lower),
    has(/\b(always|never|every|all|no one|nobody|none|only|most|must|cannot|can never|inevitably)\b/, lower),
    has(/\b(more|less|better|worse|greater|stronger|harder|easier|rather)\b.*\bthan\b|\bthe (more|less|smaller|greater|\w+er)\b.*\bthe (more|less|\w+er)\b/, lower),
    has(/\bnot\b.{2,60}\bbut\b|\bnot\b.{2,60};|, not /, lower),
    has(/\b(means?|defined as|called|consists? (in|of)|essence|principle|law|nature of|foundation|function of|characteristic)\b/, lower),
    has(/\b(we|us|our|people|men|man|one|human|society|mind)\b/, lower),
    has(/\b(you|your|thou|thy|thyself)\b/, lower),
    has(/;/, s),
    // causal
    has(/\b(because|since|therefore|thus|hence|consequently|so that|as a result|for this reason|the reason|that is why|in turn|which is why)\b/, lower),
    has(/\b(causes?|leads? to|produces?|creates?|makes?|results? (in|from)|arises?|increases?|depends?|determines?|allows?|enables?|tends?)\b/, lower),
    has(/\b(if|when|whenever|once|unless)\b/, lower),
    has(/\b(effect|cause|process|influence|mechanism|loop|tendency|pressure|incentive)s?\b/, lower),
    // illustrative
    has(/\b(for example|for instance|consider|imagine|suppose|take the case|such as|think of|in one study|in the case of)\b/, lower),
    has(/\b(was|were|had|did)\b/, lower),
    has(/\b\w{3,}ed\b/, lower),
    has(/\b(he|she|his|her|him)\b/, lower),
    has(/\b(king|emperor|general|army|city|war|battle|company|researchers|students|experiment|volunteers|troops)\b/, lower),
    has(/^["“'‘`]/, s),
    // noise
    has(/\b(chapter|section|figure|fig\.|table|diagram|page|pp?\.|vol\.|appendix|footnote|note|edition|published|copyright|isbn|rights reserved|publisher)\b/, lower),
    has(/\b(i|my|me|i'll|i've)\b/, lower),
    has(/\b(shall|will) (now|return|see|look|consider|discuss|come back|take)\b|\blet us\b|\bas (we|i) (have )?(saw|seen|said)\b|\babove\b|\bfollowing\b|\bfollows\b/, lower),
    has(/\?["”']?$/, s),
    has(/\[|\]|\(return\)|\bibid\b|\bop\. cit/, lower),
    has(/[a-z,;:]$/, s),
    has(/^[^A-Z"“'‘]/, s),
    has(/https?:|www\.|\.com\b|@/, lower),
    // dangling openers: sentence leans on something not in the card
    has(/^(this|that|these|those|it|they|he|she|such|here|there|both|its|their|his|her)\b/, lower),
    has(/^(but|and|or|so|yet|however|moreover|also|then|again|finally|nevertheless|still|for|nor)\b/, lower),
    has(/^(the|a|an) \w+/, lower),
    has(/^(when|if|as|while|under|once|in|by|with|during|after|at)\b/, lower),
    cap((s.match(/,/g)?.length ?? 0) / 6),
    cap((s.match(/[.:&;]/g)?.length ?? 0) / 6),
    has(/\b(\w{4,})\b.*\b\1\b/, lower),
  ];
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % HASH;
}

/** Sparse bag of hashed unigrams plus the opening bigram. */
export function sparse(w: string[]): number[] {
  const set = new Set<number>();
  for (const x of w) set.add(hash(x));
  if (w.length > 1) set.add(hash('^' + w[0])).add(hash('^' + w[0] + ' ' + w[1]));
  return [...set];
}

export interface Weights { d: number; c: number; scale: number; w: Int8Array }

/** Softmax over [core, mechanism, example, noise]. */
export function classify(s: string, m: Weights): number[] {
  const w = words(s);
  const x = dense(s, w);
  const sp = sparse(w);
  const norm = 1 / Math.sqrt(sp.length || 1);
  const stride = m.d + HASH;
  const z = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    let a = 0;
    const o = k * stride;
    for (let i = 0; i < m.d; i++) a += m.w[o + i] * x[i];
    let b = 0;
    for (const j of sp) b += m.w[o + m.d + j];
    z[k] = (a + b * norm) * m.scale;
  }
  const mx = Math.max(...z);
  const e = z.map((v) => Math.exp(v - mx));
  const t = e[0] + e[1] + e[2] + e[3];
  return e.map((v) => v / t);
}
