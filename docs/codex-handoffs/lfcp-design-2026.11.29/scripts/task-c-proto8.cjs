// Copyright (c) 2026 LFC Foundry. MIT License
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const out = 'work/out';
const cs = 'work/cs';
fs.mkdirSync(cs, { recursive: true });
const files = fs.readdirSync(out).filter((name) =>
  /^(?:tf_|nf_|story_).+\.cols\.json$/.test(name)).sort();
const names = files.map((name) => name.slice(0, -10));
const grouped = new Map();
for (const name of names) {
  const family = name.startsWith('tf_') ? name.replace(/_(?:glyphs|contours|points)$/, '')
    : name.startsWith('nf_') ? name.replace(/_(?:nodes|links)$/, '') : name;
  if (!grouped.has(family)) grouped.set(family, []);
  grouped.get(family).push(name);
}

const logPath = path.join(cs, 'task-c-proto8.txt');
fs.writeFileSync(logPath, '');
for (const [family, group] of grouped) {
  const result = spawnSync(process.execPath,
    ['--max-old-space-size=12000', '--stack-size=65500', 'scripts/proto8.cjs', ...group],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const chunk = `\n### ${family}\n${result.stdout || ''}${result.stderr || ''}`;
  fs.appendFileSync(logPath, chunk);
  process.stdout.write(chunk);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${family}: proto8 exited ${result.status}`);
}
console.log('log', logPath, 'groups', grouped.size, 'tables', names.length);
