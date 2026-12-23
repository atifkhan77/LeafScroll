// Print the cards the on-device engine makes from a file: node model/try.ts book.epub [count]
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { ingest } from '../src/ingest/pipeline.ts';
import type { Card } from '../src/types.ts';
const f = process.argv[2], n = Number(process.argv[3] ?? 12);
const b = readFileSync(f);
const cards: Card[] = [];
let first = 0; const t = performance.now();
await ingest('x', basename(f), b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, { mode: 'local' }, (m) => {
  if (m.type === 'meta') console.log(m.book.title, '|', m.book.author, '|', m.book.pillar);
  if (m.type === 'cards') { first ||= performance.now() - t; cards.push(...m.cards); }
  if (m.type === 'done') console.log(`${cards.length} cards, first after ${first.toFixed(0)}ms, all ${m.ms}ms, pillar ${m.pillar}, mech ${cards.filter((c) => c.mechanism).length}, ex ${cards.filter((c) => c.example).length}, quiz ${cards.filter((c) => c.quiz).length}, chapters ${new Set(cards.map((c) => c.chapter)).size}`);
}, async () => {}, new AbortController().signal);
const step = Math.max(1, Math.floor(cards.length / n));
for (let i = 0; i < cards.length; i += step) { const c = cards[i]; console.log(`\n# ${c.title} [${c.pillar} ch${c.chapter}] ${c.tags}\n  C ${c.core}\n  M ${c.mechanism ?? '-'}\n  E ${c.example ?? '-'}\n  Q ${c.quiz ? c.quiz.options.map((o, i) => (i === c.quiz!.answerIndex ? '*' : '') + o).join('/') : '-'}`); }
