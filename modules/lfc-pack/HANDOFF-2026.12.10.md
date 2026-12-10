# Handoff: lfc-pack 1.8.4 build (thread "Build lfc-pack 1.8.4"), Thu Dec 10 2026

Commits by JNFoo, "Requested by the owner". Times are from `sh /mnt/project-files/project-rules/tools/now.sh` (Detroit).

## Where it is
- JS-modules branch `claude/project-thread-w43447`, stacked on PR 1032's head 5db2e36 (lfc-pack 1.8.3). There is no PR, because JS-modules allows at most 3 open and the orchestrater says when to open one. Nothing goes to main.
  - 54dadb5: the fixed 5% exception cap (patch core-fixed-5pct-CLEAN-v2), as approved by the owner on Dec 5 ("Yes, hand it to lfc-pack"). Shipping still needs a 1.8.4 ship card.
  - b25c6d3: ID-column check samples 256 values spread over the block (it used to check the first 8). Same bytes. Test switch `globalThis.__PU='off'`.
  - 0cafff1: cap fix. The wide 5% search now runs only on columns over n/16 + 2 KB, because a smaller column can never keep a link with more than 1% exceptions. Two-column links stay at 1%. Candidates that only the 5% cap lets in are priced against n/16. Cricket idle repack is level again. Loans file is 1,019,329 bytes after repack (the first draft gave 1,016,447; 1.8.3 gives 1,064,640).
  - Version bump to 1.8.4 and changelog lines: see the branch log.
- Parked, NOT in 1.8.4 (local branches, in `lfc-pack-184-branches.bundle`, based on b25c6d3, not on the fix):
  - `local/184-small-blocks` 40c62b2: small-block quick path (needs its own owner card, cmsg_01DSjpZyt6oRY7fhnyC78cFJGYDvyx3pjKPeqEwzTpDt1a; 13 checks to rewrite, see small-save-2026.12.10/test-fails-smallquick.txt).
  - `local/184-middle-squeeze` 8fc7e3f: level 15 / level 9 over 4 MiB idle repack (needs the squeeze thread's card).
  - To add one: `git fetch <bundle> 'refs/heads/*:refs/remotes/p/*'`, then cherry-pick it onto the branch head and rebuild with `python3 build.py`.
- Not touched: PR 1032 and its three owner cards (the old thread keeps them). The page-row read (a001545e) is not in 1.8.4 because its card is untapped.

## Measured (4-core cloud machine; Chromium 156.0.8078.79, Firefox 158.0b5, WebKitGTK 2.52.6; one at a time)
- Full flow in the Workbench rebuild (879d485, lfc-pack swapped in the vendor/lfcp/1.8.2 slot), 5 rounds, rotated, fresh browser per run, same input for every engine. Whole job: 1.8.4 is level with 1.8.3 everywhere (SEC 0.82/0.86 Chr, 0.62/0.67 FF, 0.85/0.89 WK). Taxi was rechecked with 10 rounds: within 2%. It beats the fastest rival by 1.5 to 2.8x. Saved files are byte-identical to 1.8.3 (SEC 3,059,855; e-com 977,794; taxi 2,292,192).
- Save step losses (both 1.8.3 and 1.8.4) to threaded DuckDB: SEC Chromium 488 vs 335 ms, Firefox 334 vs 271; e-com Chromium 203 vs 188. Arrow also wins SEC Save in Chromium (410) and e-com Save in WebKitGTK (153 vs 168).
- Cap, lfc-pack alone (cap.html/multi.html, 14 runs, 3 builds per page): loans (SBA, held out) repack file -4.3%, whole read -10/-11/-19% (Chr/FF/WK, after the fix), edits -16/-33/-16%, repack time -14/-7/-8%. Cricket repack: the first draft was +20-26% (MISS). After the fix it is +2.8% Chr, +3.5% FF (24 runs, same-vs-same +4.5%), -4.9% WK. Cricket file byte-identical.
- Checks: 108/108 on b25c6d3 and on 0cafff1; version commit b382d2b.
- ID-fix gain on SEC in the full flow is small today (-4 to -7% whole job, inside the noise). This morning's 10% did not repeat.

## Files
charts/ (3 PNGs, opened and checked), raw/ (flow-race, flow-taxi-recheck, out..out5 cap runs), harness/ (race.sh, re.sh, setup.sh, med.py, chart.py, cap race.sh/sum.py/chart.py, prof.cjs and sz.cjs: Node is used only to locate cost and sizes, never for speed numbers).
Rebuild the race site: `bash harness/setup.sh` (makes /dev/shm/rbsite with v183, v183b, v184 and /dev/shm/rbdata with taxi, ecom, sec). Cap data: SBA from the project's FY2025 zip (head 25001), cricket from cricsheet ipl_male_csv2.zip (head 200001); `prep-cols.py` from exception-cap-2026.12.05/tools; checksums match data-checksums/cols.sha256.

## Next
1. After 1.8.3 merges: merge main into the branch, re-run the checks, and ask the orchestrater for a PR slot. Then post the 1.8.4 ship card (fixed cap plus ID fix; no new setting; old readers read the files).
2. Lessons: the Dec 5 cap timing never measured the cricket repack with the final rule. Always time every test file's idle repack.

## 4:20 PM: cold first Save (orchestrater job, after the 1.8.4 build)
- Ask: cut lfc-pack's cold-code cost on the app's first normal Save (thread "Win normal Save against DuckDB", cmsg_01DSjpZyt6oRY7fhnyC78cFJ6vshUdPhsqzLvkQcKSngox).
- Page: cold-save-2026.12.10/cold-bench.html (served with rb-bench rbsrv/rbrun as bench.html from /dev/shm/coldsite; /data -> /dev/shm/rbdata). It builds 3 slices of 100,000 sorted SEC rows the way the app does (dict labels, Int32, Float64), then times packBlock calls 1 (cold), 2 (other rows) and 3 (slice 1 again, warm). ?lib= &warm=N &col=.
- Cause: warmShared() warmed only tier 'save' and 'quick', never the default road. Fix fd8cb90: two default-tier packBlock calls on varied made-up columns. Off switch globalThis.__WD0 = 0. Same bytes; 108/108.
- Numbers: see the chart and the thread. At warmShared(16384), only Chromium gains (51 vs 57 ms).
- Builds handed to the normal-Save thread (race r17): lfc-pack-format1-1.8.4-warmdefault.js sha 9578e61c.
- If the full flow is level, drop fd8cb90 from 1.8.4 (git revert), or keep it only if Chromium gains with nothing worse.

## 4:52 PM: builds a/b/c are NOT shippable (held-out tuning)
- Commits fd8cb90 (a), a75a908 (b), bd04477 (c) on the branch add a default-road pass to warmShared(). Their column shapes were picked from what was cold on SEC (held out) = tuning to the test set. Full-flow r17/r19 wins (Chromium 521 vs 618 ms, WebKitGTK 530 vs 629, Firefox level) are therefore not held-out results.
- Redo: measure which columns are cold on FHIR (/mnt/project-files/test-data/fhir-bulk-100/), e-commerce and taxi with cold-bench.html (add those data sets), build the warm-up from those shapes only (replace the cd table in warmShared, src/api.js), then confirm unchanged on SEC and grants, then the full flow in "Win normal Save against DuckDB".
- The cause itself is not in doubt: warmShared never touched the default road.
- Clock: second break at 4:49 PM (typed 4:50). Expect replacement; this file is current.
