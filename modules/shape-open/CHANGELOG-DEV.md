# shape-open developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2027-01-02

### Quick
First version: `openText`, `openShapefile`, `fromGeoPackage`, `toRows`, `toGeoJSON`.

### Details
Everything comes back in longitude and latitude. KML styles and heights are dropped.

### Deep
Requested by the owner. First version. Used by the LFC-Gatlas map since 2027.01.02.1043 and by the LFCP Workbench. Speed not measured. On 26 files never seen before, 24 opened and were read right on the first try (the whole chain with place-finder). Handoff with the full test list: maps-module/open-any-2027.01.02/HANDOFF-open-any.md.
