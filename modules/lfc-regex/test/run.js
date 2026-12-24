#!/usr/bin/env node
/* Copyright (c) 2026 LFC Foundry. MIT License.
   Checks for lfc-regex: random patterns and texts against the JavaScript standard, everyday calls against the browser's own, close spelling against a plain slow counter, and the table helpers.
   Run: node modules/lfc-regex/test/run.js   Exit code 1 on any failure. */
'use strict';
const L = require('../lfc-regex.js'), checks = require('./checks.js');
(async () => { const before = new L('a+'); const early = before.replace('caat', 'x') === 'cxt'; await L.init(); const r = checks(L, 1500, 7); if (early) r.right++; else r.bad.push('works before init'); console.log(r.right + ' checks right, ' + r.bad.length + ' wrong'); r.bad.slice(0, 10).forEach((b) => console.log('FAIL ' + b)); process.exit(r.bad.length ? 1 : 0); })();
