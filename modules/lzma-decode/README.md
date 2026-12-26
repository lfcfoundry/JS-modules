# lzma-decode

**Version 1.7.2 · API 1**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

An LZMA decoder for the browser: WebAssembly first, with a small readable JavaScript fallback (about 130 lines). The matching packer is [`tools/lzma-pack`](../../tools/lzma-pack/README.md).

- It reads the compressed bits through a range coder with the standard LZMA model.
- Output goes into one buffer that also serves as the dictionary.
- It was written from the published specification and tested against Python's `lzma`.

## Why it exists

Browsers can only unpack gzip and deflate natively, so a page packed with LZMA needs a decoder that travels with it. This one only decodes, so it stays short, and it is much faster than the npm `lzma` package: 14 to 30 times with WebAssembly and 4 to 19 times in plain JavaScript on 3 MB of text in the three test browsers (see "How it compares").

**Where it helps**

- Self-unpacking single-file pages made by `lzma-pack`.
- Shipping LZMA-packed data inside a page.
- Reading a decoder you can check line by line.

**Not for:** very old phone browsers (it uses one ES2015 method).

## Use

Copy `lzma-decode-with-wasm.js`, the default file. `lzmaDecode` in it uses WebAssembly when the page allows it and the JavaScript decoder when it does not, so the same call always works and gives the same bytes.

```html
<script src="lzma-decode-with-wasm.js"></script>
<script>
  // bytes: a Uint8Array holding a raw LZMA1 stream WITHOUT its leading zero byte; 'size' is the decoded length
  var out = lzmaDecode(bytes, size, { lc: 3, lp: 0, pb: 2 });
  // lzmaDecode.engine says which decoder did the last call: 'wasm' or 'js'
</script>
```

```js
var lzmaDecode = require('./lzma-decode-with-wasm.js');   // Node
var data = lzmaDecode.file(fs.readFileSync('x.lzma'), knownSizeIfHeaderSaysUnknown);
```

Need the page as small as possible and nothing else? Copy `lzma-decode.js` instead: the plain JavaScript decoder alone (see "Which file to copy" below).

Make a raw stream in Python: `lzma.compress(data, format=lzma.FORMAT_RAW, filters=[{"id": lzma.FILTER_LZMA1, "lc": 4, "lp": 0, "pb": 0, "dict_size": 1 << 20, "preset": 9}])[1:]` (the `[1:]` drops the always-zero first byte).

Test it: `node modules/lzma-decode/test/run.js` (needs `python3` on the PATH; offline; also runs the WebAssembly part and the default file against the same data). It compares with liblzma on 6 kinds of data, 8 settings combinations and sizes from 1 byte to 1.5 MB, and checks error handling and speed. Browser timings: `tests/wasm-default-bench.js` (plain file against default file, one browser at a time) and `tests/lzma-wasm-browser.js` (packed pages).

## API

| Call | Meaning |
|---|---|
| `lzmaDecode(src, outSize, opts)` | `src` raw stream minus its leading zero byte; `outSize` exact result length; `opts.lc` (0-8, default 4), `opts.lp` (0-4, default 0), `opts.pb` (0-4, default 0), `opts.maxSize` (optional ceiling for `outSize`). Returns `Uint8Array`. Throws on a cut-short stream (as soon as it reads past the end), a distance before the start of the output, or `outSize` above `maxSize`. |
| `lzmaDecode.file(bytes, size?, opts?)` | A `.lzma` file with its 13-byte header. If the header says "size unknown" (xz and Python write that) pass `size`. `opts.maxSize` works here too; the other settings come from the header. |
| `lzmaDecode.warm()` | Optional (since 1.7.0). Decodes a built-in 16 KB sample (real text from our own repositories) once; call it from an idle callback before the real unpack. About 6-13 ms of work. The first plain-JavaScript unpack then took 0.73 (Chromium 156), 0.83 (Firefox 158), 0.89 (WebKitGTK 2.52.6) and 0.86 (Android Chrome 156, faster in 12 of 12 rounds) of the time without it. Measured on our own repository text; other kinds of text were not tested. Warms the JavaScript decoder only. Returns `true`. |
| `lzmaDecode.engine`, `.available`, `.plain` | In the default file: `.engine` is `'wasm'` or `'js'` (which decoder did the last call); `.available` says whether WebAssembly was usable on this page; `.plain` is the JavaScript decoder alone. `lzmaDecodeWasm` is another name for `lzmaDecode`, kept for pages written for 1.1.0. |

Set `maxSize` whenever the data or its size did not come from your own packer: a `.lzma` header can ask for up to 4 GB, which is a `RangeError` or an out-of-memory tab. `lzma-pack`'s own pages do not need it.

### WebAssembly first (the default since 1.2.0)

`lzmaDecode` in the default file decodes with a 5,024-byte WebAssembly program and hands the call to the JavaScript decoder when it cannot: the page's Content-Security-Policy lacks `'wasm-unsafe-eval'` (Chromium and Firefox), the browser is too old, lc + lp is above 4, or the stream is bad (the JavaScript decoder then throws its own error messages). Either way the bytes are the same.

### Which file to copy

| File | What it is | Size (smaller is better) |
|---|---|---|
| `lzma-decode-with-wasm.js` | **The default.** WebAssembly first, JavaScript fallback, in one file. | 27,448 bytes (8,451 gzipped) |
| `lzma-decode.js` | The plain JavaScript decoder alone: readable, works under any page policy, and the part `tools/lzma-pack` pastes into packed pages. Use it when the page must stay as small as possible. | 12,555 bytes (3,393 gzipped); about 3.8 KB in a packed page (1.5.0 and 1.5.1 added about 1.9 KB) |
| `lzma-decode-wasm.js` | The WebAssembly part alone, to load after `lzma-decode.js` (it adds `lzmaDecodeWasm`). The default file already holds both. | 14,024 bytes |

`lzma-decode-with-wasm.js` is built from the other two by `node modules/lzma-decode/wasm/join.js`; edit those, never the joined file (the tests fail when it is stale).

First decode of the 569,513-byte Pineapple Defense page (141,872 bytes of LZMA), in a fresh page each time, median of 7, the plain file and the default file taking turns, compile time of the WebAssembly module included, in milliseconds (smaller is better; headless desktop runs on one machine, phones not measured):

| Browser | Plain file | Default file | Speed-up (higher is better) |
|---|---|---|---|
| ungoogled-chromium 155.0.8059.39-1 | 46.6 | 17.9 | 2.60x |
| Firefox 158.0 (reports 158.0b5) | 38.0 | 24.0 | 1.58x |
| WebKitGTK 2.52.6 | 37.0 | 25.0 | 1.48x |

On a laptop (16 cores) the default file is 2.17 times as fast in Firefox 160 (63.0 to 29.0 ms) and 2.97 times in Chromium 156 (58.5 to 19.7 ms), on a newer 569,513-byte Pineapple page with 193,108 bytes of LZMA, so the times are not directly comparable with the table.

The same default file loaded on a page whose policy forbids WebAssembly decoded the same bytes on the JavaScript path in all three browsers. A warm 1.5 MB decode in Node 22 (a Node figure, not a browser one), 1.5.0: 69.6 ms (JavaScript) to 33.1 ms (WebAssembly), 2.1x. The result is a copy with its own buffer of exactly `outSize` bytes, so the 2x working memory of the run is freed at once. Source: `wasm/lzma-decode.c` (the same model and checks as `lzma-decode.js`; since 1.4.0 it decodes 64 KB of output per call, `lzma_begin` then `lzma_more`, so the browser moves the loop to its optimized code between calls), `wasm/build.sh` rebuilds `wasm/lzma-decode.wasm` (clang with the wasm32 target; 5,024 bytes since 1.5.0, 4,701 in 1.4.0. Chromium 155, Firefox 158 and WebKitGTK 2.52.6 all compile it on the main thread: the old 4 KB limit on that in Chromium is gone), `wasm/embed.py` puts it into `lzma-decode-wasm.js`, and `wasm/join.js` builds the default file.

## Compile early (since 1.3.0)

**What.** lzma-decode-wasm.js and lzma-decode-with-wasm.js start compiling the WebAssembly in the background as soon as the file loads, so the first decode only has to start it. lzmaDecodeWasm.ready() is a promise that says (true or false) whether that worked, and lzmaDecodeWasm.module() gives the compiled `WebAssembly.Module` once it is ready (else null) so a worker can be sent it with `postMessage` instead of compiling it again. Asked for before the compile is done, the code compiles on the spot as it always did, so nothing waits and the answers are the same.

**Why, and how much.** Compiling the 4,087-byte program (the size in 1.3.0) on the page costs 0.5 ms in Chromium 155, under 1 ms in Firefox 158 and WebKitGTK 2.52.6 (median of 9 fresh pages, smaller is better; Firefox and WebKit report whole milliseconds), so for this size the saving is at most that. Loading the file plus the first use, old against new, in ms (median of 11 fresh pages, taking turns): within about 1 ms in Chromium, Firefox and WebKitGTK; the differences go both ways, so treat it as no change you can measure. It matters more for the large programs (pcodec-js) and for handing the module to workers. Nothing is stored in the browser.

## Repeat unpacks (since 1.6.0)

**What.** The WebAssembly decoder keeps one Instance between calls. It keeps up to 16 MB between calls for faster repeat unpacks, and more is released after the call: when a result needs more than 16 MB of WebAssembly memory, or a call fails, the Instance is dropped and the next call starts a fresh one. Results are the same bytes.

**How much.** A repeat 400 KB unpack after a 3 MB one, early-stop A/B with a fresh page per run (lower is better): Chromium 155 0.95, Firefox 158 0.96, WebKitGTK 2.52.6 0.86. The first unpack is unchanged.

## How it compares

Measured on real files (the first 3 MB of the retail, SEC and SBA tables, 2026.11.22, ungoogled Chromium 156, Firefox 158, WebKitGTK 2.52.6, output identical byte for byte), this module unpacks 26 to 184 times faster than the npm `lzma` package (LZMA-JS) with WebAssembly. The older measurement on repository text, against the same package, in the three test browsers: this module unpacks 14 to 30 times faster with WebAssembly and 4 to 19 times faster in plain JavaScript, and it is readable in one sitting. It only decodes; LZMA-JS also compresses.

**The test.** The same 3 MB of text (JS, Markdown and HTML files from this repository), packed with Python's `lzma` (lc 3, pb 2, 8 MB dictionary, preset 6) into 891,974 bytes, unpacked with each decoder in a fresh page, 15 pages per decoder taking turns, median in ms (lower is better). First column: the first 400 KB file after the page loads; second: the 3 MB file right after. Every output was checked byte for byte against the original. LZMA-JS is called the way its README shows (`LZMA.decompress(bytes, callback)`), so it hands back a string and the time runs until its callback. It does its work in timed slices, which costs it some time; the times below are what a page sees.

<!-- chart: libs=rows browsers=1 use=1,2,3 us=lzma-decode unit=ms part=1 label=A_3_MB_file title=lzma-decode_unpacks_a_3_MB_file_19_times_faster_than_LZMA-JS -->
<!-- chart: libs=rows browsers=1 use=1,2,3 us=lzma-decode unit=ms part=0 label=First_400_KB_file_after_the_page_loads title=The_first_small_file_unpacks_20_times_faster -->
| Decoder | Chromium 155 | Firefox 158 | WebKitGTK 2.52.6 |
|---|---|---|---|
| lzma-decode, default file (WebAssembly) | 6.3 / 49.6 | 8.0 / 49.0 | 11.0 / 53.0 |
| lzma-decode, plain JavaScript file | 33.9 / 92.4 | 21.0 / 82.0 | 16.0 / 84.0 |
| LZMA-JS 2.3.2 (`lzma-d-min.js`) | 145.4 / 746.1 | 181.0 / 942.0 | 160.0 / 1,580.0 |

Source: `/mnt/project-files/js-modules-research/lzma-decode/vs-lzma-js-2026.11.07/` (bench.js, results). Whole milliseconds are all Firefox and WebKitGTK report, so the small cells carry a rounding of up to 1 ms.

| Alternative | Size (smaller is better) | Speed (faster is better) | Features | Where it wins or loses |
|---|---|---|---|---|
| lzma-decode 1.5.1 (MIT, this module) | Default file 27,448 bytes; the plain JavaScript file alone is about 3.8 KB in a packed page (4,020 bytes minified), and the WebAssembly program is 5,024 bytes | Table above | Decodes LZMA1 only, readable, tested against Python's `lzma` | Wins on speed and readability; loses on features |
| [`lzma` on npm](https://www.npmjs.com/package/lzma) (LZMA-JS, license not checked) | 6.8 KB minified, 3.0 KB gzipped (decoder alone) | Table above: 4 to 30 times slower than this module | Compresses and decompresses | Wins when you need to compress in the browser; loses on speed, and its decoder is larger than this module's plain JavaScript file (4,020 bytes minified) |
| [kripken/lzma.js](https://github.com/kripken/lzma.js) (license not checked) | Not measured | Not measured | As far as I know an Emscripten build of the C LZMA code | Not measured |
| The browser's own API (`DecompressionStream`) | Nothing to ship | Not measured | Gzip and deflate only, no LZMA | Wins when gzip or deflate is tight enough (the Zopfli packer in [`tools/single-file-tools`](../../tools/single-file-tools/README.md), which needs no decoder at all and wins for small pages) |

Where it loses: it cannot compress, it does not read `.xz` (LZMA2; decoders for that container exist, including WebAssembly builds), it has no streaming and no checksum (a damaged stream can give wrong bytes without an error; keep your own checksum). Roadroller is a far stronger packer for JavaScript source built for size-limited contests such as js13k; by its own description it trades speed for size, so it suits small inputs of code, while this module is for whole pages with larger embedded data, where LZMA is fast and simple. js13k-packer is about packaging contest entries, not a custom decoder. What is specific here: `tools/lzma-pack` produces a single HTML file, stores the compressed bytes raw (the `windows-1252` trick) to avoid the 25-33% growth of text encodings, checks a hash of the unpacked page, and ships a decoder you can read in one sitting. I confirmed from web search results that the other projects exist, but did not install or benchmark them; read each project's own README before relying on this comparison. An older measurement put this decoder at about 2.6 KB (minified JavaScript, before gzip, when the loader was first built, not re-measured); the 1,896-byte figure above is the current one.

## What it is not

- **Not strictly ES5.** The probability tables are filled with `Uint16Array.prototype.fill` (ES2015; browsers since about 2015, missing in very old phone browsers). If you need those, replace the `fill` call in `probs()` with a plain loop.
- **Not a UMD module** on purpose: `tools/lzma-pack/pack.py` cuts the file at `function lzmaDecodeFile` and pastes the top part, as plain top-level code, into every packed page. It defines `lzmaDecode` as a global in the browser and uses `module.exports` in Node, on its last line. Keep the file pure ASCII (packed pages are read as windows-1252).
- **Not strict about a long match:** a match that runs past `outSize` is cut off silently (the decoder stops at `outSize`); reference tools would call that an error.
- **Not streaming and no checksum** (LZMA itself has none): the whole result is built in memory, and corrupt input is only detected when it points outside the data or runs out.
- **Every lc, lp and pb is tested with real 7-Zip streams (2026.12.24):** 495 streams from 7-Zip 23.01 in 135 settings, lc + lp above 4 included, read right by both decoders. liblzma (what Python and xz use) only writes lc + lp of 4 or less. On about 9,400 damaged or wrong-size streams both agreed with 7-Zip's own decoder (`LzmaDec.c` 26.06).
- **You drop the first byte, so check it is 0.** A stream whose first byte is not 0 is damaged. `lzmaDecode.file` checks this itself.
- The output buffer doubles as the dictionary, so the dictionary size in a `.lzma` header is ignored.

## See it in action

The build steps of [Story Editor](https://lfcfoundry.github.io/story-editor/play/), [Fancy, the Banana](https://lfcfoundry.github.io/fancy-banana/play/), [Pineapple Defense](https://lfcfoundry.github.io/pineapple-defense/play/) and Netflow Map (not public yet) call the LZMA packer. Checked in each repository's main branch on 2026.10.30.

## For AI agents

- The decoder is a direct state machine from the LZMA specification: `isMatch`, `isRep`, `isRepG0/G1/G2`, `isRep0Long`, `posSlot`, `posSpecial`, `align`, two length coders, and `literal`. Do not "simplify" the order of bit decodes: one misplaced call corrupts everything after it, usually without an error.
- `lzma-decode-wasm.js` and `lzma-decode-with-wasm.js` are generated: change `wasm/lzma-decode.c`, run `sh modules/lzma-decode/wasm/build.sh`, then `python3 modules/lzma-decode/wasm/embed.py`, then `node modules/lzma-decode/wasm/join.js` (the default file is the plain file followed by the WebAssembly file), and keep the .wasm small (5,024 bytes in 1.5.0; the page compiles it with the synchronous constructor, checked in all three test browsers by tests/lzma-wasm-browser.js). Any change to the JavaScript decoder's model must be made in the C port too; the tests compare both with liblzma and with each other on damaged streams.
- Keep `lzmaDecodeFile` the last function before the export line (`tools/lzma-pack/pack.py` cuts the file there), and keep the file ES5 syntax (repository rule). Run the test after any change.

## Prior art and credits

No code from others; the ideas below are theirs.
- The LZMA algorithm and file format: designed by Igor Pavlov; the decoder here is written from the published LZMA specification (in the [LZMA SDK](https://www.7-zip.org/sdk.html)), not copied from the LZMA SDK (public domain) or from xz/liblzma. Python's `lzma` module (liblzma) is used only to make and check test data, nothing from it ships.
- The WebAssembly add-on (`wasm/lzma-decode.c`) is a line-for-line port of `lzma-decode.js` by this repository, built with clang 18.1.3 (LLVM); no runtime or library code from others is inside it.
- [Roadroller](https://github.com/lifthrasiir/roadroller) (MIT, lifthrasiir), the `lzma` package on npm, [kripken/lzma.js](https://github.com/kripken/lzma.js) and [js13k-packer](https://www.npmjs.com/package/js13k-packer): named for comparison, idea only, no code taken.

**Original sources** (links checked 2026-11-14; ideas only unless the section above says code is included):

- LZMA by Igor Pavlov ([LZMA SDK](https://www.7-zip.org/sdk.html))

## Full research notes

The long version of this page (the same comparison written out at length, with the notes on Roadroller, js13k-packer and `.xz` decoders) is kept in the project's private knowledge base. The changelog is `CHANGELOG.md` in this folder.

---
Part of [JS-modules](../../README.md) · MIT License · Copyright (c) 2026 LFC Foundry
