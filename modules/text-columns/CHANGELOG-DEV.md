# text-columns developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.12.0 · API 0 · 2026-12-24

### Quick
parseParallel() uses the helpers from 4 MB on, running or not (issue 1063).

### Deep
parseParallel() uses the helpers from 4 MB on, running or not (issue 1063). Before, the first file under 14 MB (32 MB in WebKit, 9.5 MB of text in a .gz) was read on the page in one go, and as the helpers were then never started, so was every later one. Fresh page per read, middle of 6 (10 in Chromium), total and longest stop in ms, old to new. Airports 5 MB: ungoogled Chromium 156 76 to 94, stop 70 to 11; Firefox 158 63 to 88, 62 to 10; WebKitGTK 2.54.5 61 to 84, 53 to 9. Airports 8 MB: 123 to 142, 116 to 17; 87 to 83, 85 to 8; 99 to 141, 87 to 10. Airports 12.8 MB: 220 to 196, 202 to 20; 234 to 168, 203 to 9; 178 to 173, 160 to 9. Exoplanets 5 MB: 64 to 116, 58 to 10; 63 to 91, 61 to 9; 62 to 93, 52 to 8. Exoplanets 12 MB: 164 to 179, 155 to 10; 199 to 185, 195 to 15; 171 to 129, 150 to 8. The slower total was approved by the owner on a card, 2026.12.24 4:57 PM. minBytes: 14000000 gives the old way in Chromium and Firefox. The .gz floor moved with it and was not timed. Very big files: 634 MB opens in all three browsers with 4.1 to 5.3 GB of memory above the empty page (two columns only: 2.9 to 5.1 GB); 2.2 GB with two columns opens in Chromium and Firefox with 10.4 and 10.8 GB and loses the page in WebKitGTK. No page of ours opens files that big with this module, so no streaming mode was built.

## 0.11.4 · API 0 · 2026-12-24

### Quick
Fix 8 of the 12.24 bug hunt.

### Deep
Fix 8 of the 12.24 bug hunt. Speed level after repeats.

## 0.11.3 · API 0 · 2026-12-24

### Quick
Helpers now start for plain files from 14 MB on a first read in Firefox and Chromium (was 32 MB); WebKit keeps 32 MB. Same answers. minBytes still sets your own limit.

### Deep
The old 32 MB floor dates from when helpers sent text cell by cell; they now send one string per piece, so they pay off earlier. Floor set on pieces of wine reviews, exoplanets and taxi trips: level on wine at 14 MB (Chromium 89 against 89 ms, was 8 ms slower at 12 MB), sooner on the others. In WebKitGTK wine at 26 MB is still 15% slower on a first read (180 against 156 ms), so that floor stays; later reads there would gain 17 to 34%. First opens on four files it was not set on, before / after / Papa Parse 5.7.2, middle of 5, ms: long text 28 MB Firefox 679 / 445 / 827, Chromium 487 / 280 / 757; loans 24 MB 419 / 398 / 777, 354 / 239 / 586; online shop 20 MB 262 / 203 / 607, 178 / 127 / 554; long text 15 MB 329 / 300 / 506, 205 / 141 / 418.

## 0.11.2 · API 0 · 2026-12-24

### Quick
Helpers now send text that is not UTF-8 as one string too. A .gz file goes to the helpers from about 10 MB of unzipped text on a first read (was 32 MB). minBytes still sets your own limit.

### Deep
Two causes. (1) A piece that is not valid UTF-8 (Windows-1252, for example) went to the page as bytes and the page decoded every cell alone; the helper now decodes it once and sends one string, as it already did for valid UTF-8 (the positions count each bad sequence as the one U+FFFD it decodes to). (2) Helpers start while a .gz unpacks, so waiting for 32 MB of text was too late: now 9.5 MB on a first read, 7 MB in WebKitGTK once helpers run. First open on a brand-new page, ms, before / after / Papa Parse 5.7.2, middle of 5: online shop file (Windows-1252, 46 MB, never tuned on) zipped Chromium 958 / 405 / 1,177, Firefox 744 / 407 / 1,260, WebKitGTK 1,374 / 440 / 1,331; plain 1,142 / 318 / 1,066, 727 / 394 / 1,165, 1,219 / 327 / 1,117. Wine reviews saved as Windows-1252 (53 MB) before / after: zipped 877 / 468, 752 / 431, 977 / 540; plain 764 / 299, 646 / 446, 866 / 383. Zipped pieces of 13 to 20 MB (shop, wine in both encodings, airports, New York collisions), middle of 7: all 15 sooner, Chromium 8 to 43%, Firefox 11 to 41%, WebKitGTK 11 to 41%. Raising the .gz limit alone made the shop piece slower (Chromium 204 to 506), which is how cause 1 was found. Also fixed: with helpers, a cell starting with a byte order mark kept it while parse() drops it; both drop it now. New check tests/text-columns-bad-bytes-browser.js: 170 damaged files, 966 comparisons, none differ in the three browsers.

## 0.11.1 · API 0 · 2026-12-23

### Quick
A helper whose script had stopped was asked again and never answered; it is now left out and replaced.

### Deep
A helper whose script had stopped was asked again and never answered; it is now left out and replaced. Checked by tests/helper-start-fails-browser.js.

## 0.11.0 · API 0 · 2026-12-23

### Quick
parseParallel takes a .csv.gz file, Blob or bytes directly; one helper unpacks while the others read.

### Deep
parseParallel accepts gzip input (File, Blob or bytes, found by its first two bytes). One helper unpacks and the others read finished parts meanwhile; joined, wrong-length and very large files are unpacked on the page; damaged or cut-off files give a plain error. First read against unpacking on the page first: 9 to 34% sooner in 12 of 15 cases, level in 2, Airports in Chromium about 5% slower (191 against 182 ms). Files that are not zipped are level.

## 0.10.2 · API 0 · 2026-12-23

### Quick
WebKit: helpers share the page's compiled scanner, and the first big read uses two helpers fewer than there are cores. Cuts that land inside quoted cells are put right in the helpers.

### Deep
WebKit: helpers share the page's compiled scanner, and the first big read uses two helpers fewer than there are cores; later reads use all. Cuts of a File that land inside quoted cells are put right in the helpers (ops head and again) and only the pieces beside such a cut are read twice; the whole file used to be cut again on the page. ms, new against 0.10.1, first read on a brand-new page, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5: crash reports (line breaks in cells) 672 / 713 / 487 against 924 / 809 / 938; wine 333 / 275 / 302 against 325 / 305 / 548; airports 144 / 154 / 160 against 144 / 149 / 336; exoplanets (held out) 444 / 601 / 399 against 423 / 586 / 663; online shop (held out) 1,195 / 791 / 1,399 against 1,186 / 913 / 1,800 (Papa Parse 5.7.2 1,143 in WebKitGTK: a loss). Each part alone in WebKitGTK: sharing gives wine 478 and airports nothing; two helpers always gives the first read but wine later reads 361 against 283. Sharing is WebKit only: no gain elsewhere. Same cells as parse() in all three browsers.

## 0.10.1 · API 0 · 2026-12-23

### Quick
Accented text with helpers: all field positions of a piece are turned into UTF-16 positions in one WebAssembly walk (the existing u16map) instead of one plain JavaScript walk over the whole piece per text column.

### Deep
Accented text with helpers: all field positions of a piece are turned into UTF-16 positions in one WebAssembly walk (the existing u16map) instead of one plain JavaScript walk over the whole piece per text column. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 8 (0.10.0: 16): wine reviews 53 MB 329 / 252 / 257 against 0.10.0 685 / 507 / 556 and Papa Parse 5.7.2 634 / 578 / 712; airports 13 MB (held out) 157 / 119 / 152 against 278 / 230 / 228 and 504 / 602 / 536. Closes the wine loss to Papa Parse named in 0.10.0 (PR 1118). Files without accents level: SEC tags WebKitGTK 30 rounds with two copies each 71/76 against 73/74; collisions Firefox 648/654 against 673/644 in random order (an earlier fixed-order set read 733 against 694). 0.10.0 against 0.9.0 repeated: no real slowdown. Old bugs fixed: a piece or window whose first cell starts with a byte order mark cut that stretch's text a few letters off; columns picked by number out of file order kept numbers among text in a mixed column. Checks: 200 of 200 hard CSV checks and 482 reads (about 9 million cells) right in each browser. Open: a cell that starts with a byte order mark keeps it with helpers and loses it on one thread.

## 0.10.0 · API 0 · 2026-12-23

### Quick
parseParallel no longer falls back to the page for files with a quote mark in the middle of a plain field, or for a File with quoted line breaks at the cuts. No API change, same answers.

### Details
Middle of 6 runs, 4-core cloud machine, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, 0.9.0 raced twice to show the run-to-run spread. Made-up 1.5 million rows with stray quote marks: 417 / 356 / 306 ms against 516-529 / 444-509 / 564-582 for 0.9.0. Real NYC collisions file, 41 MB, line breaks inside quotes: 946 / 756 / 784 ms against 923-964 / 761-866 / 798-842, so about level; longest page freeze 158 against 704-725 ms (Chromium) and 124 against 592-703 (Firefox). SEC tags, airports and wine files: level with 0.9.0 within that spread.

### Deep
Files with stray quote marks or quoted line breaks at the cuts now use the helpers. Each helper follows the parse rules over its own piece (qend) when the count of quote marks does not settle it; before, a quote mark in the middle of a field sent the whole file to the page's own thread. A piece that ends inside quotes is reported at once instead of parsed, and the file is then cut only at line ends outside quotes. New tests: 48 mixed files from bytes and from a Blob, and the same error messages as parse() on broken files. Known loss: Papa Parse 5.7.2 reads the 53 MB wine reviews file 10% sooner in Chromium (577 against 646 ms) and in Firefox (496 against 552 ms), but holds the page for about half a second while it does (0.05 s or less here); in WebKitGTK it is slower (669 against 554 ms). 0.9.0 lost there too.

## 0.9.0 · API 0 · 2026-11-26

### Quick
Default helper count (warm() with no count, parseParallel without workers) now follows core-plan 1.0: real cores (threads / 2 from 8 threads up), at most half of the memory at 256 MB a helper, at most 8.

### Deep
Default helper count (warm() with no count, parseParallel without workers) now follows core-plan 1.0: real cores (threads / 2 from 8 threads up), at most half of the memory at 256 MB a helper, at most 8. Before it was min(threads, 8), so a 4-core, 8-thread laptop started 8 helpers; now 4. On 4-thread machines (the cloud test browsers) the count is the same 4 as before, so speed there is unchanged (same helper count, not re-timed); on 8 threads and more the speed change is not measured. A count you pass still wins.

## 0.8.1 · API 0 · 2026-11-22

### Quick
Faster text columns on wide files with many empty fields (the SBA file: 147,000 of 327,000 text fields are empty).

### Deep
Faster text columns on wide files with many empty fields (the SBA file: 147,000 of 327,000 text fields are empty). Empty fields are filled in without cutting a substring, and the column loop walks the field table by a fixed step. In the three browsers the 116-column SBA slice parses in 46.8 / 29 / 38 ms (Chromium / Firefox / WebKitGTK), the fastest of four parsers raced. Output is the same strings as 0.8.0.

## 0.8.0 · API 0 · 2026-11-22

### Quick
Non-ASCII text (any byte of 128 or more) was decoded one field at a time (about 0.3 microseconds each); now tc.c u16map turns the field positions into UTF-16 positions and the text is decoded once and cut as substrings (a byte order mark a…

### Deep
Non-ASCII text (any byte of 128 or more) was decoded one field at a time (about 0.3 microseconds each); now tc.c u16map turns the field positions into UTF-16 positions and the text is decoded once and cut as substrings (a byte order mark at a field start is still dropped, as before). Same strings on 30,000 random broken-UTF-8 tables and a new check in test/run.js. Also fixed: shareLater read every lazy column's values (so lazy: true built all strings at once); it now skips lazy columns. A/B against Papa Parse 5.4.1 (typed, given the decoded text), 8 MB slices of real files, median of 5 to 9 runs, ratio Papa/text-columns, Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: retail Latin-1 5.0/5.8/3.7 (0.7.1: 1.2/2.5/1.0); SBA 116 columns 3.6/2.9/2.1 (0.7.1: 1.3/0.8/1.2); SEC 5.4/4.9/4.6; NFL play by play 4.7/5.5/5.4; airport codes 2.9/2.6/2.6; world cities 3.7-4.0/3.9-4.7/2.4-2.6. Own time, 0.8.0 vs 0.7.1: retail 40 vs 158 ms Chromium, 45 vs 119 Firefox, 59 vs 160 WebKitGTK; SBA 43 vs 93, 28 vs 93, 51 vs 86. Tuned only on public dev data (NFL, airports, cities); retail, SEC and SBA were used to measure only.

## 0.7.1 · API 0 · 2026-11-21

### Quick
With `onPiece`, the 0.7.0 read switched the helpers to the page-joins-numbers way (join: false), which made the whole read 10 to 30% longer. Now join stays on: each helper still keeps its number columns for the parallel fill into the final arrays and, when `onPiece` is used, posts a copy (`peek: true`) of each number column for the piece event. Same pieces, same table.

### Details
15.2 MB, 400,000 rows, 5 columns, 4 helpers, whole read with onPiece against without, interleaved in one page, medians: Chromium 156 0.92 to 1.20 over three pages (about 0.96, noisy), Firefox 158 1.10 over two pages, WebKitGTK 2.52.6 1.01. 0.7.0 measured 1.09 in Chromium on the same page. First piece 28 to 36 ms.

### Deep
A copy made in the helper costs the helper, not the page, and the page receives the buffer without copying it. The alternatives: sending the original (the page then joins serially, the 0.7.0 cost) or asking the helper later (the helper frees its columns during the final fill, so a late ask can fail). Firefox keeps a 10% cost; the cause is not found (the copy is made off the page thread).

## 0.7.0 · API 0 · 2026-11-21

### Quick
`parseParallel(input, { onPiece(piece) })` (new, optional): as each helper answers, `piece` is `{ index, count, names, columns: [{ type, values }] }` (names only for piece 0). Number columns are Float64Arrays, text values are built when first read (read them inside the call). Pieces are a first guess: a column that is numbers in one piece and text in another is settled in the returned table, and `{ reset: true }` is sent when the file is read again or the call falls back to a direct read, so drop what you were given. A throwing callback rejects the call; a non-function is refused. With onPiece the helpers send their number columns to the page (the page joins them, the 0.6.0 way), so the whole read takes longer than without it; without onPiece nothing changes.

### Details
15.2 MB, 400,000 rows, 5 columns, 4 helpers running, Chromium 156: first piece after 27 to 61 ms, all four by 32 to 71 ms, the table after 92 to 216 ms (113 to 133 ms without onPiece: the page joins the numbers, so the whole read is about 10 to 30% longer). Firefox 158 first piece at 21 ms, WebKitGTK 2.52.6 at 29 ms.

### Deep
The helpers answer within a few ms of each other, so the gain is that the first picture can start at about a quarter of the read, not that pieces trickle in. Text columns are lazy per piece so a consumer that wants numbers only pays nothing for strings. The test (test/run.js) joins the pieces and compares every column with the returned table, with and without lazy.

## 0.6.5 · API 0 · 2026-10-31

### Quick
Embedded base64 decode uses Uint8Array.fromBase64 when present, falling back to the atob loop (or Buffer in Node).

### Deep
Embedded base64 decode uses Uint8Array.fromBase64 when present, falling back to the atob loop (or Buffer in Node). Same bytes: 20 of 20 embedded programs compared in Chromium 155, Firefox 158 and WebKitGTK 2.52.6. Decode time of all embedded programs, fromBase64 / atob loop: Chromium 0.18, Firefox 0.11, WebKitGTK 0.08 (cloud). Tests pass on both paths (Node 22 has no fromBase64, so the new path ran under a Buffer shim).

## 0.6.4 · API 0 · 2026-10-31

### Quick
After a parse with number columns of 262,144 rows or more, same-length number arrays are made and touched in idle time and reused by the next parse of the same shape; unused ones are let go after 4 s. opts.spare: false skips it. Same results.

### Details
The first write to a fresh big array costs about 0.7 ms per MB in every browser, and Firefox adds long pauses. Repeat parse of 45 MB, new/old (lower is better): Chromium 0.887 faster, Firefox 0.835 faster, WebKitGTK 0.905 faster; with helpers (parseParallel): Chromium 0.938 inconclusive, Firefox 0.914 ok, WebKitGTK 0.822 ok. 5 MB files (under 262,144 rows) take the same path as before: Chromium 0.982, WebKitGTK 1.000, Firefox 0.93-1.14 across runs, the same spread as an A/A run of the old build (0.94-1.00, one inconclusive).

### Deep
Spares are used in parseWindows, parseCore number columns, the parallel fill buffers and the join. Helpers pass spare: false. Uses requestIdleCallback (timeout 1 s), else a timer; touches one number per 4 KB. Holds up to one extra copy of the number columns for 4 s after a parse. Research: js-modules-research fresh-memory-first-touch notes, 2026.10.31.

## 0.6.3 · API 0 · 2026-10-31

### Quick
After a parse, repeats in low-variety text columns are merged in ~4 ms idle slices; parse speed unchanged; _shareLater:false skips it.

### Details
Owner's pick (share later, in idle time). Per text column: first 2,048 rows decide (at most 1 different value per 8 rows), at most 4,096 values kept, Map by value, requestIdleCallback (timeout 500 ms) else setTimeout, 4 ms slices checked every 256 rows. Helpers skip it. 16 MB CSV, Chromium kept heap 29.4 to 10.9 MB (repeating) and 25.6 to 15.0 MB (mixed); parse within noise in all 3 browsers; merge done after 35-163 ms (Firefox, WebKitGTK) and 0.6-1.1 s of idle time (Chromium); longest gap 5-9 ms (one WebKitGTK run 15 ms). Inline sharing during the parse was 30-56% slower and was dropped.

### Deep
Repeated text values merged in idle time after a parse: 42-63% less memory kept.

## 0.6.2 · API 0 · 2026-10-31

### Quick
No more long freezes while a big text file turns into strings.

### Details
fillSliced builds strings in steps aiming at 1.5 ms, yielding through a MessageChannel when 4 ms have passed (_sliceBuild:false = old way, _budget = ms); 8 and 16 ms budgets gave longer stalls and no faster totals. Number scratch = 8 bytes x rows (_numRoom:'fields' = old). idleTrim(ms): when over 16 MB, a fresh WebAssembly instance replaces the grown one after ms quiet, in the page and the helpers.

### Deep
the read probe (look once whether reading stalls the page, then read in 1 MB slices) was built and struck: the stall it targeted is the string build, and it cost up to 16% on number files. Windows (later the same day): parse() reads inputs of 8 MB or more in about 4 MB pieces cut after a line end outside quote marks, so the scanner's memory stays near 10 MB; a column that is numbers in one piece and text in another is read again as text there (same answers). Helpers window their own range. The first build searched for quote marks from each cut to the end of the file (slow on files without quotes); it now searches once. 45 MB: back to back and after idle within noise of 0.6.1 in 3 browsers. A 16 MB reserve after idle trim was tested too: no faster than trimming to zero on files over 16 MB, and windows make the trim unneeded.

## 0.6.1 · API 0 · 2026-10-31

### Quick
parseParallel: the helpers join the number columns, so the page no longer copies them (no new options). Against 0.6.0 with a picked file: Chromium 1.17 to 1.41x and its longest page stall 42 to 7 ms on a 45 MB number file; Firefox 0.97 to 1.17x; WebKitGTK 0.94 to 0.99x.

### Details
Round 6, idea C2. Helpers keep their number columns (op 'parse'/'read' with join); the page makes one zero-filled ArrayBuffer per number column (total rows x 8 bytes), splits the columns into one group per helper and runs one turn per helper: at each turn every helper gets a different group (moved, not copied), copies its rows in at its row offset and hands the group back. After the last turn the page wraps the buffers as the Float64Array columns. A helper that fails sends the call to parse() as before. Private switch `_join: false` = 0.6.0's page-side join. Also in the code, off by default: `_slice` (bytes) makes helpers read their range in slices (round 6 idea D, on a card). tests/text-columns-file-browser.js: 576 same-answer cases per browser (adds _join: false and 4 KB slices); times for 0.5.2, 0.6.0, C2 alone (bytes in), 0.6.1, and D stacked, 5 rounds, then 11 rounds of 0.6.0 vs 0.6.1 in Firefox and WebKitGTK.

### Deep
Wall ms 0.6.0 / 0.6.1 (longest stall): Chromium numbers 164/140 (42/7), mixed 227/161 (132/69), accented 263/223 (96/48); Firefox (11 rounds) numbers 120/103 (37/8), mixed 133/133 (98/85), accented 236/243 (142/138); WebKitGTK (11 rounds) numbers 135/140 (22/16), mixed 128/133 (61/59), accented 177/189 (52/50). C2 alone (bytes in, no File): mixed text Chromium 1.43x, else 0.21 to 0.95x; it needs A (helpers read the file) to pay off, as round 6 predicted. D (4 MB / 1 MB slices) stacked on 0.6.1: Chromium 0.69 to 1.14x of 0.6.0 (always slower than 0.6.1), Firefox 0.78 to 1.02x, WebKitGTK 0.81 to 1.01x, stall gains of 1 to 12 ms in WebKitGTK; from an in-memory Blob here, so the picked-file effect research saw is not reproduced on this machine.

## 0.6.0 · API 0 · 2026-10-31

### Quick
New: parseParallel takes a File or Blob (a picked file); each helper reads its own piece, so the page never holds the whole file. Old code is unaffected. Against 0.5.2 with a picked file: Chromium 1.11 to 1.21x, Firefox 1.01 to 1.27x, WebKitGTK 1.63 to 1.75x.

### Details
Round 5 pool study, idea A, stacked with 0.5.2's one-string text (idea B); the owner picked "Add File input" on its card. Each helper gets the Blob (posting a File does not copy it) and a byte range [a, b): it reads from a - 1 to past b, starts after the first line end at or after a - 1 (or at 0 after a byte order mark) and ends after the first line end at or after b - 1, so neighbors meet exactly; it widens the read 4x until it finds that line end. Quotes are checked after the parse (each helper counts its piece's quote marks, the page checks parity at every cut and at the end); a file whose cuts fall inside quotes is read again the 0.5.2 way. A piece whose text the page still has to cut (plain-ASCII text, or bytes that are not UTF-8) sends its bytes back, moved not copied; a column that is numbers in one piece and text in another is asked again with those bytes moved back to the helper and returned. `columns` by name reads the names from the first megabyte. Small files (under minBytes), no workers or an unusual delimiter: the page reads the file and goes the old way. Private switch `_file: false` = the 0.5.2 way. tests/text-columns-file-browser.js: 384 same-answer cases per browser (16 files x 6 option sets x 4 helper settings); then a 45 MB numbers file and 32 MB mixed and accented files as Blobs, 5 rounds, wall ms, page ms and the longest stall (1 ms timer).

### Deep
Wall ms, 0.5.1 way / A alone / B alone (0.5.2) / A + B (0.6.0): Chromium numbers 203/175/213/192, mixed 219/227/272/233, accented 1,143/1,209/343/282; Firefox numbers 177/136/199/159, mixed 217/156/202/159, accented 326/258/221/218; WebKitGTK numbers 226/143/252/150, mixed 229/144/268/153, accented 512/476/350/215. A alone is the fastest on numbers and mixed text in two browsers (B costs a little there), but only A + B fixes accented text, so they ship stacked. Page ms with A + B: 17 to 142 (0.5.2: 108 to 240). Longest stall with A + B: Chromium 41/146/73 ms, Firefox 35/118/83, WebKitGTK 24/68/48 (0.5.2: 78/168/123, 45/123/100, 66/87/58). Two bugs found by the new test before release: a piece read near the end of the file took the rest of the file as its own, and a piece's bytes could be lost on the number/text re-ask. Next (round 6): helpers join the number columns themselves (C2) and read in slices for WebKitGTK (D).

## 0.5.2 · API 0 · 2026-10-31

### Quick
parseParallel: helpers send a non-ASCII piece's text as one string plus positions; same answers, no new options. 32 MB accented: Chromium 4.8x, WebKitGTK 2.1x, Firefox even.

### Details
Round 5 pool study, idea B. Before, a helper built every string of a non-ASCII text column itself (each field decoded on its own) and the page copied millions of strings on arrival; in Chromium that made helpers slower than one thread (1,027 vs 739 ms). Now the helper asks parse for field positions in every text column (_off 2), decodes the piece once with a strict decoder (ignoreBOM, so positions stay exact), turns byte positions into UTF-16 positions in one pass per column (toUnits), and sends the text and positions; the page cuts substrings (the type-2 path that ASCII pieces already used). A piece that is not valid UTF-8 keeps byte positions. Plain-ASCII pieces keep the 0.5.1 way: sending their text from the helper measured 0.82x in Chromium. tests/text-columns-utf16-browser.js: 56 same-answer cases; wall and page ms, 7 to 13 rounds. Numbers 45 MB and plain mixed 32 MB: 0.97 to 1.09x (noise; same code path).

### Deep
Round 5 brief item 1 (idea B only). Idea A (helpers read their own piece from a File/Blob) needs a new input and is on the owner's card. Firefox accented: wall even (253 to 248 ms) but the page's own work grows 46 to 156 ms (substring cuts from one two-byte string); flagged in the card text.

## 0.5.1 · API 0 · 2026-10-30

### Quick
parseParallel default floor: 4,000,000 bytes when the helper pool already has enough helpers (warm() or an earlier call), else 32,000,000 as before. Warm, 4-16 MB: Firefox 0.58-0.99x, WebKitGTK 0.66-1.03x, Chromium 0.62-0.87x (one 1.23x). Cold first calls stay serial because starting helpers costs 30-130 ms (1.0-13x a serial parse at these sizes).

### Details
The owner chose 'Lower to 4 MB' on a card after the laptop measured 0.83x (Firefox 160) and 0.93x (Chromium 156) at 7.8 MB with helpers running. The container check showed a cold first call at 4-16 MB takes 1.0 to 13x the serial time, so the lower floor applies only once the helpers run; explicit minBytes still wins. Same answers: 387-file agreement test, 14 module checks, wasm/plain agreement in 3 browsers.

### Deep
text-columns 0.5.1: warm floor 4 MB. Container, 3 kinds (mixed, numeric, text-heavy) at 2/4/8/16 MB, medians of 7, parallel warm / serial: Chromium 0.83,0.81,1.23,0.77 | 1.03,0.86,0.85,0.75 | 1.01,1.10,0.87,0.62; Firefox 0.83,0.84,0.99,0.76 | 0.86,0.67,0.59,0.58 | 0.74,1.00,0.85,0.66; WebKitGTK 0.86,0.70,0.80,0.91 | 0.86,0.87,0.66,0.70 | 0.90,1.00,1.03,0.92. Cold first call / serial 1.0 to 13.6.

## 0.5.0 · API 0 · 2026-10-30

### Quick
New, opt-in: types option turns YYYY-MM-DD columns into dates (milliseconds) and true/false columns into booleans. Without it nothing changes.

### Deep
text-columns 0.5.0: types option (date, boolean), applied after parse and parseParallel; default output unchanged; not re-timed in browsers because default paths are untouched.

## 0.4.0 · API 0 · 2026-10-30

### Quick
New: columns can be a function that says yes or no for each column name. Nothing else changed; same speed.

### Deep
text-columns 0.4.0: columns accepts a function (name, index) -> bool; resolved on the main thread for parseParallel. No change to default paths. Numcol rewrite tried and dropped (no gain).

## 0.3.0 · API 0 · 2026-10-30

### Quick
New: `columns` reads only the columns you name; `lazy: true` cuts text strings only when read (or one cell with `get(i)`). Big files with quotes split faster; a 150 MB number file reads up to 3 times faster.

### Deep
text-columns 0.3.0: columns option, lazy text columns with get(i), wasm qscan (quote count in helpers), wasm gather, header decoded alone. Output identical to parse. See text-columns/RESULTS-lazy-2026.10.30.md

## 0.2.0 · API 0 · 2026-10-30

### Quick
New: `parseParallel` reads a big CSV in Web Workers and gives the same table as `parse` (up to 2.9 times as fast on number columns of a 150 MB file). `warm` and `closeHelpers` start and stop the helpers. Files under 32 MB are read directly.

### Deep
parseParallel, warm and closeHelpers: helpers scan the text on other threads (default from 32 MB); output identical to parse. Numbers: /mnt/project-files/js-modules-research/text-columns/RESULTS-parallel-2026.10.30.md. Node: 387 random files identical to serial.

## 0.1.1 · API 0 · 2026-10-27

### Quick
toRows() keeps a column named __proto__ as its own data, and a header with a repeated name now throws instead of silently dropping a column. Same speed.

## 0.1.0 · API 0 · 2026-10-26

### Quick
First version: reads CSV and TSV into Float64Array number columns and text columns with a WebAssembly SIMD scan (3 to 11 times faster than common parsers in the container), plain JavaScript fallback with the same answers.

### Deep
Importer built from round 1 queue item (placeholder fast-text-split, name chosen by the owner: text-columns). 200k rows x 6 columns 7.4 MB, container, unguarded: columns out 48/38/39 ms (Firefox/Chromium/WebKitGTK), d3-dsv 213/192/234, Papa Parse 339/440/382.

## 0.1.0 · API 0 · 2026-10-27

### Quick
First version: reads CSV and TSV into Float64Array number columns and text columns with a WebAssembly SIMD scan (3 to 11 times faster than common parsers in the container), plain JavaScript fallback with the same answers.

### Deep
Importer built from round 1 queue item (placeholder fast-text-split, name chosen by the owner: text-columns). 200k rows x 6 columns 7.4 MB, container, unguarded: columns out 48/38/39 ms (Firefox/Chromium/WebKitGTK), d3-dsv 213/192/234, Papa Parse 339/440/382.

## Version-to-version numbers moved from the README (2026-11-07)

The README compares against other products only; these old-version measurements are kept here.

- 32 MB with accented text, 4 helpers, against 0.5.1: Chromium 155 1,027 to 216 ms (4.8x), WebKitGTK 2.52.6 359 to 168 ms (2.1x), Firefox 158 even (253 to 248 ms; more of the work now happens on the page there).

- A picked file, 4 helpers, against 0.5.2 (reading the file on the page first): numbers 45 MB Chromium 155 1.11x, Firefox 158 1.25x, WebKitGTK 2.52.6 1.68x faster; mixed text 32 MB 1.17x, 1.27x, 1.75x; accented text 32 MB 1.21x, 1.01x, 1.63x. The page's own work falls to 17 to 142 ms (was 108 to 240 ms).

- A picked file, 4 helpers, against 0.6.0: numbers 45 MB Chromium 155 1.17x faster (longest page stall 42 to 7 ms), Firefox 158 1.13 to 1.17x (37 to 8 ms), WebKitGTK 2.52.6 0.96 to 0.99x (22 to 16 ms); mixed text 32 MB Chromium 1.41x (132 to 69 ms), Firefox 1.00x, WebKitGTK 0.94 to 0.96x; accented 32 MB Chromium 1.18x (96 to 48 ms), Firefox 0.97 to 0.98x, WebKitGTK 0.94 to 0.96x.

- : after a 45 MB number file the page holds 10.5 MB instead of 161 MB, and 4 helpers 45 MB instead of 120 MB, with times within noise

- A picked file, 4 helpers, longest page stall against 0.6.1: mixed text 32 MB Chromium 72-78 to 21-23 ms, Firefox 102-189 to 15-19 ms, WebKitGTK 65-73 to 16-17 ms; accented 32 MB Chromium 42 to 14-17 ms, Firefox 150-209 to 14-18 ms, WebKitGTK 50-55 to 16-19 ms.
