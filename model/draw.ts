// Draws leaf candidates to label: runs of sentences from real sections, exactly as the app would consider them.
//   node model/draw.ts <dir of .txt books> <groups per book> <per group> <seed> > candidates.tsv
// Columns: book, group, position in paragraph, paragraph length, centrality, the leaf, previous sentence, next sentence, the sentence as printed.
import { readFileSync, readdirSync } from 'node:fs';
import { asLeaf, centrality, readSection } from '../src/ingest/extract.ts';
import { parseTxt } from '../src/ingest/plain.ts';
const [dir, groups, per, seed0] = [process.argv[2], +process.argv[3], +process.argv[4], +process.argv[5]];
let seed = seed0;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.txt')).sort()) {
  const secs = [...parseTxt(readFileSync(`${dir}/${f}`)).sections].filter((s) => s.blocks.length > 4);
  let made = 0;
  for (let tries = 0; made < groups && tries < 80; tries++) {
    const r = readSection(secs[Math.floor((0.05 + rnd() * 0.9) * secs.length)]);
    const all = r.sents.flatMap((x) => { const t = asLeaf(x); return t ? [{ x, t }] : []; });
    if (r.total < 500 || all.length < per) continue;
    const at = Math.floor(rnd() * (all.length - per + 1));
    for (const { x, t } of all.slice(at, at + per)) console.log([f.replace('.txt', ''), made, x.pos, x.len, centrality(x, r.tf).toFixed(3), t, r.sents[x.i - 1]?.s ?? '', r.sents[x.i + 1]?.s ?? '', x.s].join('\t'));
    made++;
  }
}
