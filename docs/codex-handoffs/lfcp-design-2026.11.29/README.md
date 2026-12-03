# Codex brief: LFCP format 2 design follow-ups (tasks A to F)

Rewritten 2026.11.30, 10:50 PM Detroit, by the Claude thread "Analyze LFCP ground-up redesign" (Requested by the owner). It replaces `/mnt/project-files/codex-2026.11.29/CODEX-2026.11.29-lfcp-design.md`, which pointed at files outside this repository.

**Everything this brief names is in this repository** or is downloaded by `data/fetch.sh` from a public source and checked by checksum. Paths below are relative to this folder (`docs/codex-handoffs/lfcp-design-2026.11.29/`) unless they start with `modules/`, which means the repository root.

## 0. What you may do (authorization)

The owner and the orchestrater authorize this work:
- Make your own branch named `codex/lfcp-design-<task letters>-<YYYY-MM-DD>`, push it, and open a **draft** pull request.
- As AGENTS.md asks, the first commit on that branch sets your task row in `TASKS.md` to "in progress". The rows are named "LFCP design Codex task A" to "F". The last commit sets the row to done.
- Write only inside this folder: put reports in `results/`, and new scripts in `scripts/` or `memory/`.
- Do not edit `modules/` (the thread "Rewrite LFCP from scratch" owns `modules/lfc-pack`). Do not edit `DESIGN.md` (Claude merges your findings into it). Do not merge, and do not push to any other branch.
- JS-modules allows at most 3 open pull requests. If 3 are already open, push your branch and leave the PR for the orchestrater to open.
- Commits are authored by `JNFoo <45110762+JNFoo@users.noreply.github.com>`. Never write the owner's real name anywhere.

## 1. What this is

LFCP is LFC Foundry's packed file format, written by `modules/lfc-pack`. On 2026.11.29 the owner chose a full rewrite, "format 2", with "nothing holding you back". The design is in `DESIGN.md`: read section 0 first, then 1 to 1.10.

That design has already shipped:
- **lfc-pack 1.0.0** brought format 2 tables (PR 977).
- **1.0.1** added Python and Go readers (PR 978).
- **1.1.0** added row templates, found in the idle repack (PR 981).

Format 2 files are 0.60 to 0.71 of Parquet zstd-3's size. Current build notes are in `modules/lfc-pack/CODEX-2026.11.30.md` (if present) and `modules/lfc-pack/CHANGELOG-DEV.md`.

The tasks below are the design questions still open. **The baseline to beat is lfc-pack 1.1.0 as it is in `modules/` now**, not only the prototype.

## 2. The owner's goals (do not drift)

- **Efficiency** means storage size and memory use.
- **Performance** means time against rivals as the user feels it: the total wait and the first usable screen.
- **Beat every rival in every way:** Parquet first, then DuckDB, Arrow, Lance and Vortex. Only the owner can accept a loss.
- **"Headstart metadata":** exact types and facts are kept in the file, so readers import and sort without guessing.
- **Read, edit and save while the data stays compressed,** both static and streaming.
- **Serve the apps:** Netflow Map, Story Editor, Typeface Studio, and LFCP Workbench as the base.
- **Row reordering** happens only when an app asks for it.

## 3. Setup (about 3 minutes)

```sh
cd docs/codex-handoffs/lfcp-design-2026.11.29
python3 -m venv work/v && ./work/v/bin/pip install pyarrow vortex-data pylance pyppmd zstandard brotli fonttools
sh data/fetch.sh            # or name sets: sec sba ecom ipl landreg exo pv wiki
```

- Node 22 or newer is needed, for `zlib.zstdCompressSync`.
- `work/` is git-ignored. Every script reads and writes under `work/` and must be run **from this folder**.
- The fetch script prints MATCH or MISMATCH for each file. A MISMATCH means the public file changed after 2026.11.29. Keep going, but list it in your report, and do not compare that set with the numbers in DESIGN.md.
- The three SEC slices (`sec_num`, `sec_pre`, `sec_tag`) come from `data/sec/` in this repository (gzip, about 10 MB, see `data/sec/NOTICE.md`), not from sec.gov, which answers 403. If an earlier run left 0-byte `work/data/sec_*.tsv` files, run `rm -f work/data/sec_*.tsv && sh data/fetch.sh sec`. Nothing needs `work/data/src/2026q1.zip`.
- The Cricsheet zip grows as new matches are played, so `ipl.csv` may not match. That is expected.
- If a host is unreachable, skip that set and say so. Do not swap in other data unless a task below says you may.

Then turn the slices into column files (`work/out/NAME.cols.json`) and Parquet sizes (`work/out/rivals.json`):

```sh
./work/v/bin/python -I scripts/prep.py    # sec_num sec_pre ecom sba (+ Vortex, Lance)
./work/v/bin/python -I scripts/prep2.py   # sec_tag sba_late, Parquet zstd-19
./work/v/bin/python -I scripts/prep3.py   # ipl landreg exo pv wiki (first 5,000 articles)
```

## 4. Scripts (all in this folder)

| Script | What it does |
|---|---|
| `scripts/proto8.cjs NAME...` | Size prototype of the design. Run it as `node --max-old-space-size=12000 --stack-size=65500 scripts/proto8.cjs ecom`. It prints the total bytes, the linked columns and "round-trip bad columns", which must be 0. Settings are environment variables: `LV` (zstd level, 3), `FD=0` (no links), `PAIR=0` (no pair links), `EXC` (exception share, 0.01), `MINSAVE`, `MINB`, `MCM`, `FRONTM`, `TAG`. |
| `scripts/proto7.cjs` | The same prototype with `STREAM=1` for stream mode. |
| `scripts/lfc.cjs NAME...` | lfc-pack `packBlock` size. |
| `scripts/lfcpar.cjs NAME...` | lfc-pack `packColumnsParallel` size, which is how Workbench saves. Use this one as the "today's lfc-pack" baseline. |
| `scripts/anat.cjs` | Breaks a file into parts. It reads format 1 files only. |
| `scripts/shred.cjs FILE NAME` | Splits JSON rows into shapes plus path columns. |
| `scripts/graph.cjs` | Netflow graph sizes. |
| `scripts/glyphs.py` | Typeface outline columns. |
| `scripts/head.cjs`, `scripts/ql.cjs`, `scripts/sortrows.cjs` | Headstart sizes, first-screen part sizes, and row reorder. |
| `scripts/mkpage.cjs`, `scripts/run-browser.cjs`, `scripts/run-webkit.py` | Builds a browser timing page and runs it. |
| `memory/mk.cjs`, `memory/mk2.cjs`, `memory/run.cjs`, `memory/runwk.py` | Memory pages: word list plus codes compared with plain strings, one copy against two copies. |

Checked on 2026.11.30 with the e-commerce slice:
- `proto8.cjs ecom` gives 331,931 bytes with 0 bad columns.
- `lfcpar.cjs ecom` gives 338,778 bytes.
- Parquet zstd-3 is 557,011 bytes.

Other details:
- `scripts/graph.cjs` and `scripts/glyphs.py` read the sibling repositories `netflow-map` and `typeface-studio`. Clone them next to this repository as `../../../../netflow-map` and `../../../../typeface-studio`. If you cannot reach them, skip task C for that app and say so.
- **Browsers:** speed and memory numbers count only from Firefox 158, ungoogled Chromium 156 and WebKitGTK 2.52.6. They are installed by `install.sh` on the `browsers` branch of the private `lfcfoundry/knowledge-base` repository. Edit the browser paths at the top of the run scripts. If you cannot get these browsers, report sizes only and write "speed not measured". Never quote Node speed numbers.

## 5. Tasks (priority order)

### A. Beat Parquet on long free text at zstd-like read speed

Wikipedia articles are the one place format 2 only ties Parquet: 0.80 after an idle zstd-19 repack. PPMd reaches 0.64 but reads 40 to 60 times slower.

**Data:**
- The `text` column of `wiki`. Build the raw text with:
  ```sh
  ./work/v/bin/python -I -c "import json;d=json.load(open('work/out/wiki.cols.json'));open('work/data/wikitext.bin','wb').write('\x00'.join(x or '' for x in d['text']['v']).encode())"
  ```
  The expected SHA-256 is `aaaaa530f9a86555a39cbe31c3836519fa759bb75a2e78e4c3841e10fa09c053` (21,347,267 bytes).
- At least one long-text set that was never used before. **You may pick it**, for example:
  - Open Food Facts `ingredients_text`, from the CSV at https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz
  - CFPB complaint narratives
  Record its URL, the rows you took, and its SHA-256 in your report. Never tune anything on it.

**Try:**
- A trained zstd dictionary per text column.
- Larger pages with long-distance matching.
- Grouping similar rows inside a page (only when the app allows reordering).
- A hybrid: zstd for the first screen's pages, a stronger codec for the rest.

**Report:**
- Size against Parquet zstd-3 and zstd-19, and against lfc-pack 1.1.0 (`lfcpar.cjs`).
- Decode time per MB in the 3 browsers. Build a small page from `modules/zstd-kit` and `modules/ppmd-decode`.

### B. Prove edit-in-place with measurements

Design section 1.6 is on paper only.
1. Write `scripts/edit.cjs`. Load a prototype table, then apply random cell edits to 0.1%, 1% and 10% of cells, spread over 10 to 100 saves. Keep these as described in the design:
   - page change lists;
   - "extra words" pieces;
   - link exceptions;
   - append-only saves.
2. Report after each save:
   - the file size;
   - the dead bytes.
3. After the idle repack, report the size. It must equal a fresh write.
4. Confirm that every value still round-trips.
5. Then build a browser page for memory during edits, using the method in design section 1.4.

### C. Widen the app checks

Each app is checked on only 2 real files today.
- **Typeface:** all 6 fonts in `typeface-studio/src/fonts/*.ttf.gz`, plus `prototype/artifacts/*.ttf` if present.
- **Netflow:** 3 or more real graphs built from the fetched sets, for example:
  - IPL batter to bowler;
  - Land Registry town to district;
  - SBA agency to recipient.
- **Story Editor:** every `story-editor/examples/*.story.json`.

### D. Cost of the link search (size only)

For every slice, sweep:
- `EXC` at 0.005, 0.01, 0.02 and 0.05;
- ranking sample sizes of 1,024, 4,096 and 16,384;
- 3, 6 and 10 pair candidates.

The goal is the smallest search that stays within 0.5% of the full search. Report the size and the number of pairs fully checked.

### E. More held-out data

Run `proto8.cjs` and `lfcpar.cjs` on public sets never used before, and report the ratio against Parquet zstd-3. Candidates:
- NOAA Storm Events
- GeoNames
- USAspending contracts
- Eurostat
- Chicago Food Inspections
- USGS earthquakes

Record each set's URL, the rows you took, and its SHA-256. Never tune anything on these sets.

### F. Bug hunting in the prototypes

1. `encLink` keys values as `typeof:value` strings. Test `-0`, `1e21`, NaN against null, and text that looks like a number.
2. Test the pair-link loop check (`reach`) and the decode order on a table built to create cycles.
3. Test `dict-stream` decoding when words are split across pages.
4. Test nulls in link sources.
5. Test exception lists where the first row of a group is the exception.
6. Front coding cuts on bytes. Confirm with multi-byte UTF-8 that no character is split.
7. `shred.cjs` has no decoder yet. Write one and check that JSON rows round-trip byte for byte. The FHIR training set is the owner's upload and is not public. **You may use** any public FHIR Observation NDJSON instead, or `story-editor/examples` passages. Name what you used.
8. Replace the prototype's index-size estimate (24 bytes per page per column) with lfc-pack 1.1.0's real index sizes.

For each bug, give a failing input and a fix proposal in your report. Do not edit `modules/`.

## 6. Where the design or prototypes are most likely wrong

- **Prototype sizes are a ceiling.** The prototype tries every encoding on every page, so its sizes may be smaller than the build can reach. Shipped lfc-pack sizes are the ones that count.
- **Chromium memory figures may be low.** Its memory gauge may undercount text memory. The Firefox and WebKitGTK figures come from process memory and are noisy.
- **Stream mode assumed links are chosen up front.** A real stream must choose links from its first pages and fall back when they break.

## 7. Known traps

- memory-compression's `pack(Float64Array, {mode:'balanced'})` treats NaN as null.
- Wasm memory never shrinks, so re-use pages in browser tests.
- Pairs of columns with very many distinct values make the pair search slow. Rank on a sample first.

## 8. Rules for any result

- Speed and memory figures come only from the 3 test browsers. Sizes may come from Node or Python.
- Use held-out data only for claims. Never tune to the data you report on.
- Write plain American English, with times in Detroit time.
- Credit outside ideas with live links.

## 9. How to report back

Write one report per task: `results/RESULTS-<task letter>-<YYYY-MM-DD>.md`. Each report gives:
- the exact command and data, with the checksum status from `fetch.sh`;
- a size table against Parquet zstd-3 and lfc-pack 1.1.0;
- the round-trip result;
- browser numbers with versions, or "not measured";
- what was measured and what was estimated;
- what you would change in `DESIGN.md`.

Push to your branch and open the draft PR (section 0).

## 10. Update, Thu 2026.12.03 (Claude)

Read `results/RESULTS-CLAUDE-2026-12-03.md` first. Changes to the tasks:
- **Task B is largely done** with lfc-pack's real edit code (`scripts/thu/ed.cjs`). A repack equals a fresh write, 0 bad values, and saves write 1-2% of the file. Still open in B: the browser memory page during edits.
- **Task F5 is confirmed as a real bug** (a link is dropped when a group's first row is an odd one; +43% on e-commerce from 100 edited cells). It was handed to the thread that owns `modules/lfc-pack`. Do not fix it there.
- **Task A:** zstd level 19 on every page in the idle repack brings Wikipedia to 0.735 of Parquet zstd-3. It is now an owner decision because of a +12.6% Firefox long-text read cost. You may still look for a long-text codec that reads as fast as level 3.
- **Tasks C, D and E are unchanged.** Task D should also sweep a higher exception cap (5%, 10%, 25%), since the 1% cap is a cliff for edited data.
