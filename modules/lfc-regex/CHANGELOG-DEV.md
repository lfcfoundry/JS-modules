# lfc-regex developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.4.0 · API 0 · 2026-12-24

### Quick
Same answers, quicker. No API change. The file grows from 124 to 162 KB.

### Details
80 searches it was never tuned on, first search, 0.3.0 to 0.4.0, then the browser's own engine (ms, all together): Firefox 402 / 238 / 1,476, Chromium 408 / 311 / 1,035, WebKitGTK 464 / 340 / 648. Text already loaded: 391 to 180, 365 to 186, 421 to 218. The 70 older searches: 187 / 291 / 261 against 864 / 780 / 507. Typo search in WebKitGTK, 81,947 airports: 5.6 to 6.7 ms in 0.3.0, 2.0 to 2.5 now.

### Deep
Patterns made of runs of characters, where every loop has one possible end, are read 64 letters at once as bits (bitsAll in re.c, bitPlan in the .js; the idea of bit streams is from Parabix). The choice between the browser's engine and ours now samples eight pieces of the text and repeats each trial until the clock has moved enough. The loops of List.find() are functions of their own: WebKit's compiler could get stuck on a slow version of the one long function. Checks: about 58,000 random searches of short overlapping pieces with long runs, 0 wrong; 80,000 random patterns, 0 wrong; official tests of 2,200: Firefox 2,161 (own engine 2,162), Chromium 2,162 (2,163), WebKitGTK 2,185 (2,182), run before the last change to the choice of engine, which does not touch matching. Losses: HTML tags in Chromium 6.7 against 0.8 ms, lines with two words in WebKitGTK 11.6 against 6.1 ms. Raw: /mnt/project-files/lfc-regex/runs-0.4.0/

## 0.3.0 · API 0 · 2026-12-24

### Quick
find() ranks close spellings by how people misspell. New option: new List(items, { common }). Costs in results have other values than before, so do not compare them with fixed limits from 0.2.0. Faults fixed: near() missed added letters side by side, the y flag was ignored, near patterns never gave their tables back.

### Details
Right first, 0.2.0 to 0.3.0, then with common: Birkbeck 3,000 36.6 / 42.2 / 46.6%, TOEFL-Spell held back 69.9 / 77.7 / 82.9%, codespell held back 86.5 / 93.8 / 94.7%. SymSpell with word counts 38.0 / 77.2 / 89.7%. Slowest airport search (Firefox / Chromium / WebKitGTK) 26 / 37 / 39 to 10 / 15 / 14 ms, list of 81,947 airports ready in 162 / 206 / 134 to 59 / 114 / 98 ms. Lists that use common search words about 10% slower in Firefox and WebKitGTK.

### Deep
Faults, found by an independent check: the backwards machine of near() allowed one added letter after each pattern letter, and none after a wrong, missing or swapped one, so it found an end but no start; it now mirrors the forwards one. Both now also allow an added letter just before a swap. Checked on 15,000 random cases against a plain edit-distance table. Patterns with y go to the browser's engine and behave like it in every call (3,150 cases); near() with y throws. Near tables were outside the 24-pattern limit, so memory ran out after 182 to 371 kept patterns; now 6 patterns keep them, and running out throws a RangeError that says so. near() speed is unchanged in the three browsers. The work limit now counts the letters a back reference compares, so (a*)\1b on 20,000 letters stops at once instead of after 46 s. Patterns of over 4,000 steps that cannot run away, such as (?:a{100}){100}, go to the browser's engine. The check for patterns that can run away now counts stacked choices, so a?a?a?...b and (?:(?:a|a){12}){12}b no longer reach the browser's engine.

Lost letters, doubled letters, swapped neighbors, vowels, sound-alikes and keyboard neighbors cost less than other letters; priced for 16 words side by side in WebAssembly, checked equal to the plain version on 104,805 comparisons. The second try skips words that were already found. A list splits plain names into words by itself and the whole-list table is laid out in WebAssembly, checked equal on 400 random lists. One of 200 airport searches fell out of the first ten. The official JavaScript tests were repeated: Firefox 2,161 of 2,200 (its own engine 2,162), Chromium 2,162 (2,163), WebKitGTK 2,185 (2,182); the one of ours that differs tampers with built-ins. Raw numbers: /mnt/project-files/lfc-regex/close-spelling-2026.12.24/ and runs-0.3.0/

## 0.2.0 · API 0 · 2026-12-24

### Quick
Same API, same answers. List.find is about 10 times quicker, tables start small, text loads sooner.

### Details
List.find compares 16 words side by side: 25 / 36 / 26 ms to 2.4 / 2.6 / 2.4 (Firefox / Chromium / WebKitGTK), uFuzzy 5.9 / 6.2 / 8.6. Engine memory after a 4 MB text 17.6 to 6.0 MB, with 30 patterns 53.1 to 11.7 MB. Lines holding two words in WebKitGTK: worst gap to the browser's own engine 14.1 to 5.4 ms.

### Deep
Typo search with bit masks in 16 lanes, sorted by length; candidates in typed arrays. Text with letters beyond ASCII is fetched with the browser's js-string functions in Chromium and WebKitGTK (take.wat). Stretches that keep the search in one state are passed 16 bytes at a time; patterns that start with ^ in m mode take the line start. Tables start at 128 and 64 KB and grow when they fill. 56 searches old against new on the same page: Firefox none over 5% slower. 70 searches against each browser's own engine: quicker 48 / 29 / 19, slower by over 3 ms 0 / 0 / 3, wrong answers 0. Official tests 2,200: 2,161 of the browser's 2,162 / 2,162 of 2,163 / 2,185 against 2,182. Random patterns 80,000 and long-line patterns 9,982, none wrong. Raw numbers: /mnt/project-files/lfc-regex/runs-0.2.0/

## 0.1.0 · API 0 · 2026-12-24

### Quick
First version.

### Deep
First version. Random patterns and official JavaScript tests in 3 browsers. Airport names with 1 or 2 typos, right name first: 98% (uFuzzy 60%). 70 pattern searches against each browser's own engine: quicker 27 / 49 / 23, slower by over 3 ms 0 / 0 / 4 (Chromium / Firefox / WebKitGTK). Raw numbers: /mnt/project-files/lfc-regex/
