import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const svg = readFileSync('public/icon.svg', 'utf8');
const b = await chromium.launch({ channel: 'chrome' });
for (const n of [192, 512]) {
  const p = await b.newPage({ viewport: { width: n, height: n } });
  await p.setContent(`<body style="margin:0">${svg.replace('<svg ', `<svg width="${n}" height="${n}" style="display:block" `)}`);
  await p.screenshot({ path: `public/icon-${n}.png` });
}
await b.close();
