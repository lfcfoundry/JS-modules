# memory-compression developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 4.3.3 · API 4 · 2026-12-31

### Quick
memory-compression-read.min.js keeps only the functions its build samples use, and no sample was packed with check: true, so the checksum code was cut and every checked typed array was refused ('this part is only in the full file').

### Deep
memory-compression-read.min.js keeps only the functions its build samples use, and no sample was packed with check: true, so the checksum code was cut and every checked typed array was refused ('this part is only in the full file'). The samples now hold checked packs of every array type, rows and text; min/verify.js and test/min.js check them, damage included. memory-compression.js and memory-compression.min.js change only in the version line. Second fault, same cause: when a list of 131,072 to 2,097,152 numbers is packed in pages, Firefox and WebKit read all pages in one place (v3.js all(), chosen by the browser's own error fields); the build watched only Node, so that function was cut and those lists were refused there since that path was added. The build now also watches as Firefox and as WebKit (min/engine.js) and runs its held-out checks that way too. Packed data is unchanged.

## 4.3.2 · API 4 · 2026-12-31

### Quick
The checksum covered the values, not header byte 4 (the array type): 3 of 2,952 one-bit changes of a checked Float64Array packed with fast opened as another type.

### Deep
The checksum covered the values, not header byte 4 (the array type): 3 of 2,952 one-bit changes of a checked Float64Array packed with fast opened as another type. With check: true the type is now written a second time in the unused high 4 bits of header byte 5, same length; unpack() and view() refuse a mismatch. 4.3.1 and older ignore those bits and open the new data. Data packed before opens as before. Without check: true every byte is as before.

## 4.3.1 · API 4 · 2026-12-24

### Quick
Bug hunt fault 7: 466 of 2,000 odd lists refused before, 0 after, three browsers.

### Deep
Bug hunt fault 7: 466 of 2,000 odd lists refused before, 0 after, three browsers. memory-compression-read.min.js grows 59 bytes; other files unchanged apart from the version.

## 4.3.0 · API 4 · 2026-12-24

### Quick
packAsync() works in slices where it still ran as one long task, so the page stays responsive.

### Deep
packAsync() works in slices where it still ran as one long task, so the page stays responsive. Same packed bytes; some saves take up to 15 ms longer.

## 4.2.6 · API 4 · 2026-12-24

### Quick
Made-up functions were keyed by joined field names, so no fields and one field named '' shared a key; now keyed by JSON.stringify(keys).

### Deep
Made-up functions were keyed by joined field names, so no fields and one field named '' shared a key; now keyed by JSON.stringify(keys). From the 12.24 bug hunt; repeat in BUGS-js-modules.md #2.

## 4.2.5 · API 4 · 2026-12-24

### Quick
Data fault fix: whole numbers beyond 16,777,216 (up to the 32-bit signed limit) in an object column with short decimals were stored as 32-bit floats and came back rounded.

### Deep
Data fault fix: whole numbers beyond 16,777,216 (up to the 32-bit signed limit) in an object column with short decimals were stored as 32-bit floats and came back rounded. One added comparison per non-zero whole number in the column scan. New check in test/router.js. Bug hunt: 168 of 168 test lists changed on 4.2.4, 0 of 168 with the fix.

## 4.2.4 · API 4 · 2026-12-17

### Quick
core.pack writes big packs into one worst-case-sized buffer: 13-57% faster, up to 63 MB less peak memory, same bytes, no API change.

### Deep
memory-compression 4.2.4 (thread 'Ship lfc-pack 1.8.7 Save fix', from an outside code review lead). core.pack: when the worst case (header + input + 6 bytes per chunk + checksum) is over 8 MB, it writes into one array of that size instead of the kept buffer that doubles and copies, and cuts the end off with ArrayBuffer.prototype.transfer (slice where missing). Packed bytes unchanged: 450 cases (sizes 1 B to 33 MB; random, repeated, mixed, text, Float64, Int32; fast, small, check, chunk 4 KB and 1 MB, no wasm, no shuffle) byte-identical to 4.2.3, every result owns an exact-size buffer, 101/101 module checks, lfc-pack build check 14/14. Browser race 12.17 6:12-6:15 AM Eastern (4-core cloud machine, two copies of each build, rounds 2-8 of 8, order switched each round): 64 MB random bytes Chromium 156 138 -> 93 ms (-32%), Firefox 158 116 -> 50 (-57%), WebKitGTK 2.54.5 (no DMA-BUF) 90 -> 75 (-17%; rerun -13%); 16 MB Float64 -18/-21/-8%; 64 MB text -6/-9/-3%; 1 MB random (old path) -0/-6/+9% (rerun -2%; same build twice differs up to 10%). Peak page memory (VmHWM, fresh page, middle of 3): 64 MB random 373 -> 313 MB Chromium, 366 -> 351 Firefox, 502 -> 439 WebKitGTK; 64 MB text 262 -> 241, 351 -> 350, 391 -> 366. Chart /mnt/project-files/charts/memory-compression-one-buffer-pack-2026.12.17.png; files lfc-pack-2.0-rebuild/stage1-2026.12.11/mc-onealloc-2026.12.17/.

## 4.2.3 · API 4 · 2026-12-13

### Quick
Reject malformed later gzip members and avoid an extra output allocation for a single member; API unchanged.

### Details
Concatenated output is assembled incrementally within maxSize; no packed-format change.

### Deep
A gzip member with 1F 8B magic but a truncated fixed header or unsupported compression method after a valid member previously caused gunzip to return partial output; it now throws a MemoryCompression error. A one-member gunzip previously allocated and copied a second output buffer; it now returns the inflater's output directly. For concatenated members, output grows incrementally instead of retaining every decoded member until a final join. Node v26.15.0 checks passed: core 29/29 with WebAssembly and 29/29 with WebAssembly disabled, minified-bundle parity 6/6, and read-only held-out checks 3,389/3,389 each with generated evaluation allowed and forbidden. Browser and performance checks were not run; peak-memory reduction was not benchmarked.

## 4.2.2 · API 4 · 2026-12-12

### Quick
gunzip reads concatenated members and rejects bad optional header checksums; the one-shot API stays the same.

### Details
gunzip joins all concatenated members, validates optional FHCRC, and applies maxSize to the combined output. No packed-format change.

### Deep
The one-shot gzip reader previously returned only the first member of a concatenated gzip file and accepted an incorrect optional header checksum. It now joins valid members, enforces maxSize across the combined output, and rejects an incorrect FHCRC. Four focused Node cases cover concatenated members, combined maxSize, valid FHCRC, and corrupted FHCRC. The core test passed 27 checks and the minified-bundle parity test passed 6 checks. The minified build held-out checks passed 3,389 cases with generated evaluation and 3,389 without it. Node v26.13.1. Browser and performance checks were not run; no speed claim is made.

## 4.2.1 · API 4 · 2026-12-11

### Quick
Fix.

### Deep
Fix. memory-compression 4.2.0 put its two swapFast() state variables (SWAP_BUDGET, SWAPV3) in src/v3.js and read them from src/picker.js. lfc-pack's build.py wraps v3.js in a closure of its own, so a fresh lfc-pack build from 4.2.0's src threw 'ReferenceError: SWAPV3 is not defined' in the picker: it could not read V3 number pages ('an adaptive number array is damaged') and its saves silently fell back to the 2.x blocks (a 65,536-value decimal page 215,108 B instead of 82,383 B). The shipped lfc-pack 1.8.4 was built before 4.2.0 and was never affected; memory-compression.js 4.2.0 itself was sound. 4.2.1 moves the two variables to src/picker.js; memory-compression.js behaves and writes exactly as 4.2.0. Checked in Firefox 158.0, ungoogled Chromium 156.0.8078.79 and WebKitGTK 2.52.6 (one at a time): the module's own 92 + 17 page checks pass; 6 column shapes x 4 option sets written by 4.0.2, 4.1.0, 4.2.0 and 4.2.1 are byte-identical and every version reads every other's files exactly; swapFast() output identical to 4.2.0; a fresh lfc-pack build from 4.2.1 writes the same page bytes as shipped lfc-pack 1.8.4 and both read each other (354 of 354 checks per browser). Speed, same-vs-same, medians: Chromium 31 rounds twice: save 34.6/34.3 vs 35.2/34.5 ms, read 6.3/6.3 vs 6.3/6.2 ms (level, within 2%); Firefox and WebKitGTK 9 rounds: save 34 vs 37 and 39 vs 42 ms, read level. New Node check test/lfc-pack-build.js (in tests/kits.js) builds lfc-pack from this src and fails when lfc-pack's copy and this module write or read different bytes (on 4.2.0's src: 12 of 14 checks fail).

## 4.2.0 · API 4 · 2026-12-11

### Quick
4.2.0: new swapFast(bytes, opts): packs a saved value again with kind 10 (fast-read) pages wherever a page is at most 1.5 times its compact page; other pages are copied from the earlier bytes. Save, default files and every existing option write the same bytes as 4.1.0. Swapped files need 4.1.0+ to read.

### Details
Meant for idle time after a Save (the owner's pick on the Dec 10 card "Swap in fast pages when idle"). Pass the options the bytes were saved with. Every V3 column read on the way in is kept; each column packed on the way out takes the earlier column it was read from (the same array: pages copied without a check), else the first unused one with the same count whose first page reads back to the same values (then each page is copied only when its values read back bit for bit, else packed as usual). A kind 10 page is tried only when a 4,096-value first look (16 runs of 256) fits the budget with 10% to spare, and kept only when at most 1.5 times the compact page. WebAssembly and plain JavaScript give the same bytes; swapping twice changes nothing. Plain byte containers come back unchanged; small mode files come back the same. Reads after it, 3 browsers, 7 test + 4 held-out taxi columns: 17 to 34% faster; files +11%; the idle step 1.1 to 1.3 times a Save. Arrow still reads faster in 5 of 6 browser/column groups (Firefox held-out: 3.74 vs 3.96 ms, ours faster).

### Deep
Tried and dropped on the way (Dec 10): fast pages mixed in at Save (Save 1.9 to 2.1 times as long), unpacking and packing everything again in the idle step (about 2 Saves), 8 side-by-side lanes for the compact reader (SEC 7 to 13% faster, retail up to 16% slower, format change), 64/128-value fast blocks (no smaller), dictionary pages with packed indexes (bigger), one-stream SEC pages (1.22 times the size for 4 to 13%). The SEC column keeps the read gap to Arrow: its fast pages are 1.72 times its compact pages, over the 1.5 budget. Measured Dec 11 (7 test + 4 held-out taxi columns, median of 9 runs, one browser at a time): reads with eachPage() after swapFast(), test/held-out ms, Chromium 156 8.10->6.74 / 5.34->3.73 (Arrow 4.70 / 3.01), Firefox 158 7.56->5.98 / 5.70->3.74 (Arrow 4.58 / 3.96), WebKitGTK 2.52.6 7.76->6.12 / 5.50->3.92 (Arrow 4.34 / 2.76); files 3.24 -> 3.61 MB (Pcodec 3.61, DuckDB 4.95, Parquet 5.44, Arrow 19.8); idle step vs Save over 11 columns Chromium 110.7 vs 94.8 ms, Firefox 104.6 vs 95.2, WebKitGTK 136.8 vs 108.3. Save bytes identical to 4.1.0 on 33 of 33 column/option cases; swapFast values exact on all 11 columns; WebAssembly and JavaScript give the same bytes.

## 4.1.0 · API 4 · 2026-12-05

### Quick
4.1.0: new pack option fastRead (kind 10 bit-packed pages, WebAssembly SIMD reader) and new eachPage(bytes, fn); default files and reads unchanged; fastRead files need 4.1.0+.

### Details
fastRead: true on pack() stores Float64Array number columns as kind 10 pages: blocks of 256 values, one bit width each, base or steps, 4 lanes read 4 numbers a step with WebAssembly SIMD; decimals by a power-of-ten scale, round whole numbers without their trailing zeros, at most n/16 values kept aside.
eachPage(bytes, fn) hands each page to fn(values, start); the page is valid only until fn returns.
Full race, 11 number columns (4 held-out taxi), same input for all, read and use: Chromium 156 9.5 ms vs Arrow 8.8, Pcodec 52.3, Parquet 127.0, DuckDB 161.8; Firefox 158 8.9 vs Arrow 9.0; WebKitGTK 2.52.6 8.1 vs Arrow 7.9. Default 4.0.2 files 25 to 30 ms.
Files: fastRead 4.74 MB, default 3.09, Pcodec 3.44, DuckDB 4.72, Parquet 5.18, Arrow 18.89. Save: fastRead 125 to 142 ms, default 114 to 129, Pcodec 191 to 214.
Default files: same bytes; reads level or faster.

### Deep
Requested by the owner. Kind 10 fastRead pages (pack opts.fastRead) and eachPage(). Reader bt3.c kind 10 SIMD128 loop (build -O3 -msimd128), JS fallback unpackedPage gives the same values; packer v3_pk10 in bt3e.c, byte-identical to packedPage() in v3.js. Kind 9 offset loops without ig/ib math (same bytes, about 6% faster). Compiled reader module kept after trim(). Clean read race (rb4, 8 ms pauses): eachPage+use beats Arrow read+use in all 3 browsers on 7 test and 8 held-out taxi columns (e.g. Chromium 3.9 vs 4.5 ms, Firefox 3.9 vs 5.6, WebKitGTK 4.0 vs 5.9 on test columns). Full race (race9u, DuckDB threads running): Chromium 9.5 vs 8.8 (8% behind), Firefox level, WebKitGTK level. Tried and dropped: 8-stream tANS, page helpers in threads, mask tables, lanes Huffman rebuild (slower), patched widths (estimate 4.7% smaller, not built). Trap: Chromium runs an eachPage callback made per call that writes a captured variable several times slower.

## 4.0.2 · API 4 · 2026-12-05

### Quick
4.0.2: idle-time spare result array (as pcodec-js 1.6.2) in picker.js unpackRun for V3 columns of 131,072 to 1,048,576 values (1 to 8 MB): after a big read the page makes and touches one Float64Array of that length when idle (requestIdleCa…

### Deep
4.0.2: idle-time spare result array (as pcodec-js 1.6.2) in picker.js unpackRun for V3 columns of 131,072 to 1,048,576 values (1 to 8 MB): after a big read the page makes and touches one Float64Array of that length when idle (requestIdleCallback, else setTimeout 0), dropped after 4 s unused; the next read of that length fills it. Same bytes and values. Fast gate v2, 4 rounds, reads with 8 ms pauses vs 4.0.1 (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6): COVID deaths -36.5/-32.7/-9.4%, confirmed -34.7/-31.9/-8.2%, SEC -10.4/-11.8/-1.2%, SBA -36.7/-40.3/-9.9%, held-out city code -24.7/-24.9/-10.5%; A/A 3.2%. Back-to-back reads and retail (under 1 MB) within 2.3%. Paired gate vs Pcodec (pcodec-js): our read time 63-87% of Pcodec's on SEC and SBA; the 4.0.1 race's 3 Pcodec read losses were race noise. Requested by the owner.

## 4.0.1 · API 4 · 2026-12-05

### Quick
4.0.1: reader only.

### Deep
4.0.1: reader only, same bytes and values (19 columns + held-out; 101/101 tests incl. full fuzz). (1) Kind 9 (context table) read loops moved into small noinline functions (tans9B + existing aPlain/aDelta). (2) A new result of 131,072+ values is read page by page into one wasm region and returned as a copy-made Float64Array (no zero fill), only where engine errors carry line (JavaScriptCore) or lineNumber (SpiderMonkey); Chromium makes fresh arrays lazily and lost 2-4% that way (6 rounds, A/A 1.4%), so it keeps the page-by-page path; under 1 MB Firefox makes fresh arrays faster than copies. Fast gate v2, 4 rounds, vs 3.0.10 (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6): COVID confirmed -3.8/+0.3/-5.7%, deaths -7.6/-9.5/-23.7%, SBA -0.2/+2.6/-5.9%, held-out city code +1.4/+1.2/-6.8%, SEC +1.9/-1.7/-7.7%, retail quantity -2.8/-0.4/-0.3%. A/A largest 1.7%. Dropped (slower or level in browsers): packed bin table (+5..11%), table lookups in the first pass (+3..6%), simpler offset loops (level). Requested by the owner.

## 4.0.0 · API 4 · 2026-12-04

### Quick
V3 page kind 9 (context tables).

### Deep
V3 page kind 9 (context tables). Full numbers below.

## 3.0.10 · API 3 · 2026-12-03

### Quick
pager option coldMode: 'small' (opt-in, owner card 12.3) and cool({ mode: 'small' }): idle pages are repacked in small mode instead of balanced.

### Deep
pager option coldMode: 'small' (opt-in, owner card 12.3) and cool({ mode: 'small' }): idle pages are repacked in small mode instead of balanced. Held-out record pages of 2,048 rows (COVID, retail, SBA, SEC): 1.0 to 6.9% fewer bytes than balanced cooling (3.6% overall); a cooled page opens 1.0 to 2.5 times slower (about 0.1 ms); the background repack takes 2.3 to 3 times longer. Default unchanged. The background worker path checked in all three browsers (rows exact). No format or pack change.

## 3.0.9 · API 3 · 2026-12-03

### Quick
Faster bin choosing in the V3 number packer; same bytes, no API change.

### Details
wasm/v3/bt3e.c dpBins: ln - lg(c) from a table when the units are many for their values (K*K > 4C + 64).
V3 pack of 512-value pages 12-24% faster in the 3 test browsers; 2,048 to 65,536-value pages unchanged within noise. Output hash identical on all SBA number columns cut to 512, 5,114 and 16,384 values.

### Deep
dpBins (the bin choice DP in the V3 WebAssembly packer) looked up lg(c) inside its K^2/2 loop; it now reads ln - lg(c) from a table built once per call when K*K > 4C + 64 (C = the units' total count), so the same numbers come out and the bytes are unchanged (output hash checked natively on all SBA number columns at 512, 5,114 and 16,384 values). Callgrind instructions: -24% at 512 values, -6% at 5,114, -3% at 16,384. Browsers, warm V3 pack: 512-value pages 12-24% faster, larger pages within noise. Tried and dropped: narrower radix digits for short sorts (no gain), a width-based prune (never fires). Tested in: Firefox 158, ungoogled Chromium 156, WebKitGTK 2.52.6.

## 3.0.8 · API 3 · 2026-12-03

### Quick
PR 988 (requested by the owner; retest of PR 984, which is closed).

### Deep
PR 988 (requested by the owner; retest of PR 984, which is closed). Page reader (wasm/v3/bt3.c): the batch loop of bins() calls small noinline functions (tANS decode, one per action). Unpack, held-out mc-rivals columns vs the 3.0.6 reader: WebKitGTK ZIP -13.3%, SEC -10.4%, COVID confirmed -7.9%, deaths -6.4%, SBA -7.3% (3 alternating launches each); Firefox -1.5..+0.8% (fast gate, 2 rounds); Chromium -1.2..+2.8% (fast gate, 4x work, 3 rounds x 15; A/A -0.6..+1.6%). opts.into: V3 number arrays are read straight into the caller's Float64Array (was fresh array + copy). With into reused vs the new reader alone (4x work): Chromium -39.8..-55.9%, Firefox -40.8..-58.9% (2 rounds each), WebKitGTK -19.4..-35.9% (2 launches each). Plain unpack: Chromium -0.5..+1.0%, Firefox -5.5..+1.4%, WebKitGTK -6.8..+0.2% (A/A copy -3.4..+8.9%, quiet recheck). Dropped: byte copy and whole-column wasm slice (no win). PR 984 encoder split: no pack win, Firefox SEC +4.9%. Same bytes: 104/104 round trips, 98/98 into checks, 60/60 damaged cases like main; all module tests pass. Behavior change: on damaged data into may hold some new values. Full report: SPLIT-LOOPS-RETEST-2026-12-02.md in the module's run notes.

## 3.0.7 · API 3 · 2026-12-03

### Quick
3.0.7: pages over 8,192 values build their bins from coarser starting groups (each up to 1/128 of the 4,096-value sample instead of 1/256), so the bin search has about half the groups to weigh (owner card: speed for size).

### Deep
3.0.7: pages over 8,192 values build their bins from coarser starting groups (each up to 1/128 of the 4,096-value sample instead of 1/256), so the bin search has about half the groups to weigh (owner card: speed for size). Format and decoder unchanged; WebAssembly = JavaScript bytes on 124 held-out and edge cases. Sizes vs 3.0.6: held-out mc-rivals +0.24% (covid-confirmed +0.55%, sec +0.25%, sba-zip +0.13%, retail and sba +0.00-0.02%); FHIR training +0.31%. Pack speed vs 3.0.6 (median ratio, 24 interleaved rounds, about 100 ms of work a reading, identical-copy arm in brackets): Chromium sba-zip 0.946-0.948 (0.997-1.014), sec 0.981-0.983, covid-confirmed 0.956-0.997, covid-deaths 0.991-0.994; Firefox sba-zip 0.941-0.947 (0.987-1.015), sec 0.971-0.989, covid-confirmed 0.964-1.000; WebKitGTK sba-zip 1.000 (1.019), sec 0.971, covid-confirmed 1.017, covid-deaths 1.010 (within noise).

## 3.0.6 · API 3 · 2026-11-29

### Quick
3.0.6: three packer cuts: a finer second-level table in binIdx, bin widths up to the next bin's start on pages over 8,192 values (no largest value tracked per bin), and a direct last-place table for lookback when the values span under 4n. Same format; no API change.

### Deep
3.0.6: (1) binIdx's second level now splits a crowded power-of-2 bucket into up to 2^14 parts (was about 4 per bound, at most 2^12), so bins crowded around one center (money and count columns) no longer fall back to a search: on COVID confirmed 65% of values searched, now none (same bytes). (2) Pages over 8,192 values give each bin the width up to the next bin's start (the last up to the page maximum from sampleBins), so binIdx tracks no largest value; small pages keep exact widths. Sizes vs 3.0.5: training +0.015% (93 bytes in 617,755), held-out +0.001% (63 in 5,536,397), edge cases +2 bytes. JavaScript mirrors it (sampleBins returns the maximum). (3) Lookback: when the page's values span under 4n (one consecutive step that long rules it out without a pass), the last place of each value comes from a direct table instead of the hash (same answers, same bytes). WebAssembly = JavaScript bytes on 246 cases. Browser A/B (3.0.5, identical copy, new; 36 interleaved rounds x 3 repeats, medians), Chromium/Firefox/WebKit: held-out COVID confirmed 0.89/0.88/0.86 (identical copy 1.00/1.01/1.01), SEC 0.93/0.93/0.93 (0.98/1.01/1.02), COVID deaths 0.95/0.97/0.96 (0.96/1.01/1.03), SBA ZIP 0.98/0.95/0.96 (1.01/1.00/1.02), SBA 1.01/0.99/0.98, sorted SEC 0.99/0.99/0.96; training proc.end 1.00/1.03/0.99, enc.end 1.01/1.04/1.00, sorted obs.value 1.00/1.00/0.99. Tried and dropped: reusing the page before's bins (the check cost more than it saved), widths to the next bin on every page (+1.4% training).

## 3.0.5 · API 3 · 2026-11-29

### Quick
3.0.5: pages over 8,192 values take their bins from the 4,096-value cut sample (sampleBins) instead of exact unit counts; each value's bin, the counts and each bin's largest value come from one pass (binIdx). Same format; packed bytes differ slightly from 3.0.4. No API change.

### Deep
3.0.5 (owner card "Redesign the bins back end"): sampleBins builds units from the sorted sample (counts scaled to n), keeps a zero-width unit for a frequent value with an empty unit after it, stretches every other unit up to the next unit's start, starts the first at the page minimum and ends the last at its maximum, then runs the same bins search (dpBins). Bin widths come from the values each bin really holds; empty bins are dropped. binIdx: a table from v minus the second bound when that span is under 4n, otherwise a table per power of 2 with a second level (the old cut-unit lookup). The old full-count units path, its unit-to-bin map and the lookup in the tANS pass are removed (bt3e.wasm 49,649 -> 46,604 bytes); JavaScript mirrors it (sampleBins in src/v3.js), WebAssembly = JavaScript bytes on 246 cases. Sizes vs 3.0.4: training +0.027% (167 bytes in 617,588); held-out +0.027% (1,489 in 5,534,908; largest h-sec-sorted +0.2%); 71 edge-case files +0.01%. Browser A/B (3.0.4, identical copy, new; 36 interleaved rounds x 3 repeats, medians), Chromium/Firefox/WebKit: held-out COVID deaths 0.86/0.85/0.86 (identical copy 1.02/1.01/1.03), SBA ZIP 0.96/0.95/0.95 (1.01/0.99/1.00), SEC 0.97/0.93/0.93 (0.99/0.94/0.98), SBA 1.03/0.99/1.04 (1.02/0.95/1.01), sorted SEC 0.99/1.00/0.98; training sorted FHIR obs.value 0.98/1.01/1.01, cond.onset 1.02/1.01/1.04 (0.99/0.99/0.94). Tried and dropped: bins from the unscaled sample (+2 to +8% size), sample widths without stretching (+2% on ZIP), a shortcut search assuming monotone splits (+0.9%), an exact early stop of the search (no gain), a count table in binIdx (slower in all 3 browsers), log-spaced and fixed-depth tables (slow on SEC values crowded around one center).

## 3.0.4 · API 3 · 2026-11-29

### Quick
3.0.4: pages of 16,384 or more values whose values come in runs (2 or more on average) take the runs (or dictionary) way and skip the slower decimal ways of plan0 (WebAssembly and JavaScript alike; owner card).

### Deep
3.0.4: pages of 16,384 or more values whose values come in runs (2 or more on average) take the runs (or dictionary) way and skip the slower decimal ways of plan0 (WebAssembly and JavaScript alike; owner card). Sizes vs 3.0.3: training unchanged; held-out +22 bytes in 6,647,853 (h-covid-sorted +0.03%); 60 edge-case files +0.027% (one made-up file +0.8%). WebAssembly = JavaScript bytes. Browser A/B (3.0.3, identical copy, new; 36 interleaved rounds, medians; identical copy 0.98-1.06), Chromium/Firefox/WebKit: training sorted FHIR obs.value 0.76/0.76/0.76, obs.time 0.59/0.64/0.60; held-out sorted SEC 0.71/0.71/0.72, sorted COVID 0.89/0.88/0.88, COVID deaths 0.85/0.86/0.87; others 0.98-1.03.

## 3.0.3 · API 3 · 2026-11-29

### Quick
3.0.3: same-bytes pack speedup in the V3 packer (WebAssembly): the radix sort inside the size estimates returns at once when its input is already in order (the sampled values of ordered pages).

### Deep
3.0.3: same-bytes pack speedup in the V3 packer (WebAssembly): the radix sort inside the size estimates returns at once when its input is already in order (the sampled values of ordered pages). Same bytes on all training, held-out and 60 edge-case files; WebAssembly = JavaScript bytes. Browser A/B (3.0.2, identical copy, new; 36 interleaved rounds, medians; identical copy within 0.97-1.05): training sorted FHIR obs.value 0.960-0.973, obs.time 0.960-0.979; held-out sorted SEC 0.919-0.973, sorted COVID 0.974-0.996, sorted SBA 0.982-1.002, sorted retail quantity 0.992-1.008; unsorted sec, sba, covid deaths 0.951-1.034.

## 3.0.2 · API 3 · 2026-11-28

### Quick
3.0.2: same-bytes pack speedups for sorted pages in the V3 packer (WebAssembly).

### Deep
3.0.2: same-bytes pack speedups for sorted pages in the V3 packer (WebAssembly). (1) Lookback on pages whose whole numbers never fall (or never rise) compares each value with the one before instead of hashing: every match is at distance 1. (2) The whole page reuses the decimal checks of the run values of short runs (same e and f): copied run by run. (3) The dictionary is skipped when the 4-run count failed on a part of the page that never falls with more than n/8 + 1 runs. (4) The multiples' remainders are priced at est()'s sample places before the full division pass. Same bytes on all training, held-out and 60 new edge-case files; WebAssembly = JavaScript bytes. Browser A/B (old, identical copy, new; 36 interleaved rounds, medians; identical copy within 0.97-1.05): training sorted FHIR obs.value 0.907-0.915, obs.time 0.919-0.98; held-out sorted SEC 0.847-0.869, sorted COVID 0.879-0.892, sorted SBA 0.989-1.012; unsorted canaries sba, sec, covid deaths, FHIR obs.value 0.934-1.033 (under 5%).

## 3.0.1 · API 3 · 2026-11-28

### Quick
3.0.1: RUNS also tried for runs averaging 2-4 values after plan0 (bounded by run-length cost), run values planned without lookback/dictionary; plan-time and decode speedups. Same format.

### Details
3.0.1: pack 0.17-0.87 of Pcodec and unpack 0.25-0.96 on the 18 measured columns in 3 browsers; covid deaths pack 1.20-1.27x 3.0.0 (owner-approved), unpack 0.98-1.10x.

### Deep
3.0.1: V3 RUNS is now also tried for pages whose runs average 2 to 4 values, after plan0, only when the run lengths plus the run values at 1.5 times the page's cost a value beat the best way so far (training: 2.0 loses part of the sorted FHIR value gain). The run values of such pages are planned without lookback or dictionary. Training: sorted FHIR obs.value 24,432 to 22,658 bytes (7.3% smaller), no other training file changes. Held-out: covid deaths 86,064 to 76,820 (10.7%), nothing larger. Pack time against 3.0.0 in Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: covid deaths 1.27 / 1.21 / 1.23, sorted FHIR values 1.13 / 1.15 / about 1.13 (owner card 10:06 PM). Same-bytes speedups: branchless run starts in the C packer, dictionary over runs, the lookback preview on pages of exactly 16,384 values, the decimal division check only when the multiply check misses, the multiples' latents only when the remainders alone could still win, and 4-store expansion of short runs in the reader (covid deaths unpack 0.98-1.10x 3.0.0, was 1.10-1.19x before that change). Against Pcodec: pack 0.17-0.87, unpack 0.25-0.96 (WebKitGTK ties at its 1 ms timer on 2 small columns); sorted FHIR values (training, not in the 18) pack 1.20-1.42x Pcodec. Tried and dropped: dictionary limit n/4 (held-out ZIP 5% smaller but 2x slower pack), wider direct table for value bins (slower), hints across sub-pages (held-out SBA amount 8% larger), lookback only at a 5% gain (ZIP still chose it). Checks: test/run.js (also --js-only), core.js, router.js, fuzz 2,300 ok / 0 bad, JS and WebAssembly write the same bytes on every set, 3.0.0 reads all 100 new files.

## 3.0.0 · API 3 · 2026-11-28

### Quick
3.0.0: picker.pack writes the V3 container (src/v3.js; wasm/v3 bt3e packs, bt3 reads). Kinds INTS, ALP, RAW, DICT, LOOKBACK, RUNS, MULT; bins plus 4-way tANS. Old files open; 2.27 refuses V3 columns cleanly.

### Details
3.0.0: browser cells against Pcodec: pack 0.17-0.88, unpack 0.25-0.92 (2 tiny WebKitGTK cells tie at its 1 ms timer step). opts.format === 2 or noEntropy write 2.x; mostly non-decimal columns go 2.x; near misses and over 6 bytes a number try both.

### Deep
3.0.0: page split at 32,768+ values when pieces are 4+ powers of two narrower (training s-obs.value 37,947 to 24,434). Plan hints: runs and lookback reuse the previous page's kind, full search every 8th page; no size change.
3.0.0: dictionary counting over runs gives the same plan with fewer lookups. JS and wasm write identical bytes (checked on all sets). Tried and dropped: lookback threshold 0.95, hashed fingerprints, sampled split test, 8,192 sub-pages.

## 2.27.0 · API 2 · 2026-11-28

### Quick
2.27.0: the ALP scale picker now costs a sampled value by its step from the one before, so blocks of mostly zeros keep their cents scale; whole blocks of one value are written as CONST. Same format, 2.26.0 reads it.

### Deep
2.27.0: ALP scale picker cost fix. alpParams charged every sampled value the bit width of the whole range, so a block of mostly zeros with a few cents values picked scale 0 and stored the cents as exceptions (SBA amount block 17: PLANES 15007 bytes vs ALP>DIV 5162). Each exact value now costs bl53 of its step from the previous sampled value; a kept scale is dropped when all 32 samples are multiples of 10 with some nonzero. Packing no longer runs the same search twice when a replayed block is re-searched and the decimal 1.5x check also fires (tester SBA block 4). Tuned on FHIR training: Observation component values 13.5% and 17.9% smaller, sorted obs.value 19.5% smaller, all other training columns same bytes. Held-out SBA amount 32802 -> 24080 (Pcodec 30198); tester sba 36488 -> 35508, sec -0.2%. Pack speed (new/old) Chromium 0.63-0.99, Firefox 0.63-1.02, WebKit 0.75-1.0 on changed columns; unchanged columns within noise (WebKit 1 ms timer). Unpack 0.69-1.0, WebKit unitprice 1.016 same bytes. 2.26.0 reads 2.27.0 files. A whole block (depth 2) that came out under 24 bytes is checked for one repeated value and written as CONST (a replayed RLE cost 11 bytes vs 5): held-out SBA action date 717 -> 669 (Pcodec 383); training columns 1 byte or unchanged.

## 2.26.0 · API 2 · 2026-11-28

### Quick
DELTA writes its differences zigzagged (2d for d of 0 or more), so on a column that never goes down every difference is even and EG spent one bit on each change for a 0.

### Deep
DELTA writes its differences zigzagged (2d for d of 0 or more), so on a column that never goes down every difference is even and EG spent one bit on each change for a 0. EG now has a third kind of symbol: 108 to 161 are the size classes of the halves of numbers that are all even and 0 or more (2.25 and older refuse them: bad size class; old files open as before; checked: 116 old files open, 34 new files refused by 2.25.0, 24 identical, none misread; JS and WebAssembly write the same bytes and agree on 1,740 damaged files). The kind is found while the classes are counted (a first odd number asks again for kind 1), so packing does no extra pass; EG decodes each kind in its own loop. Sizes vs 2.25.0: held-out invoice date -8.0% (vs Pcodec +13% to +4.2%), county FIPS -1.4%, quantity -0.3%; time-sorted FHIR training proxies -3.4 to -5.9% (observation time now +2.7% vs Pcodec, procedure start +3.4%), day columns -10 to -20%; tester retail unit price -0.07%; every other column the same bytes. Browser medians vs 2.25.0 (same page, alternating; unpack timed 5 to 20 at a time; noisy cells run again 3 times), Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: pack invoice date 1.01 / 0.87 / 1.00, county FIPS 0.97 / 1.00 / 1.00; unpack invoice date 0.95 / 0.97 / 0.95, county FIPS 1.01 / 1.01 / 0.89. First try (a separate pass for evenness) packed invoice date 10 to 15% slower and was dropped.

## 2.25.0 · API 2 · 2026-11-28

### Quick
rANS tables listed the symbols with a 32-byte bitmap.

### Deep
rANS tables listed the symbols with a 32-byte bitmap. A table now starts with k, the number of symbols: 1 to 255, then the first symbol and the gaps to the next ones minus one; or 0, then the bitmap. The shorter one is written. Streams of 256 to 2,047 symbols now use 2 rANS states taking turns (4 bytes more, about 1.8x faster to decode); the cheaper tables let more short streams win, and one state decoded them one symbol at a time (customer ID unpacked 6 to 7% slower before this). The column header marks both (block size plus 2097152), so 2.24 and older refuse new files (the data does not match the column) instead of misreading them, and old files open as before (checked: 116 old files open, 58 new files refused, none misread; JS and WebAssembly write the same bytes and agree on 960 damaged files). Same bytes, less work: the rANS gate uses the exact table size and the 4096 frequencies; the byte-plane counter and the EG classes keep two counts; EG streams of 2 states decode their classes in the rANS loop; replays find EG classes and low bits in one pass; the table reader takes k steps; the slot table skips absent symbols. Sizes vs 2.24.0: held-out customer ID -4.6%, invoice date -3.9% (vs Pcodec +13%), SBA amount -2.2% (vs Pcodec +8.6%), unit price -0.7%, county FIPS -0.1%, ZIP and action date a few bytes bigger; tester SBA -1.2%, retail unit price -0.7%, SEC -0.4%; FHIR training -0.05 to -0.1%. Browser medians vs 2.24.0 (same page, alternating; unpack timed 5 to 20 at a time; noisy cells run again 3 times), Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: unpack customer ID 1.01 / 1.02 / 1.03, procedure end 1.00 / 1.00 / 1.00, SBA 1.00 / 0.97 / 1.02; pack SBA amount 1.01 / 0.94 / 1.00, customer ID 1.00 / 1.04 / 1.00. Tried and dropped: one rANS loop for 1-state and 4-state EG (no gain or slower on SEC), a 1-state rANS step without branches, 4 states from 256 symbols (bigger, no faster), a decode-cost penalty for short rANS streams (gave back the size).

## 2.24.0 · API 2 · 2026-11-28

### Quick
EG (size classes) zigzagged numbers that DELTA had already zigzagged, so DELTA then EG (most timestamp columns) paid one wasted bit per value.

### Deep
EG (size classes) zigzagged numbers that DELTA had already zigzagged, so DELTA then EG (most timestamp columns) paid one wasted bit per value. When every value is 0 or more, EG now writes symbols 54 to 107 (no sign bit); 2.23 and older refuse these (bad size class) instead of misreading them, and old files open as before (checked: 88 old files open, 36 new files refused by 2.23.1, none misread). LB decodes with a list of the different values, latest last, when the places are small on the whole (else Fenwick counts), and encodes the same way while the places stay small; LB must be 3% smaller than the best other way to win (it decodes far slower; 3% keeps every FHIR training gain). EG counts before it packs its low bits, so the search drops it earlier; EG and ENT read low bits with one 8-byte load; a re-search that saves under 1% is not repeated for that column. Sizes vs 2.23.1: FHIR training dates -0.2 to -2.8%, time-sorted FHIR timestamps about -5%, tester columns COVID deaths -3.6%, retail unit price -1.0%, COVID confirmed -0.7%, SBA -0.5%, SEC same; held-out invoice date -7.2% (vs Pcodec +27% to +18%), county FIPS -1.4%, action date +1 byte. Browser medians vs 2.23.1 (same page, alternating, 15 rounds), Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: unpack retail unit price 0.47 / 0.41 / 0.43, held-out unit price 0.46 / 0.43 / 0.50, FHIR dates 0.50 to 1.00; pack retail unit price 0.89 / 0.90 / 1.00. Slower: pack COVID deaths 1.04 / 1.13 / 1.25 (unpack 1.08 / 1.07 / 1.50, WebKitGTK whole milliseconds), COVID confirmed 1.10 / 1.08 / 1.00, held-out invoice date 1.08 / 1.08 / 1.25. Tried and dropped: one more bit in the EG symbol (0.4 to 1.1% smaller, an extra pass), bigger blocks (no gain on sorted timestamps).

## 2.23.1 · API 2 · 2026-11-28

### Quick
Pack cost cut in the WebAssembly writer and search, same bytes as 2.23.0 on every tested column (52 real columns, 1,000 random blocks; JavaScript and WebAssembly byte-identical).

### Deep
Pack cost cut in the WebAssembly writer and search, same bytes as 2.23.0 on every tested column (52 real columns, 1,000 random blocks; JavaScript and WebAssembly byte-identical). Bulk byte copies (tw_cpy), bit packing 32 bits at a time (tw_bits, eg_enc), the LB keep rule checked before its Fenwick counting pass (lb_map), and a provable lower bound on rANS size that skips EG and ENT encodes that cannot beat the best way so far (entropy of the counts less 0.001 bit a symbol, which is more than rANS states can save). Browser medians, pack time vs 2.23.0 (same page, alternating, 11 rounds), Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: FHIR proc.end 0.68 / 0.76 / 0.83; proc.start 0.75 / 0.78 / 1.00; med.authored 0.74 / 0.76 / 1.00; cond.onset 0.65 / 0.69 / 1.00; enc.time 0.71 / 0.71 / 1.00; SEC 0.94 / 0.93 / 0.97; SBA 0.94 / 0.92 / 0.95-1.00 (rerun, 31 rounds); retail unit price 0.69 / 0.94 / 0.90; COVID deaths 0.85 / 0.86 / 0.88; held-out ZIP 0.86 / 0.85 / 1.00; held-out invoice date 0.97 / 0.97 / 0.93. WebKitGTK times are whole milliseconds. Against 2.22.0 on FHIR dates: med.authored, cond.onset, cond.recorded, enc.time and dr.issued 0.28 to 1.08; proc.end still 1.27 / 1.41 / 1.33 (was 1.8 to 2.1).

## 2.23.0 · API 2 · 2026-11-28

### Quick
Pack 20 to 50% faster: the whole way search runs in WebAssembly (enc_search), replay covers DELTA, DICT, PFOR, DIV and LB, and a replayed part that stops fitting keeps both ways (ALT). Same bytes as 2.22.0 except SBA (+13 bytes) and wide date columns with repeats (2 to 22% smaller, LB tried at 5% repeats). New files open in 2.22.0.

### Details
Browser medians, pack time vs 2.22.0 (same page, alternating, 11 rounds), Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: SBA 0.55 / 0.63 / 0.50; retail unit price 0.60 / 0.59 / 0.72; SEC 0.92 / 0.90 / 0.84; COVID confirmed 0.67 / 0.72 / 0.71; COVID deaths 0.54 / 0.71 / 0.68. Held-out retail and SBA columns (never used for tuning): 0.50 to 1.00, none slower. FHIR training dates (Chromium): medication authored 27,250 to 21,207 B (Pcodec 21,522), condition onset 16,585 to 14,594 (Pcodec 16,291), report effective 57,745 to 50,844, procedure start 76,910 to 70,920; pack 1.03 to 2.37x slower on those columns only (1.5 to 6.4 ms). Unpack unchanged. Against Pcodec (pcodec-js level 8, Chromium) pack: SEC 1.15x, SBA 3.9x, retail unit price 2.4x, COVID deaths 1.6x, COVID confirmed 0.92x.

### Deep
enc_search (WebAssembly) mirrors encIntsFull and encIntWith for every way and order (INT, LB, DELTA2, the two DEC streams), with the same bound gates (ENT with lg2d, a log2 from + - * / only, so JavaScript and WebAssembly agree to the bit), decPick's last-way rule, and the sampled choice below the top level; it answers bail for the top level's sampled choice and the ways that won before. Replay (enc_tree) handles DELTA, DICT, PFOR, DIV and LB; ALT (tree node 13, internal only, never written to files) keeps the old tree first and a fresh one second when a replayed part stops fitting. Kernels: rANS encoder by reciprocal multiply, dec_split in doubles, eg_enc clears only what it writes, bl64 from exponent bits, block_stats with floor, fdict_map for float dictionaries, DICT by hash table then only the different values sorted (sorting all values was 3x slower on SBA county codes). PLANES skipped when its least size is 2% over the best. LB on values over 24 bits wide: tried when 5% of the first 1,024 values come back (was a third) and kept when 5% of the block does (was: at most 60% different); narrower columns keep the old rule. WebAssembly stack 4 KB to 256 KB (recursive search); wasm 38 KB to 59 KB. Tests: wasm and JavaScript byte-identical on tester, held-out and FHIR columns; exact round trips; 300 random dictionary blocks; kernels against the 2.21.0 and 2.22.0 helpers on random data; 2.22.0 opens every new file (52 of 52). Tried and dropped: early stop for byte planes, choosing a block's kind on a sample (SBA 6% bigger), trying every kind on every block (2x slower on decimals), 32,768-value blocks (SBA +33 to 114%).

## 2.22.0 · API 2 · 2026-11-27

### Quick
Unpack 25 to 50% faster (whole-block decoder dec_block in WebAssembly, 4-state rANS for streams of 2,048+ symbols). New files need 2.22.0 to open; older files open as before. SBA 1% smaller (no repeat search right after a fresh one).

### Details
Browser medians vs 2.21.0 (same page, alternating, 21 rounds): SEC unpack 24.7 to 12.7 ms Chromium 156, 23.3 to 16.1 Firefox 158, 19 to 12 WebKitGTK 2.52.6; SBA 4.2 to 2.1 / 3.2 to 2.2 / 3 to 2; COVID confirmed 4.6 to 2.9 / 4.5 to 3.4 / 4 to 2; COVID deaths 6.0 to 3.3 / 4.2 to 3.1 / 4 to 3; retail unit price 15.3 to 9.0 / 12.9 to 9.0 / 12 to 9. Sizes +0.1 to 0.3% (12 bytes per long rANS stream), SBA 37,480 to 37,093.

### Deep
dec_block: one whole INTS, ALP or FDICT block decoded in one WebAssembly call (ways RAW, CONST, FOR, DELTA, RLE, DICT, PFOR, DIV, ENT, EG, DEC, DELTA2, LB), falling back to the JavaScript decoder for anything it does not handle or that looks damaged. rANS: 4 interleaved states for streams of 2,048 symbols or more, marked by the top bit of the first state (a 1-state stream never sets it), same bytes from WebAssembly and JavaScript; decoder about 3x faster on its own. readTable builds cum/slot only for the JavaScript decoder; ENT and EG decode symbols straight into wasm memory. Pack: a replayed block right after a fresh template no longer triggers a full re-search (SBA 1% smaller). Chromium COVID confirmed pack was 1.11 to 1.26x slower after SEC and SBA in the same page (an old-vs-old control gave 0.96, and removing each change in turn did not help); the 4-state JavaScript coders were moved into functions of their own so ransEncodeJS stays small for the JIT, after which it measured 0.99 and 1.02. Fixed: the 2.21.0 read-only file could not open SBA-like decimal columns (its build strips code its corpus never runs, and the corpus had no such data); min/pack.js now adds the six real tester columns to the corpus.

## 2.21.0 · API 2 · 2026-11-27

### Quick
2.21.0 final: DELTA2 (second difference), LB (recency-place way for repeating values, Fenwick rank), lead-kind and lead-way replay rules, nested DICT/DIV/LB dropped below top level, FDICT table bound.

### Deep
2.21.0 final: DELTA2 (second difference), LB (recency-place way for repeating values, Fenwick rank), lead-kind and lead-way replay rules, nested DICT/DIV/LB dropped below top level, FDICT table bound. Real FHIR (held-out): obs.time 127244 to 97538 B (Pcodec 102178), obs.issued 142402 to 112657 B (Pcodec 115023).

## 2.20.2 · API 2 · 2026-11-27

### Quick
Faster unpack of whole-number and decimal columns. Format unchanged.

### Details
Unpack of the Exp-Golomb, entropy, run and decimal-split ways runs in the WebAssembly helper (eg_dec, ent_dec, rle_dec, dec_join), and powers of ten come from a table, not Math.pow. Browser medians, unpack of SEC numbers (413,875 values): Chromium 46 to 25 ms, Firefox 33 to 19 ms, WebKitGTK 40 to 18 ms; the other columns 5 to 25% faster. Pcodec still unpacks 2 to 4 times faster.

### Deep
Found by the new memory-compression tester (testers/memory-compression-vs-rivals-tester.html): unpack was slower than gzip and Pcodec. Profile of SEC unpack: the decimal split join used Math.pow per value (about half of it), egDecode and the run expansion were JavaScript loops. Output is identical to before for every way (round trip bit for bit; wasm:false path unchanged). Limits: Pcodec unpacks SEC in about 7 ms in all three browsers; ours is 18 to 25 ms.

## 2.20.1 · API 2 · 2026-11-27

### Quick
Cheaper decimal check and dictionary lookup in balanced and small modes. Format unchanged.

### Details
alpParams keeps the last block's (e, f) when all 32 looked-at values are exact in it; encFDict numbers whole-number blocks in a small range with an array instead of a Map (same keys, same codes, same bytes). SEC balanced 1,012,257 to 1,011,518 B; SBA 36,961 to 36,900 B. Browser pack time, medians: SEC 5 to 14% faster in Chromium, 4% in Firefox, 6% in WebKitGTK; SBA about 6% faster in Chromium and level elsewhere; much of it inside noise (about 15%).

### Deep
Profile of SBA balanced showed encFDict (Map) and the (e, f) search as the JS cost. Both replaced. ALPLAST is reset at every pack so the output stays a function of the input alone. Limits: still 1.2 to 2.5x slower than pcodec-js on SEC and about 14x on SBA (55 vs 4 ms in Firefox); the rest of the cost is the per-block way search in JavaScript (encIntWith about 25% on SBA). Test fix: the Chromium warm({ sample }) check counted the made-up records Chromium's warm() packs when no rows are given, and a pager an earlier test left running; it now uses sample: false as its base. Test-only.

## 2.20.0 · API 2 · 2026-11-26

### Quick
makePool default size now follows core-plan 1.0: min(3, real cores - 1), with real cores = threads / 2 from 8 threads up and at most half of the memory at 256 MB a helper.

### Deep
makePool default size now follows core-plan 1.0: min(3, real cores - 1), with real cores = threads / 2 from 8 threads up and at most half of the memory at 256 MB a helper. Before: min(3, threads - 1). The count is the same on every machine with 2 GB or more of reported memory (3 from 4 threads up), so nothing changes there; a 1 GB device now gets 2. opts.size still wins.

## 2.19.2 · API 2 · 2026-11-22

### Quick
The picker writes down which way won at each level of the first block of a column (a tree: for example decimals, then the zero counts as runs, then the numbers as size classes) and later blocks replay that tree instead of trying every way…

### Deep
The picker writes down which way won at each level of the first block of a column (a tree: for example decimals, then the zero counts as runs, then the numbers as size classes) and later blocks replay that tree instead of trying every way again; a block that comes out 1.6 times bigger than the one before, or a way that no longer applies, falls back to the full search. When every way in the tree is one the WebAssembly helper knows (constant, frame of reference, runs, entropy split, size classes, trailing-zero split) the whole block is encoded in one call (enc_tree in jso-kernels.c); the bytes are the same as the JavaScript code writes, checked by a test on five column shapes with and without the helper. The first pack of a long column no longer searches its first block twice, and the general compressor pass is skipped when the chooser already beats it by 30% on the first 8,192 numbers. Real files, 8 MB, balanced mode, median of two runs in Chromium / Firefox / WebKitGTK, before and after: SEC numbers 105 / 88 / 97 ms to 51 / 54 / 57 ms (1,012,257 B, was 1,010,924 B); covid Confirmed counts (held out) 24 / 19 / 28 ms to 12 / 10 / 9 ms (same size); covid Deaths 43 / 26 / 30 ms to 22 / 16 / 20 ms (105,108 B, was 105,331 B); SBA floats 85 / 57 / 65 ms to 75 / 47 / 45 ms (36,961 B, was 36,658 B, blocks there change shape so replay helps less). Timing noise on this machine is about 15%. pcodec-js packs SEC in 22 / 44 / 24 ms and the covid Confirmed counts in 7 / 8 / 8 ms, so memory-compression balanced is still 1.2 to 2.5 times slower on SEC and about 1.5 times on the counts; it is smaller than pcodec-js on SEC (15%) and SBA (41%) and bigger on the counts (14%). The browser's own gzip takes 154 / 74 / 104 ms on SEC. Every value comes back identical in all three browsers.

## 2.19.1 · API 2 · 2026-11-22

### Quick
A decimal float column (ALP) now does what a whole-number column already did: the first block tries every way, later blocks only the winner, and every 32nd block tries all again (a block that comes out 1.5 times bigger than the one before…

### Deep
A decimal float column (ALP) now does what a whole-number column already did: the first block tries every way, later blocks only the winner, and every 32nd block tries all again (a block that comes out 1.5 times bigger than the one before also does). Before, every 8th block tried everything. The writers also reserve their size once. Real SEC numbers (8 MB): 1,010,924 B instead of 1,014,163 B; balanced mode in Chromium / Firefox / WebKitGTK 105 / 88 / 97 ms instead of 143 / 93 / 96 ms (the Firefox and WebKitGTK change is inside the noise). Against pcodec-js on the same file (1,189,546 B in 22 / 44 / 24 ms) this is 15% smaller but 2 to 5 times slower, and on the SBA floats (36,658 B in 85 / 57 / 65 ms against 62,326 B in 3 / 4 / 4 ms) 41% smaller but 14 to 28 times slower; a mode that also wins on speed needs the whole decimal path in one WebAssembly call, which this release does not have. Every value comes back identical in all three browsers.

## 2.19.0 · API 2 · 2026-11-22

### Quick
New in the picker: an Elias-Gamma-style size class plus raw bits (EG) and a decimal way (DEC: whole mantissas times a power of ten).

### Deep
New in the picker: an Elias-Gamma-style size class plus raw bits (EG) and a decimal way (DEC: whole mantissas times a power of ten). A Float64Array packed with mode balanced or small now tries the picker and keeps it when smaller (new tag T_TYPEDA); the default mode is unchanged and still the fastest. Decimal blocks remember which way packed their whole numbers, so later blocks try only that one (every 8th block tries all), and the entropy split runs in the WebAssembly helper (ent_split). Real decimal columns, 8 MB files, bytes and milliseconds, against the browser's own gzip (CompressionStream), Chromium / Firefox / WebKitGTK: SEC numbers balanced 1,014,163 B in 157 / 102 / 105 ms against gzip 1,661,447 B in 154 / 74 / 104 ms; small 963,670 B in 431 / 362 / 314 ms. SBA balanced 36,658 B in 91 / 57 / 64 ms against gzip 62,509 B in 18 / 11 / 8 ms. So these modes are about 40% smaller than gzip in every browser, level on time for the SEC file in Chromium and WebKitGTK, and slower than gzip on the SBA file (5 to 8 times) and on the SEC file in Firefox (1.4 times). The default mode (9 to 13 ms) is faster than gzip but larger than it on these columns. Every value comes back identical in all three browsers. File format 5 is needed to read these tags.

## 2.18.1 · API 2 · 2026-11-19

### Quick
Chromium only (warm made-up rows gated by the Chromium user agent): warm() packs and opens two more made-up 300-row lists (UUID-text records, sparse optional-field records), twice each, in tasks of their own.

### Deep
Chromium only (warm made-up rows gated by the Chromium user agent): warm() packs and opens two more made-up 300-row lists (UUID-text records, sparse optional-field records), twice each, in tasks of their own. Fresh page per sample, alternating pairs, Chromium 156, 40 pairs: first fast pack of 10,000 UUID rows 0.89 (same-build control 0.98), sparse-optional rows 0.78 (control 0.94); wide records 0.99 and flat 100-row sets unchanged within noise; steady pack unchanged; bytes identical (261,476 and 64,445). warm() takes 3 to 5 ms longer, off the critical path. Firefox 158 (40 pairs) 1.00 and 1.05 and WebKitGTK 2.52.6 1.00: the code path is not taken there. 97 module checks pass. Idea and first measurement: memory-compression part 5 (diff warm-uuid-sparse-made-up-lists-chromium-on-2.18.0.diff).

## 2.18.0 · API 2 · 2026-11-15

### Quick
Shaped rows (new column type 23, fast and balanced): a record list that would need more than 16 layouts is written row by row with the layout found by one walk down a tree of key names, up to 256 layouts, else the old path.

### Deep
Shaped rows (new column type 23, fast and balanced): a record list that would need more than 16 layouts is written row by row with the layout found by one walk down a tree of key names, up to 256 layouts, else the old path. Sparse 20,000-record set: 232,959 to 204,152 bytes (12.4% smaller). Owner laptop, 31 alternating pairs, fresh page per sample: Firefox 161 pack 1.000, Chrome 157 pack 0.92/0.93, round trips exact. Small mode: hex-digit text of one length kept as 4-bit places (CT_HEX 22), up to 64 layouts; small uuid list 62,581 to 48,093, sparse small 12,720 to 8,293. Fast and balanced bytes for lists without many layouts equal 2.17.6.

## 2.17.6 · API 2 · 2026-11-15

### Quick
MemoryCompression.warm() with no opts.sample also packs and opens 300 made-up multi-field records (opts.sample: false turns this off).

### Deep
MemoryCompression.warm() with no opts.sample also packs and opens 300 made-up multi-field records (opts.sample: false turns this off). Chromium only (Firefox 158 no gain, gated off). Same bytes; the warm result is thrown away. First 10,000-record pack in the default fast mode after await warm(), fresh pages, alternating: cloud Chromium 156 paired median 0.76-0.84 (research thread, 32-34 pages); phone Chrome 157 Android 10, 40 pairs per shape: users 28.3 to 25.2 ms (0.858, 35 of 40), orders 18.2 to 15.7 ms (0.861, 36 of 40). My own busy-container race (66 pages) showed 0.97-1.06, inside the noise; the device run meets the median <= 1.00 over 30+ pairs rule.

## 2.17.5 · API 2 · 2026-11-14

### Quick
Pooled number arrays for coordinate lists (GeoJSON-style): about 8% faster in Chromium and 9% in Firefox on geojson-shaped data, other shapes unchanged.

### Deep
Pooled number arrays for coordinate lists (GeoJSON-style): about 8% faster in Chromium and 9% in Firefox on geojson-shaped data, other shapes unchanged. Same bytes, no option.

## 2.17.4 · API 2 · 2026-11-14

### Quick
The general path (rows of mixed shapes) takes a plain-object fast path, reads short ASCII strings without a TextEncoder pass, and writes 32-bit integers inline.

### Deep
The general path (rows of mixed shapes) takes a plain-object fast path, reads short ASCII strings without a TextEncoder pass, and writes 32-bit integers inline. About 5-8% faster on mixed-shape data in Chromium, Firefox and WebKitGTK. Same bytes, no option.

## 2.17.3 · API 2 · 2026-11-14

### Quick
In Firefox the number pool is on and the record split reuses its text arrays.

### Deep
In Firefox the number pool is on and the record split reuses its text arrays. Text columns get one tight all-text pass before the full kind scan, in every engine. Same bytes, no option.

## 2.17.2 · API 2 · 2026-11-14

### Quick
In Chromium the number arrays of tuples, one-pattern text and ISO date-times come from the existing pool and go back after the column (about 4-5% faster packing of lists of records).

### Deep
In Chromium the number arrays of tuples, one-pattern text and ISO date-times come from the existing pool and go back after the column (about 4-5% faster packing of lists of records). In Firefox the row key check uses Object.keys (about 3-4% faster), with a fall back to the old loop if Object.prototype has enumerable properties. Same bytes, no option.

## 2.17.1 · API 2 · 2026-11-14

### Quick
Two same-bytes speedups from research part 3.

### Deep
Two same-bytes speedups from research part 3. (1) One-pattern row check generated per word pair with constant char codes (opCheck, GEN_CACHE key 'o'+pre+U+0001+suf) in Chromium and WebKit; Firefox keeps startsWith/endsWith, no-eval pages keep the old loop; 344 + 270 byte cases; whole pack 0.96-0.98x Chromium 156, about 0.97x WebKitGTK 2.52.6. (2) tsFixed day cache: digits checked four at a time, month/day check and day math once per new day; 3,459 timestamp edge cases plus the others byte-identical to 2.17.0; whole pack 0.974x Firefox 158, level in Chromium 156. New test/timestamps.js keeps the edge cases.

## 2.17.0 · API 2 · 2026-11-14

### Quick
packColumns(columns, opts) (owner-named, option A from research part 2): a plain object of equal-length arrays / typed arrays / nested column objects is packed to the same bytes as pack(rows); small tables and refs:true fall back to pack(r…

### Deep
packColumns(columns, opts) (owner-named, option A from research part 2): a plain object of equal-length arrays / typed arrays / nested column objects is packed to the same bytes as pack(rows); small tables and refs:true fall back to pack(rows). 72/72 byte-equality in research; test/packcolumns.js: 78 cases. 100k api-users median of 25 interleaved rounds vs msgpackr 2.1.4: Chromium 156 53.2 vs 56.8 (0.94x), Firefox 158 54 vs 59 (0.92x), WebKitGTK 2.52.6 1.04x.

## 2.16.9 · API 2 · 2026-11-14

### Quick
Two same-bytes speedups from research part 2: timestamp sample-first choice (tsParse1, tsChoose, tsSlotsChecked; split date-time columns 0.64-0.70x in Chromium and Firefox; 536 same-bytes cases) and list scan in one walk (listScan, listDic…

### Deep
Two same-bytes speedups from research part 2: timestamp sample-first choice (tsParse1, tsChoose, tsSlotsChecked; split date-time columns 0.64-0.70x in Chromium and Firefox; 536 same-bytes cases) and list scan in one walk (listScan, listDictEnd; roles-like columns 0.86x Firefox, 0.94x Chromium; 497 cases). Whole 100k list with an ISO date-time column: Chromium 0.78, Firefox 0.86, WebKitGTK 1.00.

## 2.16.8 · API 2 · 2026-11-14

### Quick
Fused decimal offsets (Enc.numbers + scaleU8/16/32): when the picker is off, a decimal column is scaled and written straight into Uint8/16/32 offsets in one pass; same CT_DEC header, same bytes (268 + 42 cases, research).

### Deep
Fused decimal offsets (Enc.numbers + scaleU8/16/32): when the picker is off, a decimal column is scaled and written straight into Uint8/16/32 offsets in one pass; same CT_DEC header, same bytes (268 + 42 cases, research). Decimal columns 0.71-0.82x in Chromium and Firefox (research). Whole 100k list with three decimal columns: Chromium 0.96, Firefox 0.95 median (page noise 0.73-1.17), WebKitGTK 0.85.

## 2.16.7 · API 2 · 2026-11-14

### Quick
One-pattern text column path (strings()): writes the same CT_TEMPLATE record as the pattern path; same bytes (279 + 70 cases, research).

### Deep
One-pattern text column path (strings()): writes the same CT_TEMPLATE record as the pattern path; same bytes (279 + 70 cases, research). pack(rows) Chromium 156 0.86-0.93x, Firefox 158 0.92-0.95x; email-style column Firefox 0.52x, Chromium 0.74x. OP_NATIVE gate (Firefox startsWith/endsWith).

## 2.16.6 · API 2 · 2026-11-14

### Quick
Bucket text dictionary (bucketScan, strings(), listDict): same bytes in 247 cases (research) and on a 100k-row list in all three browsers.

### Deep
Bucket text dictionary (bucketScan, strings(), listDict): same bytes in 247 cases (research) and on a 100k-row list in all three browsers. With the list dictionary pack is 0.82 / 0.81 / 0.71 of 2.16.4 in Chromium 156 / Firefox 158 / WebKitGTK 2.52.6.

## 2.16.5 · API 2 · 2026-11-14

### Quick
One-pass list dictionary (Enc.fusedArrays + listDict): same bytes in 240 cases (research) and on a 100k-row tags/roles list in all three browsers; pack 0.95 / 0.94 / 0.88 of main in Chromium 156 / Firefox 158 / WebKitGTK 2.52.6 (medians of…

### Deep
One-pass list dictionary (Enc.fusedArrays + listDict): same bytes in 240 cases (research) and on a 100k-row tags/roles list in all three browsers; pack 0.95 / 0.94 / 0.88 of main in Chromium 156 / Firefox 158 / WebKitGTK 2.52.6 (medians of 5 pages). Skipped when refs, report or defer is on.

## 2.16.4 · API 2 · 2026-11-14

### Quick
WebKit only: all-ASCII text goes straight to bytes (no TextEncoder pass); WebKitGTK 0.92-0.96x; Chromium and Firefox unchanged

### Details
joinText writes an all-ASCII column straight to bytes when the user agent is WebKit (AppleWebKit/ and no Chrome/, Chromium/ or Edg/); Chromium measured 1.03-1.07x slower with it and Firefox's TextEncoder is fast, so both keep the old path. Same technique as lfc-pack B51 (0.10.30).

### Deep
From memory-compression research part 2 (handoff 4:42 PM).

## 2.16.3 · API 2 · 2026-11-14

### Quick
Decode fix: a second pattern column with another constant part no longer gets the first one's; sorted ISO timestamps pack 2.1-2.5x faster, same bytes

### Details
Bug: buildTemplate folds constant slots into the generated decoder, and the GEN_CACHE key left them out, so a later column of the same shape reused the first decoder (for example 'user-432-' + i read back as 'user-405-' + i, or T01 hours read back as T00). Packed bytes were always right; only unpacking in the same instance was wrong. Present since the folding came in (2026-11-11). Fix: the constants are part of the key. Plus fixed-width ISO timestamp read (tsFixed) and ts_pack in wasm, with a small-column step-pricing fix found in review.

### Deep
Data-correctness fix found by memory-compression research; the timestamps work came from the rivals research (fixed-width timestamps brief).

## 2.16.2 · API 2 · 2026-11-14

### Quick
faster pattern scan for text columns

### Details
tpl_scan compares each row with the first good row; wasm kernels 7,282 to 8,177 bytes

### Deep
memory-compression 2.16.2: template-scan fast path in jso-kernels.c (tpl_scan only); rebuilt wasm reproduces byte-identical from the .c; invisible, no format change, no setting. Paired fresh pages (api-users, events, nfm-links, geojson; 15-27 rounds): whole-list pack within 0.92-1.07 in Chromium 156, Firefox 158, WebKitGTK 2.52.6; cells over 1.05 reran at 27 rounds: 1.00-1.03, one Firefox first pack 1.05 (whole-ms timer). The per-column gain (Chromium text columns 0.60-0.70) is from the research brief and was not re-measured here.

## 2.16.1 · API 2 · 2026-11-14

### Quick
Decimal columns (coordinates, prices, weights) are read in one pass; same values, no setting or format change

### Details
A decimal column used to be added into a whole-number array and then divided into a second array. It is now added and divided in one loop into the doubles. Same arithmetic in the same order, so the values are identical (216 cases: scales 1 to 1e10, 1/2/4-byte widths, negatives). Paired fresh pages, geojson 4,000 features, candidate over main: first unpack 0.86 Chromium 156, 0.87 Firefox 158, 0.89 WebKitGTK 2.52.6; median warm 0.90 Chromium; best warm 0.67 Firefox. The other two lists are within noise.

### Deep
Unpacking lists with decimal numbers (coordinates, prices, weights) is about 10 to 15% faster: the column is read in one pass instead of two. Same data. On a 4,000-feature geojson list first unpack took 0.86 (Chromium 156), 0.87 (Firefox 158) and 0.89 (WebKitGTK 2.52.6) of the 2.16.0 time; the other lists are within noise.

## 2.16.0 · API 2 · 2026-11-08

### Quick
chunks: true also chunks decimal columns (stored as whole numbers over a scale); same format, off by default.

### Details
Decimal columns of 400,000 rows or more are packed in 64 KB pieces with chunks: true; view() opens one piece on the first read. Cloud 1M rows x 3 decimal columns, first read chunks/plain: Chromium 0.09-0.18, Firefox 0.11, WebKitGTK 0.29. Bytes +0.2 to +1.8%. Plain (no chunks) first read in Chromium 1.07x of 2.15.0.

### Deep
memory-compression 2.16.0: chunks: true now also covers decimal columns (owner approved 11.08). Same format, off by default; lists under 400,000 rows are byte-identical. Cloud, 1M x 3 decimal columns, first read chunks/plain: Chromium 156 0.09-0.18, Firefox 158 0.11, WebKitGTK 0.29; scan chunks/plain Chromium 0.94-1.24 (noisy), Firefox 1.25, WebKitGTK 1.11; unpack 0.77/1.03/1.06; pack 1.00/1.02/0.98. Plain (no chunks) vs 2.15.0 first read: Chromium 1.07 (15 pairs), Firefox 0.94, WebKitGTK 1.00. Phone not confirmed (earlier run: prices 1M first read 1.08, scan 1.16, unpack 1.29, noisy).

## 2.15.0 · API 2 · 2026-11-08

### Quick
New opt-in chunks: true (fast mode): each whole-number column of 400,000 rows or more is packed in 64 KB pieces; the first view().get() opens one piece, a background step opens the rest. 1M rows first read vs plain fast: Chromium 156 0.15-0.19, Firefox 158 0.08, WebKitGTK 2.52.6 0.23-0.26; laptop Firefox 160 0.20, laptop Chromium 156 0.20, phone Chrome 156 0.24-0.25. No format change; plain fast is unchanged. Open: on the phone a 1M scan right after the first read was 1.13-1.54x in two runs; first read plus first reads total parity (38 vs 40 ms), later reads 0.5-3 ms slower per 20,000 gets; WebKitGTK build 5 1M scan 1.00x, unpack 0.91x (research thread).

### Details
Option chunks: true; CHUNK_MIN 400,000 rows (below it lists are byte-identical to plain fast, since phones paid a few ms more in pack and unpack). view() opens a column through the picker's window reader; a shared timer (3 ms of work per turn) opens the remaining pieces, then the column becomes a plain array. packAsync ignores the option. Bytes 0 to 1% on real-style lists; a synthetic list of two highly repetitive integer columns grew 14%. Cloud 1M x 3 cols, chunks/plain: Chromium pack 0.86-1.05, scan 0.89-1.08, unpack 0.78-0.82; Firefox pack 0.99-1.05, scan 1.07, unpack 0.94-1.00; WebKitGTK pack 0.86, scan 1.05, unpack 1.13 (1M x 12: 0.92, 0.80, 0.84). Plain fast on the new build vs main: no gap beyond run noise (0.82 to 1.10).

### Deep
memory-compression 2.15.0: opt-in chunks: true for fast mode (owner tapped 'Ship opt-in build 5' 11.08). Cloud, 1M rows x 3 cols, first read chunks/plain: Chromium 156 0.15 (25.0 to 3.8 ms, 9 runs) and 0.19, Firefox 158 0.08 (24 to 2 ms), WebKitGTK 2.52.6 0.26 (27 to 7 ms; 1M x 12: 0.23, 106 to 24 ms). Laptop Firefox 160 0.20, laptop Chromium 156 0.20, phone Chrome 156 0.24/0.25 (brief). Pack/unpack/scan in the 0.8-1.1 band except WebKitGTK unpack 1.13 (7 runs, 1M x 3) and phone scan 1.13-1.54 (open item). Plain/main with no option: bytes 1.00, nothing outside noise. Tests: 89 checks incl. below/at/above 400,000, reads during fill, settle, packAsync, no-wasm, no-eval. Source: js-modules-research/memory-compression-jso/leads-2026.11.08/.

## 2.14.1 · API 2 · 2026-11-08

### Quick
Rows of small tuples (up to 8 items) are built from each column's plain array directly instead of one call per item. Same bytes, same rows.

### Details
First unpack of 40,000 tuple-heavy records, fresh page, paired, new vs main: Firefox 158.0 0.91 (31 pairs, q1 0.79, q3 0.96); ungoogled Chromium 156.0.8078.79-1 1.03 (41 pairs, noise level); WebKitGTK 2.52.6 1.00 (41 pairs). No format change, no new setting.

### Deep
2.14.1: Dec.columnBody CT_TUPLE reads plain column arrays first (src/jso-layer.js, from the 11.07 retest diff). Gate runs 11.08, tup_ab.js, first unpack of 40,000 tuple-heavy records, fresh page per sample, alternating order: Firefox 158.0 median new/main 0.905 over 31 pairs; Chromium 156.0.8078.79-1 1.03 over 41 pairs (21-pair run 1.10, q1-q3 0.92-1.16); WebKitGTK 2.52.6 1.00 over 41 pairs (q1-q3 0.87-1.13). Module tests 86 passed. Owner approved on the card 'Ship tuple plain arrays as memory-compression 2.14.1?'. Phone pending.

## 2.14.0 · API 2 · 2026-11-08

### Quick
warm() now also opens a small view and pager per column, in a task of its own. After warm(), first pager read on 50,000 rows: Chromium 1.5 to 0.3 ms, Firefox 1 to 0 ms, WebKitGTK 4 to 0 ms; first view open: 2.0 to 1.3, 2 to 2, 4 to 2 ms. warm() itself runs 15 to 22 ms longer in idle tasks (Chromium 60 to 78, Firefox 34 to 49, WebKitGTK 51 to 73 ms); the longest task is unchanged (12-18 ms).

### Details
No API change; warm() keeps its promise and its false-on-failure rule. Both extra steps are in try/catch. Requested by the owner, who accepted the longer idle warm-up.

### Deep
Brief: js-modules-research/memory-compression-jso/profile-2026.11.07/BRIEF-apply-warm-view-pager.md. The view and pager steps run in their own nextTask() so no task gets longer.

## 2.13.0 · API 2 · 2026-11-07

### Quick
warm({ sample: rows }) also packs and opens up to 300 of the page's rows twice, each in its own task. First unpack of 40,000 rows vs plain warm(): tuples 0.61 Chromium, 0.91 Firefox, 0.78 WebKitGTK; nested 0.79, 0.94, 0.75. Never slower. No change without the option.

### Details
unified.warm: after the built-in column warm-up, a sample of 16 or more rows (first 300 kept) is packed and opened twice, each step in a task of its own. Fewer than 16 rows or a non-list adds nothing. Same bytes. Requested by the owner.

### Deep
warm() takes an optional sample of the page's rows.

## 2.12.1 · API 2 · 2026-11-06

### Quick
Smaller minified files: full 0.972, read-only 0.943 of the old gzipped size

### Details
min/build.js adds one light terser pass after esbuild (passes=1, no inlining, ascii_only). Gzipped: memory-compression.min.js 83,091 to 80,762 bytes, memory-compression-read.min.js 37,131 to 35,013. Laptop start-up 0.93 in Chromium 156 and Firefox 160, warm speed level. Same WebAssembly, 0 output differences; the 36 module checks pass on the new min file in all 3 cloud browsers.

### Deep
Requested by the owner (card: Yes, ship it).

## 2.12.0 · API 2 · 2026-11-06

### Quick
Owner card (Both).

### Deep
Owner card (Both). Minified full file: same API and packed bytes (85 module checks pass on it, same bytes in 3 browsers). Read-only file: unpack, unpackAsync, view and the stream readers; functions a broad corpus never decodes are stubbed with a throw, and its WebAssembly exports only the decoding functions (9.6 + 3.6 KB instead of 24.5 + 7.3). 3,130 held-out checks, generated code allowed and forbidden. Corpus gained a 100,000-row size so 2.11.0's block-by-block view of long lists is kept. Built by min/build.js; test/min.js checks version, source fingerprint and bytes. No change to memory-compression.js itself.

## 2.11.0 · API 2 · 2026-11-05

### Quick
Follow-ups v3 to v6 from the compression research (requested by the owner's laptop rounds): date columns and template number slots open in windows; template text of 65,536+ rows is built 8,192 rows at a time when first read; coordinate pai…

### Deep
Follow-ups v3 to v6 from the compression research (requested by the owner's laptop rounds): date columns and template number slots open in windows; template text of 65,536+ rows is built 8,192 rows at a time when first read; coordinate pairs and tuples open in windows. Laptop Chromium 156: users first row 0.42 (0.38-0.47), scans 0.96-1.00; Firefox 160: users first row 0.33, scans 0.97-1.03 (new / old, lower is faster). Same values as unpack. One change: a corrupt date or array total in a damaged file is now reported when that part is read on the windowed path, not at open.

## 2.10.4 · API 2 · 2026-11-05

### Quick
The number path is split into small functions per kind (chunked scan, one fill loop per width, one add loop per width, the mixed-kind scan in its own function), so the browser does not re-optimize one big function on the first call (same c…

### Deep
The number path is split into small functions per kind (chunked scan, one fill loop per width, one add loop per width, the mixed-kind scan in its own function), so the browser does not re-optimize one big function on the first call (same cause as lfc-pack 0.4.22). First pack of 150,000 records in a fresh worker, new/old (lower is better): Chromium 0.88, Firefox 0.93; unpack on its own: Chromium 0.93, Firefox 1.00. Files are byte for byte the same; no format change, no new setting. Owner's card: ship B.

## 2.10.3 · API 2 · 2026-11-01

### Quick
Follow-up v2 from the memory-compression research thread: windows inside lazy record columns (users' address) and the flat column of lazy arrays (roles); row ends of lazy arrays summed straight from a plain lengths array.

### Deep
Follow-up v2 from the memory-compression research thread: windows inside lazy record columns (users' address) and the flat column of lazy arrays (roles); row ends of lazy arrays summed straight from a plain lengths array. Laptop Firefox 160 and Chromium 156 (windowed/whole): first row 0.07 to 0.62, every full scan 0.96 to 1.03. 85 checks; wintest equals unpack.

## 2.10.2 · API 2 · 2026-11-01

### Quick
view(): number columns (picker, 8,192-number blocks) and dictionary-text columns of 16,384+ rows open undecoded; each block is decoded when a row in it is read, and after about n/512 reads the column is decoded whole in one wasm scope and…

### Deep
view(): number columns (picker, 8,192-number blocks) and dictionary-text columns of 16,384+ rows open undecoded; each block is decoded when a row in it is read, and after about n/512 reads the column is decoded whole in one wasm scope and becomes an ordinary column. No format or size change. Laptop (windowed/whole, early-stop A/B): Firefox 160 run 1 first row events 0.199, links 0.084, users 0.786, full scan 1.008 / 1.023 / 0.992; Chromium 156 first row 0.228 / 0.063 / 0.705, full scan 1.009 / 0.995 / 0.900; Firefox 160 run 2 first row 0.179 / 0.101 / 0.775, full scan 1.018 / 0.970 / 1.032 (1.009 to 1.050). Owner's card: ship after one Chromium run. Checks: 85 pass; new check compares view with unpack on events and links (40,000 rows); research wintest.js (4 lists x 3 modes) equal.

## 2.10.1 · API 2 · 2026-10-31

### Quick
Embedded base64 decode uses Uint8Array.fromBase64 when present, falling back to the atob loop (or Buffer in Node).

### Deep
Embedded base64 decode uses Uint8Array.fromBase64 when present, falling back to the atob loop (or Buffer in Node). Same bytes: 20 of 20 embedded programs compared in Chromium 155, Firefox 158 and WebKitGTK 2.52.6. Decode time of all embedded programs, fromBase64 / atob loop: Chromium 0.18, Firefox 0.11, WebKitGTK 0.08 (cloud). Tests pass on both paths (Node 22 has no fromBase64, so the new path ran under a Buffer shim).

## 2.10.0 · API 2 · 2026-10-31

### Quick
unpack(bytes, { into: typedArray }) (Compression improvement thread, round 9 fresh-result-memory; owner tapped 'Yes, ship it' 2026.10.31 ~10:20 PM ET).

### Deep
unpack(bytes, { into: typedArray }) (Compression improvement thread, round 9 fresh-result-memory; owner tapped 'Yes, ship it' 2026.10.31 ~10:20 PM ET). Float64/Float32/Uint32/Uint16/Uint8 arrays fill the caller's array (same type and length); Int8/Int16/Int32/Uint8Clamped and wrong sizes get a fresh array; no format change. Laptop into/fresh, 4M numbers, Float64 balanced / Float64 fast / Float32 fast: Chromium 156 0.81 / 0.75 / 0.82, Firefox 160 0.70 / 0.91 / 0.86. Cloud 0.13-0.75 in 3 browsers (fresh memory first touch about 0.7 ms per MB). README: IndexedDB spill is page-only (WebKitGTK blob Worker from file:// sees a separate empty database). The in-place decimal divide from the same research file is not included (no laptop result).

## 2.9.0 · API 2 · 2026-10-31

### Quick
unpackAsync(bytes, {stream: true, onRows, page}) makes rows a page at a time (default 4,096), calls onRows, then clears them. Lists up to 131,072 rows take the plain path. No format change.

### Details
300k events: 0.60 (0.57-0.66) of unpackAsync time in laptop Chromium 156 and 0.82 (0.68-0.94) in Firefox 160; longest pause 2-4x shorter. Text columns stay uncut until a row needs them, and each page is built from plain per-page column slices by the same row builders. Lists up to 131,072 rows skip it because there it was 6-7% slower (the code path is then identical to unpackAsync). Caller rule: rows from..to-1 are cleared right after onRows returns.

### Deep
Shipped on the owner's card (Yes, ship it, 2026.10.31 about 3:46 PM ET). Research: js-modules-research/memory-compression-jso/ideas-round-9/gc-stream/stream-v3/RESULT-STREAM-V3-2026.10.31.md. Only the stream code was taken from the research layer (its other experiments were left out).

## 2.8.2 · API 2 · 2026-10-31

### Quick
On pages without 'unsafe-eval', view() no longer builds every object and string up front.

### Details
recordRowPlain (one loop over keys) replaces the generated row maker when CAN_EVAL is false, and lazy template strings use a closure row; two CAN_EVAL gates on laziness removed. view open + get, under the policy: Firefox Events 10 -> 2 ms, Users 17 -> 6; Chromium Features 19.2 -> 12.7; WebKitGTK Features 35 -> 16; Links unchanged (numbers dominate). Pages that allow eval run the same code as before.

### Deep
clone-template rows (object spread) were tried and dropped (Firefox 10-20% slower, ES2018). Pack scanners still have a no-eval gap (Chromium Links 153 vs 105 ms), not fixed here.

## 2.8.1 · API 2 · 2026-10-31

### Quick
The first save after a pause no longer pays to start the helpers.

### Details
the jso-layer idle timer (2 s) frees buffers, trims, then calls MC.ready() and kwGet() (RESERVE). First pack after idle, 40,000 events, balanced: Chromium 40.0 -> 35.9 ms, Firefox 33 -> 34 (noise), WebKitGTK 44 -> 40 (13 reps; a 7-rep run read 40 -> 43, noise); warm 36-42. Memory over 4 MB is still released.

### Deep
research round 9 (wasm-stuck) measured WebKitGTK 63 -> 40 ms; the round 7 hook.js overstated stuck memory because it kept old memories alive.

## 2.8.0 · API 2 · 2026-10-31

### Quick
New default autoTries: whole-number columns of up to 100,000 values try every number coding on their first block only. Pack 1.02 to 1.24x faster, files 0 to 1.3% bigger on such lists; `autoTries: false` gives the 2.7.0 bytes. Old files open the same.

### Details
The owner picked "Yes, automatic" on the card (2026-10-31). The number picker (packRun) gets `auto` from the object layer: when the first block of a column comes out as whole numbers, the column counts as stable and later blocks skip the full tries as quickTries does, but only while the column has at most 100,000 values; a stable column re-checks every way every 32nd block (was every 8th). A block far worse than the one before (99x the bytes per value) would turn the full tries back on. packAsync workers get autoTries too. Byte-identical to the research build (memory-compression-auto4) on 30 list/option pairs in Node. tests/memory-compression-auto-browser.js: 2.8.0 against autoTries: false, mode 'balanced', 9 rounds, then 21 rounds for the cells that looked slower.

### Deep
Pack ms, autoTries vs false (x faster), bytes: links 60k Chromium 1.12x, Firefox 1.16x, WebKitGTK 1.05x, +0.30%; events 40k 1.24/1.13/1.09x, +1.13%; users 20k 1.02/1.11/1.15x, +0.27%; events 100k 1.19/1.12/1.12x, +1.30%; links 150k 1.12/0.99/1.05x, +0.13%; events 300k 1.07/1.02/1.03x, 0.00%; users 150k 1.10/1.23/1.06x, -0.03%. The first 9-round run showed Chromium events 100k at 0.91x and 300k at 0.94x and Firefox events 40k at 0.91x; at 21 rounds they were 1.19x, 1.07x and 1.13x (noise). Research history: an 8% worse-block guard, a margin gate and a runner-up hedge were tried and dropped (each spent the time back); the range cap kept the gain where it is.

## 2.7.0 · API 2 · 2026-10-30

### Quick
New opt-in setting quickTries: true tries every number coding on the first block only: packing 0 to 20% faster on lists with number columns, files 0 to 1.1% bigger. Off by default; default output byte-identical.

### Deep
quickTries (opt-in, off by default): the number picker tries every way on the first 8,192-number block only (was the first two); later blocks reuse the winners. Same format. Default output byte-identical to 2.6.6 (60,000-row list, five browser lists). Balanced pack medians base/off/on/control: Links 60k Chromium 103.7/111.4/85.3/105.5, Firefox 73/74/71/77, WebKitGTK 87/78/71/84, bytes +0.30%; Scene 30k 50.8/47.9/44.9/51.7, 42/42/37/42, 49/47/44/53, 0%; Events 40k 31.3/34.6/33.6/35.7, 23/23/23/22, 37/30/26/33, +1.13%; Users 20k 53.7/48.9/43.5/56.1, 34/36/30/35, 63/48/44/43, +0.27%; Features 10k 66.9/61.9/61.1/64.2, 51/55/53/51, 56/56/62/56, 0%. Worker path: packAsync gives the same bytes as pack with the setting on. Raw: research ideas-round-8/quick-tries/qt-*.json.

## 2.6.6 · API 2 · 2026-10-30

### Quick
Opening balanced or small packed columns is 2 to 12% faster; same rows, same bytes

### Deep
Balanced and small modes decode each 8,192-number block straight into the column (decInts, bpReadF, undeltaOf, decALP, decChunk take an optional target) instead of making a block array and copying. open() 2 to 12% faster in Chromium 155, Firefox 158 and WebKitGTK 2.52.6 (lower is better), no balanced cell slower; fast mode never reaches this code. Rows and packed bytes unchanged. 82 module checks and FULL=1 fuzz (25 checks) pass. Research and numbers: /mnt/project-files/js-modules-research/memory-compression-jso/ideas-round-7/decode-into-column/.

## 2.6.5 · API 2 · 2026-10-26

### Quick
Fixed: nested rows whose key names contain a control character could get another row shape's field names.

## 2.6.4 · API 2 · 2026-10-24

### Quick
Column pages keep nested objects, arrays, coordinate pairs and date-time columns in pieces and make each value when its row is read: scene-item page memory 312 to 148 KB, page open up to 2x faster; reading every row is 80 to 300 ns slower.

### Deep
memory-compression 2.6.4: a column page of a view (pager pageView, view()) keeps nested objects, arrays, coordinate pairs and date-time columns in pieces and makes each value when its row is read, instead of building them for every row on open (new Col modes 7 to 10: records, arrays, tuples, date-times; the same recipe goes down into nested columns through Dec.lazyNow and lazyAt; a record row is made by a generated one-line function, a date-time by a 256-day cache). Briefed as 2.4.5 on much older code: the diff failed on 3 of 13 hunks against 2.6.2 (the Col comment, the Col.full lines and the FSST hunk, because lazy text columns got a row cache, Col.cut/fill/make and lazyCol since 2.4.4); ported by hand: Col.cut hands modes 7 to 10 to a.row(i) before the read counter, so they are never turned into plain arrays by the 2.5.0 row cache (that would hold every object again), Col.make/full already cover them (m >= 4 goes to make, whose last branch calls a.row), colBytes counts the four kinds. Every other hunk applied unchanged (tuple, arrays, times, template, records, recordRow, FSST/CT_STRR/template now use lazyNow). unpackAsync/onRows are untouched (lazyText is only set by view). Falls back to the eager build with no generated code, for records with several shapes, for format 1 and for files with references. No format change, no new option; packed bytes identical (same hash in all three browsers on Links, Scene items, User records; the encoder is not touched). One visible change: with generated code allowed, v.get(i).style (or any nested value) is a new object on every read, not the same object each time. File 398,411 to 402,899 B (+4,488 B). Checks: run.js 80 passed (quick, FULL=1, --js-only, --disallow-code-generation-from-strings; one new case, one existing report case updated: a nested column is now counted as pieces), core 25, router 15, kits --quick --only memory passes. Real heap, Chromium 155, forced GC, one 2,048-row page as columns, lower is better: Scene items 312 to 148 KB (-53%), User records 256 to 116-123 KB (-52 to -55%), Links 141 to 142 (unchanged); the memory report says 126 and 109 KB (85% and 90% of real). Page open (view plus first row, every column ready), lower is better, median of 3 passes x 40 turns, one build per page in a fresh browser: Chromium Scene items -24 to -33%, User records -27 to -30%; Firefox -34% and -42%; WebKitGTK -54% and -50% (0.60 to 0.28 and 1.10 to 0.55 ms); Links unchanged (-11 to +2%). Reading all 2,048 rows one by one is slower, as the brief said, by more than 5%: Chromium Scene items +29 to +33% (+83 to +98 ns a row), User records +40 to +71% (+142 to +298 ns, this cell is bimodal: the same-file control moved +18%), Firefox Scene items +16% (+93 ns), User records +19% (+133 ns); WebKitGTK reads -9% and -13% (whole-ms clock, 10 views per timing). Links, which has no nested columns, read +26% and +5% in two Chromium runs (same-file control +2%) and +6% in Firefox: not explained by the change and not repeatable, so noise. The date-time path is covered by the new test but no sample list in the lists holds a regular timestamp column, so it has no measured gain.

Shipped in JS-modules PR 166.

## 2.6.3 · API 2 · 2026-10-24

### Quick
unpackAsync() now opens number columns written by the number picker a few blocks at a time, so a long coordinate column no longer holds the page for 15 to 25 ms; same values, same packed bytes, unpack() unchanged.

### Deep
memory-compression 2.6.3: unpackAsync opens a number column stored by the number picker (CT_ADAPT) in slices of about 5 ms: the picker gets unpackStart and unpackStep (the same block decoder as unpack, two or more of the independent 8,192-number blocks per call), the object layer gets Dec.adaptAsync (columnAsync now routes CT_ADAPT to it) and divides by the decimal scale in slices; slicedLoop and stepFor take an optional first step and minimum step. unpack() is unchanged. Briefed as 2.4.8 on much older code; all four hunks and the test case still applied by hand to 2.6.2 (the 2.6.0 onRows path is not touched: adaptAsync leaves depth alone, so onRows still fires only for the top-level record list). No format change, no new option: packed bytes identical to main 2.6.2 in 63 of 63 node cells (7 lists x sizes 1,000 / 5,000 / 30,000 x fast, balanced, small, with and without code generation) and in the browsers (e.g. 1,304,865 B links, 1,399,404 B coordinates); unpackAsync values equal unpack in the same cells. File 398,411 to 400,726 B (+2,315 B). Checks: run.js 79 passed (quick, FULL=1, --js-only, --disallow-code-generation-from-strings; one new case, a 30,000-row list with three float columns), core 25, router 15, kits --quick --only memory passes. Speed, balanced mode, unpackAsync, lower is better, median of 3 passes x 40 turns, one build per page in a fresh browser, same-file control, whole-ms clocks in Firefox and WebKitGTK so single cells move by about 10% between identical builds. The page's longest gap while opening, coordinates (20,000 features): Firefox 17 to 9 ms (-47%), Chromium 21.4 to 6.9 (-68%), WebKitGTK 17 to 9 (-47%); map features 10,000: Firefox -12%, Chromium -40%, WebKitGTK 0%. Total unpackAsync time is not lower: slower by more than 5% (control in brackets) in WebKitGTK log events 7 to 11 ms (+57%, control -9%), user records 15 to 19 (+27%, -5%), coordinates 36 to 39 (+8%, +5%), links 19 to 20 (+5%, 0%), map features 20 to 21 (+5%, +5%); Firefox map features 22 to 24 (+9%, -8%) and links 17 to 18 (+6%, +11%); Chromium faster or level in total (user records -31%, coordinates -16%, links -6%, scene items -6%), but its gap on scene items was 5.3 to 5.8 (+9%) and WebKitGTK links gap 6 to 8 (+33%, control +25%). Details in RESULT-three-browsers.md.

Shipped in JS-modules PR 165.

## 2.6.2 · API 2 · 2026-10-23

### Quick
Packing lists is a little faster in balanced mode for many list shapes (up to about 12% on event and map-feature lists); packed bytes are the same.

### Deep
Three edits inside the number picker's encIntWith: the outlier way counts bit widths straight from the values and returns early when no value is an outlier; the run-length way counts runs first and gives up before building lists; the dictionary way uses the table-by-value only when the range is under max(65536, 16 x block length). Packed bytes identical to 2.6.1 in 864 of 864 cells. No new setting or behavior. Speed (lower is better, balanced mode, 15 alternating turns): users 20k lists -26% Chromium, -2% Firefox, -4% WebKitGTK; events 40k -12%, -4%, -12%; map features 10k -11%, -6%, -9%; scene items and links about 0% (links +9% in Firefox quick pass, -3.5% at full rigor with control +2.3%). The briefed 3 to 16% gain in all three browsers did not reproduce for scene items and links. Nothing confirmed over 5% slower. Size: +333 B.

## 2.6.1 · API 2 · 2026-10-23

### Quick
pack() writes into one output buffer it keeps instead of a new array for every 1 MiB piece, so a big pack leaves less garbage; freeBuffers() and a 2 s idle spell release the buffer. Same bytes out.

### Deep
memory-compression 2.6.1: pack() of bytes and typed arrays writes its finished pieces into one output buffer that it keeps between calls and copies out once, instead of making a header array, a chunk copy and a joining array for every 1 MiB piece (briefed in firefox-pack-buffer-2026.10.23; first labeled 2.5.2 on a 2.5.1 base, relabelled 2.6.1 after main moved to 2.6.0, and 2.5.2 is also used by an unmerged picker change in this file). No format change: packed bytes identical to main in 448 of 448 node cells (7 lists x 5 sizes x fast, balanced, small, pack and packAsync, plus 11 typed arrays from empty to 20 MB x 7 option sets, plain JavaScript and WebAssembly), with generated code allowed and refused. Every result is its own array (ob.slice), exact length, byteOffset 0: new checks show two consecutive packs are independent, a kept result does not change while other packs run, mutating or zeroing one result changes no other, a 20 MB random pack (over the 8 MB keep limit) keeps nothing.

Memory. The kept buffer (grows by doubling from 64 KB, never kept above 8 MB) is resting memory, so it is released: freeBuffers() drops it, core.trimMemory() drops it, and a kept buffer of 1 MB or more is dropped by the existing 2 s idle timer (same one that empties the number-column pool and the WebAssembly memory). New core.dropPackBuffer() returns the bytes released (used by the checks). Kept after packing 10 arrays (16.4 MB in, 6.45 MB out): 3,390,576 B. Process RSS after six rounds of packing them, base to new: Firefox 182.1 to 159.3 MB (-23 MB, less garbage left behind), Chromium 150.2 to 152.2 (+2), WebKitGTK 345.5 to 342.5; RSS does not fall at release in any browser. Typed arrays made per pack of a 16.4 MB array: 60 to 7 (Node count).

Size: built file 396,817 to 398,078 B (+1,261 B; the brief's 336,684 B base does not match this tree).

Timing (one build per page in a fresh browser; synthetic 16.4 MB stand-in for the brief's scene arrays, because the real arrays were not on the machine; lower is better). 16.4 MB pack, 15 alternating turns, warm median: Chromium 48.6 to 44.8 ms (-8%), Firefox 48.6 to 46.0 (-5%), WebKitGTK 46 to 43 (-7%); worst pack of a turn -15%, -7%, -13%. Full rigor (40 turns x 3 passes + same-file control): Chromium 16.4 MB warm 49.1 to 45.7 (-6.9%, control 0.0%), first pack 60.9 to 60.7 (the quick-pass +7% was noise); Firefox 2,048 links fast 1.80 to 1.76 (-2.2%, control 0.0%; quick pass had said +4%); WebKitGTK 2,048 links balanced 12 to 12 (0.0%, control 0.0%; quick pass had said +9%). The brief's claims are NOT reproduced at their size: WebKitGTK -40% became -7%, Firefox 4 to 20% became 5%, and the worst-pause drop of 37 to 39% became 10% in Firefox (worst pack of 15 turns). GNOME Web numbers in the brief cannot be checked (dropped from testing). Not re-run at full rigor: Firefox 2,048 nodes fast (+3% quick), WebKitGTK longest gap after the 16.4 MB pack (1 to 3 ms on a 1 ms clock).

Checks: 79 module checks (main 2.6.0 has 77, plus 2 new) pass in quick, FULL=1, --js-only, --disallow-code-generation-from-strings and FULL=1 with both; core 25 (1 new), router 15; node tests/kits.js --quick --only memory passes. Node was used for pass/fail, byte identity and counts only.

## 2.6.0 · API 2 · 2026-10-23

### Quick
unpackAsync takes an optional onRows(rows, from, to), called after each slice of a long record list so a page can use the first rows early; first rows 14 to 49% sooner on 60,000 links, whole call unchanged.

### Deep
memory-compression 2.6.0 (briefed as 2.4.13; main is already 2.5.1, so a 2.4.13 label would sort below the shipped version, and 2.5.1 is taken, so it ships as the next minor because it adds an option). unpackAsync(bytes, { onRows(rows, from, to) }): for a long list of same-shape records (the case unpackAsync already slices, 2,048 rows or more) the callback runs after each slice with the array being filled; rows[from] to rows[to - 1] are final, ranges are contiguous and cover the list once, and the array is the one the call returns. Not called for short lists, mixed shapes, shared objects, other values or lists inside rows; a value that is not a function is ignored. Decided behavior: a callback that throws makes the call reject with that error (rows made so far are dropped, the next call is whole, no hang; tested with a throw at the first, second and last call); a promise it returns is not waited for; do not change rows in it. Unused, nothing changes: three edits (one line in unpackAsync, one variable and two calls in recordsAsync); packed bytes and unpacked rows identical to 2.5.1 in 9 node cells (3 modes x 3 sizes); size +782 bytes (396,035 to 396,817; gzip -9 115,068 to 115,365, +297), of which 354 bytes are code and the rest the header and comment lines (brief said +0.4 KB, the code alone). Checks: 77 module checks (74 before, 3 new: ranges contiguous, in order, none twice or missing, rows final and equal to unpack() when announced, same array returned, 2,048 / 5,000 / 30,000 rows x 3 modes; not called for short lists / mixed shapes / other values / nested lists; throwing callback rejects) pass in quick, FULL=1, --js-only, --disallow-code-generation-from-strings, and --js-only with it; node tests/kits.js --quick --only memory passes. Timing (browsers only, one at a time, lower is better, 40 turns x 3 passes, medians of pass medians, one build per page in a fresh browser, same-file control): first rows ready with onRows against the whole call without it, 60,000 links, page that forbids generated code: Chromium 38.0 to 19.2 ms (-49%), Firefox 23.6 to 14.3 (-39%), WebKitGTK 21 to 18 (-14%); page that allows generated code: 21.6 to 17.4 (-19%), 18.0 to 13.9 (-23%), 20 to 17 (-15%). Scene items 30,000: -36% / -10% / -5% (forbid), -10% / -4% / 0% (allow); User records 20,000: Chromium -31%, WebKitGTK -10% (forbid), -5% / 0% (allow, Chromium / WebKitGTK); Map features 10,000: no gain (-4% to +1%). The brief's 30 to 55% therefore holds for links on a page that forbids generated code in Chromium and Firefox only; WebKitGTK gains 14%, not 39%, and a page that allows generated code gains 19 to 23%. Whole call with onRows against without: within +-5% in every cell except WebKitGTK scene items (+6%, one 1 ms timer tick; control +12%); onRows unused against 2.5.1: within noise (Chromium links on a forbid-generated-code page read +29% once because that cell is bimodal, about 21 or 38 ms in both builds; control +1%; an earlier full run of it read -5%). Longest page gap not changed beyond noise. WebKitGTK reports whole milliseconds, so one tick is about 5% on a 20 ms call. Firefox full rigor covered links, scene items and map features only (user records in the quick pass). Timing from the quick pass alone is in the research folder. GNOME Web not run.

## 2.5.1 · API 2 · 2026-10-23

### Quick
Packing a long number column now tries every way on every 8th block instead of every 4th: 30,000 scene items pack 4 to 10% faster (balanced), 60,000 links 4 to 5%; packed size within 0.2%. No format change.

### Deep
memory-compression 2.5.1 (briefed as 2.4.12; main is already 2.5.0, so a 2.4.12 label would sort below the shipped version and ships as the next patch). One line in src/picker.js packRun: for a number column of 8,192-number blocks, the first two blocks and every 4th block tried every way and the rest only the ways that already won; now every 8th block (k % 8) plus the first two. Columns up to 24,576 numbers (three blocks) are unchanged. Two comments follow (picker.js, and the pager.js hint comment). No format change: a file packed before opens as before and a pack made after opens in older versions.

Packed size (node, byte counts; 138 cells = 7 lists x sizes 1,000 to 100,000 x fast, balanced, small; with and without --disallow-code-generation-from-strings, sync and packAsync): 128 cells byte-identical, 10 cells changed (all lists with a number column above 3 blocks, balanced and small only): 30,000 links -0.028% / -0.027% (650,990 to 650,806; 649,583 to 649,407); 100,000 links +0.086% / +0.087% (2,179,840 to 2,181,706; 2,174,367 to 2,176,258); 30,000 scene items -0.004% / +0.0004%; 30,000 user records -0.078% / -0.082%; 30,000 log events -0.21% / -0.17%. Separate runs: 60,000 links 0.000%, 200,000 links +0.009% / +0.007%. Every changed pack opens to rows equal to the source in this and in the previous build (and the old pack opens in the new build): 138 of 138 cells.

Pack time, balanced and small, 40 rounds x 3 passes (median of pass medians) plus one pass with the two copies swapped, lower is better, base to new: 30,000 scene items balanced Chromium 59.3 to 57.0 ms (-4%), Firefox 53.6 to 48.1 (-10%), WebKitGTK 57.5 to 54.5 (-5%); 60,000 links balanced -5%, -4%, -4%; 40,000 log events balanced -8%, -8%, -8%. No cell is slower than base outside the noise (largest, Chromium user records, is a harness artifact: it flips from -8% to +48% when the two copies change places and a one-copy-per-page run shows -11% balanced / +3% small). The brief's claim of 5 to 25% shorter for scene items in balanced mode is only partly confirmed: -4 to -10% here (-11% with one copy per page in Chromium). Unpack code is identical; unpack differences between copies flip sign when the copies are swapped (same-file control moves by +-6 to 18%).

Checks: 74 module checks pass in quick, FULL=1, --js-only, --disallow-code-generation-from-strings and both together; node tests/kits.js --quick --only memory passes. The brief said 70 checks; main has 74.

## 2.5.0 · API 2 · 2026-10-23

### Quick
Column pages hold text lazily: page open up to 45% faster, held text columns 62 to 89% smaller; a column read row by row is made in one pass, so reading rows costs about what it did in 2.4.9; memory report counts text and nested data.

### Deep
memory-compression 2.5.0 makes column pages hold text lazily, keeps reading rows as cheap as before by turning a column that is read row after row into its strings in one pass, and makes the memory report honest. It is the work briefed as 2.4.4 (lazy text columns); 2.4.4 is a reserved number and 2.4.9 already exists on this branch, so it ships as the next feature release, 2.5.0. No format change: old files open, new files are the same bytes. Built file 373,998 to 379,361 B (+5,363 B, +1.4%). This entry replaces the first 2.5.0 entry of the same unmerged pull request (one release, not two).

1. Lazy text in column pages. view() (and so the pager's pageView pages) keeps top-level text columns whole until a row is read: plain text stays one decoded string plus a 4-byte row end per row (a string is cut out when a row asks for it), pattern text such as "Item 12 flow" stays the pattern, its numbers and small lookup tables and is put together per row. Pattern text needs generated code; on a page that forbids it (or with MEMORY_COMPRESSION_NO_EVAL) it is built at open as before, so no new policy need. Nested text, dictionary text, dates and number columns are untouched; unpack() is unchanged.

2. Row cache (the mitigation). Cutting one string per get(i) cost 37 to 129 ns a row more than 2.4.9 (first 2.5.0 build; one build per page: reads +23 to +135% in Chromium and Firefox, +117 to +200% in WebKit browsers). A text column that has been read n/32 times (at least 32; lists up to 16,384 rows) is now turned into its strings in one tight pass, becomes a plain column and later reads cost what any column costs. A page opened and read for a row or two stays whole, so the page-open and memory gains stay. Col.get is back to a small body (modes 0 to 3, one fall-through), one Col class, so no polymorphic call sites. Given up: a page whose text columns are read right through holds its strings again (memory back to the 2.4.9 level: Scene items 306 vs 306 KB Chromium heap, 453 vs 453 KB Firefox; User records 377 vs 378 / 578 vs 576) and the work of making them moves from open to the first scan (open plus reading every row is within the 2.4.9 cost or better in all four browsers, see below). Columns above 16,384 rows are not made in one pass (a read must not wait for it), so a long list read row by row keeps the lazy per-row cost; the slices of unpackAsync stay short.

3. Page open and memory gains kept (one build per page, 3 fresh passes of 40 rounds, medians, lower is better): page open Scene items 0.39 to 0.30 ms Chromium (-24%), 0.44 to 0.37 Firefox (-17%), 0.64 to 0.50 WebKitGTK (-22%), 0.64 to 0.50 GNOME Web; Log events -26%, -45%, -14%, -14%; User records -14%, -8%, -12%, -15%. Held page memory (all columns restored, one row read; Chromium heap / Firefox page zone, KB per page, 2.4.9 to now): Scene items 304 to 207 (-32%) / 453 to 395 (-13%); User records 376 to 305 / 575 to 545; Log events 105 to 12 (-89%) / 120 to 46 (-62%).

4. Chromium Map features page open +61% and pager +143% (first 2.5.0 report): found to come from the test harness, not the module. Two builds in one page share V8's compiled copy of every generated function whose source text is the same, and so its type feedback; giving each build's generated code a distinct comment removed the gap (+39 to +52% became 0 to +8%), and a build alone in a page shows 2.12 / 2.09 / 2.07 ms for 2.4.9 / 2.5.0 first build / this one. Nothing to fix in the module. (A same-page A/B also hides the read cost above, because the loop's get() call site sees three builds; the tables here use one build per page, taking turns across fresh browsers.)

5. Memory report. view().memory().restored counts what the open columns take: 32 bytes for a long string cut from a bigger text, shared text once, dictionary tables, nested arrays and objects, the lazy columns, the strings of a column that has been made, and 8 KB for the open view. Against real memory the estimate still goes the two ways of the two engines: Firefox real vs report (KB per page, held / read right through): Scene items 395 vs 324 / 453 vs 395, User records 545 vs 450 / 576 vs 495, Log events 46 vs 47 / 132 vs 138 (80 to 87% on pages with small nested arrays, whose objects Firefox makes about twice as large as the estimate); Chromium counts about 6 to 19% above its JS heap on the same pages (number columns are outside its heap). Not changed: one constant cannot fit both engines.

6. Checks. 73 checks pass (72 before: new "a text column read row after row is turned into its strings", the FSST check asks for the memory number before the whole page is read) in quick, FULL=1, --js-only and under --disallow-code-generation-from-strings; node tests/kits.js --quick --only memory passes. Packed bytes identical to 2.4.9 in 126 of 126 cells (and packAsync), with generated code allowed and refused; view get/field/column/slice/toArray, read every row in turn, equal unpack().

## 2.4.10 · API 2 · 2026-10-23

### Quick
Pages that forbid generated code now save lists of records faster (fast pack of 60,000 links 15 to 32% shorter; balanced up to 16%). pool.start() returns a promise that resolves when the workers are warm. Same bytes and format.

### Deep
memory-compression 2.4.10 makes saving (pack, packAsync) of record lists faster on pages that forbid generated code, and makes pool.start() return a promise. No format change: the packed bytes are identical to 2.4.9 in all 162 node cells (9 lists x 6 sizes x fast, balanced, small; with and without generated code) and in all 240 browser cells. Built file 373,998 to 390,673 B (+16,675 B, +4.5%; the timed file was the same except the version line, 390,672 B; gzip -9 112,242 to 113,362 B, +1,120 B). 1. No-eval save side: sixteen fixed functions (1 to 16 fields) split rows into columns with keys and number flags read once before the loop; more than 16 fields keeps the old loop; pages that allow eval still use the generated code (unchanged, same time within the harness noise). Browser results, CSP page without eval, ms before to after, median of 3 passes of 40 alternating rounds, lower is better. Fast pack, 60,000 links: Chromium 30.1 to 20.8 (-31%), Firefox 32.1 to 21.9 (-32%), WebKitGTK 35 to 27 (-23%), GNOME Web 33 to 28 (-15%); 30,000 scene items -14 to -25%; 20,000 user records -10 to -20%; map features (10,000) -5 to 0% (nested coordinates dominate). Balanced pack: 60,000 links Chromium 124 to 124 (0%), Firefox 108 to 92 (-16%), WebKitGTK 109 to 105 (-4%), GNOME Web 114 to 111 (-3%); scene items -4 to -8%; user records -3 to -13%. packAsync with a warm pool, fast, 60,000 links: Chromium 29.7 to 19.9 (-33%), Firefox 30.7 to 19.5 (-36%), WebKitGTK 35 to 22 (-37%), GNOME Web 37 to 23 (-38%); balanced -8 to -16%. One cell at the line: packAsync balanced map features (10,000) in Chromium 59.6 to 62.4 ms (+5%, passes +5/+8/+5; same cell in the control run -7%); sync pack of the same list is -5%. Cells in WebKitGTK and GNOME Web of 2 to 4 ms read in whole ms. Eval-allowed pages: pack and packAsync within -16% to +9% (median of passes) with no code change on that path; the control (base against a second copy of the base) moved between -13% and +11% in the same cells, so these are harness noise (the second copy tends to read a little slower in this harness). Unpack and unpackAsync were not changed and were not timed again at full rigor (quick pass only: differences up to +114% in one Chromium cell and the same size both ways, noise). 2. pool.start() returns a promise: true when the warm-up pack (2,500 records through the workers) has finished, false when called again or on a closed pool; a pool the page policy blocks is only found out during the warm-up, which then runs on the page and resolves true. A caller that ignores the return value works as before (tested in node with the existing start() check and in the four browsers, where the harness ignores it). await start() takes 81 ms in Chromium, 53 in Firefox, 84 in WebKitGTK and 83 in GNOME Web; the first packAsync of 60,000 links after it is 190, 111, 207 and 225 ms against 186, 118, 220 and 212 ms for start() plus 0.5 s idle in 2.4.9 (same within the control spread of 3 to 6%). The first packAsync with no start() at all is 260, 158, 266 and 286 ms, so start() plus half a second of idle saves 74, 40, 46 and 74 ms; that saving already exists in 2.4.9 and 2.4.10 only adds the promise. Checks: module checks 71 (was 70; new check: start() resolves true once, then false) in quick, FULL=1, --js-only and generated-code-refused modes, core 24, router 15, node tests/kits.js --quick --only memory passes. Node was used for pass/fail only.

## 2.4.9 · API 2 · 2026-10-23

### Quick
2.4.9: packAsync and unpackAsync yield only when a slice is used up: total time 0.95 to 1.4x of pack/unpack (was up to 3.3x in WebKit); cold pager reads 66 to 94% cheaper; no-eval pages open up to 2.6x faster; pool.start() primes.

### Deep
memory-compression 2.4.9 makes the opt-in async features cheaper in total time and folds in two other speed wins. No format change, packed bytes identical to 2.4.6 in every mode (126 of 126 cells, with and without generated code), unpack/unpackAsync rows identical. Opt-in features only; pack() and unpack() are unchanged. Built file 363,323 to 371,946 B (+8,623 B, +2.4%).

1. packAsync() and 2. unpackAsync() (slowdown fixes). The yield after every column and every slice is gone: the module now yields only when the running slice has used its time (3 ms for packAsync, 5 ms for unpackAsync) or when the piece just finished would not fit in what is left; chunk sizes follow the time left in the slice; a list that packs in under 3 ms never yields. Measured in the four test browsers, 6 lists (4,000 to 60,000 rows) x balanced and fast, 40 rounds in turns, median of 3 fresh passes, control run of the main file against itself. packAsync with a pool of 3 within 5% of pack(), or sooner: 2.4.6 7 / 10 / 4 / 4 of 12 cells (Chromium / Firefox / WebKitGTK / GNOME Web), 2.4.9 9 / 12 / 11 / 11 of 12. The cells that were slow in WebKit: User records 20,000 balanced +21% / +25% to -14% / -15% of pack(); Map features 10,000 +7% / +3% to -30% / -30%; Links 4,000 balanced +86% / +76% to -32% / -27% (41 to 15 ms in WebKitGTK); fast mode Links 4,000 29 to 3.0 ms, User records 20,000 65 to 37 ms (62 to 35 in GNOME Web). unpackAsync within 5% of unpack(): 3 / 2 / 0 / 0 of 12 cells before, 7 / 6 / 3 / 5 after; in WebKitGTK Links 60,000 37 to 28 ms (+68% to +27% over unpack()), User records 55 to 25 ms (+206% to +39%), Links 4,000 26 to 3 ms. Worst remaining ratio 1.4x (was 3.3x). Honest cost: the page's longest gap (median) is 0 to 3 ms longer than before: packAsync 3 to 13 ms, unpackAsync 2 to 12 ms (17 ms on one list in GNOME Web); the 8 ms target by the median is met in 7 / 8 / 4 / 4 of 12 packAsync cells (was 9 / 11 / 5 / 6) and 11 / 3 / 7 / 8 of 12 unpackAsync cells (was 11 / 2 / 10 / 11). A long text column or a column encode is still one task of up to 9 ms. The pack()/unpack() A/B guard moves -32% to +35% per cell in the same direction as the control's -22% to +39% (copy B read slower in the control too), so it is noise and load order, not a change to those paths.

3. pager({ cold: true }). get() no longer reads the clock: it sets a flag, and the idle timer cools when it finds the flag clear for a whole interval (cooling still starts between coldAfter and twice coldAfter after the last read). One row read 1,000,000 times: Chromium 268 to 16 ns, Firefox 99 to 32, WebKitGTK 88 to 18, GNOME Web 88 to 16 (equal to the option off); get(i) scan of Links 60,000: Chromium 37.4 to 15.3 ms, Firefox 16.3 to 11.1, WebKitGTK 24 to 20, GNOME Web 22 to 18. 3 passes of 40 rounds plus a control pass.

4. cool() page gap in WebKit (8 to 11.5 ms). Investigated, not changed. The module's own page-side work is 1 ms or less per hand-over; a worker that runs the module's own pack(unpack()) loop with no messages gives the same 10 to 12 ms gap in WebKitGTK and GNOME Web (3 to 4 idle, 5 to 7 for a worker doing arithmetic or allocation, absent in Chromium and Firefox at 4 and 3.7), so the gap comes from the worker's packing load in WebKit's scheduling and is outside the module's control. Not claimed met.

5. Folded in from the Compression-improvement brief, measured apart. (a) Rows on pages that forbid generated code are built by sixteen fixed-arity functions (up to 16 fields; more, or a field named __proto__, keeps the old loop): unpack of Links 60,000 on such a page Firefox 68.6 to 26.6 ms, WebKitGTK 53 to 32, GNOME Web 37 to 31, Chromium 45.9 to 35.4 (inside the control spread of +/-17%); unpackAsync Firefox 68 to 26, WebKitGTK 65 to 30, GNOME Web 69 to 31; Map features unchanged. (b) pool.start() now also packs a made-up 2,500-row list once through the workers: the first packAsync of 60,000 links after 1.5 s idle is 220 to 191 ms (Chromium), 154 to 135 (Firefox), 263 to 232 (WebKitGTK), 270 to 230 (GNOME Web), about 70 to 130 ms of worker time at start; control spread about 6%. A variant where each worker only picks one small number column was inside the control spread and was dropped. The brief's slice controller was skipped as told. The brief reports 60 to 100 ms for priming; this build measured 19 to 40 ms.

Checks: 68 object-layer checks (64 before, 4 new; 3 of them fail on the 2.4.6 file: yield only when the slice is used up, cold get() reads no clock, pool.start() primes), 24 core, 15 router, also with --js-only, without code generation and with FULL=1. CSP: only 'wasm-unsafe-eval' and worker-src blob: are used; nothing added. The versions.py check shows one pcodec-js label mismatch from the separate open PR 139 and a 2.4.7 section in this changelog from the separate warm() work (not in this branch). Raw runs and harness: /mnt/project-files/js-modules-research/memory-compression-jso/2.4.9/.

## 2.4.7 · API 2 · 2026-10-23

### Quick
New opt-in warm(): call it at idle and it packs and opens a made-up 1,200-row list in 18 short tasks, so the first big pack is 12 to 39 ms faster (log events, four browsers). Costs 32 to 65 ms at idle. No format change.

### Deep
memory-compression 2.4.7 adds MemoryCompression.warm(opts), opt-in, built on 2.4.6 (so on 2.4.3). It returns a promise that resolves true (false if the warm-up could not run). Call it once when the page is idle: it starts the WebAssembly helper, then packs and opens a made-up 1,200-row list (balanced mode) one column at a time, nine single-column lists (whole numbers, decimals, timestamps, short text, true/false), every pack and every open in a task of its own (18 yields through the existing yield helper), and throws the result away. Nothing is stored, no new policy need (only 'wasm-unsafe-eval' as before), packed bytes and the format are unchanged. Why: on a fresh page the first pack of a big list ran the number-column paths (1,024 rows or more) for the first time in the engine. First pack of 20,000 log events, balanced, fresh page each time, median of 3 runs of 12 pages (ms, lower is better): without warm() / after warm(): Chromium 155 82 / 43 (-48%), Firefox 158.0 57 / 45 (-21%), WebKitGTK 2.52.6 93 / 54 (-42%), GNOME Web 46.5 98 / 59 (-40%). 20,000 user records: Chromium 129 / 98 (-24%), Firefox 82 / 67 (-19%), WebKitGTK 101 / 91 (-10%), GNOME Web 104 / 115 (+11%, inside the 16% spread of the same-file control, so not shown to be a gain). Cost: warm() itself takes 38.8 ms (Chromium), 32.0 (Firefox), 65.0 (WebKitGTK), 61.0 (GNOME Web) of main-thread time, spread over 18 tasks; it moves work to idle time and is wasted if no big list is packed soon after. Slicing: the brief's version packed and opened the list in two blocks (one 16 to 32 ms task for the pack); measured here it held the page 28 ms (Chromium) and 21 (Firefox) at the median, and 40 to 50 ms in about half of the WebKit reps (the probe read 4 to 9 ms in the other half), worst single rep 37 to 71 ms in the four browsers. The sliced version holds it (message-loop probe, median of run medians / worst single rep): Chromium 6.5 / 37 ms, Firefox 10.5 / 19.7 (idle floor of the probe 4.1), WebKitGTK 24 / 50, GNOME Web 20 / 38. Measured directly, the longest single step is the first number-column pack: 6.6 ms in Chromium, 6.7 in Firefox, 12 in WebKitGTK and 12.5 in GNOME Web (median of 8 fresh pages), so the 8 ms aim is met by the median step in Chromium and Firefox and missed by about 4 ms in the two WebKit browsers; it cannot be cut further without splitting the number picker itself. The worst single step in any of the 8 pages was 13.9 ms in Chromium, 9.1 in Firefox, 21 in WebKitGTK and 19 in GNOME Web. No slowdown of pack() or unpack(): the file only gains a function. With warm() not called, 2.4.7 against 2.4.6 reads within the same-file control's spread (control up to +35% on the first open in Firefox); cells over +5% were Firefox first pack +6%, first open +10%, user records +6%, second pack +7%, WebKitGTK first open +11% and user records +6%, Chromium second open +16%, each matched by a control cell of similar size. Checks: 66 object-layer checks pass (64 before), plain, with --js-only and with code generation from strings disabled (core 24, router 15). Two new checks: warm() resolves true and a later pack gives the same bytes; warm() yields at least 18 times (it never packs the list in one block). Both fail on 2.4.6 (no warm); the yield check also fails on the brief's single-block version. File size 363,323 to 365,375 B (+2,052 B, +0.6%).

## 2.4.6 · API 2 · 2026-10-23

### Quick
2.4.6: new opt-in unpackAsync() opens a long packed list in short slices so the page stays free, same value as unpack(); page held 2 to 8 ms instead of 8 to 26, but total time 1.0 to 2.4x longer (most in WebKit). No new policy need.

### Deep
New opt-in MemoryCompression.unpackAsync(bytes, opts): a promise for the same value unpack(bytes, opts) gives, without holding the page for the whole open. A packed long list of same-shape records (2,048 rows or more, format 2 or newer, no shared objects) is opened one column at a time and its rows are made in slices of about 5 ms with a yield between slices; the columns inside are opened the same way (records in records, arrays: lengths then items, coordinate pairs and tuples). Everything else (short lists, mixed shapes, shared objects, numbers, text, bytes) is opened exactly as unpack() does, so the value is always the same; a damaged file comes back as a rejected promise, never a throw. It uses no workers and no timers beyond the yield, so a blocked or silent worker cannot hang it (a check proves this, see below). unpack() and packAsync() are unchanged in what they return. The yield helper now uses one shared message channel (setImmediate in Node) instead of a new channel per yield. Opt-in: nothing changes unless you call it. No format change. CSP: nothing new is needed (no worker-src, no unsafe-eval; without code generation the row builder is a plain loop); the only additions the module ever asks for stay 'wasm-unsafe-eval' and worker-src blob: (for packAsync pools and the pager's cooling worker). Built file 355,443 to 363,323 B (+7,880 B, +2.2%).

Measured in the four test browsers, balanced file, five long lists plus 4,000-row Links, A/B in one page in turns (15 rounds per cell, median of 5 runs, browser restarted per run; the page's longest gap is a message-loop probe running the whole time, 9 passes per cell and run). Lower is better. Page gap while unpackAsync runs (median) against the time unpack() holds the page: Chromium 155 1.8 to 7.7 ms (unpack holds 9.3 to 21.3); Firefox 158.0 6.8 to 7.9 (12.3 to 20.4); WebKitGTK 2.52.6 3 to 8 (8 to 25); GNOME Web 46.5 3 to 7 (8 to 26). Total time, unpack() to unpackAsync (ms): Links 60,000 rows Chromium 24.3 to 26.0 (+7%), Firefox 18.6 to 19.2 (+3%), WebKitGTK 18 to 30 (+67%), GNOME Web 19 to 30 (+58%); Scene items 30,000: 16.3 to 18.2 (+12%), 17.3 to 18.4 (+6%), 17 to 32 (+88%), 16 to 31 (+94%); Log events 40,000: 9.2 to 9.2 (0%), 10.7 to 9.7 (-10%), 8 to 15 (+88%), 8 to 14 (+75%); User records 20,000: 11.1 to 15.0 (+35%), 12.8 to 16.2 (+26%), 17 to 39 (+129%), 16 to 35 (+119%); Map features 10,000: 27.0 to 27.6 (+2%), 21.5 to 26.5 (+23%), 26 to 55 (+112%), 25 to 51 (+104%); Links 4,000 rows: 2.0 to 2.3 ms in Chromium, 1.3 to 1.8 in Firefox, 2 to 14 in both WebKit browsers. A 3-pass re-check (40 rounds, fresh browser each pass) gave the same picture: unpackAsync takes 1.09 to 1.34 times unpack() in Chromium, 1.01 to 1.15 in Firefox, 1.61 to 2.13 in WebKitGTK and 1.61 to 2.36 in GNOME Web.

Honest limits. The total time is not shorter anywhere it matters: more than 5% longer in 20 of 24 cells of the main table (Chromium 4 of 6, Firefox 4 of 6, both WebKit browsers 6 of 6); within 5% or shorter only in Chromium Log events (0%) and Map features (+2%) and Firefox Links 60,000 (+3%) and Log events (-10%). The cost is the yields while the new objects are made. The 8 ms target for the longest page task is met by the median in all 20 long-list cells of the main run (WebKitGTK Map features exactly 8.0, Firefox Map features 7.9), but not by the re-check in Firefox Log events (8.9) and Map features (10.1); and single worst gaps are far above 8 ms: 58.2 ms (Chromium Scene items), 39.2 (Firefox Map features), 46 (WebKitGTK Map features), 17 (GNOME Web), probably garbage collection after a row loop. So "no page task over 8 ms" is not shown. A long text column is still one task. unpack() code is untouched: its A/B guard against 2.4.3 shows -14% to +33% per cell in the main run and, in the re-check, up to +20% in some cells; a control run of the 2.4.3 file against a copy of itself shows the same spread (-7% to +22%, Firefox Log events +17.5% in all three passes), so those cells are noise and load order, not a slowdown of unpack(). packAsync with the shared yield channel against 2.4.3 (no pool): main run -9% to +13%, re-check -12% to +12% against a control spread of -8% to +12%, a tie within noise.

Rows: unpackAsync results were compared with unpack() value by value, every row and every field (exact numbers, key order), in 120 cells (6 lists x 5 runs x 4 browsers), and the 2.4.3 and 2.4.6 packers make the same bytes: all identical. CSP pages (default-src 'none'; script-src 'self' 'wasm-unsafe-eval' with worker-src blob:, with worker-src 'none' and with no worker-src): unpackAsync beside a packAsync that uses a pool of 3 resolved with the same value in all four browsers on all three calls, made no worker of its own and did not wait for the blocked ones (alone, 12,000 rows with nested arrays: 16 to 38 ms).

Checks: node test/run.js 64 of 64 (61 before, 3 new), also with --js-only and with code generation from strings disabled; test/core.js 24, test/router.js 15 (103 in all). New checks: unpackAsync equals unpack on 30 cases in three modes plus corrupt bytes; unpackAsync resolves with the same value, uses no worker and takes under 2.5 s beside a packAsync when the page blocks workers (error event after creation), the Worker constructor throws or workers stay silent; unpackAsync, packAsync and a second unpackAsync all settle when the yield runs through the one shared message channel. A one-off script also compared 113 more cases (every test set at 100 to 9,000 rows, three modes, other values, shared objects). Against the 2.4.3 build all 3 new checks fail (61 passed, 3 failed: no unpackAsync); with the shared channel broken (queue never served) the shared-channel check fails and the other 63 pass. Node timing was not used; Node was pass/fail only.

Version order: this entry follows 2.4.3 directly; 2.4.4 and 2.4.5 are queued and will be applied later, so 2.4.3 then 2.4.6 is intended. The diff was made against the 2.4.3 jso-layer.js and applied to it (all four hunks, offset 11 lines); the 2.4.3 pool.js, which falls back on a worker error or a 10 s silence, is kept as it is.

## 2.4.3 · API 2 · 2026-10-23

### Quick
2.4.3: new opt-in packAsync() packs a long list without freezing the page, same bytes as pack(); 60,000 rows balanced: 85 to 117 ms as one task, 54 to 83 ms total, longest page task 6 to 9 ms. Slower in a few short-list and fast-mode cells.

### Deep
New opt-in MemoryCompression.packAsync(value, { mode, workers }) (a promise for exactly the bytes pack(value, { mode }) makes, so the page stays free while a long list packs) and MemoryCompression.pool({ size }) (up to 3 workers, default the smaller of 3 and cores minus 1; each worker is a copy of this file made from a blob: URL, so a page with a content-security-policy needs worker-src blob: and nothing else new); MemoryCompression.workerSource() gives the file's own text for those workers; src/pool.js is new and build.py joins it; pack() and unpack() are unchanged and no file format changes. How it works: a long list of same-shape records (2,048 rows or more) is turned into columns in slices of about 3 ms (a first guess of 512 rows adjusted by the clock) with a yield between slices and between columns, nested columns (coordinate pairs, record lists inside records) too; every number column of 1,024 rows or more (the whole column: plain encode, core compression and number picker) goes to the workers as a transferred Float64Array and its control and data bytes are spliced back at the noted place with the 5-byte directory entries of the enclosing columns patched; text columns, text-dictionary codes and short columns stay on the page. Without a pool, without Worker or with workers the page blocks it runs the same slices on the page. Do not change the list while it runs. Fix over the prototype in the brief: if a worker fails (blocked by the page policy, crashes, or goes silent for 10 seconds plus 10 ms per 1,000 rows) the pool answers on the page from then on and the waiting packAsync packs the plain way, so the promise always settles with the same bytes (the prototype waited for ever on a worker that was blocked without an error event; the same kind of bug 2.4.2 had in cool()). Bytes: packAsync equals pack() byte for byte on all 240 cells of the four-browser run (6 lists x fast and balanced x with the pool and without it x 5 runs x 4 browsers) and the packed bytes of pack() are identical between 2.4.2 and 2.4.3 on the same lists; unpacked rows equal. Built file 329,312 to 355,443 B (+26,131 B, +7.9%; the brief's 338,562 to 345,540 B figure did not match this tree). Balanced mode, median of 5 runs of 15 rounds, pack on the page / packAsync wall (ms; lower is better) in Chromium 155.0.8059.39 / Firefox 158.0 / WebKitGTK 2.52.6 / GNOME Web 46.5: Links (60,000) 117.1 / 83.3, 84.7 / 54.5, 97 / 68, 104 / 70 (1.41x to 1.56x sooner); Scene items (30,000) 67.0 / 52.6, 49.4 / 33.6, 61 / 57, 64 / 55; Log events (40,000) 44.2 / 41.6, 31.4 / 27.8, 39 / 40, 43 / 45; User records (20,000) 62.9 / 58.1, 43.4 / 34.6, 59 / 69, 57 / 72; Map features (10,000) 75.9 / 51.6, 52.4 / 41.2, 73 / 83, 66 / 80; Links (4,000) 16.3 / 16.7, 14.1 / 10.5, 17 / 36, 17 / 35. The page is free: the longest gap between two page tasks while packAsync runs with the pool (median of 5 runs, ms) is 4.2 to 9.2 in Chromium, 3.7 to 7.7 in Firefox, 8 to 10 in WebKitGTK and 8 to 11 in GNOME Web on the five lists of 10,000 to 60,000 rows (against the whole pack as one task, 44 to 117 ms in Chromium, 31 to 85 in Firefox, 39 to 97 in WebKitGTK, 43 to 104 in GNOME Web); the ~8 ms task cap is met in Firefox on 5 of 5 of those lists and missed by 0.3 to 1.2 ms in Chromium on 3 (Links 8.3, Scene items 8.8, Log events 9.2), in WebKitGTK on 2 (Scene items 10, Map features 9) and in GNOME Web on 4 (Scene items 11; Links, User records and Map features 9; whole-millisecond clocks), and single gaps reach 15 to 29 ms in some of 45 passes per cell (worst 28.6 ms Chromium Log events), so it is not shown that no task exceeds 8 ms. The trade-off, plainly: packAsync is not always faster in total time. Balanced mode is slower by more than 5% only in the two WebKit browsers: User records +17% WebKitGTK and +26% GNOME Web (59 to 69 and 57 to 72 ms), Map features +14% and +21% (73 to 83 and 66 to 80), Links (4,000) +112% and +106% (17 to 36 and 17 to 35 ms); in Chromium and Firefox no balanced cell is more than 3% slower. Fast mode, where there is no number picker to move, is slower in more cells because every yield costs a little and short columns gain nothing from the workers: Chromium Log events 13.7 to 17.2 ms (+26%), User records 18.6 to 21.0 (+13%), Map features 14.7 to 16.3 (+11%), Links (4,000) 2.5 to 3.6; Firefox Links (4,000) 2.2 to 2.9; WebKitGTK and GNOME Web Scene items 22 to 32 and 21 to 33, User records 27 to 57 and 25 to 56, Map features 28 to 61 and 27 to 56, Links (4,000) 3 to 28 and 3 to 25 ms (the extra time on the 11-column Links rows is about 25 ms in the WebKit browsers; not isolated, but consistent with a slow yield after every column there). Use packAsync when a frozen page matters more than 10 to 40 ms of total time, in balanced mode on lists of 10,000 rows or more; keep pack() for background jobs, short lists and fast mode in WebKit browsers. Cost of starting: pool start 2.0 to 3.7 ms, first packAsync of a 2,000-row list on a fresh page 58 to 120 ms (the workers load the file: Firefox 58, Chromium 75, GNOME Web 95, WebKitGTK 120), the second 15 to 26 ms. Without a pool (slices only, balanced, ms, wall / longest gap): Links (60,000) 112.6 / 6.8 Chromium, 86.2 / 6.3 Firefox, 118 / 8 WebKitGTK, 115 / 7 GNOME Web. Speed guard for pack() (2.4.2 against 2.4.3 in turns in one page, 5 runs, then a re-check of 40 rounds in 3 passes with fresh copies of both files): no consistent change in any cell; cells above +5% in the re-check, all within the clock: Chromium Links (60,000) fast +7.3% (19.2 to 20.6 ms, passes +7, +2, +1), WebKitGTK Scene items fast +5.3% (19 to 20 ms, whole-millisecond clock), GNOME Web Scene items fast +10% (20 to 22 ms, passes 0, +10, +5), WebKitGTK Map features balanced +7.6% (66 to 71 ms, passes +8, +4, +8; GNOME Web, the same engine, -1.4%), WebKitGTK Links (4,000) balanced +6.7% (15 to 16 ms); the first run showed Chromium Links (60,000) fast +24% (17.0 to 21.1 ms) and it fell to +7.3% in the re-check, so it is reported as a possible small cost of the refactored column loop, not shown. CSP: checked in the four browsers with a page whose policy adds only 'wasm-unsafe-eval' to script-src and, in turn, worker-src blob: (workers used: 3 workers made, answers received from all of them, same bytes), worker-src 'none' and no worker-src under default-src 'none' (the workers are refused; packAsync resolves with the same bytes in 21 to 58 ms on the first call, 3 calls each, no new workers made after the failure). Checks: node test/run.js 61 of 61 (57 before, 4 new, plain and with --js-only and with code generation disabled; test/core.js 24, test/router.js 15), Node as pass/fail only: packAsync equals pack on 27 cases (fast, balanced, small; long, short and mismatched record lists, number columns); 60 more cases (every test set at 100, 1,500, 4,000 and 9,000 rows, balanced and small, top-level number columns in fast, balanced and small); a pool of fake workers that really run the worker script in the process (same bytes, jobs reached the workers, close() ends them, a closed pool answers on the page); and a blocked worker (error event after creation), a constructor that throws and workers that never answer (same bytes, no hang). All 4 new checks fail on 2.4.2 (57 passed, 4 failed); the never-answering-worker case also fails on the prototype's own pool (the promise does not resolve in 3 seconds), the blocked and throwing cases already fell back to pack() there.

## 2.4.2 · API 2 · 2026-10-23

### Quick
2.4.2: pager() can repack pages nobody is reading 15 to 18% smaller in a background worker, by itself when idle or before moving them to storage (needs worker-src blob: in the page's security policy).

### Deep
Two tiers for pager(): pages nobody is reading can be repacked smaller. P.cool() (a promise) repacks every closed, unedited page in balanced mode and keeps the smaller bytes (pages that do not get smaller are left and marked tried); pager(list, { cold: true, coldAfter: 3000 }) does it by itself after the pager has not been read for coldAfter ms (default 3,000; the check timer does not keep Node alive); spill() cools first so what goes to storage is the smaller version; memory() gains cold (pages cooled); dispose() stops the timer. A page that is edited is repacked fast as before. In a browser the packing runs in one background worker made from this same file (the built file's wrapper function is now named mcFactory so the worker can be made from the file's own source; the page's security policy needs the existing worker-src blob: and nothing else new): the page's thread only copies one page's bytes out and swaps the result in; a page edited while its job runs keeps its own bytes. Without a worker nothing is cooled and cool() resolves with pages: 0, worker: false; in Node it runs inline, a page at a time. No format change (cooled pages are ordinary balanced pages); off unless asked for; packed bytes of fast, balanced and small modes identical to 2.4.1 on three data sets in all four browsers, 5 runs. Bytes after cooling 2,048-row pages, fast to balanced (lower is better; same in all four browsers): Links (60,000) 1,586,513 to 1,352,634 (-14.7%), Scene items (20,000) 452,925 to 380,201 (-16.1%), User records (10,000) 162,988 to 132,722 (-18.6%); rows equal after cooling in all four browsers. A cooled page opens 1.2 to 2.3 times slower (page-in plus one row, ms, hot / cooled, Chromium, Firefox, WebKitGTK, GNOME Web): Links 0.50 / 0.98, 0.44 / 0.81, 0.45 / 0.85, 0.50 / 0.90; Scene items 0.79 / 1.46, 0.54 / 1.03, 1.05 / 1.55, 1.10 / 1.65; User records 1.03 / 1.83, 0.95 / 1.21, 1.55 / 1.95, 1.50 / 1.95. Time to cool a whole list, all of it in the worker (ms, median of 5 runs, same browser order): Links 29 pages 488, 346, 415, 435; Scene items 10 pages 238, 162, 243, 262; User records 5 pages 245, 125, 186, 204. Page thread while cooling (8 runs per list): the cool() call itself returns in 2.0 to 3.9 ms median and at most 6.0 ms (the Blob and worker are made there, once per cool()), each hand-over (postMessage) is at most 1.0 ms and each result swap at most 1.0 ms (one 4 ms in GNOME Web); the longest gap between two page tasks seen in a cooling window was 10.0 ms Chromium, 10.6 Firefox, 26 WebKitGTK and 20 GNOME Web (the WebKit browsers read whole milliseconds and their gaps grow by about 5 ms median while the worker runs, 8 to 11.5 against 3 to 4 idle, which is more than the module's own page-thread work explains), so the 8 ms task cap is met by the module's own work but not shown for every gap in the WebKit browsers. Honest costs: cold: true adds a clock read to every get() (0.20 to 0.23 us per read in Chromium, 0.09 in Firefox; get(i) scan of Links 15 to 23 ms in Chromium, 9.7 to 13.1 Firefox) so the option is not free while it is on; with the option off the read path only gains one false test. A page policy that blocks blob: workers: the worker is refused right after it is made; the error handler is attached when the worker is made, cool() then resolves with pages: 0, worker: false, and the pager does not try again (a cold: true idle timer stops after the one failure). Checked on a page with worker-src 'none' in Chromium, Firefox, WebKitGTK and GNOME Web (before the fix cool() never resolved in Chromium, WebKitGTK and GNOME Web, and Firefox rejected it); with only 'wasm-unsafe-eval' and worker-src blob: added, cooling works in all four browsers. Existing paths 2.4.1 against 2.4.2, in four browsers, five runs plus three re-check passes of 40 rounds with fresh pagers (cold read, get(i) scan, each(), pager build, pager.plan): no consistent change; cells above 5% in the re-check passes: each() on Scene items +5% Chromium, +6% Firefox, +5% GNOME Web (median of 3 passes, signs mixed in Firefox; the each() code is unchanged), cold read on Scene items +5% WebKitGTK (one 0.05 ms timer step, 0.95 to 1.00). Checks: node test/run.js 57 of 57, also --js-only (Node as pass/fail only); the 2 new checks (cooling shrinks, rows exact, edit after cooling, the idle timer, spill cools first and brings the row back; a blocked worker resolves with pages: 0 and is not tried again, using a fake Worker whose error event follows creation) fail on 2.4.1 (55 passed, 2 failed), and the blocked-worker check fails on the build before the fix (cool() does not resolve). Packed bytes of fast, balanced and small modes still identical to 2.4.1. Hot page-in plus one row, Links, before / after the fix (ms): Chromium 0.45 / 0.39, Firefox 0.25 / 0.28 then 0.25 / 0.25 and 0.25 / 0.24, WebKitGTK 0.40 / 0.40, GNOME Web 0.40 / 0.35. Size: memory-compression.js 325,170 to 329,312 B (+4,142 B, +4.0 KB). Full tables: 2.4.2 research folder, RESULT-four-browsers.md.

## 2.4.1 · API 2 · 2026-10-22

### Quick
2.4.1: pager() can keep open pages as columns; for lists of numbers that halves the memory of an open page and opens it about 2 to 3 times faster.

### Deep
pager(list, { pageView: true }) keeps each open page as typed columns (the existing view()) and builds an object only for the row read; pageView: 'auto' with pageRows: 'auto' turns it on when pager.plan finds the sampled rows nearly all numbers (90% or more of the values are numbers or booleans, 16 or more sampled rows); pager.plan() now also returns pageView. A page that cannot be shown this way (rows with different keys) opens as objects as before. set, push, range and each turn the page into objects first; read-ahead is off in this mode; changed(i) throws a plain message (use set(i, value)). Off unless asked for. No format change; packed bytes of fast, balanced and small modes identical to 2.4.0 on three data sets in all four browsers. Page-in plus one row, cold, ms, lower is better, objects / columns (median of 30 rounds of 20, five runs, versions in turns): Links (60,000) Chromium 0.36 / 0.19, Firefox 0.30 / 0.19, WebKitGTK 0.35 / 0.15, GNOME Web 0.40 / 0.15; Scene items (20,000) 0.58 / 0.38, 0.54 / 0.45, 1.05 / 0.65, 0.95 / 0.60; User records (10,000) 0.92 / 0.61, 0.82 / 0.74, 1.40 / 1.10, 1.55 / 1.20. Estimated open memory of four 2,048-row pages (KB, lower is better) Links 1431 / 484; the estimate undercounts text columns, so auto picks column pages for number-only rows only (heap measured earlier in Chromium: Links -50%, Scene items -20%, User records -14%). Costs: a repeated read of the same row builds an object each time (0.17 to 0.33 us against 0.03 us or below the timer step); reading every row with get(i) in order is slower for Links (Chromium 11.5 to 26.5 ms, Firefox 9.3 to 24.1, WebKitGTK 13 to 20, GNOME Web 12 to 17), use each(). Existing object-mode paths 2.4.0 against 2.4.1: no change beyond noise (cold read, get(i) scan, each(), pager build, pager.plan, in four browsers, five runs plus a 40-round re-check; single cells moved up to 14% either way, with the sign flipping between runs). Typical cold page-in 0.15 to 1.55 ms in every mode; worst single reads in 5 runs (object mode 2.4.0 / 2.4.1, columns) up to 17.7 / 14.7 / 19.9 ms in Chromium on Links, from garbage collection, one call in thousands and equally present on 2.4.0, so a 2,048-row page meets the 8 ms task cap typically but not for every outlier in any mode (full table in the 2.4.1 research folder, RESULT-four-browsers.md). Checks: node test/run.js 55 of 55, also --js-only (Node as pass/fail only); the 2 new checks (column pages give back every row, edits survive, pressure, mixed-key pages; the planner's choice) fail on 2.4.0 (53 passed, 2 failed). Size: memory-compression.js 322,978 to 325,170 B (+2.1 KB).

## 2.4.0 · API 2 · 2026-10-22

### Quick
2.4.0: after a big pack the module gives its spare memory back by itself once the page is quiet for 2 seconds.

### Deep
After one big pack the module used to keep its memory for good: the buffer pool kept up to 48 MB of number columns and each WebAssembly helper's memory only grew. When the pool holds columns, or a helper's memory has grown past 4 MB, a 2 second timer starts (restarted by every new growth); when the page has been quiet that long, the pool is emptied and the helpers are let go, and the next pack or unpack makes a new helper from the module kept in memory (no recompile). Chromium 155 after a 300,000-item balanced pack: 20.7 MB of JS heap and 36 MB of process memory (12%) come back (heap 104.5 to 83.9 MB, process 311 to 275 MB, 2.6 s later); before they never did. Other browsers do not expose memory readings. Cost of the first call after a release (pack one 2,048-row page plus one unpack, ms, lower is better, 2.3.5 / 2.4.0, median of 9): fast Chromium 2.5 / 2.0, Firefox 3 / 3, WebKitGTK 3 / 3, GNOME Web 4 / 4; balanced Chromium 18.3 / 8.7, Firefox 9 / 11, WebKitGTK 10 / 10, GNOME Web 11 / 10 (whole-ms timers in the last three). While a page keeps packing nothing changes: balanced pack of a 2,048-row page 9.55 / 9.80 Chromium, 4.43 / 4.52 Firefox, 6.00 / 5.95 WebKitGTK and 6.40 / 6.25 GNOME Web (median of 41 fresh pages; the 25th to 75th ranges overlap) (ms); no task over 8 ms comes from the release itself (callback under 1 ms, longest gap beside it 3.3 ms Chromium, 8 Firefox noise, 2 to 3 WebKit); fast pack 1.22 / 1.17, 0.88 / 0.93, 1.52 / 1.35, 1.42 / 1.42. Packed bytes are identical (new check: pack, give everything back, pack again). Size 321,430 to 322,978 bytes (+1.5 KB). Two small additions on the core object: trimMemory() and onGrow(f).

## 2.3.5 · API 2 · 2026-10-22

### Quick
2.3.5: lists with coordinate pairs and other arrays inside rows (map features, routes) open up to about 25% faster in Firefox, WebKitGTK and GNOME Web; level in Chromium; no change to files.

### Deep
Opening a page of rows that hold arrays of pairs (GeoJSON-style coordinate lists) read every pair and every array item through a general accessor that sees many array kinds. Coordinate pairs of decimals now read straight from their number arrays, and an array whose items are already in a plain array is copied by the engine in one go. No format change; the decoder only. Time to open all pages of 8,000 map features (about 17 points each), ms, lower is better, 2.3.4 to 2.3.5, fast / balanced: Chromium 10.6 to 10.1 / 19.5 to 19.0; Firefox 13.4 to 10.2 / 17.9 to 14.3; WebKitGTK 16.7 to 14.7 / 21.5 to 18.9; GNOME Web 17.2 to 14.9 / 22.1 to 20.1. Users with a nested address (20,000), fast: 9.4 to 9.7, 9.0 to 8.8, 14.8 to 14.8, 15.0 to 14.2 (41 turns in the two WebKit browsers); links (60,000, code path unchanged) within noise in all four.

## 2.3.4 · API 2 · 2026-10-22

### Quick
2.3.4: a pager in balanced mode builds its pages up to about 25% faster; packed size grows by under 1%.

### Deep
Pager pages remember which number ways won on earlier pages (a hints object passed to every page), so balanced packing tries only those ways after the first two pages. Balanced pager build over 60,000 links (ms, 2.3.3 to 2.3.4): Chromium 181 to 147 (-19%), Firefox 97 to 81 (-16%), WebKitGTK 128 to 101 (-21%), GNOME Web 121 to 98 (-18%). Packed bytes on this list equal (392,436); the module brief measured +0.3% to +0.6% on three other lists. Fast mode level (35.9/28.5, 33/32, 45/36, 46/39 ms). Format unchanged.

## 2.3.3 · API 2 · 2026-10-22

### Quick
2.3.3: packing a long list in pager() is 15 to 30% faster (60,000 rows: Chromium 40 to 31 ms, Firefox 61 to 45, WebKitGTK 54 to 39, GNOME Web 47 to 38). Same bytes.

### Deep
Strings that follow a pattern (n123, user7@x) used to allocate and clear a 526 KB search tree for each column of each page; the tree is now made once and reused. Packed bytes are identical (126 page packs compared with 2.3.2 in fast, balanced and small). Medians of 21 alternating turns, 60,000 link objects, 2,048-row pages.

## 2.3.2 · API 2 · 2026-10-22

### Quick
2.3.2: pager() now also reads ahead when rows are read backward, so the first read of each new page costs nothing instead of 0.5 to 1 ms.

### Deep
Add-on, no API or byte change. pager() already opened the next page in the background when rows were read forward (readAhead, default on). It now does the same for the previous page when rows are read backward, one page at a time. Test: a 60,000-link list in 2,048-row pages, 4 open, one row read every 512 rows with a turn of the page between reads; the first read of each new page when sweeping backward, ms, lower is better, read-ahead off then on (median of 3 runs; Firefox and WebKit timers read whole milliseconds): Chromium 155.0.8059.39-1 0.5 to 0, Firefox 158.0 1 to 0, WebKitGTK 2.52.6 1 to 0, GNOME Web 46.5 1 to 0. Forward sweeps are unchanged (0 in all four). Cost: one extra page may be open in the background, within livePages. 50 of 50 checks pass (one new).

## 2.3.1 · API 2 · 2026-10-22

### Quick
2.3.1: the automatic page length is never longer than the old 2,048-row default, so thin rows no longer open slower in Firefox.

### Deep
Fix. pager() with pageRows 'auto' no longer makes pages longer than 2,048 rows. A phone tester showed longer pages of very thin rows (Links, 4,096 and 8,192 rows) opening 1.9 to 2.9 times slower in Firefox 158.0 than the fixed 2,048 rows (0.75 to 1.40 ms and 0.80 to 2.35 ms; lower is better), because page-open time follows the row count. Auto now only shortens pages (smaller devices, heavy rows). On big devices auto therefore equals the default for most lists. No change to packed bytes or the file format. 50 of 50 checks pass.

## 2.3.0 · API 2 · 2026-10-22

### Quick
pager() can pick its own page size, open pages and mode from the list and the device's memory (pageRows, livePages and mode set to 'auto', or pager.plan()). Nothing changes unless you ask for it.

### Deep
New: pager.plan(list, { deviceMemory }) and pager(list, { pageRows: 'auto', livePages: 'auto', mode: 'auto' }). It reads 64 sample rows and the device memory: a page is about 512 KB of live objects on 4 GB or more (256 KB at 2 to 3 GB, 128 KB below 2 GB), 512 to 8,192 rows; open pages get about 2 MB (1 MB, 512 KB), 2 to 8 pages; the mode stays fast unless the packed list alone would take more than a tenth of the page's memory (then balanced: 15 to 17% smaller packed, pages open 1.3 to 2.2 times slower and build 1 to 5 times slower, which is why fast stays the default). Page-open time, ms, lower is better, default (2,048 rows, 4 open) / auto on an 8 GB device, median of 12 rounds of 20 reads: Links (3,072 rows) Chromium 155 0.72 / 0.68, Firefox 158.0 0.86 / 1.49, WebKitGTK 2.52.6 0.65 / 1.00, GNOME Web 46.5 0.70 / 0.90; Scene items (1,792 rows) 0.68 / 0.61, 0.93 / 0.71, 1.55 / 1.25, 1.85 / 2.15; User records (1,280 rows) 1.30 / 1.00, 1.41 / 1.01, 2.25 / 1.45, 2.50 / 1.55. Level or faster except Links in Firefox (0.86 to 1.49) and Scene items in GNOME Web (1.85 to 2.15). On a 2 GB device page-open falls to 0.28 to 0.65 ms in Chromium and Firefox for 4 to 14% more packed bytes (smaller pages pack less well). Packed bytes within 1 to 3% of the default on big-memory devices; packed format unchanged. File 317,210 to 319,783 bytes. 50 of 50 object-layer checks pass (also with --js-only; Node as pass/fail only).

## 2.2.0 · API 2 · 2026-10-22

### Quick
New pager(): keeps a long list packed in pages. One object opens in 0.4 to 3 ms instead of 6 to 50 ms, idle pages leave memory or move to browser storage, and a list packs in the background without a freeze.

### Deep
New `pager(list, opts)`: a long list of objects kept packed in pages of 2,048 rows (default), 4 pages open at a time, least recently used leaves first (free for a page only read; an edited page is packed again), next page opened in the background when rows are read in order, `background: true` to pack the pages a slice at a time (about 8 ms) with the list readable at once, `pressure(level)` and an automatic step-down from the heap size in Chromium-based browsers. Opening a closed page, ms, median / 90th percentile, Links 60,000 / Scene items 20,000 / User records 10,000: Chromium 155.0.8059.39-1 0.50 / 1.00, 0.70 / 2.20, 0.90 / 2.70; Firefox 158.0 0.42 / 0.50, 0.86 / 1.00, 1.34 / 1.94; WebKitGTK 2.52.6 2 / 2, 2 / 3, 3 / 6; GNOME Web 46.5 1 / 2, 1 / 2, 3 / 6; first read of one row from the whole packed list 6 to 50 ms; row in an open page under 1 microsecond; packed bytes +2%, +4%, +5% against the whole list. Longest page freeze packing Links into pages, all at once / background: Chromium 50.6 / 7.3, Firefox 61.2 / 6.5, WebKitGTK 70 / 9, GNOME Web 72 / 9 ms. Exact JS heap in Chromium, MB, live objects / pager nothing open / 4 pages open: Links 7.62 / 2.43 / 3.46, Scene items 5.44 / about 0 / 1.60, User records 3.62 / 0.40 / 2.42. Page-open time is proportional to the rows (Chromium, warm: 0.12 to 0.15 microseconds per row for Links, 0.23 to 0.29 Scene items, 0.42 to 0.46 User records; no jump at 4,096 rows). Spill to browser storage (`spill: true`, IndexedDB): packed bytes in memory 1.59 MB to 0 for Links; writing all 30 pages, ms: Chromium 40, Firefox 47, WebKitGTK 39, GNOME Web 42; bringing one page back (storage plus unpack) median / 90th percentile ms, Links: 1.8 / 5.6, 2.0 / 3.6, 3 / 6, 3 / 5; a page back unchanged is dropped again at no cost. Every row read back equal in all four browsers in every mode. Tables: js-modules-research/memory-compression-jso/2.2.0/results/PAGER-RESULTS.md.

Caveats: objects from get() belong to their page (after a page leaves memory and comes back they are new objects); shared objects between pages (refs) are not kept. Plain get(i) on a spilled page throws a clear message (load it first with await load(i) or getAsync(i); each() and the read-ahead do it for you); call dispose() when done to empty the store. The automatic pressure step needs performance.memory (Chromium-based browsers); elsewhere call pressure() from your own signal. No change to the packed format or to any existing call; memory-compression.js grows from

## 2.1.2 · API 2 · 2026-10-22

### Quick
Balanced and small packing of number columns is a little faster (up to about 15% on some whole-number columns); no change to file size on disk.

### Deep
In balanced and small mode the number chooser tries several ways to store each block of 8,192 numbers and keeps the smallest. Two tries (top byte plus low bits, and the few big values stored aside) now stop as soon as the low bits alone are as big as the best answer so far, because they can no longer win. Same bytes: 114 of 114 column cases identical here (124 in the brief, which also covers the five lists). Pack time, ms, lower is better, 2.1.1 / 2.1.2, versions in turns, minimum of 7 turns, total of ten data sets: balanced Chromium 155 398 / 383 (4% faster), Firefox 158.0 353 / 347 (1%), WebKitGTK 2.52.6 381 / 379 and 369 / 343 (up to 7%), GNOME Web 46.5 366 / 360 (2%); small Chromium 779 / 789, Firefox 695 / 677 (3%), WebKitGTK 701 / 763 then 608 / 606 (the first run was noise), GNOME Web 599 / 601: level. Best single case, a 100,000-number steps column in balanced mode: Chromium 19.55 / 17.25, Firefox 14.22 / 11.75, WebKitGTK 11 / 10, GNOME Web 10.67 / 9.5 (5 to 17% faster). Fast mode has no number chooser and is unchanged; opening is not touched. memory-compression.js +317 B.

## 2.1.1 · API 2 · 2026-10-22

### Quick
Lists with a lot of text pack up to about 15% faster in Chrome-based and Safari-based browsers; no change to file size on disk.

### Deep
Packing long text columns writes the text into bytes with encodeInto() into a buffer of exactly its length for plain ASCII (the usual case) instead of TextEncoder.encode(), which is about 4 times slower in Chromium (1.9 ms against 8.3 ms for 1.5 MB of text); anything else falls back to the old call, so the packed bytes are identical to 2.1.0 (63 of 63 cases of ASCII, accents, emoji, CJK, lone surrogates and mixed text in three sizes and three modes; 21 of 21 data-set cases). Pack time in fast mode, ms, lower is better, before / after, versions in turns, minimum of 9 turns (Firefox 11): Total of the five lists: Chromium 155 138 / 127 (8% faster), Firefox 158.0 133 / 131 (1%), WebKitGTK 2.52.6 188 / 186 (1%), GNOME Web 46.5 201 / 178 (11%). Log events (40,000): 23.05 / 18.95, 17.52 / 17.15, 28.5 / 24, 27.5 / 24.5. User records (20,000): 30.20 / 23.70, 23.46 / 24.03, 35 / 32, 38 / 35. Rows that moved the other way (Links in Chromium 24.75 / 26.75, Map features in the WebKit browsers) moved the opposite way or stayed level in other runs: noise. Opening is not touched; file sizes on disk do not change; balanced mode moved 1 to 4% either way (noise). memory-compression.js +429 B. Tried and not shipped: skipping the pack try on long full-precision double columns (no gain) and the open-side text decoder (1.1 ms for 1.5 MB). Checked, not worth a format change: interleaving the rANS streams would save at most about 0.5 ms (the decoder is 0 to 13% of open time). Records: /mnt/project-files/js-modules-research/memory-compression-jso/2.1.1/.

## 2.1.0 · API 2 · 2026-10-18

### Quick
Balanced and small mode open 7 to 32% faster and pack 6 to 18% faster in all four test browsers (same files); WebAssembly starts compiling when the file loads.

### Deep
The number picker (balanced and small modes) now runs its heavy loops in the existing wasm helper (wasm/jso/jso-kernels.c, 3,324 B to 7,282 B) with the plain JavaScript kept as the fallback and the same bytes either way: byte planes (split into 8, join back, count bytes), the rANS entropy coder (encode and decode), bit packing and unpacking, differences (encode and decode), and the exact-decimal scan (smallest, largest, all whole numbers). Used for blocks of 1,024 numbers or more, off with wasm: false. The helper is compiled in the background when the file loads (not on a page whose meta policy forbids wasm). Totals over 10 data sets (five 100,000-number columns and the five lists), ms, smaller is better, 2.0.4 to 2.1.0, minimum of 5 to 7 turns with versions taking turns: Chromium 155.0.8059.39-1 balanced packing 636 to 520 (-18%), opening 165.5 to 119.3 (-28%), small packing 1079 to 950 (-12%), opening 163.7 to 133.5 (-18%); Firefox 158.0 balanced 501 to 439 (-12%), 137.5 to 128.0 (-7%), small 955 to 896 (-6%), 176.5 to 150.5 (-15%); WebKitGTK 2.52.6 balanced 615 to 526 (-14%), 192.3 to 130.0 (-32%), small 935 to 860 (-8%), 199.0 to 139.1 (-30%); GNOME Web 46.5 balanced 621 to 539 (-13%), 199.9 to 136.5 (-32%), small 919 to 848 (-8%), 189.4 to 133.1 (-30%). Best cases (balanced, opening): noisy numbers 9.32 to 4.21 ms in Chromium (2.2x) and 5.64 to 3.80 in Firefox (1.5x). Single rows can move the other way by up to the measurement noise (an identical-code control moved up to 30% in Chromium). Compile on the page's own thread, one fresh load: Chromium 1.1 + 0.3 ms, Firefox 0.9 + 0.1, WebKitGTK about 4, GNOME Web about 1 to 2. Size: memory-compression.js 284,567 B to 302,640 B (+18,073 B). Files byte-identical in all 80 pack cases per browser; twin tests 94 + 150 cases (NaN, infinities, -0, 5e-324, 2^53 neighbors) identical with wasm on and off; with and without wasm-unsafe-eval in a meta policy the round trip works and the console stays empty. 41 of 41 checks pass. Fast mode unchanged.

## 2.0.4 · API 2 · 2026-10-18

### Quick
Text such as dates (2025-03-04T05:15:00Z) opens up to 2 times faster in fast mode; no change to file size on disk.

### Deep
Text columns that follow one pattern with several small-range numbers side by side (a date-time has month, day and hour; a version like 1.4.22) are now put together with one lookup per row instead of three or four pieces: the text for each combination is made once (at most 65,536 combinations, at most 4 per row). Opening the 'created' column of the User records list (20,000 date-times; file 2,647 B in 1.0.0, 452 B now), ms in fast mode, smaller is better, 1.0.0 / 2.0.3 / 2.0.4: Firefox 158.0 2.24 / 2.93 / 2.15 (27% faster than 2.0.3; second run 3.02 to 1.81), ungoogled Chromium 155.0.8059.39-1 0.87 / 2.14 / 0.95 (56% faster, back to 1.0.0 speed), WebKitGTK 2.52.6 2.67 / 2.73 / 2.31 (15% faster), GNOME Web 46.5 2.58 / 2.31 / 2.07 (10% faster). Whole User records list: Firefox 19.68 / 19.57 / 16.17 (17% faster), Chromium 8.08 / 8.25 / 7.86 (about the same), WebKitGTK 18.00 / 17.00 / 15.67 (8% faster), GNOME Web 17.50 / 18.00 / 14.00 (22% faster). Other lists unchanged in code; differences seen are noise (an identical-code control run in Chromium also differed by up to 30%). Packed bytes do not change. File size memory-compression.js 280,838 B to 284,567 B (+3,729 B). Tried and not shipped: a wasm kernel that writes a whole date-time column as ASCII (61 twin cases identical) lost in all four browsers except a tie in Firefox (ISO date-time columns, 1.0.0 / JS shipped / wasm: Chromium 2.53 / 2.75 / 4.99, WebKitGTK 3.44 / 3.10 / 5.83, GNOME Web 3.56 / 4.43 / 5.83, Firefox 4.51 / 8.35 / 7.62 ms; copying numbers in and the text out costs more than the digit writing saves). Open finding: Firefox 158 opening ISO date-times with varying seconds is slower in 2.0.3 than 1.0.0 (8.35 vs 4.51 ms for 40,000 rows); to be tried next. 41 of 41 checks pass; 600 random pattern columns and 61 date-time cases round-trip exactly.

## 2.0.3 · API 2 · 2026-10-18

### Quick
Saves about 5.8 MB of memory on pages that load the module but never pack anything. The first pack takes a few milliseconds longer.

### Deep
The WebAssembly helper now starts the first time you pack or unpack, not when the file loads. A page that loads the module but never packs saves about 5.8 MB of memory (14.96 to 9.12 MB resident in Chromium 155, lower is better; measured by the Netflow Map thread with a blank page and five fresh browsers each). A page that packs ends up the same: 22.63 MB before and 22.98 MB after packing 250,000 links. The cost moves to the first pack, which takes about 2 to 10 ms longer for 25,000 links (table below); later packs are the same within noise. Output is unchanged, byte for byte. One visible difference: `accelerated()` is `false` until the first use (it was `true` right after load); `ready()` starts the helper early if a page wants it warm, and API 2 stays because nothing a page could call changed.

Pack of 25,000 links in ms, first pack on a fresh page, then second pack (median of 15 loads, lower is better; WebKitGTK and GNOME Web round to whole milliseconds, so gaps under about 10% are ties):

| Browser | First pack, 2.0.2 / 2.0.3 | Second pack, 2.0.2 / 2.0.3 | `accelerated()` after load, 2.0.2 / 2.0.3 |
|---|---|---|---|
| ungoogled Chromium 155.0.8059.39-1 | 48.7 / 51.1 | 20.6 / 20.1 | true / false |
| Firefox 158.0 | 31 / 41 | 20 / 23 | true / false |
| WebKitGTK 2.52.6 | 35 / 39 | 24 / 19 | true / false |
| GNOME Web 46.5 | 43 / 43 | 27 / 26 | true / false |

Packed bytes are identical (652,102 B, same checksum in every load of both files) and every result round-trips exactly. After the first pack, and after `await ready()`, `accelerated()` is `true` in all four browsers. The memory numbers come from Chromium 155 only; the other three browsers were checked for behavior and time, not memory. Also tried and left out: a smaller starting memory for the helper (4 MB to 1 MB reserved) did not change resident memory (22.63 against 22.63 MB), and letting go of the helper after packing gave back only 0.8 MB.

## 2.0.2 · API 2 · 2026-10-18

### Quick
Two bugs fixed: asking how much memory a list uses no longer fails when some rows are missing a text value, and a page that only allows WebAssembly no longer logs a blocked-code error.

### Deep
Two bugs reported by the Netflow Map team are fixed and one limit is gone. (1) Asking how much memory a held list uses, which the keeper does after view(), no longer throws "Cannot read properties of undefined" when a text column has rows where the key is missing: in the report's 60,000-object test it threw every time before and 0 times now. (2) A page whose policy allows only 'wasm-unsafe-eval' no longer logs a blocked-eval error when the module loads: 1 error per page load before, 0 now, in all four browsers. The module skips its try-it-and-see test when the page sets MEMORY_COMPRESSION_NO_EVAL = true before the file loads, or has a <meta> policy that lacks 'unsafe-eval' (a policy sent as a header cannot be read from a page, so use the switch there). (3) New: view() now also opens a packed array of fewer than 16 objects, which it used to refuse; the calls are the same, the small list is restored whole and release() does nothing. Speed did not change: packing and unpacking 60,000 links tie with 2.0.1 in all four browsers.

Blocked-eval errors per page load, and speed of the common path (60,000 links, pack / unpack ms, lower is better in every column; a control page that only calls `new Function` showed 1 error in all four browsers, so the counts mean something). WebKitGTK and GNOME Web round to whole milliseconds, so gaps under about 10% are ties.

| Browser | Blocked-eval errors, 2.0.1 / 2.0.2 | Pack / unpack, 2.0.1 | Pack / unpack, 2.0.2 |
|---|---|---|---|
| ungoogled Chromium 155.0.8059.39-1 | 1 / 0 | 16.5 / 8.3 | 16.6 / 9.6 |
| Firefox 158.0 | 1 / 0 | 23 / 8 | 25 / 8 |
| WebKitGTK 2.52.6 | 1 / 0 | 29 / 9 | 29 / 8 |
| GNOME Web 46.5 | 1 / 0 | 28 / 9 | 34 / 7 (an earlier run: 24 / 7 against 23 / 8) |

Packed bytes are identical to 2.0.1 (1,553,144 B). The tool also needs puppeteer-core for Chromium and Firefox.

## 2.0.1 · API 2 · 2026-10-18

### Quick
Opening a file in fast mode is 21% to 65% faster in Firefox, WebKitGTK and GNOME Web when files of other modes are open on the same page. Packed files are identical.

### Deep
Opening a file in fast mode is faster in Firefox 158, WebKitGTK 2.52.6 and GNOME Web 46.5 when files of other modes are also opened on the same page. Number columns open 34% to 40% faster in Firefox (counters 0.80 to 0.48 ms), user records open 21% faster in Firefox, 25% in WebKitGTK and 24% in GNOME Web, and the seven number columns of the test set open 64% faster in WebKitGTK and 65% faster in GNOME Web (16.7 to 6.0 ms and 16.6 to 5.9 ms). Chromium 155 is unchanged within noise. Packed files are identical, byte for byte, and the file grows by 846 B (276,468 to 277,314 B). What changed: three copy loops now have one copy per kind of typed array, so each loop sees one array type (Firefox slowed down when one loop saw several).

Check against the other libraries, re-run for this release (60,000 links, pack and unpack in ms, lower is better, best of 12 runs, one browser at a time, bench/browser-run.js, every result round-tripped exactly). Order: Chromium / Firefox / WebKitGTK / GNOME Web; WebKitGTK and GNOME Web round to whole milliseconds.

| Library (size of the 60,000 links, smaller is better) | Pack / unpack |
|---|---|
| memory-compression fast (1.553 MB) | 15.2 and 7.1 / 14.4 and 8.5 / 22 and 6 / 19 and 5 |
| memory-compression small (1.302 MB) | 208 and 26.8 / 141.7 and 17.6 / 134 and 22 / 115 and 21 |
| msgpackr with records (3.822 MB) | 18.7 and 8.2 / 22.0 and 12.6 / 19 and 8 / 24 and 9 |
| cbor-x with records (4.002 MB) | 25.6 and 7.5 / 29.7 and 12.7 / 13 and 10 / 18 and 10 |
| avsc (3.707 MB) | 38.1 and 31.2 / 59.6 and 94.0 / 67 and 83 / 54 and 67 |
| JSON.stringify and JSON.parse (11.349 MB) | 73.5 and 38.3 / 69.6 and 52.3 / 52 and 33 / 56 and 40 |

Fast mode is 2.5 times smaller than msgpackr with records and opens as fast or faster in every browser (a tie with cbor-x in Chromium, 7.1 against 7.5 ms). Packing is faster than msgpackr in Chromium and Firefox but 16% slower in WebKitGTK (22 against 19 ms) and 69% slower than cbor-x there (22 against 13 ms). The 2.0.1 gain over 2.0.0 comes from the takes-turns test (2.0.0 and 2.0.1 alternating, a balanced file opened in between, minimum of 14 turns); one page running both builds one after the other distorts them, so the combined table above is not used for that comparison.

## 2.0.0 · API 2 · 2026-10-17

### Quick
Two modules became one file with one pack and unpack that choose the right method for you. A page that used both now ships about a quarter less code.

### Deep
Two modules become one file. memory-compression (bytes and typed arrays, last 1.1.0) and memory-compression-jso (plain JavaScript objects, last 1.4.1) are now the single file memory-compression.js, and the separate memory-compression-jso module is retired. A page that loaded both now ships about 270 KB (83 KB gzipped) instead of about 360 KB (115 KB gzipped): 25% smaller and 27% smaller (smaller is better). New: one pack(), unpack() and view() that choose the layer by themselves, from the kind of thing you pass: typed arrays and bytes go to the packing core, lists of records, text and other objects go to the object layer, and a number typed array goes to the number picker with mode balanced (or all three ways compared, smallest kept, with mode small). opts.layer = 'core' or 'objects' forces a layer. Not done yet, and said plainly: the module does not look inside a typed array to guess whether the picker would win, and does not pick fast, balanced or small by size or time budget. The global MemoryCompressionJSO stays as an alias for the object layer, so code written for memory-compression-jso keeps working; files packed by 1.1.0 and 1.4.1 open unchanged (checked in Node with the old files, byte for byte). The packing code itself did not change: the same bytes come out. API 2 because the module was renamed and merged and small mode on a typed array can now answer with a smaller picker container. Tests: 24 checks for the core, 38 for the object layer and 13 for the new entry point.

## 2.4.11 · API 2 · 2026-10-23

### Quick
memory-compression 2.4.11: on pages that forbid generated code, rows of 5 to 16 fields are built from a template object ({...t}) instead of an empty object that grows; 1 to 4 fields and eval-allowed pages unchanged.

### Deep
memory-compression 2.4.11: on pages that forbid generated code, rows of 5 to 16 fields are built from a template object ({...t}) instead of an empty object that grows; 1 to 4 fields and eval-allowed pages unchanged. No format change: packed bytes and unpacked rows identical to 2.4.10 in 360 node cells (with and without generated code, 3 modes) and in 96 browser cells; rows equal in key order, own keys, descriptors, prototype, JSON, and mutating one row changes no other. Built file 390,673 to 390,808 B (+135 B; gzip -9 113,349 to 113,381, +32 B). Browser results, page without eval, median of 3 passes of 40 alternating rounds, lower is better. Chromium: unpackAsync longest gap on a fresh page, 60,000 links, balanced 12.4 to 8.6 ms (-31%, passes -31/-25/-30, control 13.7); fast 8.4 to 6.9 (control 12.1, noisy); the brief's 20 to 6 ms was not reproduced (base gaps here were 6 to 17 ms); whole open about -4 to -16% on fresh pages, within -18 to +7% in the repeated-open cells (control moved up to +14%). Firefox 158.0 is slower: unpack of scene items (10 fields) 11.7 to 13.2 ms (+12%) fast, 18.1 to 19.2 (+6%) balanced; user records (8 fields) +8% / +6%; pager page open scene items 0.67 to 0.73 ms (+9%), user records +5%; controls within 1 to 2% (unpack). Firefox heap per 2,048-row page: scene items 572.7 to 673.0 KB (+17.5%, control 571.5 to 572.0), links 521.4 to 367.9 (-29%), user records 729.4 to 696.5 (-4.5%). Firefox fresh-page links gap: balanced second open 14.4 to 6.3 (-56%), first open fast 9.4 to 11.6 (+23%). WebKitGTK 2.52.6: links unpack -10 to -29%, pager open links -22%, scene items -11%, other cells within noise (heap by RSS not reliable). Chromium heap per page unchanged (301.4 to 301.5 KB links; all four lists identical). pack and packAsync were not timed at full rigor (code not changed). GNOME Web was dropped from testing by the owner. Syntax note: object spread in the file needs Chrome 60, Firefox 55 or Safari 11.1 or newer.

## Version-to-version numbers moved from the README (2026-11-08)

-  In the three test browsers a 2,048-row page of scene items opens 17 to 24% faster and holds 13 to 32% less memory (Chromium JS heap 304 to 207 KB, Firefox 453 to 395 KB; lower is better).
