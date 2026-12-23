# LFCP format 3: file parts and piece checks (lfc-pack 2.0 work)

This note describes the format 3 pieces added in the 2.0 build, in the order a reader meets them. Format 3 shipped in lfc-pack 2.0.0. Files written by earlier 2.0 work builds may not open with it. Format 2 is retired in 2.0.0 (lfc-pack 1.8.9 is the last version that opens it).

## Piece references and the damage check

Every stored piece of a format 3 column is named by four numbers: where it starts, how many bytes it has, how many bytes it has once unsqueezed (0 when it is stored as is), and a check value.

- The check value is the Adler-32 sum of the piece's bytes as stored in the file, plus 1. A value of 0 means no check is stored. It fits in 32 bits.
- For squeezed pieces, zstd-kit adds up the sum on the copy it makes while unsqueezing, so checking needs no extra pass. Pieces stored as they are get summed directly.
- A wrong sum makes the read stop with "LFCP: piece check failed (damaged file)".
- Pieces read in parts (long text in several frames, read a frame at a time) are checked only when the whole piece is read.
- The Python and Go readers check the same sums.

## File parts

Parts sit after the columns. Each part has a kind, its bytes, and an unsqueezed size when it is squeezed.

| Kind | Name | What it holds | When it is written |
|---|---|---|---|
| 1 | table | a format 3 table | as before |
| 2 | document | a JSON document part | as before |
| 3 | blob | raw bytes | as before |
| 4 | first rows | rows 0 to 63 of every column, as a small format 3 table | tables of 16,384 rows or more, and tables of 1,024 rows or more with at least 500,000 cells (rows times columns), at every Save (one thread or helpers) and at the idle squeeze |
| 5 | sorted first page | for each column, the top 64 rows sorted up and sorted down | tables of 16,384 rows or more, at the idle squeeze; on by default for every table (owner's choice, Dec 17) |
| 6 | jump points | for number pages, saved reading positions every 1,024 values | tables of 16,384 rows or more, at the idle squeeze and in `quickOpen` files |

### Kind 4: first rows

The first 64 rows are stored as their own small format 3 table, so the first screen of a big file can be shown without unpacking any column page. A date-time column is stored as the text it stands for.

### Kind 5: sorted first page

The part is a 32-bit length, then a JSON index, then a small format 3 table:

- The JSON index is `{ "r": [rows...], "c": { "<column>": [[up positions], [down positions]] } }`. Here `r` lists, in rising order, every row that appears in any column's top 64. The positions point into `r`.
- The table holds those rows of every column.
- Sorting is stable, and empty values go last in both directions.
- `sortedRows(file, name, down, start, end)` answers a sorted first page (rows `start` to `end` up to 64) from this part, or returns null so the caller sorts the whole column.

Size cost, measured Dec 17: taxi +0.67%, SEC +1.9%, e-commerce +5.7%, grants +13%. The cost is highest on tables with many columns.

Since Dec 18 the small table's word lists stay in first-seen order (never sorted and front-coded), so a sorted page makes its few words without walking shared starts: grants sorted page 11-21% faster in the 3 test browsers, grants file +0.6%, SEC +0.08%. Older readers read both forms.

### Long text squeezed in parts

A long-text piece of 4 MiB or more is squeezed as several zstd frames, and its first frame holds at most 512 KiB. A first screen unsqueezes only the frames it needs. Helpers may unsqueeze the rest after open, and the bytes a helper gives back serve one read and are then let go. This was the owner's choice on Dec 17 ("Squeeze it in parts").

### Kind 6: jump points

Number pages are squeezed with tANS coding, so a reader normally has to unpack a page from its start. The jump part saves, for each number page it helps, a reading position every 1,024 values, so a reader that wants a few rows starts from the nearest jump point instead.

The part is a 32-bit length, then a JSON index, then the jump words:

- The JSON index is `{ "<column>": { "<page>": [offset, length] } }`. The offset and length point into the jump words that follow the index.
- The words of one page are unsigned varints: the number of streams, then for each stream its entry count, then for each entry the bit position (as a difference from the last entry), the four tANS states, and the side-stream byte offset. Plain or ALP pages of running differences (page modes 1 and 2, including date-time pages) put the mode in the top 2 bits of the stream's entry count (count + mode x 2^30), and each of their entries ends with the running value as two 32-bit halves (low, high) and, for mode 2, the running step the same way (added Dec 18, 2026, before format 3 shipped).
- Only page layouts that can be read this way get jump words: dictionary, runs, and plain or ALP pages without multiples (plain values or running differences; running differences only at the top of a page, not inside runs). Other pages, and pages where 64 test rows did not read back exactly as a whole-page read gives them, get none and are read whole.
- In `quickOpen: true` files of 16,384 rows or more, text columns and plain word lists of 1,024 values or more also have entries, `[offset, length, check]`: for values 64, 128, ... of the page's (or word list's) length list, the place in the length list and the place in the text, 4 bytes each, little-endian. `check` is the Adler-32 of those bytes plus 1, as a signed 32-bit number; a mismatch is refused as damage. For a text column with empty rows, the entry `n` holds the number of filled rows before rows 1,024, 2,048, ..., 4 bytes each. Readers that do not know them ignore them. `__NOTXTIX` turns them off.
- The reader for number pages is WebAssembly (`wasm/jump.c`, built by `wasm/build-jump.sh`, using memory-compression's `bt3.c`). Without WebAssembly, or without the part, pages are read whole as before. `globalThis.__NOJUMP` turns it off.

Size cost, measured Dec 17: taxi +1.07%, e-commerce +0.57%, SEC +0.06%, grants +0.05%.

### Reading a few rows (no format change)

`readRowsAt(file, name, rows)` reads only what the asked rows need in these cases:

- A link whose source is itself a link numbers its groups from its sources' word codes and link tables, without making text for the whole span.
- A plain text column turns only the asked rows into text.
- A template column is built from its sources read at the asked rows. Only its codes up to the last asked row are scanned.
- A link on a link numbers its groups only until every group the asked rows hold has been seen.

Scattered reads (`readRowsAt`) keep each piece they unsqueeze for as long as the file's bytes live in the page, so a later
scattered read of the same file skips the unsqueeze (owner's choice, Dec 18: pieces only, not decoded words or tables).
Whole-column reads keep nothing. Measured Dec 18 (t-p5pc1, later reads): grants 69 -> 41-48 ms (Chromium, Firefox),
55 -> 34-38 ms (WebKitGTK), held 22.7 MB; SEC 15-17 -> 4.6-5.2 ms, 5.7 MB; e-commerce 3.4-5.2 -> 1.5-2.8 ms, 1.2 MB.
Arrow JS holds its whole file (grants 52 MB) and reads these rows in 4-6 ms. `pieceCache().bytes` counts what is held.

Switches for timing: `__NOCHAIN`, `__NOTXTAT`, `__NOTPLAT`, `__CHAINFULL`, `__SORTPW = false`. `__NOPCACHE` turns keeping off.

### Numbers whose rows are read directly (column feature 23)

(Written by `wasm/fix.c`, or by `fixPage` in plain JavaScript where WebAssembly SIMD is missing; both write the same bytes.)

Encoding 23, no parameters, one piece per page of 65,536 rows. The writer uses it only for `quickOpen: true`, and only for a
column where nearly every value is a whole number divided by the same power of ten (0 to 9 places) in each page, with whole
numbers under 2^52 in size and no negative zero. The few odd values are kept apart (up to 65,535 a page, and only while the page
stays smaller than plain doubles). Other columns are stored as plain doubles, or keep memory-compression where that saves over half. All numbers are little-endian.

| Bytes | What |
|---|---|
| 1 | places: values are whole numbers / 10^places (0 to 9) |
| 1 | block shift: a block holds 2^shift rows (the writer uses 7; readers accept 4 to 16) |
| 2 | number of odd values, X |
| 4 | number of blocks, B |
| 8 x B | each block's smallest whole number, as a double |
| 4 x B | where each block's codes start, in bytes after this header |
| 1 x B | bits per row, 0 to 53; 128 is added when the block has empty rows, 64 when it has odd values |
| rest | the codes, lowest bit first, each block starting on a whole byte, then 8 zero bytes |
| 4 x X | the rows of the odd values in the page, rising |
| 8 x X | the odd values, as doubles |

A value is `(smallest + code) / 10^places`. In a block with 128 added, the code of all ones means an empty row; 0 bits with
128 means every row is empty. An odd value replaces whatever its row's code says (the writer gives it the empty code). 0 bits without 128 means every row holds the block's smallest number.

A reader without feature 23 skips the column and names it. JavaScript, Go and Python readers read it. `__NOFIX` turns the writer off.

### Text and word codes any value of which is read alone (column feature 24)

Only `quickOpen: true` files use it. It is another way to squeeze a piece, not another encoding: the piece's entry gives the raw
size as for a Zstandard piece, and the first four bytes say which kind it is. A reader that wants the whole piece unsqueezes it
and goes on as before. A Zstandard piece starts 28 B5 2F FD, so the kinds never look alike. All numbers are little-endian.

**"SQT1": the text of a plain text column's page, or of a plain-order word list.** The method is FSST (Boncz, Neumann, Leis,
"FSST: Fast Random Access String Compression", VLDB 2020, https://github.com/cwida/fsst), written new here (`wasm/squeeze.c`). A table of up to 255
pieces of text, 1 to 8 bytes each, is learned from about 32 KB of the page. Each code byte stands for one piece; 255 means the next
byte stands as it is. No piece runs over the end of a value, so a value is read from its own codes alone.

| Bytes | What |
|---|---|
| 4 | "SQT1" |
| 1 | pieces in the table, S |
| 1 | shift: a starting point every 2^shift values (0 to 6) |
| 1 | 1 when every value is under 128 bytes, so each takes one byte in the length list |
| 1 | 0 |
| 4 | number of values, N |
| 4 | bytes of codes |
| 256 | length of each table piece, 0 where there is none |
| 8 x S | the table pieces, zeros after their end |
| 4 x ((N - 1) >> shift) | where the codes of values 2^shift, 2 x 2^shift, ... start |
| rest | the codes |

The writer uses it for 1,024 or more values and 8,192 or more bytes, when it saves at least 15%. It puts a starting point about every
128 raw bytes (`__SQGAP`). On UFO, 64, 256 and 512 read within half a millisecond of 128 in two browsers and within one in WebKitGTK; the file is 3% bigger at 64 and
6% smaller at 512.

**"SQC1": a page of word codes packed to the bits they need.**

| Bytes | What |
|---|---|
| 4 | "SQC1" |
| 1 | bits a code, 0 to 24 (0: every code is 0) |
| 1 | bytes a code takes unpacked: 1, 2 or 4 |
| 2 | 0 |
| 4 | number of codes |
| 4 | 0 |
| (codes x bits, rounded up to a byte) | the codes, lowest bit first |
| 4 | 0, so a code can be read with one 4-byte load |

Used when it saves at least 10%. JavaScript, Python and Go read both. A reader without feature 24 skips the column and names it.
Switches for timing: `__NOSQ` (writer), `__NOSQAT` (scattered reads unsqueeze the whole piece), `__NOSQW` (no WebAssembly), `__NOSQSOME` (chosen values read by plain JavaScript), `__NOCUT`.

### Date-times that end in Z or lie before 1970 (column feature 25)

A date-time column (encoding 14) starts with its form. Two more form bits exist in format 3:

- bit 16: every text ends in `Z` (`2022-08-29T06:03:00Z`), after the fraction if there is one.
- bit 32: the column holds date-times of the years 1 to 1969. Their numbers are negative (seconds, milliseconds or microseconds before 1970, as for the other forms).

Nothing else changes: a column is stored this way only when every value is exactly one form and a real date-time, and it reads back as the same text. One value of another form (no `Z`, a small `z`, `+00:00`, another number of fraction digits, February 30) leaves the whole column as text.

A column with either bit lists feature 25. A reader without feature 25 skips the column and names it. JavaScript, Go and Python readers read it.

In a quickOpen file the numbers of any date-time column are stored in the blocks of feature 23 where they fit, so its rows are read directly. Such a column lists feature 23 too.

### Links numbered by word codes (column feature 22)

A one-source link whose source is a word list, or a chain of such links ending in a word list, can number its groups by
that word list's stored codes instead of first-seen order. Its table then has one entry per word code (code k is the
empty cell), and a row's value is `table[code at that row]` unless the row is one of the link's own exceptions. No
reader numbers groups from the top of the column, so reading a few rows costs only those rows' codes.

- The column lists feature 22. Its entry is unchanged otherwise. A reader without feature 22 skips the column and names it.
- The codes are the root word list's stored codes. Edits to the root do not change the link (edits are kept as patches).
- The writer keeps this numbering only when the link is no more than 10% bigger that way. Measured Dec 18: grants -0.57%,
  e-commerce -0.54%, SEC and taxi unchanged (they have no such links).
- Two-column links may also use it: groups are first-seen pairs of the two sources' root codes, and the pairs are listed
  after the exceptions (varints, two per group). None of the test tables' pair links paid for its list, so none use it yet.

JavaScript, Go and Python readers read it. Switches for timing: `__NONATW` (writer, first-seen numbering), `__NONAT` (reader).
