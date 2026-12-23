# table-compare

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Compares two versions of a table file (CSV, TSV or other plain text, also as `.gz`) and tells which rows were added, removed or changed, and which cells. It runs in the page. One file, no dependencies.

- Up to four background helpers read both files in pieces and turn every row into a short fingerprint. Rows with equal fingerprints are the same; only the few that are left get looked at closely. An 11 KB WebAssembly part does the reading.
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
**Try it:** `demo.html` (pick two files or press a sample button). **Test it:** `node modules/table-compare/test/run.js` (321 checks, 300 of them random awkward tables against a separate slow checker), and `node tests/table-compare-browser.js firefox` in a real browser.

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
| `helpers` | one per core, at most 4 | how many background helpers |
| `onStep` | | called while it works, with `{ part, done, total }` |
| `onCells` | | with over 20,000 changed rows, cells are still being counted when `done` arrives; this gets the full result |

| in the result | meaning |
|---|---|
| `rows` | rows in the old and the new file |
| `same`, `changed`, `added`, `removed` | row counts |
| `spelled` | rows that are the same but write a number another way |
| `how` | how changed rows were paired: `'id'`, `'close'` (look-alikes), `'alike'` (all columns but those in `unlike`), `'too many'` (over 60,000 rows differ and no ID, so they stay added and removed) or `'none'` |
| `id` | the ID column used, or `null` |
| `names`, `colCount` | the old file's columns, and changed cells in each |
| `gone`, `fresh`, `moved` | columns only in the old file, only in the new one, and whether the order changed |

## How it compares

Time from the call to the answer, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). "First" is the first compare after the page loads, with the helpers started inside the measured time and without `warm()`; "next" is a second compare on the same page. Middle of 3 page loads, one browser at a time on a 4-core cloud machine, 2026.12.23. DuckDB-Wasm is 1.33.1-dev136.0 (DuckDB 2.0.1) with the fastest query we found: hash every line, or every row when columns moved, and count. Its engine was already loaded and started. DuckDB only says which rows differ; table-compare also pairs the changed rows and marks the changed cells.

| two files | table-compare, first | table-compare, next | DuckDB-Wasm, first | DuckDB-Wasm, next |
|---|---:|---:|---:|---:|
| Airports, 86,585 rows (2 x 13 MB) | 170 / 135 / 255 | 88 / 85 / 124 | 273 / 124 / 298 | 91 / 99 / 167 |
| Wine reviews, 129,971 rows (2 x 53 MB) | 232 / 207 / 351 | 139 / 174 / 182 | 467 / 416 / 526 | 217 / 298 / 329 |
| Crash reports, 418,812 rows (2 x 41 MB) | 273 / 254 / 415 | 151 / 204 / 213 | 771 / 716 / 1,114 | 468 / 603 / 831 |
| Taxi trips, 1.5 million rows (2 x 163 MB) | 465 / 578 / 817 | 370 / 523 / 475 | 1,055 / 1,172 / 1,982 | 714 / 1,008 / 1,752 |
| The same, columns in another order | 730 / 766 / 991 | 534 / 754 / 695 | 2,292 / 2,574 / 5,004 | 1,822 / 2,572 / 4,694 |
| The same, about half the rows changed | 1,290 / 1,337 / 1,641 | 1,258 / 1,311 / 1,670 | 1,164 / 1,354 / 2,121 | 811 / 1,117 / 1,939 |

On four of the six pairs table-compare is 1.5 to 5.1 times faster than DuckDB-Wasm the first time and 1.6 to 6.8 times faster the next time.

**Where it is level or slower:** airports are about level, and DuckDB is a little sooner there the first time in Firefox (124 against 135 ms). When about half of all rows changed, DuckDB answers its smaller question sooner in Chromium both times (811 against 1,258 ms on the next compare) and in Firefox on the next compare (1,117 against 1,311 ms). In WebKit, DuckDB runs its build without threads.

Against [daff](https://github.com/paulfitz/daff) 1.4.2 on the airports pair, with `id` as its key and splitting the text into cells included: daff 985 / 1,304 / 1,786 ms the first time and 834 / 1,246 / 1,665 the next. That is 5.8 to 9.7 times and 9.5 to 15 times as long. Both found the same 1,000 changed, 500 added and 500 removed rows.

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
