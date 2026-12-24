# lfc-regex developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.6.0 · API 0 · 2026-12-24

### Quick
Patterns with the y flag or counts over 1,000 no longer freeze the page; the new safe property marks the few that still can (emoji sequences with a badly built part).

### Deep
Patterns with the y flag or counts over 1,000 no longer freeze the page; the new safe property marks the few that still can (emoji sequences with a badly built part). Listing or replacing matches with groups is 2 to 29 times quicker on 1 MB.

## 0.5.0 · API 0 · 2026-12-24

### Quick
No API change. Same answers except for split(). Look-around and most back references no longer take seconds. split() now keeps captured groups, as the browser does; code that relied on their absence must drop them. replace, matchAll, spans and count take every match with or without g, as before; the README now says so. The file grows from 162 to 184 KB.

### Details
28 searches in two texts it was never tuned on, first search, 0.4.0 to 0.5.0, then the browser's own engine (ms, all together): Firefox 5,080 / 90 / 160, Chromium 3,826 / 128 / 150, WebKitGTK 3,389 / 110 / 143; three slow searches make up nearly all of 0.4.0's time. The 70 older searches: 214 / 211 / 1,087, 410 / 385 / 1,162, 347 / 294 / 673. Typo search is level. Slower than the browser's own engine: see the README, Where it loses.

### Deep
0.5.0, on top of 0.4.0 (PR 1140 head 5e85a11). Requested by the owner. Speeds only in Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5, one at a time, old and new side by side on one page, first search of a text, ms, middle of repeated runs. The machine ran about 1.5 times slower than for 0.4.0's numbers, so do not set these next to those.
New: look-around and back references in time that grows evenly (part2 of "Make LFC-regex patterns fastest"); patterns that need a rare letter search only the places that hold it; the picker accepts more patterns as safe for the browser's engine (loops over groups with one way to match, back references, word edges) and more line-by-line patterns when the lines are short; plain ASCII text is also taken in by the browser's string functions in Chromium and WebKitGTK (3 MB: about 3.3 to 2.5 and 4.2 to 2.2 ms).
Never tuned on (Ruby source, awards CSV; 28 searches), 0.4.0 / 0.5.0 / browser's own engine: Firefox 5,080 / 90 / 160, Chromium 3,826 / 128 / 150, WebKitGTK 3,389 / 110 / 143. Nearly all of 0.4.0's time is three slow searches (same cell twice, 2,758 ms in Firefox; def not self, about 1,900 ms). On the 24 searches Rust's regex can also do, 0.4.0 / 0.5.0 / Rust: 61 / 59 / 120, 129 / 96 / 280, 117 / 88 / 324.
70 older searches, 0.4.0 / 0.5.0 / browser / Rust: 214 / 211 / 1,087 / 537, 410 / 385 / 1,162 / 1,156, 347 / 294 / 673 / 1,092; quicker than the browser by over 5% in 57 / 42 / 42 of 70, slower by over 5% and 3 ms in none. 60 searches in logs, Python source and a web page: 154 / 147 / 1,328, 281 / 229 / 595, 311 / 233 / 585. Typo search level with 0.4.0 (about 2.7 / 3.3 / 2.9 ms).
Losses to the browser's own engine: words with hyphens in Perl source 13.6 against 8.0 (Chromium), 19.6 against 9.8 (Firefox); same word twice in a line 55.2 against 50.3 (Firefox); same cell twice 20.2 against 14.9 (Chromium); two capital words 17.4 against 14.1 (Chromium), 18.8 against 15.0 (WebKitGTK); links in notes 5.6 against 0.6 (WebKitGTK). A few single searches are 1 to 3 ms slower than in 0.4.0, not run again. A word repeated anywhere on its line, in lines over 1,024 letters: 82 against 14 (Chromium), 99 against 19 (Firefox), 80 against 13 (WebKitGTK) on 1 MB of the awards table. The file grows from 162 to 184 KB.
After the first package: split() left out captured groups in every version so far (found by the independent check); fixed, 161,628 random splits as in the browser. count, matchAll and exec now also leave back references to the browser's engine when that is safe, on texts of 4,096 letters and more. 36 timings on 1 MB each of the awards table and a story text, 0.4.0 / 0.5.0 / browser, all together: Chromium 5,522 / 336 / 159, Firefox 5,776 / 390 / 185, WebKitGTK 4,917 / 309 / 135. Random checks of these calls: 91,000 patterns, 0 wrong.
Browser fault found on the way (by the independent check): Chromium 156 and Firefox 158 miss finds of patterns with a repeated part that open with a loop, /(\w+) \1/ finds nothing in 'Aa a' (WebKitGTK is right). LFC-regex tests for the fault when it loads and puts an empty look-ahead in front of such patterns, which stops it: about 50,000 random searches in the two, 0 wrong. 1 MB of the awards table, count of ([^,\n]+),\1, 0.4.0 / 0.5.0: Chromium 1,408 / 18 ms, Firefox 2,263 / 77; the plain browser call takes 8 / 38 but misses finds. The independent race against 0.4.0 found one kind of search slower: lines holding two words, 1 to 2 ms (12 to 30%) on two files in Chromium and three in Firefox.
Checks: 24 random suites plus two new ones (rare-letter search, groups), 0 wrong; module checks 3,224 right, 0 wrong in each browser; 60 taken-in texts 0 wrong. Official JavaScript tests, 2,200, ours / browser: Firefox 2,161 / 2,162, Chromium 2,162 / 2,163, WebKitGTK 2,185 / 2,182.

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
