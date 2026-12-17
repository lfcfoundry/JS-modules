#!/usr/bin/env node
// One-browser-at-a-time qualification for the built-in storage backends. Copyright (c) 2026 LFC Foundry. MIT License.
// Run after reading the private browser pin README: node modules/io-bench/test/qualify-browser.js <chromium|firefox|webkit> [out.json]
'use strict';
const fs = require('fs'), path = require('path');
const T = require('../../../tools/test-runner/runner.js');
const root = path.resolve(__dirname, '../../..');
const html = fs.readFileSync(path.join(__dirname, 'browser.html'), 'utf8');
const demo = fs.readFileSync(path.join(__dirname, '..', 'demo.html'), 'utf8');
const moduleSource = fs.readFileSync(path.join(__dirname, '..', 'io-bench.js'), 'utf8');

T.main(async (browser, which, outFile) => {
  const requests = [];
  const policy = "default-src 'self' blob:; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'";
  const server = await T.serve({
    '/modules/io-bench/test/browser.html': { body: html, headers: { 'Content-Security-Policy': policy } },
    '/modules/io-bench/demo.html': { body: demo, headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'" } },
    '/modules/io-bench/io-bench.js': { body: moduleSource, type: 'text/javascript', headers: { 'Content-Security-Policy': policy } }
  });
  const page = await browser.newPage();
  const errors = [];
  if (typeof page.on === 'function') {
    page.on('pageerror', e => errors.push(String(e && e.message || e)));
    page.on('request', req => { if (!req.url().startsWith(server.base + '/') && !req.url().startsWith('blob:')) requests.push(req.url()); });
  } else if (Array.isArray(page.errs)) errors.push.apply(errors, page.errs);
  try {
    await page.goto(server.base + '/modules/io-bench/test/browser.html');
    let report = null;
    for (let i = 0; i < 300 && !report; i++) {
      report = await page.evaluate(() => window.__IOBENCH_QUALIFICATION__ || null);
      if (!report) await T.sleep(100);
    }
    if (!report) throw new Error('Qualification page did not finish in 30 seconds.');
    const resources = await page.evaluate(() => performance.getEntriesByType('resource').map(x => x.name));
    if (Array.isArray(page.errs)) errors.push.apply(errors, page.errs);
    report.resources = resources;
    report.externalRequests = requests;
    report.pageErrors = errors;
    const externalResources = resources.filter(url => !url.startsWith(server.base + '/') && !url.startsWith('blob:'));
    if (externalResources.length || requests.length) report.status = 'failed';
    if (errors.length) report.status = 'failed';
    if (report.status !== 'passed') {
      console.log(JSON.stringify(report, null, 2));
      return false;
    }
    await page.goto(server.base + '/modules/io-bench/demo.html');
    const demoCheck = await page.evaluate(() => ({ title: document.title, apiLoaded: !!window.IOBench,
      capabilitiesShown: !!document.getElementById('caps').textContent,
      resources: performance.getEntriesByType('resource').map(x => x.name) }));
    if (Array.isArray(page.errs)) errors.push.apply(errors, page.errs);
    const demoExternal = demoCheck.resources.filter(url => !url.startsWith(server.base + '/') && !url.startsWith('blob:'));
    report.demo = demoCheck;
    report.externalRequests = requests;
    if (!demoCheck.apiLoaded || !demoCheck.capabilitiesShown || demoExternal.length || requests.length) report.status = 'failed';
    if (report.status !== 'passed') {
      console.log(JSON.stringify(report, null, 2));
      return false;
    }
    if (outFile) fs.writeFileSync(path.resolve(outFile), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
    return true;
  } finally {
    await page.close().catch(() => {});
    server.close();
  }
}, 'Offline browser backend qualification; File System Access requires separate manual permission testing.');
