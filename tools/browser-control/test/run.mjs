import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

await import('./unit.mjs');
const here = path.dirname(fileURLToPath(import.meta.url));
const result = spawnSync('python3', [path.join(here, 'protocol.py')], { cwd: path.resolve(here, '../../..'), stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
