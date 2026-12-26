# lfcp-readers developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.3.1 · API 0 · 2026-12-25

### Quick
Damaged files are refused more strictly, the same way in every reader.

### Deep
Damaged files are refused more strictly, the same way in every reader.

## 0.3.0 · API 0 · 2026-12-24

### Quick
lfcp-readers 0.3.0: Go WriteCSV, Python csv/records/write_csv and the page csv() read at most 65,536 rows at a time, checksums checked first.

### Deep
lfcp-readers 0.3.0: Go WriteCSV, Python csv/records/write_csv and the page csv() read at most 65,536 rows at a time, checksums checked first. 21 million rows: Go 4,285 to 317 MB, 16.3 to 7.1 s; Python 5,391 to 530 MB, 127 to 23 s. Page csv() 1.7 to 3.4x faster in Chromium 156, Firefox 158, WebKitGTK 2.54.5; page file +1.2%. A crafted file with right checksums can now fail after part of the CSV was written. run.js 431 of 431.

## 0.2.1 · API 0 · 2026-12-24

### Quick
lfcp-readers 0.2.1 (issue 1154): all three format 4 readers refuse malformed headers and block tables; the lfc-pack Go reader checks its block table too.

### Deep
lfcp-readers 0.2.1 (issue 1154): all three format 4 readers refuse malformed headers and block tables; the lfc-pack Go reader checks its block table too. Python and Go disagreed on 1,388 of 11,663 damaged files before, 0 after. run.js 408 of 408. Chromium 156, Firefox 158, WebKitGTK 2.54.5: 44 header cases, 16 wrong before, 0 after; opening level with 0.2.0. No released app makes format 4 files yet.

## 0.2.0 · API 0 · 2026-12-24

### Quick
Reads the three parts format 4 gained on its way to the final layout: reordered rows, recipe columns and saved answers. Old code keeps working. 0.1.0 refuses these files by name ('needs a newer reader'), so update to read them.

### Details
New: Python t.answers(), Go f.Answers(). Files with need 'ro' and 'rc' open; column(), written(), records(), WriteCSV() and the page copy give the finished cells, nothing changes for callers. Go's Describe names recipe columns ('worked out from other columns'). An edited number in a date column that is worked out from others is a date. Fixed: word columns with a negative block minimum, and date lists with unused entries, were refused as damaged; a file for a newer reader is now recognized before anything else in the header is checked. LAYOUT-format4.md has the new sections 8b and 8c, and saved answers in 8a. The page copy grew from 2.1 to 2.2 MB. Speed was not measured.

### Deep
lfcp-readers 0.2.0: the readers for the final format 4 layout (source src-four-0818, 2026.12.24). New: reordered rows (need ro), recipe columns (need rc), saved answers (more.ans). Checked cell by cell against the CSV text: nine public tables (116 million values) and 22 made-up ones, 31 tables in all, each as saved, made smaller (all optional parts switched on as far as they go), edited, clean, and edited and clean copies made smaller again: 0 wrong. Every kind of recipe (joined text, sum, product, quotient, with and without fixed decimals, a date from a date plus minutes) and chains of keys were in the files. Python and Go gave the same fingerprint for every column compared. Saved answers were worked out again from the columns: 12,165 groups, 0 wrong. Python without numpy: 52 files, the same. 4,600 made-up hostile files with right checksums, half of them aimed at the new parts: no crash, and both readers refused or gave the same values, but for 24 files; these were odd types in the header that only one reader refused (most now closed). Module test: 276 checks on 23 sample files, 2,000 damaged copies: 1,985 refused, 15 read the same. Browsers: 65 checks and 116,577 cells each in Chromium 156, Firefox 158 and WebKitGTK 2.54.5. Fixed since 0.1.0: word columns with a negative block minimum and date lists with unused entries were refused as damaged. Not tested: a released app (none yet), the undo history, Python 3.14's own zstd, big-endian computers, speed.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module lfcp-readers 0.1.0, a preview, requested by the owner. The format is not final: expect a new version when it is.

### Details
Python: open(), column(), written(), records(). Go: Open(), Column(), WriteCSV(). Both have the commands info, csv and sums. Opens format 4 files that follow LAYOUT-format4.md of 2026.12.23, with edits (version 1), clean copies and files made smaller afterward. Refuses files without checksums, older LFCP formats, and files that name a feature it doesn't know. The page copy (web/lfcp-readers.js, 2.1 MB, for the demo and for checking files) is the Go reader as WebAssembly and needs 'wasm-unsafe-eval'. Optional extra parts (the header key more) are skipped. Speed was not measured.

### Deep
New module lfcp-readers 0.1.0, a preview, requested by the owner. Both readers were written from the layout page, not from the app's code, to prove that the page is complete. Checked cell by cell against the CSV text: nine public tables (116,238,699 values) and twelve made-up awkward ones with the app source of 2026.12.23, 5:59 PM, plus edited, clean and shrunk copies: no wrong values left. Module test: 174 checks on 16 sample files in Python (with and without numpy) and Go (native and page build), 1,200 damaged copies: 1,165 refused, 35 read the same. Browsers, on a page with a strict policy: 48 checks and 73,627 cells each in Chromium 156, Firefox 158 and WebKitGTK 2.54.5. The browser check found that a text starting with a byte-order mark lost it on the way to the page; fixed. Not tested: the finished format 4 app, clean copies where an edit put something other than a date in a date column (written wrongly by the test app, refused by both readers), edited or clean copies of files already made smaller, Python 3.14's own zstd, big-endian computers, speed.
