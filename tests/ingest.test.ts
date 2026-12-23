import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { ingest } from '../src/ingest/pipeline.ts';
import { splitSentences } from '../src/ingest/text.ts';
import { chunkSection, scoreSentence } from '../src/ingest/extract.ts';
import { toCards } from '../src/ingest/claude.ts';
import { emptyCounts } from '../src/ingest/pillars.ts';
import type { Card, EngineConfig, FromWorker } from '../src/types.ts';

const P = [
  'A habit is a decision that the mind no longer has to make. This happens because the brain hands repeated actions to older and cheaper circuits, which run without attention. For example, a new driver grips the wheel and thinks about every mirror, while an old driver arrives home and remembers nothing of the road.',
  'Small advantages compound until they look like talent. When a child is slightly older than the rest of the class, the coach gives that child more practice, and the practice produces the very skill the coach believed he saw. In 1985 a psychologist named Barnsley noticed that most professional hockey players were born in the first months of the year.',
  'Trust is always slower to build than it is to break. Because one betrayal carries more information than a hundred ordinary days, people weigh it more heavily. Consider a shop that gave honest change for twenty years and was caught cheating once.',
];
const chapter = (n: number) => `<html><head><title>x</title></head><body><h1>Chapter ${n}: The Shape of Habit</h1>${Array.from({ length: 3 }, () => P.map((p) => `<p>${p}</p>`).join('')).join('')}</body></html>`;
function epub(extra: Record<string, string> = {}) {
  const files: Record<string, string> = {
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OPS/pkg.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OPS/pkg.opf': `<package><metadata><dc:title>Habit &amp; Mind</dc:title><dc:creator>A. Writer</dc:creator></metadata><manifest><item id="cp" href="copy.xhtml"/><item id="a" href="c%201.xhtml"/><item id="b" href="c2.xhtml"/></manifest><spine><itemref idref="cp"/><itemref idref="a"/><itemref idref="b"/></spine></package>`,
    'OPS/copy.xhtml': '<body><h1>Copyright</h1><p>All rights reserved. No part of this publication may be reproduced.</p></body>',
    'OPS/c 1.xhtml': chapter(1), 'OPS/c2.xhtml': chapter(2), ...extra,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}
async function run(data: Uint8Array, name: string, engine: EngineConfig = { mode: 'local' }) {
  const out: FromWorker[] = [];
  await ingest('j', name, data.slice().buffer as ArrayBuffer, engine, (m) => out.push(m), async () => {}, new AbortController().signal);
  return { out, cards: out.flatMap((m) => (m.type === 'cards' ? m.cards : [])) as Card[], meta: out.find((m) => m.type === 'meta') as any, done: out.find((m) => m.type === 'done') as any };
}

test('sentences survive abbreviations, initials and decimals', () => {
  assert.deepEqual(splitSentences('Dr. Smith met J. R. Jones at 3.5 miles. He left. “Why?” she asked.'), ['Dr. Smith met J. R. Jones at 3.5 miles.', 'He left.', '“Why?” she asked.']);
});

test('the model separates claims, examples and noise', () => {
  const top = (s: string) => { const p = scoreSentence(s); return ['core', 'mechanism', 'example', 'noise'][p.indexOf(Math.max(...p))]; };
  assert.equal(top('Patience is not the absence of desire but the mastery of it.'), 'core');
  assert.equal(top('In 1944, the general moved his troops across the river and surprised the city.'), 'example');
  assert.equal(top('See Table 2.1 in the next section.'), 'noise');
});

test('EPUB: metadata, chapters, no front matter, no duplicate ideas', async () => {
  const { cards, meta, done } = await run(epub(), 'x.epub');
  assert.equal(meta.book.title, 'Habit & Mind');
  assert.match(meta.book.fingerprint, /^[0-9a-f]{64}$/);
  assert.ok(done && cards.length >= 2, `${cards.length} cards`);
  assert.equal(new Set(cards.map((c) => c.core)).size, cards.length);
  assert.ok(!cards.some((c) => /rights reserved/i.test(c.core)));
  assert.ok(cards.some((c) => c.example) && cards.some((c) => c.mechanism));
  for (const c of cards) if (c.quiz) assert.ok(c.quiz.options.length === 3 && c.quiz.question.includes('_____'));
});

test('ids are stable, so the same book on two devices compares equal', async () => {
  const [a, b] = await Promise.all([run(epub(), 'a.epub'), run(epub(), 'b.epub')]);
  assert.deepEqual(a.cards.map((c) => c.id), b.cards.map((c) => c.id));
});

test('clear errors for DRM, damaged and unsupported files', async () => {
  await assert.rejects(run(epub({ 'META-INF/encryption.xml': '<EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>' }), 'd.epub'), /DRM-protected/);
  await assert.rejects(run(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]), 'bad.epub'), /not a readable EPUB/);
  await assert.rejects(run(new Uint8Array([1, 2, 3]), 'a.docx'), /EPUB, PDF and plain text/);
});

test('chunks stay near 600 to 1,000 words and overlap', () => {
  const blocks = Array.from({ length: 40 }, (_, i) => ({ t: `Paragraph ${i}. ` + P[i % 3] }));
  const ch = chunkSection({ title: '', chapter: 0, blocks });
  assert.ok(ch.length >= 2 && ch.every((c) => c.words <= 1100));
  assert.equal(ch[1].text.split('\n\n')[0], ch[0].text.split('\n\n').at(-1));
});

test('Claude output is validated and clamped', () => {
  const ctx = () => ({ bookId: 'b', seen: [], titles: new Set<string>(), order: 0, counts: emptyCounts() });
  const good = { title: 'T one', pillar: 'History', coreIdea: 'Empires fall slowly, then suddenly.', mechanism: 'm', example: 'e', tags: ['Decline'], microQuiz: { question: 'q', options: ['a', 'b', 'c'], answerIndex: 9 } };
  const [c] = toCards({ cards: [good, good, { title: 5 }] }, ctx(), { title: '', chapter: 2, blocks: [] }, 'phil');
  assert.equal(c.pillar, 'hist'); assert.equal(c.quiz, undefined); assert.deepEqual(c.tags, ['decline']);
  assert.deepEqual(toCards(null, ctx(), { title: '', chapter: 0, blocks: [] }, 'phil'), []);
});

test('Claude engine: request shape, then on-device fallback when the key is refused', async () => {
  const real = globalThis.fetch;
  const sent: any[] = [];
  const reply = { cards: [{ title: 'Cheap Circuits', pillar: 'Psychology', coreIdea: 'Repetition moves work out of attention.', mechanism: 'm', example: 'e', tags: ['habit'], microQuiz: { question: 'q', options: ['a', 'b', 'c'], answerIndex: 0 } }] };
  try {
    globalThis.fetch = (async (u: any, o: any) => {
      sent.push({ url: String(u), body: JSON.parse(o.body), headers: new Headers(o.headers) });
      return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1000, output_tokens: 100 } });
    }) as any;
    const ok = await run(epub(), 'x.epub', { mode: 'claude', key: 'k', model: 'claude-opus-5-6' });
    assert.equal(ok.cards[0].engine, 'claude');
    assert.ok(ok.done.cost > 0);
    assert.match(sent[0].url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
    assert.equal(sent[0].body.output_config.format.type, 'json_schema');
    assert.equal(sent[0].body.fallbacks, 'default');
    assert.match(sent[0].headers.get('anthropic-beta')!, /server-side-fallback/);

    globalThis.fetch = (async () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 })) as any;
    const bad = await run(epub(), 'x.epub', { mode: 'claude', key: 'k', model: 'claude-opus-5-6' });
    assert.ok(bad.cards.length > 0 && bad.cards.every((c) => c.engine === 'local'));
    assert.match(bad.done.note, /rejected the API key/);
  } finally { globalThis.fetch = real; }
});

test('one unread part falls back to the device and says so; the cost survives a failure partway', async () => {
  const real = globalThis.fetch;
  let n = 0, fail: (n: number) => Response | null = () => null;
  const say = (stop: string, text: string) => Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: stop, content: [{ type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 100 } });
  const words = ['Rivers', 'Engines', 'Gardens', 'Markets', 'Planets', 'Letters'];
  const go = () => { n = 0; return run(epub(), 'x.epub', { mode: 'claude', key: 'k', model: 'claude-opus-5-6' }); };
  try {
    globalThis.fetch = (async () => { const i = n++; return fail(i) ?? say('end_turn', JSON.stringify({ cards: [{ title: words[i % 6], pillar: 'History', coreIdea: words[i % 6] + ' reward patience.', tags: [] }] })); }) as any;
    const all = await go(), parts = n;
    assert.ok(parts >= 2); assert.equal(all.done.note, undefined);
    fail = (i) => (i === 0 ? say('refusal', '') : null);
    const one = await go();
    assert.match(one.done.note, new RegExp(`could not read 1 of ${parts} parts`));
    assert.ok(one.cards.some((c) => c.engine === 'local') && one.cards.some((c) => c.engine === 'claude'));
    fail = (i) => (i === 0 ? say('end_turn', '{"cards":[]}') : null);
    assert.equal((await go()).done.note, undefined, 'an empty answer is an answer');
    fail = (i) => (i > 0 ? Response.json({ type: 'error', error: { type: 'authentication_error', message: 'no' } }, { status: 401 }) : null);
    const cut = await go();
    assert.match(cut.done.note, /rejected the API key/);
    assert.ok(cut.done.cost > 0, 'what was spent is still shown');
    assert.ok(cut.out.some((m) => m.type === 'progress' && m.cost! > 0));
  } finally { globalThis.fetch = real; }
});
