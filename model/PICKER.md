# The leaf picker

Decides which sentences of a chapter become leaves. The app ships `src/ingest/pick-weights.ts`: 32,768 one-byte word weights plus about 75 weights for wording and position. Nothing leaves the device and no download is needed.

## How it was made

1. **Grades.** `picks.tsv` holds 2,470 sentences from 35 books, graded by Claude: 0 not a leaf, 1 acceptable, 2 strong. No model score was visible while grading. All grades come from one grader, so they carry one taste. Columns: grade, book, group, position, paragraph length, centrality, leaf text, previous sentence, next sentence, sentence as printed. Rows with group `x` were drawn singly and only train.
2. **Teacher.** A logistic model over two sentence encoders (all-MiniLM-L6-v2 and bge-small-en-v1.5), fitted to the grades. Too large for the app.
3. **Student.** The teacher scored 92,268 ungraded sentences from 87 books, and the small model learned from those.

## Results

| Test | Old formula | Picker |
|---|---|---|
| Cross-validation by book, top 2 of each run: usable | 35% | 44% |
| Six held-out books, 36 picks: usable | 33% | 39% |
| Six held-out books, 36 picks: strong | 17% | 14% |
| Six held-out books: ranking (AUC) | 0.65 | 0.75 |
| **20 new books, blind, 240 cards: usable** | **33%** | **48%** |
| **20 new books, blind, 240 cards: strong** | **3%** | **9%** |

The six-book test was too small to decide, so the finished model was run once against the old formula on 20 books by authors neither had seen. The cards on which the two differed (up to six a side per book) were shuffled and graded without knowing their source. The picker was better in 14 books, level in 3 and worse in 3. The two engines agree on about 41% of cards, which this test leaves out. Grades are in `blind.tsv`.

`node model/picker.ts --test` repeats the six-book test. Do not tune against it or `blind.tsv`: draw new books instead.

## Retraining

Only needed when the grades change. The work dir needs `vec/glove.gz` and an `enc/` folder.

1. `node model/vectors.mjs <work>`
2. `node model/pool.ts <books> 1100 <work>/enc/u` and `node model/pool.ts <more books> 1700 <work>/enc/v`
3. In `<work>/enc`, encode with `embed.mjs`: MiniLM to `m0..5.bin` and `vm0..5.bin`, bge to `b0..5.bin` and `vb0..5.bin`. Also encode the rows of `picks.tsv` whose group is not `x`, in order, to `mini.bin` and `bge.bin`.
4. `node model/picker.ts <work> --fold 0` to `4` to cross-validate, then `--write`.

Books are public domain, from Project Gutenberg, except the PLOS articles (CC BY), credited in `PLOS-CREDITS.md`.
