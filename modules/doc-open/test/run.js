// Copyright (c) 2026 LFC Foundry. MIT License
// node modules/doc-open/test/run.js
const fs = require('fs'), A = require('assert'), F = __dirname + '/../../open-any/test/files/', blob = f => new Blob([fs.readFileSync(F + f)]);
globalThis.ZipOpen = require('../../zip-open/zip-open.js'); globalThis.SheetOpen = require('../../sheet-open/sheet-open.js'); globalThis.DocOpen = require('../doc-open.js');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok', name); };
(async () => {
  const want = [['County', 'State', 'Visits'], ['Washtenaw', 'Michigan', '120'], ['Wayne', 'Michigan', '340'], ['Kent', 'Michigan', '77.5'], ['Cook', 'Illinois', '1,204']];
  for (const f of ['r.pdf', 's.pdf', 'w.pdf', 'lock-RC4-128.pdf', 'lock-AES-128.pdf', 'd.docx', 'd.odt', 'd.rtf', 's.pptx']) await ok(f + ', every cell', async () => { const r = await DocOpen.open(blob(f), f); A.deepEqual(r.tables[0].rows, want); });
  await ok('the words of a letter', async () => A.match((await DocOpen.open(blob('d.docx'), 'd.docx')).text, /300 N Ingalls, Ann Arbor, MI 48109/));
  await ok('an email hands back its attachment', async () => { const r = await DocOpen.open(blob('m.eml'), 'm.eml'); A.equal(r.files[0].name, 'v.csv'); A.match(r.text, /Kent County, Michigan/); });
  await ok('contacts and calendars are tables', async () => { A.match(JSON.stringify((await DocOpen.open(blob('c.vcf'), 'c.vcf')).tables[0].rows), /Ann Lee/); A.match(JSON.stringify((await DocOpen.open(blob('c.ics'), 'c.ics')).tables[0].rows), /Lansing, MI 48933/); });
  await ok('a PDF with a password says so', () => A.rejects(DocOpen.open(blob('lock-AES-256.pdf'), 'x.pdf'), /password/));
  console.log(n + ' checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
