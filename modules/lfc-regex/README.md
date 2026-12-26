# LFC-regex

**Version 0.6.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

Part of [JS-modules](../../README.md). MIT License, Copyright (c) 2026 LFC Foundry.

## What it is and how it works

Finds text by pattern or by close spelling, in a page, without freezing (the few patterns it cannot promise that for say so: `r.safe`). One file, no dependencies. It takes the patterns you already use in JavaScript.

- A pattern becomes a small table machine written in C and compiled to WebAssembly. It reads the text once, 16 bytes at a time where it can, and jumps straight to the rarest part of the pattern. Patterns made of runs of letters or digits (words, numbers, dates) are checked 64 letters at a time. If every match needs a rare letter, only the places that hold it are searched.
- For large texts it times the browser's own engine and itself on a sample, then uses the quicker one. Patterns that could freeze the browser's engine go to its own.
- Close spelling is built into the same machine: up to 3 letters added, missing, wrong or swapped with a neighbor. A letter or digit can only stand in for a letter or digit, and a sign or space for a sign or space.
- A pattern outside its reach is handed to the browser's engine. The table under [Patterns typed by users](#patterns-typed-by-users) says which.

## Why it exists

The browser's own engine is quick on simple patterns, but it finds no typos, and one bad pattern can freeze a page. Search libraries that forgive typos do not take patterns. Compare and clean-up features need both.

**Where it helps**

- Find and replace that forgives typos.
- Search boxes over long lists of names.
- Saying what sets one group of rows apart, and which changed cells are only a typo or a format.
- Patterns typed by users, which could otherwise freeze the page (see below).

**Not for:** short texts and plain words, where the browser's own engine is as good or better, or scoring how alike two values are (use [lfc-similar](../lfc-similar/README.md)).

**Try it:** `demo.html`. **Test it:** `node modules/lfc-regex/test/run.js`, and `node tests/lfc-regex-browser.js firefox` in a real browser.

## Use
```js
await LfcRegex.init();                                       // once; LfcRegex.on is false if WebAssembly is blocked, and patterns then use the browser's engine

const r = new LfcRegex('\\b[A-Z]{2}-\\d+', 'i');
r.test(text); r.match(text); r.matchAll(text);               // like the browser's
r.spans(text);                                               // [start, end, start, end, ...], the quickest way
r.replace(text, 'No. $&'); r.split(text); r.count(text);

const n = new LfcRegex('Katherine', 'i', { near: 2 });       // up to 2 typos ('auto' picks by length)
n.near(text);                                                // [start, end, typos, ...]
n.replaceNear(text, 'Elizabeth', { keepCase: true });        // { text, count, near }

const list = new LfcRegex.List(names);
list.find('grate gatsby', { limit: 5 });                     // [{ index, item, cost }]
```
For tables:
```js
LfcRegex.shapes(column);            // [{ says: '5 digits', pattern, share, count, example }]
LfcRegex.setsApart(group, others);  // [{ says: 'starts with "DE-"', pattern, shareGroup, shareOthers }]

const c = new LfcRegex.Cells({ ignore: [/,? Inc\.?$/i, 'spaces', 'case'], near: true });
c.kind('Jon Reilly', 'Jon Reily');  // { kind: 2, edits: 1 }: 0 same, 1 same once ignored parts are gone, 2 near spelling, 3 different
c.all(oldCells, newCells);          // { kinds, edits, same, ignored, near, different }
```

| call | notes |
|---|---|
| `ignore` | patterns, or `'spaces'`, `'case'`, `'accents'`, `'signs'` |
| `Cells` and numbers | a changed number is always "different", never a typo, unless `numbers: true` |
| `setsApart` | a line needs 8 rows and 1% of the group, and must be far beyond luck with everything looked at counted |
| `new List(items, { common })` | `true` when the list has the most common entries first, or a count for each entry (array or function). Near guesses then favor common entries. An exact match still comes first |
| `find(q, { score })` | takes a scoring function such as `LfcSimilar.similarity`. Neither module loads the other |
| `cost` in what `find` gives | `find` always gives its nearest guesses, even when the name is not in the list. To accept one without a person looking, keep only `cost <= 2.4` (see the wrong names table below) |
| `testEach(bytes, offsets, gap)` | one 0/1 per value for a column kept as UTF-8 bytes |
| `free()` | lets a pattern's tables go. At most 24 patterns keep theirs, 6 with close spelling; the oldest build them again when used |
| Memory | about 6 MB after a 4 MB text, 9 MB with 30 patterns; a list of 82,000 names adds about 8 MB |

### Patterns typed by users
```js
let r; try { r = new LfcRegex(typed, 'g', { strict: true }); } catch (e) { say(e.message); }  // not a valid pattern, or one it cannot run itself
r.safe;     // false when a browser engine that could freeze will run it
r.engine;   // 'table', 'groups' or 'browser'; r.why says why it went to the browser
```

| pattern | who runs it | can it freeze the page? |
|---|---|---|
| plain patterns, however badly built, such as `(a+)+$` | its own table engine, or the browser's when that is quicker and cannot blow up | no |
| look-around and back references such as `\1` | the same choice, with its own group engine | no. It stops with a `RangeError` after too much work, about 0.5 to 2 seconds, plus a little for each letter of the text |
| `y` flag | the browser's engine when it cannot blow up, else its own | no |
| very long plain patterns | the browser's engine, only when it cannot blow up | no |
| emoji sequences (`\p{RGI_Emoji}`, `\q{}`), over about 60,000 parts | the browser's engine; refused with `strict` | yes, `safe` is false |
| any pattern when WebAssembly is blocked or `init()` has not finished | the browser's engine; refused with `strict` | badly built ones, `safe` is false |

**Different from the browser on purpose.** `replace`, `matchAll`, `spans` and `count` always take every match, with or without the `g` flag. Chromium 156 and Firefox 158 miss some finds of patterns such as `(\w+) \1` (nothing in `'Aa a'`); LFC-regex finds them.

**Limits.** Close spelling does not work with look-around, back references or the `y` flag. Counts are written out inside, so a pattern such as `(?:a{1,1000}){1,12}` is near the largest it runs itself, and takes about a second on 30,000 letters that never match. The page needs `'wasm-unsafe-eval'` in its security policy.

## How it compares
Test browsers only, one at a time, 4-processor cloud machine, 2026-12-24. Times in ms, Firefox 158 / Chromium 156 / WebKitGTK 2.54.5, lower is better.

<!-- title: LFC-regex puts the right name first in 99% of typo searches -->
<!-- chart: libs=rows use=1 us=LFC-regex better=high -->
<!-- chart: libs=rows use=2 us=LFC-regex unit=ms title=Typo_search_takes_2.2_ms;_only_fuzzysort_is_quicker -->
| 81,947 airport names, 200 searches with 1 or 2 typos | right name first | Typical time per search |
|---|---:|---:|
| LFC-regex | 99% | 2.2 / 2.2 / 2.2 |
| [uFuzzy](https://github.com/leeoniya/uFuzzy) 1.0.19, typo mode | 60% | 6.6 / 6.4 / 8.4 |
| [fzi](https://www.npmjs.com/package/fzi) 1.5.0 | 17% | 12 / 13 / 12 |
| [fuzzysort](https://github.com/farzher/fuzzysort) 4.1.0 | 6% | 0.9 / 1.2 / 0.8 |
| [Fuse.js](https://github.com/krisk/Fuse) 7.5.0 (time from 12 of the searches) | 98% | 2,362 / 825 / 1,176 |

fzi and fuzzysort are made for shortened typing, not typos. The ranking was tuned while looking at airport typos. On two lists it was never tuned on, LFC-regex and uFuzzy got: 60,000 names of grant recipients 100% and 52%, 5,754 company names 99.5% and 54.5%, and LFC-regex was the quicker one in all three browsers.

How often is a wrong name accepted? 200 searches with typos for names taken out of the list, so every answer is wrong:

<!-- title: LFC-regex accepts fewer wrong names -->
<!-- chart: libs=rows use=1,2 us=LFC-regex notes=3 -->
| | 60,000 grant recipients | 81,947 airports | Right name accepted when it is there |
|---|---:|---:|---:|
| LFC-regex, `cost` up to 2.4 | 1% | 12% | 98% / 94% |
| Fuse.js, `score` up to 0.38 / 0.35 | 5% | 29% | 93% / 94% |
| uFuzzy, typo mode (gives no score) | 7% | 16% | 59% / 53% |
| fzi, any answer | 12% | 20% | 16% / 15% |

Without a cutoff LFC-regex and Fuse.js answer 99 to 100% of these searches, always wrongly. The cutoffs for the first two were set on half of the searches to keep 95% of the right names, and counted on the other half. Of 100 names from the other list, both accepted none with the cutoff. Most wrong airports differ by a letter or two (Mbeya for Maben).

Official JavaScript pattern tests ([test262](https://github.com/tc39/test262), 2,200 of them), passed:

| | Firefox | Chromium | WebKitGTK |
|---|---:|---:|---:|
| the browser's own engine | 2,162 | 2,163 | 2,182 |
| with LFC-regex in its place | 2,161 | 2,162 | 2,185 |

Nearly every miss is the browser's own and stays the same with LFC-regex. The one test only LFC-regex misses (`poisoned-stdlib.js`) checks that a browser's built-in `replace` touches nothing a page has tampered with. The four that only LFC-regex passes, in WebKitGTK, start a search in the middle of an emoji. 75 tests use emoji sequences, which LFC-regex hands to the browser.

| 70 pattern searches in texts of up to 4 MB, against the browser's own engine | Firefox | Chromium | WebKitGTK |
|---|---:|---:|---:|
| quicker by over 5% | 57 | 42 | 42 |
| slower by over 5% and 3 ms | 0 | 0 | 0 |
| all 70 together, LFC-regex | 211 ms | 385 ms | 294 ms |
| all 70 together, the browser's own engine | 1,087 ms | 1,162 ms | 673 ms |
| all 70 together, Rust's regex in WebAssembly | 537 ms | 1,156 ms | 1,092 ms |

On 28 searches in two texts it was never tuned on, many of them with look-around, back references or long lines, all together took 90 / 128 / 110 ms (Firefox / Chromium / WebKitGTK) against 160 / 150 / 143 for the browser's own engine. On the 24 that Rust's regex can also do: 59 / 96 / 88 ms against 120 / 280 / 324.

<!-- title: LFC-regex picks the right word first more often than the other spelling tools -->
<!-- chart: libs=cols use=1,2,3,4,5 us=LFC-regex better=high -->
| Real misspellings, right word first out of 82,833 words | LFC-regex, with `common` | LFC-regex | SymSpell, given word counts | Fuse.js | uFuzzy |
|---|---:|---:|---:|---:|---:|
| school and student spelling, 3,000, never used while building | 47% | 42% | 38% | 32% | 16% |
| people learning English, 1,823, held back | 83% | 78% | 77% | 68% | 49% |
| typing slips in program code, 3,000, held back | 95% | 94% | 90% | 75% | 68% |

Fuse.js got the first 300 of each. SymSpell ran as [node-symspell](https://www.npmjs.com/package/node-symspell) 0.1.0 with its best setting, 3 edits.

**Where it loses:** SymSpell with 2 edits answers about twice as quick (0.2 against 0.4 to 0.5 ms), after more than a second of preparing its list; ours takes about 0.02 s for words and 0.06 to 0.11 s for the airports. With 3 edits, SymSpell has the right word in its first ten slightly more often than LFC-regex without `common` on some lists. Against the browser's own engine, words with hyphens in program code took 14 against 8 ms in Chromium and 20 against 10 in Firefox, a cell repeated on its line 20 against 15 in Chromium, two capital words 17 against 14 in Chromium and 19 against 15 in WebKitGTK, and links in notes 5.6 against 0.6 in WebKitGTK. A word repeated anywhere on its line took 82 against 14 ms in Chromium and 99 against 19 in Firefox when the lines are long (1 MB of a table).

## Prior art and credits
Misspellings for tuning and scoring came from [codespell](https://github.com/codespell-project/codespell), [TOEFL-Spell](https://github.com/EducationalTestingService/TOEFL-Spell) and [Roger Mitton's corpora](https://titan.dcs.bbk.ac.uk/~roger/corpora.html). None of their words are in this module. Ideas from [Rust's regex](https://github.com/rust-lang/regex) (reading once, rare part first), [Hyperscan](https://github.com/intel/hyperscan) (the 16-byte finder), [Parabix](https://www2.cs.sfu.ca/~ashriram/papers/2014_PACT_GREP.pdf) (one bit per letter, many letters at once), [FlashProfile](https://arxiv.org/abs/1709.05725) (shapes of values). No code was copied.

MIT License. Copyright (c) 2026 LFC Foundry
