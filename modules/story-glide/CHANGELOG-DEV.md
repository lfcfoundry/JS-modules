# story-glide developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2026-12-24

### Quick
New module: StoryGlide.create(), plus mover, painter, stacks and boxes on their own.

### Details
20,000 moving dots at 59 / 40 / 39 FPS in Firefox 158 / Chromium 156 / WebKitGTK 2.54.5; deck.gl 9.4.3 24 / 3 / 19, GSAP 3.15.1 5 / 4 / 4, D3 7.9.2 5 / 3 / 3 on the same moves.

### Deep
New module, taken out of the county story (3,143 US counties) and proven on a second story (209 countries and territories, World Bank internet use 1990 to 2024). The county story rebuilt on it matches the old page 100.00% on 45 pictures at three screen sizes, and passes the same button, swipe, key and progress-bar checks at 360x640, 412x800, 800x360 and 1366x700. 20,000 moving dots: 59 / 40 / 39 FPS (Firefox / Chromium / WebKitGTK) against 24 / 3 / 19 for deck.gl 9.4.3, 5 / 4 / 4 for GSAP 3.15.1 and 5 / 3 / 3 for D3 7.9.2 (the last two moving SVG circles), 1200 x 650, middle of 3 moves. 3,143 dots: 59 / 60 / 58. 100,000 dots: 19 / 13 FPS, deck.gl 7 / 1. Fault found and fixed before release: a scene that ended by itself asked for one more picture per refresh each time (4 per refresh after three scenes, county map 58 to 40 FPS); a check now counts pictures per refresh. Moving 20,000 dots costs 0.4 to 0.9 ms of script per picture, so no WebAssembly. Not run: phones.
