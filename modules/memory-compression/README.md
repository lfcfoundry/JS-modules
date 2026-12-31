# memory-compression

**Version 4.3.2 · API 4**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

memory-compression keeps large data packed in memory and gives it back exactly: bytes, typed arrays and long lists of objects. One file, no dependencies, works offline.

- Numbers are regrouped and stored as differences from their neighbors before compressing, so they shrink far more.
- Lists of objects are stored by column, and each column picks its cheapest form.
- `view()` reads one row without unpacking the rest, and `pager()` keeps only the pages in use open.

Forged by LFC Foundry. Copyright (c) 2026 LFC Foundry, MIT license.

## Why it exists

Browser apps hit memory limits early, and phones close pages that use too much. Much of what an app holds is idle (old undo steps, rows out of view). General compressors treat numbers as plain bytes and return one big blob. On real data in the three test browsers, 60,000 real rows (retail and SEC) pack to 0.66 to 0.84 of fflate's size in 5.1 to 9.7 times less time; real decimal columns (SEC values, SBA amounts) pack 5 to 24 times faster than fflate but come out 1.15 to 2.2 times bigger than gzip.

**Where it helps**

- Undo history in editors.
- Maps, graphs and scenes that are off screen.
- Big tables and logs read a page at a time.

**Not for:** data drawn every frame, or noisy floats, which shrink only 8 to 20%.

## Install and use

No install step: copy `memory-compression.js` next to your page (`<script src="memory-compression.js"></script>` sets `MemoryCompression`) or `require` it in Node.

Two smaller files sit next to it, built from the same version (gzipped sizes, lower is better):

| File | What it holds | Gzipped |
|---|---|---|
| `memory-compression.js` | everything, readable, with comments | 122.5 KB |
| `memory-compression.min.js` | everything, minified: same API, same packed bytes | 80.8 KB |
| `memory-compression-read.min.js` | opening only: `unpack`, `unpackAsync`, `view` and the stream readers | 35.0 KB |

Use the read-only file on pages that only open data packed elsewhere. Its packing parts (`pack`, `packAsync`, `pager`, `keeper`, `pool`, the stream writers) throw "this part is only in the full file". It never makes code at run time. It keeps only the code a broad test corpus needed to decode, so a packed shape that corpus never met would also throw that error (never a wrong value). Maintainers rebuild both files with `node modules/memory-compression/min/build.js` after any change; `test/min.js` fails when they are out of date.

```js
var packed = MemoryCompression.pack(bigThing);     // a Uint8Array: typed array, bytes, or a list of objects
bigThing = null;                                   // free the original
var back = MemoryCompression.unpack(packed);       // the same values again, bit for bit
```

Typed arrays of records shrink more when you say how wide a row is, in bytes, and a packed array can be read a piece at a time:

```js
var nodes = new Float32Array(100000 * 16);                        // 64 bytes per record
var held = MemoryCompression.pack(nodes, { width: 64, chunk: 262144 });
var piece = MemoryCompression.view(held).read(3);                 // only piece 3, restored in about 1 ms
```

Lists of objects: `view()` opens a packed list without making any objects, `keeper()` holds named values under a memory budget, and `pager()` keeps a long list packed in pages that open, leave memory and spill to browser storage as needed.

```js
var packed = MemoryCompression.pack(links, { mode: 'balanced' });  // links: 300,000 objects with the same keys
var v = MemoryCompression.view(packed);                            // opens in well under 1 ms
v.get(4711);  v.field(4711, 'weight');  v.column('x1');            // one object, one value, one column
var K = MemoryCompression.keeper({ budget: 600e6 });               // restores in slices; the page stays free
K.hold('layout', layout);  K.restore('layout').then(function (layout) { /* ... */ });
```

A long list you read from with `view()` should be packed with mode `'balanced'`: its first read stays at 3 to 21 ms up to 1,000,000 rows, while a `'fast'`-mode list inflates all of its number columns at the first read (23 to 26 ms at 1,000,000 rows x 3 columns, 78 to 90 ms at x 12; ungoogled Chromium 156, Firefox 158, WebKitGTK 2.52.6).

```js
var P = MemoryCompression.pager(links, { pageRows: 2048, livePages: 4 });  // keeps the list packed in pages; your own array can be let go
P.get(4711);                       // one object, 0.4 to 3 ms the first time (only its page opens), then under a microsecond
P.range(1000, 1500);               // a run of rows
P.set(4711, links2);  P.changed(4711);   // after you change a row; its page is packed again when it leaves memory
P.pressure(1);                     // memory is tight: half the open pages go;  P.pressure(2): all go;  P.pressure(0): normal
P.spill({ all: true }).then(function () { /* packed bytes are in browser storage, none in memory */ });  // needs { spill: true }; storage is IndexedDB, used from the page only (in WebKitGTK a blob Worker opened from a file:// page sees a separate, empty database)
MemoryCompression.pager(links, { background: true }).ready.then(function (P) { /* packed, a few milliseconds at a time */ });
MemoryCompression.pager(links, { pageRows: 'auto', livePages: 'auto', mode: 'auto' });  // page size, open pages and mode chosen from the rows and the device's memory
var plan = MemoryCompression.pager.plan(links);  // { pageRows, livePages, mode, pageView, why }: the choice, with the reason in words
MemoryCompression.pager(links, { pageRows: 'auto', pageView: 'auto' });  // lists of numbers: open pages stay as columns (about half the memory, opens 2 to 3 times faster); use set(i, value) to edit, not changed(i)
MemoryCompression.pager(links, { cold: true, coldAfter: 3000 });  // pages nobody has read for 3 s are repacked 15 to 18% smaller in a background worker (needs worker-src blob: in a page's CSP); P.cool() does it on demand, spill() cools first
MemoryCompression.pager(links, { cold: true, coldMode: 'small' });  // since 3.0.10, opt-in: idle pages repacked in small mode, 1 to 7% fewer bytes than the default balanced cooling (held-out record pages); a cooled page opens up to 2.5 times slower (about 0.1 ms at 2,048 rows) and the background repack takes 2.3 to 3 times longer. P.cool({ mode: 'small' }) does it once
```

`pager(list, opts)` is for long lists of objects you read a few at a time (a map, a log, a table). The list is packed in pages of `pageRows` rows (default 2,048; a page opens in time proportional to its rows, about 0.1 to 0.5 microseconds per row, so 2,048 rows take about 0.3 to 0.9 ms). At most `livePages` (default 4) pages are open at once; the least recently used one leaves memory when another opens, and a page that was only read leaves for free because its packed copy stays. Rows read in order open the next page in the background (`readAhead`, default on). `get(i)`, `range(from, to)`, `each(fn)` (a promise, one page at a time with the page free in between), `set`, `changed`, `push`, `flush()`, `settle()` (a promise: packs edited pages a few milliseconds at a time), `trim(n)`, `release()`, `pressure(level)`, `memory()`. `background: true` makes the pager at once and packs its pages a slice at a time (`ready` is a promise of the pager; reads work meanwhile); `sliceMs` sets the slice (default 8). With `auto` on (default) the pager steps the open pages down by itself when the page's heap gets close to its limit (Chromium-based browsers only; elsewhere call `pressure()` from your own signal); `onPressure(level, memory)` is called when that changes. `spill: true` (browser storage, IndexedDB) or `spill: { put, get, remove }` (your own store; each returns a promise) lets cold pages leave memory altogether: `spill()` (a promise) writes every closed, unedited page to the store and drops its packed bytes (`spill({ all: true })` closes the open pages first; a page that came back unchanged is not written again), `pressure(2)` does it by itself, `await load(i)` or `await getAsync(i)` brings a page back (the next page is fetched ahead when rows are read in order), `each()` reads spilled pages straight from the store, and `dispose()` empties the store. Plain `get(i)` on a spilled page throws a message that says to load it first. Objects handed out by `get()` belong to their page: after the page leaves memory and comes back they are new objects, so call `changed(i)` or `set(i, value)` for a row you changed, and do not keep objects that point at each other across pages. Every other option is a pack option used for each page. **Choosing for you (since 2.3.0).** `pageRows: 'auto'`, `livePages: 'auto'` and `mode: 'auto'` (or `MemoryCompression.pager.plan(list, { deviceMemory })`, which returns `{ pageRows, livePages, mode, why }`) look at 64 sample rows and `navigator.deviceMemory` (else the option). A page is sized to about 512 KB of live objects on 4 GB or more (256 KB at 2 to 3 GB, 128 KB below 2 GB), between 512 and 2,048 rows (never longer than the fixed default, since 2.3.1), so a page opens in about the same time whatever the rows hold, and thin rows keep the 2,048-row default; the open pages get about 2 MB (1 MB, 512 KB), between 2 and 8 pages. The mode stays fast unless the packed list alone would take more than a tenth of the page's memory, then it is balanced (15 to 17% smaller packed, but pages open 1.3 to 2.2 times slower and build 1 to 5 times slower). Packed bytes stay within 1 to 3% of the default on big-memory devices. Page-open time, ms, lower is better, default 2,048 rows with 4 open / auto on an 8 GB device (numbers from the memory-compression research thread, median of 12 rounds of 20 reads): Links (3,072 rows) Chromium 155 0.72 / 0.68, Firefox 158.0 0.86 / 1.49, WebKitGTK 2.52.6 0.65 / 1.00 0.70 / 0.90; Scene items (1,792 rows) 0.68 / 0.61, 0.93 / 0.71, 1.55 / 1.25, 1.85 / 2.15; User records (1,280 rows) 1.30 / 1.00, 1.41 / 1.01, 2.25 / 1.45, 2.50 / 1.55. Level or faster except Links in Firefox (3,072-row pages of thin rows). On a 2 GB device it cuts page-open to 0.28 to 0.65 ms in Chromium and Firefox for 4 to 14% more packed bytes.

**Pager numbers** (pages of 2,048 rows, 4 pages open; ms, lower is better; ungoogled Chromium 155.0.8059.39-1, Firefox 158.0, WebKitGTK 2.52.6, one at a time). Opening a closed page, median / 90th percentile:

| Browser | Links (60,000) | Scene items (20,000) | User records (10,000) |
|---|---:|---:|---:|
| Chromium | 0.50 / 1.00 | 0.70 / 2.20 | 0.90 / 2.70 |
| Firefox | 0.42 / 0.50 | 0.86 / 1.00 | 1.34 / 1.94 |
| WebKitGTK | 2 / 2 | 2 / 3 | 3 / 6 |

The first read of one row from the whole packed list (`view()`) is 6 to 50 ms; a row in an open page is under 1 microsecond. Packed bytes against packing the list whole: 2% more (Links), 4% more (Scene items), 5% more (User records). Packing 60,000 links into pages freezes the page for 50.6 / 61.2 / 70 / 72 ms all at once (Chromium / Firefox / WebKitGTK) and 7.3 / 6.5 / 9 / 9 ms with `background: true`. Real JS heap in Chromium 155 for 60,000 links: 7.62 MB as live objects, 2.43 MB with the pager and nothing open, 3.46 MB with 4 pages open. Bringing a page back from browser storage (read plus unpack) takes 1.8 to 8 ms median for the three lists in the three browsers; writing all of Links' pages to storage takes 39 to 47 ms and takes the packed bytes in memory from 1.59 MB to 0.

Opening time grows in step with the rows in a page (Chromium, after warm-up: about 0.12 to 0.15 microseconds per row for Links, 0.23 to 0.29 for Scene items, 0.42 to 0.46 for User records, so a 4,096-row page opens in 0.5 / 1.0 / 1.7 ms) and does not jump at 4,096; the default stays 2,048 (about 0.3 to 0.9 ms a page). The automatic memory-pressure step needs `performance.memory` (Chromium-based browsers); elsewhere call `pressure()` from your own signal. Spilled pages are stored under a random id per pager; call `dispose()` when done.

The WebAssembly helper starts the first time you pack or unpack (since 2.0.3), so a page that never packs does not pay for it. `accelerated()` is `false` until then; `await MemoryCompression.ready()` starts it early if you want the fast path from the very first call. Try it: `demo.html` (objects) and `demo-arrays.html` (arrays and bytes).

## Choosing a mode

| `mode` | Use it for | Packs | Cost |
|---|---|---|---|
| `'fast'` (default) | live memory: pack and restore often | LZ4-class coder | quickest |
| `'balanced'` | number-heavy data packed once and kept | fast core plus a per-block number chooser | objects 15 to 28% smaller than fast; packing 2 to 7 times slower and reading about the same (times from Node) |
| `'small'` | save files, undo history, scenes you will not touch for a while | number chooser plus deflate | smallest; slowest to pack |

## API

`pack(value, opts)` returns a `Uint8Array`. `unpack(bytes, opts)` returns the value (`as: 'bytes'` gives a `Uint8Array`; `into` fills a buffer you already have). `view(bytes, opts)` opens a packed typed array (`chunks`, `chunkLength(i)`, `read(i, into)`) or a packed array of objects (`length`, `keys`, `get(i)`, `field(i, key)`, `column(key)`, `slice(from, to)`, `toArray()`, `loaded()`, `release()`, `memory()`). A list of fewer than 16 objects is restored whole.

Since 2.5.0 a view keeps each top-level text column whole until a row is read (plain text as one string plus the row ends, pattern text such as `Item 12 flow` as the pattern and its numbers, put together per row where the page allows generated code) instead of making 2,048 strings when the page opens. A text column that is read row after row (n/32 reads, at least 32, lists up to 16,384 rows) is turned into its strings in one pass and then reads like any column, so scanning rows costs about what it did before 2.5.0; a page read right through holds its strings again (memory back at the 2.4.9 level), and a long list over 16,384 rows keeps the per-row cutting cost (37 to 129 ns a row). `memory().restored` counts string headers, shared words, lookup tables, nested arrays and objects and about 8 KB for the open view itself; it lands within about 20% of real memory in Firefox and Chromium (opposite directions). No format change.

| Option | Meaning | Default |
|---|---|---|
| `mode` | `'fast'`, `'balanced'` or `'small'` | `'fast'` |
| `layer` | `'core'` (bytes and typed arrays only) or `'objects'` (everything) | by what you pass |
| `width` | bytes per record: 1 to 255, or `'auto'` | element size |
| `chunk` | bytes per piece for typed arrays | 1048576 |
| `chunks` | since 2.15.0 (decimals since 2.16.0), `'fast'` mode only: `true` packs each whole-number or decimal column of 400,000 rows or more in 64 KB pieces, so the first `view().get()` opens one piece instead of the whole column (1M rows: 6-9 ms instead of 25-37 ms, about a quarter of the time). Files stay format 2 and older modules read them; lists under 400,000 rows are byte for byte the plain fast file; `packAsync` ignores it. Pack and full unpack stay at plain speed on laptops. On a phone, a 1M-row scan right after the first read was 1.13 to 1.54x in two runs; the first read plus the first reads total the same (38 vs 40 ms), and the cost is each later read being 0.5 to 3 ms slower per 20,000 gets, so a phone may read each row slightly slower. That is an open item. Highly repetitive integer columns can come out larger (one synthetic list of two such columns grew 14%; real-style lists 0 to 1%). Decimal columns (prices, weights stored as numbers with a few decimals) are chunked too. Unpack right after scanning the same view can be up to about 19 percent slower in Chromium; unpack on its own is faster. On a phone, decimals are not yet confirmed (an earlier noisy run: 1M prices first read 1.08, scan 1.16, unpack 1.29). Does nothing for Netflow map files, which have text ids. | off |
| `level` | deflate effort 0 to 9 in small mode | 4 |
| `refs` | `true` keeps shared objects shared and allows cycles | off |
| `check` | `true` adds a checksum that `unpack()` verifies; since 4.3.2 it also covers the kind of number list (older copies open the new data, and data packed before opens as always) | off |
| `fsst` / `front` / `patterns` | FSST codes for text (opt-in); front coding of sorted text; text patterns (the last two on by default) | see notes |
| `float32` | `true` keeps fraction columns in 4 bytes (lossy, relative error at most about 6e-8) | off |
| `autoTries` | since 2.8.0: a whole-number column of up to 100,000 values tries every way on its first block only (as `quickTries` does there) and re-checks every 32nd block. Pack 1.02 to 1.24x faster in Firefox 158, ungoogled Chromium 155 and WebKitGTK 2.52.6 on lists of 20,000 to 300,000 rows; files 0 to 1.3% bigger on whole-number lists of 10,000 to 100,000 rows, unchanged above; opens the same. `false` gives the 2.7.0 bytes | on |
| `quickTries` | `true` makes the number picker try every way on its first 8,192-number block only, not the first two (packing 0 to 20% faster on lists with several number columns; files 0 to 1.1% bigger, never smaller; opens the same) ; forces it at every size | off |
| `wasm` | `false` forces plain JavaScript | use WebAssembly if available |
| `maxSize`, `maxItems` | limits that stop a hostile or damaged input (1 GiB, 100,000,000) | as shown |
| `into` (unpack, 2.10.0) | a packed typed array (Float64, Float32, Uint32, Uint16, Uint8) is filled into the array you pass (same type and length) instead of fresh memory: pass the array you got last time to read the next one. Don't use it while something still reads the old values. Int8, Int16, Int32, Uint8Clamped and wrong sizes get a fresh array. Laptop, 4 million numbers: 9 to 30% faster (Chromium 156 0.75-0.82, Firefox 160 0.70-0.91). Since the reader update (draft PR 988) a number array packed with `mode` is read straight into it: 40 to 59% faster than a fresh array in Chromium 156 and Firefox 158, 19 to 36% in WebKitGTK 2.52.6 (held-out columns). If the data turns out damaged partway, the array may hold some new values | off |
| `fastRead` (pack, 4.1.0) | `true` stores each number column of a `Float64Array` in fast-read pages: plain bit-packed blocks of 256 values that the browser turns back into numbers 4 at a time. Reading is 2 to 3 times faster than the default and about as fast as Arrow when read with `eachPage()`, but files are about 1.5 times bigger than the default (still about 4 times smaller than Arrow). Files made with it need 4.1.0 or newer to read | off |

**`eachPage(bytes, fn)`** (4.1.0) reads a packed `Float64Array` one page at a time without making one big result array: `fn(values, start)` gets each page's numbers (a `Float64Array`) and where they start in the whole array. The array handed to `fn` is only valid until `fn` returns, so copy it (`out.set(values, start)`) if you keep it. Make `fn` once and reuse it: in Chromium a new function made for every call can run several times slower. Other packed values are handed over whole, once, at start 0.

**`swapFast(bytes, opts)`** (4.2.0) makes a saved file read faster later, while the page is idle: it packs the same value again, swapping in fast-read pages wherever one is at most 1.5 times the size of its compact page, and copies every other page as it is (a page is copied only from the column its numbers were read from, or after it is checked value by value). Save as usual, then call it when nothing else is running, with the same options you saved with, and keep the bytes it returns. On our 11 test and held-out number columns in Firefox 158, ungoogled Chromium 156 and WebKitGTK 2.52.6 it took 1.1 to 1.3 times as long as a Save; reads with `eachPage()` were 17 to 34% faster afterward and files 11% bigger. Arrow still reads faster than the result. Files it makes need 4.1.0 or newer to read; anything other than a packed value with number arrays comes back unchanged.

**Output buffer (2.6.1).** `pack()` of bytes and typed arrays writes its pieces into one buffer that it keeps between calls (grown by doubling, never kept above 8 MB) and returns a copy cut to size, so every result is its own array. A kept buffer of 1 MB or more is let go by itself after about 2 seconds without packing; `freeBuffers()` (or `trimMemory()` on the core) lets it go at once. A page that packs often keeps at most 8 MB while it is busy.

Also on the object: `pager(list, opts)` with `get`, `getAsync`, `load`, `range`, `each`, `set`, `changed`, `push`, `flush`, `settle`, `spill`, `trim`, `release`, `pressure`, `memory`, `dispose`; `keeper(opts)` with `hold`, `get`, `restore`, `each`, `pin`, `unpin`, `trim`, `release`, `drop`, `memory`, `calibrate`; `estimateBytes(value)`, `profile(value, opts, repeats)`, `heap()`; `ready()` and `accelerated()`; the standard formats `lz4Compress`, `lz4Decompress`, `deflate`, `inflate`, `zlib`, `unzlib`, `gzip`, `gunzip`; and `shuffle`, `unshuffle`, `crc32`, `adler32`. The parts are `MemoryCompression.core`, `.objects` (also `.jso`, and the global `MemoryCompressionJSO`) and `.picker`. Errors are `Error` objects whose message starts with `MemoryCompression:` and says what is wrong in plain words. Every option with its default is listed in the full notes.

**`packColumns(columns, opts)`** (2.17.0): already hold your table as columns? `packColumns({ id, name, ... })` (each value an array or typed array of the same length, a nested `{ key: array }` object for a nested record column, at most 64 keys) writes the same bytes as `pack(rows)` for the matching list of records, without building the row objects. Tables under 16 rows and `refs: true` go through `pack(rows)`. A column object that is not plain, has unequal lengths, holds a `DataView` or has more than 64 keys throws. Chromium 156 0.94x and Firefox 158 0.92x of msgpackr 2.1.4 on 100,000 user records, same-page; WebKitGTK 2.52.6 1.04x.

**`packAsync(value, { mode, workers })`** (opt-in, 2.4.3) returns a promise for exactly the bytes `pack(value, { mode })` makes, without freezing the page. A long list of same-shape records (2,048 rows or more) is turned into columns in slices of about 3 ms, yielding only when a slice has used its time (a list that packs in under 3 ms never yields), and every number column of 1,024 rows or more goes to up to 3 workers (`workers: MemoryCompression.pool({ size })`; the default size is the smaller of 3 and cores minus 1). Without a pool the same work runs on the page, page by page of numbers, with a yield each time a slice is used up. If a worker cannot start, is blocked by the page policy or fails, the work starts over on the page, also in slices, and resolves with the same bytes. Since 4.3.0 the same goes for lists with a few different layouts, for one big typed array (always on the page: one column cannot be shared out) and for raw bytes, which yield after each 1 MiB piece. What still runs as one piece: a value that is neither a list of 2,048 or more objects nor a typed array or bytes, a list with more layouts than `pack()` keeps apart, one long column of varied text (18 to 29 ms for 86,000 names), and one 1 MiB piece in `'small'` mode (26 to 36 ms). Do not change the list or array while it runs. `pack()` is unchanged. Longest time the page was held, 4.2.5 and 4.3.0 (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, smaller is better): 300,000 links without a pool 68, 81, 80 and 5, 6, 5 ms; with a pool that fails 90, 95, 100 and 5, 5, 5 ms; 2,000,000 decimals 49, 47, 59 and 5, 5, 5 ms; 86,585 airports in two layouts 113, 112, 112 and 19, 11, 15 ms; 32 MB of text bytes, fast mode, 131, 155, 166 and 8, 12, 11 ms. Total times: ordinary lists the same (0.93 to 1.00x), lists with two layouts 1.02 to 1.12x (up to 15 ms), 32 MB of raw bytes 1.04 to 1.07x; a pool that fails costs a second start (1.05 to 1.20x). In the three test browsers (2.4.9, 60,000 to 4,000 rows, balanced and fast) it finishes within 5% of `pack()` or sooner in 9 of 12 cells in Chromium, 12 of 12 in Firefox and 11 of 12 in WebKitGTK (2.4.6: 7, 10, 4 and 4 of 12); the page's longest gap is 0 to 3 ms longer than before, 3 to 13 ms (median). `pool.start()` also packs a made-up 2,500-row list once through the workers, so the first real `packAsync` is 19 to 40 ms sooner. Since 2.4.10 `pool.start()` returns a promise that resolves `true` when that warm-up pack is done (`false` if the pool is closed or `start()` was already called; a pool the page policy blocks is only found out during the warm-up, which then runs on the page and still resolves `true`); a caller that ignores the return works as before. Call it at idle, at least about 0.3 s before the first big save, so the workers are warm. Keep `pack()` for background jobs. A page with a content-security-policy needs `worker-src blob:` for the workers (nothing else changes); without it the call still resolves, on the page.

**`unpackAsync(bytes, opts)`** (opt-in, 2.4.6) returns a promise for the same value `unpack(bytes)` gives, without holding the page for the whole open. A packed long list of same-shape records (2,048 rows or more, format 2 or newer, no shared objects) is opened one column at a time and its rows are made in slices of about 5 ms, yielding only when a slice has used its time; records inside records, arrays and coordinate pairs are opened the same way. Anything else (short lists, mixed shapes, shared objects, numbers, text) is opened as `unpack()` does, so the answer is always the same. A damaged file comes back as a rejected promise. It uses no workers and needs no change to the page's security policy. `unpack()` is unchanged. In the three test browsers (2.4.9, lists of 4,000 to 60,000 rows) the whole call takes 0.95 to 1.4 times as long as `unpack()` (2.4.6: up to 3.3 times in WebKitGTK), and the page's longest gap is mostly 2 to 12 ms (median) against 8 to 26 ms for `unpack()`; a long text column is still one task. Use it where a frozen page matters more than 5 to 30 ms of total time; keep `unpack()` for background jobs and short lists. `unpackAsync(bytes, { onRows(rows, from, to) })` (2.6.0, optional) is called after each slice of a long record list with the array being filled and the range now ready (`rows[from]` to `rows[to - 1]`; ranges are contiguous and cover the list once, rows are final when announced, and the array is the one the call returns), so a page can draw or index the first rows while the rest are made. It is not called for short lists, mixed shapes, other values or lists inside rows; do not change `rows` in it; a callback that throws makes the call reject with that error (the rows made so far are dropped; the next call is not affected); a promise it returns is not waited for. Without `onRows` nothing changes. It is a way to start earlier, not a faster open.

**Stream rows** (opt-in, 2.9.0): `unpackAsync(bytes, { stream: true, onRows(rows, from, to), page })` makes a long list of records a page at a time (`page`, default 4,096 rows), hands each page to `onRows` and lets it go, so the list never holds all its rows at once. Rows `from` to `to - 1` are ready during the call and are cleared right after it: copy what you need and do not keep the rows. The promise gives back the list with its rows let go. It suits lists above 131,072 rows; shorter lists take the plain path (onRows as usual, rows kept). On 300,000 events it took 0.60 of `unpackAsync`'s time in laptop Chromium 156 and 0.82 in Firefox 160, with the longest pause 2 to 4 times shorter.

**`warm(opts)`** (opt-in, 2.4.7) returns a promise (it resolves `true`, or `false` if the warm-up could not run). Call it once when the page is idle, after the first screen: it starts the WebAssembly helper, then packs and opens a made-up 1,200-row list one column at a time (nine columns: whole numbers, decimals, timestamps, short text, true/false), every pack and every open in a task of its own, and throws the result away. The first real pack of a big list then skips most of the engine's cold start; the output bytes, the format and the policy needs are unchanged and nothing is stored. It moves work, it does not remove it: warm() itself takes 32 to 65 ms of main-thread time (18 short tasks) and is wasted if nothing packs a big list soon after. In the three test browsers (fresh page each time, median of 3 runs of 12), the first `pack(list, { mode: 'balanced' })` of 20,000 log events falls from 82 to 43 ms in Chromium, 57 to 45 in Firefox and 93 to 54 in WebKitGTK; for 20,000 user records the gain is 10 to 24% in Chromium, Firefox and WebKitGTK. The longest single step is 6.6 ms in Chromium and 6.7 in Firefox but 12 ms in WebKitGTK (the first number-column pack), so the "no page task over 8 ms" aim is met in Chromium and Firefox and **missed by about 4 ms in WebKitGTK**. Call it when nothing is animating. **`warm({ sample: rows })`** (since 2.13.0) also packs and opens up to 300 of your own rows twice, each in a task of its own, after the built-in warm-up; it does nothing with fewer than 16 rows. Use it when your rows hold short lists (coordinate pairs, `[name, count]` pairs) or nested objects: the first unpack of 40,000 such rows then takes 0.61 (tuples) and 0.79 (nested) of the plain warm() time in Chromium 155, 0.91 and 0.94 in Firefox 158, and 0.78 and 0.75 in WebKitGTK 2.52.6 (fresh page per run, early-stop A/B; never slower).

## Numbers and how it compares

Size is smaller-is-better and times are lower-is-better in every table. Every result was restored and compared with the original.

**Number columns against Pcodec (3.0.1, measured 2026-11-28):** on 18 real columns (SEC, SBA, COVID, retail and FHIR; 13 of them held out from tuning) the number picker packs every column smaller than Pcodec, packs in 0.17 to 0.87 of Pcodec's time and unpacks in 0.25 to 0.96 of its time (two small columns tie in WebKitGTK, whose timer steps by whole milliseconds), in each of Chromium 156, Firefox 158 and WebKitGTK 2.52.6. One FHIR training column of sorted decimal values packs 1.2 to 1.4 times slower than Pcodec (and 48% smaller). Against 2.27.0 most columns pack and unpack much faster; a held-out ZIP code column packs 1.5 to 1.9 times slower and a customer ID column 1.1 to 1.2 times slower.

**Context table pages (4.0.0, measured 2026-12-04):** COVID confirmed and deaths files are 13% smaller and SBA loan amounts 16% smaller than 3.0.10; every other test and held-out column keeps the same size. Packing COVID columns takes 25 to 35% less time; retail and SBA columns pack within 2.5% of 3.0.10, inside the noise of the measurement, and reads are level or faster (COVID confirmed in WebKitGTK +6%). Still smaller and faster to save and read than Parquet and DuckDB-WASM on every test column in Chromium 156, Firefox 158 and WebKitGTK 2.52.6.

**Lists of objects** (300,000 network links for the size; 60,000 links for the time, pack and unpack in ms, memory-compression 2.17.0, best of 12 runs, median of 3 rounds, measured 2026-11-14, one browser at a time; WebKitGTK rounds to whole milliseconds; avsc was not re-run, its row is from 2.0.1 and 2026-10):

<!-- chart: libs=rows use=1 us=memory label=Size_of_300,000_links title=Packed_lists_are_2.4_to_2.9_times_smaller_than_any_other_library_here -->
<!-- chart: libs=rows browsers=1 use=2,3,4 us=memory unit=ms part=1 label=Unpack_60,000_links title=Fast_mode_unpacks_1.5_times_faster_than_the_next_library -->
<!-- chart: libs=rows browsers=1 use=2,3,4 us=memory unit=ms part=0 label=Pack_60,000_links title=Fast_mode_packs_1.5_times_faster_than_the_next_library;_small_mode_is_slower -->
| Library | Size of 300,000 links | Chromium 156 | Firefox 158.0 | WebKitGTK 2.52.6 |
|---|---|---|---|---|
| memory-compression, fast | 7.854 MB | 12.3 and 5.0 | 13 and 4 | 10 and 6 |
| memory-compression, small | 6.549 MB | 110.5 and 17.6 | 111 and 15 | 93 and 18 |
| msgpackr 2.1.4, records | 20.005 MB | 15.6 and 7.5 | 19 and 10 | 21 and 6 |
| cbor-x 1.6.9, records | 20.905 MB | 21.6 and 8.9 | 26 and 13 | 14 and 8 |
| avsc 5.7.9 (needs a schema; 2.0.1-era run) | 18.767 MB | 38.1 and 31.2 | 59.6 and 94.0 | 67 and 83 |
| JSON text | 57.258 MB | 65.9 and 34.1 | 54 and 56 | 46 and 33 |

The cloud container is shared, so gaps under about 15% are noise. The table was run in the module's own bench runner (`bench/page-main.js`).

Fast mode is 5.0 and 11 times smaller than msgpackr with records on 60,000 real retail and SEC rows (2.5 times on the generated records measured earlier), and its unpack is 1.7 to 7.4 times faster in all three browsers on those real rows (pack is 1.2 to 2.2 times slower on retail rows, level or faster on SEC rows); real decimal columns are the exception on size (see the first paragraph); it loses on download size (since 2.12.0 the minified full file is 80.8 KB gzipped and the read-only file 35.0 KB, against 11 KB for msgpackr; the shipped unminified file is about 121 KB) and on packing text-heavy records (up to 2.4 times slower than msgpackr in WebKit, from the 2.0.x runs; not re-run).

**The same 60,000 links kept in pages of 2,048 rows, one page opened at a time** (version 2.2.0, `pager()` against page-by-page copies made with each library; median of 5 turns, one browser at a time; times in ms, lower is better, each cell is Chromium 155 / Firefox 158.0 / WebKitGTK 2.52.6; "open" is the mean of 29 pages timed as one block; every contender gave back equal rows):

<!-- title: The pager keeps 4.9 times fewer bytes than msgpackr, but packs more slowly -->
<!-- chart: libs=rows use=1 us=memory unit=B label=Bytes_kept -->
<!-- chart: libs=rows use=2 us=memory first=3 unit=ms label=Time_to_pack_all_rows -->
<!-- chart: libs=rows use=3 us=memory first=3 unit=ms label=Time_to_open_one_page -->
| Way of keeping the list | Bytes kept | Pack all rows | Open one page |
|---|---:|---|---|
| memory-compression `pager()`, fast | 439,494 | 28 / 40 / 55 / 51 | 0.43 / 0.45 / 0.66 / 0.62 |
| memory-compression `pager()`, small | 357,481 | 277 / 174 / 189 / 192 | 0.77 / 0.59 / 0.79 / 0.97 |
| msgpackr, records, per page | 2,136,891 | 18 / 19 / 15 / 16 | 0.33 / 0.72 / 0.66 / 0.62 |
| JSON text + fflate gzip level 1, per page | 1,154,475 | 141 / 154 / 150 / 159 | 2.38 / 1.83 / 4.38 / 4.17 |
| JSON text + lz4js, per page | 1,602,817 | 50 / 46 / 54 / 61 | 2.16 / 1.62 / 4.21 / 4.10 |
| JSON text, per page | 5,493,765 | 14 / 14 / 15 / 15 | 0.63 / 0.45 / 1.03 / 1.07 |
| JSON text, whole list in one piece | 5,493,736 | 17 / 21 / 16 / 17 | 19.97 / 17.90 / 31.48 / 29.55 |

The pager keeps 4.9 times fewer bytes than msgpackr with records and opens a page as fast (faster in Chromium for msgpackr, 0.33 against 0.43 ms; slower in Firefox, 0.72 against 0.45). It loses on packing all at once (1.6 to 3.7 times slower than msgpackr with records); `background: true` packs in slices of about 8 ms instead. Not measured: heap held by the open page, other data shapes, `bundleStrings`. Details and raw lines: `js-modules-research/memory-compression-jso/2.2.0/vs-competitors/`.

**A 120 MB scene of records, coordinates and text** (version 1.0.0 of the core, which fast mode still matches; Firefox 158, pack and restore in ms):

<!-- chart: libs=rows use=1 us=memory label=Size_of_a_120_MB_scene,_as_a_share_of_the_original title=On_a_120_MB_scene,_small_mode_packs_tightest -->
<!-- chart: libs=rows use=2 us=memory part=1 unit=ms label=Restore_time,_Firefox title=Fast_mode_restores_the_scene_1.3_to_6.5_times_faster_than_the_others -->
<!-- chart: libs=rows use=2 us=memory part=0 unit=ms label=Pack_time,_Firefox title=Fast_mode_packs_the_scene_2.3_to_35_times_faster_than_the_others -->
| Method | Size | Firefox 158.0 |
|---|---|---|
| memory-compression, fast | 52.1% | 375 and 239 |
| memory-compression, small | 41.3% | 3731 and 434 |
| lz4-wasm 0.9.2 | 73.6% | 849 and 312 |
| zstd-wasm 0.0.27, level 3 | 54.0% | 1563 and 626 |
| fflate 0.8.3, level 6 | 51.8% | 12979 and 1549 |

Fast mode restores faster than lz4-wasm in Firefox 158.0 and Chromium 155 but not in WebKitGTK 2.52.6 (123 ms against 221 ms), and it restores faster than zstd-wasm and fflate everywhere; it is the only one here that understands floats and records, so it is far smaller than plain LZ4. `mode: 'balanced'` on 100,000 numbers: ids 1,635 B to 121 B, timestamps 71,052 B to 20,548 B, prices 132,045 B to 97,214 B (sizes are identical in all three browsers). Restoring 300,000 links through `keeper().restore()` takes 81 to 138 ms with the longest page freeze 21 to 31 ms, against a 53 to 76 ms freeze for `get()`. The 2.0.3 change in numbers: a page that loads the module but never packs uses about 5.8 MB less (14.96 to 9.12 MB, Chromium 155); the first pack takes up to 10 ms longer.

**Timestamps (2.16.3):** a text column of ISO date-times in the fixed shapes `YYYY-MM-DDTHH:MM:SSZ` or `YYYY-MM-DDTHH:MM:SS.mmmZ` (32 rows or more) is read by character position. Each value is checked as a real date, and goes straight to one number per row. Other date shapes (space separator, date only, minutes) are checked in the WebAssembly helper for lists of 4,096 rows or more. The bytes are identical to 2.16.2. Packing 100,000 sorted timestamps took 7.4 / 6.9 / 5.7 ms in Chromium 156 / Firefox 158 / WebKitGTK 2.52.6, against 15.8 / 17.3 / 14.0 before, msgpackr 2.1.4 at 9.1 / 9.2 / 5.9 and cbor-x 1.6.9 at 12.6 / 11.5 / 7.1 (median of 3 alternating runs).

## What it is not

- **Not a magic fix for noisy floats.** Coordinates with random low digits give up only 8 to 20%; colors, ids, flags, repeated values and smooth sequences give up 50 to 70% (more with `balanced`).
- **Not for what is drawn this frame**, and not a streaming format. It packs a whole value at once; there is no LZ4 frame format and no preset dictionary.
- **Not the fastest packer for every shape of data**, and class instances come back as plain objects.

## Good to know

- Files that use the 4.0.0 number page type (context tables) need memory-compression 4.0.0 or newer; older copies cannot read them and report the data as damaged. Files from 3.x still open in 4.0.0.
- **Restore speed on real records (2026.11.22).** Restoring real record lists to objects with `unpack` (fast mode) against JSON text packed with lz4-wasm 0.9.2, zstd (level 3, read with fzstd) and fflate gzip 6, each including the `JSON.parse` that gets objects back; median of 5 runs, ms, Chromium 156.0.8078.79 / Firefox 158.0 / WebKitGTK 2.52.6: 300,000 real retail links 10.5 / 14 / 11 against lz4-wasm 42 / 51 / 43, zstd 82 / 77 / 75, fflate 73 / 86 / 120; 60,000 real retail rows 14 / 33 / 15 against lz4-wasm 47 / 77 / 55; 60,000 SEC rows 13 / 16 / 13 against lz4-wasm 65 / 81 / 66; 30,000 FHIR Observations (generated patients, training set) 54 / 71 / 48 against lz4-wasm 167 / 219 / 154. So `unpack` restores 2.2x to 9x faster than lz4-wasm in all three browsers (the 61,000-link set restores in 1 to 4 ms, so its ratios carry clock rounding), including WebKitGTK, where the generated-data restore table above said it did not. Size on those sets: smaller than lz4-wasm and fflate everywhere, but zstd level 3 is smaller on two row sets (retail rows 724,172 B against 959,528, FHIR 945,832 against 1,223,278); ours is smaller on SEC rows (748,129 against 999,387) and on both link sets (retail 615,918 against 968,213). Raw results: project folder `js-modules-research/audit-synthetic-claims-2026.11.22/restore-*.json`.
- **Generated-data figures.** The pager, timestamp and number-picker tables in this file were measured on generated records, links and columns and have not been re-run on real data yet. Real-data results for rows and decimal columns are in the first paragraph and the Numbers page.

- **Exact.** NaN payloads, -0, `undefined`, `Date`, `Map`, `Set`, `BigInt`, `RegExp`, sparse arrays and `__proto__` keys come back as they went in; shared objects and cycles with `refs: true`. 64-bit typed arrays and `DataView` inside objects are refused with a clear error.
- **Hostile input is safe to read.** Sizes are checked against what is possible, damaged or cut-off data throws, and results above `maxSize` or `maxItems` are refused. Without `check: true` a flipped byte either throws or changes a value.
- **Page policy.** A policy without `'wasm-unsafe-eval'` makes `accelerated()` return `false`; everything still works with the same bytes, 1.5 to 4 times slower. The object layer builds small functions with `new Function` for speed and does not even try it when the page sets `MEMORY_COMPRESSION_NO_EVAL = true` before the file loads or has a `<meta>` policy without `'unsafe-eval'` (a policy sent as an HTTP header cannot be read, so use the switch there); plain loops do the same work (2.4.9: sixteen small fixed-arity row functions, so opening a list of records on such a page is up to 2.5 times faster in Firefox, WebKitGTK).
- **Formats.** Files from memory-compression 1.x and memory-compression-jso 1.x open unchanged. Until 2.0.0 this was two modules; `MemoryCompressionJSO` is kept as an alias for the object layer.

## Test it and rebuild it

`node modules/memory-compression/test/core.js` (packing core, 24 checks), `test/run.js` (object layer, 74 checks) and `test/router.js` (the one entry point, 15 checks), a few seconds each; `--js-only` runs without WebAssembly and `FULL=1` adds 10 times more random cases. Browser checks: `bench/lazy-start.js`, `bench/csp-and-speed.js` and `bench/browser-run.js` (see `bench/README.md`). Rebuild the file with `python3 modules/memory-compression/build.py`; rebuild the helper with `sh wasm/build.sh && python3 wasm/embed.py` (clang with the wasm32 target); the JavaScript and WebAssembly paths must stay byte-identical, and the tests check that.

## See it in action

Used right now in Netflow Map (its repository is private, so there is no link). Checked in each app's shipped file on its main branch on 2026.10.29. The module's own page is `demo.html` in this folder.

## For AI agents

- `pack`/`unpack` for typed arrays and big arrays of similar objects you want to keep small or save; pass `width` equal to the record size in bytes for arrays of rows; `mode: 'small'` for anything restored rarely, `'fast'` for anything restored often, `'balanced'` for number-heavy data packed once.
- Keep many packed things and restore one at a time (`unpack(packed, { into: buffer })`, `view()`, `keeper()`). Use `{ refs: true }` for a graph where links hold node objects. Under about 16 items it is not much smaller than JSON.
- Never assume the data is smaller: check `packed.length`. Do not add a second compression library next to it; its `deflate`/`inflate`/`gzip`/`lz4Compress` replace fflate, pako and lz4js for what they do here.
- `await MemoryCompression.ready()` once at start-up only if you want the fast path from the first call.

## Prior art and credits

The JavaScript, the C source of the WebAssembly helpers and the format are this repository's own (LFC Foundry, MIT); no code was taken from the projects below, and nothing from them ships inside the file. [fflate](https://github.com/101arrowz/fflate), [pako](https://github.com/nodeca/pako), [lz4js](https://github.com/Benzinga/lz4js), lz4-wasm, @bokuweb/zstd-wasm, fzstd, [msgpackr](https://github.com/kriszyp/msgpackr), [cbor-x](https://github.com/kriszyp/cbor-x), [avsc](https://github.com/mtth/avsc), [Flechette](https://github.com/uwdata/flechette), [FlatBuffers](https://github.com/google/flatbuffers) (Google, Apache-2.0), [bson](https://github.com/mongodb/js-bson) (MongoDB, Apache-2.0), [@msgpack/msgpack](https://github.com/msgpack/msgpack-javascript), [notepack.io](https://github.com/darrachequesne/notepack), [lz-string](https://github.com/pieroxy/lz-string), [zipson](https://github.com/jgranstrom/zipson), [compress-json](https://github.com/beenotung/compress-json), [jsonpack](https://github.com/rgcl/jsonpack) and the browser's CompressionStream were run as comparisons only. Versions in the latest runs (2026-11-14): msgpackr 2.1.4, cbor-x 1.6.9, Flechette 2.8.0, bson 7.3.4, FlatBuffers 25.9.23, avsc 5.7.9, fflate 0.8.3, lz4js 0.2.0, @msgpack/msgpack 3.1.3. Where a rival wins: FlatBuffers opens a file without decoding, so its first row is ready in microseconds, against 0.7 to 3.8 ms here; no FlatBuffers idea is used.

- **[LZ4](https://lz4.org/) block format**, by Yann Collet: read and written as the standard format. Format only.
- **deflate, zlib and gzip** ([RFC 1951](https://www.rfc-editor.org/rfc/rfc1951), [1950](https://www.rfc-editor.org/rfc/rfc1950), [1952](https://www.rfc-editor.org/rfc/rfc1952)): written from scratch, tested against Node's zlib, fflate and pako.
- **Byte shuffle before compressing**: from [Blosc](https://www.blosc.org/) (a C library). Idea only; Blosc was not measured.
- **[msgpackr](https://github.com/kriszyp/msgpackr) and [cbor-x](https://github.com/kriszyp/cbor-x)** (MIT): the record extension idea, repeated layouts written once with generated decoders. **[avsc](https://github.com/mtth/avsc)** (MIT): schema-compiled code. **[Apache Arrow](https://arrow.apache.org/) and [Flechette](https://github.com/uwdata/flechette)** (BSD-3-Clause): columnar tables. Ideas only.
- **ALP** ([SIGMOD 2024](https://doi.org/10.1145/3626717)): decimals stored as scaled whole numbers, in a simple form. **FSST** (Boncz, Neumann and Leis, [VLDB 2020](https://www.vldb.org/pvldb/vol13/p2649-boncz.pdf); code [github.com/cwida/fsst](https://github.com/cwida/fsst)): the opt-in `fsst` option, written from the paper. **CLP** (Rodrigues et al., [OSDI 2021](https://www.usenix.org/conference/osdi21/presentation/rodrigues)), **Denum** (Yu, Wu, Li and He, ["Unlocking the Power of Numbers: Log Compression via Numeric Token Parsing"](https://arxiv.org/abs/2408.05760), ASE 2024) and **LogPrism** (Liu et al., [arXiv 2601.17482](https://arxiv.org/abs/2601.17482), 2026): text patterns plus number columns. **BtrBlocks** (Kuschewski et al., [SIGMOD 2023](https://doi.org/10.1145/3589263), code [github.com/maxi-k/btrblocks](https://github.com/maxi-k/btrblocks)) and **[Vortex](https://github.com/vortex-data/vortex)**: pick an encoding per column from a sample. Ideas only.
- The column difference step is a common idea for numeric tables.
- **Number columns since 3.0.0** (the V3 format): pages of up to 65,536 numbers, each stored the smallest of several ways (whole numbers, ALP decimals, a dictionary, runs, multiples, recent values), then packed with value bins and a table-driven asymmetric numeral system coder (tANS). The bins idea follows [Pcodec](https://github.com/pcodec/pcodec) (Apache-2.0); the tANS coder follows Jarek Duda's asymmetric numeral systems as used in [Finite State Entropy](https://github.com/Cyan4973/FiniteStateEntropy) by Yann Collet (BSD-2-Clause). Written from scratch; ideas only, no code taken. Since 4.0.0, pages whose values follow the size of earlier values can use 16 tANS tables, each value coded with the table that the size of the value 4 places back picks; choosing one of several coder tables by context follows the context modeling in JPEG XL's ANS coder ([libjxl](https://github.com/libjxl/libjxl/blob/main/lib/jxl/dec_ans.h), BSD-3-Clause; checked 2026-12-04). Since 3.0.2, sorted pages skip work whose answer is already known: the dictionary is left out when the run count proves it cannot win (as BtrBlocks rules schemes out from cheap statistics), and the multiples are first priced at the sample places only (as Pcodec tries its multiples mode only when a sample shows it pays).

**Original sources** (links checked 2026-11-14; ideas only unless the section above says code is included):

- ALP: Afroozeh, Kuffo and Boncz, ["ALP: Adaptive Lossless floating-Point Compression"](https://doi.org/10.1145/3626717), SIGMOD 2024 (reference code: [github.com/cwida/ALP](https://github.com/cwida/ALP), MIT)
- FSST: Boncz, Neumann and Leis, ["FSST: Fast Random Access String Compression"](https://doi.org/10.14778/3407790.3407851), VLDB 2020
- [LZ4](https://lz4.org/) block format by Yann Collet
- [Pcodec](https://github.com/pcodec/pcodec) (lossless codec for numerical data, Apache-2.0) and [Finite State Entropy](https://github.com/Cyan4973/FiniteStateEntropy) (Yann Collet, BSD-2-Clause); links checked 2026-11-28
- Deflate: [RFC 1951](https://www.rfc-editor.org/rfc/rfc1951) (Phil Katz; zlib by Jean-loup Gailly and Mark Adler)
- LEB128 varints and ZigZag signed numbers as described in the [Protocol Buffers encoding guide](https://protobuf.dev/programming-guides/encoding/) (Google)
- CRC-32: W. Wesley Peterson and D. T. Brown, ["Cyclic Codes for Error Detection"](https://doi.org/10.1109/JRPROC.1961.287814), 1961, with lookup tables; the table-per-byte "slicing" speedup: Kounavis and Berry (Intel), ["A Systematic Approach to Building High Performance Software-Based CRC Generators"](https://doi.org/10.1109/ISCC.2005.18), 2005

## Full research notes

The long version of this page (every table for every browser, the full list of libraries compared and which values each one brings back exactly, per-feature numbers for dates, front coding, FSST, the number chooser, the keeper and memory use, and the history of the format) is kept in the project's private knowledge base, along with the raw results. The changelog is `CHANGELOG.md` in this folder.
