import type { Book, Card, EngineConfig, FromWorker, Pillar } from '../types.ts';
import { bookId, fingerprint } from '../ids.ts';
import { chunkSection, extractSection, type ExtractCtx } from './extract.ts';
import { countPillars, emptyCounts, topPillar } from './pillars.ts';
import { parseEpub } from './epub.ts';
import { parseTxt } from './plain.ts';

type Emit = (m: FromWorker) => void;

export async function ingest(job: string, name: string, buf: ArrayBuffer, engine: EngineConfig, emit: Emit, gate: () => Promise<void>, signal: AbortSignal) {
  const t0 = performance.now();
  const data = new Uint8Array(buf);
  const pdf = data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46;
  const zip = data[0] === 0x50 && data[1] === 0x4b;
  if (!pdf && !zip && !/\.(txt|md)$/i.test(name)) throw new Error('LeafScroll reads EPUB, PDF and plain text files.');
  const doc = pdf ? await (await import('./pdf.ts')).parsePdf(data) : zip ? parseEpub(data) : parseTxt(data);

  const title = doc.title || name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').trim() || 'Untitled';
  const author = doc.author || 'Unknown author';
  const id = bookId(title, author);
  const counts = countPillars(`${title} ${doc.subjects}`, emptyCounts(), 4);
  const book: Book = { id, title, author, pillar: topPillar(counts), fingerprint: await fingerprint(title, author), source: 'upload', status: 'processing', engine: engine.mode, addedAt: Date.now() };
  emit({ type: 'meta', job, book });
  await gate(); // main thread checks for a duplicate before we spend any work

  const ctx: ExtractCtx = { bookId: id, seen: [], titles: new Set(), order: 0, counts };
  let total = 0;
  let note: string | undefined;
  const send = (cards: Card[]) => { if (cards.length) { total += cards.length; emit({ type: 'cards', job, cards }); } };
  const pillar = (): Pillar => topPillar(counts);

  type Claude = ReturnType<typeof import('./claude.ts')['claudeEngine']>;
  let claude: Claude | null = null; // null once it has been given up on
  let paid: Claude | null = null; // the same engine, kept for its running cost
  let chunks = 0, missed = 0;
  let toCards!: typeof import('./claude.ts')['toCards'];
  if (engine.mode === 'claude' && engine.key) {
    const m = await import('./claude.ts');
    claude = paid = m.claudeEngine(engine.key, engine.model ?? 'claude-opus-5-6', signal);
    toCards = m.toCards;
  }

  const pool = new Set<Promise<void>>();
  let last = 0;
  for await (const sec of doc.sections) {
    if (signal.aborted) return;
    countPillars(sec.blocks.map((b) => b.t).join(' '), counts);
    if (!claude) {
      send(extractSection(sec, ctx, pillar()));
      const now = performance.now();
      if (now - last > 60) {
        emit({ type: 'progress', job, done: sec.frac, label: sec.title });
        last = now;
        await new Promise((r) => setTimeout(r)); // let a cancel message in
      }
      continue;
    }
    for (const ch of chunkSection(sec)) {
      while (pool.size >= 6) await Promise.race(pool);
      if (signal.aborted) return;
      const p: Promise<void> = (async () => {
        let raw: unknown = null;
        chunks++;
        if (claude) {
          try { raw = await claude.extract(ch.text, title, author, sec.title); }
          catch (e) {
            if (signal.aborted) return;
            note = `Finished on this device because ${(e as Error).message}.`;
            claude = null;
          }
        }
        if (signal.aborted) return;
        // An empty list is an answer: the passage held no idea. Anything else means the chunk was not read.
        const read = Array.isArray((raw as { cards?: unknown } | null)?.cards);
        if (!read) missed++;
        send(read ? toCards(raw, ctx, sec, pillar()) : extractSection(ch.sec, ctx, pillar(), 3));
        emit({ type: 'progress', job, done: sec.frac * 0.98, label: sec.title, cost: paid?.cost });
      })().finally(() => pool.delete(p));
      pool.add(p);
      if (!claude) await p;
    }
  }
  await Promise.all(pool);
  if (signal.aborted) return;
  if (!total) throw new Error('No ideas were found in this file. It may be too short, or made mostly of images or tables.');
  if (paid && missed && !note) note = `Claude could not read ${missed} of ${chunks} parts, so ${missed > 1 ? 'those were' : 'that one was'} read on this device.`;
  emit({ type: 'done', job, pillar: pillar(), ms: Math.round(performance.now() - t0), note, cost: paid?.cost });
}
