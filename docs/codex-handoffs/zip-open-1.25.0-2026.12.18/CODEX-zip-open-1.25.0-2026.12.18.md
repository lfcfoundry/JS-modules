Copyright (c) 2026 LFC Foundry. MIT License.

# CODEX notes: zip-open 1.25.0 (2026.12.18)
- Ideas to act on: (a) Firefox .gz do-nothing reader is 9% behind DecompressionStream on the main thread; the helper's message and join overhead is the suspect. (b) pieces lose with a parser because each helper's share must decode fully before it is handed out; a streaming handout of piece 0 from inside pinf.c would let a parser start at once. (c) pinf.c per-processor speed is ~2.5x below the browser's inflater; a faster first pass (wider table lookups) would make pieces pay off on 4 processors.
- Numbers and harness are in the private research folder; see modules/zip-open/CHANGELOG-DEV.md 1.25.0.
