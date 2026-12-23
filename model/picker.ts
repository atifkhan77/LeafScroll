// Trains the leaf picker (src/ingest/pick-weights.ts) in two steps:
//   teacher  a graded logistic model on two sentence encoders, fitted to the grades in model/picks.tsv
//   student  a linear model over the features in src/ingest/picker.ts, fitted to the teacher's scores on ungraded sentences
// The encoders run here only. The app ships the student: one int8 per word bucket.
//
//   node model/picker.ts <work dir> --fold 0..4   cross-validate on one fifth of the training books (prints JSON scores)
//   node model/picker.ts <work dir> --write       train on every training book and write the weights
//   node model/picker.ts --test                   score the shipped weights on the books no model was trained on
// See model/PICKER.md for the work dir.
import { readFileSync, writeFileSync } from 'node:fs';
import { scoreSentence } from '../src/ingest/extract.ts';
import { BUCKETS, bucket, pickBuckets, pickDense, pickScore, type PickInput, type PickWeights } from '../src/ingest/picker.ts';
import { words } from '../src/ingest/text.ts';

export const HELD_OUT = ['mill', 'smiles', 'lipp', 'schopen', 'plos_rules', 'plos_persp'];
interface Row extends PickInput { y: number; book: string; g: string; s: string; d: number[]; b: number[]; e: Float32Array[]; old: number }
const has = (re: RegExp, s: string) => re.test(s);

/** The hand-tuned formula the picker replaced: the baseline. */
function formula(r: PickInput): number {
  const { t, p } = r, n = t.length;
  if (p[3] > 0.55) return -9;
  return p[0] * 1.5 - p[3] * 0.7 - p[2] * 0.35 + 0.45 * r.central + (r.pos === 0 ? 0.12 : 0) + (r.pos === r.len - 1 && r.len > 2 ? 0.08 : 0)
    + (n >= 55 && n <= 170 ? 0.18 : n > 220 ? -0.2 : 0) - 0.09 * Math.min(3, t.slice(1).match(/[ (][A-Z][a-z]+/g)?.length ?? 0)
    - (has(/\b(this|these|those|such)\b/i, t) ? 0.14 : 0) - (has(/\b(was|were|had)\b/, t) ? 0.16 : 0)
    - (has(/\b(he|she|him|her|his)\b/i, t) && !has(/\b(man|prince|who|person|one|leader|ruler|general)\b/i, t) ? 0.25 : 0);
}
function load(f: string | URL): Row[] {
  return readFileSync(f, 'utf8').trimEnd().split('\n').map((l) => {
    const [y, book, g, pos, len, c, t, prev, next, s] = l.split('\t');
    const x: PickInput = { t, prev, next, p: scoreSentence(s), central: +c, pos: +pos, len: +len };
    const w = words(t);
    return { ...x, y: +y, book, g, s, d: pickDense(x, w), b: pickBuckets(w), e: [], old: formula(x) };
  });
}
const floats = (f: string) => { const b = readFileSync(f); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const sig = (z: number) => 1 / (1 + Math.exp(-z));
const target = (r: Row) => [0, 0.6, 1][r.y];

function moments(rows: Row[]) {
  const D = rows[0].d.length, mean = new Array<number>(D).fill(0), sd = new Array<number>(D).fill(0);
  for (const r of rows) r.d.forEach((v, i) => (mean[i] += v / rows.length));
  for (const r of rows) r.d.forEach((v, i) => (sd[i] += (v - mean[i]) ** 2 / rows.length));
  return { mean, sd: sd.map((v) => Math.sqrt(v) || 1) };
}

/** Full-batch Adam on the dense features plus one encoder. */
function teacher(rows: Row[], enc: number, l2 = 100, iters = 120) {
  const { mean, sd } = moments(rows), D = mean.length, P = D + 385;
  const vec = (r: Row) => { const v = new Float64Array(P); for (let i = 0; i < D; i++) v[i] = (r.d[i] - mean[i]) / sd[i]; v[D] = 1; for (let i = 0; i < 384; i++) v[D + 1 + i] = r.e[enc][i] * 10; return v; };
  const dot = (v: Float64Array) => { let z = 0; for (let i = 0; i < P; i++) z += W[i] * v[i]; return z; };
  const W = new Float64Array(P), M = new Float64Array(P), V = new Float64Array(P);
  const X = rows.map((r) => ({ v: vec(r), t: target(r) }));
  for (let t = 1; t <= iters; t++) {
    const G = new Float64Array(P);
    for (const { v, t: y } of X) { const g = sig(dot(v)) - y; for (let i = 0; i < P; i++) G[i] += g * v[i]; }
    const lr = 0.05 * (1 - t / (iters + 1));
    for (let i = 0; i < P; i++) {
      const g = G[i] + (i === D ? 0 : l2 * W[i]);
      M[i] = 0.9 * M[i] + 0.1 * g; V[i] = 0.999 * V[i] + 0.001 * g * g;
      W[i] -= (lr * M[i] / (1 - 0.9 ** t)) / (Math.sqrt(V[i] / (1 - 0.999 ** t)) + 1e-8);
    }
  }
  return (r: Row) => dot(vec(r));
}

/** Adagrad on 8-dimensional word vectors, started from GloVe so rare words inherit from similar ones, then collapsed to one number per bucket. */
function student(data: { r: Row; t: number }[], dir: string, epochs = 8): PickWeights {
  const dim = 8, L2 = 1e-5, drop = 0.2, { mean, sd } = moments(data.slice(0, 6000).map((q) => q.r)), D = mean.length, N = D + dim;
  let seed = 3; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const E = Float64Array.from({ length: BUCKETS * dim }, () => (rnd() - 0.5) * 0.1), S = new Float64Array(N);
  const vocab: string[] = JSON.parse(readFileSync(`${dir}/vec/words.json`, 'utf8')), glove = floats(`${dir}/vec/pca32.bin`);
  for (let i = vocab.length - 1; i >= 0; i--) for (let j = 0, o = bucket(vocab[i]) * dim; j < dim; j++) E[o + j] = glove[i * 32 + j] * 0.35;
  const e2 = new Float64Array(E.length).fill(1e-2), s2 = new Float64Array(N).fill(1e-2), v = new Float64Array(N), on = new Float64Array(N);
  let bias = -1.2, b2 = 1e-2;
  const order = data.map((_, i) => i);
  for (let ep = 0; ep < epochs; ep++) {
    const lr = 0.05 * (1 - ep / epochs);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const q of order) {
      const { r, t } = data[q], k = 1 / Math.sqrt(r.b.length || 1);
      v.fill(0);
      for (let i = 0; i < D; i++) v[i] = Math.max(-4, Math.min(4, (r.d[i] - mean[i]) / sd[i]));
      for (const b of r.b) for (let j = 0; j < dim; j++) v[D + j] += E[b * dim + j] * k;
      let z = bias;
      for (let i = 0; i < N; i++) { on[i] = rnd() < drop ? 0 : 1 / (1 - drop); v[i] *= on[i]; z += S[i] * v[i]; }
      const g = sig(z) - t;
      const back = Array.from({ length: dim }, (_, j) => g * S[D + j] * on[D + j] * k);
      b2 += g * g; bias -= lr * g / Math.sqrt(b2);
      for (let i = 0; i < N; i++) if (v[i]) { const gg = g * v[i] + L2 * S[i]; s2[i] += gg * gg; S[i] -= lr * gg / Math.sqrt(s2[i]); }
      for (const b of r.b) for (let j = 0, o = b * dim; j < dim; j++) { const gg = back[j] + L2 * E[o + j]; e2[o + j] += gg * gg; E[o + j] -= lr * gg / Math.sqrt(e2[o + j]); }
    }
  }
  const flat = Float64Array.from({ length: BUCKETS }, (_, b) => { let a = 0; for (let j = 0; j < dim; j++) a += S[D + j] * E[b * dim + j]; return a; });
  // Clip the few extreme buckets so the rest keep their resolution.
  const top = [...flat].map(Math.abs).sort((a, b) => a - b)[Math.floor(BUCKETS * 0.9995)], scale = top / 127;
  return { dense: [...S.slice(0, D)], mean, sd, bias, scale, table: Int8Array.from(flat, (a) => Math.max(-127, Math.min(127, Math.round(a / scale)))) };
}

/** What the reader sees: the two best sentences of each run of about 18. */
export function report(rows: Row[], score: number[]) {
  const groups = new Map<string, { y: number; s: number }[]>();
  rows.forEach((r, i) => { const k = r.book + r.g; groups.set(k, [...(groups.get(k) ?? []), { y: r.y, s: score[i] }]); });
  const top = [...groups.values()].map((g) => g.sort((a, b) => b.s - a.s).slice(0, 2));
  const all = top.flat(), f = (n: number) => +n.toFixed(3);
  let s = 0, n = 0;
  rows.forEach((a, i) => a.y && rows.forEach((b, j) => { if (!b.y && a.book === b.book) { n++; s += score[i] > score[j] ? 1 : score[i] === score[j] ? 0.5 : 0; } }));
  return { picks: all.length, grade: f(all.reduce((a, v) => a + v.y, 0) / all.length), usable: f(all.filter((v) => v.y).length / all.length), strong: f(all.filter((v) => v.y > 1).length / all.length), auc: f(s / n), perGroup: top.map((g) => g.reduce((a, v) => a + v.y, 0)) };
}

const args = process.argv.slice(2);
const graded = load(new URL('./picks.tsv', import.meta.url));
const grouped = (r: Row) => r.g !== 'x'; // batch 2 was drawn as single sentences, so it trains but is never ranked
if (args[0] === '--test') {
  const W = (await import('../src/ingest/pick-weights.ts')).PICK;
  const rows = graded.filter((r) => HELD_OUT.includes(r.book));
  const a = report(rows, rows.map((r) => r.old)), b = report(rows, rows.map((r) => pickScore(r, W)));
  const diff = b.perGroup.map((v, i) => v - a.perGroup[i]);
  let seed = 1, worse = 0; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 10000; i++) { let s = 0; for (let j = 0; j < diff.length; j++) s += diff[Math.floor(rnd() * diff.length)]; if (s <= 0) worse++; }
  const share = rows.filter((r) => r.y).length / rows.length;
  console.log(`held-out books: ${rows.length} sentences, ${diff.length} groups; random pick usable ${share.toFixed(3)}`);
  for (const [n, { perGroup: _, ...m }] of [['formula', a], ['picker', b]] as const) console.log(n.padEnd(8), JSON.stringify(m));
  console.log(`groups better/same/worse: ${diff.filter((d) => d > 0).length}/${diff.filter((d) => !d).length}/${diff.filter((d) => d < 0).length}; bootstrap chance the picker is no better: ${(worse / 10000).toFixed(3)}`);
} else {
  const dir = args[0], fold = args[1] === '--fold' ? +args[2] : -1;
  const train = graded.filter((r) => !HELD_OUT.includes(r.book)), books = [...new Set(train.filter(grouped).map((r) => r.book))];
  const out = new Set(books.filter((_, i) => i % 5 === fold));
  const pool: Row[] = [];
  for (const set of ['u', 'v']) for (let k = 0; k < 6; k++) {
    const [a, b] = ['m', 'b'].map((m) => floats(`${dir}/enc/${set === 'u' ? m : 'v' + m}${k}.bin`));
    load(`${dir}/enc/${set}${k}.tsv`).forEach((r, i) => { r.e = [a, b].map((q) => q.subarray(i * 384, i * 384 + 384)); pool.push(r); });
  }
  if (pool.some((r) => HELD_OUT.includes(r.book))) throw new Error('a held-out book is in the pool');
  const at = new Map(pool.map((r) => [r.book + r.s, r.e])), enc = ['mini', 'bge'].map((m) => floats(`${dir}/enc/${m}.bin`));
  // Encodings of the first batch follow the order of picks.tsv.
  graded.forEach((r, i) => (r.e = grouped(r) ? enc.map((q) => q.subarray(i * 384, i * 384 + 384)) : at.get(r.book + r.s)!));
  const fit = train.filter((r) => !out.has(r.book)), T = [0, 1].map((e) => teacher(fit, e)), soft = (r: Row) => sig(0.65 * (T[0](r) + T[1](r)));
  const data = [...pool.filter((r) => !out.has(r.book)).map((r) => ({ r, t: soft(r) })), ...fit.flatMap((r) => Array(3).fill({ r, t: 0.5 * target(r) + 0.5 * soft(r) }))];
  const W = student(data, dir);
  if (fold >= 0) {
    const te = train.filter((r) => grouped(r) && out.has(r.book));
    console.log(JSON.stringify(te.map((r) => [train.indexOf(r), pickScore(r, W)])));
  } else {
    // Same share of candidates passes as under the old formula's cut-off of 0.5, so decks keep their size.
    const g = train.filter(grouped), pass = g.filter((r) => r.old >= 0.5).length;
    const cut = g.map((r) => pickScore(r, W)).sort((a, b) => b - a)[pass - 1];
    const nums = (a: ArrayLike<number>) => `[${Array.from(a, (v) => +v.toPrecision(5))}]`;
    writeFileSync(new URL('../src/ingest/pick-weights.ts', import.meta.url), `// Generated by model/picker.ts - do not edit.
import type { PickWeights } from './picker.ts';
export const PICK_MIN = ${cut.toFixed(3)};
export const PICK: PickWeights = {
  dense: ${nums(W.dense)},
  mean: ${nums(W.mean)},
  sd: ${nums(W.sd)},
  bias: ${W.bias.toFixed(5)}, scale: ${W.scale.toPrecision(6)},
  table: Int8Array.from(atob('${Buffer.from(W.table.buffer).toString('base64')}'), (c) => c.charCodeAt(0)),
};
`);
    console.log(`trained on ${fit.length} graded and ${pool.length} ungraded sentences; ${pass}/${g.length} pass the cut-off ${cut.toFixed(3)}`);
  }
}
