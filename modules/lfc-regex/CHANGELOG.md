# lfc-regex changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.6.0 · API 0 · 2026-12-24
- Fewer patterns can freeze the page, and listing matches with groups is much quicker

## 0.5.0 · API 0 · 2026-12-24
- Patterns that look ahead or behind no longer take seconds on large files, nor do most that repeat an earlier part, and patterns that need a rare letter are found sooner.
- Fixed: split() left out the parts in round brackets.

## 0.4.0 · API 0 · 2026-12-24
- Finds patterns about 40% sooner in Firefox and about a quarter sooner in the other browsers. Typo search in WebKitGTK is as quick as before 0.3.0 again.

## 0.3.0 · API 0 · 2026-12-24
- Guesses real misspellings better: the right word comes first 42% of the time on school and student spelling (was 37%), or 47% when told which words are common. Preparing a list takes about half as long.
- Fixed: close spelling missed two added letters side by side, the y setting was ignored, hundreds of kept close-spelling searches could crash, and a few rare patterns could still take most of a minute.

## 0.2.0 · API 0 · 2026-12-24
- Searching a list with typos takes about a tenth of the time (2 to 3 ms in 82,000 names), and searching text needs about a third of the memory.

## 0.1.0 · API 0 · 2026-12-24
- New: finds text by pattern or close spelling without freezing the page. With typos in 82,000 airport names, the right one comes first 98% of the time; the next best full test got 60%.
