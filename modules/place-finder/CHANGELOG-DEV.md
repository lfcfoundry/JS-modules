# place-finder developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2027-01-02

### Quick
First version: `make`, then `table` and `words`.

### Details
Needs geo-join.js and own-data.js from its folder, and the lists in `data/` (2.5 MB in all, 1.2 MB without the outlines).

### Deep
Requested by the owner. First version. Used by the LFC-Gatlas map since 2027.01.02.1043 and by the LFCP Workbench. Speed not measured. On 26 files never seen before, 24 opened and were read right on the first try (the whole chain with place-finder). Handoff with the full test list: maps-module/open-any-2027.01.02/HANDOFF-open-any.md.
