# zip-open changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.25.5 · API 1 · 2026-12-31
- An Excel file that lost its style part now carries a note that its dates may show as numbers.

## 1.25.4 · API 1 · 2026-12-24
- A skipped file's note names its compression method (Zstandard, Deflate64 and others) instead of only its number.
- Excel times and lengths of time now read as 07:19:25 or 204:00:00, not as 1899 or 1900 dates.

## 1.25.3 · API 1 · 2026-12-24
- With the workers option, fixes mixed-up rows when several files are read at the same time.

## 1.25.2 · API 1 · 2026-12-23
- A zip no longer waits forever when its helpers have stopped.

## 1.25.1 · API 1 · 2026-12-18
- Big .gz files and zip entries read on a second thread are faster in Firefox and Chromium (Firefox .gz with a light reader 399 to 372 ms, now level with the browser's own reader).

## 1.25.0 · API 1 · 2026-12-18
- New opt-in pieces setting: several helpers unpack one big .gz file or zip entry at once (4 helpers: 21 to 41% faster than one helper with a reader that does little, in Firefox and WebKit; slower with a parser, so it is off unless asked).

## 1.24.0 · API 1 · 2026-12-17
- In WebKit, big gzip files and zip entries now unpack on a second thread while your code reads them: 24 to 29% faster than 1.23.0 with a parser reading.

## 1.23.0 · API 1 · 2026-12-17
- New gunzipStream(): a .gz file hands out bytes while it unpacks, on a second thread in Chromium and Firefox; big zip entries too. With a parser reading, 1.1 to 1.7x faster than the browser's reader and the LFCP Workbench's unzipper.

## 1.22.0 · API 1 · 2026-12-17
- Opens gzip (.gz) files like memory-compression (joined parts, header checksum, size limits), 1.7 to 4.7 times faster than memory-compression and fflate; big zip entries from a File are 3 to 20% faster; new entryStream().

## 1.21.1 · API 1 · 2026-12-17
- Fixed: a zip whose packed data holds a block of letters only (allowed by the zip standard, and written by some zip tools) was called damaged. It now opens. Same results and speed for every other file.

## 1.21.0 · API 1 · 2026-11-21
- New opts.onFile on expand() and expandBlob(): each file is handed to your function as soon as it is unpacked, so a first view can show while the rest opens. Same final result.

## 1.20.2 · API 1 · 2026-11-07
- Big Excel sheets with mostly numbers open a little faster the first time (about 1 to 8%). Sheets with mostly text can open up to 9% slower the third time in a row in Firefox and WebKit-based browsers.

## 1.20.1 · API 1 · 2026-11-06
- Fixed: an Excel file with a crafted number format could freeze the page for many seconds or minutes. It now opens in a moment. Same results for every other file.

## 1.20.0 · API 1 · 2026-11-06
- Big text-heavy Excel files open 29 to 40% faster (14 to 35% on the first open in a page): a third thread unpacks the list of shared texts while the rows are read. Other files about the same. Same results.

## 1.19.1 · API 1 · 2026-11-06
- Fixed: a damaged or crafted Excel file with a very long broken tag could freeze the page for many minutes. It now fails or opens in a moment. Same results for every other file.

## 1.19.0 · API 1 · 2026-11-06
- The first big Excel file you open in a page opens 5 to 25% faster: the warm-up after load now also starts the second thread that unpacks big sheets. It waits idle until that first open. Same results (Chromium and Firefox).

## 1.18.2 · API 1 · 2026-11-05
- Text-heavy Excel sheets open 2 to 13% faster; other sheets about the same. Same results.

## 1.18.1 · API 1 · 2026-11-05
- Excel sheets with many numbers and dates open 4 to 14% faster; text-heavy sheets about the same. Same results.

## 1.18.0 · API 1 · 2026-11-05
- The first Excel file you open in a page opens 11 to 45% faster: zip-open warms up its reader on a tiny made-up workbook shortly after it loads (about 20 to 30 ms of work, no file, no network; a real open stops it). Same results.

## 1.17.1 · API 1 · 2026-11-05
- Excel files open 1 to 19% faster. Same results.

## 1.17.0 · API 1 · 2026-11-05
- Opening a big Excel sheet again in the same page is 3 to 35% faster: a second thread unpacks it while the page reads rows. The first open is about the same. Same results.

## 1.16.0 · API 1 · 2026-11-01
- Excel files open up to 18% faster, the first one in a page the most, and later ones up to 13%. Same results.

## 1.15.2 · API 1 · 2026-11-01
- The first file you open in a page opens 8 to 36% faster (big sheets the most); opening it again is about the same. Same results.

## 1.15.1 · API 1 · 2026-11-01
- Zip and Excel files in memory open up to 6% faster in Firefox and up to 3% in Chromium; WebKitGTK about the same. Same results.

## 1.15.0 · API 1 · 2026-11-01
- Zip and Excel files open 3 to 32% faster with a new built-in unzipper that beats the browser's own (cloud Firefox, Chromium, WebKitGTK); with helpers 1 to 23% faster. Same results.

## 1.14.3 · API 1 · 2026-10-31
- Zip and Excel files already in memory open up to 15% faster in Firefox and up to 6% in Chromium; WebKitGTK about the same. Same results.

## 1.14.2 · API 1 · 2026-10-31
- Excel files over 16 MB opened on the page without helpers open 3 to 24% faster (cloud Firefox, Chromium, WebKitGTK), same results.

## 1.14.1 · API 1 · 2026-10-31
- The built-in WebAssembly parts load faster in browsers with Uint8Array.fromBase64 (decode 0.08x to 0.18x of the old time, measured on other modules); everything else the same.

## 1.14.0 · API 1 · 2026-10-31
- Excel files read in a helper (expandBlob with workers) open 2 to 28% faster (cloud Firefox, Chromium, WebKitGTK), same results.

## 1.13.0 · API 1 · 2026-10-31
- Excel files already in memory (expand, or a File of up to 16 MB) open 5 to 21% faster (cloud Firefox, Chromium, WebKitGTK), same results.

## 1.12.0 · API 1 · 2026-10-31
- Excel files with lots of text open 4 to 13% faster (cloud Firefox, Chromium, WebKitGTK); other sheets about the same. Browsers with WebAssembly SIMD get a faster reader; others keep the old one.

## 1.11.0 · API 1 · 2026-10-31
- With helpers on (the workers option), Excel files are read inside a helper, so a big sheet no longer freezes the page (185 ms down to 6 ms on a laptop). Total time is about the same, up to 18% longer on some sheets.

## 1.10.0 · API 1 · 2026-10-31
- Excel files open much faster again: 1.9 to 3.6 times as fast (48 to 72% less time) than 1.9.0 (cloud Firefox, Chromium and WebKitGTK), same results. Fixed: two big zips opened at once with helpers could leave one never finishing.

## 1.9.0 · API 1 · 2026-10-31
- Excel files are read faster again: 6 to 31% faster than 1.8.0 in cloud tests of Firefox, Chromium and WebKitGTK, with the same results.

## 1.8.0 · API 1 · 2026-10-31
- Excel files are read much faster: 1.8 to 3.3 times as fast (45 to 70% less time) in cloud tests of Firefox, Chromium and WebKitGTK, with the same results. Sheets with formulas and sheets full of text gain the most.

## 1.7.0 · API 1 · 2026-10-31
- Excel sheets are read faster: on a 16-core laptop 11 to 20% faster in Firefox and 23 to 24% faster in Chromium, with the same results.

## 1.6.0 · API 1 · 2026-10-31
- Text entries are unpacked into one shared buffer that is reused for the next entry (let go 5 s after the last one). Laptop Chromium: 2 to 14% faster on most zips; laptop Firefox: about even.

## 1.5.2 · API 1 · 2026-10-31
- Loading the module costs what it did before 1.5.0: the small-file unpacker is now a separate piece, prepared only when a small file is first opened. 2,000 tiny files still open 1.4 to 1.9x faster than with the browser's own unpacker.
- Helpers from expandBlob close 5 s after their last use and give their memory back (idleMs changes the delay).

## 1.5.1 · API 1 · 2026-10-30
- Opening a zip file of up to 16 MB from a File is faster again (0.80 to 0.93x the time), now as fast as the older in-memory open (Chromium, Firefox and WebKitGTK).

## 1.5.0 · API 1 · 2026-10-30
- Faster: entries of 4 KB or less (compressed) are unpacked by a small WebAssembly inflate, about 1.5 to 2.2 times as fast for thousands of tiny files. Module grows by 9.4 KB of WebAssembly. Same files, same notes.

## 1.4.0 · API 1 · 2026-10-30
- New: `expandBlob`, `listBlob` and `readBlob` open a File or Blob in pieces, so a big zip never has to sit whole in memory. Same files, same notes.
- New: `{ workers: n }` unpacks big entries (2 MB and up) side by side in Web Workers: about 1.2 to 1.8 times as fast on a zip of several big files. Off by default.
- Checks: 700 damaged zips give the same answer from a File as from memory.

## 1.3.1 · API 1 · 2026-10-26
- Fixed: a zip comment that contains end-record bytes no longer replaces the real directory; zips with extra bytes after the end record still open.

## 1.3.0 · API 1 · 2026-10-22
- The WebAssembly checksum now starts compiling in the background when the file loads; adds wasmReady() and wasmModule().

## 1.2.0 · API 1 · 2026-10-18
- Checking big files is about 1.3 to 1.7 times faster using a small WebAssembly checksum (same answers). Pages with a content policy need 'wasm-unsafe-eval'; without it the old code is used.

## 1.1.0 · API 1 · 2026-10-17
- The check on every unpacked file is about 3.9 times faster, so large zips open sooner. Same answers.

## 1.0.0 · API 1 · 2026-10-17
- New module: opens .zip and Excel .xlsx files in the browser or in Node with no libraries, with every problem reported in plain words. Zip bombs are refused quickly.
