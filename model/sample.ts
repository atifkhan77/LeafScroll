// Draws the sentence sample that was hand-labelled by Claude (see labels.tsv).
// usage: node model/sample.ts <dir of gutenberg .txt files> <per book>
import { readFileSync, readdirSync } from 'node:fs';
import { splitSentences, cleanText } from '../src/ingest/text.ts';
const [dir, per] = [process.argv[2], Number(process.argv[3] ?? 36)];
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.txt')).sort()) {
  const raw = readFileSync(`${dir}/${f}`, 'utf8').replace(/\r/g, '');
  const body = raw.slice(raw.indexOf('*** START'), raw.indexOf('*** END'));
  const paras = body.split(/\n\s*\n/).map(cleanText).filter((p) => p.length > 60);
  for (let i = 0; i < per; i++) {
    const ss = splitSentences(paras[Math.floor((0.06 + rnd() * 0.88) * paras.length)]);
    const s = ss[Math.floor(rnd() * ss.length)];
    if (s.length < 25 || s.length > 330) { i--; continue; }
    console.log(`${f.replace('.txt', '')}\t${s}`);
  }
}
