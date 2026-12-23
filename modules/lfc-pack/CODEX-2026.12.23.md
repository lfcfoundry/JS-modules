# CODEX notes: lfc-pack 2.0.0, LFCP format 3 (2026-12-23)

Requested by the owner. For Codex and later threads.

## What changed
- Tables save in format 3 by default (feature list per column, damage check on every piece, first-rows part, jump points, row view, dates kept as dates, opt-in `quickOpen: true`). File parts: FORMAT3-PARTS.md.
- Format 2 is retired (owner's choice 12.22 11:58 PM, "Remove it completely"). src/v2/core.js `RETIRED` holds the one sentence; `open`, `head`, `readAll`, `edit`, `facts`, `unpackColumns`, `LfcPack.open` and `oldestReader: '1.x'` all throw it. The format 2 stream group code (group, mergeRanks, decodeGroup) is gone. python/lfc_pack.py `_RETIRED` and go-reader/v2.go `retired` give the same sentence.
- lfc-pack 1.8.9 is the last version that opens format 2. Format 1 (pack, packBlock, packStream, open, unpackColumns of JSON rows) is unchanged; packRows with `oldestReader: '1.8'` still writes format 1.
- test/v2/format2-small.lfc (743 bytes, made by 1.8.9) is the refusal fixture.

## Measured
- Ship race, Arrow 21.2.0 and Parquet (DuckDB-Wasm 1.33.1) in Chromium 156, Firefox 158, WebKitGTK 2.54.5: format 3 Save and open beat both on SEC and grants. Numbers and the list of set-aside losses: /mnt/project-files/lfcp-next-major-design-2026.12.11/build/SHIP-SUMMARY-lfc-pack-2.0-part10.md.
- Removing format 2 left every format 3 and format 1 file byte-identical (150 of 150).

## Pinned for format 4
- 2.0.0 is the pinned "live" format 3 that format 4 races against. Pin note: /mnt/project-files/lfcp-next-major-design-2026.12.11/build/PIN-lfc-pack-2.0.0-format3.md.
