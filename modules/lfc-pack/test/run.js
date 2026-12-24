// Copyright (c) 2026 LFC Foundry. MIT License.
// lfc-pack checks, pass/fail only (Node 22): value-exact and byte-exact round trips, key and range reads, helper workers, and the Python reader on files this build wrote.
// Uses made-up data only. Run: node modules/lfc-pack/test/run.js
'use strict';
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const JF = require('../lfc-pack.js'), cases = require('./cases.js');
let fail = 0;
// Steps run side by side, one per processor (LFC_PACK_JOBS=1 runs them one at a time). Every step is its own process.
// step() returns a promise, for the two steps that read files another step writes.
// A step that fails beside others is run once more alone; if it passes alone it is printed as pass* with its first output, so it stays visible.
const JOBS = Math.max(1, +process.env.LFC_PACK_JOBS || os.availableParallelism()), queue = [], times = []; let busy = 0;
const run1 = (cmd, args) => new Promise((done) => { const t0 = Date.now(), p = spawn(cmd, args, { cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'] }); let o = '', e = ''; p.stdout.on('data', (d) => o += d); p.stderr.on('data', (d) => e += d); p.on('error', (x) => done({ status: 1, out: String(x), s: 0 })); p.on('close', (status) => done({ status, out: (o + e).trim().split('\n').slice(-3).join(' | '), s: (Date.now() - t0) / 1000 })); });
const pump = () => { while (busy < JOBS && queue.length) { busy++; queue.shift()().then(() => { busy--; pump(); }); } };
const retry = [];
const step = (name, cmd, args, next) => new Promise((done) => { queue[next ? 'unshift' : 'push'](async () => { const r = await run1(cmd, args); times.push([r.s, name]); if (r.status === 0) console.log('ok   ' + name + ': ' + r.out.slice(0, 200)); else retry.push({ name, cmd, args, first: r.out }); done(); }); pump(); });
(async () => {
  await JF.init();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jf-py-')); let i = 0;
  for (const [, t] of cases) for (const block of [undefined, 'flat', 'nested']) for (const ex of [false, true]) { const nm = (i++) + (ex ? 'x' : ''); fs.writeFileSync(path.join(dir, nm + '.lfc'), JF.pack(t, { block, exact: ex })); fs.writeFileSync(path.join(dir, nm + '.src'), t); }
  // 1.7.0: number columns that use memory-compression 4.0.0's context table pages (V3 kind 9): a bursty walk (steps of about 1 then about 1,000) and 2-decimal walks
  { let s = 909 >>> 0; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; let v = 0, k = 1, c = 0, t = '';
    for (let q = 0; q < 74536; q++) { if (r() < 0.01) k = k > 1 ? 1 : 1000; v += Math.round((r() - 0.5) * k); c += Math.round((r() - 0.5) * (q % 3 ? 10 : 1000)); t += '{"b":' + v + ',"c":' + (c / 100) + '}\n'; }
    fs.writeFileSync(path.join(dir, 'ctx.lfc'), JF.pack(t)); fs.writeFileSync(path.join(dir, 'ctx.src'), t); }
  const canonicalText = '{"b":0,"١":1,"2":2}\n';
  fs.writeFileSync(path.join(dir, 'canonical.lfc'), JF.pack(canonicalText));
  fs.writeFileSync(path.join(dir, 'canonical.src'), canonicalText);
  // the long ones first, so the short ones fill in beside them
  const v2dir = path.join(dir, 'v2'); fs.mkdirSync(v2dir);
  const made = step('format 2 test files (made fresh, read back here)', 'node', ['v2/vectors.cjs', v2dir]);
  made.then(() => { for (const p of ['0/2', '1/2']) step('python reader, format 2 tables, part ' + p, 'python3', ['-I', 'pyv2.py', v2dir, p], true); });
  for (const p of ['cache', 'templates', 'edited', 'files']) step('format 2 tables: reader cache, values one at a time (1.8.5), ' + p, 'node', ['v2/readcache.test.js', p]);
  step('round trips (auto, nested, flat)', 'node', ['roundtrip.cjs']);
  step('metadata section', 'node', ['meta.cjs']);
  step('columns named constructor, toString, __proto__ and so on', 'node', ['inherited-names.cjs']);
  step('column summaries (section 20)', 'node', ['summary.cjs']);
  step('sortBy and keepOrder', 'node', ['sortby.cjs']);
  step('graph section (23)', 'node', ['graph.cjs']);
  step('quantile, countAbove, countBelow from the summary', 'node', ['quantile.cjs']);
  step('scramble and progressive', 'node', ['scramble.cjs']);
  step('geo preset (24)', 'node', ['geo.cjs']);
  step('two-way views (22)', 'node', ['views.cjs']);
  step('reads into reusable arrays (parallel, dates, bytes)', 'node', ['intoparallel.cjs']);
  step('xxh64 block checks', 'node', ['xxh.cjs']);
  step('deflated wasm: zlib and JS inflater', 'node', ['inflate.cjs']);
  step('packParallel dispatch', 'node', ['dispatch.cjs']);
  step('overlapping helper calls', 'node', ['overlap.cjs']);
  step('frame arena', 'node', ['arena.cjs']);
  step('byte-exact switch', 'node', ['exact.cjs']);
  step('per-path strings pick', 'node', ['pathspick.cjs']);
  step('key and range reads', 'node', ['query.cjs']);
  step('equality reads (B19)', 'node', ['equalsread.cjs']);
  step('equality reads in stored bytes (P13, P14)', 'node', ['eqbytes.cjs']);
  step('column reads (B20)', 'node', ['b20cols.cjs']);
  step('delta saves (prototype)', 'node', ['delta.cjs']);
  step('lazy rows (opt-in)', 'node', ['lazyrows.cjs']);
  step('helper workers', 'node', ['pool.cjs']);
  step('helper workers: byte limits, cancel', 'node', ['--expose-gc', 'pool-budget.cjs']);
  step('block-parallel pack', 'node', ['parallel.cjs']);
  step('packBlock + pushPacked (workers)', 'node', ['packblock.cjs']);
  step('packParallelStream', 'node', ['pstream.cjs']);
  step('keys option on nested blocks', 'node', ['nestedkeys.cjs']);
  step('uuid columns and sampled layout choice', 'node', ['sampled.cjs']);
  step('long, exponent and -0 numbers', 'node', ['longnums.cjs']);
  step('mixed-kind keys', 'node', ['mixedkinds.cjs']);
  step('uuid columns from wasm', 'node', ['uuidcols.cjs']);
  step('range reads build matching rows only', 'node', ['rangesel.cjs']);
  step('null plane (column type N)', 'node', ['nullplane.cjs'])
  step('date columns (column type W)', 'node', ['datecol.cjs']);
  step('date forms with a space and six fraction digits (format minor 3)', 'node', ['datecol2.cjs']);
  step('block-size guess for timestamp and small number columns (1.6.1)', 'node', ['sizeguess.cjs']);
  step('hold hook between blocks (1.6.4)', 'node', ['hold.cjs']);
  step('whole-second date columns stored as seconds (date form bit 8)', 'node', ['datesec.cjs']);
  step('quick Save tier (packBlock tier quick) reads back like tier save', 'node', ['quickmode.cjs']);
  step('small blocks with no tier take the quick layouts (1.8.4)', 'node', ['smallquick.cjs']);
  step('date refusal sample and UTF-8 labels check (bytes columns)', 'node', ['bytecol-b72.cjs']);
  step('wide text columns: same bytes with the kernels on and off', 'node', ['bytecol-wide.cjs']);
  step('date count boundary (typed table)', 'node', ['datemany.cjs']);
  step('timestamp row previews', 'node', ['tspreview.cjs']);
  step('label tables for dictionary columns cut into several blocks (section 19, format minor 4)', 'node', ['labels19.cjs']);
  step('typed timestamp columns for packBlock give the text path\'s bytes (0.13.4)', 'node', ['tscol.cjs']);
  step('dates: numbers read option (0.13.6)', 'node', ['datesnum.cjs']);
  step('warm({ rows }) packs the first caller rows (B76)', 'node', ['warmrows.cjs']);
  step('typed NaN number columns (B74p6)', 'node', ['nancol.cjs']);
  step('non-ASCII text in the flat path (SIMD and not)', 'node', ['nonascii.cjs']);
  step('variable-length string round trip (Workbench probe)', 'node', ['varlen-roundtrip.cjs']);
  step('decoder-only build', 'node', ['readonly.cjs']);
  step('trim (fresh wasm memory)', 'node', ['trim.cjs']);
  step('many number paths', 'node', ['manypaths.cjs']);
  step('negative first value', 'node', ['negfirst.cjs']);
  step('tables and plain values', 'node', ['tables.cjs']);
  step('empty strings kept (flat writer)', 'node', ['emptystr.cjs']);
  step('warm() opt-in warm-up', 'node', ['warm.cjs']);
  step('one huge JSON document', 'node', ['bigdoc.cjs']);
  step('open(): block-at-a-time reads from a Blob or read()', 'node', ['open.cjs']);
  step('first block of a big save is small (B22)', 'node', ['headblock.cjs']);
  step('open().readAhead()', 'node', ['readahead.cjs']);
  step('number kernel and folded row check (B25 + B26)', 'node', ['numkernel.cjs']);
  step('packRowsParallel (B28)', 'node', ['b28.cjs']);
  step('packParallel(Blob) (B30)', 'node', ['b30.cjs']);
  step('lfc-pack-format1.js: same format 1 bytes, format 2 refused', 'node', ['format1.cjs']);
  step('slim memory-compression: same bytes as the full module', 'node', ['v2/mcslim.test.js']);
  step('format 2 tables: both formats through one LfcPack', 'node', ['v2/formats.test.js']);
  step('format 2 tables: edit while packed', 'node', ['v2/edit.test.js']);
  step('format 3 tables: row inserts and deletes while packed (2.0)', 'node', ['v2/rows.test.js']);
  step('format 3 damaged files: refused or read, never hung or wrong row counts (2.0)', 'node', ['v2/damage.test.js']);
  step('format 2 tables: several tables, documents and files', 'node', ['v2/parts.test.js']);
  step('format 2 tables: streams', 'node', ['v2/stream.test.js']);
  step('format 2 tables: text as bytes, warm() (1.5.0)', 'node', ['v2/textbytes.test.js']);
  step('format 2 tables: date-time columns (1.6.0, format 2.2)', 'node', ['v2/dates.test.js']);
  step('text that starts with U+FEFF comes back as written (1.8.9)', 'node', ['marks.cjs']);
  step('text given as bytes becomes strings in one go (2.0.3)', 'node', ['words-in-one-go.cjs']);
  step('packColumnsParallel (B34)', 'node', ['b34.cjs']);
  step('numberTrial: false (1.4.0)', 'node', ['numbertrial.cjs']);
  step("tier: 'save' (1.8.0)", 'node', ['tier-save.cjs']);
  step('dictionary text blocks in one wasm call (1.8.2)', 'node', ['dcol.cjs']);
  step('number columns with empty cells split in wasm (1.8.2)', 'node', ['nansplit.cjs']);
  step('unpackColumnsParallel (B35)', 'node', ['b35.cjs']);
  step('aggregate (B40)', 'node', ['aggregate.cjs']);
  step("nulls: 'NaN' (B42)", 'node', ['nullsnan.cjs']);
  step('unpackRowsParallel (B38)', 'node', ['b38.cjs']);
  step('chosen rows of a block: block(i, { rows })', 'node', ['blockrows.cjs']);
  step('blocks given as columns: packBlock(columns)', 'node', ['packblockcols.cjs']);
  step('optional M candidate fallback: general number writer', 'node', ['mcandidate.cjs', 'general']);
  step('optional M candidate fallback: typed wide and successful M', 'node', ['mcandidate.cjs', 'typed-wide']);
  step('optional M candidate fallback: typed small-scale path', 'node', ['mcandidate.cjs', 'typed-small']);
  step('optional M candidate fallback: typed decimal-scale path', 'node', ['mcandidate.cjs', 'typed-decimal']);
  step('block-size estimate for a column table gives the same blocks (0.14.5)', 'node', ['estcols.cjs']);
  step('column reads of files with nested blocks', 'node', ['nestedcols.cjs']);
  step('per-column checks on row saves (B55)', 'node', ['b55.cjs']);
  step('unpackColumns into (0.10.33)', 'node', ['into.cjs']);
  step('fast: true saves (0.10.34)', 'node', ['fast.cjs']);
  step('Firefox text counts forced on (B59/B60, 0.10.35)', 'node', ['b59.cjs']);
  step('faster row loop gives the same bytes (B61, 0.10.36)', 'node', ['b61.cjs']);
  step('packBlock dictionary columns give the same bytes as text (0.10.38)', 'node', ['dictcol.cjs']);
  step('-0 number columns stored as 0 on the column path (0.26.13)', 'node', ['negzero.cjs']);
  step('wasm template builder gives the same files (B57)', 'node', ['b57.cjs']);
  step('positions (W1)', 'node', ['positions.cjs']);
  step('nested equality: P13g late fallback', 'node', ['p13g-late-fallback.cjs']);
  step('text as bytes read option', 'node', ['textbytes.cjs']);
  step('sparse tables (rows with missing keys)', 'node', ['sparseread.cjs']);
  step('python reader', 'python3', ['-I', 'pycases.py', dir]);
  const written = step('python writer', 'python3', ['-I', 'pywriter.py', dir]);
  written.then(() => step('python writer files in JS', 'node', ['pywriter.cjs', dir], true));
  while (busy || queue.length) await new Promise((r) => setTimeout(r, 20));
  for (const f of retry) { const r = await run1(f.cmd, f.args); if (r.status) fail++; console.log((r.status ? 'FAIL ' : 'pass* ') + f.name + ': ' + (r.status ? r.out : 'passed alone, failed beside others: ' + f.first).slice(0, 400)); }
  console.log('slowest: ' + times.sort((a, b) => b[0] - a[0]).slice(0, 6).map(([t, n]) => n.slice(0, 40) + ' ' + t.toFixed(1) + ' s').join(', '));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fail ? fail + ' step(s) failed' : 'all lfc-pack checks passed'); process.exit(fail ? 1 : 0);
})();
