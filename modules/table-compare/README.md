# table-compare

**Version 0.2.0 · API 0**

**Tested in:** Chromium 156.0.8078.79, Firefox 158.0, WebKitGTK 2.54.5: 306 of 306 checks each; Node 522 of 522

## What it is and how it works

Compares two versions of a table file (CSV, TSV or other plain text, also as `.gz`) and tells which rows were added, removed or changed, and which cells. It runs in the page. One file, no dependencies.

- Up to four background helpers read both files in pieces and turn every row into a short fingerprint. Rows with equal fingerprints are the same; only the few that are left get looked at closely. A 19 KB WebAssembly part does the reading.
- It finds the ID column by itself and pairs changed rows by it. You can also name one.
- Without an ID column, changed rows are paired with their closest look-alikes. If most rows changed, it works out which columns changed and matches rows by all the others.
- Moved columns, quotes, and numbers written another way (`5.50` and `5.5`) do not count as changes. Rows of that last kind are counted in `spelled`.

## Why it exists

People get the same list again every month and want to know what is different. Comparing the text line by line breaks when rows or columns move, and loading both files into a database engine costs tens of megabytes and still only says which rows differ, not which cells.

**Where it helps**

- "What changed since last time?" on price lists, rosters, exports and open data.
- Checking that a change to a program did not change its output table.
- Reviewing a file before it replaces an older one.

**Not for:** Excel, Parquet or JSON files, `.zip` files, or merging two people's edits.

## Try it and test it
**Try it:** `demo.html` (pick two files or press a sample button). **Test it:** `node modules/table-compare/test/run.js` (522 checks, 500 of them random awkward tables against a separate slow checker), and `node tests/table-compare-browser.js firefox` in a real browser.

## Use
```js
TableCompare.warm();                                   // optional, when the person opens your compare panel
const c = TableCompare.open(oldFile, newFile);         // picked Files, Blobs, bytes or text
const r = await c.done;                                // r.changed, r.added, r.removed, r.same
const rows = await c.page('changed', 0, 50);           // the first 50 changed rows
rows[0];                                               // { rowA: 31, rowB: 31, a: ['6551', '105'], b: ['6551', '93'], diff: [1] }
c.close();                                             // lets both files go
```

## API
| call | what it does |
|---|---|
| `open(old, new, options)` | starts a compare: `{ done, result, page(), close() }` |
| `done` | a promise of the result, see below |
| `page(kind, from, n)` | up to `n` rows (50 by default) from place `from`, for `'changed'`, `'added'` or `'removed'`. Row numbers `rowA` (old) and `rowB` (new) start at 1 after the header. `a` and `b` are the cells as text, in the old file's column order, then columns only the new file has. `diff` lists the places of changed cells |
| `close()` | ends the compare and lets the files go. Always call it |
| `warm()`, `closeHelpers()` | start the helpers early, or let idle ones go |

| option | default | meaning |
|---|---|---|
| `key` | found by itself | the ID column as `['id']`, or several together; `false` for none |
| `delim` | found by itself | the delimiter |
| `loose` | `false` | since 0.2.0: `true` counts other ways of writing a value as the same: capitals, spaces at the ends or doubled, `$1,234.50` and `1234.5`, `1/2/2024` (month first) and `2024-01-02`, with or without a time. Such rows are counted in `spelled` |
| `helpers` | one per core, at most 4 | how many background helpers |
| `onStep` | | called while it works, with `{ part, done, total }` |
| `onCells` | | with over 20,000 changed rows, cells are still being counted when `done` arrives; this gets the full result |

| in the result | meaning |
|---|---|
| `rows` | rows in the old and the new file |
| `same`, `changed`, `added`, `removed` | row counts |
| `spelled` | rows that are the same but write a number another way (with `loose`: any value) |
| `how` | how changed rows were paired: `'id'`, `'close'` (look-alikes), `'alike'` (all columns but those in `unlike`), `'too many'` (over 60,000 rows differ and no ID, so they stay added and removed) or `'none'` |
| `id` | the ID column used, or `null` |
| `names`, `colCount` | the old file's columns, and changed cells in each |
| `gone`, `fresh`, `moved` | columns only in the old file, only in the new one, and whether the order changed |

## How it compares

Time from the call to the answer, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). "First" is the first compare after the page loads, with the helpers started inside the measured time and without `warm()`; "next" is a second compare on the same page. Middle of 3 page loads, one browser at a time on a 4-core cloud machine, 2026.12.23. DuckDB-Wasm is 1.33.1-dev136.0 (DuckDB 2.0.1) with the fastest query we found: hash every line, or every row when columns moved, and count. Its engine was already loaded and started. DuckDB only says which rows differ; table-compare also pairs the changed rows and marks the changed cells.

<!-- title: table-compare's first compare is 1.4 to 3.3 times as fast as DuckDB-Wasm -->
<!-- chart: libs=cols use=1,3 us=table-compare unit=ms -->
<!-- chart: libs=cols use=2,4 us=table-compare unit=ms title=The_next_compare_is_faster_still -->
| two files | table-compare, first | table-compare, next | DuckDB-Wasm, first | DuckDB-Wasm, next |
|---|---:|---:|---:|---:|
| Airports, 86,585 rows (2 x 13 MB) | 215 / 154 / 334 | 104 / 104 / 142 | 302 / 148 / 364 | 117 / 118 / 183 |
| Wine reviews, 129,971 rows (2 x 53 MB) | 281 / 287 / 422 | 177 / 227 / 233 | 614 / 489 / 658 | 276 / 400 / 407 |
| Crash reports, 418,812 rows (2 x 41 MB) | 405 / 308 / 489 | 216 / 248 / 269 | 1,090 / 879 / 1,244 | 593 / 729 / 936 |
| Taxi trips, 1.5 million rows (2 x 163 MB) | 616 / 728 / 969 | 454 / 619 / 580 | 1,446 / 1,450 / 2,615 | 920 / 1,278 / 2,244 |
| The same, columns in another order | 1,054 / 889 / 1,171 | 677 / 838 / 810 | 3,109 / 3,516 / 6,066 | 2,543 / 2,880 / 5,508 |
| The same, about half the rows changed | 971 / 976 / 1,299 | 894 / 941 / 1,205 | 1,402 / 1,551 / 2,578 | 982 / 1,601 / 2,254 |

table-compare is sooner than DuckDB-Wasm in 35 of these 36 races: up to 5.2 times as fast the first time and 1.1 to 6.8 times the next time. The smallest leads are on airports, and in Chromium when about half of all rows changed (894 against 982 ms on the next compare).

**Where it is level:** airports, the first time in Firefox (154 against DuckDB's 148 ms). In WebKit, DuckDB runs its build without threads.

Against [daff](https://github.com/paulfitz/daff) 1.4.2 on the airports pair, with `id` as its key and splitting the text into cells included: daff 1,225 / 1,703 / 2,196 ms the first time and 1,124 / 1,371 / 1,914 the next. That is 5.7 to 11.1 times and 10.8 to 13.5 times as long. Both found the same 1,000 changed, 500 added and 500 removed rows.

What the others do that this does not: DuckDB answers any question in SQL and reads many more formats. daff can also merge two sets of edits and apply differences to a table.

## Limits
- Without an ID column, a changed row can get the wrong partner when rows are very similar. On wine reviews with many near-copies about 7% of the pairs were wrong. Name an ID column when you can.
- Both files need a header row and at least one column name in common.
- Rows are matched by fingerprints of 88 bits, not letter by letter. Two different rows with equal fingerprints are possible in theory and were never seen in the tests.
- A `.gz` file is unpacked whole before it is compared. UTF-16 text is refused.
- It needs WebAssembly and helpers: there is no plain JavaScript stand-in. A page with a strict policy needs `'wasm-unsafe-eval'` in `script-src` and `worker-src blob:`.
- Two files of 1.33 GB each (24 million rows together) worked in Chromium and Firefox with an earlier build, at 1.7 to 1.9 GB of browser memory. That size was not tried in WebKitGTK.

## Prior art and credits
- [daff](https://github.com/paulfitz/daff) by Paul Fitzpatrick, the best-known table compare for JavaScript, and its [notes on showing differences](http://paulfitz.github.io/daff-doc/spec.html). No code was taken from it.
- First made for the LFCP Workbench, by the same maintainers.

## For AI agents
Copy `table-compare.js`, call `open`, await `done`, read rows with `page`, then `close()`. Check `how` before you say a row "changed": with `'close'` the partner is a guess. Do not page through every row on the page thread when `changed` is in the hundreds of thousands.
