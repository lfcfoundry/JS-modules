<div align="center">

# JS-modules

**Small, dependency-free pieces for single-file browser games and apps. Copy one file, get one fix.**

[**Pick a module**](#pick-a-piece) · [**Live demos**](https://lfcfoundry.github.io/JS-modules/demos.html) · [**Changelog**](CHANGELOG.md) · [**Credits**](CREDITS.md)

![license MIT](https://img.shields.io/badge/license-MIT-blue) ![dependencies 0](https://img.shields.io/badge/dependencies-0-brightgreen) ![modules and tools 56](https://img.shields.io/badge/modules%20and%20tools-56-informational) ![WebAssembly first](https://img.shields.io/badge/WebAssembly-first-654ff0)

</div>

## What it is and how it works

JS-modules is a set of 55 small browser libraries and tools, each solving one problem met while building LFC Foundry's apps: [Apple Press](https://github.com/lfcfoundry/apple-press), [Fancy, the Banana](https://github.com/lfcfoundry/fancy-banana), [Pineapple Defense](https://github.com/lfcfoundry/pineapple-defense), [Story Editor](https://github.com/lfcfoundry/story-editor) and Netflow Map (private).

- Each module is one file with no dependencies: copy it, load it with a script tag or `require`, call it.
- Heavy work runs in WebAssembly inside the same file, usually with a JavaScript fallback.
- Every folder has a README with limits and comparisons, a demo page, tests and a changelog.

The modules are for developers; the apps built from them need no install and no special knowledge.

```html
<script src="modules/save-kit/save-kit.js"></script>
<script>var kit = SaveKit.create({ key: 'mygame', schema: { score: 'num' } });</script>
```

## Why it exists

Single-file offline apps cannot load code from a server, so any library has to be copied into the file, and its size is part of every download. These modules are plain files with no build step and no dependencies. A module is kept only if it does something the nearest open-source option does not, or does it measurably better, and its README says where the other one wins.

**Where it helps**

- Offline or single-file web apps and games.
- One specific fix without adopting a framework.
- Low-end phones, where memory and download size are tight.
- Data-heavy pages (maps, charts, logs) that need compact storage.
- Higher-end hardware and larger projects: because the code is efficient, it scales up with the project as far as modern browsers allow.

## Highlights

| One file each | Fast by default | Gives memory back | Tested in three browsers |
|---|---|---|---|
| Copy only what you need. No build step. | WebAssembly with SIMD, plain JavaScript fallback. | Big jobs can hand memory back by `trim()` or an idle timer. | Firefox, Chromium, WebKitGTK. |

## Compared with the usual choice

lfc-pack 1.0.1 (table format 2; the race is the normal Save, which 1.1.0 keeps) against the fastest rivals in the browser on four public data sets it was never tuned on (SEC financial statement numbers and statement lines, 200,000 rows each; UCI online retail, 100,000 rows; SBA assistance awards, 25,000 rows of 116 columns), measured 2026-11-30 in cloud Chromium 156, Firefox 158 and WebKitGTK 2.52.6 (shared 4-core machine; median of 3 rounds). Rivals: parquet-wasm 0.9.0 (zstd), apache-arrow 21.2.0 (Arrow IPC file) and DuckDB-WASM 1.33.1 with its Parquet add-on (its threaded build is a self-built extension, estimated performance). Files are 0.60 to 0.71 of the Parquet size and 0.57 to 0.77 of DuckDB's Parquet. Saving takes 0.38 to 0.82 of the time of parquet-wasm, and reading whole columns 0.13 to 0.32 of its time. lfc-pack beats DuckDB in every race (saves 2.5 to 4.8 times faster, reads 9 to 21 times faster). One honest loss: Arrow saves faster than lfc-pack in 7 of the 12 races, because the Arrow JavaScript library does not compress (its files are 10 to 14 times bigger). Since 1.1.0 (API 1), the idle repack can also store text columns built from other columns (links holding an id, for example) as patterns: SBA awards files 33% smaller, and two tables it was never tuned on 18% and 30% smaller (0.64 and 0.52 of the Parquet size). The race above is the normal Save, which 1.1.0 does not change; files with patterns need lfc-pack 1.1.0 or newer. Run the same races on your device with the [lfc-pack vs Parquet tester](https://lfcfoundry.github.io/JS-modules/testers/lfc-pack-vs-parquet-tester.html). The full per-browser table is in the [lfc-pack README](modules/lfc-pack/README.md#how-it-compares).

lfc-pack 0.4.0 on 260 MB of real FHIR records (a set lfc-pack was tuned on), measured 2026.10.31 in cloud Chromium 153, Firefox 158 and WebKitGTK 2.52.6 (shared 4-core machine). Parquet written natively by pyarrow 26 after a DuckDB 2.0 read (zstd 3, 4 threads).

| Measure (260 MB of FHIR records) | Parquet | lfc-pack 0.4.0 |
|---|---|---|
| Pack time, one thread | 7.44 s | **2.13 to 2.69 s** |
| Pack time, 4 helpers | 7.44 s | **1.08 to 1.56 s** |
| File size | 18.74 MB | **8.32 MB** |

Since this run, 0.4.4 packs FHIR 10 to 15% faster, and 0.4.6 makes the same file 7.30 MB, 39% of Parquet's size.

text-columns reads CSV 2 to 6 times faster than Papa Parse with typed rows on real files (8 MB slices of public files, three test browsers), and 3.2x on a laptop in Firefox 160 with made-up rows.

MIT License. Copyright (c) 2026 LFC Foundry. Use, change and sell anything built with it. Keeping the license line is the only ask.

<!-- glance:start (written by tools/versions/versions.py) -->
## All at a glance

Every piece in one place, by name. The tables below give the version, the sizes (readable and gzipped) and what each piece does.

**Modules & Tools (79)**

- Device and browser adaptation: [core-plan](modules/core-plan/README.md), [env-probes](modules/env-probes/README.md), [field-report](modules/field-report/README.md), [frame-kit](modules/frame-kit/README.md), [fx-governor](modules/fx-governor/README.md), [image-decode](modules/image-decode/README.md), [slow-note](modules/slow-note/README.md)
- Saving and data safety: [save-kit](modules/save-kit/README.md), [tab-guard](modules/tab-guard/README.md)
- Games - Looks and effects: [cartoon-3d-kit](modules/cartoon-3d-kit/README.md), [fly-to-mini](modules/fly-to-mini/README.md), [gpu-blur](modules/gpu-blur/README.md), [sprite-baker](modules/sprite-baker/README.md), [stage-curtains](modules/stage-curtains/README.md), [sticker-text](modules/sticker-text/README.md)
- Games - Controls: [back-close](modules/back-close/README.md), [hold-press](modules/hold-press/README.md), [pad-nav](modules/pad-nav/README.md)
- Games - Assist: [grown-ups-door](modules/grown-ups-door/README.md), [spotlight-tour](modules/spotlight-tour/README.md)
- Games - Math: [idle-core](modules/idle-core/README.md)
- Games - Testing: [canvas-probe](tools/canvas-probe/README.md), [firefox-stand-in](tools/firefox-stand-in/README.md), [fuzz-kit](tools/fuzz-kit/README.md), [speed-guard](tools/speed-guard/README.md), [speed-lab](tools/speed-lab/README.md), [steady-race](tools/steady-race/README.md), [storage-probe](tools/storage-probe/README.md), [test-isolation](tools/test-isolation/README.md), [test-runner](tools/test-runner/README.md), [webkit-driver](tools/webkit-driver/README.md)
- App - Efficiency: [doc-open](modules/doc-open/README.md), [elias-fano](modules/elias-fano/README.md), [guess-gate](modules/guess-gate/README.md), [io-bench](modules/io-bench/README.md), [json-open](modules/json-open/README.md), [lfc-pack](modules/lfc-pack/README.md), [lfc-regex](modules/lfc-regex/README.md), [lfc-similar](modules/lfc-similar/README.md), [lfcp-readers](modules/lfcp-readers/README.md), [lz4-kit](modules/lz4-kit/README.md), [memory-compression](modules/memory-compression/README.md), [open-any](modules/open-any/README.md), [parquet-open](modules/parquet-open/README.md), [sheet-open](modules/sheet-open/README.md), [single-file-tools](tools/single-file-tools/README.md), [sqlite-open](modules/sqlite-open/README.md), [table-compare](modules/table-compare/README.md), [text-columns](modules/text-columns/README.md), [zstd-kit](modules/zstd-kit/README.md)
- Graphs and simulation: [graph-walk](modules/graph-walk/README.md), [walker-sim](modules/walker-sim/README.md)
- Visualization: [3d-land](modules/3d-land/README.md), [calm-labels](modules/calm-labels/README.md), [clip-writer](modules/clip-writer/README.md), [crow-flies](modules/crow-flies/README.md), [draw-film](modules/draw-film/README.md), [gif-writer](modules/gif-writer/README.md), [moving-borders](modules/moving-borders/README.md), [narrative-camera](modules/narrative-camera/README.md), [narrative-marks](modules/narrative-marks/README.md), [netflow-chord](modules/netflow-chord/README.md), [netflow-circular](modules/netflow-circular/README.md), [netflow-engine](modules/netflow-engine/README.md), [netflow-hierarchy](modules/netflow-hierarchy/README.md), [netflow-layers](modules/netflow-layers/README.md), [netflow-plot](modules/netflow-plot/README.md), [netflow-sankey](modules/netflow-sankey/README.md), [netflow-scene](modules/netflow-scene/README.md), [photo-open](modules/photo-open/README.md), [place-finder](modules/place-finder/README.md), [shape-open](modules/shape-open/README.md), [story-glide](modules/story-glide/README.md)
- Size and packaging: [lzma-decode](modules/lzma-decode/README.md), [lzma-pack](tools/lzma-pack/README.md), [pcodec-js](modules/pcodec-js/README.md), [ppmd-decode](modules/ppmd-decode/README.md), [ppmd-pack](tools/ppmd-pack/README.md), [zip-open](modules/zip-open/README.md)

**Story editor packages (10)**

- Story data: [story-diff](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-diff/README.md), [story-format](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-format/README.md), [story-outline](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-outline/README.md), [twine-import](https://github.com/lfcfoundry/story-editor/blob/main/packages/twine-import/README.md)
- Story validation: [story-check](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-check/README.md)
- Story flow: [story-map](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-map/README.md)
- Story build and distribute: [story-player](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-player/README.md)
- Story packaging: [zip-page](https://github.com/lfcfoundry/story-editor/blob/main/packages/zip-page/README.md)
- Story testing: [contract-kit](https://github.com/lfcfoundry/story-editor/blob/main/packages/contract-kit/README.md), [qa-kit](https://github.com/lfcfoundry/story-editor/blob/main/packages/qa-kit/README.md)

**AI knowledge base (1)**

- Working with an AI helper: [ai-collab-kit](https://github.com/lfcfoundry/story-editor/blob/main/packages/ai-collab-kit/README.md)

<!-- glance:end -->

<!-- tables:start (written by tools/versions/versions.py; edit modules.json, not this) -->
## Pick a piece

Grouped by what a piece does. The live page, with demos and a quick finder, is **https://lfcfoundry.github.io/JS-modules/**.

**How to read the tables.** *Version* is the label of the newest release; its first number is the API number, so the same first number means a drop-in copy. *Size* is the file as it sits in the repository (readable, with comments); *Gzipped* is that file compressed. A piece marked *(tool)* is for building and testing: it is not shipped inside a game or story. Story Editor packages are measured on their built `global` file. Every table has the same columns. Minified sizes and lean builds are in each piece's own README. Written by `python3 tools/versions/versions.py sizes`.
Every piece has a size.

### Modules & Tools (79)

#### Device and browser adaptation

Make a game behave on slow phones, privacy-focused browsers and power-saving screens.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [core-plan](modules/core-plan/README.md) | 1.1.0 | 5.2 | 2.3 | Plans safe helper counts, with opt-in zero when callers support a main-thread fallback. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/core-plan/demo.html) |
| [env-probes](modules/env-probes/README.md) | 1.1.0 | 16.2 | 5.4 | Detects privacy modes that blur timers, scramble canvas reads or block storage. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/env-probes/demo.html) |
| [field-report](modules/field-report/README.md) | 1.1.1 | 22.7 | 8.0 | Hidden buttons that save a speed report and an error log from a real device. No network. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/field-report/demo.html) |
| [frame-kit](modules/frame-kit/README.md) | 1.2.1 | 38.9 | 12.1 | Frame pacing for canvas games: smooth frame time, effect governor, job pump, frame meter. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/frame-kit/demo.html) |
| [fx-governor](modules/fx-governor/README.md) | 1.1.1 | 6.2 | 2.5 | Steps visual effects down when the device cannot keep up; never back up mid-play. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/fx-governor/demo.html) |
| [image-decode](modules/image-decode/README.md) | 1.3.0 | 22.8 | 8.0 | Loads pictures with no freeze at first draw, the right way per browser, plus WebP/AVIF checks. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/image-decode/demo.html) |
| [slow-note](modules/slow-note/README.md) | 1.1.0 | 10.3 | 3.9 | A short private note of errors, slow taps and long frames, copyable as text. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/slow-note/demo.html) |

#### Saving and data safety

Keep a player's progress safe and let them move it between devices.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [save-kit](modules/save-kit/README.md) | 2.9.0 | 96.0 | 29.5 | Keeps players' progress when a save goes bad: damage check, backup, save files and codes. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/save-kit/demo.html) |
| [tab-guard](modules/tab-guard/README.md) | 2.0.0 | 9.7 | 3.4 | Keeps one tab in charge so two tabs never overwrite each other's saves. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/tab-guard/demo.html) |

#### Games - Looks and effects

Curtains, flying elements, lettering and 3D-looking sprites.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [cartoon-3d-kit](modules/cartoon-3d-kit/README.md) | 1.3.0 | 50.3 | 20.6 | A written style guide and demo for the soft, glossy cartoon 3D look in CSS and SVG. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/cartoon-3d-kit/demo.html) |
| [fly-to-mini](modules/fly-to-mini/README.md) | 1.2.0 | 18.1 | 6.3 | A big element scrolls away and a copy flies to its sticky mini version. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/fly-to-mini/demo.html) |
| [gpu-blur](modules/gpu-blur/README.md) | 1.5.1 | 74.8 | 23.2 | Blurs a picture on the card (WebGL 2), in WebAssembly or plain JavaScript; same picture every way. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/gpu-blur/demo.html) |
| [sprite-baker](modules/sprite-baker/README.md) | 1.11.1 | 76.3 | 23.5 | Tiny software 3D rasterizer that bakes shaded sprites to canvases. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/sprite-baker/demo.html) |
| [stage-curtains](modules/stage-curtains/README.md) | 1.4.3 | 48.0 | 17.1 | Velvet stage curtains that slide shut over a page and fly open. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/stage-curtains/demo.html) |
| [sticker-text](modules/sticker-text/README.md) | 1.2.0 | 5.5 | 2.3 | Die-cut sticker lettering in plain CSS, no images. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/sticker-text/demo.html) |

#### Games - Controls

Let players hold a button, or play with a gamepad.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [back-close](modules/back-close/README.md) | 1.2.2 | 9.8 | 3.4 | Makes the phone's back swipe close the top panel instead of leaving the page. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/back-close/demo.html) |
| [hold-press](modules/hold-press/README.md) | 1.1.0 | 13.0 | 4.1 | Hold-to-repeat buttons that survive Android Chrome's pointercancel. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/hold-press/demo.html) |
| [pad-nav](modules/pad-nav/README.md) | 1.1.2 | 31.2 | 10.0 | Gamepad to focus: move through buttons, menus and sliders with a controller. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/pad-nav/demo.html) |

#### Games - Assist

Show a new player around, and keep small children away from the buttons that matter.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [grown-ups-door](modules/grown-ups-door/README.md) | 1.1.0 | 18.5 | 6.2 | A hold-and-drag task a young child will not finish, in front of grown-up buttons. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/grown-ups-door/demo.html) |
| [spotlight-tour](modules/spotlight-tour/README.md) | 1.1.1 | 12.8 | 4.9 | A first-visit tour: dimmed page, bright window, Skip and Back, remembers who saw it. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/spotlight-tour/demo.html) |

#### Games - Math

The numbers behind idle and clicker games.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [idle-core](modules/idle-core/README.md) | 1.3.0 | 26.5 | 9.0 | Tested math for idle and clicker games: costs, buy-max, away income, number format. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/idle-core/demo.html) |

#### Games - Testing

Test a game by playing it at random, shrinking any failure to a short replay, counting what it draws and driving real browsers.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [canvas-probe](tools/canvas-probe/README.md) *(tool)* | 1.1.1 | 28.8 | 8.8 | Test-build counter for canvas 2D games: calls per frame, leaks, repeated style writes. | — |
| [firefox-stand-in](tools/firefox-stand-in/README.md) *(tool)* | 1.1.0 | 14.5 | 5.0 | Runs a Playwright-for-Python test in stock Firefox without rewriting it. | — |
| [fuzz-kit](tools/fuzz-kit/README.md) *(tool)* | 1.3.4 | 81.5 | 26.3 | Seeded random-input fuzzer for games, with failure shrinking and browser runners. | — |
| [speed-guard](tools/speed-guard/README.md) *(tool)* | 1.0.0 | 7.4 | 2.9 | Flags speed-history steps over 5% slower than the last release; lists the browser checks to re-run. | — |
| [speed-lab](tools/speed-lab/README.md) *(tool)* | 1.1.1 | 20.5 | 7.4 | A one-button speed test on the device: switches parts off and says what costs time. | [Demo](https://lfcfoundry.github.io/JS-modules/tools/speed-lab/demo.html) |
| [steady-race](tools/steady-race/README.md) *(tool)* | 1.0.0 | 6.7 | 2.8 | Speed-tester timing that reads the same twice: batched, turn-taking, stops when sure. | — |
| [storage-probe](tools/storage-probe/README.md) *(tool)* | 1.1.0 | 19.4 | 7.2 | A one-button page that says whether copies of a page share their saved data. | [Demo](https://lfcfoundry.github.io/JS-modules/tools/storage-probe/storage-probe.html) |
| [test-isolation](tools/test-isolation/README.md) *(tool)* | 1.1.0 | 6.5 | 2.4 | Prefixes every localStorage key on a test page so tests never touch the real save. | — |
| [test-runner](tools/test-runner/README.md) *(tool)* | 1.5.0 | 49.0 | 16.5 | Warm browsers, fair timing, skipped rebuilds, wasm-vs-JS twin test, picture gate and bisect. | — |
| [webkit-driver](tools/webkit-driver/README.md) *(tool)* | 1.5.1 | 26.2 | 9.4 | Drives WebKitGTK from Node with Playwright-style calls, no dependencies. | — |

#### App - Efficiency

Keep a one-file app small and light: smaller data in memory, smaller pages on the wire.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [doc-open](modules/doc-open/README.md) | 0.1.0 | 52.8 | 19.4 | Gets the words and tables out of PDF, Word, PowerPoint, email, web pages and more. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/doc-open/demo.html) |
| [elias-fano](modules/elias-fano/README.md) | 3.1.10 | 245.2 | 87.0 | Packs sorted number lists small and searches them without unpacking. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/elias-fano/demo.html) |
| [guess-gate](modules/guess-gate/README.md) | 1.0.2 | 3.4 | 1.4 | Lets a page draw first guesses during an import without slowing it. | — |
| [io-bench](modules/io-bench/README.md) | 1.0.1 | 72.6 | 16.8 | Browser-native storage workloads with integrity checks and clearly labeled API timings. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/io-bench/demo.html) |
| [json-open](modules/json-open/README.md) | 0.1.6 | 53.2 | 20.6 | Reads JSON rows into number and text columns, 1.1 to 4.4 times faster than JSON.parse. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/json-open/demo.html) |
| [lfc-pack](modules/lfc-pack/README.md) | 2.0.7 | 2024.1 | 744.5 | Packs NDJSON into small column files and reads the rows back, exactly if you ask. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/lfc-pack/demo.html) |
| [lfc-regex](modules/lfc-regex/README.md) | 0.6.0 | 185.8 | 66.2 | Finds text by pattern or close spelling, without freezing the page. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/lfc-regex/demo.html) |
| [lfc-similar](modules/lfc-similar/README.md) | 0.3.1 | 58.3 | 22.4 | Scores how alike two messy values are, 0 to 100, and finds near-copies. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/lfc-similar/demo.html) |
| [lfcp-readers](modules/lfcp-readers/README.md) | 0.3.1 | 58.2 | 16.6 | Preview: Python and Go readers for LFCP format 4 tables, with the full file layout. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/lfcp-readers/demo.html) |
| [lz4-kit](modules/lz4-kit/README.md) | 1.2.0 | 138.1 | 50.4 | LZ4 blocks and frames in WebAssembly, built from fixed release 1.11.1. | — |
| [memory-compression](modules/memory-compression/README.md) | 4.3.3 | 824.9 | 260.6 | Keeps big arrays, bytes and lists of objects packed in memory and brings them back exactly. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/memory-compression/demo.html) |
| [open-any](modules/open-any/README.md) | 0.1.0 | 31.4 | 11.0 | Opens any file, folder, zip or pasted text and hands back tables, map shapes and text. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/open-any/demo.html) |
| [parquet-open](modules/parquet-open/README.md) | 0.2.0 | 213.5 | 83.8 | Reads Parquet files into columns, 1.3 to 3.8 times faster than the fastest other reader. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/parquet-open/demo.html) |
| [sheet-open](modules/sheet-open/README.md) | 0.1.0 | 359.0 | 174.1 | Opens old Excel, binary Excel, OpenDocument, dBase, Stata, Arrow, XML and web page tables. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/sheet-open/demo.html) |
| [single-file-tools](tools/single-file-tools/README.md) *(tool)* | 1.4.0 | 30.0 | 11.2 | Font subsetting, safe inline-SVG tightening and a Zopfli self-extracting packer. | — |
| [sqlite-open](modules/sqlite-open/README.md) | 0.1.5 | 46.5 | 17.6 | Reads SQLite tables into number and text columns, 1.6 to 59 times faster than sql.js. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/sqlite-open/demo.html) |
| [table-compare](modules/table-compare/README.md) | 0.2.0 | 71.1 | 27.4 | Shows which rows and cells changed between two versions of a CSV file. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/table-compare/demo.html) |
| [text-columns](modules/text-columns/README.md) | 0.12.0 | 84.5 | 28.5 | Reads CSV and TSV into number and text columns, 2 to 6 times faster than Papa Parse on real files. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/text-columns/demo.html) |
| [zstd-kit](modules/zstd-kit/README.md) | 1.2.0 | 506.2 | 155.2 | Zstandard compress and decompress, XXH64 and CRC-32, in WebAssembly. | — |

#### Graphs and simulation

Walk graphs (shortest paths, centrality, communities) and simulate random walkers over them.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [graph-walk](modules/graph-walk/README.md) | 0.13.1 | 99.8 | 31.6 | Graph walks in typed arrays: distances, loops, shortest paths, centrality, communities. | — |
| [walker-sim](modules/walker-sim/README.md) | 2.5.2 | 76.5 | 24.8 | Simulates random walkers on a network: seeded runs, 95% ranges, exact odds. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/walker-sim/demo.html) |

#### Visualization

Draw maps, flow charts and animated pictures from data.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [3d-land](modules/3d-land/README.md) | 0.2.0 | 45.0 | 16.1 | A flat map or picture shown as tilted 3D land, with mountains, shade and a moving camera. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/3d-land/demo.html) |
| [calm-labels](modules/calm-labels/README.md) | 0.6.0 | 133.6 | 45.0 | Names on a map or chart that stay calm while everything moves, in any style, each one editable. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/calm-labels/demo.html) |
| [clip-writer](modules/clip-writer/README.md) | 1.5.1 | 42.5 | 13.1 | Turns pictures into an MP4 or WebM video file. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/clip-writer/demo.html) |
| [crow-flies](modules/crow-flies/README.md) | 0.1.0 | 4.6 | 2.1 | How far apart two places are in a straight line, in miles or kilometers. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/crow-flies/demo.html) |
| [draw-film](modules/draw-film/README.md) | 0.1.0 | 22.8 | 8.7 | Turns a page that can draw any second of a story into a finished video. A Node command line tool. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/draw-film/demo.html) |
| [gif-writer](modules/gif-writer/README.md) | 1.7.3 | 52.4 | 20.3 | Writes animated GIFs from canvas frames with one shared palette. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/gif-writer/demo.html) |
| [moving-borders](modules/moving-borders/README.md) | 0.2.0 | 37.7 | 13.8 | Land changing hands as a front that moves over the map. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/moving-borders/demo.html) |
| [narrative-camera](modules/narrative-camera/README.md) | 0.2.0 | 11.7 | 4.8 | The camera and clock of an animated map story: smooth flights between listed stops. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/narrative-camera/demo.html) |
| [narrative-marks](modules/narrative-marks/README.md) | 0.2.0 | 29.9 | 10.8 | The drawn marks of an animated map story: arrows, battle notes, towns and headlines. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/narrative-marks/demo.html) |
| [netflow-chord](modules/netflow-chord/README.md) | 1.0.1 | 7.9 | 3.1 | A small chord layout: arcs and bands as typed lists, no dependencies. | — |
| [netflow-circular](modules/netflow-circular/README.md) | 1.5.3 | 28.9 | 10.4 | Chord and Bundles views for netflow-engine, drawn with netflow-scene. | — |
| [netflow-engine](modules/netflow-engine/README.md) | 2.7.1 | 252.1 | 81.8 | Netflow Map's engine as an adaptable module: nine views, network layouts, add-on hand-over. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/netflow-engine/demo.html) |
| [netflow-hierarchy](modules/netflow-hierarchy/README.md) | 1.12.1 | 90.4 | 28.1 | Treemap, Sunburst, Icicle, Circle pack and Tree views for netflow-engine. | — |
| [netflow-layers](modules/netflow-layers/README.md) | 1.13.2 | 77.5 | 26.8 | Lays out a graph in rows, with tags for long links and tall maps cut into columns. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/netflow-layers/demo.html) |
| [netflow-plot](modules/netflow-plot/README.md) | 2.24.0 | 155.2 | 49.8 | 22 plain chart types from a table, drawn with netflow-scene. | — |
| [netflow-sankey](modules/netflow-sankey/README.md) | 2.17.0 | 83.0 | 29.5 | Lays out a Sankey flow chart from a list of links, with an SVG drawer. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/netflow-sankey/demo.html) |
| [netflow-scene](modules/netflow-scene/README.md) | 1.15.0 | 147.4 | 47.9 | Turns a laid-out map into plain drawing lists for Canvas, WebGL or SVG. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/netflow-scene/demo.html) |
| [photo-open](modules/photo-open/README.md) | 0.1.0 | 8.3 | 3.4 | Finds where and when a photo or video was taken. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/photo-open/demo.html) |
| [place-finder](modules/place-finder/README.md) | 0.1.0 | 34.1 | 12.5 | Finds the US states, counties, ZIP codes, cities and addresses in any table or text. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/place-finder/demo.html) |
| [shape-open](modules/shape-open/README.md) | 0.1.0 | 32.8 | 11.3 | Opens map files: shapefile, GeoJSON, KML, GPX, TopoJSON, GeoPackage and shapes as text. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/shape-open/demo.html) |
| [story-glide](modules/story-glide/README.md) | 0.1.0 | 39.3 | 14.1 | A timed data story: the same dots glide from map to timeline to boxes, with Back and Pause. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/story-glide/demo.html) |

#### Size and packaging

Open zip and Excel files safely, and pack a finished page into a smaller file that unpacks itself.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [lzma-decode](modules/lzma-decode/README.md) | 1.7.2 | 37.0 | 16.1 | LZMA decoder: WebAssembly first, small readable JavaScript fallback; tested against Python's lzma. | [Demo](https://lfcfoundry.github.io/JS-modules/tools/lzma-pack/example/packed-base64.html) |
| [lzma-pack](tools/lzma-pack/README.md) *(tool)* | 2.0.6 | 32.6 | 12.2 | Packs one HTML file into a smaller self-unpacking file with LZMA (Python 3). | — |
| [pcodec-js](modules/pcodec-js/README.md) | 1.7.1 | 106.3 | 60.7 | Pcodec number compression for web pages: unpack, and optionally pack, big lists of numbers. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/pcodec-js/demo.html) |
| [ppmd-decode](modules/ppmd-decode/README.md) | 1.7.1 | 54.8 | 20.1 | A PPMd (7-Zip PPMd7) decoder: WebAssembly first, JavaScript fallback; smaller than LZMA. | [Demo](https://lfcfoundry.github.io/JS-modules/tools/ppmd-pack/example/packed-base64.html) |
| [ppmd-pack](tools/ppmd-pack/README.md) *(tool)* | 2.0.5 | 48.5 | 14.9 | Packs one HTML file into a self-unpacking file with PPMd (pure Python). | — |
| [zip-open](modules/zip-open/README.md) | 1.25.5 | 266.2 | 90.4 | Opens .zip and .xlsx files safely, with limits counted on what really unpacks. | [Demo](https://lfcfoundry.github.io/JS-modules/modules/zip-open/demo.html) |

### Story editor packages (10)

Packages for interactive stories. They live with the [Story Editor](https://github.com/lfcfoundry/story-editor) they are generated from, under `packages/`.

#### Story data

Create, clean, import and save stories in one shared file format.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [story-diff](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-diff/README.md) | 1.0.0 | 6.1 | 2.0 | Says in plain words what one edit did to a story. | — |
| [story-format](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-format/README.md) | 2.0.0 | 49.4 | 14.0 | Create, clean, search, import and export interactive stories as JSON, with a schema. | — |
| [story-outline](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-outline/README.md) | 1.0.0 | 25.7 | 7.9 | Turns an indented outline into pages and choices, or a whole branching story. | — |
| [twine-import](https://github.com/lfcfoundry/story-editor/blob/main/packages/twine-import/README.md) | 1.0.1 | 93.8 | 25.1 | Reads Twine stories (Twine 2 HTML, Twee 3, Twine 1) and turns their code into rules. | — |

#### Story validation

Find dead ends and endings nobody can reach before a reader does.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [story-check](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-check/README.md) | 1.0.0 | 73.9 | 20.5 | Exact checker for branching stories: dead ends and endings no player can reach. | — |

#### Story flow

See a story's shape: maps of its pages and simulated readers.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [story-map](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-map/README.md) | 1.0.0 | 61.0 | 18.1 | Layered, arc and matrix drawings of a story graph, plus simulated players. | — |

#### Story build and distribute

Turn a story into a game, or play it from code or a terminal.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [story-player](https://github.com/lfcfoundry/story-editor/blob/main/packages/story-player/README.md) | 1.0.1 | 73.3 | 24.2 | Builds one offline HTML game from a story, or plays a story from code or a terminal. | — |

#### Story packaging

Pack a finished story page into a smaller page.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [zip-page](https://github.com/lfcfoundry/story-editor/blob/main/packages/zip-page/README.md) | 1.0.0 | 6.5 | 2.7 | Shrinks a finished HTML page into a self-unzipping page. | — |

#### Story testing

Run tests on stock Firefox, generate random stories and keep two implementations in step.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [contract-kit](https://github.com/lfcfoundry/story-editor/blob/main/packages/contract-kit/README.md) | 1.1.0 | 16.3 | 5.7 | Keeps two implementations of one rule set in step: random inputs, side-by-side comparison. | — |
| [qa-kit](https://github.com/lfcfoundry/story-editor/blob/main/packages/qa-kit/README.md) | 0.2.1 | 93.4 | 30.5 | Tiered test runner and Playwright-style API for stock Firefox, plus a random-story generator. | — |

### AI knowledge base (1)

#### Working with an AI helper

A written process for a person and an AI assistant building software together.

| Name | Version | Size (KB) | Gzipped (KB) | What it does | Demo |
|---|---|---:|---:|---|---|
| [ai-collab-kit](https://github.com/lfcfoundry/story-editor/blob/main/packages/ai-collab-kit/README.md) | — | 13.9 | 6.3 | A written process and templates for a person and an AI assistant building software together. | — |
<!-- tables:end -->

## How to use a module

Every module is **no dependencies** and, apart from `frame-kit` (four small files, each usable alone), **one file**, and works two ways:

```html
<script src="modules/save-kit/save-kit.js"></script>
<script>var kit = SaveKit.create({ key: 'mygame', schema: { score: 'num' } });</script>
```

```js
const SaveKit = require('./modules/save-kit/save-kit.js');   // Node / bundlers
```

Copy just the file you need. Each folder has a README (what it does, how it differs from what already exists, limits) and a `demo.html` you can open straight from disk.

## Why these and not others

Only parts that are **not already well covered by open source** were kept. Large general libraries (animation, audio, physics, fuzzers, test runners) are not repeated here. What is here are the small, specific fixes learned by shipping one real game to phones and desktops: a curtain half stuck out of place on Android, a hold that dies on `pointercancel`, a save that was overwritten by a `NaN`, Firefox privacy mode rounding the clock to about 16.67 ms. Each module README names the closest existing project and says how this one differs.

## Not included, on purpose

The games' own art, characters, text, sounds and secret content stay in Apple Press and Fancy, the Banana and are not licensed here. `cartoon-3d-kit` teaches the technique with a generic blob character instead.

## Tests

```
npm i playwright-core
CHROMIUM=/path/to/chrome node tests/run.js      # CHROMIUM is required: the browser tests refuse to run without it and print the real Chromium version (see Test browsers below)
npm run test:kits                               # the per-module tests of every module and tool that has a test folder, run side by side; see the top of tests/kits.js for the steps and flags such as --quick and --changed (needs python3 and Playwright for Python for the browser parts)
```

Checks: math and save logic in Node, the browser pieces (curtains, hold-press, fly-to-mini, probes, governor, sticker text) in Chromium. For humans and AI helpers: read [AGENTS.md](AGENTS.md), [llms.txt](llms.txt) and [modules.json](modules.json). What changed in each version: [CHANGELOG.md](CHANGELOG.md) (and a `CHANGELOG.md` in every module and tool folder).

### Test browsers

Browser checks run only in the browsers kept on the `browsers` branch of the private knowledge-base repository: **Firefox 158** (the stress test), **ungoogled Chromium 156** and **WebKitGTK 2.54.5**, on Linux. The branch can change (a version updated, a browser added or removed), so read its README before each run and use what it says then. Every result in this repository's docs names the exact browser and version, for example "Firefox 158" or "Chromium 156 (ungoogled)".

**Every module and tool says which browsers its release was tested in.** The newest release's list is the **Tested in** line near the top of its README; each release's list is the **Tested in** line in its full changelog entry, which the maintainers keep privately (the repo's `CHANGELOG.md` files are the short end-user versions). A line names each browser with its version, says "not recorded" where the old records do not show it, and says what was not run. Older builds (Chromium 141 and 153, Firefox 155 and 157) were stand-ins before this rule; entries that were tested on them still say so, and are not re-measured unless a change needs it. `versions.py set ... --tested "..."` writes the line; see [tools/versions/README.md](tools/versions/README.md).

Rules for anyone running the tests:

- Run one browser at a time. Two at once make timing checks flaky.
- Point the test at the browser you installed: `CHROMIUM=/path/to/chrome` for the Chromium checks, `FIREFOX_PATH` (and `GECKODRIVER_PATH` for [firefox-stand-in](tools/firefox-stand-in/README.md)) for Firefox. A bare run that falls back to some other build gives unfair timing numbers, so say which one ran.
- WebKitGTK can only be driven through WebDriver (Playwright and Puppeteer cannot); the recipe is in the branch README.
- Not covered yet: Safari itself, and real phones (an Android phone and an iPhone). A passing desktop run is not a phone result.

## More from LFC Foundry

**LFC-Gatlas** is our browser geo and GIS maps project: thematic maps and infographics drawn from LFCP-geo files. See [how the maps work](https://lfcfoundry.github.io/JS-modules/testers/how-our-maps-work.html) and the [United States map](https://lfcfoundry.github.io/JS-modules/testers/united-states-map.html).

- [Apple Press](https://github.com/lfcfoundry/apple-press): a clicker game for kids ([play](https://lfcfoundry.github.io/apple-press/play/))
- [Story Editor](https://github.com/lfcfoundry/story-editor): an offline editor for branching stories, plus MIT packages cut from it: story format and checker, game builder and player, story map layout, a self-unzipping page packer, and a Firefox test kit ([try it](https://lfcfoundry.github.io/story-editor/play/))
- [Fancy Banana](https://github.com/lfcfoundry/fancy-banana): a one-tap flying-banana arcade game ([play](https://lfcfoundry.github.io/fancy-banana/play/))
- [Pineapple Defense](https://github.com/lfcfoundry/pineapple-defense): a flick-to-throw pineapples-at-penguins game that uses a few of these pieces ([play](https://lfcfoundry.github.io/pineapple-defense/play/))
- [JS-modules](https://github.com/lfcfoundry/JS-modules): this repository ([demos](https://lfcfoundry.github.io/JS-modules/))
