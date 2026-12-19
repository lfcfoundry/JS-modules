# Codex brief: LFCP format 3 build (lfc-pack 2.0), stage 2

Requested by the owner. Branch `claude/lfcp-format3-202612112016` in lfcfoundry/JS-modules (head 96a05e0). Build only with `modules/lfc-pack/build-pinned.sh`; run `node test/run.js` and `node test/v2/format3.test.js` (OLD=path to lfc-pack 1.8.4 for byte checks). Speed is judged only in Firefox 158, Chromium 156 and WebKitGTK 2.52.6, never Node. No PR or merge without an owner card.

## Codex tasks (pick any; report numbers, no PR)
1. Table lookups (unpackRows with equals/range on format 3 tables) are slower than 1.8.4: e-com +24/+59/+29% (Chromium/Firefox/WebKitGTK), cricket Chromium +70%. Code: v3Query/v3QueryRows in src/v2-api.js, readRowsAt/matchRows in src/v2/core.js. About 15-30 ms of the Chromium cricket lookup is not readRowsAt or object building.
2. Map box read (bbox, v3Bbox in src/v2-api.js) is 11-40% slower than 1.8.4.
3. JSON rows open in Firefox (Observation file) about 19% slower (rowBuilder in src/v2-api.js); no run-time generated code allowed (Workbench security settings).
4. Step 2.8: format 3 stream page groups (see handoff "Next" item 3).

---
Full handoff follows.

# Handoff: Build LFCP format 3 (lfc-pack 2.0), stage 2

Thread "Build LFCP format 3". Requested by the owner. JS-modules branch `claude/lfcp-format3-202612112016` (cut from main 17d26f3, lfc-pack 1.8.4). No PR until an owner card says so.

## Build
`modules/lfc-pack/build-pinned.sh` (NOT plain build.py): pins memory-compression source to 4272591 (4.1.0), the source 1.8.4 was built from. Plain build.py pulls mc 4.2.0 (swapFast) and breaks byte identity and the mcslim test. Moving to mc 4.2 is a deliberate later step (fastRead pages need their own feature id).

## Done
- 2.1 Setting name: `oldestReader` (owner tap 8:18 PM Dec 11).
- 2.2/2.3 (commit 3791559): format 3 = format 2 layout, major 3 in start head and tail, tail minor 0. Index: after rows/cols, vu 2, vu 0 (oldest reader 2.0); each column: name, feature count, feature ids, entry length, entry (format 2 entry). Feature ids = encoding ids (1,4,7,8,10,12,13,14) + 11 two-source link + 20 patched rows. Unknown feature -> column skipped, named in open().skipped, read() says which feature; columns built on it skipped too. oldestReader '1.x' -> format 2, byte-identical to 1.8.4. 1.8.4 refuses format 3 plainly. Edits keep file format. Streams still format 2 (step 2.8 redoes them). Overhead: 18 bytes on a 5-column 70k-row test.
- Tests: test/v2/format3.test.js (OLD=/path/lfc-pack-1.8.4.js for the byte checks); `node test/run.js` all pass.
- 2.2b-2.6 (e73b220..99a385b): facts part (page empties, low/high/sum, exact decimal sums), label counts + ranks (ranks only at idle repack), labels(), columnFacts (working label, card open), quick look (257 quantiles, 64 bars, 1% budget; summary:true keeps full detail), one open() for every file, Python and Go readers (skip unknown features).
- 2.7a (3cc1018): sortBy / keepOrder / scramble / summary write format 3; readOriginal().
- 2ccaeea: UUID text (enc/feature 16, format 3 only; ENC3 flag reaches helpers via jobEncode); row templates take exact copies first (format 3 only); JSON rows (feature 15 '$shape' + leaf path columns), behind internal `_rows3`.
- 73ec46f: JSON rows put leaf paths held by < 1 row in 8 into one JSON list per row ('$rest', 'r' holes); shape tree walk. Sizes vs 1.8.4 (FHIR JSON, 6 files): first Save 0.85-0.96, idle repack 0.67-0.90.
- Browser check of 2.6+2.7a vs 1.8.4 (t-s27-ab/ba; chart charts/format3-steps-2.6-2.7a-vs-184.png): level in 40 of 45; 5 over 5% rechecked one version per page (tools/fs1.html + solo.sh, t-solo/). Two copies on one page bias the second-loaded copy up to 30% in WebKitGTK opens.
- 12fda29 quicker row rebuild; 8ec89e8 page facts in small per-page functions (fixed Firefox cricket helper Save: 104.8 vs 103.8 ms; Firefox 1-thread +3.9% stays listed) + JSON rows open via readAll; 10accc1 rest lists parsed in one JSON.parse (t-jr4: Save 15-42% faster in 15/15, open slower in 7/15; chart charts/format3-json-rows-open-t-jr4.png).
- 198c636 (12:53 AM) quicker rebuild. One-per-page recheck (tools/jr1.html + solo3.sh + jrsolo.sh, t-jrsolo): open losses left MedicationRequest Chromium 14.7 vs 12.4, Firefox 23 vs 20; Firefox Observation 58 vs 44 ms. Owner card 12:53 AM (cmsg_01DSjpZyt6oRY7fhnyC78cFJH7UM4Q8Le1uVoQZsD935FH): turn rows on with loss listed (rec) / keep hunting / keep old layout. Chart charts/format3-json-rows-t-jr5.png.
- Earlier note (12:45 AM, src/v2-api.js): open split (tools in /dev/shm/f3site jrs.html, jrs3.html; copies none yet) showed the row rebuild = whole cost. RB_MODE: 1 = leaf values read straight from columns (leaf fn carries .c); 3 = Firefox only, objects as one literal with computed keys (2-3x slower in Chromium). `_rowsI.mode(m)` switches for tests. Full timing t-jr5 (tools/step27f.sh) running.
- Stage 1 thread (12:41 AM): owner card open to move its steps 1.3-1.5 (16k-row number pricing, link-first, remembered layouts, warm helpers) into format 3 because they change bytes. If tapped, they are ours. Trick-table generator: stage1-2026.12.11/harness/rnd3.cjs.

- ea900f8 (1:03 AM): views, graph, geo in format 3 as file parts ('$views' doc = format 1 section 22 JSON; '$graph' doc + '$graph.region' raw part, crc kept; '$geo' doc = section 24 header v:3 with zones per 4,096 rows). Readers: api.views/view/graph/geo on bytes and on the open() table object (+ bbox). oldestReader '1.x' + views/graph/geo still writes format 1 (byte-identical). Test section 15. Firefox floor test (tools in /dev/shm/f3site floor.html): a hand-written literal row builder is 9x faster than closures, but needs generated code, which Workbench's CSP (no unsafe-eval) blocks -> not used.
- cd61552 exact text (pack(text,{_rows3,exact}) -> '$exact' doc: lines, end, style 0/1/2 = compact / Python json.dumps / ensure_ascii, x = [line,0|1,latin1] or [line,2,prefix,del,ins] edits). Python-style files 3.3x smaller than 1.8.4 exact. 222b865: atomKey (keys from the file made engine property names; big Firefox win), bbox builds other columns only for rows in the box (core readRowsAt). Remaining losses (one version per page): JSON open Firefox Obs 50.9 vs 42.8, MedReq FF +8%, Chromium +10%, Chromium Encounter +8%; taxi box read +40/+23/+11% (Chromium/Firefox/WebKitGTK; geo Save ~2x faster); WebKitGTK taxi graph Save 621 vs 496 was noise: one-per-page recheck 361 vs 468 ms (faster). Chart charts/format3-open-and-box-read-after-fixes.png.
- Earlier note (1:07 AM): bbox reads each page once and date columns once per box read (h._full memo); readRows on date-time columns makes text only for the wanted rows (was: whole column). Timing t-ex1 (tools/exrun.sh, ex.html) running.
- 50c7c4f, 25383cb, 96a05e0 (pushed 1:55 AM Dec 12): lookups on format 3 files. unpackRows(f,{equals:{key,value}|{key,anyOf:[..]}, range:{key,min,max}, keys, positions}) via v3Query/v3QueryRows in src/v2-api.js; JSON rows look in columns pk, pk+'$', pk+'!' (non-primitive values or missing column: build rows and filter). core.readRowsAt(file,name,at,h) reads only the wanted rows; core.matchRows tests a word list's words once and compares codes; link group ids come from word codes (dictLinkIds). Test section 17.
- Lookup timing t-q3 (tools/qrun.sh, qx.html, one version per page, 3 launches, median ms, 1.8.4 reads its format 1 file): record lookup on health records (Observation) 35-39% faster everywhere (Chromium 15.4 -> 9.6, Firefox 21.2 -> 13.0, WebKitGTK 16.1 -> 10.5); row positions 1.5-17x faster everywhere. LOSSES table rows: e-com Chromium 10.0 vs 12.4 (+24%), Firefox 7.9 vs 12.6 (+59%), WebKitGTK 11.2 vs 14.4 (+29%); cricket Chromium 39.6 vs 67.5 (+70%). Cricket Firefox 48.1 vs 50.6 (-5%), WebKitGTK 40.2 vs 68.9 (-42%). Profile (Chromium cricket): readRowsAt ~35 ms, building objects ~17 ms, ~15-30 ms unexplained (suspects: re-open per call, first-call warm-up in buildRows/readRowsAt, key matching). Chart charts/format3-lookups-t-q3.png.

## Clock
Every time is pasted from `sh /mnt/project-files/project-rules/tools/now.sh` at the moment of posting. This thread broke it twice (12:25 AM header typed ahead; 1:56 AM checklist header typed when now.sh said 1:55). Owner rule: replacement on the second break.

## Next (in order)
1. Table lookup losses above: find the unexplained Chromium cricket cost; e-com losses in all 3; then list leftovers for the owner card.
2. Firefox JSON rows open (Observation) and taxi box read losses (still listed).
3. Step 2.8 streams: port measurements/tools/s2e.js (plan from 4,096 sample rows; numbers priced once on 16,384 rows; growing word lists sorted+front-coded when a page has >64 new words; plain text when mostly distinct; links from source word codes) into src/v2/stream.js as format 3 page groups with feature ids; keep format 2 stream readable. Size target near saved file; idle repack is the size guarantee (losses D, E stay listed).
4. 2.9 row inserts/deletes while packed; 2.10 raw long text at Save (no size card, owner 8:16 PM); 2.4b old-reader split (last); 2.11 vectors, damaged-file refusals, related modules (memory-compression, zstd-kit, lz4-kit, text-columns, elias-fano, save-kit, Python/Go readers; name touched modules in every summary); 2.12 held-out race (SEC pre 200k, grants) + ship card.
5. Name cards held until the end of this stage part (orchestrater): facts(), labels(), readOriginal(), skipped, open() widened (views/view/graph/geo/bbox), summary:true detail, columnFacts (card cmsg_01DSjpZyt6oRY7fhnyC78cFJN1pQzxfA826773NkRvXJ7j untapped).
6. Open owner cards: JSON rows (cmsg_01DSjpZyt6oRY7fhnyC78cFJH7UM4Q8Le1uVoQZsD935FH), columnFacts. Stage 1 card on moving its steps 1.3-1.5 into format 3.

## Tools and site
- Rebuild /dev/shm/f3site after a restart with tools/setup3.sh; current build copy = lpx.js (cmp with modules/lfc-pack/lfc-pack.js), 1.8.4 = lpa.js.
- Before each commit: `git checkout go-reader/lfcpread` (the build rewrites that binary). Commits by JNFoo, trailer Co-Authored-By: Claude only.
- Timing: qrun.sh (CELLS="chromium:q:ecom ..."), exrun2.sh (JOBS="taxi:geo"), jrsolo2.sh, step27f.sh, solo3.sh; pages fs1/fs2/jr/jr1/ex/qx in tools/. Don't run Node load during browser timing.
- Tools: fs2.html (Save+open A/B), jr.html (JSON rows A/B), tm.html (helper split), fs1.html + solo.sh (one version per page), sum2.py (both orders), go3.sh.

## Losses to keep listed
A long text squeezed Save vs Arrow; B SEC first Save WebKitGTK; C e-com first Save one thread; D stream write speed; E grants stream +11.2%. Temporary cost (owner OK 8:16 PM): raw long text at Save bigger than Parquet until idle squeeze (wiki 21.4 vs 7.8 MB). Also listed: Firefox 1-thread cricket Save +3.9%; JSON rows open (Firefox Observation, MedicationRequest, Chromium MedicationRequest/Encounter); taxi box read +11-40%; table lookups above.

## Handover (2:00 AM Dec 12)
Owner rule: this thread was replaced after its second clock break; a fresh thread builds from here. Branch `claude/lfcp-format3-202612112016`, head e3f435a (code at 96a05e0 + Codex brief; pushed, working tree clean). This thread stays open only to relay taps on the JSON rows and columnFacts cards.

## Lessons
- One version per page load is the judge: two copies on one page bias the second-loaded copy (up to 14% Save, 30% WebKitGTK opens). Run each version in its own page, alternate, take medians.
- Firefox runs small loops much faster in their own small functions than nested inside a big function (cricket helper Save fix 8ec89e8).
- Workbench's security settings (no 'unsafe-eval') block code built at run time (new Function), so a 9x faster generated row builder can't be used; Firefox-only computed-key literals (mode 3) are the fallback, and computed keys are 2-3x slower in Chromium.
- Keys taken from file text must become engine property names (atomKey via defineProperty) or Firefox row building is far slower; plain o[k]=0 breaks on `__proto__`.
- This machine is noisy (10-20%); recheck any loss one version per page before reporting it. Don't run Node load during browser timing. A machine restart wipes /dev/shm (setup3.sh).

## Part 2 progress (5:23 AM Detroit (Sat Dec 12))
- Pushed in order: 135a676 (2.9 row order; its trailer names the model: fix at the ship squash), 6e71000, abf2d50, 6045cee, 1544c0a (stream speed), 678c265 (2.10 long text stored as it is at Save), f7187ac (damage checks; cut streams now refused), 73c3f50, f1a723f, be347ed, 2da1d03, b43b6b8, 6c9daca, 3f24420 (Wikipedia Save: no joined copy, no wasm round trip, WebKit-only UTF-8 loop), f9b5be2 (2.11 part 2: test files for long text, row order, format 3 streams; Python and Go read row order and format 3 streams).
- Wikipedia vs rivals (t-rw6): Save beats Arrow 34-40% and Parquet 83-87% in all 3; open right after Save beats Arrow 31-43%. LOSS: open after idle repack 77-98 vs Arrow 18-45 ms (unsqueeze about 55 ms). 4 MiB frames tried and dropped (no gain on one thread). Next idea: unsqueeze frames on helpers via an async open (new name, owner card).
- Still listed: stream write/read losses (t-s5), edited-file reads 1.5-2.3x (repack restores), table page data has no check (19-41 of 150 damaged copies read without error), step codes trade size for read speed on e-com, WebKitGTK 3-helper Save slower than one thread on Wikipedia.
- Step 2.12 held-out race (SEC, grants) running: build/t-ho1, script /tmp/f3w/ho.sh (page rw.html?v=lpr|lpa).
- Lesson: TextEncoder.encodeInto is slow in WebKitGTK on long text (57 vs 25 ms for a JS loop); Firefox and Chromium are the other way round.

## Part 2 hunt, 12.12 morning (3c29676, acf7c48)
- One-thread format 3 Save: text columns where over 40% of the first 4,096 values differ take the wasm byte path (words sorted 8 bytes at a time) in Chromium and WebKitGTK; Firefox keeps its string sort (the byte path timed 5% slower there). Test switch globalThis.__WORDSB. Same file bytes on 6 tables. SEC one thread: Chromium 328 -> 236 ms (Arrow 264), WebKitGTK 303 -> 254 (Arrow 186, still a loss). Grants: Chromium 1,006 -> 797 (Arrow 1,297), WebKitGTK 900 -> 756 (Arrow 904).
- Streams: the page-1 code piece priced for the layout choice is the one written (it was squeezed twice); number pages with no empty cells skip numPre's pass. Same stream bytes on 7 tables. Chromium still slower than 1.8.4 on cricket and e-com streams (link pages, plan and step codes).
- Tried and dropped (no gain, measured): Zstandard built -O3 (same bytes); a repacked long-text piece split into 3 frames and unsqueezed on helpers in unpackColumnsParallel (slower on 4 cores, file +1.35%); a packed link value array in stream link pages.
- Open for Codex: Chromium stream write/read vs 1.8.4; WebKitGTK SEC one-thread Save vs Arrow (number columns cost about 10 ms each); repacked Wikipedia open vs Arrow.
- 0da5378: a number column over 2 pages is priced for its layout on its first 16,384 rows (same bytes; taxi idle repack 33-37% quicker). Then (part 3, Dec 12 9:43 AM Detroit) the same for 32,769 rows to 2 pages, pushed after a 6-load recheck with a same-file arm in 3 browsers (t-nr6): e-com one-thread Save 14-16% quicker, idle repack 39-40% quicker; health records and held-out grants within the same-file swing; grants first-Save file +904 bytes (+0.02%).

## Part 4 (12.17 PM Detroit), local only on local/jrcols, nothing pushed (bundle build/format3-local-2026.12.17-p4.bundle = 4d13241..local/jrcols)
- cc45195: a key or column named __proto__ is kept (ownSet/setKey; opts._feature hasOwnProperty); test in test/v2/format3.test.js.
- fae7045: first page reads less (datePart: only needed number pages of dates; linkOneAt: one-source link stops scanning early; linkAt repeated-row exception fix).
- a7386a9: sorted word list makes only the words a few rows use (frontSome).
- 7509c3a + a66f584: split long text unsqueezes on running helpers after open() returns (preSplit, zframes, helper job {zd,n}); skipped once a whole read started; helper bytes serve one read. Switch globalThis.__NOPRE.
- 9fbefa9: split long text has a 512 KiB first frame (FIRST_FRAME; switch __NOFF); readRows long-text branch unsqueezes only the frames holding the wanted bytes (framesFor). Old readers read the same files.
- Open owner card: long-text storage (squeeze in parts / keep raw / hunt more / leave out). Open losses: Wikipedia read right after open vs Arrow (squeezed 88-96 vs 33-42 ms); JSON rows open right after Save in Chromium (medication requests +29%, observations +8%; Save+open wins).

## Part 5 (Thu Dec 17, 3:45-5:40 PM Detroit)
- Owner taps 5:24 PM: sorted first page part on for every table; WebAssembly jump reader for spread-out rows; damage check added to 2.0; long text squeezed in parts. Byte layout of the new parts: modules/lfc-pack/FORMAT3-PARTS.md.
- First page race (60 rows): format 3 beats Arrow JS 21.2.0, DuckDB-Wasm 1.33.1 and hyparquet 1.35.1 on 12 of 12 (SEC, grants, taxi, e-commerce x Chromium 156, Firefox 158, WebKitGTK 2.54.5). Sorted first page beats Arrow 9 of 12; grants loses (9.6-12.2 vs 5.1-8.2 ms).
- Spread-out rows (60 rows across the file) still lose to Arrow. Trials, values equal: WebAssembly jump reader for number pages (kinds 3/6/0-1) is 1.8-10x faster on the number part (taxi 33-37 -> 3.3-3.8 ms); estimated jump table size +0.3-1.6% of number bytes at every 1,024 values. Text columns lose because a word list and whole code pages are unsqueezed for a few rows; small word blocks are 2.5-3.3x faster but cost +60% text bytes on SEC. Codex: look for a cheaper random-access word list (shared zstd dictionary in zstd-kit is one lead).
- Chromium JSON rows open right after Save: medication requests now 14% faster than plain rows, Observations level (+3%). Cause of the old loss: V8 background marking started by the Save; JSON rows opened alone are 9-13% faster.

## Part 5, later (Thu Dec 17, 5:45-6:50 PM Detroit)
- Pushed 6:30 PM (owner tap "Push it"): branch head 5165789 (sorted part on, damage check, long text in parts, docs).
- Local after 5165789, NOT pushed (bundle build/format3-local-2026.12.17-p5d.bundle = 5165789..local/p5): 959a4e8 jump part kind 6 (wasm/jump.c; FORMAT3-PARTS.md "Kind 6"); d2d6029 chained links at spread-out rows (valIds, linkGroupIds, linkExc; __NOCHAIN); 3e9f6e0 plain text and template columns read only at the asked rows (readRowsAt E_TEXT path, templateAt; __NOTXTAT, __NOTPLAT). All same-file readers except kind 6. Node suite 111/111.
- Measured (3 browsers, alternating same-build switch on/off): taxi spread-out rows 52-57 -> 20-26 ms with kind 6 (size +0.05-1.07%); grants spread-out rows 146-192 -> 67-84 ms with the three readers; Arrow JS 21.2.0 still 4-5 ms (loss, owner card).
- Dropped trials: shared-dictionary word blocks (SEC +14 to +35% size at any block size; grants 16 KB blocks +3.8% for 1.4-1.8x faster text, on the owner card); sorted part as row groups (+6-18% size); sorted part unsqueezed inside (16-39% slower).
- Remaining grants costs (Node split): plain text pages read whole, chained links, word lists. JSON rows Observations open after Save level: Chromium profile shows row-building closures, no single hot spot.

## Part 5, Fri Dec 18 (4:39 PM Detroit on, after the owner's pause)
- Pushed Dec 17 6:48 PM (owner tap "Push all four"): head 75d89dc.
- Local after 75d89dc: 02a876c chained links numbered only until the asked groups are seen (linkGroupsAt; __CHAINFULL; grants scattered rows 2-5% faster Chromium/WebKitGTK, t-p5cq1); 2ae6bfb sorted part word lists in first-seen order (NOSRT during the sorted part's pack; __SORTPW = false turns off; grants sorted page 11-21% faster in 3 browsers, file +0.6%, t-p5pw1/2); unrolled JSON rows object builder for 5-16 keys in Chromium/WebKitGTK mode (src/v2-api.js objFn; __RBLOOP; Observations open after Save beats plain rows by 14-22%, t-p5jr1).
- Dropped: splitting a scattered-rows read over 3 helpers (no faster: shared work repeats, cores contend; tools/p5/sp6.html).
- Profiles (Chromium, tools/p5/runp.cjs + build/charts prof.py style): grants scattered rows = link numbering, zstd, sorted word lists, text lengths; grants sorted page = sorted word lists (fixed), zstd glue per small piece.
- Local bc48cba: leaner sorted word list reader for rows asked (frontSome; __FSOLD): grants scattered rows Chromium 75-77 -> 68-69 ms, WebKitGTK 62-68 -> 57.5-59, Firefox level; SEC 2-14% faster (t-p5fs1).
- Probe Dec 18 (tools/p5/scprof.html, Chromium profile): grants scattered-rows time = unsqueeze 31%, link numbering 24%, word rebuild 14%, number decode 12%, glue 19%.
- Links numbered by root word-list codes (column feature 22, FORMAT3-PARTS.md; JS, Go and Python readers; src/v2/edit.js keeps it): grants -0.57%, e-commerce -0.54%; scattered rows 9-12% faster Chromium/Firefox, WebKitGTK level (t-p5nat2); still 11-15x Arrow. Pair links by code pairs: none paid for its list.
- Dropped: links storing each group's first row (+4.55% grants); word codes in small frames (256 rows +9-17%, 64 rows +37-51% file); unsqueezed codes (+89-155%).
- Owner card Dec 18 6:06 PM, "Keep pieces only": scattered reads keep the pieces they unsqueeze while the file lives (whole-column reads keep nothing; __NOPCACHE off). Later reads: grants 69 -> 41-48 ms, +22.7 MB (Arrow file 52 MB, 4-6 ms). Decoded words and tables NOT kept (trial __PCACHE2: 20-26 ms, +68 MB).

## 2026-12-18 part 6 (Detroit evening)
- Pushed 02a876c..4f371d6 on the owner's tap. Local: bc48cba, 9f53fba, 009de1b, 4604264, 547cf62.
- 4604264: text-with-empty-rows rows-at reader (__NOTXTN), same-rows memo in readRowsAt (__NORAM; callers get a copy), date-time jump points (wasm/jump.c modes 1/2, count top 2 bits = mode, running value + step per entry; FORMAT3-PARTS.md kind 6), trials off by default __PCACHE3 / __PREP / __PREPL (memory beyond the owner's "Keep pieces only": needs an owner card).
- Codex review asks: check jump.c vread acc path for pages with exceptions at index 0/1, and readRowsAt memo invalidation when the caller mutates the rows array (it compares a copy).
