# Codex handoff: LFCP format 3 (lfc-pack 2.0), row view and scattered rows (2026-12-18 evening)

Requested by the owner. Read this before touching `modules/lfc-pack`. Branch: `claude/lfcp-format3-202612112016`. The older running log is `CODEX-2026.12.11-lfcp-format3-build.md` in this folder.

## Rules (keep)
- Never write the owner's real name anywhere (commits by JNFoo `45110762+JNFoo@users.noreply.github.com`, message ends with "Requested by the owner." and only a `Co-Authored-By` trailer; no model names). No device names in public text.
- Speed is measured only in the three pinned browsers, one at a time, versions printed: Firefox 158, ungoogled Chromium 156.0.8078.79-1, WebKitGTK 2.54.5 (cloud runs are "no DMA-BUF"). Browsers come from the private knowledge-base `browsers` branch (`install.sh`). Never report Node speed numbers; Node is pass/fail only.
- Any slowdown over about 5% on any step, any new setting, any file-format change or any memory beyond what the owner approved needs the owner's card before it becomes a default. Call a loss noise only after a same-versus-same check (an identical copy as an extra arm).
- Every result gets a chart: us against Arrow (apache-arrow 21.2.0) plus before and after.
- Nothing shipped may contain characters above U+00FF.

## Pushed (branch head 0fff920 at 8:17 PM Eastern)
- 02a876c..4f371d6 (part 5 four changes), bc48cba, 9f53fba, 009de1b, 4604264 (text with empty rows read at the asked rows, same-rows memo, date-time jump points: `wasm/jump.c` modes 1/2, count's top 2 bits = mode, FORMAT3-PARTS.md kind 6), 547cf62, c09b28f, 0fff920 (preparing pieces and link numbers ahead after open, on by default; owner card "Prepare pieces and links ahead").
- Tester page on main: `testers/lfcp-format3-scattered-tester.html` (tester version 2026.12.18.2012, PR 1090), lfc-pack copy in `testers/lfcp-format3/`.

## Pushed 9:20 PM (head 450fde6, owner card "Push, row view off until fixed"): row view OFF by default (`__ROWVIEW = 1` turns it on)
- 5a442a3 row view (owner card "Build the row view", in place of preparing ahead): `rowViewStart` in `preSplit` posts low-priority helper jobs `{rv: file copy, names}`; `rowViewBuild` reads each column whole and returns flat lists (numbers Float64Array; text = distinct words once + 8/16/32-bit codes, or bytes + starts + empty mask when most values differ). Kept in the piece-cache map kind `'v'`; `readRowsAt0` answers from it (`rowViewAt`). Off: `__NOROWVIEW` or `__ROWVIEW = 0` (falls back to preparing ahead).
- cccc26a numbers narrow (`rvNarrow`): whole numbers in 8/16/32 bits, decimals up to 4 places as Int32 with a scale, exact round trip per value, -0 kept wide. Trial knobs off: `__RVN` (helpers), `__RVD` (delay ms), `__RVWIDE`.
- 33f377f `__RVJ`: the view in small jobs (3 per helper by default; `__RVJ = -1` = one big job per helper) so a Save drops the queued rest.

## Measured (cloud 4 cores; tables grants 60k x 116, SEC, online store, taxi)
- Row view trial t-p6rv2: first scattered read (60 rows, every column, 0.6 s after open) 0.2-2.4 ms vs Arrow open+read 1.0-6.4 ms, 12 of 12 cells. Ready 0.02-0.24 s after open.
- Memory held (Node count of the view lists): grants 26.7 MB, SEC 8.4, store 2.2, taxi 47.5 vs Arrow 52.3 / 16.1 / 4.7 / 86.8.
- OPEN MISS (t-p6rvc1): steps started at once after open while the view builds: Firefox Save +5-17%, grants filter 1-2 -> 2-3 ms, first page 1.5 -> 2.2-2.8 ms; Chromium SEC sort +27%, filter +10-40%. Fix in test: small jobs (`__RVJ`), later start (`__RVD=250`); run t-p6rvk1.
- Owner device runs of tester 2012 (preparing ahead, not the row view): first read faster 1.4-2.9x on phone and laptop; still behind Arrow on SEC and SBA awards; filter right after open slower on phone and laptop Chrome.

## Owner direction tonight
- "Tune to be just slightly faster than Arrow on read" and spend the rest on memory (efficiency) to stay ahead of Arrow. Plan: step 1 narrow numbers (done); step 2 squeeze big columns in small pages (memory-compression fast-read pages for numbers, small word blocks for mostly-distinct text such as taxi's two date-like text columns, 31 MB), stop while the read is still a bit ahead of Arrow. Workbench can also keep a view only for tables on screen.

## How to run
- Site: copy `tools`-style pages (rv6.html, cost8.html, pre6.html in the private build folder) next to a fresh `lfc-pack.js` build (`sh modules/lfc-pack/build-pinned.sh`), data `.cols` files; serve cross-origin isolated (run.cjs) and open `cost8.html?ds=grants&v=<build>&jobs=scat,first,sort,filter,save&arms=off:__ROWVIEW=0.__PREP=0.__PREPL=0.__PCACHE3=0,rv:` in each browser one at a time.
- Node pass/fail: `node modules/lfc-pack/test/run.js` (111 checks) plus a row view equality check (rowViewBuild + rowViewAt vs readRowsAt on 4 tables; 918 reads equal).

## Next
1. Pick the at-open fix from t-p6rvk1 (cost under 5% on Save, first page, sort, filter), commit, owner push card.
2. Tester version 3 with a row view column (built locally; live tables per round, "table N of 3", time left overall), cloud check in 3 browsers, merge card, owner device runs.
3. Step 2 memory squeeze, measured against Arrow (read and memory), card if memory or speed trade changes.

## Update 9:30 PM Detroit, Dec 18
- Owner tapped "Turn on, one big job per helper" (9:25 PM). Pushed 898e12a: row view ON by default (`__ROWVIEW = 0` or `__NOROWVIEW` turns it off); one job per helper is the default (`__RVJ > 0` = small-jobs trial).
- Run t-p6rvk1 (grants, 1 load per browser, middle of 4 rounds, arms off / rv1big / rvsmall / rvd250): scattered rows 60-65 -> 2.8-5.9 ms (Arrow 5.4-6.4 from t-p6pre2). Firefox and WebKitGTK: every step level or faster.
- OPEN: Chromium has two loads in the log. Load 2: filter right after open 1.10 -> 1.82 ms (+65%); load 1 level. Recheck t-p6rvk2 (3 loads, filter + first page, off / rv1big / off2 same-vs-same). If it holds, owner card: keep on or turn off.
- Chart: build/charts/format3-row-view-on-t-p6rvk1.png (subtitle "no step >5% slower" is wrong for Chromium filter until the recheck).

## Update 9:55 PM Detroit, Dec 18
- Chromium filter +65% (t-p6rvk1 load 2) did not hold over 3 loads (t-p6rvk2). Chromium first page right after open swung +32% (t-p6rvk2) to level (t-p6rvf1): unsettled, watch on devices. Owner tapped "Keep on, try one fix"; shared-copy fix made scattered rows slower and was dropped.
- Tester 2026.12.18.2139 live (JS-modules PR 1091): columns now / ahead / rowview. Owner desktop Firefox 162 (8 threads): row view first read beats Arrow on SEC 0.70 vs 3.14, online retail 0.60 vs 2.96, SBA 6.14 vs 10.7 ms. Watch: SEC sort right after open 2.38 vs 2.06, SBA sort +5%.
- Pushed 115cca7 (owner tap): row view holds date-time text as 32-bit seconds (+ one shared tail such as .000000), only when every value writes back the same; `__NORVW` keeps text. Taxi view 47.5 -> 20.5 MB (Arrow 86.8); taxi scattered reads level or faster (t-p6rvw1). Chart build/charts/format3-taxi-row-view-memory-t-p6rvw1.png.
- Next ideas for memory: grants text kind 't' columns (permalink 4.1 MB: shared prefix), many one-value dict columns (store as constant).

## Update 11:40 PM Detroit, Dec 18
- Owner phone run (Android Chrome 159, 7 threads, tester 2139): row view first read beats Arrow 3/3 (SEC 1.67 vs 2.72, online retail 1.86 vs 3.97, SBA 4.45 vs 8.23 ms). LOSS: filter right after open slower on all 3 (SEC 15.7 vs 11.0, retail 8.30 vs 5.94, SBA 1.44 vs 0.54 ms); SBA first page 3.84 vs 2.84. Not reproduced in the cloud. Filter (matchRows) runs on the page thread; lead: 3 helpers building at once crowd the phone's fast cores.
- Tester 2026.12.18.2332 (PR 1092, merge card open): `?arms=name:K=V.K=V,...` (3 arms) sets the columns from the link. Phone link to send: `?arms=off:__ROWVIEW=0.__PREP=0.__PREPL=0.__PCACHE3=0,rv3:__ROWVIEW=1,rv1:__RVN=1`. If rv1 fixes filter, make helpers for the build = 1 on small devices (or always) and re-check scattered reads.
- Machine restarts wipe /dev/shm: rebuild data with build/tools/su5.sh; tester site = npm mirror (esbuild bundles in /tmp/tsm -> /dev/shm/tsite/npm/<pkg>@<v>/+esm), testers/ from repo, run.cjs from f3site with +esm MIME patch.

## Update 10:32 AM Detroit, Dec 19
- Phone run 2 (tester 2332, arms off / rv3 / rv1): one helper does NOT fix the SEC filter (17.6 vs 6.52 off).
- Tried idle start (requestIdleCallback before the build, local 52e3177, branch dropped/idle-start, not pushed). Three phone runs (tester 2026.12.19.0951): no better than starting at once. Owner tapped "Keep as is, drop idle start" (10:31 AM).
- Phone watch items right after open (middle of 3 runs, off vs pushed): SEC sort 1.68 vs 3.68 ms, retail filter 5.06 vs 10.0, SBA first page 2.01 vs 3.23. Phone swings about 2x run to run. First reads 10-20x faster, beat Arrow every run. Summary: build/owner-runs/phone-tester-0951-idle-start-3runs.md.
- Tester supports `?arms=name:K=V.K=V,...` (3 arms), `jobs=`, `rounds=`.

## Update Dec 21 (Detroit)
- CORRECTION to t-p6rvw1 and its chart: `__NORVW` was set on the page but the build runs in the helpers, so both arms ran the same code. Its before/after speeds are not a comparison. Page-side switches (`__ROWVIEW`, `__RVN`, `__RVJ`, `__RVD`) were not affected. The build job now carries the helper-side switches (`sw`), and cost8.html reports each arm's `views` (kinds, bytes, ready ms): check that the arms differ before reading speeds.
- REGRESSION in pushed 115cca7: the taxi row view was ready 652/975/750 ms after open (Chromium/Firefox/WebKitGTK), later than a read at 0.6 s, so that read fell back to the pieces: 13-19 ms (t-p6rvw3p). Text form: ready 314-536 ms, read 0.8-3.3 ms.
- Fix: rvWhen reads the digits in place with range checks (no Date per value, no slices), and rvWhenLike skips the distinct-word count. Ready 166-241 ms, read 0.7-1.3 ms (t-p6rvw3).
- Grants memory: shared start held once (rvPrefix), starts as one 32-bit start per 32 rows + byte lengths (rvShort), one-value columns (kind 'c'), up to 15 words at two rows per byte (`h`). 26.7 -> 18.9 MB (Arrow 52.3), SEC 8.4 -> 8.1, taxi 20.5 -> 20.3, store 2.2. `__NORVC` = old form. Every value of 4 tables + 22 edge columns equal (/tmp/f3w/s/rvmb.cjs, rvedge.cjs; copies in build/tools/p6). Timing t-p6rvc3 / t-p6rvc3s.
- Middle of 2 loads x 5 rounds, old layout -> new: grants scattered read 2.60 -> 2.40 (Chromium), 3.69 -> 3.28 (Firefox), 3.80 -> 3.04 ms (WebKitGTK). Right after open: first page 1.33 -> 1.37, 2.09 -> 2.16, 2.27 -> 2.37; filter 1.31 -> 1.17, 2.14 -> 1.39, WebKitGTK 1.56 -> 2.20 (row view off: 2.12; watch). Save (1 load, 3 rounds) 3534 -> 3174, 3241 -> 3240, 3210 -> 3277 ms.
- Chart: build/charts/format3-row-view-taxi-fix-grants-memory-2026.12.21.png (replaces format3-taxi-row-view-memory-t-p6rvw1.png). Pushing waits on the owner's card.
- Owner tapped "Push both" (3:12 PM); pushed 1ab45e8.
- WebKitGTK grants filter, same-against-same (t-p6flt1, 3 loads x 9 rounds): old layout 2.20 and 2.04, new 2.12 and 2.32 ms. The 1.56 vs 2.20 gap did not repeat; copies of one layout differ 7-9%, so a gap near 5% cannot be ruled out.
- Arrow in the same page (rv7.html / rv7.sh, t-p6arr1, 2 loads x 7 rounds): open + read wins 12 of 12 (build time of the row view, 0.2-0.4 s after open, not counted). Read only, both opened 0.6 s earlier: ahead in 10 of 12, behind on grants in Chromium 3.02 vs 2.92 and WebKitGTK 3.27 vs 3.16 ms. EARLIER charts set our read alone against Arrow open + read, which flatters us: use rv7 from now on. Lead: grants has 116 columns, so per-column call cost counts.

## Update 3:42 PM Detroit, Dec 21
- BUG in pushed 898e12a..1ab45e8: a column named like an inherited JavaScript name (constructor, toString, valueOf) threw on a scattered read until its row view arrived (view lists were plain objects). Fixed with Object.create(null); browser check tools/p5/rvnames.html (4 throws before, 0 after, Chromium).
- Faster view read: readRowsAt looks at the row view first (no copy of the asked rows, no memo; the view is kept on the open handle), and columns of up to 15 words make each word once. `__NORVF` = old read.
- Same-page race with Arrow (rv7.html, t-p6arr2 all tables, t-p6arr3 grants after the last change): read only ahead of Arrow in 12 of 12. A first try that made all words up front was 11% slower than the pushed read on Firefox grants; making them when asked fixed it.
- The changelog claim "2.5 to 9 times faster than Arrow" compared our read alone with Arrow open + read; reworded.

## 5:53 PM Dec 21: branch head f2d6299 pushed (owner card "Push both", 5:39 PM)
- Everything above marked as waiting on a push card is pushed: the taxi fix, the grants memory cut, the faster view read and the inherited column name fix.
- Device tester 2026.12.21.1740 (JS-modules PR 1095, merge card posted): Arrow now opens a fresh copy, waits 0.6 s and only the read is timed, as for lfc-pack. Arrow open + read is its own line. Owner device numbers from testers before this one compare our read alone with Arrow open + read, so they flatter lfc-pack: do not quote them as wins.
- Cloud check t-p6dt1 on the three held-out tables (one page load, 5 rounds): row view first and later reads faster than Arrow in all 18 cases; closest is WebKitGTK SEC first read, 0.70 vs 0.72 ms (level). A one-round look had Arrow ahead on 7 of the 18 reads, so do not judge from one round. Chart: build/charts/format3-tester-fair-arrow-t-p6dt1.png.
- Cloud copy of the tester site: build/tools/p6/tsite.sh.
- Open: owner device runs on the new tester; phone steps right after open (above); peak memory while the row view is built (never measured).

## 7:24 PM Detroit (Mon Dec 21): owner laptop run and the fresh page test
- Tester 2026.12.21.1740 on the owner's laptop (Firefox 163, 16 threads, quick run, 3 rounds): 3 reads won, 3 lost against Arrow. Lost: SEC first 1.02 vs 0.66 and later 0.50 vs 0.38 ms, online retail later 0.42 vs 0.36. Right after open, row view on against off: SEC filter 8.46 vs 6.94, SBA filter 1.54 vs 0.54, online retail Save +8% (3 rounds; recheck).
- That tester ran Arrow's reader about twice as often as the row view reader, so Arrow had more practice. Likely cause of the losses on reads under 1 ms, not proven on the laptop.
- Fresh page test (build/tools/p6/cold.sh, cold.html, cf.html; files from mkf.mjs): one side per new page. t-p6cold1/2, 5 loads: very first read beats Arrow 9 of 9 (16-70%). Reads 7-12 on SEC are only level or behind: 0.43 vs 0.40, 0.38 vs 0.38, 0.56 vs 0.52 ms.
- Dropped (no dependable gain): a practice read when the row view arrives, and text made from a reused list (t-p6cold2/dropped-practice-text.patch).
- Tester 2026.12.21.1900 (JS-modules PR open) has the fresh page test and no extra Arrow practice. Cloud t-p6dt2: very first read 9 of 9; reads 7-12 behind on WebKitGTK SEC (0.56 vs 0.46 ms) and level on Chromium SEC (0.35 vs 0.36). The test frame must be in view: WebKitGTK slows timers in hidden frames.

## 7:50 PM Detroit (Mon Dec 21): laptop run on tester 2026.12.21.1900 (PR 1097, live) and kept words
- Laptop, Firefox 163, fresh page: ahead of Arrow in 5 of 6; SEC reads 7-12 behind, 0.50 vs 0.46 ms. Filter right after open, row view on against off, slower in both laptop runs (SEC 6.74 -> 7.70, SBA 0.28 -> 0.86 ms): open.
- Cause of the SEC loss (tools/p6/col.html, time per column): word list columns made the same text again on every read (15-39 us a column against about 9 for Arrow, which keeps words it has made). Fix: `c.wm`, a Map of at most 512 made words per column (`RVW_MAX`; `__NORVM` = off). At most 0.42 MB on SEC, 0.15 online retail, 1.08 SBA, held with the row view.
- t-p6memo3 (final build, 5 loads a side): first read and reads 7-12 ahead of Arrow in all 18, closest WebKitGTK SEC reads 7-12, 0.42 vs 0.44 (level). Reads 7-12 against before: 6-39% faster in 8 of 9, Chromium online retail 0.27 -> 0.28.
- COST, Firefox SBA (25 loads pooled): first read 2.82 -> 3.18 ms (+13%), second 1.86 -> 2.06; from the third read on 20-28% faster. Same-against-same first read 2.70 vs 2.78.
- 2048 words read no faster than 512.

## 8:07 PM Detroit (Mon Dec 21): pushed e6b510a, filter recheck, next tester
- Owner tapped "Push it"; e6b510a pushed 7:52 PM.
- Filter right after open, row view on against off (tools/p6/flt.html, t-p6flt2): level in Chromium and Firefox (13-25 rounds). WebKitGTK SEC is unsettled: 9.50 vs 7.92/8.06 ms in one page load (25 rounds), 9.98 vs 9.84 in the next. Starting the row view 50 ms later (`__RVD`) gave 9.62: no fix.
- Testers up to 2026.12.21.1900 ran the SBA filter on a column with no matching rows: ignore those SBA filter numbers.
- Tester 2026.12.21.1955 (JS-modules PR, merge card posted): build e6b510a, filter on a column with values, 9 filter times a side. Cloud t-p6dt3: fresh page reads ahead of Arrow in all 18 (closest WebKitGTK SEC reads 7-12, 0.34 vs 0.36 ms).

## 8:50 PM Detroit (Mon Dec 21): laptop run on tester 2026.12.21.1955 (PR 1101, live)
- Firefox 163, 16 threads, build e6b510a: ahead of Arrow in all 12 reads. Fresh page: SEC 0.70 vs 1.04 and 0.26 vs 0.38 (reads 7-12), online retail 0.46 vs 1.00 and 0.28 vs 0.38, SBA 2.62 vs 3.92 and 1.46 vs 2.98 ms.
- Filter right after open, row view off / on: 3.62/3.66, 1.64/1.72, 1.14/1.20 ms (9 times a side). Save level.
- The laptop ran about twice as fast as in the 7:32 PM run (SEC Save 503 vs 1141 ms): do not compare the two runs with each other.
- Owed: phone and desktop runs on this tester.

## 9:26 PM Detroit (Mon Dec 21): four tables 2.0 was never tried on (owner: "test against unfamiliar data sets")
- Airports (OurAirports, 86,585 x 19), wine reviews (tidytuesday winemag, 129,971 x 14), daily weather (NOAA GHCN 2025, first 200,000 rows x 8), exoplanets (NASA archive ps table, 10,000 x 356). Files from tools/p6/mkuf.mjs; 8.6 million values read back, 0 wrong. Held out: measure, do not tune to them.
- Scattered reads once the row view is ready (t-p6uf1): ahead of Arrow in 24 of 24. LOSSES: open + 60 scattered rows at once 17-186 ms vs Arrow 3-32 (all 12); row view ready 0.7-0.9 s after open on wine; Save 1.7-15x Arrow's time (Arrow writes uncompressed; our files are 4.5-21x smaller).
- Memory, file + row view against Arrow's file: 11.9 vs 14.1 MB airports, 53.3 vs 46.6 wine (LOSS), 3.4 vs 8.6 weather, 29.1 vs 35.2 exoplanets. "Under half of Arrow" holds only for the older test tables and weather.
- First page at once (t-p6uf2): ahead in 9 of 12; exoplanets 60-106 vs 9-15 ms. Cause: the first-rows part was only written from 16,384 rows. Now also from 1,024 rows with 500,000 cells (`headFits`, `__NOHEADW` = off): 97-101 -> 6.1-8.9 ms, Arrow 14-16 (t-p6wide1); file +2.1%; Save within the same-against-same spread. Python and Go read the new file the same.

## 9:56 PM Detroit (Mon Dec 21): pushed af716f9; the row view is built from stored bytes
- Owner tapped "Push it" (first rows for short, wide tables), pushed 9:50 PM.
- `rvPlain`: plain text of 40 bytes or more a value goes from its stored lengths and bytes to the row view with no strings made. `rvWords`: word list columns hand over their words and codes. `__NORVB` = off. Built on UFO reports (tidytuesday, tuning allowed), checked on 8 tables: every value equal, same memory (exoplanets +0.15%).
- Ready after open, ms, old -> new (Chromium / Firefox / WebKitGTK, 5 rounds, tools/p6/rdy.html): UFO 157->71 / 151->69 / 107->67, wine 1067->432 / 804->407 / 700->453, weather 49->30 / 63->35 / 40->32, SEC 89->63 / 82->39 / 88->88, online retail 21->13 / 30->17 / 31->17, exoplanets 380->302 / 345->323 / 336->321, SBA 124->120 / 183->131 / 136->127, airports level (rechecked).
- Open + scattered read at once stays a loss: most of its time is unsqueezing whole pieces. Smaller frames were measured on Dec 17-18 and cost file size.
- Reads once ready, old build way against new (t-p6rvb1, 3 browsers, UFO / wine / exoplanets): all 18 new cells beat Arrow by 16% to 67%. Firefox wine reads 7 to 12 rechecked with two copies of each side (t-p6rvb2, 9 loads): 0.40/0.42 old, 0.44/0.44 new, Arrow 0.68.
- Tester 2026.12.21.2157 (PR 1102, build edbf395): new tables airports, weather, exoplanets ("New tables"; "All tables" = six), plus an at-once scattered read against Arrow. Wine is left out: its public license was not checked. Cloud check one table at a time: tools/p6/tone.sh BROWSER SET ROUNDS.
- Exoplanets Save with the page's settings takes 4.6 to 6 s in the cloud: next lead.

## 11:54 PM Detroit (Mon Dec 21): tester 2157 live, first phone run, two corrections
- dd2bf34 pushed and PR 1102 merged on the owner's tap (11:44 PM). Owner phone run: 12 of 12 scattered reads ahead of Arrow (24% to 61%); at once after open 6 to 12 times Arrow (loss); airports first page right after open 1.42 vs 0.73 ms and weather Save 283 vs 244 with the row view (3 rounds, unproven). Laptop and desktop runs owed.
- Correction 1: "Save about 5 s on exoplanets" and the earlier unfamiliar-table Save races timed `pairs: true`, the smallest-file idle repack. Ordinary Save, exoplanets (sv.html, 3 helpers), Chromium / Firefox / WebKitGTK: 848 / 832 / 1045 ms, Arrow uncompressed 525 / 365 / 360, repack 5921 / 5341 / 6068. The tester's Save step should time the ordinary Save in its next version.
- Correction 2: Firefox wine reads after the quicker row view. The 4-load figures (+22% first, +15% later) had different rest times: the new build is ready sooner, so its page was younger. With the first read 1.5 s after opening for both (20 loads a side): later reads 0.40 / 0.40 ms, first read 1.12 -> 1.22; two copies of the old build differ by 1.02 / 1.14.
- Owner desktop run on tester 2157 (Chrome 159, 8 threads): 11 of 12 scattered reads ahead of Arrow (23% to 62%), exoplanets second read level (11.7 vs 11.5 ms, a miss); at once after open 6 to 18 times Arrow (loss). Laptop run owed.

## 12:33 AM Detroit (Tue Dec 22): scattered read the moment a file opens (biggest gap left)
- Owner laptop run on tester 2157 (Firefox 163): 11 of 12 reads ahead of Arrow, loss airports later read 0.54 vs 0.32 ms. Three devices: 34 wins, 1 level, 1 loss. At once after open loses 2.9x to 18x everywhere.
- Where the time goes: long text = unsqueezing whole pieces; wide tables (Covid by country, exoplanets) = JavaScript that follows links and decodes whole number columns.
- DROPPED, sharing group numbers between columns linked to one source: no gain. DROPPED, helpers answer the asked rows (build/dropped-helper-rows.patch, `readRowsAtAll`): exoplanets 16% to 28% faster, others level or slower (total helper work grows, cold code). Priced, small squeezed blocks on UFO: 16 KB with a shared sample +13.5% file and still 38% opened; 32 KB +11%, 51% opened; 512 KB +3.5%, all opened.
- TRIAL "quick open" (tools/p6/lpraw.js, mkraw.cjs, quick.html): pieces stored unsqueezed, `links: false`, and unsqueezed pieces not summed on a scattered read. Values equal. Open + read, Chromium / Firefox / WebKitGTK, ms, now -> quick (Arrow): UFO 37.6->7.6 (2.8) / 46.9->6.2 (3.6) / 36.4->6.8 (5.9); Covid 29.4->10.7 (3.1) / 31.4->12.7 (3.1) / 34.9->15.5 (3.8); airports 33->12.9 (2.9) / 43->13.7 (8.7) / 33.6->11.3 (8.3); exoplanets 134->48 (16.4) / 117->42 (15.6) / 114->54 (18). Counting the read from browser storage (OPFS; not in WebKitGTK here) it beats Arrow in 5 of 8, 2 level, 1 loss (exoplanets Chromium 69.5 vs 58.8). MB now -> quick (Arrow): 3.2->9.2 (12.9), 0.64->1.11 (31), 2.7->6.7 (14.1), 2.9->12.7 (35.2).
- To finish it: a real Save option, the damage check moved to the row view build (never dropped), plain word lists instead of shared-start ones, text lengths that can be jumped into. It is a new setting: wait for the owner's card.

## 1:41 AM Detroit (Tue Dec 22): quickOpen built (owner tapped "Build it as an option", 1:26 AM)
- `tables.pack(cols, { quickOpen: true })` (also packParallel, packTables): level 0 = pieces stored as they are, no links or templates, plain word lists, jump tables kept. No layout change: Python and Go read it. `open()` sees such a file by its pieces (none squeezed, over 64 KB) and moves the damage check of pieces read by a scattered read to 4 ms tasks right after it; `_core.checked(h)` = promise, a damaged file makes every later scattered read throw. 20 of 20 damaged files caught.
- Open + read at once, ms, Chromium / Firefox / WebKitGTK, normal -> quickOpen (Arrow): UFO 35.3->5.9 (2.0) / 42->5.4 (3.0) / 37.5->6.4 (4.6); Covid 28->8.7 (2.8) / 26.7->9.4 (3.5) / 32.3->9.6 (4.0); airports 35->9.0 (2.1) / 36.8->17.7 (6.2) / 34.3->10.6 (5.1); exoplanets 107->39.7 (15.5) / 124->37.9 (16.9) / 104->38.5 (15.4). With the read from storage: 5 of 8 ahead of Arrow, airports Chromium level (+2%), UFO +6% and exoplanets +15% in Chromium behind.
- Files against the smallest-file Save: UFO 3.1x, Covid 1.8x, airports 2.5x, exoplanets 5.2x, weather 5.2x, SBA 5.8x; 1.3 to 27 times smaller than Arrow. Shared-start word lists would make exoplanets 4.4x but read 25% slower: not taken.
- Tester 2026.12.22.0132: quick open file in the at-once read and Save rows, ordinary Save against Arrow (tableFromArrays + tableToIPC). Cloud: ordinary Save beats Arrow on airports (Firefox 122-146 vs 525 ms) and weather (WebKitGTK 54-71 vs 166), loses on exoplanets (Chromium 859-1006 vs 480, WebKitGTK 959-1003 vs 258). Watch: exoplanets row view needs 0.63 s in Chromium, so its first read at 0.6 s was 19.0 vs 9.0 ms.

## 1:20 PM Detroit (Tue Dec 22): ordinary Save on tables with many columns
- Cause (tools/p6/svt.html, exoplanets, Chromium): 616 ms, 280 without links, Arrow 366. The link search ran on the page's thread after every column was packed: sample groups 57 ms, 90,000 pair comparisons 112 ms, 202 full checks 147 ms, renumbering 32 ms.
- Fix (core.js `linkAhead`, `bestSource`, `sampleBreaks`, `linkTab` + `linkEnc`): the search runs in 4 ms tasks while the helpers pack, lookup tables are packed on the helpers, and sources are tried cheapest first until none can win. finish() still makes every choice and takes an answer made ahead only for the same question, so files are byte for byte the same (all races below checked it). Tables of 8+ columns; `__NOLKA` = off. With 64+ columns repeating text is handed out before numbers.
- Races (tools/p6/svab.html, by turns in one page, before -> now (Arrow), Chromium / Firefox / WebKitGTK, ms): exoplanets 686->461 (386) / 619->480 (252) / 678->454 (227); Covid 67 columns 182->113 (38) / 163->99 (45) / 144->91 (39); Covid 400,000 rows x 24 273->210 (109) / 287->205 (138) / 252->173 (104). Airports, weather, UFO: level (an airports Chromium gain is noise: the same build twice differs by 25%). Very first Save, exoplanets: 847->685 / 670->472 / 1025->987 (WebKitGTK swings 808 to 999).
- DROPPED: trying number layouts on a slice first (costs as much as it saves, files grow). Skipping memory-compression where under 1/16 of the rows have a value is never wrong on 4 tables but saves only about 3%.
- Still behind uncompressed Arrow on wide tables. Next idea, changes file bytes: do not pack a column on its own when the sample already says it follows another one (about half the wide-table packing is thrown away). Raw numbers: build/save-link-search-ahead-2026.12.22.txt.

## 1:21 PM Detroit (Tue Dec 22): state for whoever continues
- Pushed head b1438c7; the wide-table Save (30815e2) waits for the owner's card. Tester 2026.12.22.0132 is live; owner phone run read, laptop and desktop owed.
- Phone, tester 0132 (Chrome 159): 12 of 12 scattered reads ahead of Arrow once the row view is ready. At once after open, ordinary / quickOpen / Arrow, ms: airports 38.4 / 17.6 / 2.4, weather 18.3 / 2.6 / 2.3, exoplanets 105 / 32.6 / 11.4. Ordinary Save against Arrow: 115 vs 736, 61 vs 177, 654 vs 509 (loss; build before 30815e2).
- Open losses against Arrow: Save on tables with many columns, and the scattered read at the moment of opening.
- Held out, measure only: airports, wine, weather, exoplanets, SEC, online retail, SBA, owner uploads. Tune on UFO, Covid by country, grants, taxi.

## 2:21 PM Detroit (Tue Dec 22): part 7, quick Save for 64+ columns and scattered reads at opening
- Save (4dc07f6): with 64+ columns, ordinary Save writes numbers the plain way (running differences for whole numbers, else doubles), sends them to the helpers in batches and leaves links to the idle repack, whose file is byte for byte the same as before. ms, before -> now (Arrow), Chromium / Firefox / WebKitGTK: exoplanets 579->224 (468) / 581->245 (320) / 632->265 (285), ahead in all three; Covid 268 columns 168->75 (43) / 167->64 (55) / 176->78 (52); Covid 67 columns 124->61 (36) / 107->64 (45) / 120->56 (42), both losses. File until the repack: 1.5 to 1.7 times bigger. Off: `__NOMANY`, `__NOBATCH`, `__NOCHEAP`.
- Readers (4dc07f6): scattered reads of doubles with empty rows no longer build the column (`__NOF64N`); whole columns fill empty rows eight at a time.
- Shared buffer (d0cd438): `pieceOnce` unsqueezes a plain column's pieces into one reused 1 MB buffer while the row view is on its way (`h._soon`); a second read of a piece keeps it. A reader using it must not hold on to a piece (word-list codes are kept, so they still go through `dictPiece`). Off: `__NOONCE`.
- Scattered rows at opening, ms, today -> new file and reader (Arrow), 22 runs, 2 loads: exoplanets 107->48 (12.6) / 99->49 (10.5) / 112->68 (13.8); Covid 268 columns 19.8->15.1 (7.2) / 19.1->14.6 (7.5) / 20.1->16.6 (6.9); Covid 67 columns 25.8->13.6 (2.3) / 20.8->11.1 (1.9) / 23.4->15.7 (2.8). Still 2 to 6 times Arrow.
- What is left at opening: about two thirds of the time was zstd plus copying (Chromium, tools/p7/pa.html). zstd alone, all pieces: Covid 268 columns 5.9 ms, 67 columns 6.1, exoplanets 28. So Covid 67 columns cannot reach Arrow (2.3) while its pieces are squeezed; `quickOpen` files are the way there.
- DROPPED: zstd built -O3, with wasm SIMD, with a kept decoder, with short sequences or single-symbol Huffman: level in Chromium and Firefox, SIMD builds 30% to 60% slower in WebKitGTK (tools/p7/zb.html). Saving the plain layout first only under 1 KB: level. Middle version (numbers 4 KB, links 8 KB): still loses to Arrow on exoplanets. Page packing columns itself: level.
- Checked: 10 of 10 test files; 9.6 million values from the new Save; two scattered reads in a row on 10 files plus 120 damaged files per browser, all caught (tools/p7/vc.html); Python and Go read the same values from old and new files.
- Load order matters: the first-loaded copy of lfc-pack is up to 16% faster in WebKitGTK (same build twice). Run both orders (tools/p7/rc.html, ab.html).

## 3:43 PM Detroit (Tue Dec 22): Save right after opening
- Cause: the row view was one big job per helper, and a Save's jobs waited behind it. Save at once after open, ms, before -> now, Chromium / Firefox / WebKitGTK: airports 200->160 / 292->216 / 205->146; exoplanets 458->277 / 508->385 / 220->227; Covid 67 columns 82->65 / 114->91 / 64->55. With the view off: 132 / 154 / 138, 231 / 263 / 216, 55 / 71 / 57.
- Fix (1a040f5, `rowViewStart`): six small jobs in a row per helper; one pushed aside by a Save is sent again. `__RVJ = -1` = the old big job. Owner tapped it on 12.22 (changes the 12.18 choice). Cost: view ready 0 to 30 ms later (airports 106->122, exoplanets 220->249, UFO 51->70 in Chromium), and up to 170 ms later after a Save (exoplanets Firefox 508->681). First page and filter at once: level. Three jobs per helper: Save gains less.
- Pages: build/tools/p7 st.html, rdy.html, so.html.

## 4:52 PM Detroit (Tue Dec 22): scattered text reads in quick open files
- 3216e84, `textSpans(lb, w, m)`: the plain-text readers in `readRowsAt0` find the start and end bytes of the asked rows in one pass over the lengths, with no list for the rows in between. File bytes do not change.
- quickOpen files at opening, ms, before -> now (Arrow), Chromium / Firefox / WebKitGTK, 22 runs, no wrong value: UFO 4.6->2.3 (2.0) / 4.8->2.8 (2.7) / 5.4->2.9 (3.5); airports 8.8->4.9 (2.0) / 9.2->6.5 (2.6) / 9.2->6.8 (3.5); exoplanets 20.6->21.2 (14.2) / 26.5->23.2 (12.9) / 23.1->24.5 (12.1; +6%, within the spread between runs).
- Checked: 10 of 10 test files; the extra value check (tools/p7/vc10.html) ran in Chromium only.
- Owner laptop, tester 2026.12.22.1543 (before this change): ordinary Save beats Arrow 6 of 6 (Firefox 163 and Chrome 159; Chrome run assumed to be the laptop, 16 threads); reads once the row view is ready 23 of 24; reads at opening 1 of 18.
- Still behind Arrow at opening: squeezed files (unsqueezing), quick open airports and exoplanets.

## 5:39 PM Detroit (Tue Dec 22): quick open numbers read directly (column feature 23)
- Cause: in quickOpen files 60 to 75% of the scattered read at opening was memory-compression pages (each read sets up tables and decodes long stretches, even with jump points; closer jump points did not help).
- Fix (a52247c): `encFix`, `fixGet`, `fixAll`, encoding 23, layout in modules/lfc-pack/FORMAT3-PARTS.md. Writer: only `quickOpen: true`, whole numbers and decimals up to 9 places; others keep their layout. Off: `__NOFIX`. Go and Python read it.
- Scattered rows at opening, ms, before -> new (Arrow), Chromium / Firefox / WebKitGTK, 22 runs, 0 wrong values: Covid 67 columns 7.2->2.5 (3.2) / 7.6->2.7 (3.8) / 9.8->3.0 (4.0); Covid 268 columns 9.6->4.0 (8.2) / 10.3->4.7 (8.1) / 11.2->4.9 (7.9); exoplanets 26.1->11.8 (17.5) / 29.5->14.3 (16.3) / 29.2->14.5 (15.2, one load each way: level). Airports, 9 runs: 7.2->5.5 (3.6) / 6.8->6.2 (3.0) / 7.2->5.7 (4.8), still a loss (text). UFO: level.
- quick open Save: Covid 67 columns 131->87 (57) / 144->85 (68) / 113->79 (66); exoplanets 328->289 (482) / 347->252 (350) / 345->268 (333).
- Costs: quick open files 1.13->2.65 MB, 0.90->1.96, 15.2->16.9, airports 6.84->6.96 (Arrow 31, -, 35, 14). Row view ready 0 to 24 ms later. Filter up to 0.4 ms slower; first page 1.5 to 2 times faster.
- Checked: 11 of 11 test files (new test/v2/fixnum.test.js covers widths, empty rows, edits, damage); Go and Python bit for bit.

## First scattered read on a fresh page (ddac4b2, 6:31 PM Detroit (Tue Dec 22))
- Cause: jump.wasm was compiled inside the first read (3 to 14 ms), plus cold code.
- `jwLoad()` starts the compile in `init()`; while it is pending `jumpRead` returns false and the page is read whole. `fixRows()` reads one column of encoding 23 in one loop. `warm()` ends by packing a small quickOpen table and reading 60 scattered rows of it six times. Switches: `__NOJWL`, `__NOWARMR`.
- First read, before to after, ms (Chromium / Firefox / WebKitGTK, 8 fresh pages): Covid 67 columns 9.6 to 6.0 / 7.3 to 4.1 / 20.8 to 7.8; exoplanets 26.2 to 20.1 / 17.4 to 17.6 / 39.7 to 28.2; airports 17.2 to 12.4 / 12.9 to 9.0 / 35.2 to 12.4.
- Against Arrow given an equal practice read: 2 wins, 2 level, 5 losses. Against Arrow without practice it looked like 6 wins; use the equal race.
- Cost: warm() 19 to 125 ms longer; squeezed Covid in WebKitGTK reads 4 to 6 are 7 to 14% slower (about 19.4 to 21.3 ms), first read 81 to 57 ms. Accepted by the owner 6:24 PM 2026.12.22.

## Quick open: text starting points and odd numbers (6:55 PM Detroit (Tue Dec 22))
- `textPoints`/`textIx` in core.js: the jump part of a quickOpen file also holds, per text page or plain word list of 1,024+ values, the list and text place of every 64th value, with an Adler check. `textSpans` starts from the nearest one. Off: `__NOTXTIX`.
- Column feature 23 now keeps odd values apart (block flag 64, `fixXval`); a column that still does not fit is stored as plain doubles unless memory-compression saves over half (`encQuickNum`). Off: `__NOFIXODD`. Python (`_v2_fix`) and Go (`fixNumbers`) read it. Files written before this read the same.
- First read on a fresh page against Arrow given the same practice, 12 cells: 7 wins, 2 level, 3 losses (Covid Chromium 3.6 vs 2.6, airports Chromium 4.4 vs 3.1 and Firefox 4.4 vs 3.7 ms). Reads 4 to 6 ahead of Arrow in 12 of 12.
- Costs: files 0.5 to 3.7% bigger; filter on UFO 0.5 to 0.8 ms slower in Chromium and Firefox; row view ready up to 24 ms later; quick open Save level.
- Layout: FORMAT3-PARTS.md. Tests: test/v2/fixnum.test.js, test/v2/textpoints.test.js.

## First open and text columns with empty rows (7:26 PM Detroit (Tue Dec 22))
- The practice read in `warm()` opens its small file 10 times a turn, so the first real open is not cold. A text column with no values returns at once. Text columns with empty rows have filled-row counts every 1,024 rows in the jump part (entry `n`), read by `textIx` with shift 10.
- First read on a fresh page, 12 cells, against Arrow with the same practice: 8 wins, 3 level, 1 loss (airports Chromium 4.3 vs 3.7 ms). Before: airports 5.9 to 4.3 (Chromium), 5.9 to 3.9 (Firefox), 6.2 to 5.3 (WebKitGTK); Covid 3.2 to 2.8, 3.1 to 3.0, 4.4 to 3.9.
- No cost seen in warm(). Quick open Save of UFO read 10 to 13% slower in two browsers and faster in one, with the same file bytes and overlapping rounds.
- Tried and dropped: a longer practice read (600 rows), wide numbers in the practice table, `shortText` for text columns (slower in Firefox).
- The second read in WebKitGTK is slow inside `open` of the second copy; Arrow's second read slows too on UFO and airports. Cause not proven.

## Repeats after acf64e6 (7:38 PM Detroit (Tue Dec 22))
- Second read of the quick open exoplanets file, Firefox, ms, before and after acf64e6 in 5 races: 9.3/11.8, 11.6/13.8, 11.9/13.5, 11/12.8, 11.3/15.2. Real. Cause: the 10 practice opens a turn in `warm()` (1 open: 10.7). Firefox now does 1 open (`OPENS`); its first Covid read is then 3.5 instead of 3.0 ms, airports 3.9 instead of 4.1. WebKitGTK second read: level over 3 races.
- Quick open Save of UFO: level (Chromium 157/160 and 160/164, WebKitGTK 121/123 and 127/130; the old version against its own copy differed by 0 to 3 ms).
- Size estimate only (tools/p7/fsst.cjs): word codes packed by bits and text squeezed value by value with a table of short pieces would make quick open files 5.6 instead of 11.4 MB (UFO), 2.5 of 2.7 (Covid 67), 4.7 of 7.2 (airports), 9.2 of 17.0 (exoplanets). Ordinary just-saved files are 3.4, 0.9, 2.9 and 5.2 MB. Nothing built yet.

## Smaller quick open files (part 8, 12.22)
- Column feature 24: text (piece "SQT1", the FSST method) and word codes (piece "SQC1") squeezed value by value. Layout in FORMAT3-PARTS.md. Writer: `sqPiece`, `sqCodes`. Reader: `sqAt` (is it squeezed and few rows asked?), `sqSome` (chosen values), `pickCodes`, `unsq` (whole piece). Python `_v2_sq`, `_v2_sc`; Go `unsqueeze`, `unpackCodes`.
- MB, before / now / Arrow: UFO 11.45 / 6.07 / 14.7, exoplanets 17.0 / 10.27 / 35.2, airports 7.22 / 4.87 / 14.1, Covid 2.68 / 2.53 / 31.0.
- Starting points every 128 raw bytes, chosen on UFO only. 64, 256 and 512 read within half a millisecond (WebKitGTK: within one).
- squeeze.c works on three parts of a stretch at once (each step waits on the one before it, so one part at a time leaves the processor idle): 35 to 40% quicker on UFO's summary column, same bytes. Four parts were no quicker; a smaller hash slot and a shorter training were no better.
- `packParallel` gives text jobs a cost by their letters. A flat cost put a second text column behind the longest one while other helpers sat idle. UFO ordinary Save 214 / 205 / 231 to 175 / 154 / 168 ms (Chromium / Firefox / WebKitGTK), same file. Eight other tables level against copies of themselves. `__FLATCOST` turns it off.
- Quick open damage checks run after the read, so a reader must survive wrong numbers until then. Damaged empty-row counts made the read loop forever; it now throws at once. test/v2/textpoints.test.js covers it.
- Chosen values are read in one WebAssembly call (`some`), except in WebKit where plain JavaScript was 10 to 13% quicker on the first read. Off: `__NOSQSOME`.
- Tests: test/v2/squeezed.test.js (new), textpoints.test.js runs with and without squeezing, vectors.cjs `quickopen` for Python and Go.
- Raw numbers: project files, build/smaller-quick-open-part8-raw-2026.12.22.txt.

## Quicker quick open Save (part 9, 12.22)
- Covid lost to Arrow because `fixPage` packed 3.6 million numbers in plain JavaScript (about 80% of the helpers' work) and because copying 29 MB of numbers into fresh memory for the helpers took longer than packing them. Now `wasm/fix.c` packs a page and works out its facts in one pass (`fixPageW`, `fixMeta`; `numMeta` stays for odd values and more than 6 decimals), and the calling thread packs the number columns itself, no copy (`numHere`, `packMine`). Same bytes as before. Off: `__NOFIXW`, `__NOHERE`.
- A quick open Save hands its columns out in turns of about 5 ms (`inTurns`, off: `__NOTURNS`). What still holds the page longer is one long text column at a time (joining it and sending it) and the last copy of the file. Next idea: send a long text column in slices.
- Words were put in order for nothing: quick open files never use a sorted word list, and mostly different text has no word list. Both sorts are gone.
- Save ms before / now / Arrow, and longest page hold before / now, in Chromium, Firefox, WebKitGTK: see the full changelog and build/quick-open-save-part9-raw-2026.12.22.txt.
- Tests: test/v2/fixwasm.test.js (both packings, byte for byte, 20 kinds of numbers). Tools: build/tools/p9 (inst.py + tl.html = timeline of one Save, hold.html = Save and longest hold, sb.html = same bytes).

## Dates ending in Z, and a Save that never holds the page long (part 9, 12.22)
- Column feature 25: a date-time column's form has bit 16 (every text ends in Z) and bit 32 (years 1 to 1969, negative numbers). Layout in FORMAT3-PARTS.md. Writer and reader: `dateForm2`, `dateW2`, `dayMs`, `dateTexts`, `dateTextX` (plain JavaScript), `dates()` and `dtext()` in wasm/v2-text.c. Python and Go read both. One value of any other form keeps the whole column as text. Format 2 files (oldestReader) never use the bits. `__NOTEXTW` runs the plain JavaScript paths.
- In quick open files the date numbers now use the blocks of feature 23, so rows are read directly (`datePart`). An edit of a format 3 file packs changed columns with format 3 encodings too (`encodeColumn(col, isNum, n, f3)`); before, UUID and date columns could fall back to text.
- `warm()` practices on a small date column too (`__NOWARMD` turns it off).
- Quick open Save in short turns: the word search of a text column stops and goes on (`findWords`, `analyzeMap` with a state), a long text column goes to one helper in slices that the helper turns into UTF-8 as each arrives (`sendSlices`, pool `parts`, `Slices`; joining them there first cost 17 ms on UFO in Firefox), the damage checks are summed where each piece is made (`checkNow`), and the file is put together 1 MB at a time (`putTogether`). Same bytes. Off: `__NOSLICE`.
- Tests: test/v2/datez.test.js, vectors.cjs `datez` and `datez-quick`. Tools: build/tools/p9/gap.html with inst2.py names the steps inside every page hold over 5 ms.
- Fixed: the reader's TextDecoder dropped a U+FEFF at the start of a text page, which moved every value of the page by one letter. `td` now has ignoreBOM. The released 1.8.4 (src/v2/core.js line 21) has the same line and needs the same fix.
- tests/lfc-pack-v2-browser.js now checks quick open Saves with helpers: ten kinds of columns, same column bytes as one thread, every value back.
