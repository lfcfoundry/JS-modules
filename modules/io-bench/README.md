# io-bench

**Version 1.0.1 · API 1**

**Tested in:** ungoogled Chromium 156.0.8078.79-1, Firefox 158.0 and WebKitGTK 2.54.5 (all passed; WebKitGTK had no OPFS)

IOBench runs repeatable read, write and mixed workloads against browser storage APIs. It reports browser API operation timings, payload throughput, IOPS, latency distributions, integrity checks and backend limits; it does not measure raw physical disk speed.

## What it is and how it works

IOBench is an independent workload engine for browser applications and other LFC Foundry tools. It separates workload scheduling, storage sessions, timing and result reporting. Its built-in backends are OPFS synchronous access handles in dedicated workers, OPFS asynchronous file operations, user-selected directory files through the File System Access API, and IndexedDB block records. Applications can also provide a backend adapter.

## Why it exists

FIO is a useful reference for workload ideas such as block size, access pattern, read/write mix, runtime, parallel jobs and latency percentiles. Browser storage does not expose native device queues, direct I/O or stable physical flush guarantees, so a browser benchmark needs to label each storage API's own behavior instead of claiming FIO equivalence.

## Use

Copy `io-bench.js` and include it from a secure-context page. It has no runtime dependencies or network requests.

```html
<script src="io-bench.js"></script>
<script>
IOBench.run({
  name: 'mixed sample', mode: 'mixed', readPercent: 70, access: 'random',
  fileBytes: 16 * 1024 * 1024, blockBytes: 4096,
  durationMs: 2000, warmupMs: 250, repetitions: 3,
  sampleIntervalMs: 250, queueDepth: 1, workers: 2, seed: 42
}, { backend: 'opfs-sync' }).then(function (result) {
  console.log(result);
}, function (error) {
  console.error(error);
});
</script>
```

`run()` uses dedicated workers for built-in backends. OPFS synchronous handles require a dedicated worker; when Blob workers are unavailable, it rejects rather than silently changing execution context. An async backend may use an explicitly requested main-thread fallback (`allowMainThreadFallback: true`); the result labels it. A fallback can block the page and is not equivalent to worker execution.

The `demo.html` page shows capability detection, backend-specific restrictions, progress, results and recovery of leftover benchmark artifacts.

## API

### `IOBench.run(workload, options)`

Returns a Promise for a structured result. Options:

| Option | Meaning |
|---|---|
| `backend` | `opfs-sync` (default), `opfs-async`, `indexeddb`, `{ kind: 'file-system-access', options: { directory } }`, or a custom adapter. |
| `backendOptions` | Options passed to a named built-in backend. |
| `signal` | An `AbortSignal`; completed operations drain, files are cleaned up, and status is `stopped`. A worker crash can still leave an artifact. |
| `onProgress(event)` | Receives setup and measurement progress events. |
| `allowMainThreadFallback` | Explicitly permit asynchronous backends to run on the page thread if Blob workers are unavailable. |

### Workload fields

| Field | Default | Limits and meaning |
|---|---:|---|
| `name` | `browser-storage-workload` | Label, up to 80 characters. |
| `mode` | `read` | `read`, `write` or `mixed`. |
| `readPercent` | `50` | Requested read share for `mixed`; actual counts are reported. |
| `access` | `random` | `random` block selection or a wrapping `sequential` scan. |
| `fileBytes` | 16 MiB | 512 bytes to 512 MiB per worker; total allocated test files are capped at 512 MiB. Must divide evenly by block size. IndexedDB is capped at 128 MiB and 65,536 blocks per worker. |
| `adaptiveSize` | `false` | When `true`, `run()` uses `navigator.storage.estimate()` for OPFS and IndexedDB and allocates at most 25% of estimated free origin quota, divided among workers and bounded by backend caps. It never increases the requested size. The estimate can be absent or stale and does not guarantee allocation; `sizePlanning` records what happened. User-selected directories and custom adapters do not get a quota-based adjustment, but hard module/backend limits still apply. |
| `blockBytes` | 4096 | Power of two from 512 bytes to 1 MiB. |
| `durationMs` | 2000 | Measured phase, 10 ms to 120 seconds. |
| `targetOperations` | `0` | `0` keeps a fixed duration. A positive count runs a short uncounted pilot and selects a measured duration between `minDurationMs` and `durationMs` to aim for that many total operations per repetition, distributed across all active workers. Remainder operations go to the first workers; if the target is smaller than `workers`, only that many workers start. Backend speed can change after the pilot, so the target is not guaranteed; each worker sample reports its allocated target, pilot and chosen duration, and the run workload retains the global target. |
| `minDurationMs` | up to 500 | Lower bound for pilot-selected duration; must be 10 ms through `durationMs`. |
| `warmupMs` | 250 | Untallied warmup, 0 to 30 seconds. |
| `repetitions` | 3 | 1 to 9; each repetition uses a fresh file and deterministic pattern. |
| `sampleIntervalMs` | 250 | Interval rows, 100 ms to 60 seconds. |
| `queueDepth` | 1 | Maximum outstanding backend operations per worker, from 1 to 16 where supported. This is an API-operation limit, not a device queue depth. |
| `workers` | 1 | Independent dedicated workers and files, from 1 to 4. |
| `maxIopsPerWorker` | 0 | Optional request-rate ceiling per worker; `0` means unlimited. It schedules operation starts and is not a bandwidth limit. |
| `seed` | 1 | Reproducible starting seed. Worker and repetition seeds are derived from it. |
| `verifyWrites` | `true` | Read back each distinct block written in the measured phase after timing and verify a versioned measured-write pattern, distinct from setup and warmup data. |

The result includes per-repetition and total read/write operation counts, payload bytes, IOPS, bytes per second, latency summaries, interval samples, execution-context and worker data, backend capability and commit-boundary descriptions, integrity status, size-planning metadata, duration-planning metadata, and cleanup counts. Local custom-adapter runs are labeled `caller context`; built-in runs identify their dedicated workers, and an explicitly allowed fallback is labeled `main-thread fallback`. Latency summaries retain fixed-size logarithmic histograms (1/16-octave buckets), so percentile values are estimates and memory use does not grow with operation count. The standalone `summarize(values)` helper provides exact interpolated percentiles and population variance for a supplied finite list.

### Browser backends

| Backend | Operation measured | Concurrency | Important limit |
|---|---|---|---|
| `opfs-sync` | Positioned synchronous access-handle read/write in a dedicated worker; writes are flushed at repetition end. | Queue depth 1; multiple dedicated workers use separate files. | Requires OPFS and a dedicated worker. Flush is not proof of physical-media durability. |
| `opfs-async` | Reads a fresh file snapshot; each positioned write opens a writable stream and awaits close. | Queue depth 1; multiple dedicated workers use separate files. | Per-write stream creation and close are included in write latency. |
| `file-system-access` | Same snapshot reads and per-write stream close, in a directory selected by the user. | Queue depth 1; multiple dedicated workers use separate files. | Requires a secure context, user selection and read/write permission. Browser support is not universal. |
| `indexeddb` | One keyed record per block, with each read/write waiting for transaction completion. | Up to 16 API operations; multiple workers use separate run IDs. | This measures IndexedDB record transactions, not file I/O. Limits: 128 MiB and 65,536 blocks per worker. |

### Browser qualification matrix

The qualification page checks backend operations, adaptive planning metadata, global target allocation across 1, 2 and 4 workers, read/write integrity, worker and queue limits, cancellation and artifact cleanup, standalone demo loading, page errors and network independence. It does not compare performance. Run one browser at a time with `node modules/io-bench/test/qualify-browser.js <chromium|firefox|webkit>` after reading the current browser pins in the private knowledge-base branch.

| Browser build / qualification | OPFS synchronous and asynchronous | IndexedDB | File System Access | Evidence |
|---|---|---|---|---|
| Ungoogled Chromium 156.0.8078.79-1 (1.0.1) | Passed; sync used two independent workers. | Passed with three in-flight operations. | Picker and writable-file APIs were detected; actual selection and writes need a user gesture and were not automated. | Backend integrity, cancellation cleanup and standalone demo checks passed. Global targets passed with 1, 2 and 4 workers, including a target smaller than the requested worker count. No external requests or page errors. |
| WebKitGTK 2.54.5 (1.0.1) | OPFS was unavailable under the automated driver, so both were skipped. | Passed with three in-flight operations, plus cancellation cleanup. | Picker and writable-file APIs were not detected. | Standalone demo loaded; no external requests or page errors (2026.12.24). |
| Firefox 158.0 (1.0.1) | Passed; sync used two independent workers. | Passed with three in-flight operations, plus cancellation cleanup. | No file picker, so not available as a user would pick it. | Global targets passed with 1, 2 and 4 workers; no external requests (2026.12.24). |
| Safari and mobile browsers | Not tested. | Not tested. | Not tested. | WebKitGTK does not establish Safari or iOS behavior. |

The passing browser checks are correctness qualifications only. Operation counts from these short tests are not published as benchmark results. They do not validate private browsing, actual quota exhaustion, power-loss recovery or all device-specific restrictions.

Use `supports(scope)` for capability hints; `opfsSync` is `null` on a page because the handle is worker-only. Runtime backend creation remains authoritative. Use `authorizeDirectory(handle)` and call `requestDirectoryPermission(handle)` only from a user action when needed. `listArtifacts(kind, options)` reports files or IndexedDB run groups matching IOBench's private names. `cleanupArtifacts(kind, options, names)` deletes only the supplied names after checking their IOBench name pattern; inspect the list before asking users to remove data.

`patternBlock(seed, blockIndex, blockBytes)` creates the deterministic setup bytes used by built-in sessions. Measured writes use changing, versioned payloads that cannot be confused with setup data; repeated writes to one block therefore change the bytes. `matchesPattern(bytes, seed, blockIndex, blockBytes)` checks setup data. Custom adapters should use `patternBlock()` in `prepare()`; write payloads arrive through `writeAt()` and must be stored as supplied.

`planAdaptiveSize(workload, backend, scope)` returns a Promise for a normalized workload with `sizePlanning` metadata. The optional `scope` argument supports tests and embedded environments; ordinary pages can omit it. Planning does not allocate storage, and the estimate is not a reservation.

### Custom storage adapters

Pass an adapter to `run()` for a single worker, or use `runLocal()` directly. An adapter has `createRun(context)` and may expose `capabilities`; each session provides:

```js
{
  filename: 'optional-recovery-name',
  prepare: function (seed) { /* return Promise */ },
  readAt: function (byteOffset, byteLength) { /* Promise<Uint8Array> */ },
  writeAt: function (byteOffset, bytes) { /* Promise */ },
  flush: function () { /* Promise */ },
  close: function () { /* Promise */ },
  cleanup: function () { /* Promise<boolean> */ }
}
```

`prepare(seed)` must fill every workload block with `IOBench.patternBlock(seed, blockIndex, blockBytes)` semantics. Reads must resolve to exactly one requested block. Writes must store the supplied bytes and resolve only when the adapter's documented operation boundary has completed; writing an unchanged setup pattern is an integrity failure. `capabilities` should identify the backend, queue limit, maximum file size and block count, whether separate workers/files are supported, and its commit boundary. `runLocal()` keeps the same workload accounting and integrity checks but does not create a worker; do not describe a custom adapter as worker-isolated unless it is.

### Integrity, timing and cleanup

Before each repetition, the entire test file is initialized with a reproducible per-block pattern. Measured reads are verified as part of each operation; that CPU check occurs after the backend promise resolves and is outside the reported operation latency. Measured writes are read back after the timed phase and are not included in throughput. The output records write verification time and checked blocks.

Operation latency starts just before a backend call and ends when its documented Promise resolves or its synchronous call returns. Synchronous end timestamps are captured before Promise continuation overhead. Pattern generation before the call and in-phase read validation after it are excluded from operation latency but remain inside measured workload wall time. Throughput divides completed payload bytes by that wall time, so CPU and scheduling overhead affect the rate. Setup, initial file fill, warmup, post-run write verification and cleanup are outside the measured denominator. Each interval rate uses its elapsed span; if in-flight operations complete after the workload deadline, the final interval extends through the last completion so drain operations are not divided by an artificially short planned span.

The browser, OS and device caches are uncontrolled. OPFS sync writes, file-writable stream closes and IndexedDB transaction completion have different meanings and costs. None of them is a raw-device measurement or a guaranteed physical flush. Browser quota and eviction policies vary; file-size limits are safety bounds, not a promise that the browser has that much free space. Quota, permission, unsupported API and transaction failures reject or produce a failed/partial result and cleanup is attempted. After process or worker termination, call `listArtifacts()` and review exact names before cleanup.

## How it compares

| Capability | IOBench | FIO |
|---|---|---|
| Workload definitions | Read/write/mixed, sequential/random, block size, duration, warmup, repetitions, queue limit, worker files and optional IOPS ceiling. | Much broader job files, engines, offsets, rates, time windows, job clones and platform-specific options. |
| Storage semantics | Browser APIs and their explicit commit boundaries; no direct device access. | Native engines can expose operating-system and device behavior, including direct I/O where supported. |
| Concurrency | Dedicated workers with separate files; outstanding promise count is backend-limited. | Job concurrency and engine queue depth, with OS/device queues available to native engines. |
| Statistics | Counts, payload throughput, IOPS, variance and approximate p50/p95/p99 latency from bounded histograms. | Broad output/reporting, latency distributions and many advanced statistics. |
| Integrity | Deterministic test blocks; verifies measured reads and distinct written blocks. | Verification and data-pattern options depend on the selected engine and job. |
| Runtime | Standalone browser JavaScript, no network or executable. | Native application; this module does not call or embed FIO. |

IOBench implements a useful subset of FIO's workload vocabulary, not its engine model or result equivalence. No comparative speed claims are made. Browser analytical packages are not substitutes for storage workload engines; this module does not duplicate their query features.

## Prior art and credits

The workload vocabulary is informed by the public [FIO documentation](https://fio.readthedocs.io/en/latest/fio_doc.html). No FIO source code is copied or linked at runtime. FIO is GPL-2.0; this independent module is MIT licensed. Backend behavior follows browser platform documentation for [OPFS synchronous access handles](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemSyncAccessHandle), [writable file streams](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemWritableFileStream/write) and [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API). Deterministic patterns, scheduling, integrity checks and result aggregation are independently implemented here.

## Limits

- Results describe the selected API boundary, not physical storage speed, durability or browser-cache-free performance.
- There is no direct-I/O mode, native filesystem engine, fsync guarantee, io_uring, device queue inspection or disk cache control.
- OPFS synchronous mode is single-operation per worker. File writable-stream modes include open/close costs; IndexedDB is a record benchmark.
- Browser API availability, quotas, persistence, permission lifetime, worker support and mobile behavior differ. A capability probe does not prove an operation will succeed.
- Background tab throttling, timer precision reduction, power management and device contention affect duration and repeatability. No outlier is silently dropped.
- Workers use one distinct file per worker; this does not model shared-file contention. No stride patterns, multiple jobs per worker, fsync-per-operation switch, trim, file-system metadata tests or crash-resilient journal are implemented.
- The 512 MiB total allocation cap and per-backend caps are safeguards; they do not measure free quota in advance.
- Automated tests use a fake in-memory backend unless the browser qualification page is run. Unit test passes do not establish browser compatibility or performance.
- WebAssembly is not used: storage calls must remain in browser APIs, and this first version has not established a CPU bottleneck that justifies adding a compiled helper.

## For AI agents

Read this README before using the module. Preserve the distinction between browser API latency and physical disk speed, keep backend semantics in result metadata, and do not infer browser support from untested capability detection. Add tests for any changed result meaning, cleanup path or API limit. Never delete files outside exact IOBench artifact names.
