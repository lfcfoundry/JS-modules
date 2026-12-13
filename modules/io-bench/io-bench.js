/*!
 * io-bench.js: browser-native, workload-driven storage I/O measurements.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 1.0.1 (API 1)
 *
 * IOBench.run({ access: 'random', mode: 'mixed', readPercent: 70,
 *   fileBytes: 16 * 1024 * 1024, blockBytes: 4096, durationMs: 2000 },
 *   { backend: 'opfs-sync', workers: 2 });
 *
 * Results describe browser API operations and their commit boundaries. They are
 * not raw-device measurements and do not claim native FIO equivalence.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, factory);
  else root.IOBench = factory(root, factory);
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root, moduleFactory, workerBootstrap) {
  'use strict';

  var VERSION = '1.0.1';
  var API_VERSION = 1;
  var MAX_FILE_BYTES = 512 * 1024 * 1024;
  var MAX_TOTAL_BYTES = 512 * 1024 * 1024;
  var MIN_BLOCK_BYTES = 512;
  var MAX_BLOCK_BYTES = 1024 * 1024;
  var MAX_WORKERS = 4;
  var MAX_DEPTH = 16;
  var MAX_REPETITIONS = 9;
  var MIN_INTERVAL_MS = 100;
  var HISTOGRAM_BUCKETS = 512;
  var ARTIFACT_PREFIX = 'lfc-io-bench-';
  var IDB_NAME = 'lfc-io-bench-v1';
  var IDB_STORE = 'blocks';

  function error(name, message) {
    var e = new Error(message);
    e.name = name;
    return e;
  }

  function finite(value) { return typeof value === 'number' && isFinite(value); }
  function integer(value, fallback) {
    return finite(value) && Math.floor(value) === value ? value : fallback;
  }
  function own(object, key) { return Object.prototype.hasOwnProperty.call(object, key); }
  function now(scope) {
    return scope && scope.performance && typeof scope.performance.now === 'function'
      ? scope.performance.now() : Date.now();
  }
  function pause(ms, scope) {
    return new Promise(function (resolve) {
      (scope && scope.setTimeout ? scope.setTimeout : setTimeout)(resolve, Math.max(0, ms));
    });
  }

  function normalizeWorkload(input) { return normalizeWorkloadInternal(input, false); }
  function normalizeWorkloadInternal(input, allowAdaptiveRequest) {
    input = input || {};
    var mode = input.mode || 'read';
    var access = input.access || 'random';
    var fileBytes = integer(input.fileBytes, 16 * 1024 * 1024);
    var blockBytes = integer(input.blockBytes, 4096);
    var durationMs = integer(input.durationMs, 2000);
    var warmupMs = integer(input.warmupMs, 250);
    var repetitions = integer(input.repetitions, 3);
    var sampleIntervalMs = integer(input.sampleIntervalMs, 250);
    var queueDepth = integer(input.queueDepth, 1);
    var workers = integer(input.workers, 1);
    var readPercent = integer(input.readPercent, 50);
    var targetOperations = integer(input.targetOperations, 0);
    var minDurationMs = integer(input.minDurationMs, Math.min(500, durationMs));
    var maxIopsPerWorker = input.maxIopsPerWorker == null ? 0 : input.maxIopsPerWorker;
    var seed = integer(input.seed, 1) >>> 0;
    var aggregateWorkers = targetOperations > 0 ? Math.min(workers, targetOperations) : workers;

    if (mode !== 'read' && mode !== 'write' && mode !== 'mixed') throw new RangeError('mode must be read, write or mixed.');
    if (access !== 'sequential' && access !== 'random') throw new RangeError('access must be sequential or random.');
    if (fileBytes < MIN_BLOCK_BYTES || fileBytes > MAX_FILE_BYTES ||
        (fileBytes * aggregateWorkers > MAX_TOTAL_BYTES && !(allowAdaptiveRequest === true && input.adaptiveSize === true)) || fileBytes % blockBytes !== 0) {
      throw new RangeError('fileBytes must be from 512 bytes to 512 MiB, fit the 512 MiB aggregate worker cap, and be divisible by blockBytes.');
    }
    if (blockBytes < MIN_BLOCK_BYTES || blockBytes > MAX_BLOCK_BYTES || (blockBytes & (blockBytes - 1)) !== 0) {
      throw new RangeError('blockBytes must be a power of two from 512 to 1048576 bytes.');
    }
    if (durationMs < 10 || durationMs > 120000) throw new RangeError('durationMs must be from 10 to 120000.');
    if (targetOperations < 0 || targetOperations > 10000000) throw new RangeError('targetOperations must be 0 (fixed duration) or a whole number up to 10000000.');
    if (minDurationMs < 10 || minDurationMs > durationMs) throw new RangeError('minDurationMs must be from 10 ms through durationMs.');
    if (warmupMs < 0 || warmupMs > 30000) throw new RangeError('warmupMs must be from 0 to 30000.');
    if (repetitions < 1 || repetitions > MAX_REPETITIONS) throw new RangeError('repetitions must be from 1 to 9.');
    if (sampleIntervalMs < MIN_INTERVAL_MS || sampleIntervalMs > 60000) throw new RangeError('sampleIntervalMs must be from 100 to 60000.');
    if (queueDepth < 1 || queueDepth > MAX_DEPTH) throw new RangeError('queueDepth must be from 1 to 16.');
    if (workers < 1 || workers > MAX_WORKERS) throw new RangeError('workers must be from 1 to 4.');
    if (readPercent < 0 || readPercent > 100) throw new RangeError('readPercent must be from 0 to 100.');
    if (!finite(maxIopsPerWorker) || maxIopsPerWorker < 0 || maxIopsPerWorker > 1000000 ||
        (maxIopsPerWorker > 0 && Math.floor(maxIopsPerWorker) !== maxIopsPerWorker)) {
      throw new RangeError('maxIopsPerWorker must be 0 (unlimited) or a whole number from 1 to 1000000.');
    }
    return {
      name: String(input.name || 'browser-storage-workload').slice(0, 80),
      mode: mode,
      access: access,
      readPercent: mode === 'mixed' ? readPercent : (mode === 'read' ? 100 : 0),
      fileBytes: fileBytes,
      blockBytes: blockBytes,
      durationMs: durationMs,
      minDurationMs: minDurationMs,
      targetOperations: targetOperations,
      warmupMs: warmupMs,
      repetitions: repetitions,
      sampleIntervalMs: sampleIntervalMs,
      queueDepth: queueDepth,
      workers: workers,
      maxIopsPerWorker: maxIopsPerWorker,
      seed: seed,
      verifyWrites: input.verifyWrites !== false,
      adaptiveSize: input.adaptiveSize === true,
      requestedFileBytes: integer(input.requestedFileBytes, fileBytes),
      sizePlanning: input.sizePlanning || { mode: 'fixed', requestedFileBytes: fileBytes, selectedFileBytes: fileBytes }
    };
  }

  function summarize(values) {
    var sorted = (Array.isArray(values) ? values : []).filter(function (v) { return finite(v); }).sort(function (a, b) { return a - b; });
    var sum = 0;
    var sumSquares = 0;
    function percentile(p) {
      if (!sorted.length) return null;
      var at = (sorted.length - 1) * p;
      var low = Math.floor(at);
      var high = Math.ceil(at);
      return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
    }
    sorted.forEach(function (v) { sum += v; sumSquares += v * v; });
    var mean = sorted.length ? sum / sorted.length : null;
    var variance = sorted.length ? Math.max(0, sumSquares / sorted.length - mean * mean) : null;
    return {
      count: sorted.length,
      min: sorted.length ? sorted[0] : null,
      max: sorted.length ? sorted[sorted.length - 1] : null,
      mean: mean,
      variance: variance,
      standardDeviation: variance === null ? null : Math.sqrt(variance),
      p50: percentile(0.50),
      p95: percentile(0.95),
      p99: percentile(0.99)
    };
  }

  function histogram() {
    return { bins: new Uint32Array(HISTOGRAM_BUCKETS), count: 0, sumUs: 0, sumSquareUs: 0, minUs: null, maxUs: null };
  }
  function histIndex(milliseconds) {
    var microseconds = Math.max(0, milliseconds * 1000);
    return Math.max(0, Math.min(HISTOGRAM_BUCKETS - 1, Math.floor(Math.log(microseconds + 1) / Math.LN2 * 16)));
  }
  function recordLatency(h, milliseconds) {
    var us = Math.max(0, milliseconds * 1000);
    h.bins[histIndex(milliseconds)]++;
    h.count++;
    h.sumUs += us;
    h.sumSquareUs += us * us;
    h.minUs = h.minUs === null ? us : Math.min(h.minUs, us);
    h.maxUs = h.maxUs === null ? us : Math.max(h.maxUs, us);
  }
  function histogramPercentile(h, p) {
    if (!h.count) return null;
    var target = Math.max(1, Math.ceil(h.count * p));
    var seen = 0;
    var i;
    for (i = 0; i < h.bins.length; i++) {
      seen += h.bins[i];
      if (seen >= target) return i === h.bins.length - 1 ? h.maxUs / 1000 : (Math.pow(2, (i + 1) / 16) - 1) / 1000;
    }
    return h.maxUs / 1000;
  }
  function histogramResult(h, includeBins) {
    var meanUs = h.count ? h.sumUs / h.count : null;
    var varianceUs = h.count ? Math.max(0, h.sumSquareUs / h.count - meanUs * meanUs) : null;
    var result = {
      count: h.count,
      minMs: h.minUs === null ? null : h.minUs / 1000,
      maxMs: h.maxUs === null ? null : h.maxUs / 1000,
      meanMs: meanUs === null ? null : meanUs / 1000,
      varianceMs2: varianceUs === null ? null : varianceUs / 1000000,
      standardDeviationMs: varianceUs === null ? null : Math.sqrt(varianceUs) / 1000,
      p50Ms: histogramPercentile(h, 0.50),
      p95Ms: histogramPercentile(h, 0.95),
      p99Ms: histogramPercentile(h, 0.99)
    };
    if (includeBins !== false) result.histogram = Array.prototype.slice.call(h.bins);
    return result;
  }

  function operationMetrics() {
    return { operations: 0, bytes: 0, latency: histogram() };
  }
  function intervalMetrics(startMs, endMs) {
    return { startMs: startMs, endMs: endMs, read: operationMetrics(), write: operationMetrics() };
  }
  function metricsResult(m, durationMs, includeHistogram) {
    var seconds = durationMs > 0 ? durationMs / 1000 : 0;
    return {
      operations: m.operations,
      bytes: m.bytes,
      iops: seconds ? m.operations / seconds : 0,
      bytesPerSecond: seconds ? m.bytes / seconds : 0,
      latency: histogramResult(m.latency, includeHistogram !== false)
    };
  }
  function recordOperation(target, type, bytes, latencyMs) {
    var m = target[type];
    m.operations++;
    m.bytes += bytes;
    recordLatency(m.latency, latencyMs);
  }
  function mixHistograms(a, b) {
    var h = histogram();
    var i;
    for (i = 0; i < HISTOGRAM_BUCKETS; i++) h.bins[i] = (a.histogram[i] || 0) + (b.histogram[i] || 0);
    h.count = a.count + b.count;
    h.sumUs = (a.meanMs || 0) * 1000 * a.count + (b.meanMs || 0) * 1000 * b.count;
    h.sumSquareUs = (Math.pow(a.standardDeviationMs || 0, 2) + Math.pow(a.meanMs || 0, 2)) * 1000000 * a.count +
      (Math.pow(b.standardDeviationMs || 0, 2) + Math.pow(b.meanMs || 0, 2)) * 1000000 * b.count;
    h.minUs = a.minMs === null ? b.minMs * 1000 : (b.minMs === null ? a.minMs * 1000 : Math.min(a.minMs, b.minMs) * 1000);
    h.maxUs = Math.max(a.maxMs || 0, b.maxMs || 0) * 1000;
    return histogramResult(h);
  }

  function patternBlock(seed, blockIndex, length) {
    var out = new Uint8Array(length);
    var x = (seed ^ Math.imul(blockIndex + 1, 0x9e3779b1)) >>> 0;
    if (!x) x = 0x6d2b79f5;
    var i;
    for (i = 0; i < length; i++) {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      out[i] = x >>> 24;
    }
    out[0] = 0x4c; out[1] = 0x46; out[2] = 0x43; out[3] = 0x53;
    return out;
  }
  function writePattern(seed, blockIndex, version, length, measured) {
    var out = patternBlock(seed ^ Math.imul(version, 0x9e3779b1), blockIndex, length);
    out[0] = 0x4c; out[1] = 0x46; out[2] = 0x43; out[3] = measured ? 0x57 : 0x50;
    out[4] = version & 255;
    out[5] = (version >>> 8) & 255;
    out[6] = (version >>> 16) & 255;
    out[7] = (version >>> 24) & 255;
    return out;
  }
  function writePatternInfo(data) {
    if (!data || data.byteLength < 8 || data[0] !== 0x4c || data[1] !== 0x46 || data[2] !== 0x43 ||
        (data[3] !== 0x50 && data[3] !== 0x57)) return null;
    return { version: (data[4] | (data[5] << 8) | (data[6] << 16) | (data[7] << 24)) >>> 0, measured: data[3] === 0x57 };
  }
  function matchesWritePattern(data, seed, blockIndex, version, length, measured) {
    if (!data || data.byteLength !== length || !version) return false;
    var expected = writePattern(seed, blockIndex, version, length, measured);
    var i;
    for (i = 0; i < length; i++) if (data[i] !== expected[i]) return false;
    return true;
  }
  function matchesCurrentPattern(data, seed, blockIndex, length, highestIssuedVersion) {
    if (matchesPattern(data, seed, blockIndex, length)) return true;
    var info = writePatternInfo(data);
    return info !== null && info.version > 0 && info.version <= highestIssuedVersion &&
      matchesWritePattern(data, seed, blockIndex, info.version, length, info.measured);
  }
  function matchesPattern(data, seed, blockIndex, length) {
    if (!data || data.byteLength !== length) return false;
    var expected = patternBlock(seed, blockIndex, length);
    var i;
    for (i = 0; i < length; i++) if (data[i] !== expected[i]) return false;
    return true;
  }
  function seedFor(workload, workerIndex, repetition) {
    var seed = (workload.seed ^ Math.imul(workerIndex + 1, 0x85ebca6b) ^ Math.imul(repetition + 1, 0xc2b2ae35)) >>> 0;
    return seed || 1;
  }
  function randomName(scope, suffix) {
    var bytes = new Uint8Array(16);
    var cryptoObject = scope && scope.crypto;
    var i;
    if (cryptoObject && typeof cryptoObject.getRandomValues === 'function') cryptoObject.getRandomValues(bytes);
    else {
      var x = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
      for (i = 0; i < bytes.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; bytes[i] = x & 255; }
    }
    var hex = '';
    for (i = 0; i < bytes.length; i++) hex += ('0' + bytes[i].toString(16)).slice(-2);
    return ARTIFACT_PREFIX + hex + '-' + suffix + '.bin';
  }
  function idbKey(runId, blockIndex) { return runId + ':' + ('00000000' + blockIndex).slice(-8); }

  function openDatabase(indexedDBObject) {
    return new Promise(function (resolve, reject) {
      if (!indexedDBObject || typeof indexedDBObject.open !== 'function') {
        reject(new Error('IndexedDB is unavailable in this execution context.'));
        return;
      }
      var request;
      try { request = indexedDBObject.open(IDB_NAME, 1); }
      catch (e) { reject(e); return; }
      request.onupgradeneeded = function () {
        var db = request.result;
        var store;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          store = db.createObjectStore(IDB_STORE, { keyPath: 'key' });
          store.createIndex('runId', 'runId', { unique: false });
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('Could not open the I/O benchmark database.')); };
      request.onblocked = function () { reject(new Error('The I/O benchmark database is blocked by another open page. Close other benchmark tabs and retry.')); };
    });
  }
  function idbTransaction(db, mode, callback) {
    return new Promise(function (resolve, reject) {
      var tx;
      try {
        try { tx = db.transaction(IDB_STORE, mode, { durability: 'strict' }); }
        catch (ignore) { tx = db.transaction(IDB_STORE, mode); }
        callback(tx.objectStore(IDB_STORE), tx);
      } catch (e) { reject(e); return; }
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { reject(tx.error || new Error('An IndexedDB operation failed.')); };
      tx.onabort = function () { reject(tx.error || new Error('An IndexedDB transaction was aborted.')); };
    });
  }

  function isArtifactName(name, kind) {
    if (typeof name !== 'string') return false;
    if (kind === 'indexeddb') return /^lfc-io-bench-[0-9a-f]{32}-w\d+-r\d+$/.test(name.replace(/\.bin$/, ''));
    return /^lfc-io-bench-[0-9a-f]{32}-w\d+-r\d+(?:-\d+)?\.bin$/.test(name);
  }
  function directoryFor(kind, options, scope) {
    if (kind === 'file-system-access') {
      if (!options || !options.directory || typeof options.directory.keys !== 'function') return Promise.reject(new Error('Pass the selected directory handle to inspect its benchmark files.'));
      return Promise.resolve(options.directory);
    }
    if (kind === 'opfs-sync' || kind === 'opfs-async') {
      if (!scope.navigator || !scope.navigator.storage || typeof scope.navigator.storage.getDirectory !== 'function') return Promise.reject(new Error('OPFS is unavailable in this context.'));
      return scope.navigator.storage.getDirectory();
    }
    return Promise.reject(new Error('A directory backend is required.'));
  }
  function listArtifacts(kind, options, scope) {
    options = options || {};
    scope = scope || root || {};
    if (kind === 'indexeddb') {
      return openDatabase(scope.indexedDB).then(function (db) {
        return new Promise(function (resolve, reject) {
          var totals = Object.create(null);
          var tx;
          var request;
          try { tx = db.transaction(IDB_STORE, 'readonly'); request = tx.objectStore(IDB_STORE).openCursor(); }
          catch (e) { db.close(); reject(e); return; }
          request.onsuccess = function () {
            var cursor = request.result;
            if (!cursor) return;
            var record = cursor.value;
            if (record && isArtifactName(record.runId, kind)) {
              var item = totals[record.runId] || (totals[record.runId] = { name: record.runId, blocks: 0, bytes: 0 });
              item.blocks++;
              item.bytes += record.data && record.data.byteLength || 0;
            }
            cursor.continue();
          };
          tx.oncomplete = function () { db.close(); resolve(Object.keys(totals).map(function (key) { return totals[key]; })); };
          tx.onerror = function () { db.close(); reject(tx.error || new Error('Could not scan IndexedDB benchmark records.')); };
          tx.onabort = function () { db.close(); reject(tx.error || new Error('IndexedDB artifact scan was aborted.')); };
        });
      });
    }
    return directoryFor(kind, options, scope).then(function (directory) {
      var names = [];
      var iterator;
      try { iterator = directory.keys(); } catch (e) { throw e; }
      function next() {
        return Promise.resolve(iterator.next()).then(function (item) {
          if (item.done) return names;
          if (isArtifactName(item.value, kind)) names.push(item.value);
          return next();
        });
      }
      return next().then(function (found) {
        return Promise.all(found.map(function (name) {
          return directory.getFileHandle(name, { create: false }).then(function (handle) {
            return handle.getFile().then(function (file) { return { name: name, bytes: file.size }; });
          });
        }));
      });
    });
  }
  function cleanupArtifacts(kind, options, names, scope) {
    options = options || {};
    scope = scope || root || {};
    names = (Array.isArray(names) ? names : []).filter(function (name) { return isArtifactName(name, kind); });
    if (kind === 'indexeddb') {
      return openDatabase(scope.indexedDB).then(function (db) {
        var completed = 0;
        var failed = 0;
        return names.reduce(function (promise, name) {
          var runId = name.replace(/\.bin$/, '');
          return promise.then(function () {
            return idbTransaction(db, 'readwrite', function (store) {
              var keyRange = scope.IDBKeyRange || (typeof IDBKeyRange !== 'undefined' ? IDBKeyRange : null);
              if (!keyRange || typeof keyRange.only !== 'function') throw new Error('IndexedDB range queries are unavailable.');
              var request = store.index('runId').openCursor(keyRange.only(runId));
              request.onsuccess = function () { var cursor = request.result; if (cursor) { cursor.delete(); cursor.continue(); } };
            }).then(function () { completed++; }, function () { failed++; });
          });
        }, Promise.resolve()).then(function () { db.close(); return { requested: names.length, removed: completed, failed: failed }; }, function (e) { db.close(); throw e; });
      });
    }
    return directoryFor(kind, options, scope).then(function (directory) {
      var result = { requested: names.length, removed: 0, failed: 0 };
      return names.reduce(function (promise, name) {
        return promise.then(function () {
          return directory.getFileHandle(name, { create: false }).then(function (handle) {
            if (!handle || handle.kind === 'directory') throw new Error('The named artifact is not a file.');
            return directory.removeEntry(name);
          }).then(function () { result.removed++; }, function () { result.failed++; });
        });
      }, Promise.resolve()).then(function () { return result; });
    });
  }

  function supports(scope) {
    scope = scope || root || {};
    var navigatorObject = scope.navigator || {};
    var storage = navigatorObject.storage || {};
    return {
      worker: typeof scope.Worker === 'function',
      blobWorker: Boolean(scope.Blob && scope.URL && typeof scope.URL.createObjectURL === 'function' && typeof scope.Worker === 'function'),
      opfs: typeof storage.getDirectory === 'function',
      opfsSync: typeof scope.importScripts === 'function' ? typeof scope.FileSystemSyncAccessHandle === 'function' : null,
      indexedDB: Boolean(scope.indexedDB && typeof scope.indexedDB.open === 'function'),
      fileSystemAccessPicker: typeof scope.showDirectoryPicker === 'function',
      fileSystemWritable: typeof scope.FileSystemFileHandle === 'function'
    };
  }

  function authorizeDirectory(directoryHandle) {
    if (!directoryHandle || typeof directoryHandle.queryPermission !== 'function') {
      return Promise.resolve({ granted: false, state: 'unsupported', message: 'A selected directory handle is required.' });
    }
    return Promise.resolve().then(function () {
      return directoryHandle.queryPermission({ mode: 'readwrite' });
    }).then(function (state) {
      if (state === 'granted') return { granted: true, state: state, message: 'Read/write permission is granted.' };
      return { granted: false, state: state, message: 'Read/write permission is not granted. Call requestDirectoryPermission() from a user action if the browser offers a prompt.' };
    }).catch(function (e) {
      return { granted: false, state: 'error', message: e && e.message ? e.message : 'Could not query directory permission.' };
    });
  }
  function requestDirectoryPermission(directoryHandle) {
    if (!directoryHandle || typeof directoryHandle.requestPermission !== 'function') {
      return Promise.resolve({ granted: false, state: 'unsupported', message: 'This browser cannot request read/write permission for the selected directory.' });
    }
    return Promise.resolve().then(function () {
      return directoryHandle.requestPermission({ mode: 'readwrite' });
    }).then(function (state) {
      return { granted: state === 'granted', state: state, message: state === 'granted' ? 'Read/write permission is granted.' : 'The browser did not grant read/write permission.' };
    }).catch(function (e) {
      return { granted: false, state: 'error', message: e && e.message ? e.message : 'Could not request directory permission.' };
    });
  }

  function createBackend(spec, scope) {
    spec = typeof spec === 'string' ? { kind: spec } : (spec || {});
    scope = scope || root || {};
    var kind = spec.kind;
    var options = spec.options || spec;
    var caps;
    if (kind === 'opfs-sync') {
      caps = { id: kind, label: 'OPFS synchronous access handle', maxQueueDepth: 1, workers: true,
        maxFileBytes: MAX_FILE_BYTES, maxBlocks: MAX_FILE_BYTES / MIN_BLOCK_BYTES,
        commitBoundary: 'flush() at the end of each repetition; browser and operating-system durability is not guaranteed',
        semantics: 'Dedicated-worker synchronous positioned reads and writes to separate per-worker OPFS files.' };
      if (typeof scope.document !== 'undefined' || typeof scope.importScripts !== 'function') {
        return Promise.reject(new Error('opfs-sync is available only inside a dedicated worker.'));
      }
      if (!scope.navigator || !scope.navigator.storage || typeof scope.navigator.storage.getDirectory !== 'function') {
        return Promise.reject(new Error('OPFS is not available in this worker context.'));
      }
      return Promise.resolve({ kind: kind, options: options, capabilities: caps, scope: scope });
    }
    if (kind === 'opfs-async') {
      caps = { id: kind, label: 'OPFS asynchronous file API', maxQueueDepth: 1, workers: true,
        maxFileBytes: MAX_FILE_BYTES, maxBlocks: MAX_FILE_BYTES / MIN_BLOCK_BYTES,
        commitBoundary: 'each positioned write closes a writable stream; browser-managed persistence is not raw-device durability',
        semantics: 'OPFS file snapshots for reads and per-operation writable-stream close for writes.' };
      if (!scope.navigator || !scope.navigator.storage || typeof scope.navigator.storage.getDirectory !== 'function') {
        return Promise.reject(new Error('OPFS is not available in this execution context.'));
      }
      return Promise.resolve({ kind: kind, options: options, capabilities: caps, scope: scope });
    }
    if (kind === 'file-system-access') {
      caps = { id: kind, label: 'User-selected directory file API', maxQueueDepth: 1, workers: true,
        maxFileBytes: MAX_FILE_BYTES, maxBlocks: MAX_FILE_BYTES / MIN_BLOCK_BYTES,
        commitBoundary: 'each positioned write closes a writable stream; permission and commit behavior are browser-managed',
        semantics: 'User-visible files; fresh File snapshots for reads and per-operation writable-stream close for writes.' };
      if (!options.directory || typeof options.directory.getFileHandle !== 'function') {
        return Promise.reject(new Error('Pass a directory handle returned by showDirectoryPicker().'));
      }
      return authorizeDirectory(options.directory).then(function (permission) {
        if (!permission.granted) throw new Error(permission.message);
        return { kind: kind, options: options, capabilities: caps, scope: scope };
      });
    }
    if (kind === 'indexeddb') {
      caps = { id: kind, label: 'IndexedDB block records', maxQueueDepth: 16, workers: true,
        maxFileBytes: 128 * 1024 * 1024, maxBlocks: 65536,
        commitBoundary: 'each block operation awaits its IndexedDB transaction completion; transaction completion is not a physical-media flush',
        semantics: 'One keyed record per block; sequential and random workloads use transactions and are not file I/O.' };
      return openDatabase(scope.indexedDB).then(function (db) {
        db.close();
        return { kind: kind, options: options, capabilities: caps, scope: scope };
      });
    }
    return Promise.reject(new Error('Unknown backend. Use opfs-sync, opfs-async, file-system-access or indexeddb.'));
  }

  function allocateFile(directory, scope, suffix) {
    var attempts = 0;
    function attempt() {
      attempts++;
      if (attempts > 8) return Promise.reject(new Error('Could not allocate a unique benchmark filename.'));
      var name = randomName(scope, suffix + '-' + attempts);
      return directory.getFileHandle(name, { create: false }).then(function () {
        return attempt();
      }, function (e) {
        if (!e || e.name !== 'NotFoundError') throw e;
        return directory.getFileHandle(name, { create: true }).then(function (handle) {
          return { name: name, handle: handle };
        });
      });
    }
    return attempt();
  }

  function createBrowserSession(backend, workload, workerIndex, repetition) {
    var scope = backend.scope;
    var fileBytes = workload.fileBytes;
    var blockBytes = workload.blockBytes;
    var blockCount = fileBytes / blockBytes;
    var suffix = 'w' + workerIndex + '-r' + repetition;
    var runId = randomName(scope, suffix).replace(/\.bin$/, '');
    var database = null;
    var handle = null;
    var syncHandle = null;
    var directory = null;
    var filename = null;

    function fileSession(fileHandle, parentDirectory, idb) {
      handle = fileHandle;
      directory = parentDirectory || null;
      database = idb || null;
      function closeSyncHandle() {
        if (!syncHandle) return;
        var current = syncHandle;
        syncHandle = null;
        if (typeof current.close !== 'function') throw error('NotSupportedError', 'OPFS sync access handle does not expose close(); this browser cannot safely release the file lock.');
        current.close();
      }
      function openWriter(keepExisting) {
        return handle.createWritable({ keepExistingData: Boolean(keepExisting) });
      }
      function readFileAt(offset, length) {
        return handle.getFile().then(function (file) {
          return file.slice(offset, offset + length).arrayBuffer();
        }).then(function (buffer) { return new Uint8Array(buffer); });
      }
      function writeFileAt(offset, data) {
        return openWriter(true).then(function (writer) {
          return Promise.resolve(writer.write({ type: 'write', position: offset, data: data })).then(function () {
            return writer.close();
          }, function (e) {
            return Promise.resolve(typeof writer.abort === 'function' ? writer.abort() : null).catch(function () {}).then(function () { throw e; });
          });
        });
      }
      function prepareFile(seed) {
        return openWriter(false).then(function (writer) {
          var index = 0;
          function fill() {
            if (index >= blockCount) return Promise.resolve();
            var bytes = patternBlock(seed, index, blockBytes);
            var offset = index * blockBytes;
            index++;
            return Promise.resolve(writer.write({ type: 'write', position: offset, data: bytes })).then(fill);
          }
          return Promise.resolve(writer.write({ type: 'truncate', size: fileBytes })).then(fill).then(function () { return writer.close(); }, function (e) {
            return Promise.resolve(typeof writer.abort === 'function' ? writer.abort() : null).catch(function () {}).then(function () { throw e; });
          });
        });
      }
      function readIdbAt(offset) {
        return new Promise(function (resolve, reject) {
          var tx;
          var request;
          var value = null;
          var readError = null;
          try {
            tx = database.transaction(IDB_STORE, 'readonly');
            request = tx.objectStore(IDB_STORE).get(idbKey(runId, offset / blockBytes));
          } catch (e) { reject(e); return; }
          request.onsuccess = function () {
            var record = request.result;
            if (!record || !(record.data instanceof ArrayBuffer)) readError = new Error('An IndexedDB block record is missing or malformed.');
            else value = record.data;
          };
          request.onerror = function () { readError = request.error || new Error('Could not read an IndexedDB block.'); };
          tx.oncomplete = function () { if (readError) reject(readError); else resolve(new Uint8Array(value)); };
          tx.onerror = function () { reject(tx.error || readError || new Error('The IndexedDB read transaction failed.')); };
          tx.onabort = function () { reject(tx.error || readError || new Error('The IndexedDB read transaction was aborted.')); };
        });
      }
      function writeIdbAt(offset, data) {
        var index = offset / blockBytes;
        var copy = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        return idbTransaction(database, 'readwrite', function (store) {
          store.put({ key: idbKey(runId, index), runId: runId, index: index, data: copy });
        });
      }
      function prepareIdb(seed) {
        var next = 0;
        var batchSize = Math.max(1, Math.min(64, Math.floor(8 * 1024 * 1024 / blockBytes)));
        function batch() {
          if (next >= blockCount) return Promise.resolve();
          var start = next;
          var end = Math.min(blockCount, start + batchSize);
          next = end;
          return idbTransaction(database, 'readwrite', function (store) {
            var i;
            for (i = start; i < end; i++) {
              var data = patternBlock(seed, i, blockBytes);
              store.put({ key: idbKey(runId, i), runId: runId, index: i, data: data.buffer });
            }
          }).then(batch);
        }
        return batch();
      }

      return {
        backend: backend.capabilities,
        filename: filename,
        prepare: function (seed) {
          return database ? prepareIdb(seed) : (backend.kind === 'opfs-sync'
            ? Promise.resolve().then(function () {
              return Promise.resolve(handle.createSyncAccessHandle()).then(function (accessHandle) {
                syncHandle = accessHandle;
                if (typeof syncHandle.truncate !== 'function' || typeof syncHandle.write !== 'function' || typeof syncHandle.flush !== 'function') {
                  throw error('NotSupportedError', 'OPFS sync access handle is missing a required method.');
                }
                syncHandle.truncate(fileBytes);
                var i;
                for (i = 0; i < blockCount; i++) {
                  var bytes = patternBlock(seed, i, blockBytes);
                  var wrote = syncHandle.write(bytes, { at: i * blockBytes });
                  if (wrote !== blockBytes) throw new Error('OPFS initialization returned a short write.');
                }
                syncHandle.flush();
              });
            })
            : prepareFile(seed));
        },
        readAt: function (offset, length) {
          if (database) return readIdbAt(offset);
          if (syncHandle) {
            var buffer = new Uint8Array(length);
            var read = syncHandle.read(buffer, { at: offset });
            if (read !== length) throw new Error('OPFS returned a short block read.');
            return buffer;
          }
          return readFileAt(offset, length);
        },
        writeAt: function (offset, data) {
          if (database) return writeIdbAt(offset, data);
          if (syncHandle) {
            var written = syncHandle.write(data, { at: offset });
            if (written !== data.byteLength) throw new Error('OPFS returned a short block write.');
            return written;
          }
          return writeFileAt(offset, data);
        },
        flush: function () {
          if (syncHandle) syncHandle.flush();
          return Promise.resolve();
        },
        close: function () {
          closeSyncHandle();
          if (database) { database.close(); database = null; }
          return Promise.resolve();
        },
        cleanup: function () {
          var closed;
          try { closed = this.close(); } catch (e) { return Promise.reject(e); }
          return Promise.resolve(closed).then(function () {
            if (directory && filename) return directory.removeEntry(filename);
            if (database) return Promise.resolve();
            if (backend.kind === 'indexeddb') {
              return openDatabase(scope.indexedDB).then(function (db) {
                return new Promise(function (resolve, reject) {
                  var tx;
                  var request;
                  try { tx = db.transaction(IDB_STORE, 'readwrite'); request = tx.objectStore(IDB_STORE).index('runId').openCursor(scope.IDBKeyRange.only(runId)); }
                  catch (e) { db.close(); reject(e); return; }
                  request.onsuccess = function () { var cursor = request.result; if (cursor) { cursor.delete(); cursor.continue(); } };
                  tx.oncomplete = function () { db.close(); resolve(true); };
                  tx.onerror = function () { db.close(); reject(tx.error || new Error('IndexedDB cleanup failed.')); };
                  tx.onabort = function () { db.close(); reject(tx.error || new Error('IndexedDB cleanup was aborted.')); };
                });
              });
            }
            return Promise.resolve();
          });
        }
      };
    }

    if (backend.kind === 'indexeddb') {
      return openDatabase(scope.indexedDB).then(function (db) {
        database = db;
        filename = runId;
        return fileSession(null, null, db);
      });
    }
    if (backend.kind === 'file-system-access') {
      return allocateFile(backend.options.directory, scope, suffix).then(function (allocated) {
        filename = allocated.name;
        return fileSession(allocated.handle, backend.options.directory, null);
      });
    }
    if (backend.kind === 'opfs-sync' || backend.kind === 'opfs-async') {
      var opfsRoot = null;
      return scope.navigator.storage.getDirectory().then(function (rootDirectory) {
        opfsRoot = rootDirectory;
        return allocateFile(rootDirectory, scope, suffix);
      }).then(function (allocated) {
        filename = allocated.name;
        return fileSession(allocated.handle, opfsRoot, null);
      });
    }
    return Promise.reject(new Error('Unsupported backend.'));
  }

  function shouldStop(signal) { return Boolean(signal && signal.aborted); }
  function newRandom(seed) {
    var state = seed >>> 0 || 1;
    return function () {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return state >>> 0;
    };
  }
  function operationType(workload, random) {
    return workload.mode === 'mixed' ? (random() % 100 < workload.readPercent ? 'read' : 'write') : workload.mode;
  }
  function effectiveWorkerCount(workload) {
    return workload.targetOperations > 0 ? Math.min(workload.workers, workload.targetOperations) : workload.workers;
  }
  function targetForWorker(total, workerCount, workerIndex) {
    var base = Math.floor(total / workerCount);
    return base + (workerIndex < total % workerCount ? 1 : 0);
  }

  function runDuration(session, workload, seed, signal, onProgress, measured, workerIndex, repetition, writeState) {
    var scope = root || {};
    var started = now(scope);
    var deadline = started + (measured ? workload.durationMs : workload.warmupMs);
    var blockCount = workload.fileBytes / workload.blockBytes;
    var nextSequential = 0;
    var random = newRandom(seed ^ 0xa511e9b3);
    var active = 0;
    var maxActive = 0;
    var issued = 0;
    var completedWindowOperations = 0;
    var stopping = false;
    var failure = null;
    var nextIssueAt = started;
    var timer = null;
    var progressTimer = null;
    var intervals = [];
    var total = intervalMetrics(0, workload.durationMs);
    var written = new Uint8Array(Math.ceil(blockCount / 8));
    var intervalWidth = workload.sampleIntervalMs;

    function nextOffset() {
      var index;
      if (workload.access === 'sequential') {
        index = nextSequential++ % blockCount;
      } else index = random() % blockCount;
      return index * workload.blockBytes;
    }
    function markWritten(offset) {
      var block = offset / workload.blockBytes;
      written[block >>> 3] |= 1 << (block & 7);
    }
    function intervalFor(at) {
      var elapsed = Math.max(0, at - started);
      var within = Math.max(0, Math.min(workload.durationMs - 0.000001, elapsed));
      var index = Math.max(0, Math.floor(within / intervalWidth));
      var start = index * intervalWidth;
      var end = Math.min(workload.durationMs, start + intervalWidth);
      var bucket = intervals[index];
      if (!bucket) bucket = intervals[index] = intervalMetrics(start, end);
      if (elapsed > bucket.endMs) bucket.endMs = elapsed;
      return bucket;
    }
    function issue() {
      if (shouldStop(signal)) stopping = true;
      var at = now(scope);
      if (at >= deadline) stopping = true;
      if (stopping) return false;
      if (workload.maxIopsPerWorker > 0 && at < nextIssueAt) {
        if (!timer) timer = scope.setTimeout(function () { timer = null; pump(); }, Math.max(0, nextIssueAt - at));
        return false;
      }
      var type = operationType(workload, random);
      var offset = nextOffset();
      var blockIndex = offset / workload.blockBytes;
      var version = 0;
      var bytes = null;
      if (type === 'write') {
        if (writeState.versions[blockIndex] >= 0xffffffff) {
          stopping = true;
          failure = new RangeError('The deterministic write-version space was exhausted for one block.');
          return true;
        }
        version = writeState.versions[blockIndex] + 1;
        writeState.versions[blockIndex] = version;
        bytes = writePattern(seed, blockIndex, version, workload.blockBytes, measured);
      }
      var operationStarted = now(scope);
      issued++;
      active++;
      maxActive = Math.max(maxActive, active);
      if (workload.maxIopsPerWorker > 0) nextIssueAt = Math.max(at, nextIssueAt) + 1000 / workload.maxIopsPerWorker;
      var result;
      function fail(e) {
        stopping = true;
        failure = e;
        active--;
        pump();
      }
      function complete(data, ended, synchronous) {
        try {
          var latency = Math.max(0, ended - operationStarted);
          if (type === 'read' && !matchesCurrentPattern(data, seed, blockIndex, workload.blockBytes, writeState.versions[blockIndex])) {
            throw error('IntegrityError', 'Read data did not match the generated pattern at byte ' + offset + '.');
          }
          if (type === 'write' && measured) markWritten(offset);
          completedWindowOperations++;
          if (measured) recordOperation(intervalFor(ended), type, workload.blockBytes, latency);
          if (measured) recordOperation(total, type, workload.blockBytes, latency);
        } catch (e) { failure = e; stopping = true; }
        active--;
        if (synchronous) {
          var enqueue = typeof scope.queueMicrotask === 'function' ? scope.queueMicrotask.bind(scope) : function (callback) { Promise.resolve().then(callback); };
          enqueue(pump);
        } else pump();
      }
      try {
        result = type === 'read' ? session.readAt(offset, workload.blockBytes) : session.writeAt(offset, bytes);
        var syncEnded = now(scope);
      } catch (e) { fail(e); return true; }
      if (result && typeof result.then === 'function') {
        Promise.resolve(result).then(function (data) { complete(data, now(scope)); }, fail);
        return false;
      } else {
        complete(result, syncEnded, true);
        return true;
      }
    }
    function makeIntervals() {
      return intervals.filter(Boolean).map(function (bucket) {
        var elapsedMs = Math.max(0, bucket.endMs - bucket.startMs);
        var read = metricsResult(bucket.read, elapsedMs, false);
        var write = metricsResult(bucket.write, elapsedMs, false);
        return { startMs: bucket.startMs, endMs: bucket.endMs, read: read, write: write };
      });
    }
    function finish(resolve, reject) {
      if (timer) { scope.clearTimeout(timer); timer = null; }
      if (progressTimer) { scope.clearTimeout(progressTimer); progressTimer = null; }
      if (failure) { reject(failure); return; }
      var actualMs = Math.max(0, now(scope) - started);
      resolve({
        elapsedMs: actualMs,
        issuedOperations: issued,
        completedOperations: total.read.operations + total.write.operations,
        completedWindowOperations: completedWindowOperations,
        maxInFlightOperationsObserved: maxActive,
        read: metricsResult(total.read, actualMs),
        write: metricsResult(total.write, actualMs),
        intervals: measured ? makeIntervals() : [],
        writtenBlocks: written,
        randomState: random()
      });
    }
    function pump() {
      if (shouldStop(signal) || now(scope) >= deadline) stopping = true;
      while (!stopping && active < workload.queueDepth) {
        if (workload.maxIopsPerWorker > 0 && now(scope) < nextIssueAt) {
          if (!timer) timer = scope.setTimeout(function () { timer = null; pump(); }, Math.max(0, nextIssueAt - now(scope)));
          break;
        }
        var synchronousIssue = issue();
        if (workload.queueDepth === 1 || synchronousIssue) break;
      }
      if (measured && onProgress) {
        var elapsedMs = now(scope) - started;
        if (elapsedMs >= 0 && (intervals.length === 0 || elapsedMs >= intervals.length * intervalWidth)) {
          try { onProgress({ phase: 'measure', workerIndex: workerIndex, repetition: repetition + 1, elapsedMs: elapsedMs, issuedOperations: issued }); } catch (ignore) {}
        }
      }
      if (stopping && active === 0) finish(promiseResolve, promiseReject);
    }
    var promiseResolve;
    var promiseReject;
    var promise = new Promise(function (resolve, reject) { promiseResolve = resolve; promiseReject = reject; });
    if (measured && onProgress) {
      var progressTick = function () {
        progressTimer = null;
        if (stopping || failure) return;
        try { onProgress({ phase: 'measure', workerIndex: workerIndex, repetition: repetition + 1, elapsedMs: now(scope) - started, issuedOperations: issued }); } catch (ignore) {}
        if (now(scope) < deadline) progressTimer = scope.setTimeout(progressTick, intervalWidth);
      };
      progressTimer = scope.setTimeout(progressTick, intervalWidth);
    }
    pump();
    return promise;
  }

  function copyObject(source) {
    var result = {};
    Object.keys(source || {}).forEach(function (key) { result[key] = source[key]; });
    return result;
  }
  function planAdaptiveSize(input, backendSpec, scope) {
    var workload;
    try { workload = normalizeWorkloadInternal(input, true); }
    catch (e) { return Promise.reject(e); }
    scope = scope || root || {};
    var kind = typeof backendSpec === 'string' ? backendSpec : backendSpec && backendSpec.kind;
    var planned = copyObject(workload);
    planned.requestedFileBytes = workload.fileBytes;
    if (!workload.adaptiveSize) return Promise.resolve(planned);
    function applySafetyLimit(mode, note) {
      var backendMax = kind === 'indexeddb' ? 128 * 1024 * 1024 : MAX_FILE_BYTES;
      var blockLimit = kind === 'indexeddb' ? 65536 * workload.blockBytes : MAX_FILE_BYTES;
      var planningWorkerCount = effectiveWorkerCount(workload);
      var aggregateLimit = Math.floor(MAX_TOTAL_BYTES / planningWorkerCount);
      var selected = Math.min(workload.fileBytes, backendMax, blockLimit, aggregateLimit);
      selected = Math.floor(selected / workload.blockBytes) * workload.blockBytes;
      if (selected < workload.blockBytes) throw error('QuotaExceededError', 'The workload cannot fit one block within the backend and aggregate safety limits.');
      planned.fileBytes = selected;
      planned.sizePlanning = { mode: mode, requestedFileBytes: workload.fileBytes, selectedFileBytes: selected, note: note };
      return planned;
    }
    if (kind === 'file-system-access') {
      return Promise.resolve(applySafetyLimit('user-directory', 'Browser quota estimates do not describe the selected directory; module and backend size limits still apply.'));
    }
    if (backendSpec && typeof backendSpec.createRun === 'function') {
      return Promise.resolve(applySafetyLimit('custom-backend-no-estimate', 'The custom backend does not expose comparable quota limits; module safety limits apply.'));
    }
    var storage = scope && scope.navigator && scope.navigator.storage;
    if (!storage || typeof storage.estimate !== 'function') {
      return Promise.resolve(applySafetyLimit('estimate-unavailable', 'No browser storage estimate is available; size is bounded by module and backend safety limits.'));
    }
    return Promise.resolve().then(function () { return storage.estimate(); }).then(function (estimate) {
      var quota = estimate && estimate.quota;
      var usage = estimate && estimate.usage;
      if (!finite(quota) || !finite(usage) || quota <= usage) {
        return applySafetyLimit('estimate-unavailable', 'The browser did not return usable quota and usage values; size is bounded by module and backend safety limits.');
      }
      var available = Math.max(0, quota - usage);
      var budget = Math.floor(available * 0.25);
      var planningWorkerCount = effectiveWorkerCount(workload);
      var perWorker = Math.min(Math.floor(budget / planningWorkerCount), Math.floor(MAX_TOTAL_BYTES / planningWorkerCount));
      var backendMax = kind === 'indexeddb' ? 128 * 1024 * 1024 : MAX_FILE_BYTES;
      var blockLimit = kind === 'indexeddb' ? 65536 * workload.blockBytes : MAX_FILE_BYTES;
      var selected = Math.min(workload.fileBytes, backendMax, blockLimit, perWorker);
      selected = Math.floor(selected / workload.blockBytes) * workload.blockBytes;
      if (selected < workload.blockBytes) throw error('QuotaExceededError', 'The browser quota estimate leaves less than one workload block after reserving 75% of estimated free space.');
      planned.fileBytes = selected;
      planned.sizePlanning = { mode: 'quota-estimate', requestedFileBytes: workload.fileBytes, selectedFileBytes: selected,
        estimatedQuotaBytes: quota, estimatedUsageBytes: usage, estimatedFreeBytes: available,
        reservedFraction: 0.75, estimatedRunBudgetBytes: budget, note: 'Estimate only; quota can change and the browser may still reject allocation.' };
      return planned;
    }, function (e) {
      return applySafetyLimit('estimate-unavailable', 'The browser quota estimate failed; module and backend safety limits apply: ' + (e && e.message || String(e)));
    });
  }

  function runLocal(input, backend, options) {
    options = options || {};
    var workload;
    try { workload = normalizeWorkload(input); }
    catch (e) { return Promise.reject(e); }
    if (workload.workers !== 1) return Promise.reject(new RangeError('runLocal executes one worker only; use run() for multiple dedicated workers.'));
    if (workload.adaptiveSize && workload.sizePlanning.mode === 'fixed') return Promise.reject(new Error('adaptiveSize requires run() so it can query browser storage quota; use a fixed size with runLocal().'));
    if (!backend || typeof backend.createRun !== 'function' && !backend.kind) return Promise.reject(new TypeError('backend must be a built-in backend or implement createRun(context).'));
    var workerIndex = integer(options.workerIndex, 0);
    var signal = options.signal || { aborted: false };
    var onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    var runStart = now(root);
    var samples = [];
    var state = { created: 0, removed: 0, failed: 0, integrityFailures: 0, checkedReadOps: 0,
      checkedWriteBlocks: 0, artifactsRemaining: [] };
    var repetition = 0;

    function makeAdapter() {
      if (backend && typeof backend.createRun === 'function') return Promise.resolve(backend);
      return createBackend(backend, root).then(function (builtIn) {
        builtIn.createRun = function (context) { return createBrowserSession(builtIn, context.workload, context.workerIndex, context.repetition); };
        return builtIn;
      });
    }
    return makeAdapter().then(function (adapter) {
      if (workload.queueDepth > (adapter.capabilities && adapter.capabilities.maxQueueDepth || MAX_DEPTH)) {
        throw new RangeError(adapter.capabilities.id + ' supports queueDepth no greater than ' + adapter.capabilities.maxQueueDepth + '.');
      }
      if (adapter.capabilities && (workload.fileBytes > adapter.capabilities.maxFileBytes ||
          workload.fileBytes / workload.blockBytes > adapter.capabilities.maxBlocks)) {
        throw new RangeError(adapter.capabilities.id + ' is capped at ' + adapter.capabilities.maxFileBytes + ' bytes and ' + adapter.capabilities.maxBlocks + ' blocks per file.');
      }
      if (workload.workers > 1 && adapter.capabilities && adapter.capabilities.workers === false) {
        throw new RangeError(adapter.capabilities.id + ' does not support independent worker files.');
      }
      function next() {
        if (repetition >= workload.repetitions || signal.aborted) return Promise.resolve();
        var current = repetition++;
        var seed = seedFor(workload, workerIndex, current);
        var session;
        var phaseWorkload = workload;
        var durationPlanning = null;
        var writeState = { versions: new Uint32Array(workload.fileBytes / workload.blockBytes) };
        if (onProgress) onProgress({ phase: 'setup', workerIndex: workerIndex, repetition: current + 1 });
        return Promise.resolve(adapter.createRun({ workload: workload, workerIndex: workerIndex, repetition: current })).then(function (opened) {
          session = opened;
          state.created++;
          if (typeof session.filename === 'string') state.artifactsRemaining.push(session.filename);
          return Promise.resolve(session.prepare(seed));
        }).then(function () {
          var pilotMs = workload.targetOperations ? Math.max(100, workload.warmupMs) : workload.warmupMs;
          if (!pilotMs) return null;
          var pilotWorkload = copyObject(workload);
          pilotWorkload.warmupMs = pilotMs;
          return runDuration(session, pilotWorkload, seed, signal, null, false, workerIndex, current, writeState).then(function (pilot) {
            if (!workload.targetOperations) return pilot;
            var rate = pilot.elapsedMs > 0 ? pilot.completedWindowOperations / pilot.elapsedMs : 0;
            var desiredMs = rate > 0 ? Math.ceil(workload.targetOperations / rate) : workload.durationMs;
            var selectedMs = Math.max(workload.minDurationMs, Math.min(workload.durationMs, desiredMs));
            phaseWorkload = copyObject(workload);
            phaseWorkload.durationMs = selectedMs;
            durationPlanning = { mode: 'pilot-target', targetOperations: workload.targetOperations,
              requestedMaximumMs: workload.durationMs, selectedDurationMs: selectedMs,
              pilotDurationMs: pilot.elapsedMs, pilotOperations: pilot.completedWindowOperations,
              estimatedOperationsAtSelectedDuration: rate * selectedMs };
            return pilot;
          });
        }).then(function () {
          if (signal.aborted) return { elapsedMs: 0, read: metricsResult(operationMetrics(), 0), write: metricsResult(operationMetrics(), 0), intervals: [] };
          return runDuration(session, phaseWorkload, seed, signal, onProgress, true, workerIndex, current, writeState);
        }).then(function (measured) {
          return Promise.resolve(session.flush()).then(function () {
            var verifyResult = { blocksChecked: 0, bytesChecked: 0, passed: true, elapsedMs: 0 };
            var started = now(root);
            var blockCount = workload.fileBytes / workload.blockBytes;
            var i = 0;
            function verifyWrites() {
              if (!workload.verifyWrites || !state.writeBits) return Promise.resolve();
              while (i < blockCount && !(state.writeBits[i >>> 3] & (1 << (i & 7)))) i++;
              if (i >= blockCount) return Promise.resolve();
              var index = i++;
              return Promise.resolve(session.readAt(index * workload.blockBytes, workload.blockBytes)).then(function (bytes) {
                verifyResult.blocksChecked++;
                verifyResult.bytesChecked += workload.blockBytes;
                var info = writePatternInfo(bytes);
                if (info === null || !info.measured || info.version > (writeState.versions[index] || 0) ||
                    !matchesWritePattern(bytes, seed, index, info.version, workload.blockBytes, true)) {
                  verifyResult.passed = false;
                  throw error('IntegrityError', 'Write verification failed at byte ' + (index * workload.blockBytes) + '.');
                }
                return verifyWrites();
              });
            }
            state.writeBits = measured.writtenBlocks;
            return verifyWrites().then(function () {
              verifyResult.elapsedMs = Math.max(0, now(root) - started);
              state.checkedReadOps += measured.read.operations;
              state.checkedWriteBlocks += verifyResult.blocksChecked;
              if (!verifyResult.passed) state.integrityFailures++;
              samples.push({
                workerIndex: workerIndex,
                repetition: current + 1,
                seed: seed,
                elapsedMs: measured.elapsedMs,
                durationPlanning: durationPlanning ? Object.assign({}, durationPlanning, { completedOperations: measured.completedOperations,
                  targetReached: measured.completedOperations >= workload.targetOperations }) : { mode: 'fixed', requestedDurationMs: workload.durationMs },
                maxInFlightOperationsObserved: measured.maxInFlightOperationsObserved,
                read: measured.read,
                write: measured.write,
                intervals: measured.intervals,
                integrity: { readOperationsChecked: measured.read.operations, writeBlocksChecked: verifyResult.blocksChecked,
                  writeBytesChecked: verifyResult.bytesChecked, passed: verifyResult.passed, verificationElapsedMs: verifyResult.elapsedMs },
                backend: adapter.capabilities || { id: adapter.id || 'custom', label: adapter.label || 'Custom backend',
                  maxQueueDepth: adapter.maxQueueDepth || MAX_DEPTH, commitBoundary: adapter.commitBoundary || 'defined by the custom backend',
                  semantics: adapter.semantics || 'Defined by the custom backend.' }
              });
            });
          });
        }).catch(function (e) {
          state.failed++;
          state.integrityFailures += e && e.name === 'IntegrityError' ? 1 : 0;
          samples.push({ workerIndex: workerIndex, repetition: current + 1, status: 'failed', error: e && e.message ? e.message : String(e) });
        }).then(function () {
          if (!session) return;
          return Promise.resolve().then(function () { return session.close(); }).catch(function () {}).then(function () {
            return Promise.resolve(session.cleanup()).then(function (removed) {
              if (removed !== false) {
                state.removed++;
                if (typeof session.filename === 'string') state.artifactsRemaining = state.artifactsRemaining.filter(function (name) { return name !== session.filename; });
              }
              else state.failed++;
            }, function () { state.failed++; });
          });
        }).then(next);
      }
      return next().then(function () {
        var elapsedMs = Math.max(0, now(root) - runStart);
        var measuredElapsedMs = samples.reduce(function (sum, sample) { return sum + (sample.elapsedMs || 0); }, 0);
        var maxInFlightObserved = samples.reduce(function (max, sample) { return Math.max(max, sample.maxInFlightOperationsObserved || 0); }, 0);
        var allRead = operationMetrics();
        var allWrite = operationMetrics();
        samples.forEach(function (sample) {
          if (!sample.read || !sample.write) return;
          mergeOperation(allRead, sample.read);
          mergeOperation(allWrite, sample.write);
        });
        var runStatus = state.failed ? (samples.some(function (s) { return s.status !== 'failed'; }) ? 'partial' : 'failed') : (signal.aborted ? 'stopped' : 'completed');
        return {
          engineVersion: VERSION,
          schemaVersion: 1,
          status: runStatus,
          workload: workload,
          execution: { workerIndex: workerIndex, workerCount: workload.workers, executionContext: options._workerExecutionContext || 'caller context',
            fileBytesPerWorker: workload.fileBytes, maxBytesAllocated: workload.fileBytes, queueDepth: workload.queueDepth,
            maxIopsPerWorker: workload.maxIopsPerWorker, elapsedMs: elapsedMs, measuredElapsedMs: measuredElapsedMs,
            maxInFlightOperationsObserved: maxInFlightObserved },
          backend: adapter.capabilities || { id: adapter.id || 'custom', label: adapter.label || 'Custom backend',
            maxQueueDepth: adapter.maxQueueDepth || MAX_DEPTH, commitBoundary: adapter.commitBoundary || 'defined by the custom backend',
            semantics: adapter.semantics || 'Defined by the custom backend.' },
          totals: { read: metricsResult(allRead, measuredElapsedMs), write: metricsResult(allWrite, measuredElapsedMs) },
          samples: samples,
          integrity: { passed: state.integrityFailures === 0 && samples.every(function (s) { return !s.integrity || s.integrity.passed; }),
            readOperationsChecked: state.checkedReadOps, writeBlocksChecked: state.checkedWriteBlocks,
            failures: state.integrityFailures },
          cleanup: { created: state.created, removed: state.removed, failed: Math.max(0, state.created - state.removed),
            artifactsRemaining: state.artifactsRemaining.slice() },
          methodology: { operationLatency: 'Time from immediately before a backend operation until its Promise resolves or its synchronous call returns; synchronous end timestamps are captured before Promise continuation overhead. Pattern generation and in-phase read verification are outside this latency but remain inside the measured wall-time denominator.',
            throughput: 'Completed payload bytes divided by measured run wall time; includes scheduling, pattern generation and in-phase integrity verification.',
            percentiles: 'Estimated from a fixed logarithmic histogram with 1/16-octave buckets; all operations are counted without retaining an unbounded latency list.',
            cache: 'Browser, operating-system and device caches are uncontrolled.',
            durability: 'Each backend reports its own close, flush or transaction boundary; none proves raw-device durability.' }
        };
      });
    });
  }

  function mergeOperation(target, source) {
    target.operations += source.operations;
    target.bytes += source.bytes;
    var h = target.latency;
    var other = source.latency;
    var i;
    for (i = 0; i < HISTOGRAM_BUCKETS; i++) h.bins[i] += other.histogram[i] || 0;
    h.count += other.count;
    h.sumUs += (other.meanMs || 0) * 1000 * other.count;
    h.sumSquareUs += (Math.pow(other.standardDeviationMs || 0, 2) + Math.pow(other.meanMs || 0, 2)) * 1000000 * other.count;
    if (other.minMs !== null) h.minUs = h.minUs === null ? other.minMs * 1000 : Math.min(h.minUs, other.minMs * 1000);
    if (other.maxMs !== null) h.maxUs = h.maxUs === null ? other.maxMs * 1000 : Math.max(h.maxUs, other.maxMs * 1000);
  }

  function workerScript() {
    return 'var f=' + moduleFactory.toString() + ';f(self,f,true);';
  }
  function workerMain(scope) {
    var runs = Object.create(null);
    scope.onmessage = function (event) {
      var message = event && event.data || {};
      if (message.type === 'stop') {
        if (runs[message.id]) runs[message.id].aborted = true;
        return;
      }
      if (message.type !== 'run') return;
      var signal = { aborted: false };
      runs[message.id] = signal;
      var input = message.workload;
      input.workers = 1;
      var backend = message.backend;
      createBackend(backend, scope).then(function (adapter) {
        adapter.createRun = function (context) { return createBrowserSession(adapter, context.workload, message.workerIndex, context.repetition); };
        return runLocal(input, adapter, { signal: signal, workerIndex: message.workerIndex, _workerExecutionContext: 'dedicated worker',
          onProgress: function (progress) { scope.postMessage({ type: 'progress', id: message.id, progress: progress }); } });
      }).then(function (result) {
        scope.postMessage({ type: 'result', id: message.id, workerIndex: message.workerIndex, result: result });
      }, function (e) {
        scope.postMessage({ type: 'error', id: message.id, workerIndex: message.workerIndex, message: e && e.message ? e.message : String(e) });
      }).then(function () { delete runs[message.id]; });
    };
  }

  function mergeResults(results, workload, backendKind, totalElapsed) {
    var read = operationMetrics();
    var write = operationMetrics();
    var samples = [];
    var cleanup = { created: 0, removed: 0, failed: 0, artifactsRemaining: [] };
    var failures = 0;
    var readChecks = 0;
    var writeChecks = 0;
    var backend = null;
    var measuredElapsed = 0;
    var maxInFlightObserved = 0;
    var sumWorkerMaximumInFlight = 0;
    results.forEach(function (result) {
      cleanup.created += result.cleanup.created;
      cleanup.removed += result.cleanup.removed;
      cleanup.failed += result.cleanup.failed;
      (result.cleanup.artifactsRemaining || []).forEach(function (name) { cleanup.artifactsRemaining.push(name); });
      failures += result.integrity.failures;
      readChecks += result.integrity.readOperationsChecked;
      writeChecks += result.integrity.writeBlocksChecked;
      if (!backend) backend = result.backend;
      measuredElapsed = Math.max(measuredElapsed, result.execution && result.execution.measuredElapsedMs || 0);
      maxInFlightObserved = Math.max(maxInFlightObserved, result.execution && result.execution.maxInFlightOperationsObserved || 0);
      sumWorkerMaximumInFlight += result.execution && result.execution.maxInFlightOperationsObserved || 0;
      result.samples.forEach(function (sample) {
        samples.push(sample);
        if (sample.read && sample.write) { mergeOperation(read, sample.read); mergeOperation(write, sample.write); }
      });
    });
    var failedWorkers = results.filter(function (r) { return r.status === 'failed' || r.status === 'partial'; }).length;
    return {
      engineVersion: VERSION,
      schemaVersion: 1,
      status: failedWorkers ? (failedWorkers === results.length ? 'failed' : 'partial') :
        (results.some(function (r) { return r.status === 'stopped'; }) ? 'stopped' : 'completed'),
      workload: workload,
      execution: { workerCount: results.length, requestedWorkerCount: workload.workers, targetOperations: workload.targetOperations,
        fileBytesPerWorker: workload.fileBytes,
        maxBytesAllocated: workload.fileBytes * results.length, queueDepth: workload.queueDepth,
        aggregateMaximumInFlightOperations: workload.queueDepth * results.length, elapsedMs: totalElapsed,
        measuredElapsedMs: measuredElapsed, maxInFlightOperationsObserved: maxInFlightObserved,
        sumOfWorkerMaximumInFlightOperations: sumWorkerMaximumInFlight,
        executionContext: 'dedicated workers', workerExecution: 'one dedicated worker and one separate test file per worker' },
      backend: backend || { id: backendKind, label: backendKind, semantics: 'Unavailable.' },
      totals: { read: metricsResult(read, measuredElapsed), write: metricsResult(write, measuredElapsed) },
      samples: samples,
      integrity: { passed: failures === 0 && results.every(function (r) { return r.integrity.passed; }),
        readOperationsChecked: readChecks, writeBlocksChecked: writeChecks, failures: failures },
      cleanup: cleanup,
      workers: results,
      methodology: results[0] && results[0].methodology
    };
  }

  function run(input, options) { return runInternal(input, options, false); }
  function runInternal(input, options, plannedInternally) {
    options = options || {};
    var workload;
    try { workload = normalizeWorkloadInternal(input, !plannedInternally); }
    catch (e) { return Promise.reject(e); }
    if (workload.adaptiveSize && !plannedInternally) {
      var requestedBackend = options.backend || 'opfs-sync';
      return planAdaptiveSize(workload, requestedBackend, root).then(function (planned) {
        return runInternal(planned, options, true);
      });
    }
    var backend = options.backend || 'opfs-sync';
    var workerCount = effectiveWorkerCount(workload);
    if (backend && typeof backend.createRun === 'function') {
      if (workerCount > 1) return Promise.reject(new RangeError('A custom backend object must manage its own workers; set workers: 1 or use a targetOperations value that selects one worker.'));
      var customWorkload = copyObject(workload);
      customWorkload.workers = 1;
      return runLocal(customWorkload, backend, options).then(function (result) {
        result.workload = workload;
        result.execution.requestedWorkerCount = workload.workers;
        return result;
      });
    }
    var backendSpec = typeof backend === 'string' ? { kind: backend, options: options.backendOptions || {} } : backend;
    var started = now(root);
    if (!root || typeof root.Worker !== 'function' || !root.Blob || !root.URL || typeof root.URL.createObjectURL !== 'function') {
      if (backendSpec.kind === 'opfs-sync' || options.allowMainThreadFallback !== true) {
        return Promise.reject(new Error('A Blob-backed dedicated Worker is unavailable. Async backends can opt into a labelled main-thread fallback with allowMainThreadFallback: true; opfs-sync requires a worker.'));
      }
      if (workerCount > 1) return Promise.reject(new Error('The main-thread fallback supports one worker only; reduce workers or choose targetOperations below workers.'));
      var fallbackWorkload = copyObject(workload);
      fallbackWorkload.workers = 1;
      return createBackend(backendSpec, root).then(function (adapter) {
        adapter.createRun = function (context) { return createBrowserSession(adapter, context.workload, 0, context.repetition); };
        return runLocal(fallbackWorkload, adapter, options).then(function (result) {
          result.workload = workload;
          result.execution.requestedWorkerCount = workload.workers;
          result.execution.executionContext = 'main-thread fallback';
          return result;
        });
      });
    }
    var blob;
    var url;
    try {
      blob = new root.Blob([workerScript()], { type: 'text/javascript' });
      url = root.URL.createObjectURL(blob);
    } catch (e) { return Promise.reject(new Error('Could not create the self-contained worker script: ' + e.message)); }
    var workers = [];
    var results = [];
    var settled = 0;
    var runId = randomName(root, 'run');
    var abortHandler;
    var completedWorkers = Object.create(null);
    if (options.signal && options.signal.aborted) {
      root.URL.revokeObjectURL(url);
      return Promise.reject(error('AbortError', 'The workload was cancelled before workers started.'));
    }
    return new Promise(function (resolve, reject) {
      function finish() {
        if (settled < workerCount) return;
        workers.forEach(function (worker) { try { worker.terminate(); } catch (ignore) {} });
        root.URL.revokeObjectURL(url);
        if (options.signal && abortHandler) options.signal.removeEventListener('abort', abortHandler);
        resolve(mergeResults(results, workload, backendSpec.kind, Math.max(0, now(root) - started)));
      }
      function failOne(index, message) {
        if (completedWorkers[index]) return;
        completedWorkers[index] = true;
        settled++;
        if (workers[index]) { try { workers[index].terminate(); } catch (ignore) {} }
        results.push({ engineVersion: VERSION, schemaVersion: 1, status: 'failed',
          backend: { id: backendSpec.kind, label: backendSpec.kind, semantics: 'Worker initialization or execution failed.' },
          samples: [{ workerIndex: index, status: 'failed', error: message }],
          totals: { read: { operations: 0, bytes: 0, latency: histogramResult(histogram()) }, write: { operations: 0, bytes: 0, latency: histogramResult(histogram()) } },
          integrity: { passed: false, readOperationsChecked: 0, writeBlocksChecked: 0, failures: 1 },
          cleanup: { created: 0, removed: 0, failed: 1 }, methodology: null });
        finish();
      }
      function onAbort() {
        workers.forEach(function (worker) { try { worker.postMessage({ type: 'stop', id: runId }); } catch (ignore) {} });
      }
      if (options.signal) {
        abortHandler = onAbort;
        options.signal.addEventListener('abort', abortHandler, { once: true });
      }
      var workerIndex;
      for (workerIndex = 0; workerIndex < workerCount; workerIndex++) (function (index) {
        var worker;
        try { worker = new root.Worker(url); }
        catch (e) { failOne(index, e.message || 'Could not create a dedicated worker.'); return; }
        workers[index] = worker;
        worker.onmessage = function (event) {
          var message = event && event.data || {};
          if (message.id !== runId) return;
          if (message.type === 'progress' && typeof options.onProgress === 'function') {
            try { options.onProgress(message.progress); } catch (ignore) {}
          } else if (message.type === 'result') {
            if (completedWorkers[index]) return;
            completedWorkers[index] = true;
            settled++;
            results.push(message.result);
            finish();
          } else if (message.type === 'error') failOne(index, message.message || 'Worker failed.');
        };
        worker.onerror = function (event) {
          if (settled >= workerCount) return;
          failOne(index, event && event.message ? event.message : 'Dedicated worker stopped unexpectedly; cleanup may require manual recovery.');
        };
        var single = {};
        Object.keys(workload).forEach(function (key) { single[key] = workload[key]; });
        single.workers = 1;
        if (workload.targetOperations > 0) single.targetOperations = targetForWorker(workload.targetOperations, workerCount, index);
        try { worker.postMessage({ type: 'run', id: runId, workerIndex: index, workload: single, backend: backendSpec }); }
        catch (e) { failOne(index, 'Backend options could not be passed to the worker: ' + (e.message || e)); }
      })(workerIndex);
    });
  }

  var api = {
    version: VERSION,
    apiVersion: API_VERSION,
    maxFileBytes: MAX_FILE_BYTES,
    normalizeWorkload: normalizeWorkload,
    summarize: summarize,
    supports: supports,
    authorizeDirectory: authorizeDirectory,
    requestDirectoryPermission: requestDirectoryPermission,
    listArtifacts: listArtifacts,
    cleanupArtifacts: cleanupArtifacts,
    createBackend: createBackend,
    planAdaptiveSize: planAdaptiveSize,
    patternBlock: patternBlock,
    matchesPattern: matchesPattern,
    run: run,
    runLocal: runLocal
  };
  if (workerBootstrap === true) workerMain(root);
  return api;
});
