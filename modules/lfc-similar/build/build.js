// node build/build.js names.csv : cleans and packs the nickname list into ../lfc-similar.js
// Copyright (c) 2026 LFC Foundry. MIT License.
const fs = require('fs'), p = require('path'); const rows = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).slice(1).map(l => l.split(',')).filter(r => r.length === 3);
const drop = new Set(['bill fred']); // wrong in the source list
const m = new Map(), seen = new Set(); for (const [a, , b] of rows) { const k = a < b ? a + ' ' + b : b + ' ' + a; if (!/^[a-z]+$/.test(a + b) || a === b || a.length < 2 || b.length < 2 || drop.has(k) || seen.has(k)) continue; seen.add(k); if (!m.has(a)) m.set(a, []); m.get(a).push(b); }
const s = [...m].map(([a, l]) => a + ':' + l.join(',')).join(';'); fs.writeFileSync(p.join(__dirname, '../lfc-similar.js'), fs.readFileSync(p.join(__dirname, 'lfc-similar.src.js'), 'utf8').replace('/*NICK*/', () => s)); console.log(m.size + ' names, ' + seen.size + ' pairs, ' + s.length + ' bytes of list');
