# LFCP format 2: Thursday design results (2026.12.03)

Written 1:13 AM Detroit (Thu Dec 3) by the thread "Analyze LFCP ground-up redesign".
- Code measured: lfc-pack 1.1.0 as on JS-modules main 6046ff9 (`modules/lfc-pack/lfc-pack.js`).
- Sizes come from Node. Read times come from the 3 test browsers (Chromium 156, Firefox 158.0b5, WebKitGTK 2.52.6), each with an A/A arm (the same file twice) to show noise.
- Scripts and logs are in this folder.

## 1. Idle repack at zstd level 19 (all pages, not only text)

Format 2 writes every page at zstd level 3 (`LEVEL = 3` in `src/v2/core.js`). For this test I changed only that constant in a scratch copy, with no other change.

Size against Parquet zstd-3, for an idle repack (pairs and templates on):

| Set | Level 3 | Level 19 | Change |
|---|---|---|---|
| SEC num | 0.660 | 0.607 | -8.1% |
| SEC pre | 0.676 | 0.574 | -15.0% |
| SBA | 0.442 | 0.414 | -6.4% |
| SEC tag | 0.740 | 0.601 | -18.8% |
| SBA late rows | 0.460 | 0.424 | -7.7% |
| IPL | 0.781 | 0.578 | -25.9% |
| Land Registry | 0.827 | 0.709 | -14.2% |
| Page views | 0.862 | 0.628 | -27.1% |
| Wikipedia (long text) | 0.987 | **0.735** | -25.6% |
| Exoplanets | 0.708 | 0.634 | -10.5% |
| E-commerce (Save, not idle) | 0.608 | 0.581 | -4.5% |

- Every value round-trips on every set.
- Wikipedia drops from a tie with Parquet to 0.735, which also beats Codex's Parquet zstd-19 file for the text column (6.14 MB, against 5.78 MB for our whole file).
- Long-text pages are 64K values, so no special long-text page size is needed.

Read-all time, level 19 against level 3 (median of 7, alternating order; A/A in brackets):

| Set | Chromium | Firefox | WebKitGTK |
|---|---|---|---|
| E-commerce | -3.7% (A/A -2.9) | -5.6% (0) | 0% (0) |
| SEC num | -8.1% (+23) | -3.8% (0) | -8.7% (-17) |
| SBA | -3.1% (+1.9) | -1.4% (-7) | +8.6% (+15.5) |
| Land Registry | +15.6% (-14) | -4.3% (+13) | +6.6% (+6.6) |
| Wikipedia | -1.5% (-6.4) | **+12.6% (+0.7)** | +8.0% (+11.7) |

- Everything is within noise except **Firefox on Wikipedia, which is +12.6% (143 to 161 ms) with A/A at 0.7%**. That is a real read slowdown on long text in Firefox, which matches Codex task A (level-19 frames decode about 25% slower per MB).
- Level 19 costs only idle time. Writes take about 10x longer in Node, so they belong in the idle repack and never in the first Save.

## 2. Edit-in-place with the real edit code (`LfcPack.tables.edit`)

The script is `ed.cjs`. It makes random cell edits, 70% copying a value from another row of the same column and 30% new values. Three runs:
- 0.1% of cells over 10 saves;
- 1% over 30 saves;
- 10% over 100 saves.

When `needsRepack()` says so, it runs `save({compact:true})`. This run used the majority fix from section 3.

| Set | Edits | Average bytes written per save | Largest file | Dead bytes at end | Repacks | Repack = fresh write | Bad values |
|---|---|---|---|---|---|---|---|
| E-commerce | 0.1% / 10 | 6.4 KB (1.9% of file) | 379 KB | 28 KB | 0 | yes | 0 |
| E-commerce | 10% / 100 | 63 KB | 636 KB | 31 KB | 9 | yes | 0 |
| SEC num | 0.1% / 10 | 17 KB (1.3%) | 1.39 MB | 68 KB | 0 | yes | 0 |
| SEC num | 10% / 100 | 78 KB | 1.67 MB | 151 KB | 4 | yes | 0 |
| Land Registry | 1% / 30 | 45 KB (1.2%) | 4.42 MB | 613 KB | 0 | yes | 0 |
| Land Registry | 10% / 100 | 80 KB | 4.75 MB | 811 KB | 1 | yes | 0 |
| SBA | 1% / 30 | 80 KB | 2.31 MB | 108 KB | 1 | (repack also finds pairs) | 0 |

What holds:
- A save writes 1 to 2% of the file for small edits.
- The 20% dead-byte rule keeps the file within about 1.3x of a fresh write.
- A repack equals a fresh write byte for byte in size.
- Nothing is lost.

## 3. Bug: one edited cell can drop a link and grow the file by 43%

- **What happens:** On e-commerce, copying other rows' values into 100 random cells (0.1% of rows) of StockCode or Description makes a fresh write **+145 KB (+43%)**. With 10 cells it is +144 bytes.
- **Why:** `tryLink` (core.js) stores the group's *first* row as the group's value. If that first row is an odd one, every other row in the group becomes an exception. The exceptions pass the 1% limit, and the whole link is dropped. The sample screen `breaks` has the same first-row rule. This is Codex bug item F5, now shown with the real code.
- **Fix tested (scratch `LT.js`):** count exceptions with the first-row value. Only if that fails the 1% limit, try each group's majority value (one Boyer-Moore pass) and keep whichever gives fewer exceptions. Result:
  - the 100-edit growth goes from +145 KB to -5 KB;
  - no change on SEC, IPL, Land Registry, page views and Wikipedia;
  - -0.02 to -0.62% on SBA and SEC tag.
- **Catch:** e-commerce clean data gets +1.6% (338,778 to 344,329 bytes). The fix lets the reverse link (StockCode from Description) pass, it is found first, and it wins over the better link (Description from StockCode). Link choice must rank both directions by real saving before committing. With that, the fix should be free.
- **The 1% limit is a cliff:** at 1% random edits the link breaks anyway, and e-commerce compacts to +45%. `tryLink` already checks that the link is smaller than the plain column, so the fixed 1% cap could be raised (for example to 10%) and let size decide. That costs some search time. This is not tested yet.

## 4. What I recommend
1. **Rewrite thread, no card needed:** fix the link choice (majority value plus ranking both directions by real saving). This is a pure size fix that keeps links alive through edits and dirty data.
2. **Owner card:** run the idle repack at zstd level 19. Files get 6 to 27% smaller, and long text goes from a tie with Parquet to 0.735 of its size. First Save is unchanged. The cost is Firefox long-text reads, +12.6% (about 18 ms on 21 MB of text). The other choice is level 19 everywhere except long-text columns, which keeps Wikipedia at 0.987 of Parquet.
