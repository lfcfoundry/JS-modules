/* Copyright (c) 2026 LFC Foundry. MIT License. */
'use strict';

const fs = require('fs');
const path = require('path');

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

function resolveFileWithin(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative)) return null;
  try {
    const realRoot = fs.realpathSync(root);
    const candidate = fs.realpathSync(path.resolve(realRoot, relative));
    if (!isWithin(realRoot, candidate) || candidate === realRoot || !fs.statSync(candidate).isFile()) return null;
    return candidate;
  } catch (_) {
    return null;
  }
}

module.exports = { resolveFileWithin };
