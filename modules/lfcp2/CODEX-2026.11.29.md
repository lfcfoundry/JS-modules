# CODEX-2026.11.29: how Codex can help the LFCP rewrite ("format 2")

Written 10:36 AM Detroit, Sun Nov 29 2026, by the "Rewrite LFCP from scratch" build thread. Claude work stops until Thursday 12.3. This file is self-contained: you need nothing else to start.

## 1. What this is

LFCP is LFC Foundry's column file format for tables (the Save file of LFCP Workbench). Today's format ("format 1", in `modules/lfc-pack/`) is about 0.93-0.96 the size of Parquet zstd-3. The owner asked for a full rewrite from scratch, "a truly next generation data format", with these goals (owner's words, in order):

1. "I'd rather see what you can come up with with nothing holding you back."
2. "Headstart metadata" in the file, so that, as a static save file or a streaming format, readers and editors can import and sort super fast. Offload as much guessing as possible onto metadata in the file.
3. Very compressible, and able to be read, edited and saved in that compressed state, static or streaming.
4. Usable in most of our apps where it makes sense (Netflow Map, LFC Story Editor, the typeface app, and others), and the base format of LFCP Workbench. Keep the reader and writer small and general.
5. Rows are reordered only when the user asks.

Owner definitions: **efficiency** = storage size and memory use. **Performance** = time taken against rivals, as it feels to the user.

## 2. Where the code is

- Repo `lfcfoundry/JS-modules`, branch `claude/project-thread-lykxid`. Work only on this branch. Do not touch `modules/lfc-pack/` (format 1), `modules/memory-compression/`, or other repos.
- `modules/lfcp2/lfcp2-core.js` (v0.1.0): the writer and reader. Main functions:
  - Writer: `prep`, `encodeColumn` (picks the encoding per column; `numMeta`/`textMeta` fill the headstart facts), `encText`/`encTextA` (word lists: first-seen order, or sorted and front-coded), `encNum` (memory-compression pages, zigzag delta, raw f64), `finish` (links between columns, then the file layout).
  - Helper-thread Save: `packParallel`, `getPool`, `workerMain`, `flatText`, `analyzeWasm` (word finding in `wasm/text.wasm`).
  - Main-thread Save: `pack`, `analyzeMap`.
  - Reader: `open` (parses only the index), `read`, `readAll`, `describe`, `head(bytes)` (headstart facts without reading data), `decCodes`, `codeView`, `linkParts`, `groupsOfCol`, `numGroups`, `pairGroups`, `pairIds`, `unFront`, `strsFrom`.
- `modules/lfcp2/lfcp2-stream.js` (v0.1.0): streaming writer (`writer().push(chunk)`, `finish()`) and reader (`reader(onGroup).feed(bytes)`), plus `readAll(file)`.
- `modules/lfcp2/lfcp2.js` (v0.0.1): the front door. It reads the major version from the trailer and sends major 1 files to today's reader. **It still refuses major 2 ("format 2 reader is not built yet")**. Wiring it to Lfcp2Core and Lfcp2Stream is an open task.
- `modules/lfcp2/wasm/text.c` plus `build.sh`: the word finder (`dedup`, `sortw`). Its base64 is embedded in core as `TEXT_WASM`.
- Tests: `node modules/lfcp2/test/front-door.test.js` and `node modules/lfcp2/test/stream.test.js`. Both pass. They check correctness only. **Node timings never count** (see rules).
- Design, written by the research thread: `/mnt/project-files/js-modules-research/lfcp-redesign-2026.11.29/CLEAN-SLATE-DESIGN-2026.11.29.md`. If you cannot see /mnt/project-files, the summary below is enough.

### File layout (format 2)

- **Start head**:
  - magic `LFCP` (u32 0x5043464c), u16 major = 2, u16 flags (bit 0 = stream), u32 head length, u32 CRC;
  - then the head body: exact type per column (whole number with bit width, decimal with scale, double, date kept as text plus its format, text, label), sorted direction, null count, distinct count, longest value, link sources, encoding, min/max, the top word counts (1% size budget), and app-state JSON.
- **Pieces**: zstd or memory-compression blobs, aligned to 8 bytes. Pages hold 65,536 values.
- **Index**: binary, zstd-compressed.
- **24-byte tail**: u32 index length, u32 raw length, u32 CRC, u32 flags, u16 major, u16 minor, magic `LFC1`. The major sits at bytes -8..-7 and `LFC1` in the last 4 bytes, so today's lfc-pack, Python and Go readers refuse format 2 cleanly.
- **Encodings**: 1 f64, 4 zigzag delta varints, 7 memory-compression, 8 dictionary (words plus code pages of width 1, 2 or 4), 10 link, 12 plain text.
- **Links**: a column is stored as a function of another column (a single link) or of two columns (a pair link), plus a list of the rows that break the rule. Groups are always first-seen ids, so links can chain. A loop check (`reaches`) keeps chains from looping. `opts.plan` remembers links so a re-save checks only those.
- **Stream mode**:
  - page groups (magic 0x50474c32, length, CRC), written page by page;
  - each page carries the new words it introduces, sorted and front-coded;
  - code 0 = null;
  - an end index lists the page groups.

## 3. Current results

Exact sizes against Parquet zstd-3 (pyarrow 26), every value round-trips:

| Slice | Format 2 | Today's format 1 |
|---|---|---|
| SEC num | 0.659 | 0.930 |
| SEC pre | 0.676 | 0.947 |
| e-commerce | 0.607 | 0.963 |
| SBA | 0.659 | 0.951 |

Speed against today's format, from gate "ab4" in 3 browsers (lower is better; over 1.05 is a loss):

| Measure | Result |
|---|---|
| Open | 0.00 to 0.04 (far faster) |
| Read one column | 0.23 to 1.08 |
| Read all columns | Chromium 1.01/1.09/1.27/1.24, Firefox 1.13/1.12/1.26/1.22, WebKitGTK 1.09/1.08/1.79/1.10 |
| First Save | Chromium 1.29/1.15/1.71/1.30, Firefox 0.86/0.75/0.87/1.23, WebKitGTK 1.19/1.15/1.40/1.16 |
| Re-save | Chromium 0.90/1.03/1.08/0.79, Firefox 0.53/0.63/0.70/0.79, WebKitGTK 0.80/0.94/1.06/0.86 |

Each row lists sec_num/sec_pre/ecom/sba.

Two changes after ab4 are committed but **have not been gated yet**. Each was checked only with single runs:

1. Big word lists now decide their order from every 8th word, which skips building one full list. SEC pre's biggest column Save went from 122 to 75-89 ms in Chromium and Firefox. Sizes are unchanged.
2. Pair links are skipped when their estimated size exceeds 1.25 times the column. Pair search time dropped from 57 to 22 ms on SEC num and from 19 to 7 ms on e-commerce. SBA size is unchanged and e-commerce is 8 bytes larger.

Per-encoding time split, Chromium, ms per encoding summed over its columns (Save is per column alone):
- **Save**:
  - SEC pre: word lists 243 of a 250 ms base.
  - SBA: word lists 95, plain text 89, single-link tables 43, pair tables 21. Pair search took 148 of about 480 ms.
  - e-commerce: pair search took 38 of about 100 ms.
- **Read**: on SBA, 33 single links take 54 ms and 8 pair links take 23 ms, more than its 32 dictionary columns (19 ms).

## 4. Open tasks, in priority order

1. **Gate the two ungated changes** (section 3) in all 3 browsers with the fast gate (commands in section 5). Keep them only if sizes hold and nothing gets slower.
2. **Read-all slower than today's** (worst: e-commerce in WebKitGTK at 1.79; SBA 1.10-1.24).
   - Where: `read`/`readAll` → `linkParts`, `groupsOfCol`, `pairGroups`, `pairIds`, `numGroups`, `decCodes`, `unFront`, `strsFrom`.
   - Ideas:
     - decode a link as one gather over the source's codes, without first building the source's words;
     - cache the groups of a source once per `readAll`;
     - avoid building JS strings for columns only used as link sources;
     - width-3 codes.
   - Find out why WebKitGTK alone is slow on e-commerce. e-commerce has 2 linked columns, Description and CustomerID, both from StockCode or InvoiceNo.
3. **First Save slower in Chromium and WebKitGTK** (1.15-1.71, worst on the small e-commerce table).
   - Where: `packParallel` (helper start-up and transfer cost on small tables), `encTextA`, `frontWords`, `wordBytes`, the pair search in `finish` (`pairBreaks` runs a Map on doubles; a typed hash may be faster).
   - Ideas:
     - run small tables on the main thread (`pack`), because helpers cost 20-35 ms to start;
     - find pairs on the sample only for the first Save;
     - use memory-compression only when it is more than 5% smaller than delta+zstd.
4. **Front door**: make `lfcp2.js` open major 2. Use `Lfcp2Core` for static files and `Lfcp2Stream` when tail flag bit 0 is set. Update `test/front-door.test.js`.
5. **Edit in the compressed state** (design sections 1.6-1.8):
   - rewrite pages append-only and write a new index on each save;
   - batch change lists per page;
   - add an "extra words" piece for new values;
   - keep a dead-bytes count, with an idle repack once dead space passes 20% of the file.
   - Measure memory during read, edit and save.
6. **Streaming**:
   - time `lfcp2-stream.js` in the browsers;
   - add link tables that grow page by page;
   - add per-page stats headers.
7. **Headstart timing**: time import, sort and first screen with and without the head facts, to prove they make apps faster.
8. **App kinds** (multi-table, graph, list, blob, document) for Netflow Map, Story Editor, the typeface app and Workbench, once the research thread's design for them exists. Then tell the Workbench owner thread what it needs to adopt the format. **Do not edit those repos.**

## 5. How to build and run the harness

The harness is in `modules/lfcp2/bench/harness/` (also at `/mnt/project-files/js-modules-research/lfcp-redesign-2026.11.29/build/harness/`). Its scripts assume the working folder `/tmp/claude-0/l2/h` with the data next to it. Copy the folder there, or edit the paths.

1. **Data** (see `SLICES.md`). These are held-out slices, so measure on them and never tune to them:
   - SEC num/pre: the first 200,000 rows of `num.txt`/`pre.txt` in the 2026q1 SEC zip;
   - e-commerce: the first 100,000 records (Latin-1);
   - SBA: the first 25,000 records of the FY2025 assistance file.

   Then run `pip install --target /tmp/claude-0/l2/py pyarrow` and `python3 -I prep.py`. This writes `out/*.cols` and the Parquet baselines. Copy the `.cols` files into the harness folder.
2. **Build a candidate** (one script that sets `globalThis.LFCP_CODEC`, see `INTERFACE.md`):
   `M=<repo>/modules; cat $M/zstd-kit/zstd-kit.js $M/memory-compression/memory-compression.js $M/lfcp2/lfcp2-core.js adapter-lfcp2.js > lfcp2.js`
   Build today's format with `sh build-lfcp1.sh <repo>`, which produces `lfcp1.js`.
3. **Correctness and size** (no timing): `node rt.cjs lfcp2.js` must print `PASS all columns, all slices`. `node sizes.cjs lfcp2.js` gives exact sizes against Parquet.
4. **Browser pages**: `CHROMIUM=... FIREFOX=... PPTR=<folder with puppeteer-core> node runpage.cjs chromium split.html`. The pages are:
   - `split.html`: per-encoding split;
   - `dsplit.html`: word-list steps;
   - `ptime.html`: link search phases;
   - `phase.html`: Save phases;
   - `percol.html`: per-column reads;
   - `cprof.cjs <set> pack|base|read`: Chromium CPU profile.
5. **The real gate**: the fast gate, A/B in 4 frames with both orders and an A/A noise check, run through the shared tool. The command is in `gate3.sh`:
   `sh <fast-gate>/gate.sh <harness> lfcp1.js lfcp2.js cells.html "save_sec_num,open_sec_num,one_sec_num,all_sec_num,...,all_sba," 1 out.txt`
   `cells.html` checks a full round trip before it times anything.

**Compute-heavy jobs Codex can take on:**
- the full 3-browser gate after each change, about 10-15 minutes;
- `fullPricing: true` size runs to find how much size the estimate pricing leaves behind;
- building a second held-out set, for example later rows of the same files or another public CSV, and rerunning sizes and round trips on it;
- a fuzz run of round trips (section 6);
- the gate on WebKitGTK only, to chase the e-commerce read-all loss.

## 6. Where to hunt bugs

A bug is any value that does not come back exactly as written. That includes:
- type: a number read back as text, or the reverse;
- -0 vs 0, NaN vs null, null vs empty string;
- the bytes of a string, such as Latin-1, emoji or lone surrogates;
- row order;
- a crash or a wrong refusal.

Places to look:
- **Links** (`tryLink`, `linkParts`, `pairGroups`): rule-breaking rows, chains three deep, a source that is itself linked, nulls in the source or the target, a source with more than 65,536 groups (code width 4), and numeric sources with NaN or -0.
- **Word lists** (`encTextA`, `frontWords`, `unFront`, `strsFrom`):
  - the JS sort is by UTF-16 units while front coding works on UTF-8 bytes; check strings above U+FFFF and lone surrogates;
  - empty strings;
  - one distinct word;
  - exactly 4,096 words (the new sampled path) and around 65,536 words (the code width switch).
- **Pages**: row counts of exactly 65,536, 65,537 and 0, plus a table with one row.
- **Helper-thread Save** (`flatText`, `analyzeWasm`): nulls are marked by length 0xffffffff. Test non-ASCII text, very long strings, and a column of all nulls.
- **Numbers**: integers past 2^50 (the delta path must not lose precision), mixes of integer and decimal, and Infinity.
- **Old files**: format 1 files must still open through `lfcp2.js` exactly as before. Today's readers must refuse a format 2 file with a clean message.
- **Stream**: a reader that joins mid-stream must refuse cleanly. Check CRC errors and truncated files.
- **Head**: `head(bytes)` facts (min/max, distinct, sorted flag) must match the data exactly. The sorted flag must never be wrong.

## 7. Known traps

- In Node, `node -e` defines `module`, so wrap bundles in `(function(module){...})(undefined)`, as `rt.cjs` does.
- Engines differ:
  - In Chromium, a Map over JS strings beats a JS byte hash.
  - In Firefox, a sort with a comparator over string properties is slow (13 ms for 8,000 items); use the default sort.
  - Chromium is very slow at 64-bit remainder and float-to-int64 in hot loops.
- Helper threads cost 20-35 ms to start, and wasm memory never shrinks, so reuse buffers.
- Cloud timing noise is 3-20%. Always check A/A noise next to any A/B claim.
- Already tried and dropped: limiting pair search to 1-20% rule-breaks, the best 3 sources, or columns over 2% of the file costs 1.8-4.8% size on SBA.

## 8. Rules that bind anyone working here

- Measure speed only in the 3 test browsers: Firefox 158, ungoogled Chromium 156, WebKitGTK 2.52.6. **Never report Node speed figures.**
- Real data only, and no skipped tests. Confirm every gain on held-out data, never tune to the benchmark slices. The FHIR set in `/mnt/project-files/test-data/fhir-bulk-100/` may be tuned on. Owner uploads are for testing only.
- Nothing ships while it is slower than today's format. A slowdown over about 5%, or a dropped feature (nested JSON, byte-exact files), needs the owner's explicit OK.
- Never write the owner's real name in any repo, PR, commit or public page; say "Requested by the owner". Commits are authored by JNFoo (45110762+JNFoo@users.noreply.github.com) with a Co-Authored-By trailer and no model names.
- Shipped files contain no characters above U+00FF. License: MIT, "Copyright (c) 2026 LFC Foundry".
- Push only to `claude/project-thread-lykxid`. JS-modules allows at most 3 open PRs. Do not change other repos.
- Write in plain American English for a non-programmer owner. Give every time in Detroit time.

## 9. How to report back

Write a dated `.md` next to this file, for example `CODEX-REPORT-2026.12.xx.md`, and copy it to `/mnt/project-files/codex-2026.11.29/`. For each change, include:
- what changed (commit hash);
- the round trip result;
- exact sizes against Parquet and format 1;
- the gate table for all 3 browsers with A/A noise;
- anything that got worse.

List bugs as: input, expected value, actual value, and file and function. Leave unfinished work as a plain list so Claude can resume on Thursday 12.3.

## 10. Late note from the research thread (1:04 PM Detroit)

The research thread's own Codex brief is `/mnt/project-files/codex-2026.11.29/CODEX-2026.11.29-lfcp-design.md`. Its design file, section 1.10, sizes the trade-offs for tasks 2 and 3 above:
- Skipping pair links on the first Save costs up to 9% of the file on SBA. Research recommends skipping pairs on the first Save and finding them in idle time, at the idle repack, so the file reaches full size savings shortly after.
- A link minimum of 10% of the column and 2 KB costs at most 1.2%. Use it always.
- Using memory-compression only when it beats delta+zstd by more than 5% costs nothing. Use it.

Section 1.9 covers long text. zstd level 19 at idle repack reaches 0.80 of Parquet. PPMd reaches 0.64 but reads 40 to 60 times slower, so use it for archives only.
