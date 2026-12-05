// Copyright (c) 2026 LFC Foundry. MIT License.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require(process.env.LFC_PACK_110 || '');
const taskRoot = path.resolve(__dirname, '..');
const outDir = path.join(taskRoot, 'work/out');
const reportDir = path.join(taskRoot, 'work/cs');
const names = ['sec_num', 'sec_pre', 'ecom', 'sba', 'sec_tag', 'sba_late', 'ipl', 'landreg', 'exo', 'pv', 'wiki'];
if (L.version !== '1.1.0') throw new Error(`Expected lfc-pack 1.1.0, found ${L.version}`);

function sameColumn(expected, actual) {
  if (!actual || expected.length !== actual.length) return false;
  for (let i = 0; i < expected.length; i++) if (!Object.is(expected[i], actual[i])) return false;
  return true;
}

(async function main() {
  await L.init();
  fs.mkdirSync(reportDir, { recursive: true });
  const results = [];
  for (const name of names) {
    const source = JSON.parse(fs.readFileSync(path.join(outDir, name + '.cols.json'), 'utf8'));
    const columns = {};
    for (const [key, col] of Object.entries(source)) {
      columns[key] = col.num ? Float64Array.from(col.v, value => value == null ? NaN : value) : col.v;
    }
    const file = await L.packColumnsParallel(columns, {});
    const decoded = await L.unpackColumnsParallel(file, { nulls: 'NaN' });
    for (const [key, expected] of Object.entries(columns)) {
      if (!sameColumn(expected, decoded[key])) throw new Error(`${name}.${key}: lfc-pack 1.1.0 read-back mismatch`);
    }
    const view = L.tables.open(file);
    const trailer = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const storedIndexBytes = file.byteLength - 24 - view.indexStart;
    const trailerStoredBytes = trailer.getUint32(file.byteLength - 24, true);
    const rawIndexBytes = trailer.getUint32(file.byteLength - 20, true) || trailerStoredBytes;
    if (storedIndexBytes !== trailerStoredBytes) throw new Error(`${name}: index length disagrees with trailer`);
    const keys = Object.keys(source);
    const rows = source[keys[0]].v.length;
    const estimatedIndexBytes = 40 + keys.reduce((sum, key) => sum + Buffer.byteLength(key, 'utf8') + 8, 0) +
      Math.ceil(rows / 65536) * keys.length * 24;
    const result = {
      dataset: name, rows, columns: keys.length, lfcPackVersion: L.version,
      fileBytes: file.byteLength, storedIndexBytes, rawIndexBytes,
      protoEstimateBytes: estimatedIndexBytes,
      protoEstimateDeltaBytes: estimatedIndexBytes - storedIndexBytes,
      readBackExact: true,
    };
    fs.writeFileSync(path.join(reportDir, `lfcpack-1.1.0-${name}.lfc`), file);
    results.push(result);
    console.log(name, 'rows', rows, 'columns', keys.length, 'file', file.byteLength,
      'index stored/raw', `${storedIndexBytes}/${rawIndexBytes}`, 'proto estimate', estimatedIndexBytes,
      'read-back exact', true);
  }
  fs.writeFileSync(path.join(reportDir, 'task-f-index-1.1.0.json'), JSON.stringify(results, null, 2) + '\n');
})().catch(error => { console.error(error && error.stack || error); process.exitCode = 1; });
