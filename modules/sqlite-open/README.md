# sqlite-open

**Version 0.1.5 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Reads the tables of an SQLite database file into columns, in the page, without the SQLite engine. One file, no dependencies.

- Number columns come out as `Float64Array`, text as strings, blobs as `Uint8Array`.
- The pages of a table are read straight from the file by a 5 KB WebAssembly decoder; plain JavaScript gives the same answers where WebAssembly is off.
- Tables over 2 MB are split between background helpers.
- Only the parts of the file a table needs are read, so a picked file never has to fit in memory whole.

## Why it exists

The usual way to open a database in a page is to load all of SQLite (about 650 to 850 KB of WebAssembly), copy the whole file into its memory and pull rows out one by one. When all you want is the tables, that is slow and heavy. This reads the file format directly.

**Where it helps**

- Letting people drop a `.sqlite` or `.db` file on a chart, a table or an import page.
- Moving whole tables into typed arrays, CSV or another format.
- Showing which tables point at which.

**Not for:** SQL, joins, filters on an index, or writing. Use sql.js or the official SQLite build for those.

## Try it and test it
**Try it:** `demo.html` (drop a database or press the sample button). **Test it:** `node modules/sqlite-open/test/run.js` (182 checks; needs python3, whose own sqlite3 gives the expected answers), and `node tests/sqlite-open-browser.js firefox` for the same tables in a real browser.

## Use
```js
var db = await SqliteOpen.open(file);              // a picked File, a Blob or bytes
db.tables;                                         // [{ name, columns, types, key, links, withoutRowid, computed, sql }]
var t = await db.read('orders');                   // { name, names, count, workers, columns: [{ name, type, declared, values, get(row) }], toRows() }
t.columns[1].values;                               // a Float64Array, or an array of strings
```

## API
| call | what it does |
|---|---|
| `open(input, options)` | reads the list of tables; the options become the defaults of every `read` |
| `db.read(table, options)` | one table, by name (any case) or by its place in `db.tables` |
| `db.guessLinks()` | likely links for tables that declare none, from column names alone (`customer_id` and a `customers` table); each is marked `guess: true` |
| `sniff(input)` | `'sqlite'`, or the name of a kind of file people mix up with it (`'zip file'`, `'Parquet file'`, `'DuckDB database'`), or `''` |
| `warm(n)`, `closeHelpers()` | start the helpers early, or let them go at once |

| option | default | meaning |
|---|---|---|
| `columns` | all | names, numbers or a yes/no function `(name, number)`; the answer keeps the table's order |
| `limit` | none | only the first rows |
| `workers` | one per real core but one (but two in Safari and other WebKit browsers), at most 8, fewer on low memory | `1` reads on the page |
| `minBytes` | 2 MB | smaller tables are read on the page |
| `idleMs` | 5000 | how long unused helpers stay |
| `plain` | false | skip WebAssembly |

A column's `type` is `'number'` (empty cells are `NaN` in `values` and `null` from `get`), `'text'`, `'blob'` or `'mixed'` (SQLite lets one column hold several kinds; each value then comes as it is). `inexact: true` marks a number column with whole numbers beyond 2^53, which JavaScript rounds. `db.views` names the views, which are not run.

## How it compares

Time to read whole tables into columns with every value taken out, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). Middle of 5 runs (3 for all four SEC tables), one browser at a time on a 4-core cloud machine, 2026.12.23. All three gave the same values. sqlite-open starts its helpers inside the measured time; the other two were already loaded, which itself takes 13 to 108 ms once per page.

<!-- title: sqlite-open reads tables 2.4 to 32 times faster than the next best SQLite reader -->
<!-- chart: libs=cols use=1,2,3 unit=ms -->
| job | sqlite-open 0.1.0 | sql.js 1.17.0 | Official SQLite 3.55.0 |
|---|---:|---:|---:|
| Chinook sample (11 tables, 15,607 rows) | 4 / 5 / 9 | 12 / 12 / 14 | 46 / 56 / 73 |
| SEC companies (6,169 rows of a 247 MB file) | 8 / 9 / 11 | 285 / 527 / 269 | 300 / 499 / 283 |
| Airports (86,585 rows) | 70 / 70 / 106 | 391 / 370 / 306 | 838 / 1,014 / 1,136 |
| SEC numbers (1 million rows) | 677 / 604 / 602 | 2,108 / 2,102 / 2,210 | 5,309 / 5,548 / 6,656 |
| All 4 SEC tables | 1,302 / 945 / 1,014 | 3,716 / 2,933 / 4,264 | 9,302 / 9,477 / 11,824 |

Against sql.js that is 2.4 to 5.6 times faster on whole tables in all but one case (1.6 times on the small Chinook file in WebKitGTK), and 24 to 59 times faster when one small table is taken from a big file, because the rest of the file is not read. Against the official build it is 7 to 55 times faster; that build hands values over one call at a time.

<!-- readme-only -->
**Read ahead since 0.1.1.** Each helper reads its next part of the file while it works on the current one. Middle of 7 runs (airports 12), ms, same machine and browsers:

| job | sqlite-open 0.1.1 | sqlite-open 0.1.0 |
|---|---:|---:|
| SEC numbers (1 million rows) | 757 / 601 / 528 | 819 / 651 / 583 |
| SEC presentation (500,000 rows) | 372 / 282 / 276 | 426 / 299 / 304 |
| Airports (86,585 rows) | 89 / 83 / 102 | 87 / 79 / 105 |
<!-- /readme-only -->

Airports is level: a second pair of runs gave 89 / 82 / 104 against 88 / 81 / 110.

What the others do that this does not: SQL, views, indexes, writing, and files with an unmerged `-wal` part.

## Limits
- A helper that cannot start (Chromium allows 124 WebAssembly memories in a tab) no longer matters to the answer: the work goes on without it (since 0.1.2).
- Reading only, one whole table (or its first rows) at a time.
- **Newer rows in a `-wal` file are not seen.** A database in WAL mode may keep its latest changes in a second file beside it. `db.wal` is `true` for such a database; closing the program that uses it normally merges them.
- Encrypted databases, virtual tables (full-text search, R-tree) and views are not read.
- Columns computed on the fly (`VIRTUAL`) are not stored in the file; they are named in `table.computed` and left out. A default that is not a plain constant gives `null` and `unknownDefault: true` on the column.
- Text with broken bytes comes out with the replacement character, as a browser would show it.
- SQLite files carry no checksums, so damage is not always noticed. A cut-off file or a broken page ends in a plain-words error where the reader can see it, but a changed byte inside a value can go unseen: of 1,000 test files damaged on purpose, 309 opened with changed answers. Keep a good copy of data that matters.
- A page with a strict policy needs `'wasm-unsafe-eval'` in `script-src` and `worker-src blob:`. Without them it still works, in plain JavaScript on the page.

## Prior art and credits
- The [SQLite file format](https://www.sqlite.org/fileformat2.html) document (SQLite is in the public domain). No SQLite code is used.
- The first version of this reader was made for the LFCP Workbench, by the same maintainers.

## For AI agents
Copy `sqlite-open.js`, call `open` then `read`. Do not build row objects with `toRows()` for big tables; use the columns. Check `db.wal` and tell the user when it is true. `type` can be `'mixed'`: test it before doing arithmetic.
