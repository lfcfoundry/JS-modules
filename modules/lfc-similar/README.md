# lfc-similar

**Version 0.2.0 · API 0**

**Tested in:** Firefox 158.0, ungoogled Chromium 156.0.8078.79, WebKitGTK 2.54.5

## What it is and how it works

Scores how alike two values are, from 0 to 100, and says why. One plain file, no dependencies, no network. Works in a page, a worker or Node.

- **Numbers** are compared by size: equal is 100, 5% apart is 75, 20% or more apart is 0. Dates, phone numbers, percents and fractions are read first, so another way of writing the same value is 100.
- **Codes** (ZIP, ID; a leading zero, or `{ code: true }`) are compared digit by digit. A lost leading zero is 99.
- **Text** is split into words. Each word is paired with its best partner: the same word, a short form (`St`, `Street`), a nickname (`Katy`, `Katherine`), an initial, two words written as one, or a misspelling. Longer words count for more, words like `the` and `Inc` for little. Words missing on one side cost some, and each further one costs less once the shorter value is fully found; words that contradict each other cost much more.

One small table of 17 numbers sets all of this. It was tuned on 25 public sets for one fixed cutoff of 60, then checked once on 8 sets it had never seen.

| score | meaning |
|---|---|
| 100 | the same value, perhaps written another way |
| 99 | the same but for punctuation, accents, "Last, First" order, leading zeros or rounding |
| 60 and up | worth showing as a possible match |
| 0 | nothing in common |

## Why it exists

Lists typed by people never quite agree. Counting letters says `John Smith` and `Jane Smith` are 70% alike and `Bill` and `William` are not; people see it the other way round.

**Not for:** meaning (`car` and `automobile`), other languages' nicknames, or searching inside a text (use LFC-regex).

## Use
```js
LfcSimilar.similarity('Jon Reilly', 'Jon C Reilly');         // { score: 95, why: 'initial' }
LfcSimilar.similarity('01187', '1187', { code: true });      // { score: 99, why: 'leading zeros' }
LfcSimilar.closest('Jon Reilly', names, { min: 60 });        // best matches in a list: [{ index, value, score, why }]
LfcSimilar.near(paragraphs, { min: 75 });                    // near-copies inside a list: [{ a, b, score, why }]
await LfcSimilar.nearSoon(paragraphs, { min: 75, signal });  // the same in short slices, so the page stays smooth
```
`near` lists a repeated value once as `same`; its other matches are listed at its first place. It skips pairs that share too little to matter: on 8 lists it had never seen, at cutoffs of 60 and 75, it found 18,465 of the 18,496 pairs that checking every pair finds. `min` is 75 unless you set it.

## How good

One fixed cutoff for every kind of data (F1; 1 is perfect), average of 8 public sets not used for tuning: lfc-similar at 60 gets 0.58, fuzzball token_set 0.54, fuzzball WRatio 0.51, Monge-Elkan 0.48, Jaro-Winkler and Dice 0.44, Levenshtein 0.37. Each of the others used its own best cutoff from the 25 tuning sets. Ranking true matches above look-alikes (average precision): lfc-similar 0.68, Monge-Elkan 0.61, Dice 0.57, the rest 0.51 to 0.56.

Where it does not win: token_set is better on childcare site names (0.63 against 0.58) and on German names (0.19 against 0.12; every method is poor there). Levenshtein alone is 5 to 8 times faster and Jaro-Winkler 1.3 to 2 times faster on names; Dice is faster in Firefox.

Time per pair in the three browsers: names 1.4 to 1.8 millionths of a second, paragraphs 30 to 32. `near` on 937 paragraphs takes about 0.13 seconds, on 1,500 titles under 0.2, on 1,000 names about 0.03. File size 44 KB, 17 KB gzipped; more than half is the nickname list.

## Credits

Nickname list: [nicknames](https://github.com/carltonnorthern/nicknames) by Carlton Northern and others, Apache License 2.0, cleaned and repacked. Edit counting after G. Myers (1999) and H. Hyyrö (2002), written fresh. MIT License, Copyright (c) 2026 LFC Foundry.
