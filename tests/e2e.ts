// Drives the production build in installed Chrome. Needs `npm run build` first.
//   node tests/e2e.ts [book.epub] [paper.pdf] [screenshot dir]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const [epub, pdf, shots] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const server = await preview({ preview: { port: 4188, strictPort: true }, logLevel: 'error' });
const url = 'http://localhost:4188/';
const browser = await chromium.launch({ channel: 'chrome' });
const problems: string[] = [];
const watch = (p: Page, n: string) => {
  p.on('requestfailed', (r) => r.failure()?.errorText !== 'net::ERR_ABORTED' && problems.push(`${n}: failed ${r.url()} ${r.failure()?.errorText}`));
  p.on('pageerror', (e) => problems.push(`${n}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') problems.push(`${n}: ${m.text()}`); });
};
const shot = (p: Page, n: string) => (shots ? p.screenshot({ path: `${shots}/${n}.png` }) : null);
// v2: every third planting may offer a vine. This test is about v1 behaviour, so it declines.
const noVines = (p: Page) => p.addLocatorHandler(p.getByRole('dialog', { name: 'Two leaves touch' }), () => p.getByRole('button', { name: 'Not now' }).click());
const noOverflow = async (p: Page, n: string) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} scrolls sideways`);

async function mobile() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  ctx.setDefaultTimeout(6000);
  const p = await ctx.newPage(); watch(p, 'mobile'); await noVines(p);
  await p.goto(url); await p.waitForSelector('.slide');
  const paint = await p.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime);
  await p.waitForTimeout(600); await shot(p, 'm0-splash');
  await p.waitForTimeout(1100);
  assert.equal(await p.locator('article.slide').count(), 8);
  await p.locator('article.slide').first().getByText('Plant to tree').click();
  await p.locator('article.slide').first().getByText('Show an example').click();
  await p.waitForTimeout(500); await shot(p, 'm1-feed'); await noOverflow(p, 'feed');
  for (let i = 1; i <= 8; i++) {
    await p.evaluate((i) => document.querySelectorAll('.slide')[i].scrollIntoView({ behavior: 'instant' as ScrollBehavior }), i);
    await p.waitForTimeout(90);
    if (i === 2) { await p.locator('article.slide').nth(2).locator('.opt').first().click(); await p.waitForTimeout(150); await shot(p, 'm2-quiz'); }
    if (i < 6) await p.locator('article.slide').nth(i).getByText('Plant to tree').click();
  }
  await p.waitForTimeout(300); await shot(p, 'm3-end');
  assert.match(await p.locator('.end').innerText(), /planted 6 new ideas/);
  await p.getByText('See your tree').click(); await p.waitForSelector('.canvas .n'); await p.waitForTimeout(300); await shot(p, 'm4-tree');
  assert.equal(await p.locator('.canvas .n:not(.g)').count(), 6);
  await p.locator('.canvas .n').first().click(); await p.waitForSelector('dialog[open]'); await p.waitForTimeout(300); await shot(p, 'm5-sheet');
  await p.getByRole('button', { name: 'Close' }).click();
  await p.reload(); await p.waitForSelector('.canvas .n');
  assert.equal(await p.locator('.canvas .n:not(.g)').count(), 6, 'the tree survives a reload');
  await p.goto(url + '#you'); await p.waitForTimeout(200); await shot(p, 'm6-you'); await noOverflow(p, 'you');
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(400);
  await ctx.setOffline(true); await p.goto(url + '#library'); await p.reload(); await p.waitForSelector('.drop'); await noOverflow(p, 'library');
  if (epub) { await p.setInputFiles('input[type=file]', epub); await p.getByText('Read the first 8').waitFor({ timeout: 15000 }); }
  await shot(p, 'm7-offline-library');
  await ctx.close();
  return { fcp: Math.round(paint!) };
}

async function desktop() {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, colorScheme: 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  ctx.setDefaultTimeout(6000);
  const p = await ctx.newPage(); watch(p, 'desktop'); await noVines(p);
  await p.goto(url + '#library'); await p.waitForTimeout(1600);
  const times: Record<string, string> = {};
  for (const [f, n] of [[epub, 'epub'], [pdf, 'pdf']] as const) {
    if (!f) continue;
    while (await p.getByText('Dismiss').count()) await p.getByText('Dismiss').first().click();
    const t = Date.now();
    await p.setInputFiles('input[type=file]', f);
    await p.locator('.job .btn.main').first().waitFor({ timeout: 30000 });
    const first = Date.now() - t;
    await p.locator('.job').first().getByText('Read the first 8').waitFor({ timeout: 30000 });
    times[n] = `first ideas ${first} ms, whole file ${Date.now() - t} ms`;
    if (n === 'epub') await shot(p, 'd1-library');
    await p.locator('.job .btn.main').first().click(); await p.waitForSelector('article.slide'); await p.waitForTimeout(250); await shot(p, `d2-${n}-card`);
    for (let i = 0; i < 6; i++) { await p.locator('article.slide').nth(i).getByText('Plant to tree').click(); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(450); }
    await p.goto(url + '#library'); await p.waitForTimeout(100);
    if (n === 'epub') {
      await p.setInputFiles('input[type=file]', f); await p.getByText('nothing was read twice').waitFor({ timeout: 5000 });
    }
  }
  await p.goto(url + '#today'); await p.waitForTimeout(100);
  if (await p.getByText('Back to today').count()) await p.getByText('Back to today').click();
  await p.waitForTimeout(200); await p.locator('article.slide').first().getByText('Plant to tree').click(); await p.waitForTimeout(500); await shot(p, 'd3-today');
  await p.locator('article.slide').first().getByText(/counter-take/).click(); await p.waitForSelector('dialog[open]');
  await p.fill('#tk', 'It breaks when the stakes are small.'); await p.getByRole('button', { name: 'Add counter-take' }).last().click();
  await p.getByText('It breaks when').waitFor(); await p.waitForTimeout(250); await shot(p, 'd4-takes'); await p.keyboard.press('Escape');
  await p.goto(url + '#tree'); await p.waitForSelector('.canvas .n'); await p.waitForTimeout(250); await shot(p, 'd5-tree');
  await p.getByText('Share and compare').click(); await p.getByText('Link copied').waitFor();
  const link = await p.evaluate(() => navigator.clipboard.readText());

  const c2 = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  c2.setDefaultTimeout(6000);
  const q = await c2.newPage(); watch(q, 'compare'); await noVines(q);
  await q.goto(url); await q.waitForTimeout(1500);
  for (let i = 0; i < 4; i++) { await q.locator('article.slide').nth(i).getByText('Plant to tree').click(); await q.keyboard.press('ArrowDown'); await q.waitForTimeout(450); }
  await q.goto(link); await q.waitForSelector('.overlap'); await q.waitForTimeout(300); await shot(q, 'd6-compare');
  const line = await q.locator('.overlap p').first().innerText();
  assert.match(line, /overlap/);
  const n = await q.locator('.canvas .n.g').count();
  await q.locator('.canvas .n.g').first().focus(); await q.keyboard.press('Enter');
  await q.locator('dialog').getByText('Plant to tree').click(); await q.getByRole('button', { name: 'Close' }).last().click();
  await q.waitForTimeout(150);
  assert.equal(await q.locator('.canvas .n.g').count(), n - 1, 'a leaf from another tree can be planted');
  await q.goto(url + '#compare=broken'); await q.getByText('This link is incomplete').waitFor();
  await ctx.close(); await c2.close();
  return { ...times, linkLength: link.length, line };
}

try {
  const r = await Promise.allSettled([mobile(), desktop()]);
  for (const x of r) console.log(x.status === 'fulfilled' ? x.value : String(x.reason?.stack ?? x.reason).slice(0, 900));
  if (problems.length) console.log('PROBLEMS', [...new Set(problems)]);
  if (r.some((x) => x.status === 'rejected') || problems.length) process.exitCode = 1;
} finally { await browser.close(); server.httpServer.close(); }
