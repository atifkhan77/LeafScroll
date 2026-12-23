import test from 'node:test';
import assert from 'node:assert/strict';
import { askTree, matchTree, warmTree } from '../src/ask.ts';
import { SEED_CARDS } from '../src/seed.ts';
import type { Card, TreeNode } from '../src/types.ts';

const plant = (cs: Card[], graft: Record<string, string> = {}) => ({
  cards: new Map(cs.map((c) => [c.id, c])),
  nodes: new Map<string, TreeNode>(cs.map((c, i) => [c.id, { cardId: c.id, plantedAt: i, nextReviewAt: null, stage: 0, ...(graft[c.title] ? { graft: graft[c.title] } : {}) }])),
});
const seed = plant(SEED_CARDS);
// A small vocabulary of our own: these tests are about the logic, not the shipped word lists.
const VOCAB = {
  envy: 'jealous resent colleague promotion faults flaws', status: 'promotion title rank', relationships: 'colleague friend',
  fear: 'scared afraid', delay: 'late overdue', risk: 'gamble', loss: 'losing', bias: 'faults', unused: 'whatever',
};
const ask = (q: string, t = seed, v: Record<string, string> = {}) => matchTree(q, t.cards, t.nodes, v);
const titles = (q: string, t = seed, v: Record<string, string> = {}) => ask(q, t, v).map((m) => m.card.title);

const local = (id: string, title: string, core: string, tags: string[]): Card => ({ id, bookId: 'b' + id, pillar: 'lit', title, core, tags, chapter: 0, order: 0, engine: 'local' });
const LOCAL = [
  local('1', 'The whale and the captain', 'The captain pursued the whale for revenge until the ship and the crew were lost to his obsession.', ['whale', 'captain', 'revenge']),
  local('2', 'A garden needs patience', 'The gardener who pulls at seedlings to hurry them kills the harvest. Patience is part of the soil.', ['garden', 'patience', 'soil']),
  local('3', 'On borrowed money', 'Debt makes a servant of the borrower, who sells tomorrow’s hours before they arrive.', ['debt', 'borrower', 'money']),
];

const REFUSE = [
  '', '   ', '?!…', '12345', 'a', 'hi', 'hello how are you today', 'thanks, that was nice', 'What’s the story?', 'tell me something good', 'what should I do',
  'How long should I boil eggs so the yolk stays soft?', 'What can I cook for dinner with bread and rice?', 'Best recipe for a chocolate cake',
  'My car makes a grinding noise when I brake', 'The engine is losing power uphill, what is the risk of driving it?', 'How do I change a flat tyre',
  'Will it rain in Lahore tomorrow?', 'What is the weather like this weekend', 'What is the capital of Mongolia', 'My printer will not connect to the wifi',
  'How do I plant tomatoes in clay soil', 'How do I copy a painting onto canvas', 'What software does my manager use for scheduling meetings',
  'asdf qwer zxcv uiop', 'xkcd blorf fnord grelp', '🙂🙂🙂', 'میں کیا کروں', 'I want to feel better about work and people and time',
];

test('refuses small talk, errands, gibberish and empty input', () => {
  for (const q of REFUSE) {
    assert.deepEqual(titles(q), [], q);
    assert.deepEqual(titles(q, seed, VOCAB), [], q + ' (with vocabulary)');
    assert.deepEqual(titles(q, plant(LOCAL)), [], q + ' (on-device)');
    assert.deepEqual(titles(q, plant(SEED_CARDS.slice(0, 3))), [], q + ' (small tree)');
  }
});

test('finds seed leaves from shared words alone', () => {
  const cases: [string, string][] = [
    ['I am envious of a friend and it comes out as criticism', 'Envy Hides Itself'],
    ['My friend walked past me without saying hello and I feel hurt', 'Judgment Is the Wound'],
    ['How do I deal with envy?', 'Envy Hides Itself'],
    ['Our software project is late. Should we add more people?', 'Brooks’s Law'],
    ['I keep holding on because losing the money would hurt more than gaining it back', 'Losses Loom Larger'],
    ['Our main rival is growing and the fear of it is pushing us into war', 'Fear of a Rising Rival'],
    ['Since my raise I am spending more on luxury and comparing myself to richer neighbours', 'The Moving Standard'],
    ['I want to become braver, can courage be a habit I practise?', 'Virtue Is a Habit'],
  ];
  for (const [q, want] of cases) assert.equal(titles(q)[0], want, q);
});

test('concept words lead to a tag without sharing a word with the leaf', () => {
  const q = 'My colleague got the promotion I wanted and I can’t stop finding faults in her';
  const m = ask(q, seed, VOCAB);
  assert.equal(m[0].card.title, 'Envy Hides Itself');
  assert.deepEqual(m[0].because, ['colleague', 'promotion', 'faults']);
  // Without situations, so that only the vocabulary could make this match.
  assert.deepEqual(titles('zebras are jealous of promotion', plant(SEED_CARDS.map((c) => ({ ...c, when: [] }))), { nosuchtag: 'jealous promotion' }), [], 'unknown tags lead nowhere');
});

test('one shared word is not enough unless it is what the question is about', () => {
  assert.deepEqual(titles('Should my cousin rent the flat near the baker or the one by the stadium?'), []);
  assert.deepEqual(titles('Which zebra documentary would my nephew enjoy most?'), []);
  assert.deepEqual(titles('Is a colleague allowed to borrow the stapler?', seed, VOCAB), []);
  assert.equal(titles('envy')[0], 'Envy Hides Itself');
});

test('only planted leaves are searched', () => {
  const q = 'How do I deal with envy?';
  assert.deepEqual(matchTree(q, seed.cards, new Map(), VOCAB), []);
  assert.deepEqual(askTree(q, seed.cards, new Map()), []);
  const few = plant(SEED_CARDS.filter((c) => c.title !== 'Envy Hides Itself'));
  assert.ok(!matchTree(q, seed.cards, few.nodes, {}).some((m) => m.card.title === 'Envy Hides Itself'));
  assert.deepEqual(matchTree(q, new Map(), seed.nodes, {}), [], 'a node whose card is gone is skipped');
});

test('the reader’s own note counts, and comes back with the match', () => {
  const note = 'Remember this when Bilal reviews my thesis';
  const t = plant(SEED_CARDS, { 'Judgment Is the Wound': note });
  const q = 'Bilal tore my thesis apart again';
  assert.deepEqual(titles(q), []);
  const [m] = ask(q, t);
  assert.equal(m.card.title, 'Judgment Is the Wound');
  assert.equal(m.graft, note);
  assert.deepEqual(m.because, ['Bilal', 'thesis']);
  assert.ok(!('graft' in ask('How do I deal with envy?', t)[0]));
});

test('the shipped vocabulary never makes a match from one everyday word', () => {
  for (const w of ['friend', 'boss', 'manager', 'colleague', 'money', 'mortgage', 'interview'])
    for (const q of [`I saw my ${w} yesterday`, `Is my ${w} at home?`, `Tell me about the ${w}`]) assert.deepEqual(askTree(q, seed.cards, seed.nodes), [], q);
  assert.deepEqual(askTree('My friend and my boss both like my manager', seed.cards, seed.nodes), []);
  for (const q of REFUSE) assert.deepEqual(askTree(q, seed.cards, seed.nodes), [], q);
});

test('works on on-device leaves, whose tags are raw words', () => {
  const t = plant(LOCAL);
  assert.deepEqual(titles('I am obsessed with getting revenge on my old captain', t), ['The whale and the captain']);
  assert.deepEqual(titles('I have no patience and want to hurry the harvest', t), ['A garden needs patience']);
  assert.deepEqual(titles('Should I take on debt?', t), ['On borrowed money']);
  assert.deepEqual(titles('Should I propose to my girlfriend this summer?', t), []);
});

test('because holds the words as typed, once each', () => {
  const [m] = ask('ENVY, envy, Envious: my envy hides behind Criticism and criticism');
  assert.equal(m.card.title, 'Envy Hides Itself');
  assert.deepEqual(ask('It’s my friend’s success I’m envious of')[0].because, ['success', 'envious', 'friend’s']);
  assert.deepEqual(m.because, ['ENVY', 'hides', 'Criticism']);
});

test('at most three, best first, none far below the best, same answer every time', () => {
  for (const q of ['bias', 'My bias and emotion ruin every judgment and decision', 'status and comparison drive my consumption', 'rivalry and competition and fear']) {
    const m = ask(q);
    assert.ok(m.length >= 1 && m.length <= 3, q);
    for (let i = 1; i < m.length; i++) assert.ok(m[i].score <= m[i - 1].score && m[i].score >= 0.6 * m[0].score);
    assert.deepEqual(ask(q), m);
  }
});

test('very long input is safe and does not match by accumulation', () => {
  const noise = 'Yesterday my nephew walked past the stadium carrying bread and a silver kettle while the neighbours painted a fence near the canal, and nobody answered the telephone. ';
  assert.deepEqual(titles(noise.repeat(400)), []);
  assert.deepEqual(titles('x'.repeat(200_000)), []);
  assert.equal(titles('I envy her status, and my envy shows up as criticism and faint praise. ' + noise)[0], 'Envy Hides Itself');
});

test('1,000 leaves in under 20 ms', () => {
  const many = Array.from({ length: 1000 }, (_, i) => {
    const c = SEED_CARDS[i % SEED_CARDS.length];
    return { ...c, id: 'n' + i, core: c.core + ` variant${String.fromCharCode(97 + i % 26, 97 + (i / 26 | 0) % 26)} harbour`, tags: [...c.tags] };
  });
  const t = plant(many), q = 'My colleague got the promotion I wanted and I can’t stop finding faults in her';
  const time = () => { const s = performance.now(); ask(q, t, VOCAB); return performance.now() - s; };
  const cold = time(), warm = Math.min(time(), time(), time());
  console.log(`cold ${cold.toFixed(1)} ms, warm ${warm.toFixed(1)} ms`);
  // Read ahead, as the ask sheet can do on opening, the first question is quick too.
  const ahead = Math.min(...[1, 2, 3].map(() => {
    const fresh = plant(many.map((c) => ({ ...c })));
    warmTree(fresh.cards, fresh.nodes);
    const s = performance.now();
    ask(q, fresh, VOCAB);
    return performance.now() - s;
  }));
  assert.ok(ahead < 20, `ahead ${ahead}`);
  assert.ok(warm < 20, `warm ${warm}`);
  assert.ok(cold < 400, `cold ${cold}`);
});
