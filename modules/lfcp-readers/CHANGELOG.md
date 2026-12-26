# lfcp-readers changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.3.1 · API 0 · 2026-12-25
- Damaged files are refused more strictly, the same way in every reader.

## 0.3.0 · API 0 · 2026-12-24
- Saving a big table as CSV needs far less memory and is faster; Python gains write_csv.

## 0.2.1 · API 0 · 2026-12-24
- Fixed: damaged files are now refused the same way by the Python, Go and page readers.

## 0.2.0 · API 0 · 2026-12-24
- Opens every format 4 file of the final layout, including the smallest ones, which keep rows in another column's order or work a column out from others.
- New: answers() gives the totals saved in a file.
- Fixed: some good files were refused as damaged, mostly ones with word lists, date lists or edits.
- The layout page is final. Still a preview: no released app makes these files yet.

## 0.1.0 · API 0 · 2026-12-23
- New, as a preview: Python and Go readers for LFCP format 4 table files, with the full layout page and sample files. The format can still change, and no released app makes these files yet.
