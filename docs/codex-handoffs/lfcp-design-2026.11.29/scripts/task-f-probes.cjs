// Copyright (c) 2026 LFC Foundry. MIT License.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { createRequire } = require('module');

const root = __dirname;
const protoPath = path.join(root, 'proto8.cjs');
const source = fs.readFileSync(protoPath, 'utf8');
const marker = '(async()=>{if(M.init)await M.init();';
const end = source.indexOf(marker);
if (end < 0) throw new Error('Could not locate proto8 runner boundary');
const context = vm.createContext({
  require: createRequire(protoPath),
  process: { env: { ...process.env, STREAM: '1', EXC: '1' } },
  Buffer, TextEncoder, TextDecoder, Float64Array, Uint8Array, console,
});
vm.runInContext(source.slice(0, end) +
  '\nglobalThis.taskF = { M, key, same, encLink, decLink, encText, decText, frontList, unFront, U, unvint };',
  context, { filename: protoPath });
const p = context.taskF;

(async function main() {
  if (p.M.init) await p.M.init();
  const checks = [];
  const check = (name, pass, detail) => {
    checks.push({ name, pass: !!pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  };

  const linked = p.encLink(Array(8).fill('same'), [-0, 0, -0, 0, -0, 0, -0, 0], true, Infinity);
  const linkedValues = p.decLink(linked, Array(8).fill('same'));
  const wrong = linkedValues.reduce((n, value, i) => n + (Object.is(value, [-0, 0, -0, 0, -0, 0, -0, 0][i]) ? 0 : 1), 0);
  check('F1 signed-zero link round trip', p.key(-0) !== p.key(0) && !!linked && linked.ne === 4 && wrong === 0,
    `key(-0)!==key(0) ${p.key(-0) !== p.key(0)}; link exceptions ${linked && linked.ne}; wrong signed-zero rows ${wrong}/8`);
  const nanLink = p.encLink(['group', 'group'], [NaN, null], true, Infinity);
  const nanDecoded = p.decLink(nanLink, ['group', 'group']);
  check('F1 NaN/null convention', p.key(NaN) === p.key(null) && p.same(NaN, null) &&
    !!nanLink && nanLink.ne === 0 && nanDecoded.every(value => value === null),
    `NaN/null keys match; link exceptions ${nanLink && nanLink.ne}; decoded ${JSON.stringify(nanDecoded)} under the documented NaN-as-null convention`);
  check('F1 numeric-looking text separation', p.key(1) !== p.key('1') && p.key(1e21) !== p.key('1e+21'),
    `number/text keys differ; 1e21 key is ${p.key(1e21)}`);

  const nullSource = [null, null, 1, 1, null, 1];
  const nullTarget = ['n', 'other', 'x', 'x', 'n', 'x'];
  const nullLink = p.encLink(nullSource, nullTarget, false, Infinity);
  const nullDecoded = p.decLink(nullLink, nullSource);
  check('F4 null link source and exception', !!nullLink && nullLink.ne === 1 &&
    nullDecoded.every((value, i) => value === nullTarget[i]),
    `link made ${!!nullLink}; exceptions ${nullLink && nullLink.ne}; values exact ${nullDecoded.every((value, i) => value === nullTarget[i])}`);

  const words = new Array(150000);
  for (let i = 0; i < words.length; i++) {
    if (i < 65536) words[i] = `old_${String(i % 30).padStart(2, '0')}_` + 'a'.repeat(48);
    else if (i < 131072) words[i] = i % 5 === 0
      ? `old_${String(i % 30).padStart(2, '0')}_` + 'a'.repeat(48)
      : `mid_${String(i % 30).padStart(2, '0')}_` + 'b'.repeat(48);
    else words[i] = i % 3 === 0
      ? `mid_${String(i % 30).padStart(2, '0')}_` + 'b'.repeat(48)
      : `new_${String(i % 10).padStart(2, '0')}_` + 'c'.repeat(48);
  }
  const stream = p.encText(words);
  const streamDecoded = p.decText(stream);
  const streamEqual = streamDecoded.length === words.length && streamDecoded.every((value, i) => value === words[i]);
  check('F3 dict-stream page-boundary round trip', stream.how === 'dict-stream' && streamEqual,
    `encoding ${stream.how}; rows ${streamDecoded.length}; exact ${streamEqual}; boundary values ${[65535,65536,65537,131071,131072,131073].map(i => `${i}=${streamDecoded[i]}`).join('; ')}`);

  const strings = ['éclair', 'êclair', '😀alpha', '😁alpha', 'Ångström', 'Æther'];
  const front = p.frontList(strings);
  const prefixes = p.unvint(p.U(front[0].b), strings.length);
  const frontDecoded = p.unFront(front, strings.length);
  const frontEqual = frontDecoded.every((value, i) => value === strings[i]);
  check('F6 front coding across UTF-8 prefix boundary', prefixes[1] === 1 && frontEqual,
    `second prefix is ${prefixes[1]} byte; values exact ${frontEqual}; decoded ${JSON.stringify(frontDecoded)}`);

  const ids = [];
  for (let id = 0; id < 400; id++) for (let repeat = 0; repeat < 10; repeat++) ids.push(id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = (i * 7919 + 17) % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const n = ids.length;
  const a = [], b = [], c = [];
  for (let i = 0; i < n; i++) {
    const id = ids[i];
    a.push(`row-${String(id).padStart(3, '0')}-` + String((id * 7919) % 104729).padStart(6, '0'));
    b.push(`b${String(Math.floor(id / 20)).padStart(2, '0')}`);
    c.push(`c${String(id % 20).padStart(2, '0')}`);
  }
  const pairSource = b.map((value, i) => p.key(value) + '\u0001' + p.key(c[i]));
  const validPair = p.encLink(pairSource, a, false, Infinity);
  check('F2 synthetic pair is a valid full-row link', !!validPair && validPair.ne === 0,
    `400 distinct pair keys determine 400 target strings; link ${!!validPair}; exceptions ${validPair && validPair.ne}`);
  const taskRoot = path.resolve(root, '..');
  const work = path.join(taskRoot, 'work/out');
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'f_cycle.cols.json'), JSON.stringify({
    A: { num: false, v: a }, B: { num: false, v: b }, C: { num: false, v: c },
  }));
  const childEnv = { ...process.env, EXC: '0.25', PAIR_SAMPLE: String(n), PAIR_CANDIDATES: '10' };
  for (const name of ['LV', 'FD', 'PAIR', 'MINSAVE', 'MINB', 'MCM', 'FRONTM', 'STREAM', 'SIZE_ONLY']) delete childEnv[name];
  Object.assign(childEnv, { EXC: '0.25', PAIR_SAMPLE: String(n), PAIR_CANDIDATES: '10' });
  const run = spawnSync(process.execPath, ['--max-old-space-size=12000', '--stack-size=65500', protoPath, 'f_cycle'], {
    cwd: taskRoot, env: childEnv, encoding: 'utf8',
  });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || `proto8 exit ${run.status}`);
  const resultPath = path.join(taskRoot, 'work/cs', `proto5s-L3-FD1-E0.25-S${n}-C10-f_cycle.json`);
  const cycle = JSON.parse(fs.readFileSync(resultPath, 'utf8')).f_cycle;
  const linkedBack = /link<-A\b/.test(cycle.how.B) && /link<-A\b/.test(cycle.how.C);
  const targetUnlinked = !cycle.how.A.startsWith('link<-');
  check('F2 reach rejects the cycle-forming pair link', linkedBack && targetUnlinked && cycle.roundTripBadCols === 0,
    `A->B/C links ${linkedBack}; pair-derived A link rejected ${targetUnlinked}; round-trip bad columns ${cycle.roundTripBadCols}; selected pair links ${cycle.pairLinks}`);

  if (checks.some(item => !item.pass)) process.exitCode = 1;
  else console.log(`All ${checks.length} probe assertions passed (including the F1 signed-zero regression).`);
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
