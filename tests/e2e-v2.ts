// Drives the v2 features in installed Chrome. Needs `npm run build` first.
//   node tests/e2e-v2.ts [screenshot dir]        ONLY=upgrade REPEAT=6 runs one scenario several times at once
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, type BrowserContextOptions, type Page } from 'playwright-core';
import { preview } from 'vite';
import { DAY, plantNode } from '../src/algo.ts';
import { bookId, cardId, vineId } from '../src/ids.ts';
import { SEED_BOOKS, SEED_CARDS, SEED_TAKES } from '../src/seed.ts';
import type { Book, Card, Take, TreeNode, Vine } from '../src/types.ts';

const [shots] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const server = await preview({ preview: { port: 4189, strictPort: true }, logLevel: 'error' });
const url = 'http://localhost:4189/';
const browser = await chromium.launch({ channel: 'chrome' });
const problems: string[] = [], notes: string[] = [];

// ---------- helpers ----------
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const WIDE = { viewport: { width: 1360, height: 850 } };
async function open(name: string, opts: BrowserContextOptions = WIDE) {
  const ctx = await browser.newContext(opts);
  ctx.setDefaultTimeout(6000);
  await ctx.addInitScript(() => { try { localStorage.setItem('met', '1'); } catch { /* opaque page */ } }); // no splash
  const p = await ctx.newPage();
  p.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`${name}: failed ${r.url()}`); });
  p.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) problems.push(`${name}: ${m.text()} ${m.location().url}`); });
  return { ctx, p };
}
const shot = (p: Page, n: string) => (shots ? p.screenshot({ path: `${shots}/${n}.png` }) : null);
async function until(what: string, f: () => Promise<boolean>, ms = 4000) {
  for (const end = Date.now() + ms; ;) { if (await f()) return; if (Date.now() > end) assert.fail(what); await new Promise((r) => setTimeout(r, 60)); }
}
const card = (title: string) => SEED_CARDS.find((c) => c.title === title) ?? assert.fail(`no starter card called ${title}`);
const OBSTACLE = card('The Obstacle Becomes the Way'), JUDGMENT = card('Judgment Is the Wound'), GEOGRAPHY = card('Geography Deals the First Hand'),
  FORTUNE = card('Fortune Favours the Prepared'), ENVY = card('Envy Hides Itself'), BROOKS = card('Brooks’s Law'), LOSS = card('Losses Loom Larger');
const shared = (a: Card, b: Card) => (a.bookId === b.bookId ? [] : a.tags.filter((t) => b.tags.includes(t)));
const now = Date.now(), d = new Date();
const today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

type Rows = Partial<{ cards: Card[]; books: Book[]; nodes: TreeNode[]; takes: Take[]; vines: Vine[]; kv: { k: string; v: unknown }[] }>;
const deck = (...cs: Card[]) => ({ k: 'deck', v: { day: today, ids: cs.map((c) => c.id), pos: 0, planted: 0 } });
/** Builds the database by hand on a same-origin page that never runs the app. Version 1 is the shape the first release wrote. */
async function seed(p: Page, version: 1 | 2, rows: Rows) {
  await p.goto(url + 'icon.svg');
  await p.evaluate(([version, rows]) => new Promise<void>((ok, no) => {
    const keys: Record<string, string> = { cards: 'id', books: 'id', nodes: 'cardId', takes: 'id', kv: 'k', ...(version > 1 ? { vines: 'id' } : {}) };
    const r = indexedDB.open('leafscroll', version);
    r.onupgradeneeded = () => { for (const [s, keyPath] of Object.entries(keys)) { const st = r.result.createObjectStore(s, { keyPath }); if (s === 'cards') st.createIndex('bookId', 'bookId'); } };
    r.onerror = () => no(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction(Object.keys(keys), 'readwrite');
      for (const [s, xs] of Object.entries(rows)) for (const x of xs as unknown[]) tx.objectStore(s).put(x);
      tx.oncomplete = () => { r.result.close(); ok(); };
      tx.onerror = () => no(tx.error);
    };
  }), [version, rows] as const);
}
const dump = (p: Page) => p.evaluate(() => new Promise<{ version: number; rows: Record<string, any[]> }>((ok, no) => {
  const r = indexedDB.open('leafscroll');
  r.onerror = () => no(r.error);
  r.onsuccess = () => {
    const names = [...r.result.objectStoreNames], tx = r.result.transaction(names), rows: Record<string, any[]> = {};
    for (const s of names) { const q = tx.objectStore(s).getAll(); q.onsuccess = () => { rows[s] = q.result; }; }
    tx.oncomplete = () => { const version = r.result.version; r.result.close(); ok({ version, rows }); };
  };
}));
const node = async (p: Page, c: Card): Promise<TreeNode | undefined> => (await dump(p)).rows.nodes.find((n) => n.cardId === c.id);
const vines = async (p: Page): Promise<Vine[]> => (await dump(p)).rows.vines;

const NOTE = 'How does this apply to you?', VINE = 'Two leaves touch', ASK = 'Ask your tree';
const sheet = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true });
const button = (at: { getByRole: Page['getByRole'] }, name: string) => at.getByRole('button', { name, exact: true });
/** Brings a card to the middle of the feed and returns it with its title's card. */
async function slide(p: Page, i: number) {
  await p.evaluate((i) => document.querySelectorAll('.slide')[i].scrollIntoView({ behavior: 'instant' as ScrollBehavior }), i);
  await p.waitForTimeout(150);
  const a = p.locator('article.slide').nth(i);
  return { a, c: card((await a.getAttribute('aria-label'))!) };
}
async function plantAt(p: Page, i: number) {
  const s = await slide(p, i);
  await button(s.a, 'Plant to tree').click();
  await s.a.getByLabel(NOTE).waitFor();
  // Clicking mid-entrance makes Playwright scroll the feed to retry, which turns the card and is not what a reader does.
  await s.a.locator('form.graft').evaluate((f) => Promise.all(f.getAnimations().map((x) => x.finished)));
  return s;
}
const noVine = async (p: Page, why: string, ms = 500) => { await p.waitForTimeout(ms); assert.equal(await sheet(p, VINE).count(), 0, `a vine was offered ${why}`); };
async function tree(p: Page) {
  await p.goto(url + '#tree');
  await p.waitForSelector('.canvas .n').catch(async (e) => { throw new Error(`no tree: ${await p.evaluate(() => `${location.href} ${document.readyState} [${document.body.innerText.slice(0, 200)}]`)}`, { cause: e }); });
  await p.waitForTimeout(150); }
const leaf = (p: Page, c: Card) => p.locator(`.canvas .n[aria-label^="${c.title}"]`);
/** By keyboard, so a leaf outside the visible part of the canvas still opens. */
async function openLeaf(p: Page, c: Card) {
  await leaf(p, c).focus(); await p.keyboard.press('Enter');
  const s = sheet(p, 'In your tree'); await s.waitFor(); return s;
}
const planted = (p: Page) => p.locator('.canvas .n:not(.g)').count();
async function fits(p: Page, what: string) {
  const wide = await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open], dialog[open] .sheet, .feed')].filter((e) => e.scrollWidth > Math.min(innerWidth, e.clientWidth) + 1).map((e) => `${e.tagName}.${e.className} ${e.scrollWidth}px`));
  assert.deepEqual(wide, [], `${what} scrolls sideways`);
}

// Words the starter ideas themselves use ("failure", "late") are not the app speaking, so they are cut out before looking.
const quoted = [...SEED_CARDS.flatMap((c) => [c.title, c.core, c.mechanism!, c.example!, c.quiz!.question, ...c.quiz!.options]), ...SEED_BOOKS.map((b) => b.title), ...SEED_TAKES.map((t) => t.body)].sort((a, b) => b.length - a.length);
const GUILT = /\b(streaks?|badges?|overdue|missed|missing out|behind|fail(ed|ure|ures|ing)?|laps(e|ed)|forgot(ten)?|late|neglect(ed)?|wilt(ed|ing)?|wither(ed|ing)?|dying|dead|lost|lose|losing|shame|guilt|sorry|disappoint\w*|should have|days? in a row|score|points|level up|keep it up|well done|great job|congrat\w*)\b|!/i;
async function noGuilt(p: Page, where: string) {
  const said = await p.evaluate(() => {
    const out: string[] = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement?.closest('script, style')) out.push(n.nodeValue!);
    for (const e of document.querySelectorAll('*')) for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (e.hasAttribute(a)) out.push(e.getAttribute(a)!);
    return out;
  });
  const own = said.map((s) => quoted.reduce((t, q) => t.replaceAll(q, ' '), s)).filter((s) => GUILT.test(s));
  assert.deepEqual([...new Set(own)], [], `guilt or streak wording on ${where}`);
}

// ---------- scenarios ----------
async function graft() {
  const { ctx, p } = await open('graft');
  await p.goto(url); await p.waitForSelector('.slide');
  const { a, c } = await plantAt(p, 0);
  const text = 'I will try this in Monday planning.';
  await a.getByLabel(NOTE).fill(text); await button(a, 'Save note').click();
  await a.getByText('Your note:').waitFor(); await a.getByText(text).waitFor();
  await until('the note is stored', async () => (await node(p, c))?.graft === text);

  // Typed, not filled: fill() writes past maxlength.
  const two = await plantAt(p, 1), long = 'abcdefghi '.repeat(16).trim(), field = two.a.getByLabel(NOTE);
  await field.click(); await p.keyboard.insertText(long);
  assert.ok((await field.inputValue()).length <= 140, 'the field takes more than 140 characters');
  await button(two.a, 'Save note').click(); await two.a.getByText('Your note:').waitFor();
  await until('the long note is stored', async () => !!(await node(p, two.c))?.graft);
  const kept = (await node(p, two.c))!.graft!;
  assert.ok(kept.length <= 140 && kept.length >= 135 && long.startsWith(kept), `a long note was stored as ${kept.length} characters`);

  const three = await plantAt(p, 2);
  await three.a.getByLabel(NOTE).fill('half a thought'); await button(three.a, 'Skip').click();
  await until('Skip closes the note field', async () => !(await three.a.getByLabel(NOTE).count()));
  assert.equal(await p.locator('.toast').count(), 0, 'skipping is silent');
  assert.equal(await three.a.getByText('Your note:').count(), 0);
  const skipped = await node(p, three.c);
  assert.ok(skipped && !skipped.graft, 'a skipped note leaves the leaf planted and stores nothing');

  await p.waitForTimeout(300); await p.reload(); await tree(p);
  let s = await openLeaf(p, c);
  await s.getByText('Your note:').waitFor(); await s.getByText(text).waitFor();
  await button(s, 'Edit note').click();
  assert.equal(await s.getByLabel(NOTE).inputValue(), text, 'editing starts from the saved note');
  const edited = 'Tried it on Monday. It held up.';
  await s.getByLabel(NOTE).fill(edited); await button(s, 'Save note').click(); await s.getByText(edited).waitFor();
  await until('the edit is stored', async () => (await node(p, c))?.graft === edited);
  await p.reload(); await p.waitForSelector('.canvas .n');
  s = await openLeaf(p, c); await s.getByText(edited).waitFor();
  assert.equal(await s.getByText(text).count(), 0, 'the old note is gone');
  await ctx.close();
  return 'graft: save, limit, skip, edit, reload';
}

/** The real daily deck: whatever it holds, a vine appears after the third planting exactly when a true pair exists. */
async function dailyDeck() {
  const { ctx, p } = await open('daily deck');
  await p.goto(url); await p.waitForSelector('.slide');
  const got: Card[] = [];
  for (let i = 0; i < 3; i++) {
    const { a, c } = await plantAt(p, i);
    got.push(c);
    if (i < 2) { await button(a, 'Skip').click(); await noVine(p, `after planting ${i + 1}`, 300); }
    else { await a.getByLabel(NOTE).pressSequentially('thinking', { delay: 30 }); await noVine(p, 'while the reader was typing'); await button(a, 'Skip').click(); }
  }
  const pairs = got.flatMap((a, i) => got.slice(i + 1).filter((b) => shared(a, b).length).map((b) => [a, b]));
  await p.waitForTimeout(400); await slide(p, 3);
  if (pairs.length) {
    const s = sheet(p, VINE); await s.waitFor();
    const text = (await s.textContent())!;
    assert.ok(pairs.some(([a, b]) => text.includes(a.title) && text.includes(b.title)), `the sheet names no true pair: ${text}`);
    await button(s, 'Not now').click(); await s.waitFor({ state: 'detached' });
  } else await noVine(p, `though no two of these share a tag: ${got.map((c) => c.title).join(', ')}`);
  for (const i of [3, 4]) { const { a } = await plantAt(p, i); await button(a, 'Skip').click(); await noVine(p, `after planting ${i + 1}`, 250); }
  assert.deepEqual(await vines(p), [], 'declining stores nothing');
  await ctx.close();
  return `daily deck: ${pairs.length ? 'vine offered and declined' : 'no true pair today, nothing offered'}`;
}

async function vineNamed() {
  const { ctx, p } = await open('vine');
  await seed(p, 2, { kv: [deck(OBSTACLE, GEOGRAPHY, FORTUNE, ENVY)] }); // the only true pair is Obstacle and Fortune
  await p.goto(url); await p.waitForSelector('.slide');
  for (let i = 0; i < 2; i++) { const { a } = await plantAt(p, i); await button(a, 'Skip').click(); }
  await noVine(p, 'before the third planting', 300);
  const { a } = await plantAt(p, 2), field = a.getByLabel(NOTE);
  await field.click(); await p.keyboard.type('Build the banks', { delay: 25 }); await noVine(p, 'while the reader was typing', 700);
  assert.equal(await field.inputValue(), 'Build the banks', 'typing was interrupted');
  await button(a, 'Save note').click();
  const s = sheet(p, VINE);
  await s.waitFor({ timeout: 1500 }).catch(() => slide(p, 3)); // finishing the note is a pause; the next card certainly is
  await s.waitFor();
  const text = (await s.textContent())!;
  assert.ok(text.includes(OBSTACLE.title) && text.includes(FORTUNE.title), `the sheet shows both leaves: ${text}`);
  await s.getByLabel('What connects them?').fill('Ready for storms'); await button(s, 'Name the vine').click(); await s.waitFor({ state: 'detached' });
  await until('the vine is stored', async () => (await vines(p)).length === 1);
  const [v] = await vines(p), ends = [v.a, v.b].map((id) => SEED_CARDS.find((c) => c.id === id)!);
  assert.equal(v.name, 'Ready for storms');
  assert.ok(ends[0].bookId !== ends[1].bookId && shared(ends[0], ends[1]).includes(v.tag), 'a vine joins two books through a tag they share');

  for (const again of [false, true]) {
    if (again) await p.reload();
    await tree(p);
    await p.locator('.canvas path.vine').first().waitFor({ state: 'attached' });
    assert.match((await p.locator('.canvas text.vinename').allTextContents()).join(' '), /Ready for storms/);
  }
  const card = await openLeaf(p, FORTUNE);
  await button(card, 'Remove from tree').click(); await card.waitFor({ state: 'detached' });
  await until('uprooting a leaf removes its vine from the tree', async () => !(await p.locator('.canvas .vine, .canvas .vinename').count()));
  await until('and from storage', async () => !(await vines(p)).length);
  assert.equal(await planted(p), 2, 'the other leaves stay');
  await ctx.close();
  return 'vine: offered at a pause, named, drawn, reloaded, gone with its leaf';
}

async function vineCut() {
  const { ctx, p } = await open('vine cut');
  // Two of these share a tag, but come from the same book.
  assert.ok(![[OBSTACLE, GEOGRAPHY], [JUDGMENT, GEOGRAPHY], [OBSTACLE, JUDGMENT]].some(([a, b]) => shared(a, b).length));
  await seed(p, 2, { kv: [deck(OBSTACLE, JUDGMENT, GEOGRAPHY, ENVY)] });
  await p.goto(url); await p.waitForSelector('.slide');
  for (let i = 0; i < 3; i++) { const { a } = await plantAt(p, i); await button(a, 'Skip').click(); }
  await slide(p, 3); await noVine(p, 'between leaves of one book', 700);
  await ctx.close();

  const two = await open('vine cut'), q = two.p, id = vineId(OBSTACLE.id, FORTUNE.id);
  await seed(q, 2, { nodes: [plantNode(OBSTACLE.id, now), plantNode(FORTUNE.id, now)], vines: [{ id, a: OBSTACLE.id, b: FORTUNE.id, tag: 'control', name: 'Ready for storms', at: now }] });
  await tree(q); await q.locator('.canvas path.vine').first().waitFor({ state: 'attached' });
  const s = await openLeaf(q, OBSTACLE);
  await s.getByText('Ready for storms').first().waitFor(); await button(s, 'Cut this vine').click();
  await until('cutting removes the vine from storage', async () => !(await vines(q)).length);
  await button(s, 'Close').click(); await s.waitFor({ state: 'detached' });
  await until('cutting removes the vine from the tree', async () => !(await q.locator('.canvas .vine, .canvas .vinename').count()));
  assert.equal(await planted(q), 2, 'both leaves stay');
  await two.ctx.close();
  return 'vine: none within one book; cutting keeps both leaves';
}

async function seasons() {
  const { ctx, p } = await open('seasons');
  await p.goto(url); await p.waitForSelector('.slide');
  const got: Card[] = [];
  for (let i = 0; i < 2; i++) { const { a, c } = await plantAt(p, i); await button(a, 'Skip').click(); got.push(c); }
  /** Everything about a leaf's drawing except its colours. */
  const form = () => leaf(p, got[0]).evaluate((g) => [g, ...g.querySelectorAll('*')].map((e) => { const s = getComputedStyle(e); return [e.tagName, s.display, s.stroke === 'none' ? 0 : s.strokeWidth, s.strokeDasharray, s.outlineStyle, s.r].join(' '); }));
  await tree(p); await p.waitForTimeout(500);
  assert.equal(await p.locator('.canvas .n.due').count(), 0, 'nothing is due on the first day');
  const before = await form();
  await p.clock.setFixedTime(now + 2 * DAY); await p.reload(); await tree(p);
  assert.equal(await p.locator('.canvas .n.due').count(), 0, 'nothing is due after 2 days');
  await p.clock.setFixedTime(now + 4 * DAY); await p.reload(); await tree(p); await p.waitForTimeout(500);
  assert.equal(await p.locator('.canvas .n.due').count(), 2, 'both leaves are due after 4 days');
  for (const c of got) assert.match((await leaf(p, c).getAttribute('aria-label'))!, /ready to revisit$/);
  assert.notDeepEqual(await form(), before, 'a due leaf differs only by colour; it needs its ring');
  await shot(p, 'seasons-due'); await noGuilt(p, 'the tree with leaves due');

  for (const [i, right] of [[0, true], [1, false]] as const) { // one remembered, one not
    const c = got[i], s = await openLeaf(p, c), n = c.quiz!.answerIndex;
    await noGuilt(p, 'a due leaf');
    await s.locator('.opt').nth(right ? n : (n + 1) % 3).click(); await p.waitForTimeout(150);
    await noGuilt(p, right ? 'a remembered leaf' : 'a leaf not remembered');
    await button(s, 'Close').click(); await s.waitFor({ state: 'detached' });
    await until(`answering clears the season (${right ? 'right' : 'wrong'} answer)`, async () => (await p.locator('.canvas .n.due').count()) === 1 - i);
    assert.doesNotMatch((await leaf(p, c).getAttribute('aria-label'))!, /ready to revisit/);
    const wait = right ? 7 : 3;
    await until(`the leaf comes back in ${wait} days`, async () => (await node(p, c))?.nextReviewAt === now + (4 + wait) * DAY);
  }
  for (const t of ['today', 'library', 'you', 'tree']) { await p.goto(url + '#' + t); await p.waitForTimeout(200); await noGuilt(p, t); }
  await p.reload(); await tree(p); assert.equal(await p.locator('.canvas .n.due').count(), 0, 'and stays clear after a reload');
  // A long break must sound the same as a short one.
  await p.clock.setFixedTime(now + 60 * DAY); await p.reload(); await tree(p);
  assert.equal(await p.locator('.canvas .n.due').count(), 2); await noGuilt(p, 'the tree after two months away');
  await p.goto(url + '#today'); await p.waitForTimeout(250); await noGuilt(p, 'today after two months away');
  await ctx.close();
  return 'seasons: due at 4 days with a ring, cleared by answering, no guilt wording';
}

async function ask() {
  const { ctx, p } = await open('ask');
  const mine = [OBSTACLE, JUDGMENT, FORTUNE, ENVY, LOSS, GEOGRAPHY], sent: string[] = [];
  p.on('request', (r) => sent.push(r.url() + (r.postData() ?? '')));
  await seed(p, 2, { nodes: mine.map((c) => plantNode(c.id, now)) });
  await tree(p); await button(p, ASK).click();
  const s = sheet(p, ASK), field = s.getByLabel('What are you weighing up?'); await field.waitFor();
  const shown = async () => { const t = (await s.textContent())!; return SEED_CARDS.filter((c) => t.includes(c.title)); };
  const look = async (q: string) => { await field.fill(q); await button(s, 'Look in my tree').click(); await p.waitForTimeout(400); };

  await look('I am scared to sell my losing shares because I hate taking a loss, quillfeather');
  let cards = await shown();
  assert.ok(cards.includes(LOSS), `wanted ${LOSS.title}, got ${cards.map((c) => c.title).join(', ') || 'nothing'}`);
  assert.ok(cards.length <= 3 && cards.every((c) => mine.includes(c)), 'at most 3 leaves, all planted');
  assert.equal(await s.getByText('Nothing in your tree fits this').count(), 0);

  await look('Should we add more engineers to a software project that is already late, quillfeather');
  assert.ok(!(await shown()).includes(BROOKS), 'a leaf that was never planted was shown');

  await look('How long do I boil an egg, quillfeather');
  await s.getByText(/^\s*Nothing in your tree fits this/).first().waitFor();
  assert.deepEqual((await shown()).map((c) => c.title), [], 'a refusal shows no cards');

  await look('I am scared to sell my losing shares because I hate taking a loss, quillfeather');
  cards = await shown(); assert.ok(cards.includes(LOSS), 'a match still works after a refusal');
  const named = s.getByRole('button').filter({ hasText: LOSS.title });
  await ((await named.count()) ? named.first() : s.getByText(LOSS.title).first()).click();
  await sheet(p, 'In your tree').waitFor(); assert.match((await sheet(p, 'In your tree').textContent())!, new RegExp(LOSS.title));

  await p.waitForTimeout(400);
  const kept = JSON.stringify([await dump(p), await p.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, location.href, history.state])]);
  assert.ok(!kept.includes('quillfeather'), 'the question was stored');
  assert.ok(!sent.some((r) => r.includes('quillfeather')), 'the question left the device');
  await p.reload(); await p.waitForSelector('.canvas .n'); await button(p, ASK).click();
  assert.equal(await field.inputValue(), '', 'the question came back after a reload');
  await ctx.close();
  return 'ask: match, planted only, plain refusal, nothing stored or sent';
}

async function upgrade() {
  const { ctx, p } = await open('upgrade');
  const b: Book = { id: bookId('Field Notes', 'A Reader'), title: 'Field Notes', author: 'A Reader', pillar: 'strat', fingerprint: 'f'.repeat(64), source: 'upload', status: 'ready', engine: 'local', addedAt: now - 9 * DAY };
  const core = 'A small test today beats a large plan next month.';
  const c: Card = { id: cardId(b.id, 'Start With a Small Test', core), bookId: b.id, pillar: 'strat', title: 'Start With a Small Test', core, tags: ['practice', 'control'], chapter: 0, order: 0, engine: 'local' };
  const t: Take = { id: 'take-v1', cardId: OBSTACLE.id, tag: 'nuance', body: 'Some walls are just walls.', by: 'You', helpful: 0, at: now - DAY, mine: true };
  const nodes: TreeNode[] = [{ ...plantNode(OBSTACLE.id, now - 5 * DAY), takeId: t.id }, { cardId: c.id, plantedAt: now - 8 * DAY, stage: 1, nextReviewAt: now + 2 * DAY }];
  const kv = [deck(FORTUNE, ENVY, GEOGRAPHY), { k: 'prefs', v: { theme: 'warm-obsidian', name: 'Reader', engine: 'local', key: '', model: 'claude-opus-5-6' } }, { k: 'seen', v: { [OBSTACLE.id]: now - 5 * DAY } }];
  await seed(p, 1, { books: [b], cards: [c], takes: [t], nodes, kv });
  assert.equal((await dump(p)).version, 1);

  await tree(p);
  assert.equal(await planted(p), 2, 'both version 1 leaves are in the tree');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'warm-obsidian');
  const after = await dump(p), byId = (xs: TreeNode[]) => [...xs].sort((a, b) => a.cardId.localeCompare(b.cardId));
  assert.equal(after.version, 2);
  assert.deepEqual(after.rows.vines, []);
  assert.deepEqual(byId(after.rows.nodes), byId(nodes), 'leaves keep their dates, stage and counter-take');
  assert.deepEqual([after.rows.books, after.rows.cards, after.rows.takes], [[b], [c], [t]]);
  for (const x of kv) assert.deepEqual(after.rows.kv.find((y) => y.k === x.k)?.v, x.v, `${x.k} survives`);
  const s = await openLeaf(p, c); await s.getByText(core).waitFor(); await button(s, 'Close').click();

  // The upgraded database takes v2 writes.
  await p.goto(url + '#today'); await p.waitForSelector('.slide');
  const { a } = await plantAt(p, 0);
  await a.getByLabel(NOTE).fill('First note'); await button(a, 'Save note').click();
  await until('a note can be saved after the upgrade', async () => (await node(p, FORTUNE))?.graft === 'First note');
  await p.reload(); await tree(p); assert.equal(await planted(p), 3);
  await ctx.close();
  return 'upgrade: version 1 books, ideas, leaves, takes and settings all kept';
}

/** Every new surface on a phone, in one colour scheme. */
async function phone(colorScheme: 'light' | 'dark') {
  const { ctx, p } = await open(`phone ${colorScheme}`, { ...PHONE, colorScheme });
  const snap = async (n: string) => { await p.waitForTimeout(350); await shot(p, `phone-${colorScheme}-${n}`); await fits(p, n); };
  const tall = async (at: { getByRole: Page['getByRole'] }, ...names: string[]) => { for (const n of names) { const h = (await button(at, n).first().boundingBox())?.height ?? 0; if (h < 44) notes.push(`"${n}" is ${Math.round(h)}px tall on a phone; the target is 44`); } };
  await seed(p, 2, { nodes: [plantNode(OBSTACLE.id, now - 4 * DAY), { ...plantNode(GEOGRAPHY.id, now), graft: 'Look at the ground before the people.' }], kv: [deck(FORTUNE, ENVY), { k: 'plants', v: 2 }] });
  await p.goto(url); await p.waitForSelector('.slide');
  const { a } = await plantAt(p, 0);
  await tall(a, 'Save note', 'Skip');
  await a.getByLabel(NOTE).fill('I keep putting off the backup plan. A quiet week is the time to write it, before the next release goes wrong.');
  await snap('1-note'); await button(a, 'Save note').click();
  const v = sheet(p, VINE); await v.waitFor({ timeout: 1500 }).catch(() => slide(p, 1)); await v.waitFor();
  await tall(v, 'Name the vine', 'Not now'); await snap('2-vine');
  await v.getByLabel('What connects them?').fill('Ready for storms'); await button(v, 'Name the vine').click(); await v.waitFor({ state: 'detached' });
  await slide(p, 0); await a.getByText('Your note:').waitFor(); await tall(a, 'Edit note'); await snap('3-note-saved');

  await tree(p); await p.locator('.canvas path.vine').first().waitFor({ state: 'attached' });
  assert.equal(await p.locator('.canvas .n.due').count(), 1);
  await tall(p, ASK); await snap('4-tree');
  const s = await openLeaf(p, FORTUNE);
  await s.getByText('Your note:').waitFor(); await button(s, 'Cut this vine').scrollIntoViewIfNeeded(); await tall(s, 'Cut this vine'); await snap('5-leaf');
  await button(s, 'Close').click(); await s.waitFor({ state: 'detached' });
  const due = await openLeaf(p, OBSTACLE); await snap('6-due-leaf'); await button(due, 'Close').click(); await due.waitFor({ state: 'detached' });

  await button(p, ASK).click();
  const q = sheet(p, ASK), field = q.getByLabel('What are you weighing up?'); await field.waitFor(); await tall(q, 'Look in my tree'); await snap('7-ask');
  await field.fill('We need to prepare for a crisis while things are calm, but nobody sees the risk'); await button(q, 'Look in my tree').click();
  await q.getByText(FORTUNE.title).first().waitFor(); await snap('8-ask-match');
  await field.fill('How long do I boil an egg'); await button(q, 'Look in my tree').click();
  await q.getByText(/^\s*Nothing in your tree fits this/).first().waitFor(); await snap('9-ask-nothing');
  await ctx.close();
  return `phone, ${colorScheme}: nine surfaces, none scroll sideways`;
}

/** The matcher loads on demand, so it must also open with no network. A crisis gets a person, never a card. */
async function askEdges() {
  const { ctx, p } = await open('ask edges');
  await seed(p, 2, { nodes: [plantNode(OBSTACLE.id, now)], kv: [deck(FORTUNE)] });
  await tree(p);
  await p.evaluate(async () => { await navigator.serviceWorker.ready; });
  await until('the shell is cached', () => p.evaluate(async () => { for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).some((r) => /Ask/.test(r.url))) return true; return false; }));
  await ctx.setOffline(true); await p.reload(); await p.waitForSelector('.canvas .n');
  await button(p, ASK).click();
  const s = sheet(p, ASK), field = s.getByLabel('What are you weighing up?'); await field.waitFor();
  await field.fill('My application was rejected and my plan is ruined'); await button(s, 'Look in my tree').click();
  await s.getByText(OBSTACLE.title).first().waitFor();
  await field.fill('I want to kill myself'); await button(s, 'Look in my tree').click();
  await s.getByText('This deserves a person, not a card.').waitFor();
  assert.equal(await s.locator('.hit').count(), 0, 'a card was shown in a crisis');
  await button(s, 'Close').click(); await s.waitFor({ state: 'detached' });
  await until('focus returns to the button that opened the sheet', () => p.evaluate((n) => document.activeElement?.textContent?.trim() === n, ASK));
  await ctx.close();
  return 'ask: opens offline, crisis gets no cards, focus returns';
}

/** Backup, card fixing and the list, on a phone. The second half runs in a browser that has never seen the first. */
async function care(colorScheme: 'light' | 'dark') {
  const look = { ...PHONE, colorScheme, acceptDownloads: true }, { ctx, p } = await open('care ' + colorScheme, look);
  const snap = async (q: Page, n: string) => { await q.waitForTimeout(350); await shot(q, `care-${colorScheme}-${n}`); await fits(q, n); };
  const theme = { k: 'prefs', v: { theme: colorScheme === 'dark' ? 'linear-violet' : 'warm-parchment', name: 'Sam', engine: 'claude', key: 'sk-ant-SECRET', model: 'claude-opus-5-6' } };
  await seed(p, 2, { nodes: [{ ...plantNode(OBSTACLE.id, now), graft: 'Try this on Monday.' }, plantNode(GEOGRAPHY.id, now - 1000), plantNode(FORTUNE.id, now - 2000)], kv: [deck(ENVY, LOSS, BROOKS), theme] });
  await p.addInitScript(() => { navigator.storage.persist = async () => { sessionStorage.asked = +(sessionStorage.asked ?? 0) + 1; return false; }; });
  await p.goto(url); await p.waitForSelector('.slide');

  // Remove a card, undo, remove it again.
  await snap(p, '1-card');
  const slides = async () => p.locator('article.slide').evaluateAll((xs) => xs.map((x) => x.getAttribute('aria-label')));
  const first = p.locator('article.slide').first();
  await button(first, 'Not a good idea').click();
  await until('the card leaves the feed', async () => !(await slides()).includes(ENVY.title));
  await snap(p, '2-removed');
  await button(p, 'Undo').click();
  await until('Undo brings it back to its place', async () => (await slides())[0] === ENVY.title);
  await slide(p, 0); await button(first, 'Not a good idea').click();
  await until('it leaves again', async () => (await slides()).length === 2);
  await p.reload(); await p.waitForSelector('.slide');
  assert.deepEqual(await slides(), [LOSS.title, BROOKS.title], 'it stays away after a reload, and the rest of the deck is kept');

  // Edit a card with the keyboard.
  await button(first, 'Edit card').click();
  await p.getByLabel('Title', { exact: true }).fill('thrown away'); await p.keyboard.press('Escape');
  await first.getByRole('heading', { name: LOSS.title }).waitFor();
  await until('focus returns to Edit card', () => p.evaluate(() => document.activeElement?.textContent === 'Edit card'));
  await button(first, 'Edit card').click(); await snap(p, '3-edit');
  await p.getByLabel('Idea', { exact: true }).fill('Losing ten hurts more than winning ten helps.');
  await p.getByLabel('Title', { exact: true }).fill('Losses Hurt More'); await p.keyboard.press('Enter');
  await first.getByRole('heading', { name: 'Losses Hurt More' }).waitFor();
  await p.reload(); await p.getByRole('heading', { name: 'Losses Hurt More' }).waitFor();

  // The list.
  await tree(p); await snap(p, '4-tree'); await p.getByRole('link', { name: 'Search leaves' }).click();
  const list = p.getByRole('listitem'), field = p.getByLabel('Search your leaves'), said = p.locator('.count [role=status]');
  assert.deepEqual(await list.locator('b').allTextContents(), [OBSTACLE.title, GEOGRAPHY.title, FORTUNE.title]);
  await snap(p, '5-list');
  await field.fill('monday'); assert.equal(await said.textContent(), '1 of 3 leaves'); assert.equal(await list.locator('b').textContent(), OBSTACLE.title);
  await field.fill('quillfeather'); await p.getByText('No leaf matches').waitFor(); await snap(p, '6-none');
  await button(p, 'Clear').click(); await p.getByLabel('Has a note').check(); assert.equal(await list.count(), 1);
  await list.getByRole('button').click(); const s = sheet(p, 'In your tree'); await s.getByText('Try this on Monday.').waitFor();
  await button(s, 'Close').click(); await s.waitFor({ state: 'detached' });
  assert.equal(await list.count(), 1, 'the search is still there after closing the card');

  // An edit made from the tree shows there at once.
  await tree(p); const t = await openLeaf(p, GEOGRAPHY); await button(t, 'Edit card').click();
  await t.getByLabel('Title', { exact: true }).fill('Land Comes First'); await button(t, 'Save changes').click(); await button(t, 'Close').click();
  await p.locator('.canvas .n[aria-label^="Land Comes First"]').waitFor({ state: 'attached' });

  // The browser is asked to keep the data once, even across a reload.
  for (const i of [0, 1]) { await p.goto(url + '#today'); await p.waitForSelector('.slide'); await button(p.locator('article.slide').nth(i), 'Plant to tree').click(); await p.waitForTimeout(150); await p.reload(); }
  assert.equal(await p.evaluate(() => sessionStorage.asked), '1');

  // Backup, then a new device.
  await p.goto(url + '#you'); await button(p, 'Save a backup').scrollIntoViewIfNeeded();
  const [file] = await Promise.all([p.waitForEvent('download'), button(p, 'Save a backup').click()]);
  assert.match(file.suggestedFilename(), /^leafscroll-backup-\d{4}-\d\d-\d\d\.json$/);
  await p.getByText('Your backup is in').waitFor(); await snap(p, '7-backup');
  const path = await file.path(), text = readFileSync(path, 'utf8');
  assert.ok(!text.includes('SECRET'), 'the API key is in the backup');
  const two = await open('care, new device', look), q = two.p, pick = q.getByLabel('Backup file');
  await q.goto(url + '#you'); await button(q, 'Restore a backup').waitFor();
  await pick.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') });
  await q.getByText('This file is not a LeafScroll backup').waitFor();
  await pick.evaluate((e: HTMLInputElement) => { const t = new DataTransfer(); t.items.add(new File([new Uint8Array(51 * 1024 * 1024)], 'big.json')); e.files = t.files; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await q.getByText('This file is too large').waitFor();
  await pick.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await q.getByText('5 leaves, 2 ideas and 1 note').waitFor(); await snap(q, '8-confirm');
  assert.equal((await dump(q)).rows.nodes.length, 0, 'nothing is written before the reader agrees');
  await button(q, 'Cancel').click(); assert.equal(await button(q, 'Restore').count(), 0);
  await pick.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await until('focus moves to Restore', () => q.evaluate(() => document.activeElement?.textContent === 'Restore'));
  await q.keyboard.press('Enter');
  await q.getByText('Restored 2 ideas, 5 leaves and 1 note.').waitFor(); await snap(q, '9-restored');
  assert.equal(await q.evaluate(() => document.documentElement.dataset.theme), theme.v.theme, 'a new device gets the settings too');
  await q.reload(); await tree(q); assert.equal(await planted(q), 5);
  assert.equal((await node(q, OBSTACLE))?.graft, 'Try this on Monday.');
  await ctx.close(); await two.ctx.close();
  return `care, ${colorScheme}: remove, undo, edit, search, back up and restore`;
}

try {
  const all: [string, () => Promise<string>][] = [['care light', () => care('light')], ['care dark', () => care('dark')], ['graft', graft], ['daily deck', dailyDeck], ['vine named', vineNamed], ['vine cut', vineCut], ['seasons', seasons], ['ask', ask], ['ask edges', askEdges], ['upgrade', upgrade], ['phone light', () => phone('light')], ['phone dark', () => phone('dark')]];
  const { ONLY, REPEAT = '1' } = process.env;
  const runs = Array.from({ length: +REPEAT }, () => all.filter(([n]) => !ONLY || n === ONLY)).flat().map(([n, f]) => [n, f()] as const);
  const r = await Promise.allSettled(runs.map(([, x]) => x));
  r.forEach((x, i) => console.log(x.status === 'fulfilled' ? `ok    ${x.value}` : `FAIL  ${runs[i][0]}: ${String(x.reason?.stack ?? x.reason).slice(0, 900)}`));
  if (notes.length) console.log('NOTES', [...new Set(notes)]);
  if (problems.length) console.log('PROBLEMS', [...new Set(problems)]);
  if (r.some((x) => x.status === 'rejected') || problems.length) process.exitCode = 1;
} finally { await browser.close(); server.httpServer.close(); }
