#!/usr/bin/env node
/* Copyright (c) 2026 LFC Foundry. MIT License. */
'use strict';

var assert = require('assert');
var IOBench = require('../io-bench.js');
var pass = 0;

function test(name, fn) {
  return Promise.resolve().then(fn).then(function () {
    pass++;
    console.log('  ok ' + name);
  }, function (e) {
    console.error('  FAIL ' + name + ': ' + (e && e.stack || e));
    process.exitCode = 1;
  });
}
function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

function fakeBackend(options) {
  options = options || {};
  var state = { active: 0, maxActive: 0, created: 0, removed: 0, cleanupFailures: 0, sessions: [], writePayloads: [] };
  var backend = {
    capabilities: { id: 'test-memory', label: 'test memory store', maxQueueDepth: 4, workers: true,
      commitBoundary: 'in-memory write completion', semantics: 'Test fixture only; not storage performance.' },
    state: state,
    createRun: function (context) {
      var bytes = new Uint8Array(context.workload.fileBytes);
      var seed = null;
      state.created++;
      var session = {
        filename: options.artifactName || ('memory-' + state.created),
        prepare: function (patternSeed) {
          if (options.failPrepare) return Promise.reject(new Error('planted quota failure'));
          seed = patternSeed;
          for (var at = 0; at < bytes.length; at += context.workload.blockBytes) {
            bytes.set(IOBench.patternBlock(seed, at / context.workload.blockBytes, context.workload.blockBytes), at);
          }
        },
        readAt: function (offset, length) {
          state.active++;
          state.maxActive = Math.max(state.maxActive, state.active);
          return wait(options.latencyMs == null ? 1 : options.latencyMs).then(function () {
            state.active--;
            var result = bytes.slice(offset, offset + length);
            if (options.corruptReads) result[0] ^= 0xff;
            return result;
          });
        },
        writeAt: function (offset, data) {
          state.active++;
          state.maxActive = Math.max(state.maxActive, state.active);
          state.writePayloads.push(data.slice());
          return wait(options.latencyMs == null ? 1 : options.latencyMs).then(function () {
            state.active--;
            if (options.dropWrites) return data.length;
            if (options.corruptWrites) { var bad = data.slice(); bad[0] ^= 0xff; bytes.set(bad, offset); }
            else bytes.set(data, offset);
            return data.length;
          });
        },
        flush: function () { return Promise.resolve(); },
        close: function () { return Promise.resolve(); },
        cleanup: function () {
          if (options.failCleanup) { state.cleanupFailures++; return Promise.reject(new Error('planted cleanup failure')); }
          bytes.fill(0);
          state.removed++;
          return Promise.resolve(true);
        }
      };
      state.sessions.push(session);
      return Promise.resolve(session);
    }
  };
  return backend;
}

function workload(changes) {
  var base = { name: 'unit fixture', mode: 'read', access: 'sequential', fileBytes: 16384, blockBytes: 4096,
    durationMs: 80, warmupMs: 0, repetitions: 1, sampleIntervalMs: 100, queueDepth: 1, workers: 1, seed: 42 };
  Object.keys(changes || {}).forEach(function (key) { base[key] = changes[key]; });
  return base;
}

async function main() {
  console.log('io-bench ' + IOBench.version + ' (API ' + IOBench.apiVersion + ')');
  console.log('Workload validation and deterministic measurements');
  await test('normalizes defaults and preserves requested workload', function () {
    var value = IOBench.normalizeWorkload({ fileBytes: 16384, mode: 'mixed', readPercent: 67, queueDepth: 2 });
    assert.strictEqual(value.mode, 'mixed');
    assert.strictEqual(value.readPercent, 67);
    assert.strictEqual(value.queueDepth, 2);
    assert.strictEqual(value.repetitions, 3);
    assert.strictEqual(value.workers, 1);
  });
  await test('rejects invalid access patterns, block alignment, rate and queue values', function () {
    [
      { access: 'stride' }, { fileBytes: 8193 }, { blockBytes: 3000 },
      { queueDepth: 17 }, { workers: 5 }, { mode: 'mixed', readPercent: 101 },
      { maxIopsPerWorker: -1 }, { maxIopsPerWorker: 0.5 }, { durationMs: 0 }, { sampleIntervalMs: 10 }
    ].forEach(function (value) { assert.throws(function () { IOBench.normalizeWorkload(value); }, RangeError); });
  });
  await test('calculates exact percentiles and population variance independently', function () {
    var result = IOBench.summarize([4, 1, 3, 2]);
    assert.strictEqual(result.count, 4);
    assert.strictEqual(result.mean, 2.5);
    assert.strictEqual(result.variance, 1.25);
    assert.strictEqual(result.p50, 2.5);
    assert.strictEqual(result.p95, 3.8499999999999996);
    assert.strictEqual(result.p99, 3.9699999999999998);
    assert.strictEqual(IOBench.summarize(['x', NaN, Infinity]).count, 0);
  });
  await test('detects APIs without confusing unknown worker-only OPFS support with absence', function () {
    var caps = IOBench.supports({ navigator: { storage: { getDirectory: function () {} } }, Worker: function () {},
      Blob: function () {}, URL: { createObjectURL: function () {} }, indexedDB: { open: function () {} },
      showDirectoryPicker: function () {} });
    assert.strictEqual(caps.opfs, true);
    assert.strictEqual(caps.opfsSync, null);
    assert.strictEqual(caps.indexedDB, true);
    assert.strictEqual(caps.fileSystemAccessPicker, true);
  });
  await test('reports denied and unsupported directory permission states without throwing', async function () {
    var denied = await IOBench.authorizeDirectory({ queryPermission: function () { return Promise.resolve('prompt'); } });
    assert.strictEqual(denied.granted, false);
    assert.strictEqual(denied.state, 'prompt');
    var unsupported = await IOBench.requestDirectoryPermission({});
    assert.strictEqual(unsupported.granted, false);
    assert.strictEqual(unsupported.state, 'unsupported');
  });
  await test('plans quota-aware file sizes conservatively and records unavailable estimates', async function () {
    var base = IOBench.normalizeWorkload({ adaptiveSize: true, fileBytes: 8 * 1024 * 1024, blockBytes: 4096, workers: 2 });
    var planned = await IOBench.planAdaptiveSize(base, 'opfs-sync', { navigator: { storage: { estimate: function () {
      return Promise.resolve({ quota: 64 * 1024 * 1024, usage: 32 * 1024 * 1024 });
    } } } });
    assert.strictEqual(planned.fileBytes, 4 * 1024 * 1024);
    assert.strictEqual(planned.sizePlanning.reservedFraction, 0.75);
    assert.strictEqual(planned.requestedFileBytes, 8 * 1024 * 1024);
    var unchanged = await IOBench.planAdaptiveSize(base, 'opfs-sync', { navigator: { storage: {} } });
    assert.strictEqual(unchanged.fileBytes, base.fileBytes);
    assert.strictEqual(unchanged.sizePlanning.mode, 'estimate-unavailable');
    var capped = await IOBench.planAdaptiveSize({ adaptiveSize: true, fileBytes: 512 * 1024 * 1024, blockBytes: 4096, workers: 4 },
      'opfs-sync', { navigator: { storage: {} } });
    assert.strictEqual(capped.fileBytes * capped.workers, 512 * 1024 * 1024);
  });
  await test('does not expose an adaptive-size planning bypass to callers', function () {
    assert.throws(function () {
      IOBench.normalizeWorkload({ adaptiveSize: true, fileBytes: 512 * 1024 * 1024, blockBytes: 4096, workers: 4 });
    }, RangeError);
    assert.throws(function () {
      IOBench.normalizeWorkload({ adaptiveSize: true, fileBytes: 512 * 1024 * 1024, blockBytes: 4096, workers: 4 }, true);
    }, RangeError, 'an extra public argument must not bypass allocation safety');
    var backend = fakeBackend({ latencyMs: 0 });
    return IOBench.run(workload({ adaptiveSize: true, fileBytes: 4096, durationMs: 20 }),
      { backend: backend, _ioBenchSizePlanned: true }).then(function (result) {
        assert.strictEqual(result.status, 'completed');
        assert.strictEqual(result.workload.sizePlanning.mode, 'custom-backend-no-estimate');
      });
  });
  await test('starts only one custom-backend worker when the global target is one', function () {
    return IOBench.run(workload({ workers: 4, targetOperations: 1, durationMs: 20, warmupMs: 0 }),
      { backend: fakeBackend({ latencyMs: 0 }) }).then(function (result) {
        assert.strictEqual(result.status, 'completed');
        assert.strictEqual(result.execution.requestedWorkerCount, 4);
        assert.strictEqual(result.execution.workerCount, 1);
        assert.strictEqual(result.workload.workers, 4);
      });
  });

  console.log('Backend-neutral workload engine');
  await test('runs a sequential read, validates all operation data, samples intervals, and cleans up', function () {
    var backend = fakeBackend();
    return IOBench.runLocal(workload(), backend).then(function (result) {
      assert.strictEqual(result.status, 'completed');
      assert.strictEqual(result.execution.executionContext, 'caller context');
      assert.ok(result.totals.read.operations > 0);
      assert.strictEqual(result.integrity.passed, true);
      assert.strictEqual(result.integrity.readOperationsChecked, result.totals.read.operations);
      assert.strictEqual(result.cleanup.created, 1);
      assert.strictEqual(result.cleanup.removed, 1);
      assert.deepStrictEqual(result.cleanup.artifactsRemaining, []);
      assert.strictEqual(backend.state.removed, 1);
      assert.ok(result.samples[0].intervals.length > 0);
      assert.ok(result.samples[0].intervals[0].endMs >= 80);
      assert.ok(result.samples[0].elapsedMs >= 80, 'measured wall time includes draining and in-phase integrity checks');
      assert.ok(result.execution.measuredElapsedMs <= result.execution.elapsedMs);
      assert.ok(result.totals.read.iops > 0);
    });
  });
  await test('uses a short pilot to adapt duration toward a requested operation count', function () {
    var backend = fakeBackend({ latencyMs: 1 });
    return IOBench.runLocal(workload({ durationMs: 500, warmupMs: 100, targetOperations: 20, minDurationMs: 10 }), backend).then(function (result) {
      var plan = result.samples[0].durationPlanning;
      assert.strictEqual(plan.mode, 'pilot-target');
      assert.strictEqual(plan.targetOperations, 20);
      assert.ok(plan.pilotOperations > 0);
      assert.ok(plan.selectedDurationMs >= 10 && plan.selectedDurationMs < 500);
      assert.strictEqual(result.status, 'completed');
    });
  });
  await test('uses the whole measured drain span as the final interval denominator', function () {
    var backend = fakeBackend({ latencyMs: 35 });
    return IOBench.runLocal(workload({ durationMs: 10, warmupMs: 0, sampleIntervalMs: 100 }), backend).then(function (result) {
      var interval = result.samples[0].intervals[result.samples[0].intervals.length - 1];
      assert.ok(interval.endMs > 10, 'the in-flight read should complete after the deadline');
      var span = interval.endMs - interval.startMs;
      assert.ok(span > 10);
      assert.ok(Math.abs(interval.read.iops - interval.read.operations * 1000 / span) < 1e-9);
    });
  });
  await test('runs random mixed operations at bounded queue depth and verifies overwritten blocks', function () {
    var backend = fakeBackend({ latencyMs: 2 });
    return IOBench.runLocal(workload({ mode: 'mixed', access: 'random', readPercent: 50, durationMs: 160,
      queueDepth: 3, repetitions: 2 }), backend).then(function (result) {
      assert.strictEqual(result.status, 'completed');
      assert.ok(result.samples.length === 2);
      assert.ok(result.totals.read.operations > 0);
      assert.ok(result.totals.write.operations > 0);
      assert.ok(result.integrity.writeBlocksChecked > 0);
      assert.strictEqual(result.integrity.passed, true);
      assert.strictEqual(backend.state.maxActive, 3);
      assert.strictEqual(result.cleanup.created, 2);
      assert.strictEqual(result.cleanup.removed, 2);
      var readLatency = result.totals.read.latency;
      assert.strictEqual(readLatency.count, result.totals.read.operations);
      assert.strictEqual(readLatency.histogram.length, 512);
      assert.strictEqual(readLatency.histogram.reduce(function (sum, count) { return sum + count; }, 0), readLatency.count);
      assert.ok(result.totals.read.latency.p99Ms >= result.totals.read.latency.p50Ms);
      assert.ok(result.totals.read.latency.varianceMs2 >= 0);
    });
  });
  await test('uses a per-worker IOPS ceiling instead of queue depth as a fake rate control', function () {
    var backend = fakeBackend({ latencyMs: 0 });
    return IOBench.runLocal(workload({ durationMs: 180, maxIopsPerWorker: 20 }), backend).then(function (result) {
      assert.ok(result.totals.read.operations <= 6, 'expected about 3.6 operations at 20 IOPS over 180 ms');
      assert.ok(result.totals.read.operations >= 2);
    });
  });
  await test('detects corrupted reads, marks the result failed, and still removes the session', function () {
    var backend = fakeBackend({ corruptReads: true });
    return IOBench.runLocal(workload(), backend).then(function (result) {
      assert.strictEqual(result.status, 'failed');
      assert.strictEqual(result.integrity.passed, false);
      assert.strictEqual(result.integrity.failures, 1);
      assert.strictEqual(result.cleanup.removed, 1);
    });
  });
  await test('verifies measured writes after timing and detects stored corruption', function () {
    var backend = fakeBackend({ corruptWrites: true });
    return IOBench.runLocal(workload({ mode: 'write', durationMs: 20 }), backend).then(function (result) {
      assert.strictEqual(result.status, 'failed');
      assert.strictEqual(result.integrity.passed, false);
      assert.strictEqual(result.integrity.failures, 1);
      assert.strictEqual(result.cleanup.removed, 1);
    });
  });
  await test('rejects a backend that reports measured writes complete without storing them', function () {
    var backend = fakeBackend({ dropWrites: true, latencyMs: 0 });
    return IOBench.runLocal(workload({ mode: 'write', fileBytes: 4096, durationMs: 20, warmupMs: 0 }), backend).then(function (result) {
      assert.ok(backend.state.writePayloads.length > 0);
      assert.strictEqual(result.status, 'failed');
      assert.strictEqual(result.integrity.passed, false);
      assert.strictEqual(result.integrity.failures, 1);
      assert.match(result.samples[0].error, /Write verification failed/);
    });
  });
  await test('changes the deterministic payload on repeated measured writes to one block', function () {
    var backend = fakeBackend({ latencyMs: 0 });
    return IOBench.runLocal(workload({ mode: 'write', fileBytes: 4096, durationMs: 20, warmupMs: 0 }), backend).then(function (result) {
      assert.strictEqual(result.status, 'completed');
      assert.ok(backend.state.writePayloads.length > 1);
      var first = backend.state.writePayloads[0];
      assert.ok(backend.state.writePayloads.some(function (data) {
        return data.some(function (byte, index) { return byte !== first[index]; });
      }), 'repeated writes must use distinct payloads');
    });
  });
  await test('times synchronous backend calls before queued Promise continuations run', function () {
    var originalNow = global.performance.now;
    var clock = 0;
    var storage = new Uint8Array(4096);
    global.performance.now = function () { return clock++; };
    var backend = { capabilities: { id: 'sync-test', maxQueueDepth: 2, workers: true }, createRun: function () {
      return Promise.resolve({
        prepare: function (seed) { storage.set(IOBench.patternBlock(seed, 0, 4096)); },
        readAt: function () {
          Promise.resolve().then(function () { clock += 100; });
          return storage.slice();
        },
        writeAt: function (offset, data) { storage.set(data, offset); return data.length; },
        flush: function () { return Promise.resolve(); }, close: function () { return Promise.resolve(); }, cleanup: function () { return Promise.resolve(true); }
      });
    } };
    return IOBench.runLocal(workload({ mode: 'read', fileBytes: 4096, blockBytes: 4096, durationMs: 20, queueDepth: 2 }), backend).then(function (result) {
      assert.strictEqual(result.status, 'completed');
      assert.ok(result.totals.read.latency.maxMs < 10, 'Promise continuation delay must not be included in synchronous call latency');
    }).finally(function () { global.performance.now = originalNow; });
  });
  await test('clears progress timers on success, cancellation and failure', async function () {
    var nativeSetTimeout = global.setTimeout;
    var nativeClearTimeout = global.clearTimeout;
    var active = new Set();
    global.setTimeout = function (fn, delay) {
      var id = nativeSetTimeout(function () { active.delete(id); fn(); }, delay);
      active.add(id);
      return id;
    };
    global.clearTimeout = function (id) { active.delete(id); return nativeClearTimeout(id); };
    async function assertCleared(options, signal) {
      var config = workload({ durationMs: 10, warmupMs: 0, sampleIntervalMs: 100 });
      var result = await IOBench.runLocal(config, fakeBackend(options), { signal: signal, onProgress: function () {} });
      assert.ok(result.status === 'completed' || result.status === 'stopped' || result.status === 'failed');
      assert.strictEqual(active.size, 0, 'all timers must be cleared after ' + result.status);
    }
    try {
      await assertCleared({ latencyMs: 0 });
      var controller = new AbortController();
      var abortTimer = nativeSetTimeout(function () { controller.abort(); }, 5);
      await assertCleared({ latencyMs: 2 }, controller.signal);
      nativeClearTimeout(abortTimer);
      await assertCleared({ corruptReads: true, latencyMs: 0 });
    } finally {
      global.setTimeout = nativeSetTimeout;
      global.clearTimeout = nativeClearTimeout;
    }
  });
  await test('reports cleanup failure without claiming removal', function () {
    var backend = fakeBackend({ failCleanup: true });
    return IOBench.runLocal(workload({ durationMs: 20 }), backend).then(function (result) {
      assert.strictEqual(result.status, 'partial');
      assert.strictEqual(result.cleanup.created, 1);
      assert.strictEqual(result.cleanup.removed, 0);
      assert.strictEqual(result.cleanup.failed, 1);
      assert.deepStrictEqual(result.cleanup.artifactsRemaining, ['memory-1']);
    });
  });
  await test('reports setup quota failure and still cleans its allocated artifact', function () {
    var backend = fakeBackend({ failPrepare: true });
    return IOBench.runLocal(workload({ durationMs: 20 }), backend).then(function (result) {
      assert.strictEqual(result.status, 'failed');
      assert.match(result.samples[0].error, /quota/);
      assert.strictEqual(result.cleanup.created, 1);
      assert.strictEqual(result.cleanup.removed, 1);
    });
  });
  await test('does not silently claim multiple workers in the local-only runner', function () {
    return IOBench.runLocal(workload({ workers: 2 }), fakeBackend()).then(function () {
      throw new Error('runLocal should reject multiple workers');
    }, function (e) { assert.match(e.message, /runLocal executes one worker only/); });
  });
  await test('requires the browser runner for quota-aware sizing instead of silently ignoring it', function () {
    return IOBench.runLocal(workload({ adaptiveSize: true }), fakeBackend()).then(function () {
      throw new Error('adaptive sizing should require run()');
    }, function (e) { assert.match(e.message, /adaptiveSize requires run\(\)/); });
  });
  await test('honors cancellation and cleans up the active test file', function () {
    var backend = fakeBackend({ latencyMs: 2 });
    var controller = new AbortController();
    setTimeout(function () { controller.abort(); }, 15);
    return IOBench.runLocal(workload({ durationMs: 120 }), backend, { signal: controller.signal }).then(function (result) {
      assert.strictEqual(result.status, 'stopped');
      assert.strictEqual(result.cleanup.created, 1);
      assert.strictEqual(result.cleanup.removed, 1);
    });
  });

  console.log('Passed ' + pass + ' cases.');
  if (process.exitCode) process.exitCode = 1;
}

main().catch(function (e) {
  console.error(e && e.stack || e);
  process.exitCode = 1;
});
