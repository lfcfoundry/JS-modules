# lfc-pack handoff, 12.4 4:15 AM Detroit (overnight hold)

Owner: the "Rewrite LFCP from scratch" project thread. Read CODEX-2026.11.30.md (this folder) first; its last section is the state at this hold.

## Where things are
- main has lfc-pack **1.5.7** (PR 1012): faster column linking (growing number-group table, typed link check) and fair helper sharing for text given as bytes. Same bytes as 1.5.6.
- Draft **PR 1013** is **1.6.0**: date-time columns in format 2 (encoding 14, format minor 2), Python and Go readers, timestamp holders saved from their numbers, faster date reads. Branch `claude/project-thread-lykxid`. It waits on the owner's card "Add a real date-time format to format 2 files?" (recommended: add it). Do not merge before the owner answers; after a yes, check that all cloud checks are green and squash-merge with the head sha.
- Rival race: RACE-2026.12.04.md (this folder).

## How to check
- Format 2 suites: `node test/v2/{dates,formats,edit,parts,stream,textbytes}.test.js`; vectors: `node v2/vectors.cjs <dir>` from test/, then `python3.13 test/pyv2.py <dir>` (needs zstandard) and `python3 go-reader/check_v2.py <lfcpread binary> <dir>`.
- Speed: fast gate v2 (project-rules/tools/fast-gate), even rounds, cells for strings and for text as bytes; taxi is timed back to back (the gate cannot hold it).

## Open leads
- First: a possible Save hang in Firefox seen by the Workbench re-race (3 of 10 e-commerce Saves gave no answer in 60 s). See CODEX lead 4.
See the CODEX "State at the overnight hold" section: e-commerce Save in WebKitGTK (tie with Arrow), the cold first Save after warm(), and the Workbench in-race Save.
