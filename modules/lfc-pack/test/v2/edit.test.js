// Pass/fail checks for editing format 2 files in the packed state (no timing). node modules/lfc-pack/test/v2/edit.test.js
const assert = require('assert');
const LP = require('../../lfc-pack.js'), C = Object.assign({}, LP.tables._core, { init: () => LP.init() }), E = { edit: LP.tables.edit }, S = { writer: LP.tables.writer, reader: LP.tables.reader, readAll: LP.tables.readStream }, F = { open: async (b) => ({ read: (k) => LP.tables.read(b, k) }) };
const same = (a, b) => a === b || ((a == null || a !== a) && (b == null || b !== b));
function check(file, want, label) {
  const got = C.readAll(file);
  for (const k in want) for (let i = 0; i < want[k].length; i++) if (!same(got[k][i], want[k][i])) throw new Error(label + ': ' + k + '[' + i + '] ' + got[k][i] + ' != ' + want[k][i]);
}
(async () => {
  await C.init();
  // a table with a linked column (city follows zip) so that editing a source re-packs its dependents
  const n = 40000, zip = [], city = [], amt = new Float64Array(n), note = [];
  for (let i = 0; i < n; i++) { const z = 10000 + ((Math.imul(i + 1, 2654435761) >>> 7) % 3000); zip.push(String(z)); city.push('City of ' + ['North', 'South', 'East', 'West'][z % 4] + ' Lake Number ' + (z % 97)); amt[i] = (i % 50) * 1.25; note.push(i % 11 ? 'n' + (i % 400) : null); }
  const want = { zip: zip.slice(), city: city.slice(), amt: Float64Array.from(amt), note: note.slice() };
  const f0 = C.pack({ zip, city, amt, note }, { app: { view: 'grid' } });
  assert.ok(C.describe(f0).some(d => d.enc.startsWith('link')), 'test table should have a link');
  const ed = E.edit(f0);
  assert.strictEqual(ed.get('city', 5), city[5]);
  // edits: a source column, a number, text to null, a brand-new word
  ed.set('zip', 7, '99999'); want.zip[7] = '99999';
  ed.set('amt', 0, 123.5); want.amt[0] = 123.5;
  ed.set('note', 1, null); want.note[1] = null;
  ed.set('city', 9, 'Brand New Town'); want.city[9] = 'Brand New Town';
  assert.strictEqual(ed.get('zip', 7), '99999'); assert.strictEqual(ed.changes(), 4);
  assert.throws(() => ed.set('amt', 1, 'x'), /holds numbers/);
  assert.throws(() => ed.set('zip', n, '1'), /outside/);
  const f1 = ed.save();
  check(f1, want, 'append save 1');
  assert.ok(ed.kept() > 16 && ed.dead() === 0 && f1.length < f0.length * 1.05, 'a few edits are saved as patches: old pieces kept, no dead bytes, small growth');
  for (let i = ed.head(); i < ed.kept(); i++) if (f1[i] !== f0[i]) throw new Error('kept bytes changed at ' + i);
  // the newest facts are at the start, rewritten in place: the first head() bytes are enough
  assert.strictEqual(ed.head(), C.head(f0).headBytes, 'head rewritten in its own room');
  const hd = C.head(f1.subarray(0, ed.head())); assert.strictEqual(hd.rows, n); assert.deepStrictEqual(hd.app, { view: 'grid' });
  assert.ok(hd.cols.find(c => c.name === 'amt').max >= 123.5, 'head max updated');
  // a second round of edits on the saved file
  ed.set('city', 100, null); want.city[100] = null;
  ed.set('amt', 39999, -1); want.amt[39999] = -1;
  const f2 = ed.save(); check(f2, want, 'append save 2');
  for (const k in want) { const part = C.readRows(f2, k, 5, 120); for (let i = 0; i < part.length; i++) if (!same(part[i], want[k][5 + i])) throw new Error('readRows after edits: ' + k + '[' + (5 + i) + ']'); }
  const r = await F.open(f2); assert.strictEqual(r.read('city')[100], null);
  // repack: full size again, no dead bytes, same values
  for (let i = 0; i < 30000; i++) { ed.set('note', i, 'x' + i); want.note[i] = 'x' + i; }
  const f3 = ed.save(); check(f3, want, 'append save 3');
  assert.ok(ed.dead() > 0, 'past 5% of rows the column is re-packed and its old pieces count as dead');
  assert.strictEqual(ed.needsRepack(), ed.dead() > f3.length * 0.2);
  // a head that outgrows its room: the file is rewritten with more room, every piece moved, nothing re-packed
  const big = { view: 'grid', notes: 'x'.repeat(5000) }, before = ed.head();
  const f3b = ed.save({ app: big }); check(f3b, want, 'grown head'); assert.ok(ed.head() > before && ed.kept() === 0, 'head room grew');
  assert.deepStrictEqual(C.head(f3b.subarray(0, C.head(f3b).headBytes)).app, big);
  ed.set('amt', 2, 7); want.amt[2] = 7; const f3c = ed.save(); check(f3c, want, 'after grown head');
  const f4 = ed.save({ compact: true, app: { view: 'grid' } }); check(f4, want, 'compact');
  assert.strictEqual(ed.dead(), 0); assert.ok(f4.length < f3.length);
  assert.deepStrictEqual(C.head(f4).app, { view: 'grid' });
  console.log('edit: all checks passed (sizes ' + [f0, f1, f2, f3, f3b, f3c, f4].map(x => x.length).join(', ') + ')'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
