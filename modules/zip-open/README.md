# zip-open

**Version 1.25.5 · API 1**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Opens `.zip`, gzip `.gz` and Excel `.xlsx` files safely, in the browser or Node. About 89.9 KB gzipped (71.6 KB minified and gzipped), no dependencies.

- Text files come out as strings, and every Excel sheet comes out as CSV text.
- Each entry is unpacked with the platform's own deflate and its checksum is checked.
- Limits are counted on the bytes that really come out, so a zip bomb stops at the limit.

## Why it exists

Users drop files on a page, and a zip can claim anything in its header. Common libraries trust those sizes or leave the limits to you. This one turns "it said 1 KB, it was 1 GB" into a plain sentence.

**Where it helps**

- Importing CSV or Excel data from user files.
- Opening zips of many small text files.
- Pages that must not crash on hostile uploads.

**Not for:** creating zips; it only opens them.

## Try it and test it
**Test it:** `node modules/zip-open/test/run.js` (18 checks, including zip bombs, bad checksums, cut-off files, lying offsets and zips inside zips; about 2.6 s). **Try it:** `demo.html` (drop a file, or press the bomb button).

## Use
```js
var r = await ZipOpen.expand(bytes);                 // bytes: Uint8Array from file.arrayBuffer(); a file name as the second argument is optional
r.files;   // [{ name, path, text }]  text files, and each Excel sheet as its own .csv
r.notes;   // ["\"big.csv\" unpacks to more than it says it does; skipped.", ...] plain words, safe to show
```
`expand` throws a plain-words error when the file is not a zip or when nothing readable is inside. Files that are not text (pictures, programs) are left alone and counted in a note.

**Big Excel files: use `expandBlob` with helpers.** `expand` reads a workbook on the page itself, so the page can stand still while a big one is read (0.3 seconds for one file of 60,000 rows on our test machine; it depends on the file). `await ZipOpen.expandBlob(file, file.name, { workers: 4 })` gives the same answer and reads it in a helper, so the page keeps moving.

For more control:
```js
var toc = ZipOpen.list(bytes);                          // every entry, nothing unpacked: { entries: [{ path, method, crc, csize, usize, ... }] }
var got = await ZipOpen.read(bytes, toc.entries[0], 5e6);   // { bytes } or { skip: "why" }; the third argument is the most bytes you accept
await ZipOpen.expand(bytes, "x.zip", { maxFiles: 100, textExt: /\.(csv|txt)$/i });   // change the limits or what counts as text
```
Files as they open (since 1.21.0): `await ZipOpen.expand(bytes, name, { onFile(file, index) { ... } })` (also `expandBlob`) calls `onFile` for each file `{ name, path, text }` as soon as it is unpacked, in the order of `r.files`, then resolves with the whole answer as before. A callback that throws rejects the call.

Also exported: `isZip`, `looksLikeArchive`, `decodeText` (UTF-8, else Windows-1252), `crc32(bytes)` (WebAssembly from 1,024 bytes up; `crc32(bytes, true)` forces the plain JavaScript loop), `wasmAvailable()` and `LIMITS`.

Needs async functions and, in a browser, `DecompressionStream("deflate-raw")`. In Node it uses `zlib`.

## What it protects you from
Every limit is counted on the bytes that really come out, not on what the zip says about itself, so a zip bomb stops at the limit.
- One text file at most 60 MB, one sheet 150 MB, everything from one drop 400 MB, 5,000 text files, 20,000 listed entries, zips inside zips 3 deep (all changeable with the options above).
- Wrong checksums, cut-off data, sizes that lie, a count of files that lies, offsets that point nowhere, password-protected entries and unusual compression methods are skipped with a note, not thrown. The note names the method (Deflate64, bzip2, LZMA, Zstandard, XZ, PPMd, AES encryption); saving the zip again with ordinary compression makes it readable.
- Names such as `__proto__` cannot reach an object's inner workings; macOS and editor junk (`__MACOSX`, `.DS_Store`, `.git`) is ignored.
- XML is read by a small scanner that does not load outside files or expand entities beyond the basic five.

## Big files: open a File in pieces, unpack side by side (since 1.4.0)
```js
var r = await ZipOpen.expandBlob(file, file.name);                      // file: a File or Blob; same answer and notes as expand(), but only the end of the file, the directory and the entry being unpacked are read
var r = await ZipOpen.expandBlob(file, file.name, { workers: 4 });      // entries of 2 MB or more unpack in 4 Web Workers at once; ZipOpen.warm(4) starts them early; ZipOpen.closeHelpers() stops them
var toc = await ZipOpen.listBlob(file); var got = await ZipOpen.readBlob(file, toc.entries[0], 5e6);
```
Same limits, same notes, same checksum checks as `expand`; the checksum is worked out while the bytes arrive. Helpers are off unless you ask (`workers`), and they help only when a zip holds several big entries: measured on 5 entries of 16 MB, 4 helpers took 400 / 429 / 478 ms against 784 / 530 / 835 ms in memory (Firefox 158 / Chromium 155 / WebKitGTK 2.52.6; lower is better). Tiny entries and a single entry gain nothing (about 20% slower with helpers), so small ones are never sent. Helpers close 5 s after the last call so they stop holding memory (since 1.5.2; `idleMs` changes the delay), and starting them again cost nothing measurable in Firefox, Chromium or WebKitGTK. Details: `tests/zip-open-stream-browser.html`. With helpers on, an Excel file is read whole inside one helper (since 1.11.0), so the page never stalls on a big sheet: on a laptop a 200,000-row sheet froze the page for 119 to 185 ms before and 6 ms now, for about the same total time (0.96 to 1.18).

## Gzip files (since 1.22.0)
```js
var r = await ZipOpen.expand(bytes, 'data.csv.gz');      // a .gz file: the file inside comes out like a zip entry (text, a zip, or a workbook)
var g = await ZipOpen.gunzip(bytes, { maxSize: 5e8 });   // { bytes, name }: name is the file name stored in the gzip file, or ''
```
Read the way memory-compression 4.2.3 reads gzip: every member of a file made of several members joined end to end, the header checksum (FHCRC) checked, reserved flags refused, each member's checksum and size checked, and the size limit counted on what really unpacks. Bytes after the last member that do not start another member are ignored, as the `gzip` tool does. A `.gz` inside a zip and a zip inside a `.gz` open too; a `.tar` inside is noted and skipped. The browser's own gzip reader stops after the first member ("junk after end"), and fflate's `gunzipSync` returns only the first member.

## One big entry as a stream (since 1.22.0)
```js
var toc = await ZipOpen.listBlob(file), s = await ZipOpen.entryStream(file, toc.entries[0]);   // a ReadableStream of the unpacked bytes
var csv = new Response(s).blob();                                                             // for example: a Blob the browser can keep on disk
```
For an entry too big to hold in memory. The browser's own decoder checks the checksum and size while the bytes go by (the entry is handed to it as a gzip member with the zip's checksum as its trailer, an idea taken from the LFCP Workbench); a damaged entry makes the stream fail with a plain-words error. `readBlob` and `expandBlob` use the same check for entries over 4 MB, so they no longer work the checksum out themselves (14 to 20% faster on a 123 MB CSV entry in Chromium and Firefox, 3% in WebKitGTK).

## Streams that hand out bytes while they unpack (since 1.23.0)
```js
var rows = ZipOpen.gunzipStream(file, { maxSize: 2e9 });   // a .gz File, Blob or bytes -> ReadableStream; same checks as gunzip, joined members too
```
A parser can start on the first rows at once instead of waiting for the whole file. In Chromium and Firefox the browser's own reader unpacks in a second thread, fed 1 MB at a time, so the parser and the unpacking run side by side; `entryStream` does the same for big zip entries. In WebKit our WebAssembly decoder is faster and is used instead, in a second thread too (since 1.24.0). If the browser's reader stops at a second member, our decoder carries on from where it stopped. 123 MB taxi CSV read by a simple parser, ms, lower is better (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, 1.24.0): `.gz` 436 / 411 / 541 against the browser's own stream 597 / 614 / 915; zip entry 449 / 389 / 551 against the LFCP Workbench's own unzipper 621 / 649 / 801. With a reader that does almost nothing, the browser's own `.gz` stream is still 8% faster in Firefox (340 vs 368 ms).

Since 1.25.2 a zip no longer waits forever when a helper's script has stopped: this thread reads that entry instead.

## Pieces: several helpers unpack one big file (since 1.25.0, opt-in)
```js
var rows = ZipOpen.gunzipStream(file, { pieces: true });   // or { pieces: 4 }; entryStream(file, entry, { pieces: true }) too
```
`pieces: true` uses one helper per spare processor (at most 8); a number picks the count. Each helper finds a block start in its share of the file and unpacks it with our WebAssembly decoder; every join and the whole checksum are checked, and anything odd goes the usual way before a wrong byte is handed out. Pieces go out in order, 1 MB at a time, as soon as each is ready. It is off by default: our decoder does less per processor than the browser's own, so it pays off when there are many processors and the reader does little per byte. 163 MB taxi CSV on a 4-processor test machine, 4 helpers, ms, lower is better (Firefox 158 / Chromium 156 / WebKitGTK 2.54.5): with a do-nothing reader `.gz` 301 / 451 / 362 against one helper 381 / 445 / 617; with a parser 789 / 701 / 647 against 600 / 609 / 581 (slower). The method follows pugz and rapidgzip (https://github.com/Piezoid/pugz, https://github.com/mxmlnkn/rapidgzip); the decoder comes from the LFCP Workbench rebuild.

## Small entries: inflate in WebAssembly (since 1.5.0)
Entries that are 4 KB or less compressed are unpacked by a 9.5 KB WebAssembly inflate (its own module, compiled the first time a small entry is opened, so page load is unchanged) instead of a browser stream each, because a stream costs more to start than a small entry costs to unpack. 2,000 files of 100 rows (4.7 MB), from bytes, ms, lower is better: Firefox 158 124 against 269, Chromium 155 119 against 189, WebKitGTK 2.52.6 128 against 200 (fflate unzipSync: 124 / 108 / 257). Larger entries still use the browser's stream: at 8 KB and up the WebAssembly inflate was up to 1.5x slower in Chromium and Firefox, so the cutoff is 4 KB. Same files and notes: the WebAssembly inflate matches zlib on 9,000 random valid, damaged and cut streams, and 400 zips compare equal to the stream path. Without WebAssembly the stream is used.

## WebAssembly checksum (since 1.2.0)

**What.** The checksum that proves every unpacked file is intact (CRC-32) also exists as a 1,476-byte WebAssembly function ("slicing by 16"), embedded in `zip-open.js`. `crc32` uses it for 1,024 bytes and more; shorter pieces use the plain JavaScript loop, which is as fast there. `ZipOpen.wasmAvailable()` says whether the browser allows it.

**Why.** On a 20 MB buffer the checksum takes 16.5 to 12.9 ms in ungoogled-chromium 155.0.8059.39-1 (1.28x), 20 to 12 ms in Firefox 158.0 (1.67x) and 15 to 9 ms in WebKitGTK 2.52.6 (1.67x); median of 3 passes of 7 rounds, lower is better. 4 KB pieces gain 1.35x, 1.54x, 1.55x and 1.42x. The answers are identical: 1,860 of 1,860 checksums in 12 of 12 runs, and the same on a page that forbids WebAssembly.

**Rules.**
- Add `'wasm-unsafe-eval'` to `script-src` if your page has a Content Security Policy. Without it, or if anything goes wrong, the plain JavaScript loop gives the same answers.
- `crc32(bytes, true)` always uses the plain loop.
- Source `wasm/crc32.c`, rebuild `wasm/build.sh`, embed `wasm/embed.py`; both have `--check` to prove the committed files match.

**Honest limits.** Most zips and Excel files are small, so opening one gains little: the unpacking itself is the browser's own `DecompressionStream`. Pieces of 256 bytes tie (0.93 to 1.06x) and use the plain loop. The first checksum on a fresh page is about the same (2 to 3 ms for 1 MB; in WebKitGTK wasm is about 1 ms slower there, inside the timer's rounding). Costs bytes: +3,011 minified and +1,103 gzipped (16,088 to 18,955 and 7,056 to 8,159; smaller is better). Not run: a phone, Safari.

## Compile early (since 1.3.0)

The checksum program starts compiling in the background when the file loads, so the first big checksum only starts it. `ZipOpen.wasmReady()` gives a promise of `true` or `false` and `ZipOpen.wasmModule()` the compiled module (or `null`). A checksum asked for before the compile is done compiles on the spot, as before; without WebAssembly the plain loop answers. The answers do not change.

Since 1.18.0, shortly after the file loads on a page (not in a worker), zip-open also warms up its Excel reader: it runs the unzipper and the reader on a small made-up sheet in short steps, then opens three tiny made-up workbooks, about 20 to 30 ms of work in all, with no file and no network. Browsers start WebAssembly on quick-to-compile code and switch to fast code only after it has done some work, so without this the first real file paid for that switch. Opening a real file stops the warm-up at once. Answers do not change. Since 1.19.0 the warm-up then also starts the second thread (the one that unpacks a big sheet while its rows are read), so the first big open already uses two threads; the thread waits idle until that first open and closes 5 s after it, as before. Since 1.20.0 it starts a third thread too: when a big sheet is unpacked on the second thread and its shared text list (sharedStrings.xml) is 1 MB or more unpacked, the third thread unpacks that list while the page reads the rows, and the page reads the list piece by piece as it arrives. Rows use each text once it is read and note the rest, which go in while the list finishes. The rows note where each shared text goes, and the texts are put in once the list is read. Anything unusual (an empty or missing text, a list the fast reader does not take, more text than the room kept for it) is read again the usual way. Answers do not change.

Honest numbers: load plus first use, ms, old / new (median of nine fresh pages, right after load; lower is better): Chromium 155 7.4 / 7.3, Firefox 158.0 18 / 20, WebKitGTK 2.52.6 4 / 4 5 / 4. A wash, as expected for a 1,476-byte program.

## Numbers (Node 22, measured 2026-10-17)

> **Node numbers.** The speeds in this section were measured in Node, not in the three test browsers (ungoogled Chromium 155.0.8059.39-1, Firefox 158.0, WebKitGTK 2.52.6), so they are not what a visitor's browser does. Use them to compare rows with each other, not as page speeds. Sizes and counts are exact; only the times depend on the browser. Re-measuring in the three browsers is not done (open item on `TASKS.md`).

A zip of 1 GB of zeros (0.97 MB on disk) whose header says the file holds 1,000 bytes.

<!-- readme-only -->
| | result | time | memory |
|---|---|---|---|
| zip-open 1.0.0 | refuses it with a plain-words error: "unpacks to more than it says it does" | about 0.05 s including starting Node | about 47 MB |
| fflate 0.8.3 `unzipSync` | hands back a file of 1,000 bytes with no error | 3.8 s | about 57 MB |
<!-- /readme-only -->

zip-open 1.0.0 refuses it with a plain-words error. fflate 0.8.3 `unzipSync` hands back a file of 1,000 bytes with no error.

The demo page builds a 64 MB version of this in your browser and opens it: it stops in about 0.5 s in Firefox 158 and ungoogled Chromium 155, including the time to build it.

## How it compares
Smaller than fflate and, of the ones measured, the only one that stops a lying zip by itself. Speed on 400 real CSV files in a 1.84 MB zip (zip-open 1.21.0, recorded in [commit e2518331](https://github.com/lfcfoundry/JS-modules/commit/e2518331), 2026-11-22; cloud Chromium 156, Firefox 158, WebKitGTK 2.52.6): zip-open is 1.3 to 3.3 times faster than fflate, at 33 to 40 ms against 56 to 108 for fflate and 110 to 156 for JSZip, while checking every checksum and limit. It opens only; it cannot write zips.

| Alternative | Size (smaller is better) | Speed (faster is better) | Features | Where it wins or loses |
|---|---|---|---|---|
| zip-open 1.13.0 (historical snapshot; MIT, this module) | 81,700 bytes minified, 32,381 gzipped (116,873 as written, with the Excel reader and helpers; terser 5.51.2; 1.2.0 was 18,955 and 8,159) | Historical 1.13.0 checksum: 20 MB took 16.5 to 12.9 ms in Chromium 155, 20 to 12 ms in Firefox 158 and 15 to 9 ms in WebKitGTK 2.52.6. Earlier 1.1.0 checksum: 0.74 ms/MB in Chromium 155, 0.85 in Firefox 158 and 0.7 in WebKitGTK 2.52.6 | Reads zip and Excel .xlsx, limits counted on the bytes that really come out, plain-words notes | Wins on safety by default and Excel to CSV; loses on writing zips and on formats |
| [fflate](https://github.com/101arrowz/fflate) (MIT, 0.8.3) | 33 KB, 12.6 KB gzipped | In the 2026-11-22 comparison with zip-open 1.21.0: 56 to 108 ms for 400 real CSV files across three browsers, against zip-open's 33 to 40 | Reads and writes zips and other formats; safety limits are left to you | On the 1 GB-of-zeros test it returned a 1,000-byte file with no error. Wins on features and on writing zips |
| JSZip 3.10.2 (MIT or GPL-3.0-or-later) | 97,591 bytes minified, 28,036 gzipped (whole library, terser 5.51.2 `-c passes=2 -m`) | In the 2026-11-22 comparison with zip-open 1.21.0: 110 to 156 ms for 400 real CSV files across three browsers, against zip-open's 33 to 40 | Reads and writes zips | Behavior on a lying zip: not measured |
| zip.js | Not measured | Not measured | Reads and writes zips | Behavior on a lying zip: not measured |
| SheetJS | Much larger (not measured) | Not measured | Reads many spreadsheet formats | Wins on formats; this module reads only the cell values of .xlsx |

The table's zip-open size and checksum row is a historical 1.13.0 snapshot, not the current 1.21.0 build. A separate laptop Firefox 160 result was also reported under that old row: 34 ms for 400 CSV files against 49 ms for fflate and 66 ms for JSZip. Its date, exact device, archive size and exact zip-open build were not recorded, so keep it separate from the 2026-11-22 cloud comparison above.

Memory on the 1 GB-of-zeros zip (Node, smaller is better): about 47 MB here, about 57 MB for fflate.

Where it loses:
- Opens only; it does not create zips.
- Reads deflate and stored entries only; other methods are skipped with a note.
- No formulas calculated, no charts, pictures or macros, no old `.xls`.
- Not a virus scanner.

## Limits
- Opens, does not create. Reads deflate and stored entries; other methods are skipped with a note. `gunzip` and `expand` read gzip files whole into memory (`gunzipStream` does not); `.tar` archives are not read.
- Zip64 is read for sizes and counts; a zip bigger than the browser can hold in memory cannot be opened (the whole file is a `Uint8Array`).
- Spreadsheets: cell values, shared strings and dates stored with a date format become CSV text. Formulas are not calculated (the saved value is used), and charts, pictures and macros are ignored. Old `.xls` files are not supported.
- A workbook that lost its style part (the part that says which cells are dates) still opens, but its dates come out as numbers, such as 45351 for 2024-02-29. A note says so (since 1.25.5).
- Not a security product: it limits memory and time, it does not scan for viruses.

## Prior art and credits
No code from others; the ideas below are theirs. The code is written for this repository (LFC Foundry, MIT). Deflate itself comes from the platform: `DecompressionStream("deflate-raw")` in browsers and `zlib` in Node.
- [fflate](https://github.com/101arrowz/fflate) (MIT, 0.8.3, 33 KB / 12.6 KB gzipped): compared against, not copied. Fast and complete, reads and writes zips and other formats. It leaves safety limits to you (see the table). Use it when you need to write zips or want the speed.
- JSZip 3.10.2 (MIT or GPL-3.0-or-later) and zip.js are the other common choices. Their behavior on a lying zip was not measured here.
- SheetJS reads many spreadsheet formats but is much larger; this module reads only the cell values of `.xlsx`.
- Gzip ([RFC 1952](https://www.rfc-editor.org/rfc/rfc1952)): the member rules follow memory-compression 4.2.3 in this repository (PR 1039).
- The zip file format (PKWARE's published APPNOTE, including Zip64) and the Excel `.xlsx` file layout (Office Open XML, ECMA-376): the published formats, implemented from scratch.
- CRC-32 "slicing by 8" (eight table lookups per eight bytes): a published method ([Kounavis and Berry, Intel, 2005](https://doi.org/10.1109/ISCC.2005.18)), idea only, no code taken.

**Original sources** (links checked 2026-11-14; ideas only unless the section above says code is included):

- The [PKWARE APPNOTE](https://pkwaredownloads.blob.core.windows.net/pkware-general/Documentation/APPNOTE-6.3.9.TXT) zip format
- Deflate: [RFC 1951](https://www.rfc-editor.org/rfc/rfc1951) (Phil Katz; zlib by Jean-loup Gailly and Mark Adler)
- CRC-32: W. Wesley Peterson and D. T. Brown, ["Cyclic Codes for Error Detection"](https://doi.org/10.1109/JRPROC.1961.287814), 1961, with lookup tables; the table-per-byte "slicing" speedup: Kounavis and Berry (Intel), ["A Systematic Approach to Building High Performance Software-Based CRC Generators"](https://doi.org/10.1109/ISCC.2005.18), 2005

## For AI agents
Call `expand` on the bytes of anything a user drops, show `notes` to the user, and never rewrite its limits upward to "make a big file work" without telling the user. Use `list` first if you want to show what is inside before reading it.
