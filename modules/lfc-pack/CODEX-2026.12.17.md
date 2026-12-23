# CODEX notes: lfc-pack 1.8.7 (2026-12-17)

Requested by the owner. For Codex and later threads.

## What changed
- `tables.packParallel` (src/v2/core.js) keeps long all-different text columns on the calling thread. These are the 1.8.6 one-pass path, found by `longSample`: the first 64 values are all different and average 256 or more characters. Handing those strings to a helper cost more than packing them on the calling thread.
- The files are byte-identical to 1.8.6 and to `tables.pack`.

## Measured (browsers only, 3 helpers, code warm)
- Wikipedia Save is 34-38% quicker in Chromium 156, Firefox 158 and WebKitGTK 2.54.5 (no DMA-BUF).
- Nothing else is over 5% slower. Taxi and health records never take the new path.
- Still a loss: the Wikipedia Save is 2.3x to 3.5x Arrow JS 21.2.0's one-thread time. That is not yet "approaching parity", which the owner's 12.17 rule sets as within 20% of Arrow and under 0.5 s.

## Ideas not yet tried for the Wikipedia gap
- Pack the long text column on a helper with the bytes already encoded (one `encodeInto` on the page, then transfer the buffer, no string copy).
- Split one long column into row ranges across helpers. This needs a check that the file stays identical: page boundaries must not move.
