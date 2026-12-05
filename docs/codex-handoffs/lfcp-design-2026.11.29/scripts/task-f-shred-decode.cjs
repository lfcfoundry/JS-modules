// Copyright (c) 2026 LFC Foundry. MIT License.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const taskRoot = path.resolve(__dirname, '..');
const input = path.resolve(taskRoot, process.argv[2] || '');
const name = process.argv[3];
if (!name || !input.startsWith(taskRoot + path.sep)) {
  throw new Error('Usage: node scripts/task-f-shred-decode.cjs work/data/<story>.jsonl <safe-name>');
}
const sourceRows = fs.readFileSync(input, 'utf8').split('\n').filter(line => line.trim());
execFileSync(process.execPath, ['scripts/shred.cjs', path.relative(taskRoot, input), name], {
  cwd: taskRoot, stdio: 'inherit',
});
const out = path.join(taskRoot, 'work/out');
const cols = JSON.parse(fs.readFileSync(path.join(out, name + '.cols.json'), 'utf8'));
const shapes = fs.readFileSync(path.join(out, name + '.shapes.txt'), 'utf8').split('\n');
const parsed = new Map();

function parseShape(template) {
  if (parsed.has(template)) return parsed.get(template);
  let result = '';
  let inString = false;
  let escaped = false;
  const holes = new Map();
  let next = 0;
  for (const ch of template) {
    if (inString) {
      result += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      result += ch;
    } else if (ch === '#' || ch === '$' || ch === '?') {
      const token = `__LFC_SHRED_HOLE_${next++}__`;
      holes.set(token, ch);
      result += JSON.stringify(token);
    } else {
      result += ch;
    }
  }
  const value = { tree: JSON.parse(result), holes };
  parsed.set(template, value);
  return value;
}

function rebuild(value, row, currentPath, holes) {
  if (typeof value === 'string' && holes.has(value)) {
    const kind = holes.get(value);
    const col = cols[currentPath];
    if (!col || row >= col.v.length) throw new Error(`missing leaf ${JSON.stringify(currentPath)} at row ${row}`);
    const leaf = col.v[row];
    if (kind === '#') {
      if (typeof leaf !== 'number') throw new Error(`number leaf mismatch at ${currentPath}`);
      return leaf;
    }
    if (kind === '$') {
      if (typeof leaf !== 'string') throw new Error(`text leaf mismatch at ${currentPath}`);
      return leaf;
    }
    const decoded = JSON.parse(String(leaf));
    if (typeof decoded !== 'boolean') throw new Error(`boolean leaf mismatch at ${currentPath}`);
    return decoded;
  }
  if (Array.isArray(value)) return value.map((item, index) => rebuild(item, row, currentPath + `[${index}]`, holes));
  if (value && typeof value === 'object') {
    const object = {};
    for (const [key, item] of Object.entries(value)) {
      object[key] = rebuild(item, row, currentPath + `.${key}`, holes);
    }
    return object;
  }
  return value;
}

const roundTrips = [];
for (let row = 0; row < sourceRows.length; row++) {
  const shapeCode = cols.$shape.v[row];
  const template = shapes[shapeCode];
  if (typeof template !== 'string') throw new Error(`missing shape ${shapeCode} at row ${row}`);
  const { tree, holes } = parseShape(template);
  const value = rebuild(tree, row, '', holes);
  const encoded = JSON.stringify(value);
  if (encoded !== sourceRows[row]) {
    throw new Error(`byte mismatch at row ${row}\nexpected ${sourceRows[row]}\nactual   ${encoded}`);
  }
  roundTrips.push(encoded);
}
const bytes = Buffer.from(roundTrips.join('\n') + '\n');
const original = Buffer.from(sourceRows.join('\n') + '\n');
if (!bytes.equals(original)) throw new Error('whole JSONL byte comparison failed');
console.log(name, 'rows', roundTrips.length, 'canonical JSONL bytes', bytes.length, 'byte-for-byte value-exact round trip', true);
