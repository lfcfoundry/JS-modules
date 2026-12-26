# LFCP format 4 file layout

**Final layout, 2026.12.24.** No released app writes these files yet. Anything added later that changes what a file means gets a new name in `need`, so a reader made from this page refuses such a file instead of showing wrong values. Our Python and Go readers follow this page, which is how we test that it is complete.

## What it is
One table in one file. Each column is stored on its own, in squeezed pieces (zstd frames). A header at the start says where every piece is, so one column can be read without the others.

## Why it exists
A page of rules that does not depend on our browser code, so that any language can read the files.

## 1. Ground rules
- All numbers are little-endian. u8, u32, i64 = whole numbers of that many bits; f64 = IEEE 754 double.
- "Squeezed" means exactly one complete zstd frame that states its content size, with nothing before or after it. A reader MUST refuse anything else, and MUST check the claimed size (at most 32,768 times the squeezed size) before it reserves memory. Frames use no dictionary.
- A reader must refuse the whole file, with a plain message, whenever a rule marked MUST does not hold. It must never return a guess.
- A **ref** is `[offset, squeezed length, raw length, checksum]`. All four numbers MUST be there. The checksum is the CRC-32 of the squeezed bytes (the common one, as in zlib and Go's `hash/crc32` IEEE) and MUST match. Offset 0 is the first byte after the header (the "body"). A frame MUST lie inside the file, MUST unsqueeze to exactly raw length, and that length MUST equal the frame's own stated content size (check it before reserving memory).
- A **shared ref** is `["g", group number, start, length]`: a slice of the unsqueezed bytes of `groups[group number]`. It MUST lie inside them. Only `f`, `words` and `list` can be shared refs; every other ref is a frame of its own.

## 2. File
| Bytes | What |
|---|---|
| 0-3 | the letters `F4D1` |
| 4-7 | u32 hz: squeezed length of the header |
| 8-11 | u32 hj: raw length of the header |
| 12 to 12+hz | squeezed header: JSON text, UTF-8 |
| 12+hz to the end | the body: frames, in any order. Gaps and unused bytes are allowed |

## 3. Header JSON
| Key | Meaning |
|---|---|
| `f4` | MUST be 1 |
| `rows` | rows in the stored columns (before edits) |
| `cols` | the columns, in table order |
| `groups` | list of refs: frames shared by several small column pieces. May be missing or empty |
| `need` | optional list of names. A reader MUST refuse the file if it does not know every name. Known today: `"ed"` (section 8), `"ro"` (section 8b), `"rc"` (section 8c) |
| `rp` | rows of each piece, in row order. Required when `need` holds `"ro"` (section 8b) |
| `crc` | required, always the last key: the header text ends `,"crc":N}`. N = CRC-32 of every header byte before that comma, and MUST match |
| `ed` | optional: edits made after the import (section 8) |
| `more` | optional: extra parts a reader can leave out (section 8a) |

A format 4 reader MUST know every key on this page: `ty`, `nz` and `tx` change what a cell says. In one object no key may be there twice, and no two keys may differ only in capital letters (some JSON readers mix them up, and take U+017F for s and U+212A for k): refuse such a file as damaged, except inside `more`. Every key MUST have the type given here: refuse any other, also when it is `false`, `0` or an empty text. A key that is `null` counts as missing. `null` inside a list is refused, except in the parts of a recipe (section 8c). Other keys are allowed and are ignored. A later change that alters what a stored value means must be named in `need`, and anything optional that depends on the values goes in `more`, never in a new column key.

**A file made for a newer reader** has a name in `need` the reader does not know, an `f4` other than 1, or a column whose `t` is neither `"packed"` nor `"list"`. The message MUST name what is unknown and MUST be different from the one for a damaged file. Check these three before the rest of the header.

Each column:
| Key | Meaning |
|---|---|
| `n` | column name. Names can repeat and can be empty |
| `t` | `"packed"` or `"list"`. Any other value MUST be refused |
| `f` | the column's frames, in row order: refs or shared refs |
| `segs` | packed only: `[rows, cell type]` for every segment, in row order, across all frames |
| `fk` | packed only: how many segments each frame holds, in frame order, so a reader can go straight to one frame. MUST have as many entries as `f` and add up to the number of `segs`. A reader that goes through the column in order does not need it |
| `words` | packed only, optional: ref or shared ref of the word list (section 6a) |
| `lt` | list only: `"n"` numbers or `"s"` text |
| `W` | list only: bytes per code, 1 to 4 |
| `list` | list only: ref or shared ref of the value list |
| `ty` | list of numbers only, optional: 1 = the numbers are dates, as in cell type 1 |
| `fs` | optional, date columns: how many zeros followed the seconds in the original (10:00:00.000 = 3). A **run list**, see below |
| `pad` | optional, number columns: the number was written with zeros in front, to this many characters without the sign (zip 02139 = 5). A run list |
| `dp` | optional, number columns: show at least this many decimals (12.50 = 2). It never cuts any. A run list |
| `nz` | optional, number columns: ref of u32 row numbers as gaps (the first is the row itself). Those rows MUST hold 0 in the column and mean minus zero |
| `tx` | optional, number columns: ref of the cells whose own text is kept beside the number (section 7a) |
| `ro` | optional: the column's cells are stored in the order of another column (section 8b) |
| `rc` | optional: the column is worked out from other columns (section 8c) |
| `ls` | list only, optional: how many entries at the front of the list are sorted. Without it, all are |

A **run list** is one whole number for the whole column, or `[[first row, number], ...]` with first rows going up: each number holds from its first row to the next entry; before the first entry it is 0. Rows are stored rows (before edits). Numbers are 0 to 30.

## 4. Packed columns
The unsqueezed frames hold whole segments, one after another with no space between. One segment:
| Bytes | What |
|---|---|
| 0-3 | u32 rows |
| 4-7 | u32 cell type |
| 8-11 | u32, always 1 |
| 12 | u8 packing kind: 0, 1, 2 or 3 |
| 13 | u8 scale (kind 1 only, otherwise 0) |
| 14-15 | zero |
| 16-19 | u32 size of the data |
| 20 to 20+size | the data |

The segments' rows and cell types MUST match `segs`, and the rows MUST add up to `rows`. A table with 0 rows has segments with 0 rows and no data.

**Cell type** says what a value means:
| Type | Value | Packing kinds |
|---|---|---|
| 0 | whole number | 0 |
| 1 | date and time: seconds since 1970-01-01 00:00:00, no time zone | 0 |
| 2 | number | 1 or 2 |
| 3 | text: a 0-based place in the column's word list | 0 |
| 4 | text, stored in the segment | 3 |

One column can mix cell types from segment to segment (numbers in one, text in the next). A cell means what its own segment says.

**Packing kind** says how the data is stored:
- **0 and 1, whole numbers in blocks.** Section 5. Kind 0: the value is the whole number. Kind 1: the value is (whole number as f64) / 10^scale, one f64 division. The writer uses scales 0 to 6.
- **2, plain numbers.** rows x f64. NaN = empty cell. The data starts at a 4-byte step, not always an 8-byte one.
- **3, text.** rows x u32 length (0xFFFFFFFF = empty cell; 0 = text of no characters), then all the text bytes, then 0 to 3 filler bytes up to a 4-byte step. Filler bytes can hold anything.

## 5. Blocks of whole numbers
Rows are cut into blocks of 1,024 (the last can be shorter). Each block:
| Bytes | What |
|---|---|
| 0-7 | i64 lowest value |
| 8 | u8 w: bits per value, 0 to 64 |
| 9 | u8 1 if the block has empty cells, otherwise 0 |
| 10-15 | zero |
| 16 on | m values of w bits (m = rows in the block), then zero bits up to a 4-byte step: ceil(m x w / 32) x 4 bytes |

Value i starts at bit i x w, counted from the lowest bit of the first byte. Stored value = value - lowest.

**Empty cells:** when byte 9 is 1, the largest stored value found in the block means "empty". It is not written anywhere: the reader has to look at the whole block first. (The writer uses highest - lowest + 1. A block with only empty cells has lowest 0, w 1 and every bit set.)

## 6. Text
Text is stored as the bytes of the original. A text that is valid UTF-8 is UTF-8. Any other text is Windows-1252, read as browsers do: the five bytes that code page leaves undefined (81, 8D, 8F, 90, 9D) become U+0081 and so on. A mark U+FEFF at the start of a text belongs to the text; do not drop it.
**Known limit:** the rule is applied to each text on its own. A Windows-1252 text whose bytes happen to be valid UTF-8 ("Ã©" typed in a Windows-1252 file) reads as the UTF-8 one ("é"). The stored bytes are still the original ones.

## 6a. Word lists and value lists
**Text list** (`words`, and `list` when `lt` is `"s"`): u32 n, n x u32 length, then the bytes. Length 0xFFFFFFFF = an entry with no text (unused, or empty).
**Number list** (`list` when `lt` is `"n"`): f64 values, count = raw length / 8. NaN = unused entry.
Sorted order: numbers by value with -0 before 0; text by its bytes. Word lists are not sorted.

## 7. List columns
The frames hold one code of W bytes per row, with no segment headers. Code 0 = empty cell. Code k = entry k-1 of the value list. A code past the end MUST be refused. The codes of all frames together MUST be `rows` of them.

The numbers are dates only when `ty` is 1.

## 7a. Showing a cell the way it was written
The value of a cell is the number, date or text of the sections above. To write the table back as CSV, or to show a cell as it was typed:
1. Text: as it is.
2. Date: `2025-12-23 10:00:00`, then, when `fs` is above 0, a point and that many zeros.
3. A number listed in `tx`: that text, exactly, and nothing else is added.
4. Any other number: its shortest text (the fewest digits that read back as the same f64, laid out as JavaScript does: 0.1, 100000, 1e-7, 1e+21). Then zeros at the end until it has `dp` decimals (not when it has an `e`). Then zeros in front until it has `pad` characters. Then the minus sign, also for minus zero.

**The `tx` frame:** u32 n, n x u32 row numbers as gaps (the first is the row itself), then n texts in UTF-8 with one line break (byte 10) between two. Every listed row MUST be a filled number cell, never a date or an empty cell. No row is listed twice, and no text holds a line break: the count of line breaks MUST be n - 1.

A cell that an edit changed (section 8) drops its `tx` text.

## 8. Edits (`need: ["ed"]`)
`ed` = `{v:1, end, n, cur, patch: ref, hist: ref}`. `patch` and `hist` are each optional. The columns hold the table as it was before the edits; the patch holds what changed. `end` = body length before these sections. `cur` = how many undo steps are applied now.

**Patch:** u32 columns; then per column: u32 column number, u32 count, count x u32 rows (each is the step from the row before; the first counts from 0), then the values: count x u8 kind, then the f64 numbers, then u32 text lengths, then the text bytes (each part only for the values that need it, in order).
Value kinds: 0 empty, 1 number, 2 text, 3 the stored value (no change).

**Column 65535 is not a real column.** It marks rows: 0 = row deleted, 1 = row added. Rows added are numbered from `rows` upward.

**To read the edited table:** take rows 0 to `rows`-1, leave out those marked 0, then the added rows (marked 1) in number order. In those rows a patched cell wins over the stored cell. An added row with no patched value in a column is empty there. Numbers of added rows can have gaps. A clean copy (edits folded in, no `hist`) can still have a patch: a deleted row stays in the columns as an empty row marked 0, so other rows keep their numbers. A row from `rows` upward that is marked 0, or has no mark, does not exist.
**Dates are whole seconds.** In a stored date column (cell type 1, or a value list with `ty` 1) every value MUST be a whole number of seconds from -8,640,000,000,000 to 8,640,000,000,000, and never minus zero (NaN in the list is still an unused entry). A number that does not fit this stays in the patch, in a clean copy too.
A number in the patch of a date column is a date (seconds). An edit can put a number there that is no real date (part of a second, or a year outside 1 to 9999): show that as a plain number. A date column is one with `ty` 1 or with any segment of cell type 1.

**History** (needed only for undo): per step u32 length, then u32 count, f64 time in milliseconds, count x u32 row, count x u16 column, the new values, the old values (both as in the patch).

## 8a. Extra parts (`more`)
`more` = `{"at": offset, name: ref, ...}`. It holds additions that a reader can do without. Known today: `ans`, below.
- A reader ignores `more`, or the names in it that it does not know. The table MUST read the same without it.
- All its parts sit after everything else in the file, from `at` to the end.
- A program that changes the table or rewrites the file (edits, a clean copy, making it smaller) MUST drop `more` and cut the file at `more.at`, since the parts may no longer match the rows. So a file with `ed` has no `more`, unless the program that wrote it worked the parts out again.

### Saved answers (`ans`)
Totals that were worked out when the file was made, so a program can show a summary without reading the columns.

`ans` = `{"v": 1, "b": [[by, groups, rows, keys, [[value, ref], ...]], ...]}`. Ignore it when `v` is not 1.
| Part | Meaning |
|---|---|
| `by`, `value` | column numbers: the rows are grouped by column `by`, and column `value` is added up |
| `groups`, `rows` | how many groups there are, and how many rows were counted |
| `keys` | ref of the group names: a JSON list, padded with spaces to a multiple of 8 bytes, then `groups` f64 numbers: the rows in each group. `null` = the rows where `by` is empty. A date is a number of seconds |
| `ref` | ref of four lists of `groups` f64 numbers: how many cells of `value` were filled, their sum, the smallest, the largest |

- The f64 numbers of each block are stored as 8 byte planes: the first byte of every number, then every second byte, and so on. For `ref` the four lists count as one.
- They are true for the whole table without edits only. Ignore them when the file has `ed`.
- A sum can differ in its last digits from one added up in another order.

## 8b. Cells kept in another column's order (`need: ["ro"]`)
Cells next to each other squeeze better when they are alike. A column with `ro` has its cells sorted by the codes of another column, its **key**. Nothing extra is stored: a reader works the order out from the key.

**Header:** `rp` lists the rows of each piece and MUST add up to `rows`. When there are packed columns, the row counts in their `segs` MUST equal `rp`. The column key `ro` is a whole number: 0 or more = the number of the key column; -1 = the cells are in row order, but the numbers use the one-block form below. A list column never has -1.

**The order:**
- A unit is 65,536 rows, counted from the first row of a piece. The last unit of a piece can be shorter. A unit never crosses two pieces.
- Take the key's codes in row order, and sort the rows of the unit by code, as numbers without a sign, smallest first. Equal codes keep their row order. Cell i of the unit, as stored, belongs to the i-th row of that sorted list.
- The code is, for a list column, its code (0 = empty), and for numbers the code in the one-block form (empty = all bits set, so it comes last).
- A key is a value list, or a column of kind 0 or 1 that has `ro` itself (-1 counts), with at most 4 bytes per code. A key can have a key of its own: put it back in row order first. Refuse a circle, a chain of more than 8, a missing column, and a key of any other sort.

**How the cells of a column with `ro` are stored:**
- List: W bytes per code as usual, in the stored order. The frames together hold all pieces one after the other.
- Kinds 0 and 1 (**one-block form**, in place of the blocks of section 5): after the segment header comes ONE block for all rows of the piece: i64 smallest value, u8 bits per code (8 to 64, whole bytes only), u8 1 = has empty cells, u8 1 = byte planes, 5 zero bytes, then rows x bytes per code, with no filler. Value = smallest + code. If the block has empty cells, the code with all bits set is one. Byte planes: the lowest byte of every code of the piece, then every second byte, and so on.
- Kind 2: 8 bytes per row, in the stored order.
- Kind 3: all lengths of the piece in the stored order, then the texts in that same order, then 0 to 3 filler bytes.

**Also:**
- Row numbers in `nz`, `tx`, `pad`, `dp`, `fs` and the patch are always real rows.
- A shared frame holds either only cells (`f`) of columns that take part, meaning those with `ro` and their keys, or nothing of them. Refuse a mix.

## 8c. Columns worked out from others (`need: ["rc"]`)
A total that is always price x count need not be stored. A column with `rc` holds a recipe, and its frames hold only the **leftover**: what the recipe gets wrong, usually nothing at all.

`rc` = `{"k": kind, "a": parts, "c": number, "d": decimals, "e": 0 or 1, "t": cell type}`. `t` is what the cells are in the end: 0 whole numbers, 1 dates, 2 numbers, 4 text. The type of the leftover itself says nothing about the column. Any other `k` is a file for a newer reader.

Read the leftover and the columns the recipe uses as they are stored, put back in row order (8b), but before `nz`, `tx` and edits. Those of the recipe column itself come after the recipe. A recipe never uses its own column or another recipe column. Refuse a file that does.

**Text, `k` = `"cat"` (`t` = 4).** `a` is a list of parts, joined in order:
- a text: itself;
- a number: that column's cell, a number spelled with its `dp` and `pad` (section 7a), an empty cell as nothing. Never a date column, or one with `nz` or `tx`;
- `null`, at most once: the text that varies, given by the leftover.

The leftover is a text for each row: empty = the joined parts are right, and `null` stands for nothing; an empty text = the cell is empty; `=` and a text = the cell is that text; `+` and a text = the joined parts, with that text in place of `null`. Refuse any other. When `a` is one single column number and that cell is empty, the cell is empty too.

**Numbers, `k` = `"sum"`, `"mul"`, `"div"`.** All steps are f64 steps, each rounded on its own, in this order, and an empty cell x or y makes the guess p what is said here:
- `sum`: `a` = `[[column, factor], ...]`. p = 0, then p = p + (x * factor) for each part, an empty cell adding nothing, then p = p + `c` (0 if missing);
- `mul`: `a` = `[column, column]`. p = (x * c) * y;
- `div`: `a` = `[column, column]`. p = (x * c) / y;
- for `mul` and `div`: if p is not a finite number, or a cell is empty, p = 0.

The leftover n is a whole number for each row:
- empty = the cell is empty;
- if `e` is 1, n is 0 and at least one cell the recipe uses is empty, the cell is empty;
- with `d`: value = (floor(p * 10^d + 0.5) + n) / 10^d;
- without `d`: take the 8 bytes of p as one whole number, add n (wrapping around at 2^64), and read the result as an f64 again. So n counts the last places by which the guess is off.

An edit that puts a number into a recipe column with `t` = 1 is a date, as in section 8.

## 9. Damaged and hostile files
- A frame can be at most 32,768 times its squeezed length (a zstd limit), so check raw length <= squeezed length x 32,768 first.
- Check a segment's size before reserving room for its rows: kinds 0 and 1 need at least 16 bytes per 1,024 rows, kind 2 exactly 8 per row, kind 3 at least 4 per row. In the one-block form: exactly 16 plus rows x bytes per code.
- The checksums catch accidents. Someone who changes a file on purpose can also fix them, so keep every other check.
- A small file can truly hold billions of equal or empty rows. Set a limit on rows and on the size of one frame. Ours: 250 million rows, 1 GB per frame, 64 MB of header; a program can raise the first two.

## 10. What a file does not keep of the CSV
- Which cells had quotes around them (but an empty text in quotes, "", in a text column stays apart from an empty cell), and whether lines ended in one or two characters.
- The value itself is an f64: digits past what it holds are kept only in the `tx` text.

Whole numbers past 2^53, and dates that do not exist (2023-02-30), are stored as text.
