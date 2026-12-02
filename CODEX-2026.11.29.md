# Codex brief for JS-modules (2026-11-29)

Claude's weekly compute is nearly used up, so Claude work on this repo pauses until Thursday 2026-12-03. This file tells Codex what it can do in the meantime, either by running long or compute-heavy jobs or by hunting bugs, and how to report back. It covers the whole repo. The owner is not a programmer: report results in plain American English, and lead with the result.

## The owner's rules (do not break these)

1. **Three test browsers only:** Chromium 156 (ungoogled), Firefox 158 and WebKitGTK 2.52.6. Speed claims come from these browsers, never from Node. Node is fine for correctness checks and byte comparisons, but never report a Node speed figure.
2. **Held-out data.** Tuning is allowed only on training sets (FHIR-100 at `/mnt/project-files/test-data/fhir-bulk-100/`, and the taxi, orders and logs sets lfc-pack was developed on). Every win must be confirmed on held-out data, reported beside the training number. Held-out sets for lfc-pack: `testers/lfcp-rivals/{sec,ecom,sba}.parquet` (sources in `testers/lfcp-rivals/NOTICE.md`). The owner's uploads are for testing only and must never be used for tuning.
3. **Nothing more than 5% slower** in any browser without an owner card (a yes or no question the owner taps). Any cell over 5% must be rerun at 4x the work with an A/A arm (the same build under a second name) before it counts.
4. **Auto-merge** needs all of these: the change is invisible, or a 99.5% match, or an approved look; all 3 browsers pass; nothing is more than 5% slower; and there is no new setting.
5. **Privacy:** never write the owner's real name anywhere public. The GitHub account is JNFoo. Commit as `JNFoo <45110762+JNFoo@users.noreply.github.com>`. PR bodies start "Requested by the owner".
6. **Shipped files** may contain no characters above U+00FF. No skipped tests. Real data only, never made up.
7. **Clock:** any time you write comes from `sh /mnt/project-files/project-rules/tools/now.sh` (Detroit time), pasted exactly.
8. The full rules file is `/mnt/project-files/project-rules/PROJECT-RULES.md`.

## Known traps

- **Stale main.** Run `git fetch origin main` and check `git merge-base --is-ancestor origin/main HEAD` before every push. PR 961 once undid two memory-compression releases because it was committed on an old copy of main. Never force-push.
- **Diff scope.** A lfc-pack PR may touch only `modules/lfc-pack/` plus the shared `CHANGELOG.md`, `README.md`, `demos.html`, `llms.txt` and `modules.json`. Check with `git diff --stat origin/main HEAD`.
- **At most 3 open PRs** in JS-modules at a time.
- **Built files.** `modules/lfc-pack/lfc-pack.js`, `lfc-pack-read.js` and `viewer.html` are built by `python3 modules/lfc-pack/build.py` from `src/` (and from `modules/memory-compression/src/v3.js`). Edit `src/`, then rebuild. When you change a version, change it in `src/head.js` and `src/api.js` (`version: '...'`) as well as through `tools/versions/versions.py set`, or the rebuild puts the old number back.
- **CI "check" fails with "stale pages: lfc-pack"** whenever a README changes. Fix it with `python3 tools/module-pages/build.py --all` and commit `modules/*/index.html`.
- **GitHub Pages** lets browsers keep a worker file for 10 minutes after a deploy. Confirm that the live files match before asking the owner to run anything.
- **Cloud Firefox cannot reach jsDelivr.** Testers that import from the CDN need a local mirror in cloud runs (see the Parquet tester below).
- **Noise on the 4-core cloud box** is 3 to 20% per cell. Always run an A/A arm, and use cells of at least 20 ms.
- **Wasm memory never shrinks.** Reuse buffers.

## How to build and check

- Whole repo: `python3 tools/versions/versions.py check`, `python3 tools/docs-check/docs-check.py` and `python3 tools/module-pages/build.py --all --check`.
- lfc-pack:
  - Full suite: `node modules/lfc-pack/test/run.js`. It needs a Python with pyarrow on PATH for the Python reader tests, and takes about 5 minutes.
  - Go reader: `cd modules/lfc-pack/go-reader && go test ./...`
  - Vectors: `python3 modules/lfc-pack/python/check_vectors.py`
- Browser checks (three browsers):
  - Command: `node tools/test-runner/cli.js all tests/<name>-browser.js`
  - Set `CHROMIUM` and `FIREFOX` to the browser binaries. WebKitGTK goes through the repo's webkit shim.
  - Useful ones for lfc-pack: `lfc-pack-parallel`, `lfc-pack-pool-budget`, `lfc-pack-columns`, `lfc-pack-interop`, `lfc-pack-stream` and `lfc-pack-vs-parquet-tester`.
- Speed gate (old against new, both orders, 3 browsers, about 2 to 5 minutes):
  - `sh /mnt/project-files/project-rules/tools/fast-gate/gate.sh ROOT OLD.js NEW.js cells.html CELL1,CELL2 ROUNDS OUT.txt 'chromium firefox webkit' SAMPLES`
  - Then `python3 /mnt/project-files/project-rules/tools/fast-gate/sum.py OUT.txt`.
  - `cells.html` defines `window.one(name)`, which returns milliseconds. README: `/mnt/project-files/project-rules/tools/fast-gate/`.
- Owner-facing testers: `testers/*.html`. The tester standard is `testers/hierarchy-icicle-vs-d3-tester.html`.

## Modules, briefly

| Module | What it is | Where to look |
|---|---|---|
| lfc-pack (0.27.1) | A column file format for JSON rows and column tables (`.json.lfc`): typed columns in zstd blocks, footer zone maps, helper workers. JS writer and reader, plus Python and Go readers. | `modules/lfc-pack/src/*.js`, `SPEC.md`, `LAYOUT-SPEC.md` |
| memory-compression (3.0.5) | Keeps big arrays and objects packed in memory. Its V3 number format is also lfc-pack's `M` column kind. | `modules/memory-compression/src/v3.js` (see its section below) |
| elias-fano (3.1.7) | Sorted whole numbers in a third to a half of the memory, with select and next-at-or-above. | `modules/elias-fano/` |
| zstd-kit, lz4-kit, lzma-decode, ppmd-decode, zip-open | Compression codecs in WebAssembly. | each module's folder |
| text-columns (0.9.0) | CSV or TSV straight into typed columns. | `modules/text-columns/` |
| pcodec-js (1.7.0) | Pcodec number compression for the browser. | `modules/pcodec-js/` |
| netflow-* (engine, sankey, plot, scene, layers, hierarchy, circular, chord) | Netflow Map's layouts and charts as modules. | `modules/netflow-*/` |
| core-plan | Picks a safe helper-worker count from the device. | `modules/core-plan/` |
| Game helpers (save-kit, frame-kit, fx-governor, idle-core and others) | Small, stable game utilities. | see `modules.json` |

## Open tasks, in priority order

1. **lfc-pack 0.27.2: wide-table saves use the helper threads.**
   - Change: `src/flat.js`, `var B28_MIN` from 8192 to 2048. Branch: `claude/lfcp-b28min`.
   - Why: wide tables get blocks of about 4,200 rows (SBA, 116 columns), so no number column reached 8,192 values and every helper sat idle during the save. This was confirmed with a CPU profile of all threads.
   - Measured in 3 browsers: SBA saves 12 to 19% faster. On a second, untouched slice of the same SBA source (rows 200,001 to 225,000), saves were 7 to 14% faster. SEC and online retail are within noise after the 4x reruns. Bytes are identical in Chromium.
   - State: if this file's PR says 0.27.2 merged, it is done. Otherwise, run the lfc-pack suite and the three browser checks above, set the version with `versions.py`, rebuild, and open the PR.
2. **lfc-pack save speed, next ideas (no file layout change):**
   - Text columns are never sent to helpers; only big typed number columns are (`rc(...)` in `writeFlatBlock0`, `src/flat.js`, around line 1074). On SBA the main thread still spends time in `strAscii`, `encodeColumn0`, `rowsOf` (building row objects from columns) and `b34Fill`. Send big text columns to helpers too, and find out why `rowsOf` runs at all on a column-table save.
   - `packRowsParallel` (`src/pool.js`, around line 415) sends tables under `B28_TEXT * BLOCK_BYTES` (4 x 13 MB of estimated JSON) to the single-thread `b34Plain`. SEC (about 42 MB estimated) and online retail (about 19 MB) never use helpers. Test whether helpers pay off on the owner's 16-thread laptop. They may not on the 4-core cloud box, so test on the laptop via a tester.
   - Profile tool used today: a CDP profiler attached to the page and to every worker (`p.workers()[i].client`). It prints self time per function per thread.
3. **lfc-pack read speed (no layout change):** profile `unpackColumnsParallel` and `unpackRows` on the three held-out sets in the same way. SBA row reads in WebKitGTK are the closest race against hyparquet (0.94 of its time).
4. **Owner tester run pending:** the owner was asked to run https://lfcfoundry.github.io/JS-modules/testers/lfc-pack-vs-parquet-tester.html once (Firefox, full screen, Quick run). When the results come back, compare them with the cloud numbers (12 of 12 races won in each browser) and report any race lfc-pack lost.
5. **README numbers:** fixed in 0.27.1, so the front page now uses held-out figures. If 0.27.2 merges, its changelog note gives the save change. Keep every speed claim tied to the browser, date and data set.
6. **No new lfc-pack format work.** The LFCP rewrite thread owns the format future (clean-slate design at 0.60 to 0.74 of Parquet on held-out data). Its files are in `/mnt/project-files/js-modules-research/lfcp-redesign-2026.11.29/`: `BRIEF-LFCP2-FULL-REWRITE-2026.11.29.md`, `CLEAN-SLATE-DESIGN-2026.11.29.md` and `HANDOFF-LFCP2-BUILD-2026.11.29.md`, plus its own CODEX file there or on its branch.

## Long or compute-heavy runs Codex could take on

- **Full lfc-pack suite plus all browser checks** on every open PR: `node modules/lfc-pack/test/run.js`, then `node tools/test-runner/cli.js all tests/lfc-pack-<name>-browser.js` for each of the 16 lfc-pack browser checks.
- **Checks that need external input files** and were not run today: `lfc-pack-blocksize`, `colread`, `memory`, `numbers` and `rows`. Each check's header names the files it needs.
- **Fuzzing:**
  - `modules/lfc-pack/test/fuzz-gen.cjs` with `fuzz-read.cjs`, plus `fuzz.py` for the Python reader. Run many seeds and report any crash or mismatch with the seed.
  - `tools/fuzz-kit/` for the other codecs.
- **Cross-reader agreement.** Write files with JS, read them with the Python and Go readers, and check the values match exactly, including the new `M` column kind (format minor 5). Vectors are in `modules/lfc-pack/vectors/`, and `check_vectors.py` and `go test` are the starting point. Extend them to random tables.
- **More held-out data** for the GENERALIZE rule. Good sources are other public, wide tables, for example other agencies in the USAspending award archive or other SEC files (`pre.txt`, `tag.txt` in the 2026q1 zip). Never tune on them; use them only to confirm.

## Where to hunt bugs, and what a bug looks like

- **Round trips:** every saved file must read back to exactly the same values (NaN, -0, nulls, empty strings, very long numbers, dates before 1970, text that is not ASCII). A bug is any value that differs after `unpackRows` or `unpackColumns`.
- **The `M` column kind (new in 0.27.0):** `colM` in `src/flat.js`, `_v3_column` in `python/lfc_pack.py` and `v3column` in `go-reader/mcv3.go` must agree bit for bit. Try pages just above 8,192 values (memory-compression 3.0.5 changed bin choices there), columns with every value equal, and mixes of integers and decimals.
- **`aggregate` exact sums** (`aggMExact` in `src/api.js`): sums of cents must be exact.
- **Parallel and single-thread saves** must give the same bytes for the same input (`packColumnsParallel` against `b34Plain`). A bug is any byte difference.
- **Old readers:** a reader must refuse an unknown column type by name ("comes from a newer lfc-pack"), never return wrong values.
- **The format-minor stamp:** a file with an `M` column must say minor 5. Parallel saves take the highest minor of their helpers in `stitch` (`src/pool.js`, around line 600). That check once slipped inside a comment.
- **Worker lifetime:** helpers must go back to the idle list and be trimmed after about 3 s. Look for leaks in `release()` and `helperQ()` in `src/pool.js`.

## memory-compression

The "Redesign bins to speed up packing" thread owns this module. Its full Codex brief is `/mnt/project-files/codex-2026.11.29/CODEX-2026.11.29-memory-compression.md` (it will also be added to `modules/memory-compression/`). Read sections 1, 4 and 7 first. In short: 3.0.5 is live, and the format and `decodePage` have not changed since 3.0.0. Pack time is the open front. lfc-pack picks up `src/v3.js` on its next rebuild, and that rebuild needs no reader changes as long as the format stays the same.

## How to report back

- Put results in a `.md` file under `/mnt/project-files/codex-2026.11.29/` named for the task.
- For each result, give:
  - what you ran (the exact command);
  - the browser and version, and the data set;
  - old against new, with the A/A arm;
  - whether the bytes are identical.
- For a bug, give the smallest input that shows it, the expected output and the actual output.
- Open PRs only within the rules above, with at most 3 open. Never merge a change that is more than 5% slower or adds a setting. Leave those for the owner's card.

## 2026-11-30 status reconciliation

Verified against GitHub `main` at `c9fd9dab6977f92d43df06f8bf135ea68714c39d`: current main has lfc-pack **1.0.1** and memory-compression **3.0.6**. The older version and open-task notes above describe their earlier snapshots and are retained as history.

- The reported lfc-pack **1.0.0** suite and format 2 browser smoke were run against snapshot `6b892e47`; they are not 1.0.1 validation. The reported suite included Python reader checks on 142 files, Python writer checks on 139 files, and JavaScript opening all 139 Python-writer files.
- The reported format 2 browser smoke used Firefox 161.0, Chromium 158.0.8127.36, and source-built WebKitGTK 2.52.6, one browser at a time. It covered table write, column and row-range reads, and edit save/read. It made no performance measurements, and its results are not performance comparisons. Ordinary functional checks need not match Claude's browser versions; record the actual versions used.
- Format 2 stream and multi-table/document/blob paths passed their reported Node checks, but were not part of that browser smoke.
- The current 1.0.1 lfc-pack brief/history separately records its reader-vector checks and three-browser format 2 browser checks. Those are 1.0.1 history, not the 1.0.0 results above; they were not rerun for this documentation update.
- The reported memory-compression **3.0.6** checks passed with `FULL=1` for WebAssembly and JavaScript-only runs. Sixty-four boundary cases produced matching bytes and exact round trips. These results are recorded history, not checks rerun for this update.
- Do not repeat the completed Workbench 80/80 gate, memory-compression 3.0.6 checks, or lfc-pack 0.27.3 checks unless their source changes.
- PR #976 is closed without a merge. Current main contains the optional-M fallback (`tryMCand` in `modules/lfc-pack/src/flat.js`) and `modules/lfc-pack/test/mcandidate.cjs`; do not revive or modify the PR.
