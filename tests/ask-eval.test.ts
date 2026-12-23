// Held-out check of askTree with every starter card planted. Labels were written from the cards alone,
// before the engine was read. Do not tune the engine to these questions, or these labels to the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askTree } from '../src/ask.ts';
import { plantNode } from '../src/algo.ts';
import { SEED_CARDS } from '../src/seed.ts';

const OBSTACLE = 'The Obstacle Becomes the Way', JUDGMENT = 'Judgment Is the Wound', HABIT = 'Virtue Is a Habit', MEAN = 'The Mean Between Extremes',
  WYSIATI = 'What You See Is All There Is', LOSS = 'Losses Loom Larger', IRRATIONAL = 'The Law of Irrationality', ENVY = 'Envy Hides Itself',
  GEOGRAPHY = 'Geography Deals the First Hand', AXIS = 'The Axis of Continents', RISING = 'Fear of a Rising Rival', WORDS = 'Words Change in a Crisis',
  DARWIN = 'Design Without a Designer', NEAREST = 'The Nearest Rival Is the Fiercest', STRUCTURE = 'Structure Drives Behaviour', DELAY = 'Delay Makes Things Swing',
  LABOUR = 'Dividing Labour Multiplies Output', INTEREST = 'Self-Interest Feeds the City', WASTE = 'Waste as a Signal', STANDARD = 'The Moving Standard',
  PLOT = 'Plot Before Character', SURPRISE = 'Surprising Yet Inevitable', SEEING = 'Seeing Comes Before Words', COPY = 'The Copy Changes the Original',
  WIN = 'Win Before You Fight', KNOW = 'Know Both Sides', LION = 'The Lion and the Fox', FORTUNE = 'Fortune Favours the Prepared',
  BROOKS = 'Brooks’s Law', SECOND = 'The Second-System Effect', MODELS = 'Models Are Opinions', SCORE = 'The Self-Fulfilling Score';

const DILEMMAS: [question: string, accept: string[]][] = [
  // In people's own words, away from the cards' vocabulary.
  ['I got laid off last month and I keep thinking my whole career plan is ruined', [OBSTACLE, JUDGMENT, FORTUNE]],
  ['My sister left me on read for two days and I am convinced she hates me', [JUDGMENT, WYSIATI, IRRATIONAL]],
  ['I want to be a kinder person but I never actually feel like it', [HABIT]],
  ['I am either way too blunt with my staff or I say nothing at all', [MEAN]],
  ['I met someone on Friday and I already know they are the one, should I move in with them', [WYSIATI, IRRATIONAL]],
  ['My crypto is down 60 percent and I cannot bring myself to get out', [LOSS]],
  ['I am furious with my landlord and about to send a really nasty text', [IRRATIONAL, JUDGMENT]],
  ['My best friend keeps making little digs ever since I bought my flat', [ENVY]],
  ['We have replaced the head of support four times and customers are still unhappy', [STRUCTURE]],
  ['I make twice what I did five years ago and somehow I am still broke every month', [STANDARD]],
  ['Should I buy the designer handbag so clients take me seriously', [WASTE, STANDARD]],
  ['We are behind on the app and my boss wants to bring in five contractors', [BROOKS]],
  ['Our first app did well and now everyone wants to cram everything into the rewrite', [SECOND]],
  ['My novel has a lovely heroine but readers say nothing happens', [PLOT]],
  ['Beta readers said my twist came out of nowhere and felt like cheating', [SURPRISE]],
  ['The bank keeps turning me down because I was turned down before', [SCORE]],
  ['Someone clipped ten seconds of my talk and now everybody online thinks I am a monster', [COPY, SEEING]],
  ['Anyone who asks questions at work these days gets called not a team player', [WORDS]],
  ['Another dog groomer just opened across the street from mine', [NEAREST, WIN, KNOW, RISING]],
  ['How do I get my flatmates to do the dishes without begging them', [INTEREST, STRUCTURE]],
  ['I have a salary talk on Thursday and I have only rehearsed what I want to say', [KNOW]],
  ['I am too trusting and people keep taking advantage of me at work', [LION]],
  ['I have no savings and I am scared of what happens if the car dies', [FORTUNE]],
  ['I changed my medication dose, felt nothing, and changed it again two days later, now I feel awful', [DELAY]],
  // Closer to the cards' own words, as people sometimes are.
  ['Should I add more people to a project that is already late', [BROOKS]],
  ['I am jealous of a colleague who got promoted and keep criticising their work', [ENVY]],
  ['I am scared to sell a losing investment at a loss', [LOSS]],
  ['How can I build a daily writing habit', [HABIT]],
  ['A competitor is growing fast and my cofounder wants to attack them now', [RISING, WIN, KNOW, NEAREST]],
  ['Can I trust an algorithm to choose who we hire', [MODELS, SCORE]],
  ['Should one person own the whole job or should we split the work into steps', [LABOUR]],
  ['How do I win an argument with my brother without a fight', [WIN, KNOW]],
  ['We need a plan for when things go wrong but nobody wants to prepare while it is calm', [FORTUNE]],
  ['A new process worked in our London team, will it spread to the Lagos team', [AXIS]],
  ['Why does my town stay poor when the next one is rich', [GEOGRAPHY]],
  ['Our codebase grew by itself and somehow it works, should we redesign it from scratch', [DARWIN, SECOND]],
  ['The same painting looked different to me once I knew the story behind it', [SEEING, COPY]],
  ['We hire too many people, then lay them off, then hire again every year', [DELAY, STRUCTURE]],
  ['My manager is judging my performance by a single number', [MODELS, SCORE]],
  ['An unexpected setback has blocked the project I care about most', [OBSTACLE, FORTUNE]],
];

const NOTHING = [
  // Chores, facts and tech support.
  'what time does the supermarket close on Sunday', 'how long do I boil an egg', 'what is the capital of Mongolia', 'my printer says it is offline',
  'how do I reset my router', 'convert 12 miles to kilometres', 'how do I get red wine out of a carpet', 'what is the weather tomorrow',
  'how do I turn on dark mode on my phone', 'best way to descale a kettle', 'how many calories are in a banana', 'where can I renew my passport',
  'how do I unclog a sink', 'what size battery does a smoke alarm take', 'my laptop will not charge',
  // Share surface words with cards, but not the ideas.
  'how do I prune my apple tree', 'what is the best war film', 'how do I get rid of a fox in my garden', 'where can I see lions near London',
  'how do I fix a leaking shower', 'what is a good recipe for bread', 'how do I copy and paste on a Mac', 'when was the river Thames last frozen',
  'which system font does Windows use', 'how do I plot a graph in Excel', 'how much is a silver spoon worth', 'what is the final score of the match last night',
  'which train do I take to the second terminal', 'how do I sharpen steel knives', 'why was my flight delayed', 'what model is my dishwasher', 'how do I split a PDF into pages',
];

test('labels name real cards, and nothing is asked twice', () => {
  const titles = new Set(SEED_CARDS.map((c) => c.title));
  for (const [q, ok] of DILEMMAS) for (const t of ok) assert.ok(titles.has(t), `${t} (${q})`);
  const all = [...DILEMMAS.map(([q]) => q), ...NOTHING];
  assert.equal(new Set(all).size, all.length);
});

test('askTree on questions it has never seen', () => {
  const now = Date.UTC(2026, 11, 23);
  const cards = new Map(SEED_CARDS.map((c) => [c.id, c])), nodes = new Map(SEED_CARDS.map((c) => [c.id, plantNode(c.id, now)]));
  const ask = (q: string) => askTree(q, cards, nodes);
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}% (${a}/${b})` : 'n/a');
  let hits = 0, top = 0, silent = 0, shown = 0, wrong = 0, refused = 0;
  const failures: string[] = [], partial: string[] = [];
  for (const [q, ok] of DILEMMAS) {
    const all = ask(q), got = all.slice(0, 3).map((m) => m.card.title), bad = got.filter((t) => !ok.includes(t));
    assert.ok(all.length <= 3, `more than 3 cards for: ${q}`);
    shown += got.length; wrong += bad.length;
    if (got.length && ok.includes(got[0])) top++;
    if (got.length > bad.length) { hits++; if (bad.length) partial.push(`  ALSO   ${q}\n         extra: ${bad.join(' | ')}`); continue; }
    if (!got.length) silent++;
    failures.push(`  MISS   ${q}\n         wanted: ${ok.join(' | ')}\n         got: ${got.join(' | ') || 'nothing'}`);
  }
  for (const q of NOTHING) {
    const got = ask(q).map((m) => m.card.title);
    if (!got.length) refused++; else failures.push(`  SPOKE  ${q}\n         got: ${got.join(' | ')}`);
  }
  console.log([
    `hit in top 3      ${pct(hits, DILEMMAS.length)}`, `top-1             ${pct(top, DILEMMAS.length)}`,
    `wrong cards shown ${pct(wrong, shown)} of cards shown for dilemmas`, `silent on a dilemma ${pct(silent, DILEMMAS.length)}`,
    `correct refusal   ${pct(refused, NOTHING.length)}`, `failures: ${failures.length}`, ...failures, ...partial,
  ].join('\n'));
  const floors: string[] = [];
  if (refused / NOTHING.length < 0.9) floors.push(`refusal ${pct(refused, NOTHING.length)} is under 90%`);
  if (hits / DILEMMAS.length < 0.6) floors.push(`hits ${pct(hits, DILEMMAS.length)} are under 60%`);
  assert.deepEqual(floors, []);
});
