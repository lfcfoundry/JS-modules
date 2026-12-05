// Copyright (c) 2026 LFC Foundry. MIT License
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const exampleRoot = path.resolve('../../../../story-editor/examples');
const dataRoot = 'work/data';
fs.mkdirSync(dataRoot, { recursive: true });
const files = fs.readdirSync(exampleRoot).filter((name) => name.endsWith('.story.json')).sort();
if (!files.length) throw new Error('No .story.json examples found in ' + exampleRoot);

for (const file of files) {
  const raw = fs.readFileSync(path.join(exampleRoot, file));
  const story = JSON.parse(raw.toString('utf8'));
  const rows = [];
  const { items = [], givens = [], passages = [], ...metadata } = story;
  rows.push(Object.assign({ recordType: 'story' }, metadata));
  for (const [recordType, entries] of [['item', items], ['given', givens], ['passage', passages]]) {
    entries.forEach((value, ordinal) => rows.push({ recordType, storyId: story.id, ordinal, value }));
  }
  const stem = path.basename(file, '.story.json');
  const name = 'story_' + stem.replace(/[^A-Za-z0-9_-]/g, '_');
  const jsonl = path.join(dataRoot, name + '.jsonl');
  fs.writeFileSync(jsonl, rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
  execFileSync(process.execPath, ['scripts/shred.cjs', jsonl, name], { stdio: 'inherit' });
  console.log(name, 'file', file, 'sha256', crypto.createHash('sha256').update(raw).digest('hex'),
    'bytes', raw.length, 'rows', rows.length, 'items', items.length, 'givens', givens.length,
    'passages', passages.length);
}
