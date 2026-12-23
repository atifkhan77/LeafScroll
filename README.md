# LeafScroll

**A calm reading app that turns books into a tree of ideas.**

Add an EPUB or PDF. LeafScroll picks out its best ideas as short cards and shows you eight a day, then stops. The ideas you keep become leaves on a tree, which you can revisit, connect and ask for advice.

It runs in the browser, installs like an app, works offline and needs no account. By default your books never leave your device.

![A tree with coloured branches for each subject, books along each branch, and planted ideas as leaves](docs/images/tree.png)

| Today | Name the vine | Revisit | Ask your tree |
| --- | --- | --- | --- |
| ![An idea card with an example and a box for a note](docs/images/feed.png) | ![Two leaves from different books joined by a vine](docs/images/vine.png) | ![An amber leaf with a recall question](docs/images/revisit.png) | ![A question matched to one planted leaf](docs/images/ask.png) |

**Contents:** [Features](#features) · [Quick start](#quick-start) · [How a book becomes ideas](#how-a-book-becomes-ideas) · [How well it works](#how-well-it-works) · [Privacy](#privacy) · [Cloud features](#cloud-features-optional) · [Project layout](#project-layout) · [Testing](#testing) · [Design choices](#design-choices) · [Known limits](#known-limits) · [Credits](#credits)

## Features

| Feature | What it does |
| --- | --- |
| **Daily deck** | Eight cards a day, chosen to fill gaps in your tree and link subjects. There is an end, not an endless feed. |
| **Idea cards** | One idea each, with an explanation, an example and a recall question where the book provides them. |
| **Your tree** | Planted ideas grow under eight subjects, from Philosophy to Technology & AI. |
| **Graft it** | Add a note of up to 140 characters when you plant: how does this apply to you? |
| **Name the vine** | After every third planting, two leaves from different books that share a tag are offered as a pair to name. If no true pair exists, nothing is offered. |
| **Seasons** | Leaves come back after 3, 7 and 21 days. A due leaf turns amber and gains a ring. There are no streaks or badges. |
| **Ask your tree** | Describe a dilemma and get a leaf you planted that fits it, or a plain "nothing fits". |
| **Counter-takes** | Add a contradiction, nuance, example or link to another book to any idea. |
| **Search leaves** | Find a leaf by a word, book, subject or your own note, in a plain list. |
| **Fix or remove a card** | Rewrite a card's title and idea, or tap "Not a good idea" and it stays away, even if the book is read again. |
| **Back up and restore** | Save your ideas, leaves, notes, vines and counter-takes in one file. You see what a file holds before you restore it, and restoring only adds. |
| **Compare trees** | Share a link and see where two trees overlap. The tree is packed inside the link, so no server is involved. |

The app starts with 32 ideas from well-known books, so there is something to read before you add your own.

## Quick start

You need [Node.js](https://nodejs.org) 22.18 or later. It is developed on Node 24.

```sh
git clone https://github.com/atifkhan77/LeafScroll.git
cd LeafScroll
npm install
npm run dev
```

Open <http://localhost:5173>, go to **Library** and choose **Add a book**. EPUB, PDF, `.txt` and `.md` files work. Copy-protected (DRM) books do not.

To deploy, run `npm run build` and serve the `dist/` folder from any static host. Use HTTPS, which browsers require for offline use and installing.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type-check and production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit tests |
| `npm run e2e` | Browser tests of the core app |
| `npm run e2e:v2` | Browser tests of notes, vines, seasons, ask, search, card fixes and backup |
| `npm run train` | Retrain the sentence-type model |

## How a book becomes ideas

Everything in `src/ingest/` runs in a Web Worker, so the page stays responsive. Cards appear chapter by chapter while the rest of the book is still being read.

```mermaid
flowchart LR
  A[EPUB, PDF or text] --> B[Clean chapters<br/>and sentences]
  B --> C{Engine}
  C -->|on device, default| D[Sentence types:<br/>claim, explanation,<br/>example, noise]
  D --> E[Leaf picker chooses<br/>the best claims]
  E --> F[Add explanation, example,<br/>title and question]
  C -->|your Claude API key| G[Claude writes<br/>each idea]
  F --> H[Cards]
  G --> H
```

**On-device engine (default).** Two small models, about 36 KB of weights together, do the work without a network connection:

- The **leaf picker** (`picker.ts`) decides which sentences deserve to be a leaf, from their words, their wording and where they sit in the paragraph.
- The **sentence-type model** (`features.ts`) finds the explanation and example to go with each one.

This engine selects the author's own sentences. It cannot rewrite them, and its questions are fill-in-the-word.

**Claude engine (optional).** Add a Claude API key under **You**, and Claude writes each idea fresh with a scenario question. It costs money for each book, billed to your key. If the key fails or the network drops, the rest of the book is finished on the device. If Claude cannot read one part, that part is read on the device and the app says so. The default model, Claude Opus 5.6, requires 30-day data retention on the Anthropic account.

To see the cards for a file without opening the app:

```sh
node model/try.ts book.epub
```

## How well it works

**Leaf picker.** The picker replaced a hand-tuned formula. Both ran on 20 books by authors neither had seen, and 240 cards on which they differed were graded without knowing which one chose them.

| | Formula | Leaf picker |
| --- | --- | --- |
| Usable cards | 33% | **48%** |
| Strong cards | 3% | **9%** |

It was better in 14 books, level in 3 and worse in 3. About half the cards in that test were still not good leaves. All grades came from one grader, Claude. [model/PICKER.md](model/PICKER.md) has the method, the full results, including a smaller test that was inconclusive, and steps to retrain it.

**Ask your tree.** Tested on 96 questions written without sight of the matcher, with all 32 starter leaves planted:

- It found a fitting leaf for 25 of 48 dilemmas.
- It stayed silent on all 48 questions that no leaf fits.
- Of the 32 cards it showed, 6 were not on the list of accepted answers.

It is tuned to say nothing rather than guess. It finds cards from your own books less often than starter or Claude cards, because those also carry short descriptions of when the idea helps.

## Privacy

| Data | Where it goes |
| --- | --- |
| Books you add | Read on your device. With the Claude engine, their text is sent to Anthropic. |
| Cards, tree, notes, vines | Stored in your browser. Synced only if you set up the cloud features and sign in. |
| Questions to your tree | Never stored or sent. |
| Claude API key | Stored in your browser and sent only to Anthropic. |
| Share links | Contain your planted ideas, but not your notes or vines. Anyone with the link can read them. |
| Backup files | Saved to your downloads. They are not encrypted and contain your private notes, but not your Claude API key or the book files. |

Clearing your browser's site data deletes your tree. To keep it, save a backup under **You**. Sync also keeps it, except for leaves from private books.

A question to your tree that suggests self-harm gets a pointer to human help instead of cards. This recognises English phrases only.

## Cloud features (optional)

Sync, the shared pool of books, public trees and shared counter-takes need a [Supabase](https://supabase.com) project. Everything else works without one.

1. Create a project and run these in order: `supabase/migrations/0001_init.sql`, `supabase/migrations/0002_v2.sql`, `supabase/migrations/0003_uprooted.sql`, `supabase/migrations/0004_newest_removal.sql`, `supabase/seed.sql`.
2. Copy `.env.example` to `.env.local` and fill in the URL and anon key.
3. Add your site's address to the Auth redirect list.

If you already run an earlier version, apply the migrations you do not have yet, in order, before you deploy this one. Otherwise signed-in readers will see "Sync failed".

- **Trees are public** once synced. Notes and vines sync to tables that only their owner can read, and never appear in public trees.
- **Private books do not sync.** Only leaves from starter and shared books do.
- **Sharing a book is opt-in.** Only its cards are sent, never the file. On-device cards quote the author, so consider copyright before you share.
- **Removing a leaf removes it on every device,** even if you were offline at the time. Planting it again brings it back.
- **Edited and removed cards** stay on the device where you changed them. A backup carries them to another one.
- **When two devices edit the same note,** the later edit wins by device clock.
- **Edits made while signed out** wait for the last account that was signed in on that device, or for the first one to sign in. Another account's notes, vines and removals are never touched.
- **A shared browser still shows one tree.** Leaves left on it are added to the next account that signs in, and that person can see the notes on them. Use separate browser profiles to keep two people's trees apart.

After changing `src/seed.ts`, run `node supabase/make-seed.ts`.

## Project layout

```
src/
  ui/          screens: feed, tree, library, ask, notes, vines
  ingest/      book readers, both engines and the model weights
  algo.ts      daily deck and review schedule
  ask.ts       matches questions to leaves
  vine.ts      finds pairs of leaves worth connecting
  seasons.ts   when leaves come back
  backup.ts    saves and restores one file
  search.ts    finds planted leaves
  share.ts     packs a tree into a link
  store.ts     app state;  db.ts: browser storage;  cloud.ts: sync
model/         training data, scripts and results
supabase/      database tables, access rules and starter data
tests/         unit, database and browser tests
```

Built with Preact, TypeScript and Vite. PDF.js and fflate read the books.

## Testing

```sh
npm test              # ranking, ingest, vines, seasons, ask, backup, sync and database rules
npm run build         # the browser tests drive this build
npm run e2e
npm run e2e:v2
```

The browser tests need Google Chrome installed. To include real files and save screenshots: `node tests/e2e.ts book.epub paper.pdf shots/`.

The unit tests replace Claude with a mock and run the SQL on an in-memory Postgres. The sync tests run several copies of the app against it as separate devices. Live calls to Claude and a live Supabase project have not been tested.

`tests/ask-blind.test.ts` prints totals only, on purpose. Tuning Ask your tree to its individual misses would end the test's value.

## Design choices

- **Preact instead of React**, for size. The code imports from `react`, so removing the Preact plugin and alias switches back.
- **`fflate` and a small scanner** read EPUBs, because `DOMParser` does not exist inside Web Workers.
- **No large in-browser language model.** It would add a download of hundreds of megabytes.
- **Votes have their own table**, so each reader's vote counts once and scores cannot be forged.
- **Colour is never the only sign.** Due leaves also gain a ring, and waiting leaves are dashed.

## Known limits

- The on-device engine and Ask your tree are built for English.
- Scanned PDFs have no text to read. Some cards from complex PDFs start mid-sentence.
- On-device titles are built from the sentence's own words and can read awkwardly.
- The app has not been tested on a physical phone or with a screen reader.

## Credits

- Training sentences come from public-domain books on [Project Gutenberg](https://www.gutenberg.org) and from PLOS articles under CC BY, listed in [model/PLOS-CREDITS.md](model/PLOS-CREDITS.md).
- The Newsreader font is used under the SIL Open Font License ([licence](public/fonts/LICENSE.txt)).

This project does not have a licence yet.
