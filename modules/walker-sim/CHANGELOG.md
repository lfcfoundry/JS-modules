# walker-sim changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 2.5.2 · API 2 · 2026-12-24
- A link weight of 0 now stays 0 (it counted as 1); a missing weight still counts as 1.
- Exact odds no longer freeze on such loops, and items named like toString are accepted.

## 2.5.1 · API 2 · 2026-12-24
- Runs with uncertain link weights no longer stop too early with ranges that are too narrow.

## 2.5.0 · API 2 · 2026-11-22
- Single-walker trials run faster on sparse graphs.

## 2.4.2 · API 2 · 2026-11-06
- Fixed: the demo page no longer freezes on a line with a long run of spaces (a pattern took minutes; now 2 ms for a megabyte).

## 2.4.1 · API 2 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 2.4.0 · API 2 · 2026-10-24
- sweep and exactEndpoints now run in a second 1 KB WebAssembly program in the default file: what-if sweeps are about 40% (Chromium) and 60% (Firefox) faster, the same numbers to the last digit. New hook WalkerSim.useSweepKernel.

## 2.3.0 · API 2 · 2026-10-22
- The WebAssembly loop now starts compiling in the background when the file loads; walker-sim-wasm adds wasmReady() and wasmModule().

## 2.2.0 · API 2 · 2026-10-18
- The default file is now walker-sim-with-wasm.js: big runs use the WebAssembly walking loop first (about 1.5 times faster in Chromium and Firefox), and the JavaScript loop when WebAssembly is not usable. Same counts either way.
- In WebKitGTK and GNOME Web a fresh page is about 15% to 30% slower with it; set cfg.wasm = false or copy walker-sim.js there.

## 2.1.0 · API 2 · 2026-10-17
- Faster, with the same answers: a million walkers run about 2.3 times faster in the test browsers.

## 2.0.0 · API 2 · 2026-10-17
- The random-number menu moved to an optional file, and very large runs (over 100,000 walkers) give different counts for the same seed. Smaller runs are exactly the same.

## 1.0.0 · API 1 · 2026-10-17
- New module: sends random walkers through a network and reports where they end, how many steps and what it cost, with a 95% range on every result.
