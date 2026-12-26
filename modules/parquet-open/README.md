# parquet-open

**Version 0.2.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Reads a Parquet file into columns, in the page, without a database engine. One file, no dependencies.

- Numbers come out as `Float64Array`, dates and times as milliseconds, text as strings, lists and records as plain arrays and objects.
- A 110 KB WebAssembly part (inside the file) unpacks the pages; plain JavaScript gives the same answers where WebAssembly is off.
- Reads over 2 MB are split between background helpers. A big column is cut into stretches, so one heavy column does not hold up the rest.
- Only the parts of the file you ask for are read, so a picked file never has to fit in memory whole.

## Why it exists

The usual way to open a Parquet file in a page is DuckDB-Wasm (34 MB of WebAssembly before it is packed for the wire) or a reader that works through the file on one thread. When all you want is the columns, the first is heavy and the second is slow on big files. This reads the file format directly.

**Where it helps**

- Letting people drop a `.parquet` file on a chart, a table or an import page.
- Taking a few columns, or the first rows, out of a big file.
- Moving whole tables into typed arrays, CSV or another format.

**Not for:** SQL, filters inside the file, or writing. Use DuckDB-Wasm for those.

## Try it and test it
**Try it:** `demo.html` (drop a file or press the sample button). **Test it:** `node modules/parquet-open/test/run.js` (124 checks against answers from pyarrow, Python's own Parquet reader), and `node tests/parquet-open-browser.js firefox` for the same cells in a real browser.

## Use
```js
var pf = await ParquetOpen.open(file);             // a picked File, a Blob, bytes, or { size, read(from, to) }
pf.rows; pf.columns;                               // 129971, [{ name, type, declared, optional, bytes }, ...]
var t = await pf.read({ columns: ['country', 'price'] });
t.columns[1].values;                               // a Float64Array, or an array of strings
t.columns[0].get(5);                               // one cell; null when it is empty

// A file too big to hold at once: read one row group at a time.
var from = 0;
for (const rows of pf.groups) { handle(await pf.read({ from, limit: rows })); from += rows; }
```

## API
| call | what it does |
|---|---|
| `open(input, options)` | reads the end of the file, where Parquet keeps its description: `rows`, `columns`, `groups` (rows per row group), `codecs`, `createdBy`, `meta` (the file's own notes); the options become the defaults of every `read` |
| `pf.read(options)` | `{ names, count, workers, columns: [{ name, type, declared, values, nulls, get(row) }], toRows() }` |
| `sniff(input)` | `'parquet'`, or the name of a kind of file people mix up with it (`'zip file'`, `'gzip file'`, `'SQLite database'`), or `''` |
| `warm(n)`, `closeHelpers()` | start the helpers early, or let them go at once |

| option | default | meaning |
|---|---|---|
| `columns` | all | names, numbers or a yes/no function; the answer keeps the file's order |
| `from`, `limit` | 0, none | only these rows; row groups outside them are not read |
| `binaryText` | false | some old writers do not say that a column is text; `true` reads such columns as text instead of bytes (give it to `open`) |
| `workers` | one per real core but one, at most 8, fewer on low memory | `1` reads on the page |
| `minBytes` | 2 MB | smaller reads stay on the page |
| `idleMs` | 5000 | how long unused helpers stay |
| `plain` | false | skip WebAssembly |
| `checksums` | true | a page that carries a checksum (files from Spark usually do) is compared with it, and a page that does not match stops the read with a plain message; `false` reads it anyway |

| column `type` | `values` |
|---|---|
| `'number'` | `Float64Array`, `NaN` where the cell is empty |
| `'date'`, `'timestamp'`, `'time'` | `Float64Array` of milliseconds, ready for `new Date(ms)`; `unit` names the file's own unit |
| `'boolean'` | `Uint8Array` of 0 and 1 |
| `'text'`, `'blob'` | strings or `Uint8Array`, `null` where empty |
| `'nested'` | lists, maps (`[{ key, value }]`) and records as plain arrays and objects |

`nulls` is `null` when no cell is empty, else a `Uint8Array` with 1 for each empty cell. A column with whole numbers beyond 2^53, or long decimals, has `inexact: true`, and `exact` holds the full values as `BigInt` (for decimals, without the point; `scale` says where it goes).

## How it compares

Time to read files of 5 to 25 MB, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better), measured on parquet-open 0.1.0. Middle of 3 runs, one browser at a time on a 4-core cloud machine, 2026.12.23. All readers gave the same values. parquet-open starts its helpers inside the measured time; the others were already loaded.

<!-- title: parquet-open reads whole files 1.3 to 3.8 times faster than the next best reader -->
| every value taken out | parquet-open 0.1.0 | hyparquet 1.35.3 | parquet-wasm 0.9.0 | DuckDB-Wasm 2.0.1 | DuckDB-Wasm, threads |
|---|---:|---:|---:|---:|---:|
| Wine reviews (130,000 rows, 14 columns), Snappy | 288 / 203 / 297 | 398 / 338 / 378 | 1,139 / 1,055 / 1,048 | 1,176 / 998 / 1,192 | 1,267 / 1,193 / not run |
| Wine reviews (130,000 rows, 14 columns), ZSTD | 363 / 171 / 276 | 921 / 732 / 781 | 1,060 / 941 / 1,292 | 1,132 / 1,053 / 1,181 | 1,068 / 1,024 / not run |
| Airports (86,585 rows, 19 columns), Snappy | 84 / 71 / 100 | 309 / 166 / 294 | 710 / 548 / 563 | 674 / 576 / 756 | 712 / 604 / not run |
| Airports (86,585 rows, 19 columns), ZSTD | 71 / 89 / 100 | 335 / 239 / 345 | 578 / 580 / 669 | 688 / 681 / 717 | 601 / 774 / not run |
| Exoplanets (10,000 rows, 356 columns), Snappy | 90 / 97 / 143 | 267 / 228 / 256 | 860 / 781 / 766 | 805 / 969 / 995 | 825 / 929 / not run |
| NYC collisions (150,000 rows, 29 columns), ZSTD | 203 / 111 / 167 | 640 / 483 / 511 | 1,379 / 1,232 / 1,483 | 1,392 / 1,310 / 1,849 | 1,458 / 1,538 / not run |

<!-- title: Picking columns, it is 1.6 to 3.1 times faster than parquet-wasm -->
| columns on the page | parquet-open 0.1.0 | parquet-wasm 0.9.0 | DuckDB-Wasm 2.0.1 | DuckDB-Wasm, threads |
|---|---:|---:|---:|---:|
| Wine reviews (130,000 rows, 14 columns), Snappy | 142 / 147 / 152 | 239 / 314 / 228 | 344 / 352 / 435 | 368 / 399 / not run |
| Wine reviews (130,000 rows, 14 columns), ZSTD | 141 / 120 / 160 | 321 / 306 / 300 | 302 / 341 / 403 | 322 / 467 / not run |
| Airports (86,585 rows, 19 columns), Snappy | 58 / 51 / 64 | 86 / 103 / 95 | 129 / 153 / 211 | 150 / 154 / not run |
| Airports (86,585 rows, 19 columns), ZSTD | 45 / 50 / 67 | 82 / 138 / 130 | 126 / 189 / 227 | 139 / 182 / not run |
| Exoplanets (10,000 rows, 356 columns), Snappy | 72 / 67 / 106 | 138 / 207 / 167 | 246 / 308 / 378 | 311 / 360 / not run |
| NYC collisions (150,000 rows, 29 columns), ZSTD | 75 / 69 / 98 | 179 / 234 / 232 | 284 / 427 / 375 | 302 / 418 / not run |

hyparquet was not measured picking columns, so the second chart leaves it out.

With every value taken out, going by the middle browser, that is 1.3 to 3.8 times faster than the fastest of the others (hyparquet in all cases); with the columns only on the page, where text is not yet strings, 1.6 to 3.1 times faster. The closest case is wine reviews with Snappy in WebKitGTK. hyparquet, parquet-wasm and the plain DuckDB build use one processor core. DuckDB's threads build does not start in WebKitGTK, and its plain build could not read a picked file there, so it was given the bytes.

On a tiny file (8 rows) all but DuckDB are about level: parquet-open 2.9 / 2.1 / 4.6 ms, parquet-wasm 2.6 / 2.7 / 5.2, hyparquet 4.3 / 3.5 / 4.8, DuckDB-Wasm 10.2 / 7.7 / 14.4 (middle of 9). parquet-wasm is a third of a millisecond sooner in Chromium.

What the others do that this does not: SQL and filters (DuckDB-Wasm), writing (DuckDB-Wasm, parquet-wasm), and BROTLI pages in every browser (all three).

## Limits
- A helper that cannot start (Chromium allows 124 WebAssembly memories in a tab) no longer matters to the answer: the work goes on without it (since 0.1.1).
- Reading only.
- ZSTD needs WebAssembly. BROTLI is read only where the browser itself can unpack it; of the three test browsers, only Firefox can. LZO and encrypted files are refused with a plain message.
- Timestamps come as milliseconds with a fraction, good to about a microsecond; `exact` has every nanosecond where the file keeps them.
- Damage is only certain to be noticed where the pages carry checksums (many writers leave them out). Without them a damaged or cut-off file ends in a plain-words error in nearly all cases, but a changed byte inside a number can go unseen.
- A page with a strict policy needs `'wasm-unsafe-eval'` in `script-src` and `worker-src blob:`. Without them it still works, in plain JavaScript on the page.

## Prior art and credits
- The [Apache Parquet format](https://github.com/apache/parquet-format) and its [test files](https://github.com/apache/parquet-testing); [Snappy](https://github.com/google/snappy/blob/main/format_description.txt) and [LZ4](https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md) format notes (own code).
- [Zstandard](https://github.com/facebook/zstd) 1.6.0 and [libdeflate](https://github.com/ebiggers/libdeflate) 1.25 unpack ZSTD and GZIP pages; licenses in `NOTICE.txt`.
- Checked against [Apache Arrow](https://github.com/apache/arrow) for Python (pyarrow).
- The first version of this reader was made for the LFCP Workbench, by the same maintainers.

## For AI agents
Copy `parquet-open.js` and `NOTICE.txt`, call `open` then `read`. Ask only for the columns you need. Do not build row objects with `toRows()` for big tables; use the columns. Check `inexact` before using whole numbers as ids.
