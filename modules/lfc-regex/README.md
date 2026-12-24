# LFC-regex

**Version 0.2.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

Part of [JS-modules](../../README.md). MIT License, Copyright (c) 2026 LFC Foundry.

## What it is and how it works

Finds text by pattern or by close spelling, in a page, without freezing. One file, no dependencies. It takes the patterns you already use in JavaScript.

- A pattern becomes a small table machine written in C and compiled to WebAssembly. It reads the text once, 16 bytes at a time where it can, and jumps straight to the rarest part of the pattern.
- For large texts it times the browser's own engine and itself on a sample, then uses the quicker one. Patterns that could freeze the browser's engine go to its own.
- Close spelling is built into the same machine: up to 3 letters added, missing, wrong or swapped.
- A pattern outside its reach (emoji sequences, counts over 1,000) is handed to the browser's engine.

## Why it exists

The browser's own engine is quick on simple patterns, but it finds no typos, and one bad pattern can freeze a page. Search libraries that forgive typos do not take patterns. Compare and clean-up features need both.

**Where it helps**

- Find and replace that forgives typos.
- Search boxes over long lists of names.
- Saying what sets one group of rows apart, and which changed cells are only a typo or a format.
- Patterns typed by users, which could otherwise freeze the page.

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
| `find(q, { score })` | takes a scoring function such as `LfcSimilar.similarity`. Neither module loads the other |
| `testEach(bytes, offsets, gap)` | one 0/1 per value for a column kept as UTF-8 bytes |
| `free()` | lets a pattern's tables go. At most 24 patterns keep theirs |
| Memory | about 6 MB after a 4 MB text, 12 MB with 30 patterns; a list of 82,000 names adds about 8 MB |

**Limits.** Close spelling does not work with look-around or back references. A pattern with back references that needs too much work stops with a `RangeError` instead of freezing. The page needs `'wasm-unsafe-eval'` in its security policy.

## How it compares
Test browsers only, one at a time, 4-processor cloud machine, 2026-12-24. Times in ms, Firefox 158 / Chromium 156 / WebKitGTK 2.54.5, lower is better.

| 81,947 airport names, 200 searches with 1 or 2 typos | right name first | middle time |
|---|---:|---:|
| LFC-regex | 99% | 2.4 / 2.6 / 2.4 |
| [uFuzzy](https://github.com/leeoniya/uFuzzy) 1.0.19, typo mode | 60% | 5.9 / 6.2 / 8.6 |
| [fzi](https://www.npmjs.com/package/fzi) 1.5.0 (100 searches) | 16% | 12 / 13 / 12 |
| [fuzzysort](https://github.com/farzher/fuzzysort) 4.1.0 | 6% | 0.9 / 1.2 / 0.8 |
| [Fuse.js](https://github.com/krisk/Fuse) 7.5.0 (12 searches, LFC-regex also 100% on them) | 100% | 2,362 / 825 / 1,176 |

fzi and fuzzysort are made for shortened typing, not typos. The ranking was tuned while looking at airport typos. On two lists it was never tuned on, LFC-regex and uFuzzy got: 60,000 names of grant recipients 99.5% and 52%, 5,754 company names 99% and 54.5%, and LFC-regex was the quicker one in all three browsers.

| 70 pattern searches in texts of up to 4 MB, against the browser's own engine | Firefox | Chromium | WebKitGTK |
|---|---:|---:|---:|
| quicker by over 5% | 48 | 29 | 19 |
| slower by over 5% and 3 ms | 0 | 0 | 3 |

**Where it loses:** lines holding two words are up to 5.4 ms slower in WebKitGTK, and one search for names there took 11.6 ms longer in the full run, but not in two repeats. The first typo search on a list needs 10 to 210 ms to prepare it, and the slowest single search took 26 to 39 ms (uFuzzy 16 to 20). On English words with random letters changed (such as "prinj" for "print"), out of 82,833 words, it puts the right word first 46.5% of the time; on the 40 searches Fuse.js was given, Fuse.js got 47.5% and LFC-regex 45%.

## Prior art and credits
Ideas from [Rust's regex](https://github.com/rust-lang/regex) (reading once, rare part first), [Hyperscan](https://github.com/intel/hyperscan) (the 16-byte finder), [FlashProfile](https://arxiv.org/abs/1709.05725) (shapes of values). No code was copied.

MIT License. Copyright (c) 2026 LFC Foundry
