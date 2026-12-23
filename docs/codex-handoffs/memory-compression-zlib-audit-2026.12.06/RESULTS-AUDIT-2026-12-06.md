Copyright (c) 2026 LFC Foundry. MIT License

# DEFLATE, zlib and gzip incremental compatibility audit

Audit date: 2026-12-06

Repository base checked: `main` at `7ba06938de33a76d73605454830cf76ca03c9da0`

Audit branch: `codex/memory-compression-zlib-audit-2026-12-06`

## Scope and approach

The Linux article describes an incremental upstream sync, not a reported speedup. The kernel series starts from a corrected zlib 1.1.3 baseline and applies 21 small steps through zlib 1.2.3. Its cover note says the full remaining sync is much larger. That is a useful review method: map upstream fixes to APIs and formats this module actually implements, then test a concrete gap before considering a fix. It is not a reason to copy zlib C code into this independently written JavaScript/WebAssembly implementation.

This audit compared the module's public surface, source and current tests with relevant zlib history. It did not change source, generated bundles, tests, formats or versions; run a benchmark; or claim a performance result.

The local `git fetch origin` could not update `FETCH_HEAD` because the shared Git directory is read-only. Read-only `git ls-remote` confirmed live `origin/main` remained `7ba06938de33a76d73605454830cf76ca03c9da0`, equal to the local `origin/main` tracking ref. The branch is based on that SHA.

## Findings

### 1. `gunzip` stops after the first gzip member

**Reproduced compatibility gap.** RFC 1952 defines a gzip file as a series of members concatenated with no separator. In a focused comparison, I concatenated Node's gzip output for `first member` and `second member`. Node's `gunzipSync` returned `first membersecond member`; memory-compression's `gunzip` returned only `first member`.

The implementation inflates one raw DEFLATE stream, checks that member's CRC and size, then returns at `src/core.js:1045-1050`. It does not continue at the next member. The existing wrapper test at `test/core.js:122-130` covers one member in each direction, but not concatenation.

**Follow-up:** add a two-member fixture and make `gunzip` consume and validate all members, applying `maxSize` to the combined output; or explicitly narrow the public contract if the owner does not want full RFC 1952 file behavior. The README currently names gzip as a standard format, so full member support is the clearer behavior.

### 2. `gunzip` skips FHCRC without checking it

**Reproduced integrity gap.** RFC 1952's optional FHCRC field carries the low 16 bits of the CRC32 of the header. I created a gzip member with FHCRC, confirmed both Node and memory-compression accepted the correct header checksum, then flipped one checksum bit. Node rejected it with `header crc mismatch`; memory-compression still returned the payload.

At `src/core.js:1038-1043`, bit 1 causes `p` to advance by two bytes, but there is no calculation or comparison of the header CRC. Existing tests corrupt the gzip payload trailer checksum (`test/core.js:127`) and do not exercise FHCRC.

**Follow-up:** validate FHCRC before inflating and add valid and corrupted header-checksum cases. This is a data-integrity check, not a speed optimization.

## Focused checks run

No repository test files were changed. Two direct Node comparisons used the checked-in generated module and Node's built-in `zlib` as an independent reader:

1. Concatenated `gzipSync(Buffer.from('first member'))` and `gzipSync(Buffer.from('second member'))`; compared `zlib.gunzipSync` with `MemoryCompression.gunzip`.
2. Set FHCRC on a Node-produced gzip member, inserted the low 16 bits of `MemoryCompression.crc32(header)`, then repeated after flipping one checksum bit. Compared Node's acceptance/error with the module's result.

Both tests reproduced the differences stated above. No browser, benchmark, full module suite or security audit was run.

## Upstream changes mapped to this module

- The Linux series is a staged sync through zlib 1.2.3. Its listed implementation changes concern the kernel's C `deflate` code and headers; the final 1.2.3 step says there were no further kernel-relevant deflate changes. The series' incremental workflow is applicable; its C patches are not directly portable to this implementation.
- zlib 1.2.1.1 fixed valid dynamic DEFLATE blocks containing only literals and no distance codes. The local inflater allows a one-symbol/incomplete distance table, and tests exercise Node's `Z_HUFFMAN_ONLY` output. This audit did not independently prove that fixture is specifically the no-distance dynamic-block case, so it is not recorded as verified coverage or a defect.
- zlib 1.2.2.1 fixed gzip header CRC handling. The focused FHCRC comparison above finds the corresponding gap in the module's own wrapper.
- Later zlib work includes stateful streaming, reset/copy/prime/dictionary APIs, file I/O, and platform/build support. The module exposes one-shot `deflate`/`inflate`, `zlib`/`unzlib`, and `gzip`/`gunzip`; it does not expose those stateful APIs. Such upstream changes are outside this API audit unless the module expands its surface.
- Current official zlib is 1.4 (released 2026-11-04), not 1.2.3. Its listed 2026 security fixes target APIs such as `inflateGetDictionary`, `inflateSync`, `inflatePrime`, `deflatePrime`, `inflateBack`, `gzwrite`, `gzseek`, and minizip. Those APIs are not exposed by this module. This is not a claim that the custom implementation has received an equivalent security audit.

## Sources

- Phoronix: https://www.phoronix.com/news/Linux-7.5-Zlib-Update
- Linux kernel patch series cover note and staged commit list: https://lkml.indiana.edu/hypermail/linux/kernel/2612.0/07545.html
- Final Linux series step (zlib 1.2.3): https://lkml.indiana.edu/hypermail/linux/kernel/2612.0/07571.html
- Official zlib change log: https://www.zlib.net/ChangeLog.txt
- Official zlib release notes and current version: https://www.zlib.net/
- RFC 1952, especially sections 2.2 and 2.3.1: https://www.rfc-editor.org/rfc/rfc1952
- Repository source examined: `modules/memory-compression/src/core.js`; tests: `modules/memory-compression/test/core.js`; public README: `modules/memory-compression/README.md`.
