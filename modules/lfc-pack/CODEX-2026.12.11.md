# CODEX notes: lfc-pack 1.8.4 part 2 (Fri Dec 11 2026)

Branch: lfcfoundry/JS-modules `claude/project-thread-d1623d` (84e2cf9 features, 2031803 merge of main with 1.8.3 and memory-compression 4.1.0).

What 1.8.4 holds (all owner-approved or same-bytes):
- Fixed 5% exception cap in idle repack only, columns > n/16 + 2 KB, no stacked links (54dadb5, 0cafff1).
- ID-column check samples 256 spread values (b25c6d3), same bytes.
- Faster block(i, { rows }) page reads (src/flat.js), same rows and bytes.
- packBlock(columns) with no tier and <= 4,096 rows uses quickPiece (src/api.js QSMALL). Same rows, other bytes; old readers read them. Test switch globalThis.__QSMALL = 0 (read once at load).
- Idle repack zstd level 15, level 9 for pieces over 4 MiB (src/v2/core.js zlv, REPACK_LEVEL).
- ID columns given as bytes go straight to their 16-byte form (src/flat.js), same bytes.

Review asks for Codex:
1. smallCols() reads only the first column's length; quickPiece rejects mismatched lengths, so the fallback is safe. Is there a cheaper or clearer gate?
2. zlv() only changes levels when LEVEL === 15; check that no other caller sets LEVEL to 15 for a first Save.
3. The 13 checks pinned with __QSMALL = 0 (list in small-save-2026.12.10/test-fails-smallquick.txt): confirm each one really tests the full-trial road.
Do not tune on SEC, grants or loans files: they are held out.
