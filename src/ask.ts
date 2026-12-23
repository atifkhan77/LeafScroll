// Matches a plain-language dilemma to leaves the reader has already planted.
// Weighted evidence against an absolute bar: a wrong card costs more trust than an empty answer.
import type { Card, TreeNode } from './types.ts';
import { CONCEPTS } from './ask-concepts.ts';
import { SITUATIONS } from './ask-situations.ts';
import { STOP, stem } from './ingest/text.ts';

export interface Match { card: Card; score: number; /** Words of the reader's own question that led here. */ because: string[]; graft?: string }

// ---- Word roots. `stem` is light by design; here "envious" must meet "envy" and "losing" must meet "loss".

const IRREGULAR = new Map<string, string>();
for (const group of `loss lose lost loses losing losses loser|win won winning winner|fight fought fighting|choice choose chose chosen choosing
  decision decide decided deciding decisive|grow grew grown growth|spend spent|buy bought|sell sold selling|teach taught|break broke broken
  anger angry angrily|hunger hungry|pride proud|wisdom wise|freedom free|strength strong strengthen|success succeed successful|compare comparison
  perception perceive perceived|jealous jealousy|anxious anxiety|curious curiosity|ambition ambitious|generous generosity|courage courageous
  action act acting|habit habitual|late later lateness|risk risky risks|die died death dying dead|pay paid payment|lie lied lying liar|begin began begun
  steal stole stolen|hide hid hidden|leave left leaving|hurt hurting|quit quitting|deceive deception deceit|persuade persuasion
  tired tiring tire|career|engineer engineers|tradition traditions traditional|species|outdoor outdoors|shower showers|business businesses|rational|authority|hardship|helpless|friendless
  apartment|general|meaning|passion|university|universe`.split(/[|\n]/)) {
  const g = group.trim().split(/\s+/);
  for (const w of g) IRREGULAR.set(w, g[0]);
}

const SUFFIX: [string, number][] = [
  ['ization', 4], ['ation', 4], ['itive', 4], ['ition', 4], ['ability', 4], ['ment', 4], ['ness', 3], ['ship', 4], ['less', 4], ['able', 4], ['ible', 4],
  ['ance', 4], ['ence', 4], ['ful', 4], ['ity', 4], ['ive', 4], ['ism', 4], ['ize', 4], ['ise', 4], ['ist', 4], ['ous', 4], ['ion', 5],
  ['ant', 5], ['ent', 5], ['al', 5], ['ly', 4], ['er', 4], ['or', 4],
];

function root(word: string): string {
  let w = IRREGULAR.get(word);
  if (w) return w;
  w = word;
  const m = /^(.*[aeiouy].*[^aeiou])(?:ing|ed)$/.exec(w);
  if (/[^aeiou]ied$/.test(w)) w = w.slice(0, -3) + 'y';
  else if (m && m[1].length > 2) {
    w = m[1];
    if (w.length > 3 && /([bdgmnprt])\1$/.test(w) || w.length > 5 && w.endsWith('ll')) w = w.slice(0, -1);
    else if (/^[^aeiou]+[aeiou][^aeiouwxy]$/.test(w)) w += 'e';
  } else w = stem(w);
  for (let pass = 0; pass < 3; pass++) {
    const known = IRREGULAR.get(w);
    if (known) return known;
    if (w.length > 6 && w.endsWith('ious')) { w = w.slice(0, -4) + 'y'; continue; }
    const hit = SUFFIX.find(([s, min]) => w!.length >= s.length + min && w!.endsWith(s));
    if (!hit) break;
    w = w.slice(0, -hit[0].length).replace(/i$/, 'y');
  }
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  return IRREGULAR.get(w) ?? w;
}

const TOKEN = /[a-z]+(?:['’][a-z]+)?/gi;
const FILLER = new Set('making self really actually maybe lot lots okay hey hello hi thanks thank please yes yeah got getting going gonna wanna dont cant wont im ive isnt didnt doesnt shouldnt couldnt wouldnt thats whats lets'.split(' '));
const memo = new Map<string, string>();
/** Root of a content word, or '' for a word that carries nothing. Remembered: books repeat their words. */
function contentRoot(token: string): string {
  let r = memo.get(token);
  if (r === undefined) {
    if (memo.size > 60_000) memo.clear();
    memo.set(token, (r = findRoot(token)));
  }
  return r;
}
function findRoot(token: string): string {
  let w = token.toLowerCase().replace('’', "'");
  const cut = w.indexOf("'");
  if (cut > 0) w = w.slice(0, w.endsWith("n't") ? -3 : cut);
  return w.length < 3 || STOP.has(w) || FILLER.has(w) ? '' : root(w);
}
const tokens = (s: string) => s.match(TOKEN) ?? [];

// ---- How much a word says. A fixed background, because rarity inside a tree of five leaves means nothing.

const rootSet = (s: string) => new Set(s.trim().split(/\s+/).map(root));
/** Words found in almost any question or any book. */
const COMMON = rootSet(`people person someone somebody anyone everyone everybody anybody nobody everything anything time times day days today tomorrow tonight yesterday
  week weeks month months year years hour hours minute minutes moment morning evening night weekend work works job life live living world way ways home house place places
  thing want wants wanted need needs needed feel feels feeling felt think thinking thought know knew known tell told ask asked asks asking answer question questions talk talking
  speak word words find found finding look looks looking seen seeing watch hear heard keep keeps kept keeping start started starting stop stopped stopping try tried trying
  help helps helped helping come comes came coming leave turn turns turned bring brought hold held happen happens happened call called run running move moves moved show shows showed
  let set sets stand sit stay stays end ends ended begin side hand hands head eye eyes face back front part parts kind kinds sort type form point fact case number
  name line idea ideas example reason reasons way matter matters mean means meant right wrong best better worst worse bad big small large high low old young early late
  easy easily hard full whole real true sure able possible likely general common simple clear short quick quickly fast slow slowly soon later ago always sometimes usually
  probably enough extra important nice fine happy sad love like hate friend friends family mother father parent parents mom dad brother sister wife husband son daughter child children kid kids
  boy girl woman women guy boss manager director directly colleague coworker team office company business school money pay buy sell cost price free
  read reading write writing wrote written book story eat food drink water room door car road city country open close add adds added change changes changed
  different same another next last build built use using used advice problem problems issue situation deal handle
  hope believe understand remember forget learn learning play plan plans follow lead leads left grow bit half couple pair ten hundred thousand
  begins expect expected wait waiting send sent email message meet meeting group public private stuff supposed constantly completely entirely suddenly drive drives driving driver`);
/** Real ideas, but also everyday filler: they support a match and cannot make one. */
const VAGUE = rootSet(`control action power design structure choice practice balance character language value values art technology system systems knowledge
  trade context meaning labour labor experience skill success effect result cause history nature human mind body state order law rule rules
  model measure score step original picture image list market markets product customer client project strong strength fight win lose loss break
  care worry decision quality level amount future past present natural social political personal single environment action`);

/** Errands, not dilemmas. "My engine is losing power, what is the risk" should not find an idea about risk. */
const ERRAND = rootSet(`recipe cook cooking bake baking oven boil fry roast grill pan flour butter sugar cake pasta sauce chicken soup onion garlic egg eggs rice dough
  engine brake brakes tyre tyres gearbox clutch mechanic carburetor radiator dashboard battery plumber faucet tap leak drain screwdriver drill
  weather forecast rain raining snow sunny umbrella temperature celsius fahrenheit
  wifi router printer password reboot reinstall install laptop charger bluetooth browser spreadsheet excel python javascript javascript
  flight airport hotel restaurant visa passport train bus ticket parking
  capital kilometres kilometers miles convert translate translation spell timezone football movie movies song lyrics netflix headache fever dosage laundry detergent stain vacuum wash`);

/** Everyday words that say the same thing. They bridge a question to the leaf's own text, on-device leaves included. */
const ALIKE = new Map<string, string[]>();
for (const group of `fault flaw criticism|colleague coworker peer teammate|late overdue behind schedule delay deadline|hire recruit newcomer|afraid fear scared alarm
  jealous envy resent|angry fury rage|argue quarrel dispute|rival competitor enemy|salary wage raise|luck fortune chance|difficult hardship adversity setback obstacle
  brave courage bold|coward cowardice|lie deceive|proof evidence|danger risk threat|wealth rich luxury|poor poverty|plan prepare|routine habit|certain confident
  upset insult contempt|rewrite redesign|bloated complex complicated|trait character|praise compliment|revenge vengeance|crowd mob faction clique|debt loan borrow owe
  lonely solitude alone isolated|grief mourn sorrow|patient patience|hurry haste rush|tired exhausted weary|crash fall collapse|illness disease sick|goal aim ambition|duty obligation`.split(/[|\n]/)) {
  const g = [...rootSet(group)];
  for (const w of g) ALIKE.set(w, [...(ALIKE.get(w) ?? []), ...g.filter((x) => x !== w)]);
}

const weightOf = (r: string) => (COMMON.has(r) ? 0.25 : VAGUE.has(r) ? 0.6 : 1);

// ---- Index. Cards never change once made, so each is read once.

const TAG = 1, TITLE = 0.95, GRAFT = 1, CORE = 0.7, MECHANISM = 0.5, QUIZ = 0.6, EXAMPLE = 0.4;
interface Leaf { at: Map<string, number>; /** Tag, and how central it is to the leaf. */ tags: Map<string, number>; cues: Cues }
/** Situations. Every slot of a cue must be met, by any of its words. Kept by word, so a leaf is read in one pass over the question. */
interface Cues { slots: number[]; at: Map<string, [cue: number, slot: number][]> }
const leaves = new WeakMap<Card, Leaf>();

function put(at: Map<string, number>, text: string | undefined, w: number) {
  if (!text) return;
  for (const t of tokens(text)) {
    const r = contentRoot(t);
    if (!r) continue;
    const had = at.get(r);
    // Said again in another field, a word is a theme and not a passing mention.
    if (had === undefined) at.set(r, w);
    else if (had !== w) at.set(r, Math.min(1, Math.max(had, w) + 0.1));
  }
}
const rootsIn = (s: string) => tokens(s).map(contentRoot);
const tagKey = (t: string) => t.toLowerCase().trim().split(/[\s-]+/).map(root).join('-');

/** Words that carry nothing alone still count inside a cue: "no", "too" and "one" often are the situation. */
const cueRoot = (w: string) => contentRoot(w) || w.toLowerCase();
const cueOf = (cue: string) => cue.trim().split(/\s+/).map((slot) => new Set(slot.split('/').flatMap((w) => w.match(TOKEN) ?? []).filter((w) => !EMPTY.has(w.toLowerCase())).map(cueRoot))).filter((s) => s.size);
const EMPTY = new Set(['a', 'an', 'the', 'my', 'our', 'your', 'i', 'me', 'we', 'to', 'of', 'in', 'on', 'at', 'for', 'and', 'is', 'am', 'are', 'was', 'it', 'be', 'or', 'with']);

const NONE: Cues = { slots: [], at: new Map() };
function readCues(list: string[]): Cues {
  const out: Cues = { slots: [], at: new Map() };
  for (const slots of list.map(cueOf)) if (slots.length > 1) {
    const cue = out.slots.push(slots.length) - 1;
    slots.forEach((words, slot) => { for (const w of words) (out.at.get(w) ?? out.at.set(w, []).get(w)!).push([cue, slot]); });
  }
  return out;
}
const starters = new Map<string, Cues>();
const starter = (title: string) => starters.get(title) ?? (starters.set(title, SITUATIONS[title] ? readCues(SITUATIONS[title].split(',')) : NONE), starters.get(title)!);

function leafOf(c: Card): Leaf {
  let l = leaves.get(c);
  if (!l) {
    const at = new Map<string, number>();
    // On-device tags are frequent words of the passage, not chosen labels.
    put(at, c.tags.join(' '), c.engine === 'local' ? 0.85 : TAG);
    put(at, c.title, TITLE);
    put(at, c.core, CORE);
    put(at, c.mechanism, MECHANISM);
    put(at, c.example, EXAMPLE);
    // The seed and Claude questions are everyday situations. On-device ones repeat the passage.
    if (c.engine !== 'local') put(at, c.quiz?.question, QUIZ);
    // A tag the title names is what the leaf is about. One its text never mentions is a looser label.
    const title = rootsIn(c.title), core = rootsIn(c.core), tags = new Map<string, number>();
    for (const t of c.tags) {
      const key = tagKey(t), named = (text: string[]) => key.split('-').every((k) => text.includes(k));
      tags.set(key, named(title) ? 1.25 : named(core) ? 1.05 : 0.9);
    }
    leaves.set(c, (l = { at, tags, cues: c.when ? readCues(c.when) : c.engine === 'local' ? NONE : starter(c.title) }));
  }
  return l;
}

type Concepts = Record<string, string>;
const conceptIndexes = new WeakMap<Concepts, Map<string, Set<string>>>();
/** Everyday word root to the tags it points at. */
function conceptIndex(c: Concepts) {
  let ix = conceptIndexes.get(c);
  if (!ix) {
    ix = new Map();
    for (const [tag, list] of Object.entries(c)) {
      const key = tagKey(tag);
      for (const t of tokens(list)) {
        const r = contentRoot(t);
        if (r) (ix.get(r) ?? ix.set(r, new Set()).get(r)!).add(key);
      }
    }
    conceptIndexes.set(c, ix);
  }
  return ix;
}

// ---- Matching

const CUE = 1.6, BAR = 1.5, PHRASE = 0.6, KEEP = 0.75, MAX_CHARS = 4000, RARITY_FROM = 30;

/** "How do I plant tomatoes?" wants a fact, not a perspective, unless the asker is in it. */
const LOOKUP = /^\s*(how (do|does|can|long|many|much|far|to)|what(['’]s| is| are| was| size| time| kind| software| does)|where|who|when|which|can you|do i need|is the)\b/i;
const INWARD = /\b(myself|feel|feeling|keep|being|always|never|ashamed|afraid|worried|deal with|cope|dilemma)\b/i;

interface Term { r: string; typed: string; w: number; alike?: string[]; tags?: Set<string>; conceptW: number }

function readQuestion(q: string, concepts: Concepts) {
  const ix = conceptIndex(concepts), terms = new Map<string, Term>();
  const all = tokens(q.slice(0, MAX_CHARS));
  for (const typed of all) {
    const r = contentRoot(typed);
    if (!r || terms.has(r)) continue;
    const w = weightOf(r), tags = ix.get(r);
    // A word listed under many tags says little about any one of them. Curation lifts common words a little.
    const conceptW = tags ? 0.85 * Math.max(w, 0.5) * Math.max(0.7, 1 - 0.06 * (tags.size - 1)) : 0;
    terms.set(r, { r, typed, w, alike: ALIKE.get(r), tags, conceptW });
  }
  const said = new Map<string, string>();
  for (const t of all) if (!said.has(cueRoot(t))) said.set(cueRoot(t), t);
  // A starter cue lists its own alternatives. One Claude wrote is a single phrasing, so synonyms may stand in.
  const alike = new Map(said);
  for (const [r, t] of said) for (const x of ALIKE.get(r) ?? []) if (!alike.has(x)) alike.set(x, t);
  return { terms: [...terms.values()], order: all.map(contentRoot), length: all.length, said, alike };
}

/** How well the question fits the leaf's situations, and the words that show it. A long cue may miss one slot. */
function fit({ slots, at }: Cues, said: Map<string, string>, why: string[]) {
  const met = new Map<number, Map<number, string>>();
  if (slots.length) for (const [r, typed] of said) {
    let last = -1; // one word fills one slot of a cue
    for (const [cue, slot] of at.get(r) ?? []) {
      if (cue === last) continue;
      const m = met.get(cue) ?? met.set(cue, new Map()).get(cue)!;
      if (m.has(slot) || [...m.values()].includes(typed)) continue;
      m.set(slot, typed);
      last = cue;
    }
  }
  let fits = 0;
  for (const [cue, m] of met) {
    const full = m.size === slots[cue];
    if (!full && !(slots[cue] > 2 && m.size === slots[cue] - 1)) continue;
    // Words that say little need company: "get" and "out" do not make a situation.
    let says = 0;
    for (const w of m.values()) { const r = contentRoot(w); says += r ? weightOf(r) : 0.1; }
    const whole = full && says >= 0.6;
    if (!whole && says < 1) continue;
    // Several half-met cues never add up to a met one.
    fits = whole ? (fits >= CUE ? fits + 0.4 : CUE) : Math.max(fits, CUE / 2);
    why.push(...m.values());
  }
  return fits;
}

/** Two telling words side by side in both ("credit score") say more than the same two apart. */
function sharesPhrase(c: Card, graft: string | undefined, pairs: Set<string>) {
  if (!pairs.size) return false;
  return [c.title, c.core, c.mechanism, c.example, graft].some((text) => {
    if (!text) return false;
    const r = rootsIn(text);
    return r.some((x, i) => i > 0 && pairs.has(r[i - 1] + ' ' + x));
  });
}

/** `askTree` with the vocabulary passed in, so the logic can be tested apart from it. */
export function matchTree(q: string, cards: Map<string, Card>, nodes: Map<string, TreeNode>, concepts: Concepts): Match[] {
  const { terms, order, length, said, alike } = readQuestion(q, concepts);
  if (!terms.length || !nodes.size) return [];

  const planted: { card: Card; node: TreeNode; leaf: Leaf; graft?: Map<string, number> }[] = [];
  const seenIn = new Array<number>(terms.length).fill(0);
  for (const node of nodes.values()) {
    const card = cards.get(node.cardId);
    if (!card) continue;
    const leaf = leafOf(card);
    let graft: Map<string, number> | undefined;
    if (node.graft) put((graft = new Map()), node.graft, GRAFT);
    planted.push({ card, node, leaf, graft });
    terms.forEach((t, i) => { if (leaf.at.has(t.r)) seenIn[i]++; });
  }
  // In a grown tree, a word found on many leaves separates them poorly.
  const rarity = seenIn.map((n) => planted.length < RARITY_FROM ? 1 : Math.max(0.4, 1 - 2 * Math.max(0, n / planted.length - 0.08)));

  const telling = terms.filter((t) => t.w === 1).length;
  const errands = terms.filter((t) => ERRAND.has(t.r));
  // Long questions touch more words by chance, so they must show more.
  const bar = BAR + 0.5 * Math.max(0, Math.log2(terms.length / 12)) + (LOOKUP.test(q) && !INWARD.test(q) ? 0.6 : 0);

  const pairs = new Set<string>();
  for (let i = 1; i < order.length; i++) if (order[i] && order[i - 1] && weightOf(order[i]) + weightOf(order[i - 1]) >= 1) pairs.add(order[i - 1] + ' ' + order[i]);

  const found: (Match & { at: number })[] = [], fitted = new Map<Cues, { fits: number; words: string[] }>();
  for (const { card, node, leaf, graft } of planted) {
    let score = 0, firm = 0, best = 0, naming = false;
    const why: string[] = [];
    terms.forEach((t, i) => {
      const own = graft?.get(t.r) ?? 0;
      let direct = Math.max((leaf.at.get(t.r) ?? 0) * rarity[i], own) * t.w;
      if (t.alike) for (const a of t.alike) {
        const x = Math.max(leaf.at.get(a) ?? 0, graft?.get(a) ?? 0);
        if (x) direct = Math.max(direct, 0.8 * x * Math.min(t.w, weightOf(a)));
      }
      let concept = 0;
      if (t.tags) for (const [k, central] of leaf.tags) if (t.tags.has(k)) concept = Math.max(concept, t.conceptW * central);
      const e = Math.max(direct, concept) + 0.25 * Math.min(direct, concept);
      if (!e) return;
      score += e;
      if (e >= 0.4) firm++;
      if (e > best) best = e;
      // Either the word itself is the leaf's tag or title, or it means what the title names.
      if (direct >= 0.8 || concept >= 1) naming = true;
      if (e >= 0.2) why.push(t.typed);
    });
    let f = fitted.get(leaf.cues);
    if (!f) { const words: string[] = []; fitted.set(leaf.cues, (f = { fits: fit(leaf.cues, card.when ? alike : said, words), words })); }
    const { fits } = f;
    why.push(...f.words);
    score += fits;
    if (!score) continue;
    if (score >= 0.8 && firm && sharesPhrase(card, node.graft, pairs)) score += PHRASE;
    const need = bar + 0.8 * errands.filter((t) => !leaf.at.has(t.r) && !why.includes(t.typed) && !graft?.has(t.r)).length;
    const enough = (firm >= 2 && best >= 0.55 && score >= need) || (fits >= CUE && score >= BAR + need - bar + 0.5 * Math.max(0, Math.log2(terms.length / 24)));
    // "How do I deal with envy?" has one telling word, and it names the leaf.
    const named = telling === 1 && terms.length <= 4 && !errands.length && naming;
    const bare = length === 1 && (leaf.at.get(terms[0].r) ?? 0) >= 0.85;
    if (!enough && !named && !bare) continue;
    found.push({ card, score, because: why.filter((w, i) => !STOP.has(w.toLowerCase()) && why.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === i), at: node.plantedAt, ...(node.graft ? { graft: node.graft } : {}) });
  }
  found.sort((a, b) => b.score - a.score || b.at - a.at || (a.card.id < b.card.id ? -1 : 1));
  return found.filter((m) => m.score >= KEEP * found[0].score).slice(0, 3).map(({ at: _, ...m }) => m);
}

/** Best planted leaves for a dilemma, at most 3, best first. Empty when nothing truly fits. */
export function askTree(q: string, cards: Map<string, Card>, nodes: Map<string, TreeNode>): Match[] {
  return matchTree(q, cards, nodes, CONCEPTS);
}

/** Optional: read the planted leaves ahead of the first question, for example when the ask sheet opens. */
export function warmTree(cards: Map<string, Card>, nodes: Map<string, TreeNode>) {
  conceptIndex(CONCEPTS);
  for (const id of nodes.keys()) { const c = cards.get(id); if (c) leafOf(c); }
}
