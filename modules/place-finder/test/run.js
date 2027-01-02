// Copyright (c) 2026 LFC Foundry. MIT License
// node modules/place-finder/test/run.js
const fs = require('fs'), A = require('assert'), F = __dirname + '/../../open-any/test/files/', blob = f => new Blob([fs.readFileSync(F + f)]);
globalThis.PlaceFinder = require('../place-finder.js');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok', name); };
(async () => {
  const d = JSON.parse(fs.readFileSync(__dirname + '/../data/us-lists.json')); d.cities = JSON.parse(fs.readFileSync(__dirname + '/../data/us-cities.json')); const P = await PlaceFinder.make(d);
  await ok('counties with their state', async () => { const r = await P.table('County,State,Visits\nWashtenaw,Michigan,120\nWayne,Michigan,340\nKent,Michigan,77.5\nCook,Illinois,1204\n', { title: 'visits.csv' }); A.equal(r.way.kind, 'county'); A.equal(r.way.matched, 4); A.equal(r.column.name, 'Visits'); const v = r.values(); A.equal(v.out[P.counties.id.indexOf('26161')], 120); A.equal(v.out[P.counties.id.indexOf('17031')], 1204); });
  await ok('states by short name', async () => { const r = await P.table('st,n\nMI,5\nOH,7\nTX,9\n', {}); A.equal(r.way.kind, 'state'); A.equal(r.values().out[P.states.id.indexOf('48')], 9); });
  await ok('latitude and longitude become dots', async () => { const r = await P.table('name,lat,lon\na,42.3,-83.7\nb,42.4,-83\nc,42.5,-84\n', {}); A.equal(r.way.kind, 'points'); A.equal(r.points().length, 3); });
  await ok('no places means no guess', async () => { const r = await P.table('k,v\nxq1,5\nxq2,6\nxq3,7\n', {}); A.equal(r.ways.length, 0); });
  await ok('places named in a letter', () => { const r = P.words('Our sites are at 300 N Ingalls, Ann Arbor, MI 48109 and in Wayne County, Michigan.'); A(r.found.some(x => /Wayne/.test(x.name))); A(r.found.length >= 2); });
  console.log(n + ' checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
