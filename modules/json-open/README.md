# json-open

**Version 0.1.6 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Reads JSON rows (JSON lines, or a list of objects) straight into typed columns, in the page. One file, no dependencies.

- Number columns come out as `Float64Array`, text as strings, true/false as booleans.
- An object inside a row is flattened: `{"place":{"lat":38}}` becomes the column `place.lat`. A list inside a row stays as its JSON text.
- A 14 KB WebAssembly reader goes through the bytes once and writes columns. No object is ever made for a row, which is what makes `JSON.parse` slow and hungry on big files.
- Files over 2 MB are split between background helpers, and each one reads its next part of the file while it works on the current one. Plain JavaScript gives the same answers where WebAssembly is off.

## Why it exists

`JSON.parse` needs the whole file as one string, builds an object for every row, and then you still have to turn the rows into columns for a chart or a table. Loading a database engine for it costs tens of megabytes. This goes from the file to columns in one step.

**Where it helps**

- Letting people drop a `.json`, `.ndjson` or `.jsonl` file (also as `.gz`) on a chart, a table or an import page.
- Logs, API exports and health records in JSON lines, where each row can have other keys.
- Files too big to be one JavaScript string.

**Not for:** JSON settings, trees or single documents: `JSON.parse` is right for those. It reads rows only.

## Try it and test it
**Try it:** `demo.html` (drop a file or press a sample button). **Test it:** `node modules/json-open/test/run.js` (485 checks against `JSON.parse`, 3,000 damaged files among them), and `node tests/json-open-browser.js firefox` in a real browser.

## Use
```js
var t = await JsonOpen.open(file);                 // a picked File, a Blob, bytes or text
t.names;                                           // ['id', 'place.lat', 'place.lon', 'tags']
t.columns[1].values;                               // a Float64Array, or an array of strings
await JsonOpen.open(file, { rows: 'result.items' });   // where the list is, when it sits deeper inside an object
```

## API
| call | what it does |
|---|---|
| `open(input, options)` | the table: `{ names, count, workers, from, columns: [{ name, type, values, get(row) }], toRows() }` |
| `warm(n)`, `closeHelpers()` | start the helpers early, or let them go at once |

| option | default | meaning |
|---|---|---|
| `rows` | found by itself | the way to the list inside a bigger object, as `'a.b'` or `['a', 'b']`; without it the first list of objects at the top level is taken and named in `from` |
| `workers` | one per real core but one (but two in Safari and other WebKit browsers), at most 8, fewer on low memory | `1` reads on the page |
| `minBytes` | 2 MB | smaller files are read on the page |
| `idleMs` | 5000 | how long unused helpers stay |
| `plain` | false | skip WebAssembly |

A column's `type` is `'number'` (empty cells are `NaN` in `values` and `null` from `get`), `'text'`, `'boolean'`, `'json'` (a list, as its JSON text) or `'mixed'` (each value as it is). A missing key and a `null` both read as empty. `inexact: true` marks a number column with whole numbers beyond 2^53, which JavaScript rounds. Columns come in the order their keys are first seen; a key that shows up late in the file is still found.

## How it compares

Time to read a whole file, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). Middle of 5 runs, taking turns, one browser at a time on a 4-core cloud machine, 2026.12.23. DuckDB-Wasm is 1.33.1-dev136.0, the newest on npm that day, and each figure is the faster of its two builds. json-open starts its helpers inside the measured time; DuckDB was already loaded, which is a download of about 34 MB.

<!-- title: json-open reads whole files 1.4 to 4.1 times faster than the next best way -->
<!-- chart: libs=cols use=1,2,3,4 unit=ms -->
| file | json-open 0.1.0 | JSON.parse, then columns | DuckDB-Wasm, into its own table | DuckDB-Wasm, to columns |
|---|---:|---:|---:|---:|
| Airports, JSON lines (35 MB) | 153 / 126 / 200 | 282 / 385 / 514 | 385 / 490 / 631 | 861 / 800 / 1,069 |
| Airports, indented list (46 MB) | 156 / 138 / 183 | 304 / 308 / 475 | 543 / 607 / 737 | 997 / 917 / 1,188 |
| Airports, JSON lines .gz (5 MB) | 320 / 246 / 432 | 347 / 431 / 613 | 645 / 699 / 927 | 1,147 / 966 / 1,341 |
| Weather, 249,566 rows (32 MB) | 117 / 123 / 188 | 253 / 291 / 299 | 323 / 386 / 376 | 662 / 725 / 840 |
| Wine reviews, 129,971 rows (77 MB) | 298 / 284 / 297 | 609 / 734 / 798 | 432 / 577 / 735 | 1,311 / 1,011 / 1,341 |
| Exoplanets, 356 columns (87 MB) | 327 / 282 / 300 | 1,233 / 1,021 / 1,228 | 2,651 / 3,036 / 3,677 | 3,236 / 3,611 / 4,434 |
| Health records, nested (51 MB) | 193 / 174 / 206 | 463 / 760 / 498 | 619 / 682 / 995 | 838 / 989 / 1,114 |

That is 1.1 to 4.4 times faster than `JSON.parse` followed by a loop that fills the same columns, 1.4 to 12 times faster than DuckDB-Wasm loading the file into its own table, and 3.1 to 15 times faster when DuckDB has to hand the columns over to JavaScript. The narrowest win was the `.gz` file in Chromium (320 against 347 ms); newer versions read that one quicker, see below. On the health records DuckDB keeps inner objects as objects while json-open flattens them, so that row is not quite the same job. Every cell of these files, and of two more health record files, was compared with `JSON.parse` in all three browsers.

**Zipped files since 0.1.2.** One helper unpacks a `.gz` file and cuts it between rows while the other helpers read the pieces. Middle of 7 runs (14 for 0.1.1), ms, same machine and browsers:

<!-- title: Zipped files read 1.8 to 3.3 times faster than with JSON.parse -->
<!-- chart: libs=cols use=1,3 unit=ms -->
| file, as .gz | json-open 0.1.2 | json-open 0.1.1 | JSON.parse, then columns |
|---|---:|---:|---:|
| Airports, JSON lines (35 MB unpacked) | 131 / 136 / 190 | 222 / 239 / 271 | 367 / 403 / 533 |
| Airports, indented list (46 MB) | 133 / 126 / 174 | 243 / 210 / 259 | not run |
| Weather (32 MB) | 111 / 131 / 148 | 193 / 215 / 173 | 237 / 329 / 238 |
| Wine reviews (77 MB) | 406 / 445 / 417 | 503 / 607 / 555 | 690 / 902 / 934 |
| Exoplanets, 356 columns (87 MB) | 374 / 365 / 360 | 519 / 578 / 479 | 1,195 / 1,188 / 1,158 |
| Health records, nested (51 MB) | 191 / 237 / 213 | 240 / 295 / 290 | 495 / 787 / 484 |

Files that are not zipped read the same way as in 0.1.1.

What the others do that this does not: `JSON.parse` reads any JSON, not only rows. DuckDB reads dates as dates, keeps whole numbers beyond 2^53 exact, and runs SQL.

## Limits
- A helper that cannot start (Chromium allows 124 WebAssembly memories in a tab) no longer matters to the answer: the work goes on without it (since 0.1.3).
- Rows only: each row has to be an object. A list of lists or of plain numbers is refused with a plain-words error.
- Dates stay text, as they are in JSON.
- A list inside a row is not taken apart; it comes as its JSON text.
- A `.gz` file is unpacked by one helper, so more than a few helpers do not make it quicker. Up to 32 MB of unpacked text can be on its way between helpers. Text in UTF-16, or rows the module cannot find a cut between, is read by one helper. A file made of several packed parts is refused with a clear error; [zip-open](../zip-open/README.md) reads those.
- Two keys that give the same dotted name (`{"a.b":1,"a":{"b":2}}`) become `a.b` and `a.b_2`.
- JSON files carry no checksums, so damage is not always noticed. Broken JSON ends in a plain-words error, but a changed letter or digit that still reads as JSON goes unseen, and so does a file of one row per line that was cut off between two lines: its last rows are simply missing. A `.gz` file has a checksum, so damage or a cut inside it is caught.
- A page with a strict policy needs `'wasm-unsafe-eval'` in `script-src` and `worker-src blob:`. Without them it still works, in plain JavaScript on the page.

## Prior art and credits
- The JSON format: [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259). JSON lines: [jsonlines.org](https://jsonlines.org/).
- The first version of this reader was made for the LFCP Workbench, by the same maintainers.

## For AI agents
Copy `json-open.js`, call `open`, use `columns`. Do not call `toRows()` for big files; that builds the objects this module avoids. `type` can be `'mixed'`: test it before doing arithmetic. Pass `rows` when an object holds more than one list.
