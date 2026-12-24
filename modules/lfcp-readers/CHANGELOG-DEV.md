# lfcp-readers developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module lfcp-readers 0.1.0, a preview, requested by the owner. The format is not final: expect a new version when it is.

### Details
Python: open(), column(), written(), records(). Go: Open(), Column(), WriteCSV(). Both have the commands info, csv and sums. Opens format 4 files that follow LAYOUT-format4.md of 2026.12.23, with edits (version 1), clean copies and files made smaller afterwards. Refuses files without checksums, older LFCP formats, and files that name a feature it doesn't know. The page copy (web/lfcp-readers.js, 2.1 MB, for the demo and for checking files) is the Go reader as WebAssembly and needs 'wasm-unsafe-eval'. Optional extra parts (the header key more) are skipped. Speed was not measured.

### Deep
New module lfcp-readers 0.1.0, a preview, requested by the owner. Both readers were written from the layout page, not from the app's code, to prove that the page is complete. Checked cell by cell against the CSV text: nine public tables (116,238,699 values) and twelve made-up awkward ones with the app source of 2026.12.23, 5:59 PM, plus edited, clean and shrunk copies: no wrong values left. Module test: 174 checks on 16 sample files in Python (with and without numpy) and Go (native and page build), 1,200 damaged copies: 1,165 refused, 35 read the same. Browsers, on a page with a strict policy: 48 checks and 73,627 cells each in Chromium 156, Firefox 158 and WebKitGTK 2.54.5. The browser check found that a text starting with a byte-order mark lost it on the way to the page; fixed. Not tested: the finished format 4 app, clean copies where an edit put something other than a date in a date column (written wrongly by the test app, refused by both readers), edited or clean copies of files already made smaller, Python 3.14's own zstd, big-endian computers, speed.
