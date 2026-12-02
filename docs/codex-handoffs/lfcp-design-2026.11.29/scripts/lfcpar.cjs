/* Copyright (c) 2026 LFC Foundry. MIT License. */
'use strict';

const L = require('../../../../modules/lfc-pack/lfc-pack.js');
const fs = require('fs');
const anat = require('./anat.cjs');
const OUT = 'work/out';

function sameColumn(expected, actual) {
  if (!actual || expected.length !== actual.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (!Object.is(expected[i], actual[i])) return false;
  }
  return true;
}

(async function () {
  await L.init();
  for (const name of process.argv.slice(2)) {
    const js = JSON.parse(fs.readFileSync(`${OUT}/${name}.cols.json`, 'utf8'));
    const cols = {};
    for (const [key, col] of Object.entries(js)) {
      cols[key] = col.num ? Float64Array.from(col.v, value => value == null ? NaN : value) : col.v;
    }
    const file = await L.packColumnsParallel(cols, {});
    const readback = await L.unpackColumnsParallel(file, { nulls: 'NaN' });
    for (const [key, expected] of Object.entries(cols)) {
      if (!sameColumn(expected, readback[key])) {
        throw new Error(`${name}.${key} lfc-pack read-back mismatch`);
      }
    }
    fs.writeFileSync(`${OUT}/${name}.par.lfc`, file);
    let anatomy = null;
    try { anatomy = anat(`${OUT}/${name}.par.lfc`); } catch (_) { /* format 2 is not read by the format 1 anatomy helper */ }
    console.log(name, 'packColumnsParallel', file.length, 'bytes; read-back exact', anatomy ? 'footer ' + anatomy.footerStored : '(format 2)');
  }
})().catch(error => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
