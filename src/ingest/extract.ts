// On-device idea engine. The distilled model scores every sentence as
// core / mechanism / example / noise; this file turns those scores into cards:
//   pick a standalone claim -> find the sentence that explains it ->
//   find the concrete case nearby -> name it -> build a recall question.
import type { Card, Pillar, Quiz, Section } from '../types.ts';
import { cardId } from '../ids.ts';
import { classify, type Weights } from './features.ts';
import { D, SCALE, W64 } from './weights.ts';
import { contentStems, splitSentences, stem, STOP, words } from './text.ts';
import { countPillars, type PillarCounts } from './pillars.ts';

const bin = atob(W64);
const MODEL: Weights = { d: D, c: 4, scale: SCALE, w: Int8Array.from(bin, (c) => c.charCodeAt(0)) };
export const scoreSentence = (s: string) => classify(s, MODEL);

export interface Sent { s: string; p: number[]; st: Set<string>; para: number; pos: number; len: number; head: string; i: number }

const CONNECT = /^(but|and|or|so|yet|thus|hence|therefore|however|moreover|now|then|indeed|also|for|again|finally|nevertheless|still|consequently|accordingly|in short|for this reason|for (?=it is|the)|in fact|of course|in other words|that is|besides|further|furthermore|because|similarly|likewise|on the other hand|on the contrary|as a result|in the same way|in this way|at the same time|first|second|secondly|thirdly|lastly),?\s+/i;
const DANGLING = /^(this|that|these|those|it|they|he|she|such|here|there|both|its|their|his|her|him|them|the (latter|former|same|other|above|following|first|second|third|fourth|last|code|statement|reader|author|input|output) |thou\b|thy\b|thee\b|in (row|column|line|step)|another|other|one of (these|them)|neither|the \w+ (in question|just))\b/i;
const EXPLETIVE = /^it (is|was|has been|seems|takes|requires|may be|must be) (\w+ ){0,4}(that|to|who|when|not)\b|^there (is|are) (no|nothing|only|always|a|an|two|three)\b|^(those|he|they|that) (who|which)\b|^this is (why|how)\b/i;
const REFERS = /\b(as (I|we) (have )?(said|seen|saw|shown|mentioned)|above|below|aforesaid|aforementioned|previous (chapter|section)|this (chapter|section|book|work|paper|treatise|table|figure)|(chapter|figure|fig\.|table|section|page|diagram) ?[\dIVX]|et al)\b/i;

export function polish(s: string): string {
  let t = s.replace(/^\(?\d{1,3}[.)]\s+/, '').replace(/^[IVXLC]+\.\s+/, '').replace(/^[•*–—-]\s*/, '').replace(/\s*\((?:see|cf)[^)]*\)/gi, '').trim();
  for (let i = 0; i < 2; i++) {
    const m = CONNECT.exec(t);
    if (!m || /^(first|second|for|so|that is|now|still)\s/i.test(m[0]) && !m[0].includes(',')) break;
    t = t.slice(m[0].length);
  }
  t = t.replace(/^(we|one|it) (may|can|must|might|could) (therefore |then |also |thus )?(be )?(say|said|conclude|concluded|add|observe|remark) that /i, '').replace(/\s?\[[\d,\s–-]+\]/g, '');
  // Drop a parenthetical "therefore," near the start: it points at a previous sentence.
  t = t.replace(/^(.{3,70}?), (therefore|then|however|indeed|moreover|accordingly|consequently|too|also),/i, '$1');
  const q = (t.match(/[“"]/g)?.length ?? 0) + (t.match(/[”]/g)?.length ?? 0);
  if (q % 2) t = t.replace(/^[“"]|[”"]$/g, '').replace(/^([^“”"]*)[“”"]([^“”"]*)$/, '$1$2');
  t = t.replace(/;$/, '.');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const balanced = (s: string) => (s.match(/\(/g)?.length ?? 0) === (s.match(/\)/g)?.length ?? 0) && (s.match(/\[/g)?.length ?? 0) === (s.match(/\]/g)?.length ?? 0);

const overlap = (a: Set<string>, b: Set<string>) => {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n;
};
export const similarity = (a: Set<string>, b: Set<string>) => overlap(a, b) / (Math.min(a.size, b.size) || 1);

// ---------- naming ----------
const SMALL = new Set('a an the and or of in on to for with by from as at vs'.split(' '));
export const titleCase = (s: string) =>
  s.split(' ').map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
const VERB = /\b(is|are|was|were|has|have|had|can|cannot|may|must|will|should|would|does|do|makes?|means?|becomes?|depends?|requires?|produces?|creates?|leads?|gives?|arises?|consists?|tends?|comes?|begins?|follows?|needs?|works?|shapes?|allows?)\b/;
const TITLE_BAD = /^(it|this|that|these|those|there|he|she|they|we|i|you|one|who|what|which|if|when|as|in|by|for|to|with|not|nothing|everything|all|every|men|people|man|a man|at|on|from|under|after|before|whoever|whatever|no|nor|neither)\b/i;

/** Rough noun test without a tagger: suffixes, and whether a determiner or preposition comes right before the word. */
const nounish = (w: string, core: string) =>
  /(tion|sion|ness|ment|ity|ism|ance|ence|ship|dom|hood|ure|ory|logy)s?$/.test(w) ? 2
    : /(ed|ly|ous|ive|ful|less|able|ible|ic|al)$/.test(w) ? 0.2
      : new RegExp(`\\b(the|a|an|of|in|by|his|our|their|its|with|to the|from|between)\\s+${w}\\b(?! (of|to) be)`, 'i').test(core) || core.toLowerCase().startsWith(w) ? 1.4 : 0.05;

function makeTitle(core: string, head: string, tf: Map<string, number>, surface: Map<string, string>, used: Set<string>): string {
  const cands: string[] = [];
  const v = VERB.exec(core);
  if (v && v.index > 3 && v.index < 60) {
    const subj = core.slice(0, v.index).replace(/^(while|although|though|of all|because|when|if|since|as|in)\s+(the\s+)?/i, '').replace(/^(the|a|an)\s+/i, (m) => (/the/i.test(m) ? 'The ' : '')).replace(/[,;:].*$/, '').trim();
    const n = subj.split(' ').length;
    if (n <= 4 && !/\b(which|that|who|we|made|not|only|there|it|he|you|they|one)\b/i.test(subj) && (n > 1 || nounish(subj.toLowerCase(), '') === 2 || subj.includes('-')) && !TITLE_BAD.test(subj) && contentStems(subj).length) cands.push(titleCase(subj));
  }
  const m = /\b(?:the )?((?:law|principle|paradox|theory|art|power|danger|illusion|problem|nature|cost|limits?|struggle|origin|essence|value|function|spirit) (?:of|for) (?:the )?[a-z-]+(?: [a-z-]+)?)/i.exec(core);
  if (m) {
    const w = m[1].split(' ');
    while (w.length > 3 && STOP.has(w[w.length - 1].toLowerCase())) w.pop();
    if (!STOP.has(w[w.length - 1].toLowerCase())) cands.unshift('The ' + titleCase(w.join(' ')));
  }
  const cleanHead = head.replace(/^(chapter|part|section|book)\s+([\divxlc]+|\w+)\b[.:\s—-]*/i, '').replace(/^[\dIVXLC]+(\.\d+)*[.:)]?\s+/, '').replace(/^(concerning|on|of|how|that)\s+(?=\S+\s+\S)/i, (m) => (/how/i.test(m) ? m : '')).replace(/^(a|an)\s+/i, '').trim();
  if (cleanHead && !/[\d—–\[(]/.test(cleanHead) && cleanHead.split(' ').length <= 7 && contentStems(cleanHead).length && !/^(abstract|introduction|conclusions?|preface|foreword|prologue|epilogue|discussion|results|methods?|background|summary)\b/i.test(cleanHead)) cands.push(titleCase(cleanHead === cleanHead.toUpperCase() ? cleanHead.toLowerCase() : cleanHead));
  for (const c of cands) if (!used.has(c.toLowerCase()) && c.length >= 4 && c.length <= 60) { used.add(c.toLowerCase()); return c; }
  const keys = [...new Set(contentStems(core))].map((s) => [s, (tf.get(s) ?? 1) * nounish(surface.get(s) ?? s, core)] as const).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => surface.get(s) ?? s);
  const order = words(core);
  const pair = keys.slice(0, 2).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  let t = titleCase(pair.join(' and ')) || 'An Idea Worth Keeping';
  if (used.has(t.toLowerCase()) && keys[2]) t = titleCase(`${keys[0]} and ${keys[2]}`);
  used.add(t.toLowerCase());
  return t;
}

// ---------- recall question ----------
const shape = (w: string) => /(tion|sion|ness|ment|ity|ism|ance|ence|ship|ure)s?$/.exec(w)?.[0].replace(/s$/, '') ?? (/(ly)$/.test(w) ? 'ly' : /(ous|ive|ful|less|able|ible|al|ic)$/.test(w) ? 'adj' : /ing$/.test(w) ? 'ing' : /ed$/.test(w) ? 'ed' : /s$/.test(w) ? 's' : '');

function makeQuiz(core: string, vocab: [string, number][], tf: Map<string, number>, seed: number): Quiz | undefined {
  const own = new Set(contentStems(core));
  const cand = [...new Set(core.match(/(?<=[a-z,;] )[a-z][a-z-]{4,}(?=[\s,.;:!?])/g) ?? [])]
    .filter((w) => !STOP.has(w) && shape(w) !== 'ly')
    .map((w) => ({ w, v: (tf.get(stem(w)) ?? 0) + (/(tion|ness|ment|ity|ism|ance|ence)$/.test(w) ? 2 : 0) + core.indexOf(w) / core.length }))
    .sort((a, b) => b.v - a.v);
  for (const { w } of cand.slice(0, 4)) {
    const pool = vocab.filter(([x]) => x !== w && !own.has(stem(x)) && shape(x) === shape(w) && Math.abs(x.length - w.length) <= 4 && /^[aeiou]/.test(x) === /^[aeiou]/.test(w));
    if (pool.length < 2) continue;
    const a = pool[seed % Math.min(pool.length, 12)][0];
    const rest = pool.filter(([x]) => stem(x) !== stem(a));
    if (!rest.length) continue;
    const b = rest[(seed >> 4) % Math.min(rest.length, 12)][0];
    const answerIndex = seed % 3;
    const options = [a, b];
    options.splice(answerIndex, 0, w);
    return { question: `Which word completes the idea? “${core.replace(new RegExp(`(?<=[a-z,;] )${w}(?=[\\s,.;:!?])`), '_____')}”`, options, answerIndex };
  }
}

// ---------- extraction ----------
export interface ExtractCtx { bookId: string; seen: Set<string>[]; titles: Set<string>; order: number; counts: PillarCounts }

/** Every sentence of a section with its scores, and the word counts the rest of the engine needs. */
export function readSection(sec: Section) {
  const sents: Sent[] = [];
  let head = sec.title;
  let total = 0;
  const tf = new Map<string, number>();
  const surf = new Map<string, Map<string, number>>();
  sec.blocks.forEach((b, para) => {
    if (b.h) { head = b.t; return; }
    if (/project gutenberg|all rights reserved|electronic work/i.test(b.t)) return;
    const ss = splitSentences(b.t);
    ss.forEach((s, pos) => {
      const w = words(s);
      total += w.length;
      const st = new Set<string>();
      for (const x of w) if (x.length > 2 && !STOP.has(x)) {
        const k = stem(x);
        st.add(k);
        tf.set(k, (tf.get(k) ?? 0) + 1);
        const f = surf.get(k) ?? surf.set(k, new Map()).get(k)!;
        f.set(x, (f.get(x) ?? 0) + 1);
      }
      sents.push({ s, p: scoreSentence(s), st, para, pos, len: ss.length, head, i: sents.length });
    });
  });
  return { sents, tf, surf, total };
}

/** The sentence as a leaf would show it, or null when it cannot stand alone. */
export function asLeaf(x: Sent): string | null {
  const t = polish(x.s);
  const n = t.length;
  if (n < 38 || n > 300 || !/^[A-Z“"‘]/.test(t) || !/[.!”"’]$/.test(t) || !balanced(t) || /\?/.test(t) || REFERS.test(t) || x.st.size < 3) return null;
  if (DANGLING.test(t) && !EXPLETIVE.test(t)) return null;
  if (/https?:|www\.|\d{3,}/.test(t) || !/[a-z]{3}.*[a-z]{3}/.test(t)) return null;
  if (/\b(I|my|me)\b/.test(t)) return null;
  return t;
}

const peak = (tf: Map<string, number>) => { let m = 1; for (const n of tf.values()) if (n > m) m = n; return Math.log(1 + m); };
/** How much of the section's own vocabulary a sentence carries. */
export function centrality(x: Sent, tf: Map<string, number>, max = peak(tf)) {
  let c = 0;
  for (const k of x.st) c += Math.log(tf.get(k)!) / max;
  return c / (Math.sqrt(x.st.size) * 1.6);
}

export function extractSection(sec: Section, ctx: ExtractCtx, pillar: Pillar, limit = 8): Card[] {
  const { sents, tf, surf, total } = readSection(sec);
  if (total < 60) return [];
  const surface = new Map([...surf].map(([k, f]) => [k, [...f].sort((a, b) => b[1] - a[1])[0][0]]));
  const vocab = [...surf].flatMap(([, f]) => [...f]).filter(([w]) => w.length > 4 && !w.includes("'") && !w.includes('’')).sort((a, b) => b[1] - a[1]).slice(0, 220);
  const maxTf = peak(tf);

  const scored = sents
    .map((x) => {
      const t = asLeaf(x);
      if (!t || x.p[3] > 0.55) return null;
      const n = t.length;
      const central = centrality(x, tf, maxTf);
      const score = x.p[0] * 1.5 - x.p[3] * 0.7 - x.p[2] * 0.35 + 0.45 * central
        + (x.pos === 0 ? 0.12 : 0) + (x.pos === x.len - 1 && x.len > 2 ? 0.08 : 0)
        + (n >= 55 && n <= 170 ? 0.18 : n > 220 ? -0.2 : 0) - 0.09 * Math.min(3, t.slice(1).match(/[ (][A-Z][a-z]+/g)?.length ?? 0) - (/\b(this|these|those|such)\b/i.test(t) ? 0.14 : 0) - (/\b(was|were|had)\b/.test(t) ? 0.16 : 0) - (/\b(he|she|him|her|his)\b/i.test(t) && !/\b(man|prince|who|person|one|leader|ruler|general)\b/i.test(t) ? 0.25 : 0);
      return { x, t, score };
    })
    .filter((v): v is NonNullable<typeof v> => !!v)
    .sort((a, b) => b.score - a.score);

  // Very long books get fewer cards per chapter, so the deck stays readable.
  const want = Math.min(ctx.order > 120 ? 2 : ctx.order > 60 ? 4 : limit, Math.max(1, Math.round(total / 450)));
  const used = new Set<number>();
  const cards: Card[] = [];
  const picks: typeof scored = [];
  for (const c of scored) {
    if (picks.length >= want || c.score < 0.5) break;
    if (picks.some((p) => Math.abs(p.x.i - c.x.i) < 4)) continue; // spread across the chapter
    if (ctx.seen.some((s) => similarity(s, c.x.st) > 0.6)) continue; // near-duplicate elsewhere in the book
    picks.push(c);
    ctx.seen.push(c.x.st);
    used.add(c.x.i);
  }
  picks.sort((a, b) => a.x.i - b.x.i);

  for (const { x, t } of picks) {
    const near = (lo: number, hi: number) => sents.slice(Math.max(0, x.i + lo), x.i + hi + 1).filter((y) => !used.has(y.i) && y.head === x.head && y.s.length > 40 && y.s.length < 340 && balanced(y.s) && !REFERS.test(y.s) && y.p[3] < 0.5 && /^[A-Z“"'‘]/.test(y.s) && /[.!”"'’]$/.test(y.s) && !/https?:/.test(y.s) && similarity(y.st, x.st) < 0.85);
    const mech = near(-3, 5)
      .map((y) => ({ y, v: y.p[1] + 0.35 * y.p[0] + 0.12 * Math.min(3, overlap(y.st, x.st)) - 0.05 * Math.abs(y.i - x.i) + (y.i > x.i ? 0.12 : 0) - (DANGLING.test(polish(y.s)) && y.i !== x.i + 1 ? 0.25 : 0) - (/\?/.test(y.s) ? 0.4 : 0) }))
      .sort((a, b) => b.v - a.v)[0];
    if (mech && mech.v > 0.42) used.add(mech.y.i); 
    const ex = near(-4, 10)
      .map((y) => ({ y, v: y.p[2] + 0.1 * Math.min(3, overlap(y.st, x.st)) - 0.03 * Math.abs(y.i - x.i) + (y.i > x.i ? 0.08 : 0) - (DANGLING.test(polish(y.s)) && y.i !== x.i + 1 ? 0.2 : 0) }))
      .sort((a, b) => b.v - a.v)[0];
    if (ex && ex.v > 0.48) used.add(ex.y.i);
    const title = makeTitle(t, x.head, tf, surface, ctx.titles);
    const tags = [...x.st].sort((a, b) => (tf.get(b) ?? 0) - (tf.get(a) ?? 0)).slice(0, 4).map((k) => surface.get(k) ?? k);
    const own = countPillars(t + ' ' + (mech ? mech.y.s : ''));
    const best = (Object.keys(own) as Pillar[]).reduce((a, b) => (own[b] > own[a] ? b : a), pillar);
    const id = cardId(ctx.bookId, title, t);
    cards.push({
      id, bookId: ctx.bookId, title, core: t, tags, chapter: sec.chapter, order: ctx.order++, engine: 'local',
      pillar: own[best] >= own[pillar] + 3 ? best : pillar,
      mechanism: mech && mech.v > 0.42 ? polish(mech.y.s) : undefined,
      example: ex && ex.v > 0.48 ? polish(ex.y.s) : undefined,
      quiz: makeQuiz(t, vocab, tf, parseInt(id.slice(0, 7), 16)),
    });
  }
  return cards;
}

/** 600-1,000 word chunks, split on subheadings first, one paragraph of overlap. Low-signal chunks are dropped. */
export function chunkSection(sec: Section): { text: string; words: number; sec: Section }[] {
  const out: { text: string; words: number; sec: Section }[] = [];
  let cur: Section['blocks'] = [], n = 0;
  const flush = (carry: boolean) => {
    const paras = cur.filter((b) => !b.h);
    if (n >= 60) {
      const sample = paras.flatMap((b) => splitSentences(b.t)).slice(0, 40).map(scoreSentence);
      const noise = sample.reduce((a, p) => a + p[3], 0) / (sample.length || 1);
      if (noise < 0.62) out.push({ text: cur.map((b) => (b.h ? `## ${b.t}` : b.t)).join('\n\n'), words: n, sec: { ...sec, blocks: cur } });
    }
    const last = paras[paras.length - 1];
    cur = carry && last && last.t.length < 1500 ? [last] : [];
    n = cur.length ? last.t.split(' ').length : 0;
  };
  for (const b of sec.blocks) {
    if (b.h && n >= 600) flush(false);
    cur.push(b);
    if (!b.h) n += b.t.split(' ').length;
    if (n >= 900) flush(true);
  }
  if (n >= 60) flush(false);
  return out;
}
