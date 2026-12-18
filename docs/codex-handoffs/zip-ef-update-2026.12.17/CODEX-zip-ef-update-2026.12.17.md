Copyright (c) 2026 LFC Foundry. MIT License.

# CODEX notes: zip-open 1.21.1 and elias-fano 3.1.10 (2026-12-17)

Requested by the owner: bring zip-open and elias-fano up to date with the latest sibling fixes. Audit first, fix proven bugs only.

## Audit results
| Sibling change | zip-open | elias-fano |
|---|---|---|
| memory-compression PR 1039: gzip members + FHCRC | Does not apply: zip-open reads no gzip | Does not apply |
| zlib 1.2.1.1: literals-only block with no distance codes | **Bug, fixed in 1.21.1** (wasm/inflate.c build()) | n/a |
| Other zlib inflate edge cases (bad codes 286/287, 30/31, distance too far, stored LEN/NLEN, over/under-subscribed trees, repeat overflow) | Same accept/refuse as zlib (21 hand-built cases) | n/a |
| lfc-pack 1.8.x warm-up / warmShared, cold code | Already has warm-up since 1.18.0/1.19.0 | Not needed: wasm compiles on first use, lookups are microseconds |
| Damage and safety checks (lfc-pack, format 3) | 3,000 damaged deflate streams: never accepts what zlib refuses | **Bug, fixed in 3.1.10**: plain-JS reader looped forever on damaged high bits |
| memory-compression 4.2.4 / zstd-kit 1.1.1 speed work | No shared code | No shared code |

## Who bundles them
No app repo bundles zip-open or elias-fano (Netflow Map does not open zips). Inside JS-modules, netflow-scene-index loads EliasFano from the global or the file beside it, so it gets 3.1.10 automatically.

## Tests
- zip-open test/run.js: new check with a hand-built literals-only block (fails on 1.21.0).
- elias-fano test/damaged.js (new, in tests/kits.js): 2,880 damaged lists in both backends, each in a child process with a 10 s limit (hangs on 3.1.9).
- Harness and raw results: /mnt/project-files/js-modules-research/zip-ef-update-2026.12.17/ (Codex only sees the repo: the numbers are in each module's CHANGELOG-DEV.md).

## Open ideas (not done, no evidence of gain)
- WebAssembly elias-fano reader still trusts the high bits: a damaged list can trap (out of bounds) or read past its own blob inside wasm memory. A bounds check there would cost lookup speed; measure before adding.
