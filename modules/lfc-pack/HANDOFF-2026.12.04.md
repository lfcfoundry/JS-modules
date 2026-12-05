# lfc-pack handoff, 12.4 10:30 PM Detroit

Owner: the "Rewrite LFCP from scratch" project thread. Read CODEX-2026.11.30.md (this folder) first; its last section is the state at this hold.

## Where things are
- **1.7.0** on branch claude/project-thread-lykxid (not merged, no PR yet): memory-compression 4.0.0 built in (V3 kind 9 pages), Python and Go readers read kind 9. Needs an owner ship card (older copies cannot read the new pages). See CODEX 1.7.0.
- 1.6.4 (PR 1017): packBlock opts._hold.
- main has lfc-pack **1.6.0** (PR 1013, owner card 12.4 4:07 PM "Add date-times to format 2"): date-time columns in format 2 (format 2.2).
- **1.6.1** (PR 1014), **1.6.2** (PR 1015, seconds kept as seconds) and **1.6.3** (ms holders on the same road, faster distinct test): format 1 column tables with timestamp or small number typed-array columns guess the block size from the columns, not 1,024 row objects. Same bytes. See CODEX 1.6.1.
- Rival race: RACE-2026.12.04.md (this folder).

## How to check
- Format 2 suites: `node test/v2/{dates,formats,edit,parts,stream,textbytes}.test.js`; vectors: `node v2/vectors.cjs <dir>` from test/, then `python3.13 test/pyv2.py <dir>` (needs zstandard) and `python3 go-reader/check_v2.py <lfcpread binary> <dir>`.
- Speed: fast gate v2 (project-rules/tools/fast-gate), even rounds, cells for strings and for text as bytes; taxi is timed back to back (the gate cannot hold it).

## Open leads
- Date packing: 1.6.2 and 1.6.3 removed the seconds round trip (ms too) and sped the distinct test; date columns now cost about what number columns cost (see CODEX 1.6.3).
- Possible Firefox Save hang: ruled out 12.4 4:24 AM (the race page stopped before the Save answered; every Save answered on a page that waits). See CODEX lead 4. Robustness idea kept: a time limit or re-send when a Save helper dies.
See the CODEX "State at the overnight hold" section: e-commerce Save in WebKitGTK (tie with Arrow), the cold first Save after warm(), and the Workbench in-race Save.
