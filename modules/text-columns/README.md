# text-columns

**Version 0.12.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

Part of [JS-modules](../../README.md). MIT License, Copyright (c) 2026 LFC Foundry.

## What it is and how it works

Reads CSV or TSV text straight into typed columns. Decimal columns come out as `Float64Array`, the rest as arrays of strings.

- The field scan runs in WebAssembly with SIMD, 16 bytes at a time, with a JavaScript fallback.
- Numbers are parsed from the bytes, with no string made per cell.
- Row objects are built only if you ask; large files can be read in parallel.

## Why it exists

Usual parsers build a string for every cell and an object for every row, which costs time and memory on big tables. Pages that import a table usually want columns for charts or for [lfc-pack](../lfc-pack/README.md). On real 8 MB files (retail, SEC and SBA tables) in the three test browsers it is 0.94 to 4.9 times as fast as Papa Parse with typed rows: SEC numbers 1.8 to 4.9 times, retail 1.0 to 1.9 times, and the 116-column SBA text file 1.2 to 1.5 times, except in Firefox where Papa Parse is 6% faster.

On real files (8 MB slices of public CSV and TSV files, Papa Parse given the decoded text with `header` and `dynamicTyping`), 0.8.0 is 2.1 to 5.8 times faster than Papa Parse in all three test browsers, including wide text files and files with accents, where 0.7.1 was barely ahead or behind. Text that is not plain ASCII is now decoded once and cut into substrings, instead of one decoder call per field.

**Where it helps**

- Importing large CSV exports into a page.
- Feeding columns to charts and number crunching.
- Converting tables into LFC-pack files.

**Not for:** inputs over about 1.4 GB, or guessing column types by itself (dates and booleans are opt-in).

## Use
```js
var t = TextColumns.parse(bytesOrString);   // comma-separated with a header row; { delimiter: '\t', header: false } for TSV, or no header (columns are then c1, c2, ...)
t.names;               // ['id', 'price', 'city']
t.count;               // number of data rows
t.columns[0].values;   // Float64Array for a number column, array of strings otherwise
t.columns[0].type;     // 'number' or 'text'
t.toRows();            // [{ id: 1, price: 2.5, city: 'Oslo' }, ...]
```
Copy `text-columns.js` next to your page (`<script src="text-columns.js"></script>` sets `TextColumns`) or `require` it in Node. Pass bytes when you have them (a fetch result, a file): a string is encoded first.

## Big files: read in parallel (since 0.2.0)
```js
TextColumns.warm(4);                                                   // optional: start the helpers early
var t = await TextColumns.parseParallel(bytes, { workers: 4 });        // same table as parse(); t.workers says how many helpers read it (0 = read directly)
var t = await TextColumns.parseParallel(input.files[0]);              // since 0.6.0: a picked File (or any Blob); each helper reads its own piece of the file
```
The file is cut at line ends outside quotes, each Web Worker reads a piece with this same code, and the columns are joined. Files under 4 MB (`minBytes`), any error, or no Workers: it reads the file directly, so answers and error messages are the same. Number columns gain most; text columns are bound by making strings on the main thread. Measured with helpers already started, 4 helpers against one thread (ms, lower is better; Firefox 158 / Chromium 155 / WebKitGTK 2.52.6): numbers 152 MB 1,089 / 850 / 524 against 3,032 / 1,524 / 2,821; numbers 45 MB 213 / 196 / 172 against 518 / 322 / 332; text-heavy 61 MB 1,258 / 870 / 736 against 1,622 / 830 / 1,126 (Chromium loses). Since 0.12.0 the helpers read every file of 4 MB or more, also the first one on a page (it was 14 MB, 32 MB in WebKit), so the page does not stop for it: on 5 to 13 MB of two real tables the longest stop went from 52 to 203 ms down to 8 to 20 ms in the three test browsers. The first file under about 12 MB is ready 14 to 52 ms later in most cases, because the helpers have to start; for the earliest finish instead, pass `minBytes: 14000000`, or call `warm()` ahead. Very big files need a lot of memory: 634 MB took 4 to 5 GB in the three test browsers, and a 2.2 GB file with two columns asked for took over 10 GB in Chromium and Firefox and closed the page in WebKitGTK. With helpers running, 4 to 16 MB files take 0.58 to 0.92x the time in Firefox 158 and WebKitGTK 2.52.6 and 0.62 to 0.87x in Chromium 153 (one 7.8 MB mixed file 1.23x); container, 4 cores.

Since 0.7.0, `parseParallel(input, { onPiece(piece) })` hands each piece over as soon as its helper answers: `piece` is `{ index, count, names, columns: [{ type, values }] }` (`names` only for piece 0; number columns are `Float64Array`s, text values are built when first read, so read them inside the call). It is a first guess for a first picture: the returned table settles columns that are numbers in one piece and text in another, and `{ reset: true }` means the file is being read again, so drop what you were given. Each helper copies its number columns for the page for this, so the whole read takes about 0 to 10% longer than without `onPiece` (Chromium 156 about the same, Firefox 158 +10%, WebKitGTK 2.52.6 +1%, 15 MB); without it nothing changes.

Since 0.5.2, a piece with non-ASCII text (accents, emoji) is decoded once inside its helper, which sends the piece's text as one string plus where each field sits in it; the page only cuts substrings instead of decoding every field. Plain-ASCII files are unchanged. `tests/text-columns-utf16-browser.js` checks the same answers as `parse()` in 56 cases (accents, emoji, quotes, CRLF, `columns`, `lazy`, a column that is numbers in one piece and text in another, a piece that is not valid UTF-8).

Since 0.6.0, `parseParallel` also takes a File or Blob, such as one picked with `<input type=file>`. Each helper reads its own piece straight from the file (`blob.slice`), so the page never reads or holds the whole file (about half the memory) and nothing is copied to the helpers; a file whose cuts land inside quoted fields is read again the 0.5.2 way, and a small file is read on the page as before. `tests/text-columns-file-browser.js` checks the same answers as `parse()` in 384 cases (quotes, line breaks inside quotes, an unclosed quote, a byte order mark, CRLF, no final line end, a ragged row, a 300 KB line, `columns`, `lazy`, `types`, numbers in one piece and text in another, a piece that is not valid UTF-8, 3 to 7 helpers).

Since 0.6.1, the helpers also join the number columns: the page makes each full-length column once and the columns travel through the helpers in groups (each helper copies its own rows into a different group at each turn), so the page no longer copies tens of megabytes in one block. Same answers as `parse()` in 576 cases per browser.

Since 0.6.2, the page builds the text columns in short steps of about 4 ms with a break between them, so a big text file no longer holds the page in one long block. Inputs of 8 MB or more are read in pieces of about 4 MB (cut after a line end outside quote marks), so the scanner's WebAssembly memory stays near 10 MB instead of about 3.7 times the file. Same answers: a column that is numbers in one piece and text in another is read again as text. `TextColumns.idleTrim(ms, keep)` (off by default) gives grown memory back after a quiet spell, keeping `keep` bytes ready.

Since 0.11.0, a zipped CSV (`.csv.gz`) can be handed over as it is, as a File, a Blob or bytes: `await TextColumns.parseParallel(file)`. The page looks at the first two bytes, one helper unpacks the file, and the others read the finished parts while it is still unpacking. The answer is the same as for the unpacked file. A damaged or cut-off file stops with a plain error. `parse()` still takes unpacked text only.

Since 0.10.2, when a cut of a File lands inside a quoted cell with line breaks, only the pieces beside that cut are put right and read again, in the helpers; before, the whole file was cut again on the page. In WebKit the helpers now share the page's compiled scanner, and the first big read uses two helpers fewer than there are cores (later reads use all of them); a `workers` count you give is always kept.

Since 0.10.0, a quote mark in the middle of a plain field (`12" pizza`) is read as the letter it is when the file is cut for the helpers, and a File whose cuts land inside quoted line breaks is cut again at the right places. Both kinds of file used to be read on the page in one long block. The idea of following the quote rules from each cut comes from the LFCP Workbench. Where it loses: on a 53 MB wine reviews file (mostly long text) Papa Parse 5.7.2 finishes about 10% sooner in Chromium and Firefox, though it freezes the page for about half a second.


## Only what you need: `columns` and `lazy` (since 0.3.0)
```js
var t = TextColumns.parse(bytes, { columns: ['price', 'city'] });   // names or 0-based numbers; the result holds just these, in file order
var f = TextColumns.parse(bytes, { columns: function (name, i) { return name !== 'notes'; } });   // or a yes/no function (since 0.4.0)
var u = TextColumns.parse(bytes, { lazy: true });                    // text columns cut their strings when .values is first read
u.columns[3].get(41);                                                // one cell, without cutting the whole column
```
Dates and booleans are opt-in (since 0.5.0): `{ types: { when: 'date', ok: 'boolean' } }` turns `YYYY-MM-DD` fields into milliseconds since 1970 UTC (a `Float64Array`, type `'date'`) and `true`/`false` (also `TRUE`/`FALSE`, `True`/`False`) into booleans (type `'boolean'`). One field that does not fit, or an impossible date such as 2023-02-29, leaves that column as text. Without `types`, output is exactly what it was.

A column you do not ask for is never turned into numbers or strings. A lazy text column keeps where its fields are (about 9 bytes a row) and a reference to your input bytes, so do not change those bytes until you have read what you need; the values you get are exactly what `parse` returns. Both options work in `parseParallel` too (a big file with a lazy text column returns almost at once, because no string is made by the main thread). A missing name or number throws an error that says which.

## Repeated values kept once (since 0.6.3)

A text column that repeats a few values (a city, a status) used to hold one string per row. Right after `parse()` or `parseParallel()` returns, the page now merges the repeats into one string per value, in slices of about 4 ms when it is idle, so the parse itself is not slower. Each column decides from its first 2,048 rows (at most one different value per 8 rows). The values stay exactly the same. A 16 MB file keeps 42 to 63% less memory in Chromium (29.4 to 10.9 MB with repeating columns, 25.6 to 15.0 MB with one mostly unique column). The merge takes 35 to 160 ms in Firefox and WebKitGTK, and up to about a second of idle time in Chromium. `_shareLater: false` skips it.

## Rules
- A column is a **number column** only when every field is a plain decimal of at most 15 digits, such as `-12` or `3.25`, with no leading zero (`007` stays text), no exponent (`1e5` stays text), no spaces and no empty field. Then the numbers are exactly what `Number()` gives for the same text. One field that does not fit keeps the whole column as text, so nothing is guessed.
- Quoted fields work: `"a,b"`, `"say ""hi"""`, line breaks inside quotes. `\r\n` and `\n` line ends work; blank lines are skipped; a leading byte-order mark is dropped. The last line needs no line end.
- Every row must have the same number of fields as the first row. A ragged file, text after a closing quote, or a quote that never closes throws an error with a plain message.
- `plain: true` in the options forces the JavaScript path (used by the tests).
- The WebAssembly memory grows to fit the biggest file you read and stays that size; the returned columns do not point into it.

## How it compares
Three real tables, the first 8 MB of each, from bytes, medians of 5 runs in a fresh page, milliseconds, lower is better. Cloud container, one browser at a time: ungoogled Chromium 156.0.8078.79, Firefox 158.0, WebKitGTK 2.52.6 (2026.11.22; text-columns 0.8.0). Files: the retail e-commerce table (95,607 rows x 8 columns, Latin-1), the SEC 2026 Q1 numbers file (54,712 rows x 9 columns, tab separated) and the SBA assistance file (3,206 rows x 116 columns, mostly text). Papa Parse 5 gets the decoded text with `header` and `dynamicTyping`; text-columns gets the bytes and returns columns.

<!-- title: text-columns reads tables 2.5 to 5.2 times faster than Papa Parse -->
<!-- chart: libs=cols use=1,2 us=text-columns unit=ms -->
| File | text-columns (Chromium / Firefox / WebKitGTK) | Papa Parse (Chromium / Firefox / WebKitGTK) | Papa Parse time / ours |
|---|---|---|---|
| Retail | 40 / 45 / 59 | 203 / 262 / 219 | 5.03 / 5.82 / 3.71 |
| SEC numbers | 25 / 30 / 26 | 135 / 147 / 119 | 5.40 / 4.90 / 4.58 |
| SBA, 116 columns | 43 / 28 / 51 | 156 / 82 / 106 | 3.60 / 2.93 / 2.08 |

Papa Parse and d3-dsv are fuller parsers (type guessing for dates and booleans, streaming, error recovery, other delimiters); text-columns does less on purpose. Version 0.7.1 was only 1.0 to 1.5x ahead on the retail and SBA files (0.94x in Firefox on SBA) because text that is not plain ASCII was decoded one field at a time; 0.8.0 decodes it once. Four public files kept apart from these (NFL play by play, airport codes, world cities in UTF-8 and Latin-1) give 2.4 to 5.5x in the same three browsers. d3-dsv, the plain-JavaScript path, the WebAssembly share and `toRows()` were measured on generated 200,000-row tables earlier and have not been re-measured on real files; those figures were removed from this page. The harness and raw results are in `tools/real-corpus`.

**Accented text with helpers (0.10.1).** Two whole files read with `parseParallel` from a picked file, middle of 8 runs (16 for 0.10.0), milliseconds, lower is better, 4-core cloud machine, 2026.12.23: Chromium 156.0.8078.79 / Firefox 158.0 / WebKitGTK 2.54.5.

<!-- title: With accented text, 2.5 to 3.5 times faster than Papa Parse -->
<!-- chart: libs=cols use=1,3 us=text-columns unit=ms -->
| File | text-columns 0.10.1 | text-columns 0.10.0 | Papa Parse 5.7.2 |
|---|---:|---:|---:|
| Wine reviews, 53 MB | 329 / 252 / 257 | 685 / 507 / 556 | 634 / 578 / 712 |
| Airports, 13 MB | 157 / 119 / 152 | 278 / 230 / 228 | 504 / 602 / 536 |

**The first big read on a page (0.10.2).** Whole files read with `parseParallel` from a Blob, each on a brand-new page, middle of 4 pages for 0.10.2 and 8 for 0.10.1 (Firefox on exoplanets: 22 and 22 first reads), milliseconds, lower is better, 4-core cloud machine, 2026.12.23: Chromium 156.0.8078.79 / Firefox 158.0 / WebKitGTK 2.54.5.

<!-- title: text-columns reads a whole file sooner than Papa Parse in most cases -->
<!-- chart: libs=cols use=1,5 us=text unit=ms names=text-columns,Papa_Parse -->
| File | First read, 0.10.2 | First read, 0.10.1 | Later reads, 0.10.2 | Later reads, 0.10.1 | Papa Parse 5.7.2, first read |
|---|---:|---:|---:|---:|---:|
| Crash reports, 41 MB, line breaks inside cells | 672 / 713 / 487 | 924 / 809 / 938 | 691 / 571 / 507 | 921 / 777 / 727 | 1,093 / 1,561 / 1,174 |
| Wine reviews, 53 MB | 333 / 275 / 302 | 325 / 305 / 548 | 344 / 560 / 253 | 329 / 589 / 265 | 574 / 909 / 597 |
| Airports, 13 MB | 144 / 154 / 160 | 144 / 149 / 336 | 140 / 139 / 113 | 148 / 141 / 114 | 478 / 598 / 460 |
| Exoplanets, 35 MB, 356 columns | 444 / 601 / 399 | 423 / 586 / 663 | 382 / 605 / 345 | 381 / 629 / 327 | 891 / 1,387 / 827 |
| Online shop, 46 MB | 1,195 / 791 / 1,399 | 1,186 / 913 / 1,800 | 1,148 / 757 / 1,309 | 1,117 / 826 / 1,223 | 1,443 / 1,457 / 1,143 |

In WebKitGTK the first read is 22 to 52% sooner on every file. In Chromium and Firefox only files with line breaks inside cells change; the other differences there are run-to-run spread. Where it loses: Papa Parse reads the online shop file sooner on the first read in WebKitGTK (1,143 against 1,399 ms). Where it does not help: later reads of the online shop file in WebKitGTK are level at best (1,336 against 1,297 ms in a repeat of 14 pages each).

**Zipped CSV files (0.11.0).** The `.gz` file given straight to `parseParallel`, against a page that unpacks it first with the browser's own `DecompressionStream` and then calls `parseParallel` (0.10.2). Unpacking time is included everywhere. Each read is on a brand-new page, middle of 8 pages (Airports in Chromium: 28; Papa Parse: 4), milliseconds, lower is better, 4-core cloud machine, 2026.12.23: Chromium 156.0.8078.79 / Firefox 158.0 / WebKitGTK 2.54.5.

<!-- title: Zipped CSV files: text-columns against Papa Parse -->
<!-- chart: libs=cols use=1,5 us=text unit=ms names=text-columns,Papa_Parse note=Zipped_files,_unpacking_included. -->
| File | First read, .gz given | First read, unpacked by the page | Later reads, .gz given | Later reads, unpacked by the page | Papa Parse 5.7.2, first read |
|---|---:|---:|---:|---:|---:|
| Wine reviews, 17 MB zipped, 53 MB open | 474 / 355 / 499 | 550 / 536 / 649 | 459 / 357 / 480 | 534 / 632 / 589 | 768 / 895 / 852 |
| Crash reports, 10 / 41 MB, line breaks inside cells | 737 / 611 / 605 | 959 / 824 / 662 | 765 / 603 / 561 | 916 / 779 / 809 | 1,288 / 1,477 / 1,402 |
| Airports, 4 / 13 MB | 191 / 169 / 201 | 182 / 201 / 251 | 162 / 147 / 180 | 177 / 243 / 190 | 562 / 597 / 468 |
| Exoplanets, 7 / 35 MB, 356 columns (not tuned on) | 520 / 562 / 446 | 546 / 682 / 573 | 508 / 616 / 436 | 520 / 797 / 533 | 1,004 / 1,329 / 1,014 |
| Online shop, 8 / 46 MB (not tuned on) | 1,239 / 819 / 1,480 | 1,297 / 966 / 1,631 | 1,263 / 843 / 1,348 | 1,204 / 870 / 1,626 | 1,530 / 1,334 / 1,406 |

The first read is 9 to 34% sooner in 12 of the 15 cases and level (4 to 5%) on exoplanets and the online shop file in Chromium. Where it loses: Airports in Chromium, the smallest file, is about 5% slower on the first read (191 against 182 ms; two earlier races of a nearly identical build had it 17 and 25% slower), and Papa Parse reads the online shop file a little sooner in WebKitGTK (1,406 against 1,480 ms). Later reads of the online shop file in Chromium are about 5% slower. All cases but Airports in Chromium were timed just before a last small change that starts the helpers a moment earlier. Files that are not zipped were level in all three browsers.

## Limits
- A helper that cannot start (Chromium allows 124 WebAssembly memories in a tab) no longer matters to the answer: the work goes on without it (since 0.11.1).
- One-character delimiter below 128 other than a quote or a line break.
- No type guessing by itself beyond plain decimals: dates and booleans are read only when you ask (`types`, since 0.5.0). No streaming.
- Input over about 1.4 GB is not supported.

## Prior art and credits
The idea of finding structural characters with SIMD compares is from simdjson and simdcsv (Langdale, Lemire and others). This module is a small independent implementation in C compiled to WebAssembly; no code was copied. Papa Parse (MIT) and d3-dsv (ISC) were used only as timing comparisons.

## For AI agents
Source of the scanner: `wasm/tc.c`; build with `sh wasm/build.sh`, embed with `python3 wasm/embed.py` (both check modes exist). Checks: `node modules/text-columns/test/run.js`. The two kernels (`scan`, `numcol`) exist twice, in C and in JavaScript, with the same rules; change both.
