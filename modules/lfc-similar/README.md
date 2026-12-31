# lfc-similar

**Version 0.3.1 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Scores how alike two values are, from 0 to 100, and says why. One plain file, no dependencies, no network. Works in a page, a worker or Node.

- **Numbers** are compared by size: equal is 100, 5% apart is 75, 20% or more apart is 0. Dates, phone numbers, percents and fractions are read first, so another way of writing the same value is 100.
- **Codes** (ZIP, ID; a leading zero, or `{ code: true }`) are compared digit by digit. A lost leading zero is 99.
- **Text** is split into words. Each word is paired with its best partner: the same word, a short form (`St`, `Street`), a nickname (`Katy`, `Katherine`), an initial, two words written as one, or a misspelling. Longer words count for more, words like `the` and `Inc` for little. Words missing on one side cost some, and each further one costs less once the shorter value is fully found; words that contradict each other cost much more.

Three more scorers fit data that has its own kind of likeness:

- **Order by rare words** (`rare: true`): in a list of airports the word `Airport` says little and `Pistarini` a lot. This only changes the order of matches; the score you show stays the same.
- **Whole records** (`records`): learns from the rows themselves, with no examples, how much each column tells, reads the row as one text too, and says how sure it is that two rows are the same thing. `sure: false` means look at it yourself.
- **Numbers in a column** (`numbers`) and **series over time** (`series`, `closestSeries`).

One small table of 17 numbers sets the score. It was tuned on 25 public sets for one fixed cutoff of 60, then checked once on 8 sets it had never seen.

| score | meaning |
|---|---|
| 100 | the same value, perhaps written another way |
| 99 | the same but for punctuation, accents, "Last, First" order, leading zeros or rounding |
| 60 and up | worth showing as a possible match |
| 0 | nothing in common |

## Why it exists

Lists typed by people never quite agree. Counting letters says `John Smith` and `Jane Smith` are 70% alike and `Bill` and `William` are not; people see it the other way round.

**Not for:** meaning (`car` and `automobile`), other languages' nicknames, or searching inside a text (use LFC-regex). `records` needs a few columns that tell rows apart; with only a name and a city it finds fewer. Its `score` is a guide, not a promise: check every pair that is not `sure`, and on lists of shop products check those too.

## Use
```js
LfcSimilar.similarity('Jon Reilly', 'Jon C Reilly');         // { score: 95, why: 'initial' }
LfcSimilar.similarity('01187', '1187', { code: true });      // { score: 99, why: 'leading zeros' }
LfcSimilar.closest('Jon Reilly', names, { min: 60 });        // best matches in a list: [{ index, value, score, why }]
LfcSimilar.near(paragraphs, { min: 75 });                    // near-copies inside a list: [{ a, b, score, why }]
await LfcSimilar.nearSoon(paragraphs, { min: 75, signal });  // the same answers, worked out about 14 ms at a time between two pictures, so the page stays smooth
LfcSimilar.closest('Pistarini Intl Airport', airports, { rare: true }); // same scores, best order, with a `rank`

const people = LfcSimilar.records(rows, { columns: ['name', 'born', 'zip'], codes: ['zip'] });
people.matches({ min: 50 });                                 // rows that look like the same person: [{ a, b, score, sure, odds, why }]
people.compare(3, 303);                                      // two rows by their place

const price = LfcSimilar.numbers(priceColumn); price(10, 12); // { score, why }, judged by how spread out this column is
LfcSimilar.series(jan, feb);                                 // shape of two series, small shifts allowed: { score, distance }
LfcSimilar.closestSeries(jan, allMonths, { limit: 5 });      // nearest first
```
For one list searched many times, call `const w = LfcSimilar.weigh(list)` once and pass `rare: w`. `series` compares shapes; `{ as: 'is' }` compares the values themselves, and `stretch` (0.1) is how far points may shift, as a share of the length.

`near` lists a repeated value once as `same`; its other matches are listed at its first place. It skips pairs that share too little to matter: on 8 lists it had never seen, at cutoffs of 60 and 75, it found 18,465 of the 18,496 pairs that checking every pair finds. `min` is 75 unless you set it.

## How good

One fixed cutoff for every kind of data (F1; 1 is perfect), average of 8 public sets not used for tuning: lfc-similar at 60 gets 0.58, fuzzball token_set 0.54, fuzzball WRatio 0.51, Monge-Elkan 0.48, Jaro-Winkler and Dice 0.44, Levenshtein 0.37. Each of the others used its own best cutoff from the 25 tuning sets. Ranking true matches above look-alikes (average precision): lfc-similar 0.68, Monge-Elkan 0.61, Dice 0.57, the rest 0.51 to 0.56.

New in 0.3.0, each on data not used to build it (1 is perfect):

<!-- title: lfc-similar against other matching methods (higher is better) -->
<!-- chart: libs=cols use=1,2,3,4,5 us=lfc-similar better=high skip=1 digits=3 -->
| test | lfc-similar 0.3.0 | soft TF-IDF | Monge-Elkan | time warping (DTW, 10%) | range scaling |
|---|---|---|---|---|---|
| Order of name matches (average precision) | 0.86 | 0.80 | 0.67 | | |
| Kind of series, share right | 0.82 | | | 0.84 | |
| Kind of row from its numbers, share right | 0.663 | | | | 0.665 |

<!-- readme-only -->
| | lfc-similar 0.3.0 | without it | others |
|---|---|---|---|
| Order of name matches, 3 lists (average precision) | 0.86 with `rare` | 0.79 | soft TF-IDF 0.80, Monge-Elkan 0.67 |
| Same thing in two lists, whole records, 4 sets: airports, companies, songs, beers (average precision) | 0.92 with `records` | 0.84 as one text | |
| Kind of series, 17 sets (share right) | 0.82 | 0.75 point by point | time warping (DTW, 10%) 0.84 |
| Kind of row from its numbers, 114 tables (share right) | 0.663 | 0.658 with the fixed 20% rule | range scaling 0.665 |
<!-- /readme-only -->

`records` by set (as one text in brackets): airports 0.99 (0.97), songs 0.94 (0.84), beers 0.94 (0.83), companies 0.83 (0.72). Pairs it called `sure` were right 100%, 92%, 100% and 79% of the time. Shop products are its hardest case: on the two such sets used while building it reached 0.56 and 0.60, and 7 to 8 in 10 `sure` pairs were right.

So `records` and `rare` are clear gains, `numbers` is a small one, and for series DTW is about as good: over 37 sets the two average 0.85 and 0.84.

Where it does not win: token_set is better on childcare site names (0.63 against 0.58) and on German names (0.19 against 0.12; every method is poor there). Levenshtein alone is 5 to 8 times faster and Jaro-Winkler 1.3 to 2 times faster on names; Dice is faster in Firefox.

Time per pair in the three browsers: names 1.4 to 1.8 millionths of a second, paragraphs 30 to 32. `near` on 937 paragraphs takes about 0.13 seconds, on 1,500 titles under 0.2, on 1,000 names about 0.03. `records` on 4,939 rows of 6 columns takes 0.5 to 0.7 seconds. Counting the words of 5,171 names for `rare` takes 4 to 6 thousandths of a second; searching that list then costs 4 to 14% more than without. A pair of series of 128 points takes 30 millionths. File size 58 KB, 22 KB gzipped (44 and 17 KB in 0.2.0); the nickname list is 24 KB of it.

## Credits

Nickname list: [nicknames](https://github.com/carltonnorthern/nicknames) by Carlton Northern and others, Apache License 2.0, cleaned and repacked. Edit counting after G. Myers (1999) and H. Hyyrö (2002). Rare words count more after K. Spärck Jones (1972). Records after I. Fellegi and A. Sunter (1969). Series distance: move-split-merge by A. Stefan, V. Athitsos and G. Das (2013), picked after the comparison by [Holder, Middlehurst and Bagnall](https://arxiv.org/abs/2205.15181). All written fresh. MIT License, Copyright (c) 2026 LFC Foundry.
