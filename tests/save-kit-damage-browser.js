#!/usr/bin/env node
// What a player gets back when a stored save goes bad: save-kit, plain JSON and localForage in a real browser. Copyright (c) 2026 LFC Foundry. MIT License.
// Saves: what three shipped games really stored after about a minute of play. Each save is damaged in every way listed below, one at a time, and loaded again:
//   cut short: the text ends early, at every place; one character changed: every place, three ways (its lowest bit flipped, a 0, a quotation mark).
// All of them keep the save in localStorage, where a page can damage it on purpose; save-kit's backup is as new as its main save (in a game it can be up to a minute older).
// Run one browser at a time: CHROMIUM=/path | FIREFOX=/path | WEBKIT=1, LIBS=<folder with localforage> node tests/save-kit-damage-browser.js   (exit 1 when save-kit loses a save)
'use strict';
const path = require('path'), fs = require('fs'), http = require('http');
const pp = (() => { try { return require('puppeteer-core'); } catch (e) { return null; } })(), wd = require('./webkit-shim.js');
const root = path.resolve(__dirname, '..') + '/';
const exes = [['chromium', process.env.CHROMIUM], ['firefox', process.env.FIREFOX], ['webkit', process.env.WEBKIT]].filter(x => x[1] && (pp || x[0] === 'webkit'));
if (!exes.length || !process.env.LIBS) { console.log('skipped: needs CHROMIUM, FIREFOX or WEBKIT=1, and LIBS'); process.exit(2); }
const SRC = fs.readFileSync(process.env.SRC || root + 'modules/save-kit/save-kit.min.js', 'utf8'), LF = fs.readFileSync(process.env.LIBS + '/localforage/dist/localforage.min.js', 'utf8');
const GAMES = {"Pineapple Defense":{"stage":1,"wave":1,"golden":30,"cheer":67,"cleared":0,"bank":40,"ach":64,"au":0,"ar":0,"ap":0,"ac2":0,"gu":0,"um":0,"ra":0,"run":0,"cd":0,"lm":0,"lh":0,"arc":0,"hc":0,"lt":0,"thr":0,"bs1":0,"bs2":0,"bs3":0,"bs4":0,"bs5":0,"rl":0,"tr":1,"sp":0,"bb":0,"bv":0,"hp":0,"fp":0,"ib":0,"tc":1,"sl":5,"sg":40,"sc":67,"hs":0,"sk":2,"cp":0,"hh":0,"wl":1,"ao":0,"ef":0,"dg":1,"lp":0,"ro":0,"seen":1795365984475},"Fancy, the Banana":{"game":"bananafly","v":1,"best":0,"bestR":0,"bestS":{},"cont":{},"bestStage":1,"opts":{},"stats":{"runs":5,"gates":0,"flaps":86,"secs":30,"friends":0,"wins":0,"coins":1,"streak":0,"plus":0,"bestWin":0,"bestPz":0,"balClears":0},"unlocks":{},"boosts":{},"savedAt":1795366039835},"Apple Press":{"short":1,"count":12.099999999999998,"total":12.099999999999998,"owned":{},"credits":0,"bowned":{},"caught":0,"runs":0,"secs":60.000200000000326,"keeps":0,"stars":{},"lucky":0,"accs":{},"acc":"","decor":{},"boost":{},"caughtBy":{},"lure":"","head":0,"newx":0,"paradise":0,"retro":0,"found":{},"tofN":0,"met":{"golden":1},"book":{"happy":1},"sec":{},"taps":12,"best":{"combo":8,"cps":2.8514660382119548},"ver":1,"bk":1795366094732,"seen":1795366111470}};
async function page(src, lfSrc, games) {
  const lib = t => { const m = { exports: {} }; new Function('module', 'exports', t)(m, m.exports); return m.exports; };
  const K = lib(src), lf = lib(lfSrc), out = {}, other = []; lf.config({ name: 'dm' }); await lf.setDriver(lf.LOCALSTORAGE);
  const canon = v => v && typeof v === 'object' ? Object.keys(v).sort().map(k => [k, canon(v[k])]) : v;
  for (const g in games) {
    const full = games[g], schema = {}; localStorage.clear();
    for (const k in full) if (k !== 'seen') schema[k] = typeof full[k] === 'number' ? 'num' : typeof full[k] === 'string' ? 'str' : 'raw';
    const pick = s => { if (!s) return null; const c = {}; for (const k in schema) c[k] = s[k]; return JSON.stringify(canon(c)); }, want = pick(full), mk = () => K.create({ key: 's', schema, backupEveryMs: 0 });
    mk().save(JSON.parse(JSON.stringify(full))); localStorage.setItem('j', JSON.stringify(full)); await lf.setItem('g', full);
    const lk = Object.keys(localStorage).find(k => /\/g$/.test(k)), bak = localStorage.getItem('s-backup');
    const who = {
      'save-kit': ['s', () => { localStorage.setItem('s-backup', bak); const k = mk(), s = k.load(); if (k.lastLoad && s && k.lastLoad().from === 'main' && k.lastLoad().damaged) other.push(g); return s; }],
      'plain JSON': ['j', () => { try { return JSON.parse(localStorage.getItem('j')); } catch (e) { return null; } }],
      'localForage': [lk, () => lf.getItem('g').catch(() => null)] };
    for (const w in who) {
      const [key, load] = who[w], t = localStorage.getItem(key);
      for (const kind of ['cut short', 'one character changed']) {
        const o = out[kind + ' | ' + w] = out[kind + ' | ' + w] || { tries: 0, whole: 0, wrong: 0, nothing: 0 };
        for (let i = 0; i < t.length; i++) for (const c of kind === 'cut short' ? [''] : [String.fromCharCode(t.charCodeAt(i) ^ 1), '0', '"']) {
          if (c === t[i]) continue;
          localStorage.setItem(key, c === '' ? t.slice(0, i) : t.slice(0, i) + c + t.slice(i + 1));
          const s = await load(); o.tries++; if (pick(s) === want) o.whole++; else if (s && typeof s === 'object') o.wrong++; else o.nothing++;
        }
      }
    }
    // a bug writes a broken number over a good save
    const n = Object.keys(schema).find(k => schema[k] === 'num' && full[k] > 0), bad = Object.assign({}, full); bad[n] = NaN;
    localStorage.clear(); let k = mk(); k.save(JSON.parse(JSON.stringify(full))); k.save(Object.assign({}, bad)); await lf.setItem('g', full); await lf.setItem('g', bad); localStorage.setItem('j', JSON.stringify(bad));
    const r = { 'save-kit': mk().load(), 'plain JSON': JSON.parse(localStorage.getItem('j')), 'localForage': await lf.getItem('g') };
    for (const w in r) { const o = out['broken number written | ' + w] = out['broken number written | ' + w] || { tries: 0, whole: 0, wrong: 0, nothing: 0 }; o.tries++; if (pick(r[w]) === want) o.whole++; else o.wrong++; }
  }
  // the save file, through the browser's own Blob and File
  const S = { a: 'num', n: 'str:20' }; let kept = null; const cu = URL.createObjectURL; URL.createObjectURL = b => { kept = b; return cu.call(URL, b); };
  const kit = K.create({ key: 'file test', schema: S }), click = HTMLAnchorElement.prototype.click; let name = ''; HTMLAnchorElement.prototype.click = function () { name = this.download; };
  if (!kit.saveFile) return { out, other, file: 'none' };
  await kit.saveFile({ a: 41, n: 'n\u00e9' }); HTMLAnchorElement.prototype.click = click; URL.createObjectURL = cu;
  const back = await kit.openFile(new File([kept], name)), no = await kit.openFile(new File(['not a save'], 'x.txt')).then(() => 'opened', e => e);
  return { out, other, file: name === 'file-test-save.txt' && back.a === 41 && back.n === 'n\u00e9' && typeof no === 'string' && no !== 'opened' };
}
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>x</title><body>'); }); await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  let lost = 0;
  for (const [kind, exe] of exes) {
    const b = kind === 'webkit' ? await wd.launch('webkitgtk') : kind === 'firefox' ? await pp.launch({ browser: 'firefox', executablePath: exe, headless: true, protocol: 'webDriverBiDi' }) : await pp.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
    console.log('Browser: ' + await b.version()); const p = await b.newPage(); await p.goto('http://127.0.0.1:' + srv.address().port + '/');
    const r = await p.evaluate(page, SRC, LF, GAMES);
    for (const k in r.out) { const o = r.out[k]; console.log('  ' + k.padEnd(40) + 'whole save back ' + o.whole + ' of ' + o.tries + ', wrong but accepted ' + o.wrong + ', nothing ' + o.nothing); if (/save-kit/.test(k) && o.whole !== o.tries) lost++; }
    console.log('  save file: ' + (r.file === true ? 'saved and opened again, a wrong file refused' : 'FAILED ' + r.file)); if (r.file !== true) lost++;
    if (p.close) await p.close(); await b.close();
  }
  srv.close(); process.exit(lost ? 1 : 0);
})().catch(e => { console.log('could not run: ' + (e && e.stack || e)); process.exit(1); });
