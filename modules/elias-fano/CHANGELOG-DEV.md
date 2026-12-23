# elias-fano developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 3.1.10 · API 3 · 2026-12-17

### Quick
The plain-JavaScript select walks (_sel1, _sel0, _sel0b, _zeroPos and the partitioned chunk walks) throw RangeError 'damaged list' when they pass the end of the high bits instead of looping. No API change, same blobs.

### Details
New test/damaged.js: 2,880 damaged lists (classic, repeats, runs, list sets, partitioned, blocks) in both backends, each in a child process with a 10 s limit; hangs on 3.1.9, passes in under 1 s on 3.1.10. Plain-JS reader A/B, 200k get + 200k nextGEQ: Chromium 156 dates 34.4 vs 33.9 ms, zips 22.4/22.3, 1M random 91.3/90.6; Firefox 158 67/67, 39/38, 132/133; WebKitGTK 2.54.5 with 1M queries 198/198, 99/97, 368/371 (same-versus-same 1.015/1.043/0.984).

### Deep
Audit 2026-12-17 against lfc-pack 1.8.x, memory-compression 4.2.x and zstd-kit 1.1.x: no warm-up or shared-helper change applies (the module compiles its wasm on first use and builds in microseconds). Damaged-body fuzz found the hang: H[++w] past the end gives undefined, pop32(undefined) is 0, the walk never ends. WebAssembly backend already stopped (out-of-bounds trap). WebKitGTK short runs showed 2-7% slower, a same-versus-same run swung up to 8%, and 5x longer runs were level (1.000/0.980/1.008). Race (middle of 5), 1M nextGEQ on 150,000 held-out NYC crash dates: 44.6/50/33 ms vs plain sorted array binary search 159.6/126/113 (Chromium/Firefox/WebKitGTK); 104,596 zip codes 8.4/12/6 vs 73.1/43/38. Size: dates 28,760 bytes vs 600,000; zips 24,688 vs 418,384.

## 3.1.9 · API 3 · 2026-12-17

### Quick
Single nextGEQ on lists with about 31 or more values per number (zip codes) now reads one zero sample in JavaScript instead of calling WebAssembly: 0.14-0.24x, ahead of a plain sorted array. No API change; 3.1.8 readers open these lists.

### Details
Held-out NYC collisions zip codes (104,596 values, 1,698 numbers), ns per nextGEQ, median of 2 runs: Chromium 156 44 to 10 (plain array 56), Firefox 158 42 to 10 (array 22), WebKitGTK 2.54.5 32 to 4 (array 19). nextGEQMany 0.46-0.53x. Every other list, decode and intersect 0.97-1.05x (same-vs-same drift up to 1.06). Size: zip codes 18,264 to 24,688 bytes (+35%; the array is 418,384); crash dates, injury counts and other lists unchanged.

### Deep
Where the time went (3.1.8): on zip codes the zero search is a word or two, and most of the 41-44 ns per single nextGEQ was the JavaScript-to-WebAssembly call. pickLayout now gives lists with lo = 0 that repeat and have span * 32 <= n + span (about 31 or more values per number) a zero sample for every number (zs = 1, t = 0, from the first value on), so nextGEQ(x) = s0[x - 1 - k0] - (x - 1): one read, done in JavaScript (_zNext) when the list's bytes are in JavaScript memory (not compact). Other repeat lists keep the 3.1.8 rule (samples at most 1/4 of the high bits) and the WebAssembly path. Tried: a JavaScript walk from sparser samples (t = 1-5): crash dates 1.8-2.3x and injury counts 5-23x slower (walks cross long runs of ones), rejected; t = 0 for every repeat list: crash dates 11/11/6 ns but +76% size and injury counts 4.5x size, rejected. Race: 3.1.9 vs 3.1.8 (main) vs a copy of 3.1.8, 2 runs each, one browser at a time; answers equal a plain binary search.

## 3.1.8 · API 3 · 2026-12-17

### Quick
Fixes a 2.1.3 slowdown: lookups next to runs of repeated values no longer jump value by value. Lists with about 2 or more values per number keep the smallest layout (no extra low bit). Old blobs open unchanged; no API change. Lists with more values than numbers also get denser zero samples, stored from the first value on: crash-date lookups 0.41-0.64x again, now ahead of 2.1.2.

### Details
nextGEQ / nextGEQMany just past a run of repeats, 3.1.8 vs 3.1.7, held-out NYC collisions lists (dates, zip codes, injury counts, day timestamps): Chromium 156 0.15-0.31x, Firefox 158 0.12-0.29x, WebKitGTK 2.54.5 0.12-0.27x. One value repeated 100,000 times: 0.32-0.35x. Lists with many repeats: 40% smaller (dates 42,792 to 24,376 bytes), toArray 0.54-0.59x, intersect 0.84-0.90x. Ordinary lists: 0.96-1.04x (same-vs-same check).
Denser zero samples (second step): lists with lo = 0 that are not strictly increasing store a zero sample every 2^t buckets, the smallest t whose samples cost at most 1/4 of the high bits (ZS_BUDGET = 2), and only from the first value's bucket on (k0 = v[0] >> t); zero j below that sits at bit j. Held-out NYC collisions lists, 3.1.8 second step vs first step (ns per lookup, median of 2 runs): crash dates Chromium 59 to 34, Firefox 56 to 30, WebKitGTK 2.54.5 47 to 19 (2.1.2: 49, 49, 39); zip codes 0.54-0.64x; injury counts 0.93-1.00x; every other list, decode and intersect 0.97-1.09x with a same-vs-same drift of up to 1.05, and the one cell over 1.05 (Chromium zip-code intersect 1.24x) rechecked at 1.01x over 3 more runs. Size: crash dates 26,776 to 28,760 bytes (+7.4%), zip codes +7.3%, injury counts +8.3%; other lists unchanged.
Upgrade: drop in for reading. Blobs built by 3.1.8 for lists with many repeats use l = 0 instead of 1 and set header words 56 (zs: 1 + the zero-sample shift) and 60 (k0: the first stored zero sample); 3.1.7 and older refuse those blobs ("unknown list header fields"), so a reader must be 3.1.8 or newer. build(values, { classic: true }) still writes the old layout.

### Deep
Cause: 2.1.3 made the zero search give up after 4 words and the bucket scan after 8 values, then gallop over values with getOne (one select per probe). 3.0.0 added 1 extra low bit to all long lists, so lists with more values than numbers (u < 2n) put pairs of numbers in each bucket and had long stretches of ones: ordinary lookups there hit the gallop (2.1.3-3.1.7 were 1.4-17x slower than 2.1.2 on these lists; the 2.1.3 gate used random lists only). Fix: (1) zeroPos finds a zero from the one-samples (binary search over s1, then a walk of at most 2^s ones) instead of galloping; (2) bucketTail finds the bucket end word by word (8 words, then zeroPos) and binary searches the low bits; (3) pickLayout keeps bias 0 when lo = 0 and the list has repeats. gallop removed. Race: 5 held-out NYC collisions lists, a list with one value repeated 100,000 times and a random list; 3.1.8 vs 3.1.7 vs 2.1.2 vs a plain sorted array; 4 runs of 3.1.7/3.1.8, 2 of 2.1.2, plus a 3.1.7 copy as a same-vs-same check (largest drift 1.08). Results checked against a plain binary search; intersect lengths equal. Still behind: 2.1.2 on crash dates (49 vs 73 ns Chromium), a plain array in about half the cases.

## 3.1.7 · API 3 · 2026-11-29

### Quick
bicD decodes a left side of one or two values inline instead of recursing (no thresholds, no format change).

### Deep
bicD decodes a left side of one or two values inline instead of recursing (no thresholds, no format change). Research race, readPacked 3.1.7/3.1.6, training sets: Chromium 0.82-0.94, Firefox 0.84-0.94, WebKitGTK 0.89-0.97. Held-out SEC full (91% rANS mid lists): mid 0.98-0.99, long 1.00-1.04 (rANS, untouched). Part 5 gate: see the PR.

## 3.1.6 · API 3 · 2026-11-28

### Quick
bicGet (interpolative body decoder) uses 32-bit math like the encoder: one refill check per value, k or k+1 bits from the same 64-bit window, no second pkGet(r,1).

### Deep
bicGet (interpolative body decoder) uses 32-bit math like the encoder: one refill check per value, k or k+1 bits from the same 64-bit window, no second pkGet(r,1). Research diagnostic, readPacked/rival on interpolative-body lists, cloud Chromium: SEC filers 1.07-1.12 -> 0.92-1.01, FHIR 1.12-1.15 -> 0.99-1.03, retail 1.32-1.37 -> 1.10-1.13. Same-page A/B readPacked on real mid lists, 3.1.6/3.1.5: Chromium 0.90-0.98, Firefox 0.99-1.011, WebKitGTK 1.00-1.035. Part 5 fast gate: see the PR.

## 3.1.5 · API 3 · 2026-11-28

### Quick
pkGet (packed interpolative bit reader) refills with one unaligned 8-byte load; readPacked pads the blob with 16 zero bytes in wasm memory.

### Deep
pkGet (packed interpolative bit reader) refills with one unaligned 8-byte load; readPacked pads the blob with 16 zero bytes in wasm memory. Research same-page A/B vs 3.1.4, real mid lists: Chromium 0.95-0.995, Firefox 0.93-0.97, WebKitGTK 0.87-0.95.

## 3.1.4 · API 3 · 2026-11-28

### Quick
TP.nextGEQMany with Uint32Array queries on short lists of n <= 8 counts values below x instead of a binary search.

### Deep
TP.nextGEQMany with Uint32Array queries on short lists of n <= 8 counts values below x instead of a binary search. Research same-page A/B vs 3.1.3: geographic, SEC filers, FHIR 0.66-0.88 in all 3 browsers; retail 0.99-1.003.

## 3.1.3 · API 3 · 2026-11-28

### Quick
TList keeps the body start (_p); TP.toArray decodes gap-coded short lists (0x74, 89-99% of short lists) inline without tFast.

### Deep
TList keeps the body start (_p); TP.toArray decodes gap-coded short lists (0x74, 89-99% of short lists) inline without tFast. Research same-page A/B 3.1.3/3.1.2, 1500 real short lists per set: Chromium 0.90-0.98, Firefox 0.88-0.95, WebKitGTK 0.81-1.02.

## 3.1.2 · API 3 · 2026-11-28

### Quick
TP.toArray(out) decodes straight into the caller's array with tFast unless the list is the last one decoded (then copies from the scratch).

### Deep
TP.toArray(out) decodes straight into the caller's array with tFast unless the list is the last one decoded (then copies from the scratch). Owner's phone 3.1.1: short-list decode 1.07-1.17x Stream VByte. Research same-page A/B new/old: Chromium 0.75-0.82, Firefox 0.86-0.97, WebKitGTK 0.80-0.90.

## 3.1.1 · API 3 · 2026-11-28

### Quick
ef_next_many_d: flat lists n <= 4096 with k16 >= n decode once and run a branchless binary search per query, 4 side by side.

### Deep
ef_next_many_d: flat lists n <= 4096 with k*16 >= n decode once and run a branchless binary search per query, 4 side by side. Fixes mid-list (64-1,023) nextGEQMany losing to a plain array on the owner's phone (1.19-2.19x) and Firefox laptop (1.15-1.62x). Lookup diagnostic, new/2.4.1 vs plain array: Chromium 0.18-0.32 / 0.62-0.80, Firefox 0.24-0.49 / 0.86-1.67, WebKitGTK 0.23-0.57 / 0.80-1.80. next-many-short.js 597,350 checks.

## 3.1.0 · API 3 · 2026-11-28

### Quick
Packed storage form (magic 0x70): per list, static rANS over gap bit lengths (2 interleaved states) or binary interpolative, whichever is smaller; C pk_enc/pk_dec and JS write identical bytes.

### Deep
Packed storage form (magic 0x70): per list, static rANS over gap bit lengths (2 interleaved states) or binary interpolative, whichever is smaller; C pk_enc/pk_dec and JS write identical bytes. Research race, real lists, 3 browsers: size 0.82-0.99x interpolative, read 0.45-0.85x, build 0.96-1.17x (behind in 12 of 15 cells). Decode: SIMD unpack of 17-24 low bits, run lists 16 at a time, bitmap via u32 table. andBits dedupes on input. packed.js 4,200 checks.

## 3.0.0 · API 3 · 2026-11-28

### Quick
Bitmap, run and biased-low-bit layouts for lists of 1,024+ values; SIMD intersect with word paths, lopsided walk, stretch skipping, trim decode and wider merge. The writer keeps 1 extra low bit (readers also accept 2): at the part-5 gate, 2 extra bits cost 5-20% on lookups and 5% size on a 1M list with repeats; with 1, the research race gives nextGEQ js 0.93-1.04x, nextGEQMany 1.04x, get 1.00x, decode 0.85x, size 1.002x of 2.4.1. Also at the gate: the first list's pointer was the __heap_base WebAssembly.Global object (bug older than 2.4.1), so single nextGEQ/get calls on it took a slow conversion; now +__heap_base (single wasm nextGEQ 0.43-0.60x, get 0.34-0.55x of 2.4.1). ef_next_many batches the first low-bit reads of 8 queries on biased lists only (classic lists keep the old loop), and _lowAt uses shifts while the bit position fits 32 bits. Part-5 same-page gate (1M list with repeats, 3 browsers): nothing more than 5% slower (worst Chromium nextGEQ js +4.3%, noisy).

### Deep
Bitmap, run and biased-low-bit layouts for lists of 1,024+ values; SIMD intersect with word paths, lopsided walk, stretch skipping, trim decode and wider merge. Real long lists, 3 browsers: size 0.51-0.93x of 2.4.1 (0.47-0.87x roaring), decode 0.66-1.13x BP128, lookups 0.25-0.78x plain array, intersect 0.73-0.89x roaring on geographic/SEC subset/FHIR, 1.0-1.3x behind on retail/SEC. Owner approved 11.28 8:42 AM (card said 2.5.0; major follows API 3). layouts.js 96,480 checks.

## 2.4.1 · API 2 · 2026-11-27

### Quick
PIN_MIN 64 -> 2; TP.pin/TP.pinned; TP.free drops the copy; PINNED.nextGEQMany Uint32Array fast path.

### Deep
PIN_MIN 64 -> 2; TP.pin/TP.pinned; TP.free drops the copy; PINNED.nextGEQMany Uint32Array fast path. Research thread, tester short lists, 2.4.0 vs patch: lookups vs plain array Chromium 0.62-0.79 -> 0.96-1.03 (pin short lists only outside Chromium), Firefox 1.11-1.37 -> 0.91-1.14, WebKitGTK 1.0-1.22 -> 1.0. Off by default, the setting the owner approved for 2.2.0. tiny.js: pinned tiny/stored lists answer as unpinned (400 lists), flat/partitioned pin range 2-1,023.

## 2.4.0 · API 2 · 2026-11-27

### Quick
buildStored/openStored: the tiny layout with its count limit raised to 1,023 (owner card 11.27 4:35 PM Detroit: add it, off by default).

### Deep
buildStored/openStored: the tiny layout with its count limit raised to 1,023 (owner card 11.27 4:35 PM Detroit: add it, off by default). Real mid lists 64-1,023 values (retail 1,500, SBA 1,500, SEC filers 69, FHIR training 440): size 0.663/0.752/0.608/0.702 of flat; warm decode 3.3-8.5x slower; open plus one decode 0.42-2.2x (Chromium/Firefox/WebKitGTK). openTiny still refuses more than 63; openAuto opens stored lists; intersectTiny2 answer buffer 1,024. Test stored.js (600 lists, cut and flipped blobs, intersect in any mix).

## 2.3.3 · API 2 · 2026-11-27

### Quick
Two tiny lists: intersect goes straight to one merge into a shared 64-value array (no helper arrays, sort or closure).

### Deep
Two tiny lists: intersect goes straight to one merge into a shared 64-value array (no helper arrays, sort or closure). TList.nextGEQMany with a Uint32Array skips per-query checks and searches inline. Short intersect vs BP128 on the tester (real lists, quick run): Chromium 0.74-1.03, Firefox 0.70-1.11, WebKitGTK 0.58-0.86 (research thread before: up to 1.96 / 1.5 / 1.57). Tests: tiny-pairs.js 20,000 random pairs vs a set intersection, all suites pass.

## 2.3.2 · API 2 · 2026-11-26

### Quick
pef_decode_range decodes whole chunks of 16+ values straight into the output with SIMD; swizzle and multiply tables are built once; same answers.

### Details
SIMD build only (plain wasm and JS unchanged). Real retail posting lists (3,671 mid lists of 64 to 4,095 values, 9 long), toArray, one build per page, 3 alternating pages: Chromium 156 mid 0.80-0.97, long 0.85-0.97; Firefox 158 mid 0.50, long 0.75-0.86; WebKitGTK 2.52.6 mid 0.58, long 0.75 of the 2.3.1 time. Writes up to 7 values past a chunk, so PP.slice now asks for 32 spare bytes and the intersect merge buffers have 8 spare entries.

### Deep
elias-fano 2.3.2 from the Elias-Fano research brief (v2, tables built once) plus part 5 fixes for two buffer overruns the first diff caused (intersect stack buffers, PP.slice). Tests: all 11 elias-fano suites incl. new pef-random.js (3,000 random partitioned lists), elias-fano-pef-browser answers equal in 3 browsers. Note: two builds in one page bias Chromium (second copy 14-44% slower in an A/A), so speed was measured one build per page.

## 2.3.1 · API 2 · 2026-11-26

### Quick
toArray (flat and block lists), slice on partitioned lists and decodeAll on list sets now decode through the buffer view() keeps (outputs up to 4 MB, or larger when it is already that big) instead of an alloc and release per call; bigger o…

### Deep
toArray (flat and block lists), slice on partitioned lists and decodeAll on list sets now decode through the buffer view() keeps (outputs up to 4 MB, or larger when it is already that big) instead of an alloc and release per call; bigger outputs still get their own block, so one big decode does not keep that much memory held. Same answers, no format change. Measured new / 2.3.0 time, lower is faster: on real lists of 64 to 1,023 values (research thread: retail, SBA, SEC, FHIR training set) flat toArray 0.68 / 0.62 / 0.64 and block lists 0.69 / 0.67 / 0.55 (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6), long lists 0.82 to 1.04 (noise); on 400 made-up lists of 64 to 1,023 values flat toArray 0.88 / 0.91 / 0.91, block 0.90 / 0.90 / 0.87, partitioned slice of 700 values 0.95 / 0.93 / 0.94, decodeAll of 3,000 short lists 1.02 / 0.96 / 0.94 (Chromium within noise). A view() taken earlier is now also made stale by these calls (the 2.3.0 rule already said any later call may do that).

## 2.3.0 · API 2 · 2026-11-22

### Quick
New view() on every list kind: zero-copy for flat and block lists in WebAssembly, a fresh array elsewhere. Short-lived; copy with view().slice().

### Details
Real lists, view() / toArray(), Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: mid lists (64 to 1,023 values) 0.12 / 0.41 / 0.38, long lists (1,024+) 0.18 / 0.33 / 0.43.

### Deep
New list.view() (owner-approved, documented as short-lived): returns the decoded values as a Uint32Array over the module's memory with no copy, for flat and block lists when WebAssembly is in use; partitioned, tiny and pinned lists and the JavaScript backend return a fresh array. The next elias-fano call (any list) may overwrite, move or empty it (memory growth detaches it), so read it right away or keep a copy with view().slice(). One buffer, the size of the largest list viewed, is kept until trim(). On real lists from five files, view() against toArray() (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6): mid lists 0.12 / 0.41 / 0.38 of the time, long lists 0.18 / 0.33 / 0.43. New test/view.js: 1,824 checks across every kind and both backends, the stale-after-next-view behavior, trim() and memory growth. Idea from the Elias-Fano research thread.

## 2.2.2 · API 2 · 2026-11-22

### Quick
The SIMD WebAssembly build decodes flat lists (16 or more values, up to 16 low bits) eight values at a time; same answers and format.

### Details
Real lists, 2.2.2 / 2.2.1, Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: toArray on long lists (1,024+ values) 0.68 / 0.54 / 0.56, mid lists (64 to 1,023) 0.70 / 0.60 / 0.69.

### Deep
toArray on a flat list now uses ef_decode_fast in the SIMD WebAssembly build: a byte table turns 8 high bits into 8 positions and swizzle plus multiply cuts out the low bits, for lists of 16 or more values with up to 16 low bits; anything else, and the plain build, keeps the old decoder. Same blob format, same answers. On real lists from five files, 2.2.2 against 2.2.1 (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6): long lists (1,024 or more values) 0.68 / 0.54 / 0.56 of the time, mid lists (64 to 1,023) 0.70 / 0.60 / 0.69 (Chromium mid from a longer run; short runs there ranged 0.86 to 1.11). New test/simd-decode.js: 3,276 lists, 14.5 million values, low-bit widths 0 to 27 (the 16/17 edge included), lengths around multiples of 8, after trim() and in JavaScript. Decoder from the Elias-Fano research thread.

## 2.2.1 · API 2 · 2026-11-22

### Quick
A leaner reader for tiny lists after open; open still checks every blob. Same answers.

### Details
Real short lists (five files), 2.2.1 / 2.2.0, Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: decode 0.83 / 0.75 / 0.70, nextGEQMany 0.92 / 0.96 / 0.87, intersect pairs 0.86 / 0.89 / 0.82.

### Deep
Tiny lists keep the checked reader for open and use a leaner one afterwards: no per-call objects, integer steps for varints and bits, never past the end of the blob. On the short lists of five real files, 2.2.1 against 2.2.0 (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6): decode 0.83 / 0.75 / 0.70, nextGEQMany 0.92 / 0.96 / 0.87, intersect pairs 0.86 / 0.89 / 0.82; against flat lists, decode 0.57 / 0.44 / 0.35 and nextGEQMany 0.45 / 0.53 / 0.33. Same answers; test/tiny.js now also reads through the lean reader (50,000 extra random trials passed). Reader approach from the research thread's tiny2 prototype.

## 2.2.0 · API 2 · 2026-11-22

### Quick
New tiny lists (buildTiny/openTiny, buildAuto/openAuto), list.pin() and open(bytes, { pin: true }) (off by default), reusable scratch for batch calls. Old blobs and answers unchanged.

### Details
Tiny lists: 0 to 63 values, gap bytes or sample-free Elias-Fano, whichever is smaller; intersect mixes them with every kind. Real short lists (five files): 122 KB vs 609 KB for the best older kind (0.20x); decode 0.63 / 0.65 / 0.55, nextGEQMany 0.39 / 0.45 / 0.35, intersect pairs 0.52 / 0.58 / 0.73 of flat (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6). Scratch: batch calls 0.69-0.88 on short lists, 0.82-0.92 mid, 0.84-0.96 long; nothing slower. Pin (64 to 1,023 values, 4 bytes a value extra): single nextGEQ 0.81 / 0.53 / 0.57, getMany 0.11-0.12, nextGEQMany 1.12 / 0.75 / 0.78 (slower in Chromium).

### Deep
Tiny lists (buildTiny, openTiny, buildAuto, openAuto): lists of 0 to 63 values without the 64-byte header and sample tables, kept as gap bytes or as Elias-Fano with no samples, whichever is smaller; reads decode into one shared scratch array and the last list read stays decoded. On the short lists of five real files (retail, federal assistance by place, SEC filings, SEC filers, FHIR sample): 122 KB against 609 KB for the best older kind per list (0.20x) and 278 KB as plain 32-bit numbers; against flat lists, decode 0.63 / 0.65 / 0.55, nextGEQMany 0.39 / 0.45 / 0.35, intersect pairs 0.52 / 0.58 / 0.73 (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6). The cut stays at 63: longer tiny lists were 2-4x slower to decode and 4-6x slower to intersect. Plain arrays stay faster for single lookups on short lists in Firefox and WebKitGTK. Batch calls (getMany, nextGEQMany, rankMany, containsMany, long slice, intersect) reuse one scratch region of WebAssembly memory, kept up to 1 MB and dropped by trim(): 0.69-0.88 of the time on short lists, 0.82-0.92 on mid-size and 0.84-0.96 on long lists; long intersects unchanged within noise. Pin (off by default, owner-approved setting): list.pin() or open(bytes, { pin: true }) gives a list of 64 to 1,023 values a plain copy (4 bytes a value) for lookups: one nextGEQ at a time 0.81 / 0.53 / 0.57, getMany 0.11-0.12, nextGEQMany 1.12 / 0.75 / 0.78 (Chromium's WebAssembly batch beats plain search). No saved format changes. Elias-Fano follows Vigna's quasi-succinct indices; the gap bytes are standard varints. Tests: 786,309 checks in test/tiny.js (random lists, both layouts, hostile blobs, mixed intersects, scratch around trim, pinned lists) plus every existing suite.

## 2.1.3 · API 2 · 2026-11-21

### Quick
nextGEQ, nextGEQMany and intersect (nextOneV) in ef.c and the JavaScript fallback: the zero search gives up after 4 64-bit words (8 32-bit words in JS) and the bucket scan after 8 values, then gallop over values with getOne (a few dozen re…

### Deep
nextGEQ, nextGEQMany and intersect (nextOneV) in ef.c and the JavaScript fallback: the zero search gives up after 4 64-bit words (8 32-bit words in JS) and the bucket scan after 8 values, then gallop over values with getOne (a few dozen reads however long the run). Denser samples were not taken: they change saved blobs. Measured 5 pages, 15 rounds, median, 4-core cloud: fixture of 100,000 copies of 128 then a spread tail, batch of 8 nextGEQ(129): 0.026x Chromium 156, 0.033x Firefox 158, 0.042x WebKitGTK 2.52.6 of 2.1.2; random 10,000-query batch on that fixture 0.66/0.70/0.80x; random 10,000-query batch on a 1,000,000-value spread list 0.91/0.91/1.00x (no slowdown). Blobs unchanged (format and builders untouched); new test longruns.js (261,544 checks, both backends). Second pass (5 to 7 pages): the plain-JavaScript fallback on the same fixture runs the batch of 8 in 0.044x Chromium, 0.073x Firefox, 0.098x WebKitGTK of 2.1.2; intersect of the run list with a 3-value list 0.045x Chromium and 0.044x Firefox (WebAssembly; WebKitGTK went from 0.2 ms to below its clock step) and 0.079/0.125/0.182x (JavaScript); ordinary random 10,000-query batches 0.92 to 1.00x (WebAssembly) and 0.82 to 1.00x (JavaScript). An early JavaScript version that inlined the zero search into nextGEQ was 15 to 19% slower on ordinary batches in Chromium; the shipped one keeps the search in its own function and returns -1 past 8 words, and ties 2.1.2 (1.00x). gallop is kept out of line in ef.c so the WebAssembly grows 2.1 KB, not 4.7 KB (ef.wasm 18,564 to 20,641 bytes).

## 2.1.2 · API 2 · 2026-11-07

### Quick
The SIMD build decodes Elias-Fano blocks 8 values at a time (a byte table for the high bits, a swizzle and multiply for the low bits); used by block-list intersect and toArray.

### Deep
The SIMD build decodes Elias-Fano blocks 8 values at a time: a 256-entry byte table gives the high parts of up to 8 values per byte of high bits, and a swizzle, multiply, shift and mask cut out 8 low parts at once (2 bytes per lane up to 8 low bits, 4 bytes per lane for 9 to 16). Block-list intersect and toArray use it; toArray decodes each block as u16 into the back half of its output and widens forward. 1,000,000 x 200,000 values, ms, Chromium 155 / Firefox 158 / WebKitGTK 2.52.6, lower is better (tester page, one library per fresh frame): default sparse intersect 3.97 / 3.67 / 4.67 -> 2.17 / 2.00 / 3.00 (roaring-wasm 3.03 / 3.00 / 3.33); default dense intersect 0.93 / 0.67 / 0.67 -> 0.57 / 0.33 / 0.33; default sparse toArray 4.37 / 4.67 / 3.67 -> 2.77 / 3.00 / 2.00 (roaring 2.33 / 2.67 / 1.67). arrays: true lists, contains, flat and partitioned lists unchanged (same code). The plain build is unchanged. Same answers: all elias-fano tests, 631,200 random checks, and toArray checked value by value in the tester. Tried and not kept: probing Elias-Fano blocks without decoding them (about 2x slower in Node: unpredictable branches per probe), a scalar byte-table high decode (slower than the bit loop), scalar 8-at-a-time low bits (5-10%, inside noise).

## 2.1.1 · API 2 · 2026-11-07

### Quick
Block-list intersect in the SIMD build compares 8 values against 8 (every rotation at once) when one block is at least 1/8 the size of the other; shorter ones still gallop.

### Deep
Block-list intersect in the SIMD build compares 8 values against 8 (every rotation at once) when one block is at least 1/8 the size of the other; shorter ones still gallop. 1,000,000 x 200,000 values, ms, Chromium 155 / Firefox 158 / WebKitGTK 2.52.6, lower is better: sparse, arrays: true 2.7 / 4.3 / 3.3 -> 1.4 / 1.3 / 2.3 (roaring-wasm 3.4 / 4.0 / 3.3 in the same run); sparse default 4.8 / 8.0 / 5.7 -> 4.2 / 4.7 / 4.7; dense unchanged within noise (0.97 / 1.0 / 1.0, arrays 0.47 / 0.67 / 0.33, roaring 1.5 / 2.0 / 1.3). Node, same lists: arrays sparse 3.9 -> 1.1-1.4 ms, default sparse 6.6 -> 3.0-3.8. Same answers: all elias-fano tests, plus 631,200 random checks. Flat and partitioned lists untouched (only the block-list merge changed). Tried and not kept: one 8-byte load for Elias-Fano block low bits (0-10% in Node, inside noise).

## 2.1.0 · API 2 · 2026-11-07

### Quick
New list type, block lists: EliasFano.buildBlocks(values, { arrays }) and EliasFano.openBlocks(bytes).

### Deep
New list type, block lists: EliasFano.buildBlocks(values, { arrays }) and EliasFano.openBlocks(bytes). Values are split by their top 16 bits into blocks of 65,536, each stored as a bitmap or Elias-Fano (the smaller), or with arrays: true as a bitmap or a sorted u16 array. Methods: get, nextGEQ, rank, contains, containsMany (new, Uint8Array), nextValue, count, toArray, slice, stats, free; EliasFano.intersect takes block lists (block by block in WebAssembly: bitmap AND, bit tests, merges; mixed with other kinds it uses nextGEQ steps). A set: duplicates kept once. Against roaring-wasm 1.1.0 (1,000,000 values, ms, Chromium 155 / Firefox 158 / WebKitGTK 2.52.6): dense intersect 0.9 / 1.0 / 0.67 vs 1.5 / 1.7 / 1.7 (arrays 0.5 / 0.33 / 0.67); dense containsMany 0.33 / 0.67 / 0.33 vs contains 0.8 / 1.0 / 0.67; sparse size 1,398,768 B vs 2,030,536 B; sparse intersect still slower (4.8 / 8.0 / 5.7, arrays 2.7 / 4.3 / 3.3, vs 2.4 / 3.0 / 3.0). Existing list kinds unchanged; the file grows from 88,175 to about 115,000 bytes (WebAssembly about 4.5 KB more each). Checks: new test/blocks.js (25 lists, 64,100 queries vs a plain set in JavaScript and WebAssembly, 3,000 damaged blobs: 2,314 refused at open, the rest answer without an error), all other elias-fano tests, plus 631,200 random checks during development.

## 2.0.2 · API 2 · 2026-11-07

### Quick
getMany and nextGEQMany on a single list take 0.79x to 0.88x the time they took (20,000 random positions or values in a list of 1,000,000; median of 2 runs x 15 rounds; getMany Chromium 155 0.89 to 0.79 ms, Firefox 158 0.95 to 0.83, WebKit…

### Deep
getMany and nextGEQMany on a single list take 0.79x to 0.88x the time they took (20,000 random positions or values in a list of 1,000,000; median of 2 runs x 15 rounds; getMany Chromium 155 0.89 to 0.79 ms, Firefox 158 0.95 to 0.83, WebKitGTK 2.52.6 0.85 to 0.68; nextGEQMany 1.22 to 1.06, 1.30 to 1.10, 1.20 to 1.00). Same answers. In WebAssembly the batch now does 8 queries at a time, each step for all 8 before the next, so the memory reads of the 8 overlap instead of waiting one after another. Single get(i) and nextGEQ(x) are unchanged. Checks: all 9 elias-fano test files, plus 116,542 random batch queries against plain arrays (lists of 0 to 3,000 values, gaps up to 100,000, values at 0 and 4,294,967,295). The wasm files grow by about 0.9 KB each.

## 2.0.1 · API 2 · 2026-11-06

### Quick
Reading all lists one at a time with get(i) is about half the time (0.45x to 0.52x of the first-read time in Chromium, Firefox and WebKitGTK; repeat reads 0.8x to 0.9x).

### Deep
Reading all lists one at a time with get(i) is about half the time (0.45x to 0.52x of the first-read time in Chromium, Firefox and WebKitGTK; repeat reads 0.8x to 0.9x). After a quarter of the values have been read list by list, the set decodes the rest in one go and returns views of one decoded array instead of a new array per list. A few single reads still return separate arrays. Same answers; do not change a returned array, as before.

## 2.0.0 · API 2 · 2026-11-06

### Quick
Major, by the owner's choice on the decision card (2026-11-06): the list cache added in 1.10.0 is now on by default.

### Deep
Major, by the owner's choice on the decision card (2026-11-06): the list cache added in 1.10.0 is now on by default. openLists(bytes) keeps the Uint32Array get(i) made for each list and returns that same array on every later call, so a program that changed a returned array would now change what the next get(i) returns. openLists(bytes, { cache: false }) or set.cache(false) gives the 1.x behavior (a new array every call). Speed and memory numbers are those of 1.10.0: repeat reads match arrays (Chromium 1.22 ms against 1.38 for arrays of arrays, 30,000 lists), touched lists take 4 bytes a value again plus 4 bytes a list for positions. Checks: all elias-fano test files pass; tests that need uncached arrays open with { cache: false }.

## 1.10.0 · API 1 · 2026-11-05

### Quick
New option, default off: openLists(bytes, { cache: true }) or set.cache(true).

### Deep
New option, default off: openLists(bytes, { cache: true }) or set.cache(true). get(i) then keeps the Uint32Array it made for list i and returns that same array on every later call, so repeat reads cost about what reading an array of arrays costs (30,000 lists, 94,597 links, a full read of every list, ms, plain / cache warm: Chromium 0.85 / 0.96, Firefox 0.88 / 1.13, WebKitGTK 0.50 / 0.63; 20,000 random lists, plain / cache warm: Chromium 2.74 / 1.89, Firefox 1.63 / 1.63, WebKitGTK 1.13 / 1.00). The first pass after cache(true) is 1.8x faster than get(i) without it in Chromium (5.0 against 9.2 ms) and WebKitGTK (5.3 against 11.5) and 1.4x in Firefox (8.8 against 12.1), because the list positions are decoded once (4 bytes a list) instead of two WebAssembly calls per read. The price: touched lists take 4 bytes a value again and must not be changed; cache(false) lets them go. decodeAll: the base of every list is now taken off in WebAssembly (one new export, ef_lists_decode) instead of a JavaScript loop over every value; 30,000 lists, 94,597 links, same values (byte for byte), paired alternating runs, early-stop rule, ms per call old / new and new over old (below 1 is faster): Chromium 0.98 / 0.69 and 0.68, Firefox 0.76 / 0.60 and 0.78, WebKitGTK 0.64 / 0.60 and 0.90. The wasm files grew by one export; rebuilt with clang 18.1.3 and embedded, wasm/build.sh --check passes. Tried and not kept: one WebAssembly call per get(i) (11.5 ms against 6.7 ms for the 30,000 lists in Chromium: the call round trip costs more than the work for lists of three values). Checks: all 9 module test files pass, new checks compare decodeAll and cached reads with the lists in JavaScript and WebAssembly over 250 chunks. Not measured: a phone, Safari itself, lists much longer than 100 values.

## 1.9.0 · API 1 · 2026-11-05

### Quick
New EliasFano.from(values), the same as open(build(values)), so the data is the only argument (requested by the owner).

### Deep
New EliasFano.from(values), the same as open(build(values)), so the data is the only argument (requested by the owner).

## 1.8.1 · API 1 · 2026-10-31

### Quick
Embedded base64 decode uses Uint8Array.fromBase64 when present, falling back to the atob loop (or Buffer in Node).

### Deep
Embedded base64 decode uses Uint8Array.fromBase64 when present, falling back to the atob loop (or Buffer in Node). Same bytes: 20 of 20 embedded programs compared in Chromium 155, Firefox 158 and WebKitGTK 2.52.6. Decode time of all embedded programs, fromBase64 / atob loop: Chromium 0.18, Firefox 0.11, WebKitGTK 0.08 (cloud). Tests pass on both paths (Node 22 has no fromBase64, so the new path ran under a Buffer shim).

## 1.8.0 · API 1 · 2026-10-31

### Quick
Automatic: after a toArray or slice of 1 MB or more, one array of that length is made and touched in idle time, used by the next result of that length, dropped after 4 s (setSpare(false) turns it off). New opt-in out argument on toArray and slice. Old code needs no change.

### Details
8M values, early-stop A/B new/old. Automatic spare, plain toArray vs 1.7.0: Chromium 155 0.746 (0.662 with 5 ms gaps), Firefox 158 0.803 (0.784), WebKitGTK 2.52.6 0.979 (1.051 inconclusive with 5 ms gaps; it has no requestIdleCallback). slice of 2M: 1.013 / 0.771 / 0.890 (5 ms gaps: 1.047 inconclusive / 0.878 / 1.000). toArray(out) vs toArray(): 0.798 / 0.720 / 0.648. Owner picked 'Both' on the card (2026.10.31 7:28 PM ET).

### Deep
Fresh-memory first touch (about 0.7 ms per MB) dominated repeat decodes: toArray decoded into wasm scratch then copied into a brand-new array. The spare moves that first touch into idle time; out skips it entirely. Measurement note: alternating plain and out slices on ONE page made the out call read 2.1-2.7x slower in WebKitGTK in 3 of 4 A/Bs, because the plain call's 8 MB of garbage is collected during the next call; one style per page shows out equal or faster. The wasm out-slice is its own function (sliceOutWasm). Checks: test/out.js, test/spare.js, test/run.js.

## 1.7.0 · API 1 · 2026-10-31

### Quick
New: `trim()` gives WebAssembly memory back (it only grows otherwise), and autoTrim does it by itself after a call that leaves most of it unused (on by default, as the owner picked; `autoTrim(false)` turns it off). Old code is unaffected. Twelve compacted 1M-id lists with ten freed: 14.1 MB to 1.8 MB; one 5M-id build: 24.4 MB to 1.8 MB.

### Details
Research round 7. trim() makes a new instance of the compiled module (kept from the first compile) with a small memory, moves every compacted list (tracked with a WeakRef from compact()) and lets the old memory go; a generation number per list makes lists that still hold their bytes copy themselves in again on their next query; lists dropped without free() are simply not moved. autoTrim(true): release() queues a trim for the next tick when the memory is 8 MB or more and under a quarter of it is in use; it never trims inside a call. The research prototype could lose a list: a compacted list that got its bytes back (the plain JavaScript reader) and was compacted again was no longer tracked, so a trim left it pointing into freed memory; fixed (test/trim.js section 2 fails on the prototype). New test/trim.js (flat, partitioned and list sets; moved, kept-bytes, freed and recompacted lists; a 5M build; autoTrim), run in Node and in three browsers (tests/elias-fano-trim-browser.js).

### Deep
Memory sizes were identical in Chromium, Firefox and WebKitGTK. Trim time 1.8 (Chromium), 2.0 (Firefox), 4.0 ms (WebKitGTK) for 5 moved lists. 200,000 get calls on a moved compacted 1M list: 20.2 to 15.9 ms Chromium, 20.0 to 19.0 Firefox, 12 to 12 WebKitGTK. Stacked with compact() (1.6.0) this is the step change: two kept lists go from 20.4 MB of WebAssembly memory plus their JavaScript copies to 2.8 MB in all (research numbers); trim alone frees the WebAssembly side but keeps the JavaScript copies, compact alone keeps the stuck memory.

## 1.6.0 · API 1 · 2026-10-30

### Quick
compact() on flat lists, partitioned lists and list sets (or the open option { compact: true }) drops the JavaScript copy of the bytes once WebAssembly holds them: JavaScript-side memory 1.69 to 0 MB (flat), 1.78 to 0 (partitioned), 1.58 to 0 (list set). Same answers; list-set get(i) about 1.1 to 1.2x the time when compacted. getMany throws RangeError on positions outside the list (it could hang in JavaScript and read past the list in WebAssembly).

### Details
compact(): _wasm() copies the bytes into the arena, then bytes and the typed-array views are set to null; _back() copies them out of WebAssembly memory for the plain JavaScript readers (setBackend('js')) and for free(). After compact(), List.slice (used by Lists.get) reads with ef_get for runs of up to 64 values and ef_get_many above that, instead of copying the bytes back. stats() reports compact: true and the same byte count. getMany guard: one compare per position for a Uint32Array, a whole-number and range check otherwise; getMany time within 1.00 to 1.06x in three browsers (400,000 positions). New test/compact.js: 30 flat and partitioned cases plus a 2,000-list set, WebAssembly, JavaScript and after free().

### Deep
elias-fano 1.6.0: compact() for all list kinds + getMany range guard. Node, JS-side memory after open and one read (wasm memory subtracted): flat 1M ids 1.69 MB -> 0, partitioned 1.78 -> 0, list set 1.58 -> 0. Container speed: flat getMany 1.5.0 vs 1.6.0 vs 1.6.0 compacted, Chromium 9.2/9.5/9.5 ms, Firefox 10/10/10, WebKitGTK 9/9/9; list-set getMany unchanged; list-set get(i) x20k compacted 1.10 to 1.18x (Node, separate processes). Tests: fuzz 400 seeds, intersect, lists-many, partitioned, run, new compact.js.

## 1.5.0 · API 1 · 2026-10-30

### Quick
New Lists.getMany reads many lists in one WebAssembly call.

### Deep
New Lists.getMany(ids) returns several lists at once as { offsets, values } instead of one Uint32Array per get() call; the lists are cut out in WebAssembly (new export ef_gather in ef.c, ef.wasm 10,431 bytes and ef-simd.wasm 10,871 bytes rebuilt; every other function is byte-identical in behavior). Reading 20,000 random lists of a 30,000-list set (94,597 values), median of 25 alternating rounds against a get() loop, cloud container, no noise guard: Firefox 158.0 2.80x faster (14 ms down to 5 ms), ungoogled-chromium 155.0.8059.39-1 2.59x (14.5 ms to 5.6 ms), WebKitGTK 2.52.6 2.40x (24 ms to 10 ms). Plain arrays stay faster (3-5 ms) but take about 2.1x the bytes. Answers are identical to get() in JavaScript and WebAssembly. No size change to blobs and no change to existing calls.

## 1.4.0 · API 1 · 2026-10-25

### Quick
intersect is 1.4 to 2.5x faster than a plain linear merge on lists of similar size: blocks of both lists are unpacked and merged, and stretches that cannot match are skipped.

### Deep
ef_intersect now dispatches: when the longer list is under 32 times the shorter, mergePair unpacks 256 values of the shorter list (efRange or pef_decode_range), finds the matching stretch of the longer one with two nextGEQ and unpacks it in blocks of 512, merging the two buffers (set semantics, repeats emitted once); further lists filter the survivors with nextGEQ and a chunk hint. Otherwise the leapfrog walk of 1.3.0. 1M with 1M (528,926 common): Firefox/Chromium/WebKitGTK 21/19/19 ms vs plain merge 53/39/29 and binary search 142/278/73; 1M with 200k: 7/9/8 vs 13/12/9. 1,932 test cases equal a plain merge. A/B of existing paths in three browsers across three runs: within 5% except single readings (Firefox toArray +7.7%, WebKitGTK decodeAll lists +19% and +5.8%) that did not repeat.

## 1.3.1 · API 1 · 2026-10-25

### Quick
Damaged or hostile blobs are refused when opened (a RangeError) instead of being read past their end: list headers, list-set offsets and partitioned lists are checked.

## 1.3.0 · API 1 · 2026-10-25

### Quick
New: EliasFano.intersect([a, b, ...]) finds the values common to several lists (flat, partitioned or mixed) without unpacking any of them, in one WebAssembly call.

### Deep
Added intersect: leapfrog over nextGEQ from the shortest list, up to 64 lists, flat and partitioned in any mix; ef_intersect in ef.c with a value-returning next (nextOneV, pefNextV with a chunk hint so candidates search on from the last chunk). JavaScript twin answers the same. Tests: 1,848 cases (flat/partitioned/mixed, JS and wasm) equal to a plain merge. Timings in Firefox 158, Chromium 155, WebKitGTK 2.52.6 with the noise guard (one Firefox try was noisy and rerun): as fast as plain binary search for a small second list, slower than a plain linear merge on two large lists. Old-vs-new A/B of existing paths in all three browsers: within -9% to +3%.

## 1.2.0 · API 1 · 2026-10-25

### Quick
New: partitioned lists (buildPartitioned / openPartitioned). Each chunk of 128 values is stored as a plain run, a bitmap or Elias-Fano, whichever is smallest: up to 37% smaller than flat Elias-Fano on dense lists.

### Deep
Added partitioned lists: chunks of 32 to 1024 values (default 128), each coded as dense run / bitmap / Elias-Fano by exact size; directory of first, last, offset, kind per chunk (13 bytes per chunk). Reads (get, nextGEQ, rank, getMany, nextGEQMany, slice, toArray) in WebAssembly (pef_* in ef.c) and in a JavaScript twin; builder is JavaScript only. Sizes for 1,000,000 values: half-full 390,720 flat vs 245,348 (256) bytes; posting-shaped 776,592 vs 602,752 (128); sparse and clustered within 3% of flat. nextGEQ 1.1 to 1.9x faster than binary search, slower than flat Elias-Fano on dense shapes. Old-vs-new A/B in Firefox 158, Chromium 155, WebKitGTK 2.52.6 with the noise guard: flat paths within 5% (first run showed +17% and +6% on 1 ms clock steps; rerun with longer chunks: -10% to +3%). wasm stack size raised 8 KB to 16 KB for the chunk buffer.

## 1.1.0 · API 1 · 2026-10-25

### Quick
New: rank(x) and rankMany(xs) (how many values are at or below x), answered without unpacking. The runtime version now reads the real label.

### Deep
Added rank/rankMany on top of nextGEQ (rank(x) = nextGEQ(x+1) with the top-of-range case handled; rankMany batches into one wasm call). Fixed the runtime version property, which still said 0.1.0 / API 0 after 1.0.0. Twin test now checks rank and rankMany against a filter count in JS and wasm. No change to the format or to existing speed paths.

## 1.0.0 · API 1 · 2026-10-25

### Quick
New module: sorted number lists packed small and searched without unpacking.

### Deep
Shipped in JS-modules PR 175.
New module. Keeps sorted whole numbers in a third to a half of the memory of plain arrays (1,000,000 values: 1.34 MB instead of 4.0 MB; 94,597 links in 30,000 lists: 223 KB instead of 498 KB). Answers 'first value at or above x' 2.3 to 3.0 times faster than binary search in WebAssembly in all three browsers, and decodes a 30,000-list set in 1.5 to 2.0 ms. Random single reads are 14 to 40 times slower than a plain array; use decode-all for those.
