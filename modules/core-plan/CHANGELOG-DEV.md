# core-plan developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 1.1.0 · API 1 · 2026-12-13

### Quick
Adds opt-in allowZero: true; default plans continue to use at least one helper.

### Details
With allowZero: true, an empty CPU or half-memory budget returns workers and duckThreads at 0 and sweep [0]. The result label requires a main-thread fallback. Node 1,813 checks, 1,512 copy-parity checks; Chromium 156, 9 checks.

### Deep
core-plan adds allowZero: true for callers that can run the work on the main thread when no safe helper fits the core reserve or half-memory budget. This is opt in; default plans still return at least one helper. A zero-worker result has workers 0, duckThreads 0, sweep [0], and a label that says a main-thread fallback is required. The Node suite passed 1,813 checks and all 1,512 checks across eight embedded planner copies still agree with the default plan. The pinned ungoogled Chromium 156 browser suite passed 9 checks, including the zero-worker result and unchanged default. Firefox 158.0 and WebKitGTK 2.52.6 were not run. Timing was not measured; this is a capacity and correctness option.

## 1.0.0 · API 1 · 2026-11-26
- Quick: new module. `plan()`, `detect()`, `lastRun`.
- Details: workers = min(cores - keepFree, half of memory / workerMB, 8), at least 1; cores = threads / 2 from 8 threads up. 1,809 Node checks; browser check passes in ungoogled Chromium 156, Firefox 158 and WebKitGTK 2.52.6.
- Deep: drafted by the tester sweep (2026-11-26) after a tester with a fixed 15-helper sweep crashed Firefox on a 4-core, 8-thread laptop.
