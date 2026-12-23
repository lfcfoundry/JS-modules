# io-bench developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 1.0.1 · API 1 · 2026-12-13

### Quick
Write verification now distinguishes measured writes from setup data. No public method or parameter was added or removed.

### Details
API 1. A run-wide `targetOperations` total is divided across active workers for each repetition; synchronous-call latency ends before Promise continuation overhead; drain completions use the full final interval; caller options cannot bypass adaptive allocation limits; and progress timers are cleared on all exits. The 24-case Node suite passed. Ungoogled Chromium 156.0.8078.79-1 passed OPFS sync/async and IndexedDB qualification, including target allocation across one, two and four workers. Firefox 158.0 and WebKitGTK 2.52.6 were not qualified in this environment. No performance result was measured.

### Deep
Measured writes now use per-block versioned payloads distinct from the deterministic setup and pilot patterns. Read verification accepts known setup or issued write versions during concurrent work; post-run verification requires a measured-phase version, so a successful no-op adapter write cannot pass against untouched setup bytes. Each write generates fresh bytes. Rate samples extend the last interval through drain completion. `targetOperations` is split across effective workers; when the positive target is below the requested worker count, only the target number of workers starts, including local custom-backend and main-thread fallback execution. Adaptive planning is now private to `run()` and public normalization preserves the aggregate allocation cap. Synchronous backend results are timed as soon as the call returns, then the next issue is queued to prevent unbounded recursion. Progress timeout handles are retained and cleared during finish. The 24-case Node suite and filtered `tests/kits.js` step passed. Pinned ungoogled Chromium 156.0.8078.79-1 passed OPFS sync/async, IndexedDB, cancellation cleanup and global-target allocation checks. An attempted local Firefox executable reported 162.0 and is not counted against the 158.0 pin; WebKitGTK's archive was not extracted. No performance benchmark was run.

## 1.0.0 · API 1 · 2026-12-13

### Quick
IOBench adds a browser-native workload engine and four storage backends; first release, with no existing API compatibility changes.

### Details
API 1. Four backends plus custom adapters; options cover access pattern, read/write mix, block and file size, fixed duration or pilot-selected operations, warmup, repetitions, per-worker rate and bounded queue depth. Results report execution context so local adapters are not mislabeled as worker-isolated. The 17-case Node suite passed. Chromium 156.0.8078.79-1 passed OPFS sync/async and IndexedDB; WebKitGTK 2.52.6 passed IndexedDB. No speed comparison was measured.

### Deep
IOBench introduces four browser storage backends, reusable workloads and custom adapters. It supports read, write and mixed sequential/random access, block sizing, warmup, repetitions, duration or pilot-selected operation targets, bounded concurrency, optional per-worker IOPS ceilings, deterministic integrity patterns, bounded latency histograms, and structured API-specific results. Results label execution context for caller-run adapters, dedicated-worker runs and explicit main-thread fallback. Defaults are read/random, 16 MiB, 4 KiB blocks, 2 seconds, 250 ms warmup, 3 repetitions, queue depth 1, one worker and write verification. The 17-case Node suite passed, including statistics calculations, concurrency, integrity corruption, quota/setup failures, cleanup failure and cancellation. Pinned ungoogled Chromium 156.0.8078.79-1 qualified OPFS synchronous and asynchronous backends plus IndexedDB; two-worker sync, queue-depth-three IndexedDB, integrity, cancellation cleanup and offline demo checks passed. WebKitGTK 2.52.6 qualified IndexedDB, queue-depth-three, integrity, cancellation cleanup and offline demo checks; OPFS, File System Access and quota estimates were unavailable. No external requests or page errors occurred. Firefox 158.0 was not tested because the available executable reported 162.0b4; Safari, mobile and manual user-selected directory permission flows were not tested. These are correctness qualifications, not benchmark results. No speed measurements were made and no comparative performance claim is established. FIO source code is not copied or run; this module implements an independent browser-appropriate subset and does not claim native FIO equivalence.
