# lfc-similar developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.3.1 · API 0 · 2026-12-31

### Quick
nearSoon keeps the page smooth on long lists of short names; the answers are the same.

### Details
The search stops more often inside its loops, and on a page in view it works about 14 ms in each picture the browser draws.

### Deep
3,000 hard short names: the longest picture went from 66 ms to 20 ms in Firefox 158. Total time: within 3% in Firefox 158; in ungoogled Chromium 156 2% longer on 1,400 names and about 10% longer on 3,000 (2 runs each). The answers are the same on 15 test lists.

## 0.3.0 · API 0 · 2026-12-24

### Quick
Adds ranked, weigh, records, numbers, series and closestSeries, and a rare option on closest, near and nearSoon. Old calls give the same scores in the same order.

### Details
rare: true puts matches in order by how rare the shared words are in the list and adds rank to each result; the score is unchanged. For one list searched many times call weigh(list) once and pass it as rare. records(rows, { columns, codes }) learns from the rows alone and gives compare and matches, each with sure: true or false. numbers(list) returns a scorer judged by the spread of that column. series and closestSeries compare shapes, or the values themselves with as: 'is'. near keeps only the best pairs while it works, so limit now bounds memory too. Speed against 0.2.0 without the new options in Chromium 156 and Firefox 158: scoring 1 to 3% slower, closest level, near between 4% faster and 5% slower. With rare: closest 4 to 14% slower with ready weights, about 40% slower when the list is counted on every call. File 44 to 59 KB, 17 to 23 KB gzipped. Upgrade: nothing to change.

### Deep
Rare words weigh by inverse list frequency to the power 1.5, for order only. On 3 name lists never used for tuning: average precision 0.794 -> 0.856 (soft TF-IDF 0.799, Monge-Elkan 0.671). A short form (Intl) counts as the common word it stands for. records: Fellegi-Sunter odds by expectation maximization over candidate pairs plus 10,000 random pairs, plus 6 times the log odds of the whole-row rank. The columns alone lost to one text on shop products and papers; the mix wins on all 4 sets not used to choose it: OurAirports/OpenFlights 0.990 (columns alone 0.982, one text 0.971), S&P 500/SEC 0.830 (0.741, 0.716), iTunes-Amazon 0.942 (0.930, 0.835), Beer 0.937 (0.876, 0.825); every 95% range of the gain is above zero. Sets used to choose it: Walmart-Amazon 0.559 (one text 0.499), Amazon-Google 0.603 (0.533), DBLP-ACM 0.977 (0.981, a small loss), DBLP-Scholar 0.954 (0.946). Letting it pick a method per column without examples was tried after an outside review and dropped: it fell from 0.44 to 0.28 on Amazon-Google and from 0.39 to 0.18 on Walmart-Amazon. series: move-split-merge with a 10% band, 0.821 right on 17 new sets, DTW 0.837, point by point 0.749; over all 37 sets 0.847 and 0.841, so about level. numbers: 114 new tables 0.663, fixed 20% rule 0.658, range scaling 0.665, a small gain only. WebAssembly was tried for the series distance and was slower in Chromium and WebKitGTK. 21,673 checks right in Firefox 158, Chromium 156 and WebKitGTK 2.54.5.

## 0.2.0 · API 0 · 2026-12-23

### Quick
Scores change; calls stay the same. near() and nearSoon() now use 75 when no min is given (80 before).

### Details
One fixed cutoff of 60 on 8 unseen public sets: F1 0.58 (0.1.0: 0.53, fuzzball token_set 0.54). Words missing on one side cost less and less once the shorter value is fully found: Acme Tools / Acme Tools and Hardware Supply Ltd 44 -> 64. Two different middle initials cost more: John A Smith / John B Smith 75 -> 60. near() on long texts 22 to 28% faster in Chromium 156, Firefox 158 and WebKitGTK 2.54.5; similarity() 3 to 12% slower per pair. Upgrade: check any cutoff you picked by hand.

### Deep
Scoring table retuned on 25 public sets for one fixed cutoff, proven once on 8 unseen sets (F1 0.580 against token_set 0.542, WRatio 0.511, Monge-Elkan 0.483; average precision 0.676 against Monge-Elkan 0.610). Losses: token_set better on childcare site names and German names. near() has a second filter that estimates the best score still likely; it misses 31 of 18,496 pairs on 8 unseen lists. 18,108 checks right in each browser. 0.1.0 was never published. One test bar of ours (two cold room paragraphs) moved from 80 to 75, because that pair now scores 79.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module lfc-similar 0.1.0, requested by the owner.

### Details
similarity, closest, near, nearSoon. 1.3 to 1.7 microseconds per pair of names in Chromium 156, Firefox 158 and WebKitGTK 2.54.5. Level with fuzzball token_set at one fixed cutoff (F1 0.69 against 0.70); slower than plain edit distance.

### Deep
New module. Average precision on 9 sets unrelated to the 10 tuning sets: 0.79, Monge-Elkan 0.73, Dice 0.70. 18,108 checks right in each browser.
