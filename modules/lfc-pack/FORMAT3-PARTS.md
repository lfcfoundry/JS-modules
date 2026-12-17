# LFCP format 3: file parts and piece checks (lfc-pack 2.0 work)

This note describes the format 3 pieces added in the 2.0 build, in the order a reader meets them. Format 3 is not shipped yet. Files written by earlier 2.0 work builds may not open with this one.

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
| 4 | first rows | rows 0 to 63 of every column, as a small format 3 table | tables of 16,384 rows or more, at every Save (one thread or helpers) and at the idle squeeze |
| 5 | sorted first page | for each column, the top 64 rows sorted up and sorted down | tables of 16,384 rows or more, at the idle squeeze; on by default for every table (owner's choice, Dec 17) |

### Kind 4: first rows

The first 64 rows are stored as their own small format 3 table, so the first screen of a big file can be shown without unpacking any column page. A date-time column is stored as the text it stands for.

### Kind 5: sorted first page

The part is a 32-bit length, then a JSON index, then a small format 3 table:

- The JSON index is `{ "r": [rows...], "c": { "<column>": [[up positions], [down positions]] } }`. Here `r` lists, in rising order, every row that appears in any column's top 64. The positions point into `r`.
- The table holds those rows of every column.
- Sorting is stable, and empty values go last in both directions.
- `sortedRows(file, name, down, start, end)` answers a sorted first page (rows `start` to `end` up to 64) from this part, or returns null so the caller sorts the whole column.

Size cost, measured Dec 17: taxi +0.67%, SEC +1.9%, e-commerce +5.7%, grants +13%. The cost is highest on tables with many columns.

### Long text squeezed in parts

A long-text piece of 4 MiB or more is squeezed as several zstd frames, and its first frame holds at most 512 KiB. A first screen unsqueezes only the frames it needs. Helpers may unsqueeze the rest after open, and the bytes a helper gives back serve one read and are then let go. This was the owner's choice on Dec 17 ("Squeeze it in parts").
