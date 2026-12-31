# zip-open developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 1.25.5 · API 1 · 2026-12-31

### Quick
Note added when xl/styles.xml is missing or unreadable and the workbook names one or a cell near the start of a sheet uses a style.

### Deep
Note added when xl/styles.xml is missing or unreadable and the workbook names one or a cell near the start of a sheet uses a style. Files whose cells use no style get no note. README: expand holds the page for a big workbook; expandBlob with workers does not.

## 1.25.4 · API 1 · 2026-12-24

### Quick
Date, time-of-day and length-of-time formats are told apart; days before March 1, 1900 no longer one day early.

### Deep
Date, time-of-day and length-of-time formats are told apart; days before March 1, 1900 no longer one day early. Cell text changes on purpose. 60,000-row workbook 120.5 to 112.2 ms Firefox, 155.2 to 101.9 ms Chromium (bug hunt). +1.4 KB.

## 1.25.3 · API 1 · 2026-12-24

### Quick
Fix 8 of the 12.24 bug hunt.

### Deep
Fix 8 of the 12.24 bug hunt.

## 1.25.2 · API 1 · 2026-12-23

### Quick
expandBlob with workers: when the helpers' script had stopped, the call was never answered; the calling thread now reads the entry, also when a helper reports a failure of its own.

### Deep
expandBlob with workers: when the helpers' script had stopped, the call was never answered; the calling thread now reads the entry, also when a helper reports a failure of its own. A stopped helper is replaced. Checked by tests/helper-start-fails-browser.js.

## 1.25.1 · API 1 · 2026-12-18

### Quick
zip-open 1.25.1 (2026-12-18), requested by the owner (close the Firefox .gz loss).

### Deep
zip-open 1.25.1 (2026-12-18), requested by the owner (close the Firefox .gz loss). offStream acks once per 1 MB taken (OFF_ACK) instead of after every piece (~2,500 messages per 163 MB file). Same-vs-same, two copies of each build in one page, 8 rounds, 163 MB taxi CSV, 4-core cloud, ms. Firefox 158: .gz do-nothing 1.25.1 366/378 vs 1.25.0 399/399, browser reader 372; .gz parser 661/685 vs 713/690, browser 869; zip do-nothing 378/372 vs 410/411; zip parser 604/598 vs 627/645. ungoogled Chromium 156: .gz do-nothing 494/465 vs 515/491, browser 520; .gz parser 663/651 vs 685/683, browser 846; zip do-nothing 500/462 vs 466/474 (copies of the same build differ by as much); zip parser 597/615 vs 610/616. WebKitGTK 2.54.5 not run: its streams use the WebAssembly helper, which this change does not touch. Tried and dropped: piping File.stream() into the helper's reader (Firefox .gz parser 916 vs 607 ms); acking every 4 or 16 MB (no better than 1 MB; 16 MB hurt the Chromium parser, 891 ms). Also: a new pieces tester page on the modern tester template (testers/zip-open-pieces-tester.html). Harness and results: /mnt/project-files/js-modules-research/zip-open-1.25.0/.

## 1.25.1 · API 1 · 2026-12-18

### Quick
Streams read on a second thread in Chromium and Firefox tell their helper to send more once per 1 MB taken, not after every piece. Faster; same bytes and reasons; no new setting.

### Details
163 MB taxi CSV, two copies of each build in one page, 8 rounds, ms. Firefox 158 .gz with a do-nothing reader: 366/378 against 1.25.0 399/399 and the browser's own reader 372 (the 1.25.0 loss is closed); with a parser 661/685 against 713/690. Chromium 156: level or faster. WebKitGTK not run: its streams use the WebAssembly helper, which did not change.

### Deep
About 2,500 "send more" messages per 163 MB file kept waking the helper. Tried and dropped: piping File.stream() into the helper (Firefox parser 916 vs 607 ms), every 4 or 16 MB (no better; 16 MB slowed the Chromium parser).

## 1.25.0 · API 1 · 2026-12-18

### Quick
zip-open 1.25.0 (2026-12-18), requested by the owner ('Both ideas').

### Deep
zip-open 1.25.0 (2026-12-18), requested by the owner ('Both ideas'). 1) Helper-thread streams lose the second stream layer. 2) opts.pieces for gunzipStream/entryStream (pugz/rapidgzip method; pinf.c from the LFCP Workbench rebuild): one piece per helper, joins and whole CRC-32 checked, early in-order handout in 1 MB slices, late join failure falls back to the usual reader skipping bytes already handed out. 163 MB taxi CSV (28 MB .gz/zip), 4-core cloud machine, 7 rounds, ms Firefox 158 / ungoogled Chromium 156 / WebKitGTK 2.54.5 (no DMA-BUF). gz parser: 1.25.0 600/609/581, 1.24.0 636/637/562, browser reader 814/789/1139, Workbench rebuild 820/798/1131, 4 helpers 789/701/647. gz do-nothing: 381/445/617, 1.24.0 384/454/600, browser 348/469/805, Workbench 344/478/820, 4 helpers 301/451/362. zip parser: 632/627/587 vs 1.24.0 643/618/577, Workbench 919/836/994, 4 helpers 800/700/573. zip do-nothing: 376/440/589 vs 376/435/574, Workbench 424/490/658, 4 helpers 299/437/344. Chromium same-vs-same (two copies each, 8 rounds): .gz do-nothing 1.25.0 395/400 vs 1.24.0 489/438, so the earlier 9.6% Chromium slowdown was noise. OPEN LOSS: Firefox .gz do-nothing reader, one helper 381 vs browser 348 (+9%); tried helper piece sizes 16 KB/64 KB/256 KB/1 MB (best 359-388) and dropped. Tried and dropped for pieces: one piece per helper handed out at the end (Firefox parser 1,189), smaller first piece (992-997), many 2 MB pieces taken in turn (1,059; do-nothing 477). Harness, results, charts: /mnt/project-files/js-modules-research/zip-open-1.25.0/.

## 1.25.0 · API 1 · 2026-12-18

### Quick
New opt-in `pieces` setting for gunzipStream and entryStream: several helpers unpack one big gzip member or zip entry at once (true = spare processors, at most 8; or a number). Off by default, so nothing changes unless asked. Helper-thread streams also lost a second stream layer. Same bytes and reasons.

### Details
163 MB taxi CSV (28 MB packed), 4-core test machine, 7 rounds, ms Firefox 158 / Chromium 156 / WebKitGTK 2.54.5. .gz with a parser: 1.25.0 600/609/581, 1.24.0 636/637/562, browser reader 814/789/1139, LFCP Workbench rebuild 820/798/1131. With a do-nothing reader: 381/445/617 vs browser 348/469/805; 4 helpers 301/451/362. Pieces with a parser are slower than one helper (789/701/647), hence opt-in.

### Deep
Pieces follow pugz and rapidgzip: each helper finds a block start, decodes with 16-bit marks, joins are verified, a 32 KB window chain runs, then the rest resolves in parallel; the CRC-32 is combined. Pieces go out in order, 1 MB at a time, as soon as piece 0 joins piece 1; a later failed join falls back to the usual reader, skipping bytes already handed out (tested). Tried and dropped: handing out only after the last piece (Firefox parser 1,189 ms), a smaller first piece, many 2 MB pieces taken in turn (1,059 ms). Open: Firefox .gz with a do-nothing reader is 9% behind the browser's own reader; helper piece sizes 16 KB to 1 MB did not close it.

## 1.24.0 · API 1 · 2026-12-17

### Quick
WebKit (Safari, WebKitGTK): gunzipStream and entryStream use our WebAssembly decoder in the existing second thread for 1 MB and up. Chromium/Firefox unchanged from 1.23.0. Same bytes and reasons.

### Details
123 MB taxi CSV, 7 runs, ms Chromium 156 / Firefox 158 / WebKitGTK 2.54.5 (machine slower after a restart; all arms same run). Parser: .gz 436/411/541 vs Workbench (browser stream) 597/614/915, 1.23.0 469/431/764, 1.22.0 777/893/791, memory-compression 4.2.4 1099/1310/1033, fflate 0.8.4 1234/1395/2135; zip 449/389/551 vs Workbench rebuild 621/649/801, 1.23.0 428/399/722. Light reader: .gz 379/368/537 vs 416/340/711 (Firefox LOSS 8%); zip 419/342/584 vs 477/396/618. Tried and dropped: reading the next 1 MB ahead in the helper, and sending Firefox's 16 KB pieces unjoined (17% slower for a parser).

### Deep
zip-open 1.24.0 (2026-12-17): WebKit streams on the second thread (pipeBody now reports inflateUsed so gzip members can be walked there). Numbers: see the dev changelog; harness gz11.js, results fin-*.json, chart /mnt/project-files/charts/zip-open-1.24.0-vs-workbench-and-rivals-2026.12.17.png. Open miss: Firefox .gz read by a do-nothing reader 368 vs 340 ms (browser stream).

## 1.23.0 · API 1 · 2026-12-17

### Quick
New gunzipStream(src, opts) (ReadableStream, every member, same checks as gunzip). entryStream and gunzipStream unpack in a helper thread (browser DecompressionStream, fed 1 MB) in Chromium/Firefox for 1 MB and up, our WebAssembly decoder in WebKit. gunzip() takes a File/Blob. Additive; same bytes and reasons.

### Details
123 MB taxi CSV (28 MB .gz / zip), middle of 5, ms Chromium 156 / Firefox 158 / WebKitGTK 2.54.5. Parse-like reader (TextDecoder + comma scan): .gz zip-open 307/261/470 vs the browser's own stream (LFCP Workbench .gz path) 396/394/678; zip entry 298/255/505 vs the Workbench rebuild's unzipper (rb/unpack.js: browser stream, own pinf wasm in WebKit) 434/438/548. Light reader (line ends only): .gz 287/263/352 vs 270/236/495 (LOSS in Chromium 6% and Firefox 11%); zip 289/239/390 vs 298/262/405. 8 joined members (the browser's reader refuses them): 571/583/503. Our decoder on the main thread in Chromium/Firefox is slower (402-594), so it is used only in WebKit and for joined-member fallback.

### Deep
zip-open 1.23.0 (2026-12-17/18, PR to follow): requested by the owner after zip-open 1.22.0 lost inside the LFCP Workbench to the browser's own .gz stream and the rebuild's unzipper ('not good enough'). Rivals now include the browser's built-in reader and the app's own code. New gunzipStream; entryStream and gunzipStream unpack in a helper thread (browser DecompressionStream fed 1 MB slices, 64 KB+ pieces transferred, at most 32 MB ahead of the reader) in Chromium/Firefox, our WebAssembly stream in WebKit; joined members: the browser reader's error hands over to our decoder, skipping bytes already sent. Results (ms Chromium/Firefox/WebKitGTK, parse-like reader): .gz 307/261/470 vs 396/394/678; zip 298/255/505 vs 434/438/548. Light reader .gz still loses in Chromium (287 vs 270) and Firefox (263 vs 236). Harness gz7.js, results y-*.json in /mnt/project-files/js-modules-research/zip-ef-update-2026.12.17/.

## 1.22.0 · API 1 · 2026-12-17

### Quick
New gunzip(bytes, opts), isGz(), entryStream(blob, entry, opts); expand/expandBlob open .gz files and .gz entries. readBlob/expandBlob entries over 4 MB are checked by the browser's gzip decoder (zip entry wrapped as a gzip member). Additive; no change to existing results.

### Details
Gzip: every member (RFC 1952 2.2), FHCRC checked, reserved flags refused, CRC and ISIZE per member, maxSize counted on real output; bytes after the last member that do not start a member are ignored as gzip does. WebAssembly decoder gained inflateUsed() (input bytes used) so members can be walked; the whole file is copied in once and members unpack into one output area. The browser's own gzip reader was measured as the first try and not used: WebKitGTK 713 vs 357 ms, and on joined members 517-624 vs 377-450 ms. 123 MB out, 28 MB .gz, ms Chromium/Firefox/WebKitGTK: one member zip-open 408/422/357, memory-compression 4.2.4 898/735/607, fflate 0.8.4 911/804/1663; 8 joined members zip-open 441/450/377, memory-compression 1194/1246/1088, fflate returns the first member only (15 MB). Big entry from a File (123 MB CSV entry): 424 to 364, 399 to 320, 564 to 549 ms.

### Deep
Requested by the owner 2026-12-17 ('make the zip do the gzip stuff memory compression has'; 'update the zip one with the latest improvements we have in the apps'). Sources: memory-compression PR 1039 gzip rules; LFCP Workbench app/worker.js zipEntryStream (zip entry as a gzip member so DecompressionStream checks CRC and size). On a gzip check failure readBlob reads the entry again the plain way so the reason and the result stay exactly as in 1.21.1 (an entry with stray bytes after its deflate data still opens). Tests: test/run.js 53 checks (2 new); 1,500 random and damaged gzip files against zlib: same bytes for every file zlib opens; the differences are bytes after the first member that no longer start a member, which zip-open ignores (as gzip and memory-compression do). Browser runs middle of 5, taking turns; harness /mnt/project-files/js-modules-research/zip-ef-update-2026.12.17/harness/gz3.js.

## 1.21.1 · API 1 · 2026-12-17

### Quick
Raw-deflate decoder (wasm/inflate.c) now accepts a dynamic block whose distance code lengths are all zero (literals only), as zlib has since 1.2.1.1. No API change.

### Details
Before: such a block failed table building and read() returned skip 'looks damaged'. After: it opens; any back-reference in that block still fails. Differential check against Node zlib: 5,884 valid streams (5 strategies x 4 levels x 3 window sizes x 12 sizes x 5 data kinds, plus sync and full flushes), 3,000 damaged streams and 21 hand-built edge streams agree on accept/refuse and bytes. Browser A/B, NYC crash CSV zip (40 files): Chromium 156 163.2 vs 163.3 ms, Firefox 158 152 vs 157, WebKitGTK 2.54.5 125 vs 124; FHIR zip (190 MB out) 493.7/496.5, 507/483, 423/414.

### Deep
Audit 2026-12-17 against sibling fixes (memory-compression PR 1039 gzip members and FHCRC: does not apply, zip-open reads no gzip). Cause: build() in wasm/inflate.c refused any incomplete code set except one code of length 1; RFC 1951 3.2.7 allows a distance set of one zero-length code (no distances used). Fix: allow max == 0 for the distance table; the table stays all empty entries, so a use fails (-1). New test in test/run.js (fails on 1.21.0). Browser runs: both orders, 7-11 rounds; a first Chromium run read 5-7% slower while the browser installer still ran, same-versus-same 0.2-0.9%, rerun 0.1-0.6%. Race (middle of 5, same zip, every tool returns all bytes): crash zip zip-open 134.9/130/114 ms vs fflate 0.8.4 unzipSync 321.9/306/530 vs JSZip 3.10.2 859.8/694/531 (Chromium/Firefox/WebKitGTK); FHIR zip 371.6/377/314 vs 927.2/725/1893 vs 2667.5/2037/1499.

## 1.21.0 · API 1 · 2026-11-21

### Quick
`expand(bytes, name, { onFile(file, index) })` and `expandBlob` (new, optional): called once per file as it is added to the result (text files, each Excel sheet, files inside nested zips), in result order, before the whole answer resolves. A throwing callback rejects the call; a non-function is refused. Nothing changes without onFile; the result and notes are the same.

### Details
Six 3 MB CSV entries (5.8 MB zip), whole `expand` in one page, Chromium 156: first file reaches the callback after 12 to 21 ms, the last with the result at 75 to 124 ms, which equals the time without a callback (72 to 126 ms). Firefox 158 first file at 14 ms, WebKitGTK 2.52.6 at 12 ms.

### Deep
The three places that push a file (text entry, parallel-read text entry, Excel sheet) go through one addFile(ctx, file) that also calls onFile, so nothing is reordered. Per-piece events for expandBlob's helper reads follow the same file order.

## 1.20.2 · API 1 · 2026-11-07

### Quick
Speed: the helper thread unpacks a big sheet into an 8 MB room that slides, and the readers' hot counters live in WebAssembly globals. No API change; same results.

### Details
Fresh pages, 16 per browser, both orders, new/old time vs 1.20.1: number-heavy 18 MB sheet 0.92 to 0.99 on first, second and third opens in Chromium 155, Firefox 158 and WebKitGTK 2.52.6. Text-heavy sheet: third open 1.06 to 1.09 in Firefox and WebKitGTK; other opens within 5%. The owner chose to ship it with that cost.

### Deep
The helper thread used to unpack a big sheet into a room as big as the whole sheet, and fresh WebAssembly memory is slow to touch the first time (about 0.6 ms per MB). It now unpacks into an 8 MB room and slides the last 32 KB (the farthest a match reaches back) to the start when the room is nearly full (inflateSlide). A block that unpacks to more than the room starts again in the whole room, handing on only what was not sent yet. Counters the readers update in hot loops (xlsx.c fixups, deferred strings, shared-strings progress; inflate.c fixed-table flags and the checksum state) are WebAssembly globals via clang address_space(1), so byte writes through pointers cannot force them back to memory. Tried and not shipped: helper also reading rows (10 to 34% slower), three threads (even), seven inflate loop variants (no gain), and two threads unpacking one stream from a found block start plus row sharing (first open up to 27% slower in WebKitGTK). Fuzz: random workbooks with and without threads, no differences.

## 1.20.1 · API 1 · 2026-11-06

### Quick
Fix: isDateFormat() stripped quoted text, brackets and escapes with a regular expression that was quadratic on many unclosed `[` (80,000 took 4.7 s in Node; 1 MB would take minutes). It is now a hand scan in fmtPlain(). No API change; same results.

### Details
Found by the cross-module slow-pattern sweep. A crafted styles.xml number format of 4 million `[` now takes about 0.4 s in Node; normal formats are a few characters.

### Deep
fmtPlain() walks the code once. A quote or `[` whose closer is found skips to after it. When no closer follows, no later one can have one either, so the search is not repeated. `\x`, `_x` and `*x` skip two characters unless x ends a line (as `.` does). 2 million random short codes made from the special characters match the old pattern exactly. New check: 400,000 unclosed `[` in a format code read in under 2 s; 49 of 49.

## 1.20.0 · API 1 · 2026-11-06

### Quick
When the biggest sheet is piped (4 MB or more) and sharedStrings.xml is 1 MB or more unpacked, a third thread unpacks the shared strings in pieces while the page reads the rows. Each piece of the list is read as it arrives; rows use the texts already read and note the rest, which go in while the list finishes. Text-heavy sheets 29 to 40% faster on repeat opens, 14 to 35% on the first open; others within noise. No API change.

### Details
Repeat open, file read in pieces, early-stop A/B both orders, time 1.20.0 / 1.19.1, lower is better, text-heavy sheet: Chromium 155 0.62 to 0.65, Firefox 158 0.60 to 0.62, WebKitGTK 2.52.6 0.66 to 0.71. A sheet that repeats a few hundred texts (1.3 MB list): about even (0.95 to 1.01). Number-heavy, formulas and small sheets: none proven more than 5% slower. First open 6 s after load, text-heavy sheet, 16 pages per browser, medians: Chromium 0.74, Firefox 0.65, WebKitGTK 0.86; formulas sheet 0.91 to 1.02 over 8 pages (its list is under 1 MB, so the new path is not used). The warm-up after load now starts both helper threads. Test hooks: `_pipe(spawn, min, sstMin)` takes a third argument, `_sstPiped()` counts uses.

### Deep
Before: the page unpacked sharedStrings.xml (19 to 25 ms for the 6.3 MB text-heavy list) while the second thread had already unpacked the whole sheet, so the rows started late. Now:
- `sstBegin()` runs when the room for the list is kept; `sstMore(have, stop, done)` reads it a piece at a time, stopping before the last `<si` seen so every element read is whole (UTF-8 checked up to the last `<` of each piece).
- `deferStrings(rec, cap)`: the row reader uses a text whose index is already read (`ix < sp_cnt`) and notes (output offset, index) for the rest.
- When the rows end before the list, the output is moved to the end of its room (copyWithin) and `fillBegin()` + `fillMore(0)` after each list piece put in the noted texts already read; `fillMore(1)` finishes once the list is done. The writer is bounded by the reader, so no second output area is needed.
- REDO (-4) for an out-of-order cell, an empty or missing text, or a full record list; -2 when the texts do not fit; both fall back to the usual read of the already-unpacked sheet. The list stays in the reader memory ({ wasmAt, len }) and is copied out only for the JavaScript fallback; a list that fails there fails the open as before, and a damaged list gives the same skip note.
- The list's thread is started before the sheet's (about even, kept).
Each step was tested alone, then stacked. Row step with texts used as read: on the repeated-text sheet the fill step drops from 8.5 to 1.7 ms (Chromium); no change on the text-heavy sheet, whose texts mostly arrive after their rows. Filling while the list finishes, alone: text-heavy 0.89 to 0.97. Tests: one new check (two sheets, a waiting small sheet, empty text, texts longer than the room, a damaged list); 48 of 48. A new fuzz opens random workbooks padded to use both threads, with and without the threads: 1,350 cases on the final code, no differences (it also found the 1.19.1 freeze). Dropped: a separate output area (more memory, and a 6.3 MB copy of the list per open).

## 1.19.1 · API 1 · 2026-11-06

### Quick
Fix: the XML reader's fallback attribute pattern was quadratic on a long run of name letters with no value (a 1.1 MB broken tag in sharedStrings.xml took tens of minutes). Now linear. No API change; same results.

### Details
The fallback runs only when the hand-written attribute reader gives up (an attribute with no value, odd spacing). A 1 MB broken tag now takes about 30 ms in Node. Found by a new fuzz that opens random workbooks padded past 1 MB.

### Deep
ATTR gains a last alternative, a bare name run, so after a failed name="value" match the search steps past the whole run instead of retrying from each of its letters; matches without a name group are skipped. A name that fails from the start of its run fails from every later letter too (same end, same next character), so the matches are the same: 300,000 random tag texts gave identical attribute lists with the old and new pattern, and the byte-level differential fuzz (20,000 cases) still matches the JavaScript reader. New check: a 400,000-letter broken tag reads in under 2 s, and a mixed attribute list reads as before; 47 of 47.

## 1.19.0 · API 1 · 2026-11-06

### Quick
The warm-up after load also starts the second thread, so the first big open (sheets of 4 MB or more unpacked) already runs on two threads. First open 5 to 25% faster in Chromium and Firefox; WebKitGTK about even for files in memory.

### Details
First open 6 s after load, time 1.19.0 / 1.18.2, lower is better. Files read in pieces: Chromium 155 0.75 to 0.95, Firefox 158 0.81 to 0.93, WebKitGTK 2.52.6 0.85 to 0.95. Files in memory: Chromium 0.86 to 1.01, Firefox 0.84 to 0.91, WebKitGTK about even (1.07 one order, 0.92 the other). The thread stays until a first open has used it, then closes after 5 s idle as before.

### Deep
warmThread() at the end of warmBook(): pipeWorker() without pipeIdle(), so the thread is not closed before its first use; after a job, pipeIdle() closes it 5 s later as in 1.17.0. Ceiling check (thread kept alive from an earlier open): Chromium 0.80 to 0.83. Test: the warm-up spawns the thread once and the first big open is piped.

## 1.18.2 · API 1 · 2026-11-05

### Quick
Plain cell text (no entities, no spaces at either end) is copied and checked for quotes in one pass. Text-heavy sheets 2 to 13% faster.

### Details
Row reading step alone, time 1.18.2 / 1.18.1, shared strings read fresh each run, lower is better: text-heavy sheet Chromium 155 0.93, Firefox 158 0.90, WebKitGTK 2.52.6 0.91; other sheets 0.99 to 1.01. Whole open, text-heavy sheet: later opens (early-stop A/B, both orders) Chromium 0.97 to 0.99, Firefox 0.92 to 0.93, WebKitGTK 0.92 to 0.98; first opens in fresh pages 0.86 to 1.09 (noise: the same code on the formulas sheet read 1.08). Also corrects the row-step numbers given for 1.17.1 and 1.18.1: the bench then kept shared-string state between runs.

### Deep
field() fast path in xlsx.c: when the text has no entity and its first and last bytes are printable ASCII, copy it while checking for quote, comma, CR or LF (QC table); anything else goes through the full path as before. In a text-heavy sheet where each shared string is used once, field() was 35% of the reader's instructions (callgrind). The sb2.js / sbb2.js benches re-run sst() before each timed sheet() so the plain-string flags start fresh, as in a real open.

## 1.18.1 · API 1 · 2026-11-05

### Quick
Faster row reading again: fixed tags checked 4 bytes at a time, row tags scanned 16 bytes at a time with SIMD, and the date digit check only on date cells. Sheets with many numbers and dates 4 to 14% faster.

### Details
Row reading step alone, time 1.18.1 / 1.18.0 (SIMD build), lower is better: Chromium 155 big 0.84, formulas 0.83, text 0.92; Firefox 158 0.78, 0.90, 1.00; WebKitGTK 2.52.6 0.82, 0.80, 0.83 (re-measured with the shared strings read fresh each run; the first figures kept state between runs). Whole open, first in a fresh page: 0.91 to 1.04; later opens (early-stop A/B): big 0.87 to 0.95, formulas 0.92 to 1.04, small 0.86 to 0.94, text about even (Firefox text across 5 runs 0.91 to 1.22, so noise in both directions).

### Deep
xlsx.c rowsPart: ld4()/C4() 4-byte compares replace startsWith for <row, <v>, </c>, </row>; RT class table for the row-tag scan, and in the SIMD build a 16-byte scan for > " ' < with popcount for quotes; the plain-digit check and date serial are computed in one loop and only for date-style cells. Found with a native build under callgrind (startsWith was 15% of instructions, the row-tag scan 12%).

## 1.18.0 · API 1 · 2026-11-05

### Quick
Warm-up after load: the first real Excel open in a page is 11 to 45% faster, because the reader already runs on fast code.

### Details
Browsers start WebAssembly on quick-to-compile code and switch to fast code only after it has done work. Shortly after load on a page (not in workers), zip-open runs the unzipper and the Excel reader on a made-up 3,000-row sheet (packed with CompressionStream) in 24 short steps, then opens three tiny made-up workbooks (stored zip) to warm the JavaScript side. Any expand or expandBlob stops it. First open 6 s after load, time 1.18.0 / 1.17.1, lower is better: Chromium 155 text 0.87, big 0.83, formulas 0.65; Firefox 158 0.86, 0.89, 0.78; WebKitGTK 2.52.6 0.75, 0.75, 0.55. An open right after load: 0.89 to 1.02.

### Deep
warmReader() and warmBook() in zip-open.js, started with setTimeout after load when document exists; OPENS counter stops it; skipped without CompressionStream. A warm-up of only the WebAssembly side gave 0.73 to 0.93; a single tiny open 0.88 to 0.98. The gain holds after the reader's 5 s idle release (checked 6 s after load), so it is code tiering, not memory already touched. Test hooks _warm(steps), _warmed().

## 1.17.1 · API 1 · 2026-11-05

### Quick
Row reading is faster: shared strings that need no quotes are copied straight through after first use, and the usual cell shape is read without the general attribute loop. Whole open 1 to 19% faster.

### Details
Row reading alone (WebAssembly sheet step, time new / 1.17.0, lower is better): Chromium 155 big 0.86, formulas 0.86, text 0.91; Firefox 158 0.89, 0.79, 0.88; WebKitGTK 2.52.6 0.83, 0.80, 0.80 (corrected: the first figures, text 0.63 to 0.65, came from a bench that kept shared-string state between runs). Whole open, first in a fresh page: 0.89 to 1.01; later opens (early-stop A/B, both orders): 0.81 to 0.99, Firefox big sheet even (0.94 one order, 1.06 the other).

### Deep
Three changes in xlsx.c rowsPart, stacked: a 256-byte class table for attribute-value and value scans; a per-string flag in the shared-string table (bits 30 and 29 of the length word; strings are capped below 512 MB) so a string that needs no entity decoding or quoting is copied 8 bytes at a time after its first use; and a straight read of <c r="B7" s="2" t="s"> (s and t optional, in that order) that falls back to the general loop on anything else. Tried and not kept: an 8-byte number copy plus a quick attribute-name check (0.99 to 1.04).

## 1.17.0 · API 1 · 2026-11-05

### Quick
Big sheets (4 MB or more unpacked) opened again in the same page are 3 to 35% faster; a second thread now unpacks while the main thread reads rows.

### Details
After the first big open in a page, zip-open starts one helper thread (built from a blob URL, no network). On later opens it unpacks the biggest sheet in 512 KB pieces and hands each piece over while the reader works on the one before. The helper closes after 5 seconds idle. Used for files in memory, Files read in pieces, and inside expandBlob helpers. Anything unusual falls back to the 1.16.0 path; the CRC and size are still checked at the end. Time 1.17.0 / 1.16.0, cloud, lower is better, later opens: files in memory 0.65 to 0.97, Files read in pieces 0.70 to 0.86, inside helpers 0.70 to 0.90; first opens 0.96 to 1.07 (1.16.0 against itself: 0.93 to 1.11); small files about the same.

### Deep
Two threads for big sheets. New resumable unzip (inflateBegin, inflateStep, inflateDone) and sheet reading (sheetBegin, sheetMore) in the WebAssembly reader. A dedicated helper thread gets the compiled module once, unpacks in 512 KB pieces with reused buffers, and the page copies each piece into reader memory, checks UTF-8 up to the last '<', and reads rows up to the last row start. The helper starts only after the first big open finishes (starting it during an open cost 10 to 31% on that open, WebKitGTK the most) and is used only once ready. Bad CRC or size skips the sheet with a note, as before.

## 1.16.0 · API 1 · 2026-11-01

### Quick
The unzipper now lives in the Excel reader's WebAssembly module, so the biggest sheet unpacks right where it is read: one copy and one block of new memory fewer. No API change; the separate inflate module is gone.

### Details
Whole open, bytes in memory, time vs 1.15.2. First open in a fresh page, two runs of 8 and 6 pages (big/formulas/text): Chromium 155 0.88-0.90/0.92-0.97/0.91-1.09, Firefox 158 0.86-0.97/0.86-0.91/0.94-0.98, WebKitGTK 2.52.6 0.82-0.87/0.83-0.91/0.97. Repeat opens, early-stop A/B forward and reversed (big/small/formulas/text): Chromium 0.94/0.99/0.94/0.97, Firefox 0.93/0.96/0.87/0.94, WebKitGTK 0.94/0.93/0.96/0.87. Size 42.0 to 46.0 KB gzipped. Upgrade: replace the file.

### Deep
After 1.15.2 a first open still cost about 36 ms more than an open that follows a small one. Fresh WebAssembly memory costs about 30 ms per 50 MB on first touch in all three browsers (grow and fill 50 MB: 35-51 ms; fill again: 11-13 ms), and a big first open touched the unzipper's memory (compressed bytes plus the 18 MB sheet) and then the reader's (another 18 MB plus the CSV). Now xlsx.wasm and xlsx-simd.wasm link xlsx.c with inflate.c (inflate.c without SIMD; NO_MEMFNS so the memset and memcpy come from xlsx.c), and bookJob's sink carries the reader instance: inflateWasm copies the compressed bytes into the reader's memory after the sheet's place and calls its inflate() straight into that place. Other entries use their own instance of the same module, so inflate.wasm (10.8 KB) is gone: modules 22.6 and 23.4 KB instead of 12.1, 12.8 and 10.8. Prototype with inflate.wasm kept (8 fresh pages): first open Chromium 0.88-0.97, Firefox 0.91-0.97, WebKitGTK 0.87-0.97; repeat opens 0.87-1.00. Production build (6 fresh pages): first open Chromium 0.90-1.09 (text 1.09; 0.91 in the 8-page run), Firefox 0.86-0.98, WebKitGTK 0.82-0.97; repeat opens early-stop A/B forward and reversed, new / 1.15.2 (big/small/formulas/text): Chromium 0.941/0.991/0.940/0.971, Firefox 0.932/0.964/0.871/0.944, WebKitGTK 0.937/0.933/0.958/0.869. Tests: 43 checks; the in-place path runs 11 times in them.

## 1.15.2 · API 1 · 2026-11-01

### Quick
The WebAssembly unzipper and Excel reader now work in short calls, so a browser switches to its optimized code partway through the first file instead of only at the next file. No API change.

### Details
First open in a fresh page, 10 pages per browser, time vs 1.15.1 (big/formulas/text): Chromium 155 0.64/0.80/0.79, Firefox 158 0.68/0.71/0.88, WebKitGTK 2.52.6 0.90/0.92/0.78. Repeat opens, early-stop A/B two rounds forward and reversed (big/small/formulas/text): Chromium 0.99/1.03/1.01/0.97, Firefox 1.03/0.99/1.03/0.99, WebKitGTK 1.00/1.00/1.02/1.05. Upgrade: replace the file.

### Deep
Chromium and Firefox run WebAssembly first on quick-to-compile baseline code and swap in optimized code only when a function is called again; there is no switch in the middle of a call (WebKit can switch mid-call). The unzipper and the sheet reader each made one long call per file, so a whole first open ran on the baseline code: in a fresh page the first open took about twice as long as the second (Chromium big file 260 vs 112 ms), and opening a small file first cut the big first open to 130 ms. Fix: inflate.c moves the codes of each deflate block into codes() (noinline), xlsx.c reads rows in rowsPart() and shared text in sstPart(), each returning every 256 KB so sheet() and sst() call them again. First open in a fresh page, 10 pages per browser, median, new / 1.15.1 (big/formulas/text): Chromium 155 0.64/0.80/0.79, Firefox 158 0.68/0.71/0.88, WebKitGTK 2.52.6 0.90/0.92/0.78. Each alone (6 pages): unzipper split mixed (Chromium 0.88-0.94, Firefox 0.74-1.23), sheet split 0.72-0.98; stacked best. Repeat opens, early-stop A/B, bytes path, two rounds forward and reversed (big/small/formulas/text): Chromium 0.99/1.10/1.01/0.97 (small rechecked in 4 runs: 1.00, 1.01, 1.02, 1.08, about 1.03), Firefox 1.03/0.99/1.03/0.99, WebKitGTK 1.05/1.00/1.02/1.05 (big rechecked: 1.00). Also tried: the same split for the UTF-8 check (Chromium first open 0.89-0.99, Firefox 0.91-1.18 noisy; not shipped yet, retesting); the WebAssembly unzipper for File entries over 4 MB compressed stacked on this (first open Chromium 0.82-0.99, WebKitGTK 0.80-0.93, Firefox 0.95-1.25; repeat open text 1.04-1.12 slower; not shipped, waiting on the maintainer's call). Tests: 43 checks, plus all checks with 64-byte pieces.

## 1.15.1 · API 1 · 2026-11-01

### Quick
The WebAssembly inflate now works out the CRC-32 itself, on each 32 KB of output while it is still in the cache (slicing by 16, the same tables as crc32.c; crc() export), instead of a separate pass over the whole entry afterward.

### Deep
The WebAssembly inflate now works out the CRC-32 itself, on each 32 KB of output while it is still in the cache (slicing by 16, the same tables as crc32.c; crc() export), instead of a separate pass over the whole entry afterward. Fuzz: 1,500 cases (random, repetitive, pattern; up to 2 MB; levels 0-9, all strategies): same bytes and the same CRC as Node's zlib. Early-stop A/B, bytes path, two rounds fwd+rev, new / 1.15.0, big/small/formulas/text: Chromium 155 0.999/0.966/0.970/0.982, Firefox 158 0.973/0.944/0.979/0.954, WebKitGTK 2.52.6 0.997/1.002/1.026/0.971. Also tried: the WebAssembly inflate for File entries over 4 MB compressed (read whole, then decode): big sheet 0.80-0.98 but Chromium text 1.05-1.15 slower; not shipped, waiting on the maintainer's call. Tests: 42 checks.

## 1.15.0 · API 1 · 2026-11-01

### Quick
New WebAssembly raw-deflate decoder (wasm/inflate.c rewritten): 64-bit bit buffer refilled 8 bytes at a time, one-lookup tables (11-bit literal/length, 8-bit distance, second-level tables for long codes), two literals per refill when they…

### Deep
New WebAssembly raw-deflate decoder (wasm/inflate.c rewritten): 64-bit bit buffer refilled 8 bytes at a time, one-lookup tables (11-bit literal/length, 8-bit distance, second-level tables for long codes), two literals per refill when they fit, matches copied 8 bytes at a time (a byte pattern for distance 1), and a fast loop without end checks while 8 input bytes and 274 output bytes remain; the careful loop handles the ends. Used for every in-memory entry (INFLATE_MAX was 4 KB compressed; now 1 GB), unpacking straight into bookJob's wasm reader when placing. Its memory is given back after 5 s idle once over 4 MB (instance dropped, compiled module kept), like SCRATCH. Raw decode in Node: 2.0-2.2x the old decoder and 1.2-1.9x Node's zlib (18 MB sheet 27 ms vs 59 old, 33 zlib). Early-stop A/B fwd+rev geomeans, new / 1.14.3, big/small/formulas/text: bytes (3 rounds) Chromium 155 0.88/0.71/0.95/0.97, Firefox 158 0.77/0.68/0.72/0.91, WebKitGTK 2.52.6 0.76/0.79/0.80/0.86; 2 helpers (2-3 rounds) Chromium 0.975/0.955/0.904/0.979, Firefox 0.888/0.896/0.988/0.932, WebKitGTK 0.771/0.855/0.862/0.892; File without helpers (1-3 rounds) Chromium 0.914/0.957/0.994/0.945, Firefox 0.894/0.886/0.906/0.958, WebKitGTK 0.798/0.895/0.809/0.785. Fuzz: 4,000 cases (random, repetitive, XML-like; levels 0-9, all strategies; bit flips, cuts, junk, short caps): same bytes and same -1/-2 answers as the 1.5.0 decoder. Tests: 42 checks; new: a 20 MB entry matches the browser stream and a too-small limit is skipped. The npm libdeflate wasm builds could not be run for comparison (sandbox rule on outside code), so the decoder is written from scratch.

## 1.14.3 · API 1 · 2026-10-31

### Quick
In-memory unzip (expand, and Files up to 16 MB) works out the CRC-32 on each piece DecompressionStream hands back, while it is still in the CPU cache, instead of one pass over the whole entry afterward (12-15 ms on an 18 MB sheet).

### Deep
In-memory unzip (expand, and Files up to 16 MB) works out the CRC-32 on each piece DecompressionStream hands back, while it is still in the CPU cache, instead of one pass over the whole entry afterward (12-15 ms on an 18 MB sheet). Also: the one character above U+00FF in the source (an ellipsis in a note) is now written as an escape, so a page that inlines zip-open stays 1 byte per character (round 33). Measured first: unzipping is 52-65% of a whole open, but DecompressionStream runs on the calling thread in all 3 browsers (35 ms inflate + 60 ms busy work = 95-111 ms), so overlapping unzip with parsing on one thread cannot help; dropped. Early-stop A/B, bytes path, fwd+rev geomeans (2 rounds; WebKitGTK formulas 4 rounds), new / 1.14.2, big/small/formulas/text: Chromium 155 0.986/0.961/0.995/0.941, Firefox 158 0.976/0.975/0.850/0.923, WebKitGTK 2.52.6 1.007/0.927/1.035/1.024. Tests: 41 checks; new: a DecompressionStream-sized entry passes with the right checksum and is skipped with a wrong one.

## 1.14.2 · API 1 · 2026-10-31

### Quick
A File read in pieces on the page (expandBlob without helpers, files over 16 MB) now also unpacks its biggest worksheet straight into the WebAssembly reader.

### Deep
A File read in pieces on the page (expandBlob without helpers, files over 16 MB) now also unpacks its biggest worksheet straight into the WebAssembly reader. The earlier no-gain reading (round 18, 0.96-1.19) was noise: every bench file was under 16 MB, so both builds read it whole into memory and ran the same code. With piece reads forced (_wholeMax 0), two rounds fwd+rev geomeans, new / 1.14.1, big/small/formulas/text: Chromium 155 0.91/0.89/0.90/0.91, Firefox 158 0.84/0.76/0.87/0.92, WebKitGTK 2.52.6 0.86/0.95/0.93/0.97. Tests: 40 checks; the placement test now expects a File read in pieces to be placed and checks it against the JavaScript reader (wasm off).

## 1.14.1 · API 1 · 2026-10-31

### Quick
The three built-in base64 wasm blobs (zip inflate kernel, small inflate, Excel reader with and without SIMD) now go through one unb64() that calls Uint8Array.fromBase64 when present, then the atob loop, then Node's Buffer; the same switch…

### Deep
The three built-in base64 wasm blobs (zip inflate kernel, small inflate, Excel reader with and without SIMD) now go through one unb64() that calls Uint8Array.fromBase64 when present, then the atob loop, then Node's Buffer; the same switch JS-modules PR 391 made in the other modules (decode 0.18x Chromium 155, 0.11x Firefox 158, 0.08x WebKitGTK 2.52.6 there). Helpers decode again on each start, so the gain repeats per helper. Whole-open A/B with 2 helpers (small, text), forward and reversed: Chromium 0.92-1.0, Firefox 0.78-0.89, WebKitGTK 0.99-1.0 (three pairs; noise, as expected, since the decode runs once per page or helper). Tests: 40 checks; new: a fresh copy with a stand-in Uint8Array.fromBase64 uses it and gives the same tables.

## 1.14.0 · API 1 · 2026-10-31

### Quick
Inside a helper, the biggest worksheet of 1 MB or more is now unpacked straight into the WebAssembly reader's memory too, as 1.13.0 does for zips already in memory.

### Deep
Inside a helper, the biggest worksheet of 1 MB or more is now unpacked straight into the WebAssembly reader's memory too, as 1.13.0 does for zips already in memory. The round-13 slowdown inside helpers came from that patch throwing the reader instance away after each workbook (measured alone as 5-20% slower), not from placing; 1.13.0 keeps the instance, and with it placing is faster in a helper as well. A File read on the page without helpers stays unplaced: measured 0.96-1.19 there (no gain). Early-stop A/B, two rounds each forward and reversed (geometric mean), new / 1.13.0 with 2 helpers, big/small/formulas/text: Chromium 155 0.80/0.94/0.95/0.93, Firefox 158 0.72/0.89/0.74/0.86, WebKitGTK 2.52.6 0.86/0.94/0.95/0.98. Tests: 39 checks; the placement test now also reads a File in pieces through the helper's source and checks it is placed and gives the same tables.

## 1.13.0 · API 1 · 2026-10-31

### Quick
The biggest worksheet of 1 MB or more is unpacked straight into the WebAssembly reader's memory when the zip is in memory (expand, and expandBlob without helpers for files up to 16 MB), so it skips a fresh buffer and a second full copy.

### Deep
The biggest worksheet of 1 MB or more is unpacked straight into the WebAssembly reader's memory when the zip is in memory (expand, and expandBlob without helpers for files up to 16 MB), so it skips a fresh buffer and a second full copy. The open holds the reader instance across its awaits; other opens meanwhile make their own. Not used for a File read in pieces or inside a helper: measured 10-25% slower there (round 13). Also measured: a fresh instance per workbook is 5-20% slower, so the instance is reused as before. Early-stop A/B forward and reversed (geometric mean), new / 1.12.0, big/small/formulas/text: bytes Chromium 155 0.90/0.83/0.87/0.91, Firefox 158 0.89/0.91/0.87/0.89, WebKitGTK 2.52.6 0.79/0.83/0.91/0.95; File without helpers Chromium 0.92/0.88/0.85/0.89, Firefox 0.95/0.89/0.88/0.90, WebKitGTK 0.91/1.02/0.91/0.90. Tests: 39 checks; new: placed sheet gives the same tables with shared text, a second sheet, inline text the wasm hands back (JS reads it from the wasm memory), four opens at once, and inside a helper (not placed).

## 1.12.0 · API 1 · 2026-10-31

### Quick
WebAssembly SIMD build of the Excel reader (wasm/xlsx-simd.wasm, built from xlsx.c with -msimd128 -DXL_SIMD), with the plain build kept as the fallback (chosen once: if the SIMD module does not compile, the plain one is used).

### Deep
WebAssembly SIMD build of the Excel reader (wasm/xlsx-simd.wasm, built from xlsx.c with -msimd128 -DXL_SIMD), with the plain build kept as the fallback (chosen once: if the SIMD module does not compile, the plain one is used). SIMD only where text runs are long: the shared-strings scan (16 bytes at a time for '<' and '&') and the UTF-8 check (16-byte ASCII step). The sheet loop stays plain: a first version that also scanned the sheet 16 bytes at a time was 15% slower in WebKitGTK on the formulas sheet (short runs). Node: shared strings 6.65 -> 2.83 ms on 6.3 MB, UTF-8 check -25%. Early-stop A/B, forward and reversed (geometric mean), new / 1.11.0, big/small/formulas/text: with helpers Chromium 155 0.99/0.98/0.97/0.90, Firefox 158 1.00/0.84/1.06 (rechecked: 0.96 and 0.78, so ~0.87)/0.91, WebKitGTK 2.52.6 0.95/0.96/0.95/0.95; without helpers Chromium 0.97/0.96/0.96/0.96, Firefox 1.00/1.01/1.00/0.92, WebKitGTK 0.98/0.97/0.93/0.87. Tests: the 8,000-case byte fuzz runs on the SIMD build and 4,000 cases on the plain build; a stubbed no-SIMD engine gets the plain reader with the same tables; all 3 browsers load the SIMD build and give the same tables as 1.11.0. Size: +12.1 KB raw wasm. Also tried this round and dropped: a fresh wasm instance per workbook (5-20% slower), unpacking the biggest sheet straight into wasm memory (faster without helpers, slower with them; patch kept in research).

## 1.11.0 · API 1 · 2026-10-31

### Quick
Excel read inside a helper when the caller passes workers (expandBlob).

### Deep
Excel read inside a helper when the caller passes workers (expandBlob). The whole workbook (parts, WebAssembly sheet reader, CSV) runs in one helper, always the same one so it stays warmed up; a helper that dies falls back to reading on the page. Same files, notes and limits (new test: book job really sent to a helper, a dying helper falls back, limits the same inside a helper). Laptop, 16 cores, helper / 1.10.0 (both with workers: 2), whole open: Firefox 160 200k rows 0.985, 60k 1.000, 6k 1.143 (7 ms sheet, 1 ms timer steps), formulas 1.047, text 1.050; Chromium 156 200k 1.014, 60k 1.177, 6k 0.960, formulas 0.983, text 1.111. Longest page freeze during an open, 1.10.0 -> 1.11.0: Firefox 119 -> 6, 57 -> 5, 7 -> 5, 21 -> 5, 27 -> 5 ms; Chromium 185 -> 6, 52 -> 6, 8 -> 6, 24 -> 6, 29 -> 6 ms. Cloud (4 cores) freeze on an 18 MB sheet: Chromium 408 -> 6, Firefox 342 -> 16, WebKitGTK 218 -> 9 ms. Owner approved shipping despite >5% on some sheets (card, 2026.10.31 7:28 PM ET). Tried and dropped: CSV back as moved bytes, unpacking parts side by side, both stacked.

## 1.10.0 · API 1 · 2026-10-31

### Quick
New WebAssembly Excel reader (wasm/xlsx.c, source and reproducible build shipped) reads sheet and shared-strings bytes straight to CSV, so the big sheet is never decoded to text; anything unusual falls back to the JavaScript reader. Fix: expandBlob helpers were closed by an orphaned idle timer while another open used them. No API change.

### Details
Early-stop A/B, whole expand() 1.10.0 / 1.9.0 (lower is better), cloud: Chromium 155 60k rows 0.365, 6k 0.335, 20k with formulas 0.383, 30k all-text 0.361; Firefox 158 0.300, 0.276, 0.300, 0.340; WebKitGTK 2.52.6 0.405, 0.415, 0.357, 0.521. Falls back for: not the usual shape, not strict UTF-8, UTF-16, inline strings, out-of-order cells, maxRows. Numbers JavaScript prints differently and non-whole dates are finished in JavaScript. One wasm instance reused, let go 5 s after the last workbook. Tests: every xlsx test also through the wasm reader, 8,000 random byte-level sheets in the suite (120,000 offline, 0 differences), helper-close regression test.

### Deep
Excel whole open 1.9 to 3.6 times as fast (48 to 72% less time) than 1.9.0 with a WebAssembly reader on raw bytes (cloud Chromium 155, Firefox 158, WebKitGTK 2.52.6), same output; helper idle-timer hang fixed. Results: js-modules-research/zip-open/RESULTS-xlsx-fast-rows-2026.10.31.md (rounds 7-8).

## 1.9.0 · API 1 · 2026-10-31

### Quick
Row reader reads cell attributes in place (no string per attribute), CSV quoting check by char codes for spaces and non-ASCII text, each shared text made CSV-ready once and numbers/dates never re-checked. Same output; no API change.

### Details
Early-stop A/B, 1.9.0 / 1.8.0 on workbook-to-CSV (lower is better), cloud: Chromium 155 60k rows 0.731, 6k 0.758, 20k with formulas 0.710, 30k all-text 0.937; Firefox 158 0.788, 0.824, 0.809, 0.878; WebKitGTK 2.52.6 0.685, 0.758, 0.873, 0.723. Alone: attributes in place 0.74-0.96, quoting check 0.87-1.03, quote-once 0.82-1.04; stacked beats each. New test: every text up to 4 characters from a 13-character tricky alphabet quoted exactly as the reference rule (inline, shared and formula-string cells).

### Deep
Excel reading 6 to 31% faster than 1.8.0 (cloud Chromium 155, Firefox 158, WebKitGTK 2.52.6), same output: attributes read in place, wider CSV quoting fast path, shared text quoted once. Results: js-modules-research/zip-open/RESULTS-xlsx-fast-rows-2026.10.31.md (round 6).

## 1.8.0 · API 1 · 2026-10-31

### Quick
Fast row reader for the usual <row><c><v> sheet shape, formulas skipped instead of falling back, plain shared strings read directly, whole-day dates worked out without Date; anything else falls back to the general reader. Same output; no API change.

### Details
Early-stop A/B, 1.8.0 / 1.7.0 on workbook-to-CSV (lower is better), cloud: Chromium 155 60k rows 0.334, 6k 0.353, 20k with formulas 0.331, 30k all-text 0.426; Firefox 158 0.394, 0.412, 0.554, 0.420; WebKitGTK 2.52.6 0.383, 0.389, 0.420, 0.304. Dropped after testing: direct CSV line building (WebKitGTK up to 1.41x slower) and a repeated-date memo (Firefox 1.24-1.60x slower). Tests: random-sheet differential (30,000 sheets incl. 9 formula shapes), 20,000 random shared-string lists, every whole-day date serial in both date systems.

### Deep
Excel reading 1.8 to 3.3 times as fast (45 to 70% less time) (cloud Chromium 155, Firefox 158, WebKitGTK 2.52.6; 60k, 6k, formula and all-text sheets), same output. Row reader + formula skip + shared strings + direct dates; per-cell scalars, plain-integer and csvCell fast paths. Results: js-modules-research/zip-open/RESULTS-xlsx-fast-rows-2026.10.31.md.

## 1.7.0 · API 1 · 2026-10-31

### Quick
Faster xlsx sheet XML scanner: quote-position cache, indexOf tag ends, hand-written attribute parser with regex fallback, text decoded only when needed. Same output; no API change.

### Details
Early-stop A/B, 1.7.0 / 1.6.0 (lower is better): laptop Firefox 160 60k rows 0.887 (0.856-0.963), 6k 0.797 (0.732-0.913); laptop Chromium 156 60k 0.762 (0.664-0.902, noisy), 6k 0.767 (0.685-0.778); cloud Chromium 155 0.711, Firefox 158 0.782, WebKitGTK 0.766 at 60k. Differential test of new vs old scanner on 40,000 random XML pieces.

### Deep
Faster Excel sheet scanner: laptop Chromium 23-24% faster, laptop Firefox 11-20% faster, cloud 22-29% faster; same output (40,000-piece differential test).

## 1.6.0 · API 1 · 2026-10-31

### Quick
One shared output buffer for text entries instead of a fresh buffer per entry; released after 5 s idle; concurrent opens never share it. No API change.

### Details
Paired A/B, 1.6.0 / 1.5.2 (lower is better), 12 rounds: laptop Chromium 156 bytes 0.86-0.98, File 0.91-1.02; laptop Firefox 160 (two runs) 0.93-1.00 except 400 small files from bytes 0.94 / 1.15 (ms-scale timings, range 0.84-1.22); cloud Chromium 153 0.82-0.92. Owner's pick: merge 1.6.0, laptop-check the 1.7.0 Excel reader first.

### Deep
Shared reusable output buffer for text entries: laptop Chromium 2-14% faster, laptop Firefox about even (one small-file case 0.94 and 1.15 in two runs), cloud 8-18% faster.

## 1.5.2 · API 1 · 2026-10-31

### Quick
Loading the file costs what it did before 1.5.0, and helpers stop holding memory when idle. No API change.

### Details
inflate.wasm (9.5 KB) split from crc32.wasm (back to 1,476 bytes), compiled the first time a 4 KB-or-smaller entry is opened; 2,000 tiny files still 1.4-1.9x faster than streams (Firefox 158 195 to 101 ms, Chromium 155 153 to 109, WebKitGTK 167 to 122). Helpers from expandBlob({workers}) close 5 s after the last call; idleMs changes it; restarting them cost nothing measurable in 3 browsers.

### Deep
A pre-sized output buffer was tried and dropped (WebKitGTK single 42 MB entry +26%, Firefox small File +23%).

## 1.5.1 · API 1 · 2026-10-30

### Quick
expandBlob without helpers reads a zip of up to 16 MB in one go instead of in pieces: 0.80 to 0.93x the time on a 9 MB zip of 5 CSV files, level with 1.3.1 expand. Bigger zips are still read in pieces, so they never sit whole in memory.

### Details
On the laptop, expandBlob without helpers took 1.13x (Firefox 160) and 1.28x (Chromium 156) the time of 1.3.1 expand on a 9 MB zip; the piece path (Blob slices, stream piped through DecompressionStream) costs more than one arrayBuffer read for a small file. Container, 9 MB zip, medians: Chromium 162 to 130 ms, Firefox 138 to 128, WebKitGTK 162 to 142. Threshold WHOLE_MAX 16 MB; opts._wholeMax (tests only) forces the piece path, and test/run.js now checks pieces and one-go give the same files and notes for every case.

### Deep
zip-open 1.5.1: expandBlob reads zips up to 16 MB in one go when no helpers are asked for. Container 9 MB zip: Chromium 155 162 to 130 ms (0.80), Firefox 158 138 to 128 (0.93), WebKitGTK 162 to 142 (0.88). 1.5.0 expand vs 1.3.1 expand: 0.98, 1.05, 0.99 (noise). Tests 27 pass, with a new pieces-vs-one-go check.

## 1.5.0 · API 1 · 2026-10-30

### Quick
Faster: entries of 4 KB or less (compressed) are unpacked by a small WebAssembly inflate, about 1.5 to 2.2 times as fast for thousands of tiny files. Module grows by 9.4 KB of WebAssembly. Same files, same notes.

### Deep
Wasm inflate for entries of 4 KB or less compressed: 1.5x to 2.2x faster on 2,000 tiny files in Firefox 158, Chromium 155 and WebKitGTK 2.52.6; larger entries unchanged. crc32.wasm rebuilt (10,927 bytes). 27 Node checks. Numbers: /mnt/project-files/js-modules-research/zip-open/RESULTS-tiny-entries-2026.10.30.md.

## 1.4.0 · API 1 · 2026-10-30

### Quick
New: `expandBlob`, `listBlob` and `readBlob` open a File or Blob in pieces, so a big zip never has to sit whole in memory. Same files, same notes. New: `{ workers: n }` unpacks big entries (2 MB and up) side by side in Web Workers: about 1.2 to 1.8 times as fast on a zip of several big files. Off by default. Checks: 700 damaged zips give the same answer from a File as from memory.

### Deep
expandBlob, listBlob and readBlob read a dropped File without holding the whole zip; optional workers for entries of 2 MB and up. Browser numbers (Firefox 158, Chromium 155, WebKitGTK 2.52.6): /mnt/project-files/js-modules-research/zip-open/RESULTS-stream-2026.10.30.md. 26 Node checks; 700 damaged zips give identical results from a File, memory and helpers.

## 1.3.1 · API 1 · 2026-10-26

### Quick
Fixed: a zip comment that contains end-record bytes no longer replaces the real directory; zips with extra bytes after the end record still open.

## 1.3.0 · API 1 · 2026-10-22

### Quick
The WebAssembly checksum now starts compiling in the background when the file loads; adds wasmReady() and wasmModule().

### Deep
Compile early: zip-open.js starts WebAssembly.compile for the 1,476-byte CRC-32 program when the file loads; the first big checksum only starts it. A checksum asked for before the compile is done compiles on the spot as before; with no WebAssembly the plain loop answers as before. New ZipOpen.wasmReady() (promise of true/false) and ZipOpen.wasmModule(). Same answers. Load plus first use, ms, old / new, median of 9 fresh pages, right after load / 250 ms later (bigger ratio is better): Chromium 155 7.4 / 7.3 and 7.7 / 7.7 (1.01x, 1.00x), Firefox 158.0 18 / 20 and 19 / 19 (0.90x, 1.00x), WebKitGTK 2.52.6 4 / 4 and 4 / 4, GNOME Web 46.5 5 / 4 and 8 / 5 (1.25x, 1.60x). A wash except GNOME Web; Firefox right after load was 2 ms slower in one run.

## 1.2.0 · API 1 · 2026-10-18

### Quick
Checking big files is about 1.3 to 1.7 times faster using a small WebAssembly checksum (same answers). Pages with a content policy need 'wasm-unsafe-eval'; without it the old code is used.

### Deep
WebAssembly CRC-32. The checksum that proves every unpacked file is intact now also runs as a 1,476-byte WebAssembly function (slicing by 16) embedded in zip-open.js, used from 1,024 bytes up, with the plain JavaScript loop as the fallback (crc32(bytes, true) forces it; ZipOpen.wasmAvailable() reports it). Time to checksum a 20 MB buffer, median of 3 passes of 7 rounds in rotating order, current JavaScript loop to WebAssembly, ms (lower is better; times faster, higher is better): ungoogled-chromium 155.0.8059.39-1 16.5 to 12.9 (1.28x, range 1.17 to 1.33x); Firefox 158.0 20 to 12 (1.67x, 1.58 to 1.71x); WebKitGTK 2.52.6 15 to 9 (1.67x, 1.67 to 1.88x); GNOME Web 46.5 16 to 10 (1.60x, 1.45 to 1.70x). 4 KB pieces: 1.35x, 1.54x, 1.55x, 1.42x. Same checksums: 1,860 of 1,860 identical in 12 of 12 browser runs, and the same on a page without the wasm permission (plain loop used). Plainly where little changed: pieces under 1,024 bytes use the plain loop (256-byte pieces tie, 0.93 to 1.06x); the first checksum of 1 MB on a fresh page is about the same (2 to 3 ms; in the two WebKit browsers wasm was about 1 ms slower, inside the timer rounding); opening a typical small zip or Excel file gains little because unpacking is the browser's own DecompressionStream. Cost: 27,468 to 31,479 bytes as written, 16,088 to 18,955 minified, 7,056 to 8,159 gzipped (smaller is better). Pages with a Content Security Policy need 'wasm-unsafe-eval' in script-src. Source wasm/crc32.c, rebuild wasm/build.sh, embed wasm/embed.py, both with --check. Not measured: a phone, Safari.

## 1.1.0 · API 1 · 2026-10-17

### Quick
The check on every unpacked file is about 3.9 times faster, so large zips open sooner. Same answers.

### Deep
The checksum check on every unpacked file is about 3.9 times faster: 2.97 to 0.76 ms per MB in Node 22.22, 2.89 to 0.74 in ungoogled Chromium 155 (3.9 times), 3.25 to 0.85 in Firefox 158 (3.8 times), 2.7 to 0.7 in WebKitGTK 2.52.6 and in GNOME Web 46.5 (3.9 times), measured on 20 MB (best of 3). At the 400 MB size limit that is about 1.2 s down to 0.3 s. It uses the 'slicing by 8' method (eight table lookups per eight bytes, reading whole words when the bytes sit on a 4-byte boundary). The answers are exactly the same: 814 checksums (every length 0 to 89 at every start position 0 to 8, 1 MB and 20 MB buffers, the standard test value) gave 0 different from a plain CRC, in Node and in all four browsers. The file grows by about 1.3 KB (26,143 to 27,468 bytes). Nothing else in the module changed.

## 1.0.0 · API 1 · 2026-10-17

### Quick
New module: opens .zip and Excel .xlsx files in the browser or in Node with no libraries, with every problem reported in plain words. Zip bombs are refused quickly.

### Deep
New module, cut from Netflow Map's file opener. It opens .zip and Excel .xlsx files in the browser or in Node, with no libraries: text files come out as text, every sheet comes out as a CSV table, and every problem is a plain-words note. Every limit is counted on the bytes that really come out, not on the sizes the zip claims. Measured in Node on a zip of 1 GB of zeros (0.97 MB on disk) whose header says 1,000 bytes: this module refuses it in about 0.05 s using about 47 MB, while fflate 0.8.3 took 3.8 s and returned a 1,000-byte file with no error. New compared with the Netflow Map original: `read(bytes, entry, limit)` for files that are not text, and a `textExt` option to choose which file endings count as text (before, the list was fixed). The Excel reader is bundled inside, so there is nothing else to include. 14 checks, about 2.6 s.
