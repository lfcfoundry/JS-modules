// Makes Node look like another browser engine to memory-compression.js: the library takes some faster paths only in Firefox or in WebKit, told apart by the name the browser gives and by the fields its errors carry (v3.js ONE, jso-layer.js IS_FIREFOX). Call before the library loads. Arg: firefox | webkit. Copyright (c) 2026 LFC Foundry. MIT License.
'use strict';
const UA = { firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:158.0) Gecko/20100101 Firefox/158.0', webkit: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' };
module.exports = (name) => {
  if (!UA[name]) return;
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: UA[name], hardwareConcurrency: 4 }, configurable: true });
  Object.defineProperty(TypeError.prototype, name === 'firefox' ? 'lineNumber' : 'line', { value: 1, configurable: true });
};
