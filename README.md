# LeafScroll

A calm reading app. Books become short idea cards, you get eight a day, and the ones you keep grow into a tree.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check and production build in dist/
npm test           # ranking, ingest, Claude engine (mocked), vines, seasons, ask, database rules
npm run e2e:v2     # notes, vines, seasons and ask in installed Chrome; run a build first
npm run e2e        # drives the build in installed Chrome; optional args: book.epub paper.pdf screenshot-dir
```

## How a book becomes ideas

`src/ingest/` runs in a Web Worker and streams cards chapter by chapter.

| Step | File |
| --- | --- |
| Read EPUB, PDF or text | `epub.ts`, `pdf.ts`, `plain.ts` |
| Score each sentence as core, mechanism, example or noise | `features.ts`, `weights.ts` |
| Assemble, name and de-duplicate cards, write a recall question | `extract.ts` |
| Or send 600 to 1,000 word chunks to Claude | `claude.ts` |

**On-device engine (default).** Two small models, about 36 KB together. The *picker* decides which sentences become leaves; a second model finds the explanation and example to go with them. They select the author's own sentences and cannot write new ones, and the questions are fill-in-the-word. On 20 books neither engine had seen, graded blind, 48% of the picker's cards were usable against 33% for the hand-tuned formula it replaced, counting only cards where the two differed. So about half its cards still miss. How it was trained, tested and can be retrained: `model/PICKER.md`. The second model learns from `model/labels.tsv` with `npm run train`. To see the cards for a file: `node model/try.ts book.epub`.

**Claude engine.** The reader adds an API key under You. It writes each idea fresh, with a scenario question. If the key fails or the network drops, the rest of the book is finished on the device. The default model, Claude Opus 5.6, requires 30-day data retention on the Anthropic account.

## What the tree does

- **Graft it.** After planting, the reader can add a note of up to 140 characters: how does this apply to you?
- **Name the vine** (`src/vine.ts`). After every third planting, two leaves from different books that share a tag are offered as a pair to name. If no true pair exists, nothing is offered. The offer waits until the note is finished.
- **Seasons** (`src/seasons.ts`, `src/algo.ts`). Leaves come back after 3, 7 and 21 days. A due leaf turns amber and gains a ring, so colour is never the only sign. There are no streaks or badges.
- **Ask your tree** (`src/ask.ts`). Matches a question to planted leaves on the device. Questions are never stored or sent. A question that suggests self-harm gets a pointer to human help and no cards (`src/crisis.ts`, English phrases only).

Ask your tree compares the question with each leaf's text, tags and *situations*: short descriptions of when the idea helps. Starter ideas have them in `src/ask-situations.ts`, and Claude writes them for each new card. On-device cards have none, so they match on their own words only and are found less often.

On 96 questions written without sight of the matcher, with all 32 starter leaves planted, it found a fitting leaf for 25 of 48 dilemmas, and stayed silent on all 48 questions that no leaf fits. Six of the 32 cards it showed were not on the list of accepted answers. It is tuned to say nothing rather than guess. `tests/ask-blind.test.ts` checks this and prints totals only: tuning to its individual misses would end its value.

## Cloud features (optional)

Sync, the shared pool, public trees and shared counter-takes need Supabase. Without it the app is complete on one device, and Compare Trees works through links that carry the tree inside them.

1. Create a Supabase project and run `supabase/migrations/0001_init.sql`, then `0002_v2.sql`, then `supabase/seed.sql`. If you already run version 1, apply `0002_v2.sql` before you deploy this version, or signed-in readers will see "Sync failed".
2. Copy `.env.example` to `.env.local` and fill in the URL and anon key.
3. Add your site's address to the Auth redirect list.

Notes and vines sync to tables that only their owner can read. They never appear in public trees or share links. When two devices edit the same note, the later edit wins by device clock. Edits made while signed out are sent to the next account that signs in on that device.

After changing `src/seed.ts`, run `node supabase/make-seed.ts`.

## Differences from the specification

- **Preact replaces React** through its compatibility layer. The code imports from `react`, so removing the Preact plugin and alias switches back.
- **`fflate` replaces JSZip, and a small scanner replaces `DOMParser`**, which does not exist inside Web Workers.
- **Sharing is opt-in for each book.** On-device cards quote the author, so nothing is published until the reader chooses it. Only cards are sent, never the file.
- **Extra table `counter_take_votes`**, so a vote counts once and scores cannot be forged.
- **Private books do not sync.** Only leaves from starter and shared books do.
- **No WebGPU model.** It would add a download of hundreds of megabytes.
