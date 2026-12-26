# lfcp-readers

**Version 0.3.1 · API 0**

**Tested in:** 455 of 455 module checks (Node, Python, Go); page copy 65 checks in Firefox 158, ungoogled Chromium 156 and WebKitGTK 2.54.5

## What it is and how it works

Reads LFCP format 4 table files in Python and in Go. **This is a preview:** the layout is final since 2026.12.24, but no released app makes these files yet.

- An LFCP file holds one table. Each column is packed on its own, so a reader can fetch one column and leave the rest.
- Python: one file, `python/lfcp4.py`. Go: one package, `go/`, with a small command-line program.
- Values come back as numbers, dates or text, and the table can be written out as CSV with each cell spelled as it was typed.
- A damaged file is refused with a plain message. Every piece of the file has a checksum, and the readers check sizes and types as well.
- `web/lfcp-readers.js` is the Go reader compiled to WebAssembly, for the demo page and for checking files in a browser.

### Which files it opens

| File | Opens? |
|---|---|
| Format 4 tables (the file starts with `F4D1`) that follow the layout page of 2026.12.24 | yes |
| The same with edits: changed cells, added and deleted rows (edits version 1) | yes, the edited table is shown |
| Clean copies (edits folded in, no undo history) and files made smaller afterward | yes |
| Files made smaller by keeping rows in another column's order, or by working a column out from others | yes, since 0.2.0 |
| Files with saved answers (totals worked out when the file was made) | yes; `answers()` gives them |
| Format 4 test files made before checksums were added | no, refused with a message |
| LFCP format 3 tables and packed JSON rows (format 1) | no, use the readers in [lfc-pack](../lfc-pack/README.md) |
| LFCP format 2 tables | no; lfc-pack 1.8.9 is the last version that opens them |
| Later kinds of format 4 file that need something these readers don't know | no, "this file needs a newer reader", with the name of what is new |
| Later files with optional extra parts (`more` in the layout) | yes, the extra parts are skipped |

## Why it exists

A file format is only safe to keep data in if it can be read without the app that made it. Both readers were written from the layout page, [LAYOUT-format4.md](LAYOUT-format4.md), not from the app's code. Where they disagreed with a file, either the page or the app was wrong, and it was fixed before anyone depended on it.

**Where it helps**

- Reading saved tables in scripts, servers and notebooks.
- Checking that a file is whole and holds what the CSV held.
- Writing a reader in another language: the layout page has the rules, `test/samples/` has files to try.

**Not for:** making or editing files, or older LFCP files (see the table above). No released app makes these files yet, so there is little to read so far.

## Try it and test it
**Try it:** `demo.html` (press the sample button, or drop a `.f4d` file). **Test it:** `node modules/lfcp-readers/test/run.js` compares every sample file with its original CSV in both readers, then feeds them over a thousand damaged files; it needs Go and Python with `zstandard` and `numpy`. `node tests/lfcp-readers-browser.js firefox` checks the page copy in a real browser.

## Use

**Python** (3.9 or later; `pip install zstandard`, and `numpy` for big tables):
```python
import lfcp4
with lfcp4.open("table.f4d") as t:      # reads the header only
    print(t.rows, t.names)
    price = t.column("price")           # a list: None, float, datetime or str for each row
    typed = t.written("price")          # the same cells as text, spelled as in the CSV
    for row in t.records(): ...         # rows as tuples, read a stretch at a time
```

**Go** (1.25 or later):
```go
import lfcp4 "github.com/lfcfoundry/JS-modules/modules/lfcp-readers/go"

f, err := lfcp4.Open("table.f4d")       // reads the header only
c, err := f.Column(2)                   // c.Kind[r]: Empty, Number, Date or Text; c.Num[r], c.Str[r]
err = f.WriteCSV(os.Stdout)
```

**Command line**, the same three commands in both:
```
python3 lfcp4.py info table.f4d         # rows and columns
python3 lfcp4.py csv  table.f4d > table.csv
python3 lfcp4.py sums table.f4d         # one fingerprint per column, equal in both readers
go run ./cmd/lfcp4-read info table.f4d  # from the go folder
```

**In a page:**
```js
await LfcpReaders.init();               // once
var t = LfcpReaders.open(bytes);        // a Uint8Array of the whole file
t.rows; t.names; t.cells('price', 0, 100); t.csv(); t.close();
```

## API

| Python | what it does |
|---|---|
| `open(path or file)` | a `Table`; reads and checks the header |
| `t.rows`, `t.names`, `t.edited` | size, column names, and whether edits were applied |
| `t.column(c, text=None)` | one column by name or number; `text="bytes"` keeps the stored bytes |
| `t.written(c)` | the cells as text, spelled as in the CSV; `None` = empty |
| `t.columns()`, `t.records()` | every column, or rows as tuples |
| `t.write_csv(file)` | the whole table as CSV, to a file opened with `"wb"` |
| `t.answers()` | totals saved in the file, a list: `by` (column number), `rows`, `keys`, `count`, and `of[column]` with `values`, `sum`, `min`, `max`; empty when there are none or the table was edited |
| `DamagedFile`, `NewerFile` | the two errors, both kinds of `ValueError` |
| `lfcp4.MAX_ROWS` | tables with more rows are refused (250 million); raise it to read more |

| Go | what it does |
|---|---|
| `Open(name)`, `New(readerAt, size)` | a `*File`; `Close` when done |
| `f.Rows`, `f.Names()`, `f.Edited` | as above |
| `f.Column(i)` | a `*Column`: `Kind`, `Num` (dates are seconds since 1970, no time zone), `Str` |
| `c.Written(r)`, `c.Text(r)` | a cell spelled as in the CSV; a text cell as UTF-8 |
| `f.WriteCSV(w)` | the whole table |
| `f.Answers()` | totals saved in the file: `By`, `Rows`, `Keys`, `Count`, `Of[column]`; none when the table was edited |
| `f.MaxRows`, `f.MaxFrame` | limits for hostile files (250 million rows, 1 GB for one piece) |

| Page | what it does |
|---|---|
| `init()` | unpacks and starts the WebAssembly part |
| `open(bytes)` | `{ rows, names, kinds, edited, cells(column, from, count), csv(), close() }`; at most 20 million rows |

## How it compares

- **lfc-pack's Python and Go readers** open format 3 tables and packed JSON rows. These open format 4 only. Nothing is shared between the two.
- **Parquet and Arrow** have finished readers in many more languages. If you need that today, use them. This format also keeps how each cell was typed (`073`, `1.50`, `10:00:00.000`), which a plain number column does not.
- **Speed has not been compared with other formats.** Python without `numpy` works but is meant for small tables.

## Limits

**What was checked** (2026.12.24, on files from the final format 4 source): nine public tables with 116 million values and 22 made-up awkward ones, compared cell by cell with the CSV text. Each table was tried as saved, made smaller, edited, as a clean copy, and with the edited and clean copies made smaller again (four tables of four rows or fewer were not edited). No wrong values.

**Not tested yet:**
- Files from a released app, since there is none.
- The undo history inside a file. Neither reader reads it; they show the table as it is now.
- Computers that store numbers in the opposite byte order.

**By design:**
- Reading only.
- Writing a CSV, and `records()`, read at most 65,536 rows at a time, so a table does not have to fit in memory. An edited table is still read whole. In Python, a column that is worked out from others, or that keeps texts of its own, is read whole too.
- Every checksum is checked before the first row is given out. A file that was made wrong on purpose, with right checksums, can still fail later. So when `WriteCSV`, `write_csv` or `records()` ends with an error, throw away what was written before it.
- `web/lfcp-readers.js` is 2.2 MB because it carries the Go runtime. It is for looking at files and checking them, not for shipping in an app.
- The CSV it writes puts quotes only where they are needed and ends lines with one character, so it can differ from the original file in those two ways. The cells are the same.
- Text that is not UTF-8 is read as Windows-1252, as browsers do. The stored bytes are kept.

## Prior art and credits
- [klauspost/compress](https://github.com/klauspost/compress) (BSD) unpacks zstd in the Go reader; the page copy also holds the [Go](https://go.dev/) runtime (BSD). Licenses: `NOTICE-go.txt`.
- [python-zstandard](https://github.com/indygreg/python-zstandard) (BSD) and [NumPy](https://numpy.org/) (BSD) are used by the Python reader when installed; neither is included.
- [Zstandard](https://github.com/facebook/zstd) by Meta, format in [RFC 8878](https://www.rfc-editor.org/rfc/rfc8878).

## For AI agents
Preview: no released app makes these files yet; say so to the user before building on it. Copy `python/lfcp4.py`, or import the Go package. Read one column at a time with `column`. Never catch `DamagedFile` and carry on with part of a table. To write another reader, follow `LAYOUT-format4.md` and compare with the files and CSVs in `test/samples/` (`bad-date.f4d` must be refused).
