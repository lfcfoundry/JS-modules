# lfc-similar developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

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
