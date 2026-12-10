# CODEX-2026.12.10: lfc-pack 1.8.4 (draft branch, not on main)

Kept by the thread that builds lfc-pack 1.8.4. Last update: Thu Dec 10 2026, 3:50 PM Detroit.

## What 1.8.4 holds (stacked on 1.8.3, PR 1032 head 5db2e36)
- Fixed 5% exception cap, format 2 (src/v2/core.js): the idle repack (`pairs: true`) and remembered plans allow 5% exception rows in a link, but only on columns over n / 16 + 2 KB. A link with more than 1% exceptions must save a byte per 16 rows, is never a source, and is never put onto a linked source. Two-column links keep 1%. Candidates that only the 5% cap lets in are priced against n / 16. First Save keeps 1% and its bytes. Old readers read every file.
- ID-column check (src/flat.js `bcUniqueFixed`): for blocks of 2,048 or more rows it also checks 256 values spread over the block, and 8 repeats send the column down the dictionary road. Same bytes. Test switch `globalThis.__PU = 'off'`.
- No new option or setting.

## Measured (4-core cloud machine, Chromium 156, Firefox 158, WebKitGTK 2.52.6, one at a time)
- Loans table (held out) after the idle repack: 1,019,329 bytes vs 1,064,640 (-4.3%). Whole read is 10 to 19% faster. Repack time is not slower.
- Cricket idle repack: the first draft was 20 to 26% slower with the same file (the wider search). After the fix it is level: +2.8%, +3.5% (noise +4.5%), -4.9%.
- Workbench full flow: same saved files; whole job level with 1.8.3.

## Do not redo (dropped 12.10)
Copy-and-check trim for tiny text, raw text builds, 32 MB block-keep cache, columnsMany. The full-flow results were level or slower.

## Parked (need owner cards)
Small blocks on the quick road (under 4,096 rows; 13 checks to rewrite) and the middle squeeze (level 15, level 9 over 4 MiB). Each is a separate commit, kept outside main.

## Cold first Save (draft commit fd8cb90, on trial)
warmShared() now also runs two default-tier packBlock calls on varied made-up columns (near-unique codes, about 2,000 long labels, mostly-empty text, dates, big numbers). Before this, it warmed only tier 'save' and 'quick'. Same bytes. Off switch: `globalThis.__WD0 = 0`. With 4,096 warm-up rows, lfc-pack alone shows a faster first pack in all 3 browsers. With 16,384 rows, only Chromium gains. The full-flow race decides.
