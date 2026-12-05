# CODEX-2026.12.05: lfc-pack 1.8.0 to 1.8.2, current state

Kept by the thread that owns lfc-pack ("Ship lfc-pack on the new number packer"). Last update: 12:46 PM Detroit, Sat Dec 5 2026.

## Live on JS-modules main
- 1.8.0 (PR 1024): option `tier: 'save'` (use with `numberTrial: false`). Number columns pick one layout from 4 small samples (tierForm, flatscan `numone`); close calls (within 10%) still run the full trial. Files about 0.3% bigger. Also: dictionary labels checked once per table (lblCheck cache), dictionary text kept as bytes, whole-second `.ffffff` dates take the fast road, `LfcPack.modules()` + `init({ modules })`, timestamp holders in other layouts (`fmt` like 'M/D/YYYY H:MM'; tsLayout / tsLayoutDict), and a fix to the bcjoin buffer size.
- 1.8.1 (PR 1026): same bytes. Label check through wasm bcscan (Chromium only), Int32Array codes with typed-array copies, bitpack with a running value, one-max id check. New option `evenBlocks: true` (format 1 column tables: equal blocks). Bug: LfcPack.version still said 1.8.0 (fixed in 1.8.2).
- 1.8.2 (PR 1028): same bytes. flatscan exports `dcol` (a dictionary text block in one call; off switch `globalThis.__DCK = 0`), `imm`, `u8ok` and `nansplit`. New `LfcPack.warmShared()` (owner named it): Chromium and WebKitGTK share WebAssembly warm-up across workers given the same `modules()` module. Call it once at page load; never inside a job; skip it in Firefox. Built on memory-compression 4.0.1.

## Version bump checklist (1.8.1 missed one)
`src/head.js` and the `build.py` header; `src/api.js` `version: '…'` (versions.py check catches it); `versions.py set`; the second CHANGELOG line by hand (at most 240 characters, docs-check); `versions.py changelog`; `tools/module-pages/build.py lfc-pack`; `--all --check`; full `node test/run.js` (about 3 minutes). Merge main into the branch rather than force-pushing (a force push was refused once).

## Held, not shipped
- 1.8.3 scratch reuse: /mnt/project-files/lfc-pack-2.0-rebuild/next-1.8.3-scratch-on-1.8.2-43d6f38a.patch. Per-block arena in writeFlatBlock: typed-array garbage per 131K-row taxi call falls from 15.1 to 6.0 MB, same bytes, every test passes with the `__SCRP` wipe check. No WebKitGTK Save memory gain at 30x (Save thread), so it's held. Fast gate (4 of 7 cells, then stopped): -2 to -12%, one WebKitGTK cell +2.5%.
- A tier dictionary-layout guess (one zstd instead of two): next-1.8.1-plus-dictest.patch. Tier files change slightly.

## Leads
- The quick Save mode (no analysis; idea C in js-modules-research/save-vs-arrow-2026.12.05) is being built by the thread "Build a quick Save mode in lfc-pack"; it hands patches here. It needs an owner card (new option) and a size check against Parquet.
- Sorted dictionary ids written as number columns: 9% smaller (Save thread). Needs a format check or a card.
