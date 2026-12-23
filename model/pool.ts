// Draws ungraded sentences for the picker's student model, exactly as the app would consider them.
//   node model/pool.ts <dir of .txt books> <per book> <out prefix>    writes <prefix>0.tsv ... <prefix>5.tsv
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { asLeaf, centrality, readSection } from '../src/ingest/extract.ts';
import { parseTxt } from '../src/ingest/plain.ts';
const [dir, per, prefix] = [process.argv[2], +process.argv[3], process.argv[4]];
const HELD_OUT = ['mill', 'smiles', 'lipp', 'schopen', 'plos_rules', 'plos_persp'];
// Sentences that already have a grade in batch 1 are left out.
const known = new Set(readFileSync(new URL('./picks.tsv', import.meta.url), 'utf8').trimEnd().split('\n').map((l) => l.split('\t')).filter((c) => c[2] !== 'x').map((c) => c[9]));
let seed = 5;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const out: string[] = [];
for (const f of readdirSync(dir).filter((f) => f.endsWith('.txt')).sort()) {
  const book = f.replace('.txt', '');
  if (HELD_OUT.includes(book)) continue;
  const c: string[] = [];
  for (const sec of parseTxt(readFileSync(`${dir}/${f}`)).sections) {
    const r = readSection(sec);
    if (r.total < 60) continue;
    for (const x of r.sents) { const t = asLeaf(x); if (t && !known.has(x.s)) c.push([0, book, sec.title.replace(/\s/g, ' '), x.pos, x.len, centrality(x, r.tf).toFixed(3), t, r.sents[x.i - 1]?.s ?? '', r.sents[x.i + 1]?.s ?? '', x.s].join('\t')); }
  }
  for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  out.push(...c.slice(0, per));
}
for (let k = 0; k < 6; k++) writeFileSync(`${prefix}${k}.tsv`, out.filter((_, i) => i % 6 === k).join('\n') + '\n');
console.log(out.length);
