/* Copyright (c) 2026 LFC Foundry. MIT License. */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveFileWithin } = require('./task-a-paths.cjs');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lfcp-path-check-'));
try {
  const root = path.join(temp, 'allowed');
  const sibling = path.join(temp, 'allowed-secret');
  fs.mkdirSync(root);
  fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(root, 'ok.txt'), 'ok');
  fs.writeFileSync(path.join(sibling, 'secret.txt'), 'secret');
  assert.strictEqual(resolveFileWithin(root, 'ok.txt'), path.join(root, 'ok.txt'));
  assert.strictEqual(resolveFileWithin(root, '../allowed-secret/secret.txt'), null, 'sibling-prefix escape');
  assert.strictEqual(resolveFileWithin(root, '../../etc/passwd'), null, 'parent traversal');
  fs.symlinkSync(sibling, path.join(root, 'linked'), 'dir');
  assert.strictEqual(resolveFileWithin(root, 'linked/secret.txt'), null, 'symlink escape');
  console.log('PASS: contained file, traversal, sibling-prefix, and symlink checks');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
