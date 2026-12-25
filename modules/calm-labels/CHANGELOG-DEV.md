# calm-labels developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2026-12-24

### Quick
New module: CalmLabels() for dots you place yourself, CalmLabels.map() for a map that pans and zooms.

### Details
Names that come and leave within a second, middle of three trips over 8,000 places: 4.0 a second, MapLibre GL JS 6.23.1 39. Names touching: 0% of pictures against 32%. Names showing at once: 51 against 64. Work per picture: 2.9 ms in Firefox 158, 1.5 ms in ungoogled Chromium 156, 1.7 ms in WebKitGTK 2.54.5.

### Deep
Two rules came last and only apply to maps: showing names are judged before newcomers, and the 12 most important places in view may glide to a free side of their dot. Together with looking further ahead they cut names that leave within a second from 7.4 to 3.9 a second over five trips, two of them never tuned on, for 2% fewer names on screen (5% on the worst trip). Letting every name glide was tried and dropped: 6 to 8 glides a second, more movement than it saved.
