# lfc-pack

**Version 2.0.7 · API 2**

**Tested in:** All lfc-pack checks and 35 map checks; identical file bytes in Firefox 158, ungoogled Chromium 156 and WebKitGTK 2.54.5

Part of [JS-modules](../../README.md). MIT License, Copyright (c) 2026 LFC Foundry. Contains zstd 1.6.0 (BSD-3-Clause, Meta Platforms), see [NOTICE-zstd.txt](NOTICE-zstd.txt).

## What it is and how it works

LFC-pack is a compact file format for rows of JSON (logs, events, API exports), with a one-file library that writes and reads it. Files end in `.json.lfc`.

- Rows are cut into blocks of about 13 MB, and each field becomes its own typed column.
- Repeated text is stored once, numbers are stored as numbers, and each column is compressed with zstd.
- A footer lists every block and its value ranges, so a reader opens only the blocks and columns it needs.

Reading gives back what `JSON.parse` would, or the exact original bytes with `exact: true`. Readers in Python and Go open the same files.

Tables saved from columns use **format 3** (since 2.0.0). Format 2 is retired: 2.0.0 neither writes nor opens it. Opening a format 2 file gives one plain error that names **lfc-pack 1.8.9**, the last version that opens format 2; open the file there and save it again to get a format 3 file. The Python and Go readers do the same. Format 1 (JSON rows, `pack`, `packBlock`, `packStream`, `open`, `unpackColumns`) is unchanged and still read and written.

What format 3 adds over format 2: a damage check on every stored piece; per-column feature lists, so a reader skips and names a column it cannot read instead of failing; the first 64 rows kept as a small part, so a first page shows at once; jump points in big number columns and a row view built after opening, so scattered reads are fast; dates kept as dates; and the Save option `quickOpen: true` (bigger files that can be read the moment they open). The parts are described in [FORMAT3-PARTS.md](FORMAT3-PARTS.md).

From 1.0.0 to 1.8.9 tables used **format 2**. A table saved from columns (`packColumnsParallel`, or the new `LfcPack.tables`) is stored in it. It has these properties:
- **Metadata first.** Every file and stream starts with its metadata: exact column types, nulls, min and max, distinct counts, sort flags and the app's own state. A reader knows the table from the first bytes.
- **Smaller.** Text is stored as one sorted word list plus small codes. A column that follows another column (a city that follows a zip code) is stored as a lookup table plus the few rows that break the rule.
- **Editable while packed.** Changed cells save as small patches.
- **Streamable.** A stream can be written and read page by page as it arrives.

JSON rows (nested values, exact copies) and the extras (`geo`, `views`, `graph`, `sortBy`, chart bins) still use format 1 in 1.0.0; 1.1 moves them to format 2. One `lfc-pack.js` reads both formats.

## Why it exists

JSON repeats every key on every row and stores numbers as text, and getting one field means parsing the whole file. gzip shrinks it but still needs a full parse; Parquet wants a fixed schema and a large reader. LFC-pack keeps JSON's flexibility and aims to be smaller than Parquet and at least as fast to read as `JSON.parse`.

**Where it helps**

- Large datasets inside offline single-file apps.
- Logs and events where you read only a time range or a few fields.
- App state with several tables, saved as one file.

**Not for:** data already in a Parquet pipeline, or small files where JSON with gzip is simpler. The format is not frozen until a formal release.

## What changed in 1.0.0 (API 1)
- `packColumnsParallel(cols)` now writes format 2. lfc-pack 0.x cannot open these files: it refuses them with a clear message. The Python and Go readers read them since 1.0.1 (see below). Pass `{ format: 1 }`, or any format 1 option (`sortBy`, `keepOrder`, `scramble`, `geo`, `views`, `graph`, `summary`, `pyramids`, `base`), to keep writing format 1.
- A list that mixes numbers with text, or holds `true`/`false`, objects or lists, also saves as format 1 since 2.0.4, so every value comes back as it was. Before that such a column was changed without a word: numbers became text, and text in a column that started with a number became empty or 0. With `app` or `parts` the file has to be a table: numbers and `true`/`false` in a mixed column are then saved as text, and an object or list is refused.
- Columns given as text bytes, dictionary ids or timestamp holders still save as format 1. Other typed number arrays, such as `Int32Array`, save as format 2 numbers. Bad inputs are rejected as before.
- `unpackColumns`, `unpackColumnsParallel` and `unpackRows` read both formats. A format 2 table comes back as one block holding every row.
- `open`, `unpack`, `summary`, `pyramids`, `geo`, `views`, `aggregate` and the other format 1 readers refuse a format 2 file with a plain message. Use `LfcPack.tables` for those files instead.
- Since 1.2.2 the format 2 code gets ready on its first use (a plain read compiles its WebAssembly at once, about 1 ms per 100 KB); `init()` no longer spends 10 to 20 ms on it in workers that only use format 1.
- `lfc-pack.js` is larger: 1.86 MB, against 1.00 MB for 0.27.2. It now carries memory-compression, which format 2 uses for number columns.
- Folded in from 0.27.3 (never released): if the optional M number encoding fails on a column, the save keeps the layout it already had instead of throwing.

## Tables (format 3 since 2.0.0; format 2 in 1.0.0 to 1.8.9)
Call `await LfcPack.init()` first. With several workers of your own, call `LfcPack.modules()` on the page once and post the result to each worker, which calls `LfcPack.init({ modules })`: the workers then share the page's compiled WebAssembly instead of each compiling its own (since 1.8.0; much faster first packs in WebKitGTK). Then, once per page at startup and in one worker (not on the page thread), `await LfcPack.warmShared()` packs a small made-up table so that shared WebAssembly is also warmed up for every worker (since 1.8.2; about 50 ms once; Chromium and WebKitGTK share it, Firefox needs no warm-up). Call it at page load, not just before a save. All of these take and return plain `Uint8Array` files.

- **Save:** `await LfcPack.tables.packParallel(cols, { plan, app })` saves `{ name: Float64Array | Array }` on helper threads. Numbers use NaN for empty; text uses null. A column is numbers or text: in a list that mixes them (or holds `true`/`false`) every value is saved as text, and an object or list is refused (since 2.0.4).
  - Keep one `plan` object per table between saves, so re-saves only check the column links found before.
  - `app` is any JSON (view, sort, column widths). It is stored in the start head.
  - `{ pairs: true }` also searches two-column links. It is slower, so run it as an idle repack: SBA awards drop from 0.72 to 0.66 of Parquet's size.
  - `{ quickOpen: true }` (2.0) stores columns unlinked, in layouts where any row is read on its own, for files whose scattered rows are read the moment they open. Text is squeezed value by value. Files are 1.8 to 4 times bigger on the test tables. Repack with `{ pairs: true }` to get the small file back. Its Save works in short turns, so do not change the columns until it is done.
  - Since 1.2.4 that idle repack also compresses at Zstandard level 9 (a normal Save keeps level 3): files 3 to 9% smaller on six tables, the repack 1.3 to 1.7 times longer, reads unchanged.
  - Since 1.2.0 a column that follows another one (the same value for every row of a group) stays linked when a few cells break the rule, even when such a cell is the first row of its group (before, 100 edited cells in 400,000 rows could make a file 43% bigger), and of two columns that could each follow the other, the one that saves more is linked.
  - Since 1.1.0 the same idle repack also looks for row templates: a text column built from other text columns plus fixed text (such as a link holding an id) is stored as a few patterns and one small code per row. SBA awards files are 33% smaller; two tables it was never tuned on are 18% and 30% smaller (0.64 and 0.52 of Parquet's size). Reads take about the same time. `{ templates: true }` searches in every Save (10 to 38% slower Save), `{ templates: false }` turns it off. Files with templates need 1.1.0 or later.
  - `LfcPack.tables.pack(cols, opts)` does the same on the calling thread.
  - Text as bytes (since 1.5.0): a text column can also be `{ bytes, start, end }` (UTF-8 bytes plus one start and one end offset per value, as `packBlock` takes it), so a caller that holds text as bytes makes no JS strings. A value with `start === end` is empty text. The file is the same bytes as the same text given as strings. Bytes that are not UTF-8, a value that starts inside a character and offsets outside the bytes are refused.
  - Warm start (since 1.5.0): `await LfcPack.tables.warm()` starts the Save helpers and runs one small made-up Save through them, so the next `packParallel` skips the helpers' start-up. Call it once when the page is idle (after an import, say); the helpers stay until `tables.closePool()`. When lfc-pack is loaded inside a worker (`importScripts`), `packParallel` packs on that worker's own thread unless `warm()` has started helpers there.
  - Since 1.5.1 a Save never waits for `warm()`: the made-up jobs still queued are dropped and the runs left are skipped, helpers get work only once they have started, and inside a worker the calling thread packs columns itself while no helper has started yet. E-commerce Save 0.3 s after `warm()` was called, inside a worker, median ms, 1.5.0 / 1.5.1: Chromium 182 / 127, Firefox 126 / 92, WebKitGTK 481 / 416 (WebKitGTK packing on one thread with no `warm()` at all: 274). Saves on a page are unchanged.
  - Dates as timestamp holders (since 1.5.1): `{ kind: 'ts', unit, values, fmt }`, as `packBlock` takes them, in `tables.pack` / `tables.packParallel`, written as the text they stand for (NaN = empty), the same file bytes as that text given as strings.
  - Since 1.5.2 the word list of a text column is sorted 8 bytes at a time (in wasm) instead of by a merge sort: 66,596 SEC labels 32 to 12 ms, same order and same file bytes. SEC presentation table Save, fast gate v2: Chromium -13.8%, Firefox -11.0%, WebKitGTK -11.5%; other tables within noise.
  - Since 1.5.3 the link search compares text columns by the word codes the helpers already made, not by the text itself (as text given as bytes already was): SBA Save 11% and e-commerce 6% faster in WebKitGTK, same file bytes.
  - Since 1.5.4 a Save hands each job at once to the ready helper with the least work, even a busy one; before, a helper that finished early waited until the page thread was free to give it more. Quick-to-hand-over jobs go first (mostly distinct text, numbers), repeating text last. Fast gate v2 vs 1.5.3, Chromium / Firefox / WebKitGTK: e-commerce -20.5 / -20.7 / -20.2%, SBA -15.4 / -10.2 / -15.6%, SEC numbers -13.0 / +3.3 / -19.4%, SEC presentation -0.2 / -4.9 / -7.0%. Same file bytes.
  - Since 1.5.5 more of the work on big text columns runs in wasm: front-coding of the word list, the word sort's small runs, and the ASCII check. Taxi (1.5 million rows, two date-time columns of about 830,000 distinct values each) Save 16-19% faster in all 3 browsers; SEC presentation 12-15% faster. Same file bytes.
  - Since 1.6.0 a text column whose values are all one date-time form (YYYY-MM-DD, T or a space, HH:MM:SS, then no fraction, 3 or 6 digits; years 1970 on; format 3 also takes a Z at the end and years 1 to 1969) and mostly different (more than 40% of its first 4,096 values) is stored as numbers and read back as the same text: taxi Save about 30% faster in all 3 test browsers and its file 22% smaller. Reading those columns makes one string per distinct value; a whole-table read of taxi is 7-20% slower in Chromium and WebKitGTK and faster in Firefox. Such files say format 2.2: older copies of lfc-pack refuse them with a message to update. Dates given as timestamp holders ({ kind: 'ts', ... }) that meet the same rule are saved straight from their numbers (their text is made only if the link search needs it): taxi Save 1.66-1.96 s down to 0.68-0.87 s, the same file as their text given as strings.
  - Since 1.5.6 number columns share their null mask, values and finished pages between the trial encodings and the final one, instead of redoing them: taxi Save another 4-7% faster. Same file bytes.
- **Open and read:**
  - `open(file)` reads only the index.
  - `read(file, name, h)` reads one column.
  - `readAll(file, h)` reads every column.
  - `readRows(file, name, from, to)` reads a range of rows. Since 1.8.5 it keeps what it unpacked for each file (up to 64 MB per file, the last 4 files), so reading values one at a time is many times quicker. `LfcPack.clearCache()` frees it.
  - `sortKeys(file, name)` gives integer sort keys for a text column whose codes follow sort order.
- **Metadata from the first bytes:** `head(bytes)` works on the first bytes of any file or stream, edited or not, and `head(bytes).headBytes` says how many bytes it needs. It returns, for each column:
  - the exact type: whole number with bit width, decimal with scale, double, date kept as text with its format, text, or label;
  - nulls, distinct count, longest value, min and max, the sorted flag, whether codes follow sort order, the top word counts and link sources.

  It also returns `app` and `parts`.
- **Edit while packed:**
  - Start with `ed = LfcPack.tables.edit(file)`.
  - Change and read cells with `ed.set(name, row, value)`, `ed.get(name, row)` and `ed.column(name)`.
  - `ed.save()` rewrites the metadata in place and appends patches. Only bytes 0 to `ed.head()` and from `ed.kept()` to the end change, so a store can write just those.
  - When `ed.needsRepack()` is true, call `ed.save({ compact: true })` when idle.
  - Cell edits only. Inserting or deleting rows is a full save.
- **Streams:**
  - Write: `w = LfcPack.tables.writer({ columns: [{ name, kind: 'num' | 'text', type, scale, bits, format }], app })`. `w.push(cols)` returns full page groups (65,536 rows each) as they fill, and `w.finish()` returns the rest. `w.finalHead()` gives the start head again with the whole stream's facts, for a writer that can rewrite its first bytes.
  - Read as bytes arrive: `LfcPack.tables.reader(onGroup).feed(bytes)` calls `onGroup(cols, rowStart, facts)` once per page group.
  - Read a whole stream file: `readStream(file)`. `isStream(file)` tells the two kinds apart.
- **Several tables, documents and files in one file:** `packFile({ tables, docs, blobs }, opts)` writes them, and `openFile(file)` reads them back.
- `isTableFile(bytes)` is true for any format 2 or format 3 file (a format 2 file is then refused when opened).
- The Save option `oldestReader` takes `'2.0'` (the default). `'1.x'` used to write format 2 and now throws the plain retired message.

On four tables it was never tuned on (below), format 2 files are 0.61 to 0.68 of the Parquet zstd 3 size; format 1 files are 0.93 to 0.96. All 48 speed measures (4 tables; save, open, read one column, read every column; 3 browsers) are faster than or even with 0.27 (details under "How it compares").

## Use

```html
<script src="lfc-pack.js"></script>
<script>
  // Load the wasm once (init({ readOnly: true }) if you only read).
  LfcPack.init().then(function () {
    // string, Uint8Array or Buffer in; the .json.lfc bytes (Uint8Array) out
    var file = LfcPack.pack(ndjsonText);
    // array of row objects, same values as JSON.parse of each line
    var rows = LfcPack.unpack(file);
    // { rows, blocks, size, major, minor }
    var meta = LfcPack.info(file);
  });
</script>
```

Options for `pack(input, options)`:

| Option | Meaning |
|---|---|
| `exact: true` | the byte-exact switch: `unpackText(file)` returns the input bytes unchanged (spacing, key order, escapes, `1.0` spelled as written, CRLF, blank lines, invalid UTF-8). Costs size: rows whose text is not the canonical form keep their original line. Default is value-exact (same values, keys in first-seen order). |
| `level: 19` | the archive setting: slower to write (about 15x), about 12% smaller. Default is 2 for flat blocks since 0.10.24 (level 3 writes the old bytes). Logs are about 0.4% larger at 2 and save in 0.86 to 0.90 of the time. Where it loses: big plain-text columns of mostly different values compress 12 to 21% worse at level 2, so a 7.2 million row table with such a note column came out 10.3% bigger (9,145,467 against 8,292,231 bytes); pass `level: 3` for tables like that. 3 for raw blocks and the footer. |
| `block: 'nested' \| 'flat'` | force one layout. Default: each block is written as nested columns and, when it could win, as flat columns too, and the smaller one is kept. |
| `check: 'crc32'` | since 0.10.22 files carry the faster XXH64 checks by default (a whole-block check and one per column, so reading one column checks only that column's bytes; about 85 bytes more per block); `check: 'crc32'` writes the older table. The crc32 is written either way, so older readers, the Python and Go readers read both kinds unchanged. |
| `blockBytes` | block size, default 13 MB (faster parallel pack than 21 MB, same size). |
| `evenBlocks: true` | for column tables saved as format 1 (`packColumnsParallel` with `format: 1`, `packRowsParallel`): cut the rows into equal blocks instead of full blocks plus a small, poorly packed last one. Files change only when it is set (since 1.8.1). |
| `numberTrial` | `false` leaves out the number format try (M) for this call: faster packing of number columns, bigger files (number columns about the size 0.14.10 wrote). Default `true`. For an app's own short-lived copies; files for people to keep should keep the default (since 1.4.0). Works in `pack`, `packRows`, `packBlock` (columns, typed arrays and text) and `packStream`. |
| `tier` | `'save'` (use it with `numberTrial: false`) packs number columns faster: each column picks its layout from 4 small samples and writes only that one (close calls still try every layout). About 18-22% faster Save of taxi pieces in Chromium, Firefox and WebKitGTK; files about 0.3% bigger. Every reader reads the files. Leave it out for files that people keep, or repack them when idle (since 1.8.0). |
| `tier: 'quick'` | the quickest Save: skips the layout tries and writes fixed layouts (text as a word list plus small codes, numbers in their smallest whole-number or byte form, light zstd). Files stay readable by every lfc-pack reader; they are a little bigger than `tier: 'save'` on some tables (e-commerce +4%) and smaller on others. Repack when idle for the smallest files (since 1.8.3). |
| `share: true` | shared string and shape tables for nested blocks: a string or row shape seen again in a later block is kept once in the footer. Smaller files with small blocks (100,000 GeoJSON points: -17% at 32 KB blocks, -12% at 256 KB); about the same at the default block size (a few hundred bytes either way). `packParallel` packs on one thread with it. Off by default. |
| `paths: false` | switch off per-path strings for nested blocks (on by default): each string path (`.properties.name`, `.items[].sku`) keeps its own dictionary run and repeat numbers, which are small and compress well. 100,000 GeoJSON points -11% at the default block size, -14% at 256 KB blocks; 100,000 orders -6% and -5%. Each block keeps whichever layout is smaller. With `share: true` too (stacked): 256 KB blocks GeoJSON -22%, orders -4%. Pack and read speed within noise of the old layout in Chromium, Firefox and WebKit. |
| `paths: 'auto'` | same as the default since 0.4.6 (kept so older code still works). Each big nested block keeps per-path strings unless the string text they would store twice is more than 11% of the block's text; then it uses the plain layout. This helps records with many paths that each hold few strings, like FHIR: 48 MB of real FHIR is 6% smaller, and all 260 MB is 12% smaller and reads 13 to 22% faster. There is no trial or sample, so pack and packParallel write the same bytes. |
| `access: 'random'` | the read-friendly preset: 256 KB blocks plus `share: true` (options given next to it win; per-path strings are on as everywhere). Reading 100 rows with `unpackRows` decodes one small block (20 to 60 times faster in tests); files 4 to 10% larger than at the default block size (GeoJSON and orders +10%, three flat test sets +4 to +5%). `'whole'` (default) changes nothing. |
| `templates: false` | switch the automatic log templates off. |
| `templates: true` | try the log-template layout on every long text column (it is not tried on every column by default). Since 0.10.32 the template layout is built in WebAssembly: a save with it takes 0.52 (Chromium 156), 0.57 (Firefox 158) and 0.60 (WebKitGTK 2.52.6) of the 0.10.31 time, with the same file bytes. |
| `fast: false` (fast is the default since 0.12.0, and applies to text and dictionary columns given as bytes since 0.12.1; `fast: true` still works, it was added in 0.10.34) | opt out of the quicker text-heavy save: without it, text columns are compressed at zstd level 3 and every text column gets the dictionary count, so files can be a little smaller on logs (+0.2% with fast) and larger on Workbench-style rows (0.60 with fast). With fast, text columns are compressed at zstd level 1, and a text column of 4,096 or more values that is nearly all different skips the dictionary count. Same page, new default against 0.11.2, Workbench-style 600k rows: 0.82 / 0.77 / 0.99 of the save time in Chromium 156 / WebKitGTK 2.52.6 / Firefox 158; logs 0.95 to 1.00 |

Reading:

```js
// only these keys (flat blocks never decode the others)
LfcPack.unpack(file, { keys: ['ts', 'status'] });
// rows whose number is in range; blocks outside it are not opened
LfcPack.unpack(file, { range: { key: 'ts', min: 1760000000, max: 1760003600 } });
// rows where one key equals a value (strict ===; a missing key never matches null); same rows and key order as unpack(file).filter(...), without building the other rows
LfcPack.unpack(file, { equals: { key: 'level', value: 'ERROR' } });
// anyOf (since 0.10.2): several values in one pass, rows in file order, a missing key never matches; one pass over the file instead of one call per value
LfcPack.unpack(file, { equals: { key: 'level', anyOf: ['WARN', 'ERROR', 'FATAL'] } });
// row numbers instead of rows (since 0.10.19): a Uint32Array of the positions, in file order, of the rows the same equals / anyOf / range query returns, and no row objects made (keys, rows and cache have no effect; with table, numbers within that table's rows)
LfcPack.unpack(file, { equals: { key: 'level', value: 'ERROR' }, positions: true });
// asking again and again on the same file bytes: cache: true keeps what the first query decoded (up to LfcPack.cacheLimit(), 64 MB by default, least recently used blocks go first)
LfcPack.unpack(file, { equals: { key: 'level', value: 'WARN' }, cache: true });
LfcPack.clearCache();   // drop everything the cache holds (LfcPack.cacheBytes() says how much)
// since 0.10.6 and 0.10.7, reads of tables with 20 or more keys where some rows lack keys build rows one at a time in Chrome and Edge only (whole tables, filtered, range and row-window reads); Chrome 157 laptop: whole tables 0.20 to 0.82 and filtered reads 0.44 to 0.93 of the 0.10.4 / 0.10.6 time; Firefox and Safari run the same code as before
// opt-in lazy rows (see "Lazy rows" below): values are read when a key is first used
LfcPack.unpack(file, { rows: 'lazy' });      // columns decoded at unpack, rows made cheaply
LfcPack.unpack(file, { rows: 'lazycols' });  // a column is decoded only when some row reads its key
// Uint8Array of NDJSON text (exact if packed with exact: true)
LfcPack.unpackText(file);
// opt-in: same file bytes as pack(), blocks packed by helper Web Workers
// (default: one per real core, core-plan rule, at most 8); exact mode and small inputs stay on one thread
LfcPack.packParallel(bytes, { workers: 4 }).then(function (file) { /* ... */ });
// helper Web Workers do the byte work; rows are built on the calling thread;
// without workers you get 2 (at 105 MB more helpers did not help in Chromium
// and slowed Firefox)
LfcPack.pool({ workers: 3 }).then(function (pool) {
  // same options as unpack
  return pool.unpack(file).then(function (rows) { pool.close(); return rows; });
});
// memory limits (0.9.0): { stable: true } promises you will not change the bytes until the read settles, so a block is copied only when a
// helper takes it; LfcPack.pool({ maxInflightBytes }) caps the block bytes handed to helpers at once (a bigger block still runs, alone);
// { signal } (an AbortSignal) cancels a read; pool.stats() reports queued, in-flight and copied bytes
```

Row objects in, row objects out (no NDJSON text), and whole documents made of several tables plus plain values (a map with nodes, links, states and view settings):

```js
// array of objects -> file bytes (since 0.10.4, number-heavy tables of 100,000 rows save in 0.45 to 0.72 of the 0.10.3 time in Chromium 156 and Firefox 158; same bytes)
var bytes = LfcPack.packRows([{ id: 1, name: 'a' }, { id: 2 }]);
// the same rows back
var rows = LfcPack.unpack(bytes);
// arrays become tables, other values are kept as they are
var file = LfcPack.packTables({ nodes: nodes, links: links, states: states, view: { zoom: 2.5 }, title: 'My map' });
// { nodes, links, states, view, title }, value-exact
// (JSON values only: -0 becomes 0, undefined and NaN are lost, as with JSON.stringify)
var map = LfcPack.unpackTables(file);
// same options as unpack, per table
LfcPack.unpackTables(file, { keys: ['id'] });
```

Works under a page policy of `script-src 'wasm-unsafe-eval'` and `worker-src blob:` only: no `eval`, no `new Function`, no remote scripts (the helper workers start from a blob made of this file).

Saving big row arrays (since 0.10.8): `LfcPack.packRowsParallel(rows, opts)` returns a promise of the same bytes `packRows` writes. Rows are still read on the calling thread; number columns of 8,192 values or more are encoded and compressed in helper workers (at most 4, closed 3 seconds after the last call). Under about 52 MB of row text it just calls `packRows`. The first call in a page saves on the calling thread and starts the helpers afterward (or call `warmPack()` first), so later saves are the fast ones: 0.54 (Chromium 156), 0.58 (Firefox 158) and 0.64 (WebKitGTK 2.52.6) of the `packRows` time on 300,000 rows of number-heavy data, cloud runs (first call 0.84 to 1.04). Since 0.10.10 it hands control back to the page after each block: the longest main-thread pause on 300,000 rows fell from 210 / 214 / 178 ms to 53 / 29 / 27 ms (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6), at a cost of 0.99 to 1.02 of the 0.10.9 time on later saves and 1.04 to 1.08 on the first call. Same file format, same bytes.

Packing a file without reading it first (since 0.10.9): `LfcPack.packParallel(file)` takes a `File` or `Blob` as well as bytes. The calling thread only reads small windows to find where blocks end; each helper reads its own byte range. Same bytes as packing the bytes, and faster (0.83 to 0.95 of the time in Firefox 158, 0.87 to 0.92 in WebKitGTK 2.52.6, cloud runs), and the page never holds the whole file twice (about 30 to 110 MB less peak memory on a 121 MB file, and a much shorter pause on the main thread). The `exact`, `share` and `balance` options read the whole file as before.

Skipping blocks in equality reads (since 0.10.11): files written with the random-access preset (blocks of 1 MB or less, two or more blocks) also keep a small Bloom filter for each text column of each block, in their own compressed area after the blocks (about 0.4% more bytes). `unpack(file, { equals: { key, value } })` (or `anyOf`) then skips every block whose filter shows the value is not there; a value that is not in the file at all comes back in about a quarter of the time (a weighted figure over the cloud test browsers, Chromium 156, Firefox 158 and WebKitGTK 2.52.6). Saves with the default settings are unchanged. Older readers ignore the area and read the file as before. Files written by `packStream` carry no filters yet.

Saving columns you already have (since 0.10.12): `LfcPack.packColumnsParallel({ id: ids, price: prices, name: names }, opts)` returns a promise of the file for the rows `{ id: ids[i], price: prices[i], name: names[i] }`, without building row objects. Each value is a plain array or a number typed array (`Float64Array`, `Int32Array`, ...; not BigInt), all the same length; a wrong type or unequal lengths reject the call. It uses the same helpers, first-call rule and gates as `packRowsParallel`, and later saves of number-heavy tables take 0.66 (Chromium 156), 0.42 (Firefox 158) and 0.74 (WebKitGTK 2.52.6) of the `packRowsParallel` time on 300,000 taxi-like rows, 0.71 to 0.73 for sensor rows in Chromium and Firefox, and 0.90 to 0.96 for logs (cloud runs). Number tables give the same bytes as `packRows`; on tables that `packRows` sends down the text path (many string columns) the file can differ by a few hundredths of a percent, and it reads back exactly.

When helpers cannot start (since 2.0.1): Chromium gives one tab 124 WebAssembly memories, shared by the page and all its helpers (measured in ungoogled Chromium 156; 200 per helper in Firefox 158 and 3,000 in WebKitGTK 2.54.5 gave no trouble). One lfc-pack helper uses 6 to 8. A helper that finds no room, or whose script stops, now hands its work to the helpers that did start, or to the calling thread, with the same bytes and answers; before 2.0.1 the call could wait forever. The default stays at most 8 helpers. If your page starts many WebAssembly helpers of its own in Chromium, pass a smaller `workers`.

Reading a whole table as columns (since 0.10.15): `await LfcPack.unpackColumnsParallel(bytes, { keys, workers })` resolves to `{ key: array }` with no row objects: blocks are decoded in helper workers and each key's pieces are joined on the calling thread. Number columns of one kind come back as typed arrays of that kind (mixed kinds as `Float64Array`), everything else as plain arrays, and a key some rows lack gives `undefined` at those rows. It works on flat-row files (not nested blocks), and the result can go straight to `packColumnsParallel`. The first call reads on the calling thread and starts the helpers afterward (they close after 10 seconds idle); one-block files never use helpers. Later reads took 0.30 (Chromium 156), 0.37 (Firefox 158) and 0.41 (WebKitGTK 2.52.6) of the `unpackRows` time on 300,000 taxi-like rows, and 0.66 to 0.73 on logs (cloud runs); on an owner laptop the longest pause on the page fell from 354 to 46 ms. Since 0.10.14, `unpackRows` in Firefox and Safari-family engines builds dense blocks in chunks of 1,024 rows (0.85 to 1.02 of the 0.10.13 time in Firefox 158; Chrome and Edge are unchanged).

Sums and averages without building columns: `LfcPack.aggregate(bytes, { key: 'tip' })` returns `{ sum, count, avg }`, and `LfcPack.aggregate(bytes, { key: 'tip', by: 'zone' })` returns `{ keys, sum, count, avg }` with one entry per group, in first-seen order. Values that are not numbers (null, text, missing) are skipped. Bit-packed number columns are summed in WebAssembly as exact whole numbers and divided once, so the sum is the decimal sum as written, rounded once (a plain loop can differ in the last digits). Repeat calls on the same bytes object check each block once. On 1M taxi-like rows, repeat calls took 1.6 / 3.0 / 6.2 ms in Chromium 156 (sum of fare / sum of tip / average tip per zone) against 4.3 / 5.4 / 9.1 ms for DuckDB-WASM on its own loaded table, and 2 / 2 / 4 against 9 / 11 / 17 ms in WebKitGTK 2.52.6 (cloud runs). Flat-row and small raw files only.

Since 0.10.29 the kernels skip empty values without a branch (B48), presence bits are counted in WebAssembly (B49), and `warm()` runs a few hundred tiny kernel calls in an idle task of its own (B50), so the first `aggregate` after `warm()` runs at full speed. First sum of fare on 1M taxi rows after `warm()`: 4.4 / 4 / 5 ms in Chromium 156 / Firefox 158 / WebKitGTK 2.52.6, against 6.3 / 5 / 7 ms for 0.10.28 and 5.7 / 5 / 11 ms for Apache Arrow 21.2.0 IPC (first sum, cloud runs, medians of 5 fresh pages). `init()` is unchanged; the extra warm-up costs about 1-4 ms inside `warm()`.

Block by block (since 0.14.12): `unpackColumnsParallel(bytes, { onBlock })` calls `onBlock(block, index, count)` for each block as soon as it is read (`block` is `{ n, keys, cols, present }` as `unpackColumns` gives; `index` is the block's place, calls come in the order blocks finish), then resolves with the whole table as before: draw a first picture from the first blocks while the rest reads. A callback that throws rejects the read.

Number columns with empty values as typed arrays: `unpackColumns(bytes, { keys, nulls: 'NaN' })` (also `unpackColumnsParallel` and `R.columns(i, ...)`) gives every number column one value per row in a typed array, with NaN where the value is null or the row lacks the key; text and other columns are unchanged. Without it, a number column with any null comes back as a plain list, which V8 reads about 10 times slower.

Filling arrays you keep (since 0.10.33): `unpackColumns(bytes, { keys, nulls: 'NaN', into: { fare: new Float64Array(totalRows) } })` writes that key's number column into your `Float64Array` (block after block, one entry's `cols.fare` is a view of it) instead of making a new 8 MB array on every call, so pass the same arrays again to read the next file. A number column then always comes back as a `Float64Array`, even when it has whole numbers only (the usual result is an `Int32Array`); a key that is not a plain number column, or is missing from some rows, still comes back as a fresh array, so read the result's `cols`. Throws if an array is not a `Float64Array` or is too short. Warm 1,000,000-row read: 0.75 to 0.82 of the time in Chromium 156, 0.82 to 0.87 in Firefox 158; WebKitGTK 2.52.6 is within its timer's noise. Don't use an array while another read is filling it.
Reading a whole table as rows (since 0.10.18): `await LfcPack.unpackRowsParallel(bytes, { workers })` resolves to the same rows as `unpackRows(bytes)`. Helper workers decode the blocks and the calling thread builds each block's rows in order, pausing between blocks, so the longest page pause during a 300,000-row read falls from 186-305 ms to 34-64 ms (Chromium 156, Firefox 158 and WebKitGTK 2.52.6 container runs). The first call reads on this thread and then starts helpers (at most 4, closed after 10 s idle); later reads took 0.78 of `unpackRows` in Chromium 156 and 0.77 to 0.93 in Firefox 158 (taxi-like table). WebKit browsers, other options, one-block files and non-flat files use plain `unpackRows`.

Row numbers instead of rows (since 0.10.19): `LfcPack.unpack(file, { equals: { key, value }, positions: true })` (also `anyOf` and `range`) returns a `Uint32Array` of the numbers of the matching rows, in file order, without building any row object, for callers that keep their own columns. The numbers are the same as the indexes of the rows `unpack(file)` gives, so `unpack(file)[positions[i]]` is the i-th match. Measured on 200,000-row tables in cloud Chromium 156, Firefox 158 and WebKitGTK 2.52.6 (median of 5 fresh pages, 9 runs each): a common or rare value takes 0.10 to 0.28 of the time the row read takes, a range that keeps half the rows 0.14 to 0.31, a value that is not there the same time. Without `positions` nothing changes.

Small tables (since 0.10.20): a table of 32 rows or fewer that is one block is also written as plain text in one raw block (kind `r`, zstd level 3), and whichever is smaller is kept, so tiny files come out about 20 to 50% smaller (taxi rows: 1 row 0.51, 5 rows 0.56, 20 rows 0.82 of the 0.10.19 size; at 100 rows and more nothing changes and the bytes are the same). Rows read back with the same values and the same key order as before. Writing a table under 32 rows takes about 10 to 60 microseconds more; reading a 5-row table is 0.59 to 0.75 of the time. Not used with `exact`, `share`, a set `block` layout or `level`. Also, a one-block file under 100 rows carries no zone maps (they cost 60 to 200 bytes and one block has nothing to skip), so `open().zone(i, key)` returns `null` for those files. `unpackColumns` and `unpackColumnsParallel` read these raw blocks as well.

Metadata: `pack`, `packStream` and `packParallel` take an optional `meta` object (a small JSON-able note about the file, kept in its own footer section that older readers skip). `LfcPack.metadata(bytes)` reads it back without decoding any block; in Python use `lfc_pack.metadata(path)`. See `SECTIONS.md`.

Workers: `LfcPack.packBlock(chunk, opts)` packs one chunk of whole lines on its own (run it in any worker; the result is plain bytes), and `packStream(opts).pushPacked(bytes)` appends those chunks in text order on the main thread. Cut the chunks where `push` would: at the first line end at or after `blockBytes` (the last chunk may be shorter). The file is byte for byte the one `push` gives. `share` and `exact` are not supported here. Two workers took 0.60-0.74x the time of `push` on the main thread for 33 MB (Chromium 155, Firefox 158, WebKitGTK 2.52.6); one worker is slower than `push`. Check: `tests/lfc-pack-packblock-browser.js`.

Blocks given as columns (since 0.10.27): `await LfcPack.packBlock({ id: ids, name: names, note: notes }, opts)` packs one block from columns you already hold and resolves to the same kind of piece for `pushPacked`, with no JSON text and no row objects. A column is an array, a number typed array (a `Float64Array` is read in place), or text as `{ bytes, start, end }`: UTF-8 bytes (a CSV chunk, say) plus one start and one end offset per value, read in place, so no JS string is made (`packColumnsParallel` takes this form too). Text given as bytes is written exactly as the same text given as strings. Building columns from CSV bytes and packing 1,045,512 rows took 0.52 of the time with string columns in Chromium 156, 0.58 in Firefox 158 and 0.32 in WebKitGTK 2.52.6 (cloud, ratio of median times). Every column must have the same length; offsets outside the bytes and text that is not valid UTF-8 are refused.

Dictionary columns (since 0.10.38): a text column you already hold as small numbers goes in as `{ kind: 'dict', labels: { bytes, start, end }, ids }`, where `ids` is a Uint8Array, Uint16Array or Int32Array with one label number per row. The file is the same bytes as packing the same text, the text comes back exactly, and packing skips the work of finding the distinct values (about a quarter of the time for ten low-variety columns of a 21,800-row block in Chromium 156, Firefox 158 and WebKitGTK 2.52.6). Labels the block never uses are fine, so one dictionary can serve several blocks.

Number columns in memory-compression's format (since 0.27.0): every number column of 256 values or more is also tried in the number format of [memory-compression](../memory-compression/README.md) (V3: runs, a dictionary, decimals, multiples or recent values per page of 65,536, then bins with tANS), and kept only when it is smaller, as every layout is. The code is memory-compression's own `src/v3.js`, built into lfc-pack by `build.py`, so both modules write and read the same bytes; the Python reader (`python/lfc_pack.py`) and the Go reader (`go-reader/mcv3.go`) read it too, with the same doubles. Files that use it say format minor 5. Readers before 0.27.0 cannot open them (they stop with an error), and this reader names any column type newer than itself. Files are smaller (see the Parquet table below); reads are even or faster in Chromium and Firefox, and WebKitGTK read the SEC set 12% slower than 0.26.18; saves of tables with many number columns take longer: against 0.26.18, SBA loans saved 11% (Chromium), 6% (Firefox) and 13% (WebKitGTK) slower and online retail 9% slower in WebKitGTK, about the save time of 0.26.17. `aggregate` sums these columns as whole numbers (or whole multiples of a power of ten), so a column of cents still sums exactly.

Timestamp columns (since 0.13.4): a column you hold as epoch numbers goes in as `{ kind: 'ts', unit: 's' | 'ms' | 'us', values: Float64Array, fmt }` and is packed as the same date column the text of those times gives, with no text built or parsed, so the bytes equal packing the text (Chromium 156, 200,000 rows with two timestamp columns: first call 0.52, steady 0.62 to 0.65 of the time with strings). `fmt` is the text form the column stands for, `'YYYY-MM-DD HH:MM:SS.ffffff'` or the same with `T` instead of the space, and without the fraction or with `.fff`; without it the form is T and no fraction for `'s'`, `.fff` for `'ms'` and `.ffffff` for `'us'`. NaN means an empty cell and reads back as `null`; a value before 1970, after year 9999 or with more precision than its form throws an error that names the column. Since 1.8.0 `packBlock` and `packColumnsParallel` also take other layouts, such as `fmt: 'M/D/YYYY H:MM'` or `'DD.MM.YYYY hh:MM:SS A'` (tokens YYYY, M, MM, D, DD, H, HH, h, hh, SS, .fff, .ffffff, A, a; M and MM after an hour token are minutes): those are packed as the text of that layout, the same file as handing over that text.

Reading dates as numbers (since 0.13.6): `unpackColumns(bytes, { dates: 'numbers' })`, `open().columns(i, { dates: 'numbers' })` and `unpackColumnsParallel(bytes, { dates: 'numbers' })` give a date column (the type 0.11.0 added) as a `Float64Array` of epoch values instead of text: milliseconds, or microseconds for the six-digit form. Each block entry carries `dates: { key: { unit: 'ms' | 'us', fmt } }` (the parallel result has the same as a non-enumerable `dates`), which is what the `{ kind: 'ts', unit, values, fmt }` input takes back to write the same column. The default stays text. `unpackColumnsParallel` with this option reads on the calling thread; a raw or nested block keeps its dates as text.

Reading text as bytes (since 0.14.0): `unpackColumns(bytes, { text: 'bytes' })` and `open().columns(i, { text: 'bytes' })` give a text column as `{ bytes, start, end }` (a `Uint8Array` with `Int32Array` offsets: value `k` is `bytes.subarray(start[k], end[k])`, UTF-8) and a low-variety column as `{ labels: { bytes, start, end }, ids }` (an `Int32Array` of label numbers) instead of arrays of strings. Date columns (since 0.14.2) come back the same way, fixed width, with the text the string read gives. Decode only the cells you show with `new TextDecoder().decode(...)`. The default stays strings. `unpackColumnsParallel` throws on this option; it combines with `dates: 'numbers'`. On a 200,293-row taxi Save file the read takes about 15 to 18% less time in Node (22 to 27% with dates as numbers).

Column summaries and chart bins (since 0.15.0): `packColumnsParallel` also writes two optional footer sections that older readers skip, both read without decoding any block. `LfcPack.summary(bytes)` (or `R.summary()` after `open`) gives one entry per column: `type` (`num`, `date`, `text`, `other`), `nulls`, `min`, `max` (dates in epoch milliseconds), `sorted` (`'asc'`, `'desc'` or null), a quantile grid `q` of 257 values at the fractions 0, 1/256, ..., 1 (exact when the column is ordered, holds whole numbers close together, or has at most 65,536 values; otherwise read from 65,536 sampled values and marked `qSample`; worst rank error 0.44% on a 400,000-row test), or, for 257 different values or fewer (since 0.26.6 also up to 4,096 when each value repeats 16 times or more on average), those values with their counts (`qExact`, `qn`), and for text the length range, the distinct count and the 16 most common labels while there are at most 64. `LfcPack.pyramids(bytes)` (or `R.pyramids(key)`) gives every number and date column as `{ n, bin, min, max, count, first, last }`: `bin` is rows per bin (about 4,096 bins in all since 0.16.0, 2,048 in 0.15.0), `min` and `max` are `Float64Array`s with NaN for a bin that has no numbers, so a line chart of a million points draws from 4,096 pairs. `LfcPack.pyramids(bytes, { full: true })` (since 0.16.0) also gives each entry `full()`, which reads that one column the first time it is called and returns every value as a `Float64Array` (NaN for empty, dates in epoch milliseconds), for a chart wider than the bins (netflow-plot 2.23.0 calls it only then). Both are made inside the writer's own pass over each block, so a save of a mixed table costs about the same; a save of a table of numbers only costs more (27 to 50% on a 4-core machine). Options: `pyramids: false` (no chart bins), `pyramids: { bins: 512 }`, `quantiles: false` (a 64-bucket `hist` instead of `q`), `summary: false` (neither section). Files grow 0.4 to 2.4%.

Questions answered from the summary (since 0.18.0): the object `summary()` returns also has `S.quantile(key, p)` (the value at share `p`, 0 to 1, of the column's non-missing values), `S.countAbove(key, x)` and `S.countBelow(key, x)` (how many non-missing values are above or below `x`; dates in epoch milliseconds, a `Date` is taken too). They read only the grid, so nothing is decoded: exact for `qExact` entries and for grids read from every value, otherwise within the grid's rank error (worst 0.6% of the values in the tests). Since 0.24.0 each grid also keeps 40 tail points (`qt`, 20 at each end, from 1 in 91 down to 1 in 65,536 of the values), so far percentiles no longer fall in the last even step: on a skewed (lognormal) test column the 99.9th percentile read 542% off before and is now within 5%; older readers ignore `qt` and answer as before. Since 0.26.0 the points in the outer 1 in 91 at each end are read from every value, not the sample, on columns of more than 65,536 rows: on a million-row skewed (lognormal) price column, the count above 50 read 5,912 against exact 5,862 (was 6,497, 11% high) and the 99th percentile 0.4% off (was 2.5%); on the real retail file's prices (541,909 rows), counts above the values at 1 in 500 to 1 in 5,000 from the top went from 3% to 14% off to under 3%. Since 0.26.2 a sampled grid also lists the values many rows share (`qv`: each value holding at least 1 in 2,048 of the sample, with its count of values below and at or below; made exact from every value in the outer 1 in 91), so a count at or near a price, fare or quantity that repeats no longer lands at one point of the grid: the count above the exact 95th percentile went from 8.1% high to 2.9% low on the real taxi fares (1,000,000 rows) and from 7.4% to 0.3% high on the real retail prices; at the 99th percentile taxi totals and retail prices and quantities went from 12% to 21% high to exact. Retail file +1,414 bytes (0.14%); save time unchanged in all three browsers. Older readers ignore `qv`. Since 0.26.4 a grid also keeps 20 points at the shares asked for most (`qx`: the 95th, 96th, 97th, 97.5th, 98th, 98.5th, 99th, 99.25th, 99.5th and 99.75th percentiles and the same from the low end), so those read straight from a point instead of between two: on the real taxi and retail columns they went from up to 2.5% off (taxi tips), 12% (retail prices) and 32% (retail quantity, 1st percentile) to exact, except two points in the sampled middle (taxi total p95 0.6%, retail quantity p95 3.4%, inside the grid's rank error); 31 to 65 bytes more per number column. Older readers ignore `qx`. Since 0.26.5 `S.estimate(key)` says whether a key's answers are estimates (true: a grid read from a sample) or exact (false: every distinct value with its count, or a grid read from every value), and `S.exact(key)` decodes that one column and answers from all of its values with the same `quantile(p)`, `countAbove(x)` and `countBelow(x)` (plus `n`), exact; it is kept, so the column is decoded once (`open().summary().exact(key)` gives a Promise of it). On the real taxi fares (1,000,000 rows) the count above $70, a fare many rows share, reads 13,901 from the grid and 14,453 (the true count) from `exact`, in 35 ms (Chromium 156), 31 ms (Firefox 158) and 34 ms (WebKitGTK 2.52.6) the first time. The file format and the readers are unchanged. They return null for a column with no grid. A million-row number column, 1,000 quantiles plus 1,000 counts with the footer read: 1.8 ms Chromium 156, 2.1 ms Firefox 158, 3 ms WebKitGTK 2.52.6, against 204, 169 and 133 ms to decode the column and sort it. The helpers are not enumerable, so `JSON.stringify(S)` is unchanged.

Sorted saves (since 0.16.0, off by default): `packColumnsParallel(cols, { sortBy: 'fare' })` (or `['fare', 'desc']`; also `packRows` and `packRowsParallel`) stably sorts the rows by that column before blocks are cut, so a range read on it skips almost every block: `unpack(file, { keys, range: { key: 'fare', min: 50, max: 50.5 } })` on 1,000,000 rows took 4.5 instead of 37 ms (Chromium 156), 3.5 instead of 22 ms (Firefox 158) and 7 instead of 51 ms (WebKitGTK 2.52.6). Empty values go last in both directions; numbers, dates and timestamps sort by value, text given as bytes or as a dictionary by its UTF-8 bytes, JavaScript strings by UTF-16 code units, and a column of mixed kinds as false < true < numbers < text. Section 20 then says `sortedBy`. The cost is in the save: other columns lose their order, so they pack slower and bigger (a 6-column test: 1.6 to 2.5 times the time of an unsorted save, +25% size, about the same as saving rows the app sorted itself plus the sort). Not with `exact` or a delta save. `keepOrder: true` adds a number column `$row` (each row's position before the sort; +15% size on that test); section 20 says `rowIndex: '$row'`, every read leaves `$row` out unless asked for by name (`keys: ['$row']`), and `unpack` or `unpackRows` with `{ original: true }` gives the rows back in the order they were saved in. `open()` readers show `$row`.

Scrambled saves (since 0.19.0, off by default): `packColumnsParallel(cols, { scramble: true })` (or a seed, a whole number; also `packRows` and `packRowsParallel`) saves the rows in a seeded random order, so every block is a fair sample of the whole table. `R.progressive(keys, onStep, { by })` after `open` reads the blocks in order and after each calls `onStep` with running numbers: `cols[key]` is `{ n, sum, mean, min, max, estSum }` over the non-missing values read so far (`estSum` scales the sum up to the whole file), and with `by` a `groups` Map gives the same per label with `rows` and `estRows`. Returning false stops. On a scrambled file the first block already gives fair estimates; on any other file the numbers are only totals of what was read. No row-position column is stored: `unpack` and `unpackRows` with `{ original: true }` rebuild the given order from the seed. Section 20 says `scrambled: { seed }`. Not with `sortBy`, `keepOrder`, `exact` or a delta save. Measured on 1,000,000 rows of six columns (taxi-like), median of 5, 4-core cloud machine: the first block (one sixth of the rows) took 11.9 ms in Chromium 156, 18.4 ms in Firefox 158 and 9 ms in WebKitGTK 2.52.6, against 63, 100 and 45 ms for all blocks, and its mean was 0.1% off the exact one, with the worst mean of a group holding at least 1% of the rows 1.4% off. The cost is in the save: 1.3 to 1.5 times the time of a plain save. The size stays the same unless a column follows the row order: on that table the file grew from 4.1 to 6.6 MB because of a 0, 1, 2, ... id column, and without it the size was unchanged.

Map saves (since 0.20.0, off by default): `packColumnsParallel(cols, { geo: { x: 'lon', y: 'lat' } })` (optionally `bounds: [x0, y0, x1, y1]`; points outside clamp to the edge) gives every row a 32-bit Hilbert key from its two coordinates, sorts the rows by it so nearby points share blocks, and adds footer section 24 with the bounds, a 256 x 256 grid of row counts and each block's key range (since 0.23.0 the key is not stored as a column; files from 0.20.0 to 0.22.0 keep it as the hidden column `$hilbert`, and both read the same way). `R.bbox(x0, y0, x1, y1, { keys })` after `open` gives the rows inside the box (edges included), reading only the blocks whose key range meets the box; `rows.blocksRead` says how many. `LfcPack.geo(bytes)` (or `R.geo()`) gives `{ x, y, bounds, cells, heat }` with `heat` a `Uint32Array` of 65,536 counts, for a heat map with nothing decoded. Blocks default to 1 MB (`blockBytes` changes it). `keepOrder` works with it; not with `sortBy`, `scramble`, `exact` or a delta save. Measured on 1,000,000 clustered points with three more columns, median of 5, 4-core cloud machine: a box holding 10% of the rows read 16 of 100 blocks in 40 ms in Chromium 156, 44.5 ms in Firefox 158 and 34 ms in WebKitGTK 2.52.6, against 125, 96 and 229 ms to read the whole plain file and filter it; a box with 19% of the rows 84, 62 and 44 ms against 118, 95 and 209 ms. The cost is in the save: since 0.23.0 about 2.1 to 2.3 times a plain save (470 against 226 ms in Chromium 156, 393 against 181 ms in Firefox 158, 453 against 195 ms in WebKitGTK 2.52.6; 0.22.0 took 570, 451 and 578 ms), and the file is 0.7% smaller than the plain one (it was 9% bigger before 0.23.0).

Two-way views (since 0.22.0, off by default): `packColumnsParallel(cols, { views: true })` (or a list of pairs, `views: [['zone', 'hour']]`) adds footer section 22: for pairs of label columns (at most 64 different values each, at most 4,096 label pairs; `true` picks up to 8 such columns and 16 pairs), the row count of every pair of labels and, for up to 8 number columns, the count, sum, min and max of their non-missing values there. `LfcPack.view(bytes, 'zone', 'hour')` (or `R.view(a, b)` after `open`) gives `{ a, b, labelsA, labelsB, cells: [{ a, b, count, cols: { fare: { n, sum, min, max, mean } } }] }` with nothing decoded (either order of the two keys), and `LfcPack.views(bytes)` lists the pairs a file can answer. Label columns are text (strings or a dictionary), booleans, whole numbers; missing values are a label of their own (null). Measured on 1,000,000 rows of six columns (6 pairs, 2 number columns), median of 5, 4-core cloud machine: `view()` 1.5 ms in Chromium 156, 2.2 ms in Firefox 158 and 2 ms in WebKitGTK 2.52.6, against 205, 163 and 240 ms to decode the two columns and the number column and group them. The cost is in the save: 1.5 to 2 times a plain save (399 against 204 ms in Chromium, 315 against 182 in Firefox, 317 against 215 in WebKitGTK); the file grew 0.7%.

Graphs stored ready to use (since 0.17.0, off by default): `packColumnsParallel({ src, dst, w }, { graph: { from: 'src', to: 'dst', weight: 'w', directed: true, reverse: false, nodes } })` (column names of the table, or arrays given directly; node numbers are whole numbers from 0) also stores the links as CSR arrays (offsets per node, targets, Float32 weights, optionally the incoming links too) in a raw region after the blocks, named by footer section 23. `LfcPack.graph(bytes)` (or `R.graph()` after `open`, one read of that region) gives `{ nodes, edges, offsets, targets, weights, rOffsets, rTargets, rWeights }` as typed views onto the file bytes, with no parse and no build: 200,000 nodes and 1,000,000 weighted links took 8 to 9 ms with the region checksum checked and under 1 ms with `{ verify: false }`, against 58 to 111 ms to read the link columns and build the same arrays (Chromium 156, Firefox 158, WebKitGTK 2.52.6). An undirected graph stores each link both ways. The region is not compressed (views need the bytes as they are), so that file grew from 5.8 to 14.6 MB; the save took 30 to 70 ms longer. `LfcPack.addGraph(file, g)` adds the section to any file. Older readers skip it.

Packed graphs (since 0.21.0, owner's choice: opt-in, raw stays the default): add `pack: true` to `graph` (or to `addGraph`) and the region holds zstd frames instead of raw arrays: node degrees, gaps between targets inside each node's links (each node's links are then sorted by target, weights alongside), and weights as 16-bit ids into one table when there are at most 65,536 different values, every array split into byte planes first. `graph()` decodes them into new arrays, so the answer is the same shape. On 200,000 nodes and 1,000,000 weighted links (median of 5, 4-core cloud machine) the file went from 14.6 to 9.35 MB with random links and from 14.5 to 8.5 MB with mostly local links (5.8 MB with no graph); `graph()` took 26 to 38 ms instead of 8 to 9 ms (Chromium 156, Firefox 158, WebKitGTK 2.52.6), still 2 to 4 times faster than building the arrays from the link columns, and the save took 48 to 118 ms more than a raw graph save.

Empty number cells (since 0.16.0): a column table whose `Float64Array` holds NaN for an empty cell used to go down the row-object path; it now takes the column path like any other table, 3 to 4 times faster on 1,000,000 rows with 10% empty cells (2.1 to 0.53 s Chromium 156, 2.0 to 0.50 s Firefox 158, 2.0 to 0.61 s WebKitGTK 2.52.6), with the same rows read back.

Arrays you keep, in more reads (since 0.15.0): `unpackColumnsParallel(bytes, { into: { fare: new Float64Array(totalRows) } })` fills your `Float64Array`s for number and date columns as `unpackColumns` does, and `unpackColumns(bytes, { text: 'bytes', into: { title: { bytes, start, end } } })` writes a text column into a holder you keep (a `Uint8Array` big enough for the text and two `Int32Array`s of one entry per row) instead of making new arrays on every read; a holder that is too small is refused with the size it needs.

Text that arrives in pieces (since 0.8.0): `const ps = LfcPack.packParallelStream({ workers: 3 })`, then `ps.push(bytes)` for each piece (a parser's output, a download chunk; you may reuse your buffer right after the call) and `const file = await ps.finish()`. Blocks are cut where `pack` cuts them and go to helper Web Workers at once, so packing runs while the rest of the text is still being read. The file is byte for byte the one `pack` writes. `share` and `exact` are not supported. It pays on big inputs: 99 MB of 5-column rows pushed in 64 KB pieces took 0.65 to 0.82 (Chromium 156), 0.70 to 0.77 (Firefox 158) and 1.09 to 1.20 (WebKitGTK 2.52.6, slower) of the time `pack` takes on the main thread (two runs of 3 paired rounds, 3 workers, 4-core cloud machine, text already in memory, so no overlap with a parser is counted); for 33 MB it was no faster, so use `pack` for small inputs. Check: `tests/lfc-pack-stream-browser.js`.

Reading part of a file: `LfcPack.unpackRows(bytes, { from, count })` decodes only the blocks that hold those rows, `LfcPack.stats(bytes)` reads per-column facts from the footer, and `LfcPack.hash(bytes, kind)` gives `'crc32'` or `'xxh64'`.

Files too big to hold in memory (since 0.5.0): `const R = await LfcPack.open(file)` takes a `File` or `Blob` (or a function `read(offset, length)` with its `size` set, or bytes) and reads only the 16-byte trailer and the footer. Then `await R.rows({ from, count, table })` and `await R.block(i)` fetch just the byte ranges of the blocks they need and give the same rows as `unpackRows`; `R.info`, `R.meta` and `R.blocks` (`{ offset, length, rows, kind, table, first }`) describe the file. Memory is bounded by the footer and one block; since 0.10.3 a block is decoded straight into the WebAssembly output buffer instead of a second JavaScript copy, which cut memory by 32 to 39% at 1 to 4 MB blocks (counted by the module's memory counters, same rows and files; `LFC_WA=0` turns it off in Node). Saves of more than 4 MiB of text start with a 64 KiB first block (since 0.10.2), so a viewer shows its first rows sooner: the first screen of a big file took 6 to 15% of the time in Chromium 156, Firefox 158 and WebKitGTK 2.52.6 (cloud). Files grow 0.04 to 0.26%. Files with raw blocks (byte-exact text that is not plain rows) are still read whole on the first call. Each block is checked against its checksum when it is read. Since 0.5.9 the reader adds two calls for column work:

- `await R.columns(i, { keys })` gives block `i` as typed columns, the same entry `unpackColumns` gives for that block, while fetching only that block. Since 0.10.28 a nested block (auto mode can write one, for example a small first block whose first row has an empty number cell) is read as rows and turned into columns, here and in `unpackColumns`, `unpackColumnsParallel` and `aggregate`, instead of making the whole file refuse column reads.
- `R.readAhead()` (since 0.10.2, opt-in): call it after showing the first rows; when the page is idle it reads and decodes the next block that has not been read, so the next big read does not pay the browser's warm-up. One block per call, one at a time. It returns a promise: `true` when it read a block, `false` for a raw-block file, a file already fully read, or an error (it is only a hint).
- `await R.block(i, { rows, keys })` (since 0.10.26) gives only the rows at those positions inside block `i` (0 is the block's first row, `R.blocks[i].first` is its row number in the file), in the order you list them, and the same objects `R.block(i)` holds there. Each column decodes only those values where it can, so a sorted page that needs a few rows from many blocks no longer builds every row of each block: 2 rows from each block of a 1.2-million-row file took 0.39 of the time in Chromium 156, 0.41 in Firefox 158 and 0.38 in WebKitGTK 2.52.6 (cloud, ratio of median times; 50 rows per block: 0.44 / 0.27 / 0.36). `keys` (optional) reads only those keys. At half a block or more, and for nested or raw blocks, the whole block is read and the rows picked from it. A position outside the block throws a `RangeError`.
- `R.zone(i, key)` gives `{ min, max, count }` of a number column in block `i` from the footer, without decoding anything, or `null`. A filter such as `id >= 7000000` can skip a block whose `max` is lower. `min` and `max` leave empty cells out, but `count` does not: in most files it counts `null` cells too, so `count` equal to the block's rows does not mean every row has a number. Before you keep a whole block because its range fits, read the column with `R.columns(i, { keys, nulls: 'NaN' })` and check for empty cells.

`viewer.html` is a single-file viewer for `.json.lfc` files (open it in a browser and drop a file on it).

Specs: `SPEC.md` (container), `LAYOUT-SPEC.md` (flat and nested block layouts) and `INTEROP.md` (what every reader must agree on, with test vectors in `vectors/`). The Go reader in `go-reader/` is built from them.

Python (needs `pip install zstandard`, or Python 3.14): `python/lfc_pack.py` gives `read(path)`, `read_tables(path)`, `read_text(path)` and `info(path)`, with the same values. Since 1.0.1 it reads format 2 tables and streams too: `read_table(path, columns=None)` gives `{name: list}` (numbers as float, whole-number columns as int, empty cells as None), `table_head(path)` the column facts from the start of the file, `read_parts(path)` the extra tables, documents and files of a `tables.packFile` file; `read`, `read_text`, `info` and `metadata` also take format 2 files. The Go reader (`go-reader/`) adds `lfcp-read head`, `exact` and `parts` for format 2. Both are checked against format 2 files made fresh by `test/v2/vectors.cjs` (`test/pyv2.py`, `go-reader/check_v2.py`). Since 1.2.0 both also read number columns stored as memory-compression 2.x blocks (columns of mostly non-decimal numbers), bit for bit, checked on 19 more test columns that cover every block way.

Python writer: `python/lfc_pack_write.py` has `write(src, dst, level=3, exact=False)`, `pack(ndjson_bytes)`, `pack_rows(list)` and `pack_exact(ndjson_bytes, level, mode)` (mode `"lines"` or `"spelling"`). It writes nested and flat blocks and link-list columns, values exact (numbers are doubles); files open in `lfc-pack.js` and `lfc_pack.py`. No log templates, no helper-worker splitting. A block never ends up larger than plain zstd of its lines.

## Lazy rows (opt-in, since 0.6.0)
`unpack(file, { rows: 'lazy' })` and `{ rows: 'lazycols' }` return rows that read their values from the decoded columns instead of copying them into one plain object per row. With `'lazycols'`, a column nobody reads is never decoded. Both are off by default, and nothing changes unless you ask for them. They apply to dense flat blocks. Other blocks (nested, sparse keys, a key named `toJSON` or `__proto__`) give plain rows as before.

Limits:
- Rows are not plain objects. `row.key`, `'key' in row`, `for...in` and `JSON.stringify(row)` work as usual, but `Object.keys(row)` is empty, and spread (`{...row}`), `Object.assign`, `hasOwnProperty`, `structuredClone` and `postMessage` lose the values. Copy with `JSON.parse(JSON.stringify(row))` before sending rows to a worker.
- The file's block checks still run at unpack. With `'lazycols'`, a column that passes those checks but cannot be decoded throws the first time a row reads it, not at unpack.
- The rows keep the block's compressed columns alive until the rows are dropped.
- If you read every field of every row, plain rows are as fast or faster (see below).

Speed: 300,000 rows of 8 keys (a 33 MB JSON array, a 46 KB `.json.lfc` file). `JSON.parse` gets the same rows as `TextDecoder` + `JSON.parse` of the JSON text. Median of 5 runs taking turns, in ms (lower is better):

| Browser | What the page does | `JSON.parse` | lfc-pack plain rows | `rows: 'lazy'` | `rows: 'lazycols'` |
|---|---|---|---|---|---|
| Chromium 155 | open | 206 | 159 | 69 | 22 |
| | open + read 1 field of every row | 168 | 117 | 58 | 26 |
| | open + read all 8 fields | 161 | 162 | 118 | 130 |
| Firefox 158 | open | 213 | 87 | 84 | 40 |
| | open + read 1 field | 209 | 92 | 78 | 45 |
| | open + read all 8 fields | 201 | 86 | 112 | 155 |
| WebKitGTK 2.52.6 | open | 202 | 59 | 42 | 20 |
| | open + read 1 field | 214 | 60 | 56 | 29 |
| | open + read all 8 fields | 275 | 61 | 86 | 81 |

All three modes return the same values as `JSON.parse` in each browser. Use `'lazycols'` when a page reads a few fields of big files. Keep plain rows when it reads every field, or when rows go to `postMessage` or spread.

## Warm up when the page is idle (opt-in, since 0.6.1)

The first save and the first open in a fresh page pay for starting the WebAssembly and warming up the JavaScript. Call `LfcPack.warm()` once when the page is idle, and the first real call skips most of that:

```js
LfcPack.warm();   // returns a promise: true when done, false if it could not run; calling it again returns the same promise
```

Since 0.13.1, `LfcPack.warm({ rows })` also packs the first 3,000 of your own rows three times, each in a task of its own, so the first real `packRows` has already run the same row paths on rows shaped like yours. Your rows are not changed and later saves write the same bytes; calling it again with rows returns the same promise, and without `rows` it is the plain `warm()`. Cloud first `packRows` in Chromium 156: 113 ms with no warm-up, 107.5 ms after `warm()`, 91.6 ms after `warm({ rows })`; Firefox 158 shows no gain (43, 47, 43 ms), so there it only costs the idle work.

It starts the WebAssembly, then packs and opens one made-up table set (400 rows and 1,200 links), each step in a task of its own, so the page stays responsive. In Chromium 155, warm() itself takes 44 to 52 ms of wall time, with no task over 50 ms. Nothing changes unless a page calls it, and the bytes written are the same. The decoder-only build has no writer, so its warm() resolves false.

First call after warm(), compared with no warm-up (fresh browser per run, medians; lower is better):

| Browser | First save, 20,000 nodes | First open, 20,000 nodes | First save, 3,000 nodes | First open, 3,000 nodes |
|---|---|---|---|---|
| Chromium 155 | 0.85 | 0.90 | 0.53 | 0.73 |
| Firefox 158 | 0.97 | 0.70 | 0.67 | 0.85 |
| WebKitGTK 2.52.6 | 0.66 | 0.67 | 0.46 | 0.43 |

## Delta saves (prototype, off by default)
`packTables(tables, {base: baseBytes})` writes only what changed since `baseBytes` (a full file you saved earlier): rows are compared as text, so nested rows (such as map items with `attrs`) work. The result is a normal file that carries the base's XXH64 in footer section 17; `unpackTables(delta, {base: baseBytes})` rebuilds the tables, and a call with the wrong or missing base throws. Pass `dirty: {tableName: [rowNumbers]}` when the caller already knows which rows it touched to skip the comparison. Measured in Node on 8,000 nodes and 24,751 links with 10 to 80 edits: the patch is 0.7 to 3.5 percent of a full save, saving takes 0.25 to 0.42 of the time (0.01 to 0.05 with `dirty`), and reading takes about 0.84 to 1.3 of a full read. Reading must decode the base too, so it costs about 0.9 to 1.3 of a full read; pass `baseTables` (the tables the base was saved from or read into, unmodified; the result shares their row objects) and it drops to about 0.1 of a full read. The first delta save against a base reads the base once. Not part of the stable API; see LAYOUT-SPEC.md 4a.

## How the file is laid out
- **Nested blocks** (any JSON): each row is split into a *shape* (its keys, nesting and value kinds) and its values. Rows with the same shape share one entry. Strings of the block go into one dictionary (each distinct string once, rows hold small codes); numbers and booleans go into one column per path (`.actor.id`, `.payload.commits[].sha`), stored at the narrowest width that holds every value (8, 16, 32 bits or a 64-bit float). A WebAssembly tokenizer does the splitting and the dictionary.
- **Flat blocks** (every row an object): one column per key plus one presence bit per row and key, so missing keys cost almost nothing. Columns pick their own coding: delta or zig-zag varints (also for numbers with two decimals), bit-packed offsets, floats, booleans as bits, hex ids and UUIDs as raw bytes, IPv4 as four bytes, a block dictionary, plain strings, or JSON text for anything else. A string column that looks like log lines (long, mostly unique) is also tried as **log templates**: runs of digits and long hex numbers become slots, the rest becomes a template list, and the writer keeps it only when that is at least 5% smaller.
- **Footer**: the block table (offset, length, CRC32, rows, layout), per-block number ranges, flags and an optional raw-line store, itself zstd-compressed, then a 16-byte trailer (footer length, footer CRC32, version, `LFC1`). A reader fetches the last 16 bytes, then the footer, then only the blocks it needs. Unknown optional footer sections are skipped; an unknown *required* one is refused.
- **Format 3 (lfc-pack 2.0, work in progress, not released)**: every stored piece carries an Adler-32 damage check; big tables also keep their first 64 rows and each column's sorted top 64 rows as small parts, so a first page or a sorted first page shows without unpacking whole columns; long text is squeezed in parts so a first screen unsqueezes only what it shows; number pages keep jump points so a few scattered rows read without unpacking whole pages. Byte layout: [FORMAT3-PARTS.md](FORMAT3-PARTS.md).
- **Worker pool**: a helper does CRC32, zstd and the number columns for a block and sends typed arrays back (transferred, not copied); strings and row objects are made on the calling thread because objects cannot cross threads cheaply. Full row objects are built on the calling thread, so on a 106 MB events file 1 to 4 helpers all took about the same time (laptop: 704, 948, 923 ms; container: about 500 ms each); helpers pay off for packing and for reading only some keys.

## How it compares
**Format 3 (2.0.0), the pinned version later formats are compared against** (race t-ship10, measured 2026-12-22 11:26 to 11:47 PM Eastern on a 4-core cloud test machine, one browser at a time: Chromium 156, Firefox 158, WebKitGTK 2.54.5; 3 page loads x 3 rounds per cell; two tables the code was never tuned on: SEC financial statement numbers, 200,000 rows, and a grants table, 60,000 rows x 116 columns). Milliseconds, Chromium / Firefox / WebKitGTK, smaller is faster. Arrow is Arrow JS 21.2.0; Parquet is DuckDB-Wasm 1.33.1 (reading uses hyparquet 1.35.1). The release build writes the same bytes as the raced build (150 of 150 files checked).

<!-- title: lfc-pack opens and saves 1.6 to 4.8 times faster than Arrow or Parquet -->
<!-- chart: libs=cols use=1,4,5 us=Format rename=Format:lfc-pack unit=ms -->
| | Format 3 | Format 3, quick open Save | 1.8.9 (last format 2) | Arrow | Parquet |
|---|---|---|---|---|---|
| SEC Save | 155 / 129 / 152 | 99 / 77 / 83 | 186 / 124 / 153 | 260 / 249 / 179 | 679 / 608 / 937 |
| SEC open, every value read | 34 / 40 / 27 | 24 / 32 / 23 | 27 / 37 / 27 | 143 / 107 / 113 | 202 / 160 / 158 |
| Grants Save | 288 / 275 / 335 | 309 / 280 / 267 | 393 / 404 / 467 | 1204 / 940 / 868 | 2547 / 2102 / 3057 |
| Grants open, every value read | 92 / 103 / 80 | 69 / 82 / 84 | 92 / 104 / 92 | 625 / 388 / 440 | 617 / 396 / 447 |

File sizes in MB. SEC: format 3 1.47 (4.14 quick open, 1.31 after the idle repack), 1.8.9 1.47, Arrow 16.06, Parquet 2.18. Grants: format 3 4.75 (9.93 quick open, 2.67 after the idle repack), 1.8.9 3.82, Arrow 52.33, Parquet 5.24.

**Where format 3 loses:**
- SEC open right after a normal Save is slower than 1.8.9 in Chromium (34 vs 27 ms) and Firefox (40 vs 37 ms); a same-file recheck put it inside the normal swing.
- The idle repack takes longer than 1.8.9 (SEC 5 to 12%, grants 14 to 23%); the repacked grants file is 2.67 MB against 2.35 MB, still under Parquet.
- The grants file from a normal Save is 4.75 MB against 3.82 MB for 1.8.9, still under Parquet's 5.24.
- Quick open files are larger than Parquet (SEC 4.14 vs 2.18 MB, grants 9.93 vs 5.24); they are opt in.
- A first read is about 1 ms behind Arrow on small tables (airports, exoplanets), and behind it on very wide tables (25 to 356 columns) in a fresh page. Whole job on number-heavy Covid data is behind Arrow. Covid Save is 9 to 26% slower than 1.8.9.
- Not raced: Pcodec (it packs numbers only) and DuckDB's own file (it cannot be copied out of DuckDB-Wasm).

Older results below are labeled with the version and date they were measured on; they describe those versions, not 2.0.0.

**Text columns (0.10.30):** in Chromium and WebKitGTK, a text column whose values are all ASCII (no 0 chars) is written straight to bytes, with no joined string and no TextEncoder pass. Saving a log table took 0.90 of the 0.10.29 time in Chromium 156 and 0.94 in WebKitGTK 2.52.6 (same-page A/B). Firefox keeps the old path, because its TextEncoder is fast. The bytes are identical.

**Against Parquet readers in the browser** (lfc-pack 0.10.35, measured 2026-11-14 on a shared 4-core cloud machine in Chromium 156, Firefox 158 and WebKitGTK 2.52.6; gaps under about 15% are noise). Parquet files are written by pyarrow 26.0.1 with zstd level 3 (whole numbers as int32, so every reader returns plain numbers), and every reader opens that same file. The readers are parquet-wasm 0.9.0 with Arrow JS 21.2.0 and hyparquet 1.33.0 with hyparquet-compressors 1.1.3. The data sets are 100,000 rows each from a fixed seed. DuckDB-WASM was not re-run (it loads a 36 MB WebAssembly file); its 0.10.1 numbers are kept below, marked as such. Every reader returned the same row count and first row. Raw data and the harness: `js-modules-research/readme-reruns-2026.11.14`.

File size, 100,000 rows each, MB (lower is better):

<!-- title: lfc-pack files are 1.5 to 2 times smaller than Parquet -->
<!-- chart: libs=cols use=1,2 us=lfc-pack unit=MB -->
| Data | Parquet zstd 3 | lfc-pack |
|---|---|---|
| Taxi trips, 7 numeric columns | 1.11 | **0.64** |
| Orders, nullable text, dates, money | 1.20 | **0.60** |
| Logs, text, ids, addresses | 0.87 | **0.59** |

On these three sets lfc-pack files are 0.50 to 0.68 of the Parquet zstd 3 size, but lfc-pack was developed on them, so that figure does not carry over to other data: see the held-out table below. These data sets differ from the ones measured on 0.10.1, so the sizes are not comparable row for row with the older table.

The sets above are ones lfc-pack was developed on. On data it was never tuned on (public SEC financial statement numbers, 200,000 rows; UCI online retail orders, 100,000 rows; SBA assistance awards from USAspending.gov, 25,000 rows of 116 columns; saved from columns, Parquet by pyarrow 26.0.1 at zstd level 3, measured 2026-11-29; sources in [testers/lfcp-rivals/NOTICE.md](../../testers/lfcp-rivals/NOTICE.md)), the margin is much smaller. The [lfc-pack vs Parquet tester](https://lfcfoundry.github.io/JS-modules/testers/lfc-pack-vs-parquet-tester.html) races these three sets on your own device:

| Data | lfc-pack 0.26.17 | 0.26.18 (full-size blocks) | 0.27.0 (numbers in memory-compression's format) |
|---|---|---|---|
| SEC numbers | 0.98 | 0.94 | **0.92** |
| Online retail | 1.09 | 1.05 | **0.96** |
| SBA awards | 1.07 | 1.00 | **0.95** |

(each cell is the lfc-pack file size over the Parquet zstd 3 size; under 1.00 is smaller. 0.27.1 gives the same three figures.)

**Against the fastest rivals (1.0.1, measured and rerun 2026-11-30)** in cloud Chromium 156, Firefox 158 and WebKitGTK 2.52.6 (shared 4-core machine; median of 3 rounds; libraries take turns). Four public tables lfc-pack was never tuned on. Save is plain JavaScript columns to file bytes; read is file bytes back to one array per column (each cell below is save / read in ms). Rivals: parquet-wasm 0.9.0 (zstd, the fastest Parquet in a browser); apache-arrow 21.2.0 (Arrow IPC file); DuckDB-WASM 1.33.1 with its Parquet add-on (one-thread build; the threaded build is a self-built extension, estimated performance, 2 threads, Chromium and Firefox only because WebKitGTK here has no shared memory). DuckDB saves by loading a table then writing a zstd Parquet file, and reads that file back.

<!-- title: lfc-pack reads sooner than Parquet, Arrow and DuckDB; Arrow sometimes saves faster -->
<!-- chart: group=1 use=2,3,4,5,6 part=0 us=lfc-pack unit=ms skip=1 names=lfc-pack,Parquet,Arrow_IPC,DuckDB-WASM,DuckDB_threaded_(estimated) note=DuckDB_threaded_was_not_run_in_WebKitGTK._Time_to_save._Arrow_saves_faster_in_some_races_because_it_does_not_compress. -->
<!-- chart: group=1 use=2,3,4,5,6 part=1 us=lfc-pack unit=ms skip=1 names=lfc-pack,Parquet,Arrow_IPC,DuckDB-WASM,DuckDB_threaded_(estimated) note=Time_to_read_whole_columns. -->
| Browser | Table | lfc-pack save / read (ms) | Parquet (parquet-wasm) | Arrow IPC | DuckDB-WASM | DuckDB threaded (self-built extension, estimated performance) | File size vs lfc-pack: Parquet / Arrow / DuckDB |
|---|---|---|---|---|---|---|---|
| Chromium 156 | SEC numbers | **153.1 / 23.8** | 281.2 / 190.5 | 140.5 / 82.1 | 463.7 / 411.2 | 391.2 / 420.6 | 1.57x / 9.97x / 1.43x |
| Chromium 156 | SEC statement lines | **194.7 / 45.5** | 397.0 / 228.5 | 230.6 / 110.1 | 636.3 / 514.1 | 494.6 / 512.9 | 1.57x / 10.91x / 1.48x |
| Chromium 156 | Online retail | **72.9 / 13.2** | 104.4 / 50.1 | 51.6 / 39.5 | 190.8 / 221.1 | 202.1 / 187.5 | 1.68x / 13.77x / 1.74x |
| Chromium 156 | SBA loans | **289.4 / 54.4** | 626.8 / 245.7 | 413.6 / 155.7 | 870.4 / 588.3 | 975.0 / 590.4 | 1.41x / 12.36x / 1.30x |
| Firefox 158 | SEC numbers | **122.6 / 32.5** | 314.5 / 206.7 | 167.9 / 104.6 | 529.1 / 429.8 | 477.0 / 447.5 | 1.57x / 9.97x / 1.43x |
| Firefox 158 | SEC statement lines | **151.6 / 43.1** | 397.0 / 257.6 | 236.2 / 128.4 | 594.6 / 465.7 | 496.4 / 539.5 | 1.57x / 10.91x / 1.48x |
| Firefox 158 | Online retail | **68.9 / 12.5** | 123.3 / 54.5 | 62.4 / 31.8 | 217.9 / 199.5 | 233.6 / 234.3 | 1.68x / 13.77x / 1.74x |
| Firefox 158 | SBA loans | **262.6 / 63.9** | 563.5 / 235.7 | 323.5 / 141.6 | 833.0 / 601.5 | 796.9 / 656.0 | 1.41x / 12.36x / 1.30x |
| WebKitGTK 2.52.6 | SEC numbers | **222.3 / 35.7** | 271.8 / 180.3 | 126.8 / 84.2 | 702.5 / 563.1 | none (no shared memory) | 1.57x / 9.97x / 1.43x |
| WebKitGTK 2.52.6 | SEC statement lines | **204.5 / 33.5** | 350.0 / 223.2 | 194.8 / 106.0 | 855.8 / 698.2 | none (no shared memory) | 1.57x / 10.91x / 1.48x |
| WebKitGTK 2.52.6 | Online retail | **74.2 / 13.6** | 100.2 / 59.5 | 63.8 / 36.0 | 356.5 / 267.1 | none (no shared memory) | 1.68x / 13.77x / 1.74x |
| WebKitGTK 2.52.6 | SBA loans | **316.1 / 74.0** | 520.3 / 232.9 | 289.7 / 155.0 | 1212.0 / 777.7 | none (no shared memory) | 1.41x / 12.36x / 1.30x |

lfc-pack files are 0.60 to 0.71 of the Parquet size and 0.57 to 0.77 of DuckDB's Parquet. It saves in 0.38 to 0.82 of parquet-wasm's time and reads whole columns in 0.13 to 0.32 of it. It beats DuckDB in all 20 DuckDB races: saves 2.5 to 4.8 times faster, reads 9 to 21 times faster. **Where lfc-pack loses:** Arrow saves faster in 7 of the 12 races (by 3 to 43 percent), because the Arrow JavaScript library does not compress; its files are 10 to 14 times bigger, and lfc-pack reads faster than Arrow in all 12. Chart: [rivals-1.0.1.png](rivals-1.0.1.png).

**Format 2 (1.0.0) on held-out tables** (measured 2026-11-30; the same SEC numbers, online retail and SBA awards slices as above, plus 200,000 rows of SEC filings text; Parquet by pyarrow at zstd level 3; exact byte counts in `bench/v2/`):

<!-- title: On tables it was never tuned on, files are 1.5 to 1.6 times smaller than Parquet -->
<!-- chart: libs=cols use=1,3 us=1.0.0 rename=1.0.0:lfc-pack unit=x note=File_size_compared_with_Parquet. -->
| Data | Parquet zstd 3 | 0.27 (format 1) | 1.0.0 (format 2) |
|---|---|---|---|
| SEC numbers, 200,000 x 10 | 1.00 | 0.93 | **0.66** |
| SEC filings text, 200,000 x 10 | 1.00 | 0.95 | **0.68** |
| Online retail, 100,000 x 8 | 1.00 | 0.96 | **0.61** |
| SBA awards, 25,000 x 116 | 1.00 | 0.95 | **0.66** (0.72 before the idle repack) |

Speed on the same four tables, ms, average of Firefox 158, ungoogled Chromium 156 and WebKitGTK 2.52.6. Each cell is the fast gate (3 rounds, both orders on one page, 2026-11-30). Parquet is read with hyparquet 1.33.2. No browser Parquet writer was timed, and DuckDB-WASM was not run on these tables.

<!-- title: lfc-pack reads columns sooner than hyparquet reads Parquet -->
<!-- chart: libs=cols filldown=1 use=2,4 rows=5,6,7,8,9,10,11,12 join=1 names=hyparquet,lfc-pack us=lfc-pack unit=ms note=Average_of_three_browsers. -->
| Task | Data | hyparquet | 0.27 | **1.0.0** |
|---|---|---|---|---|
| Save | SEC numbers | | 220 | **121** |
| | SEC filings text | | 248 | **195** |
| | Online retail | | 88 | **66** |
| | SBA awards | | 485 | **278** |
| Open | all four | 0.05 to 0.69 | 0.58 to 3.7 | **0.01 to 0.11** |
| Read one column | SEC numbers | 11 | 2.6 | **2.5** |
| | SEC filings text | 11 | 3.3 | **1.8** |
| | Online retail | 6.3 | 1.8 | **1.3** |
| | SBA awards | 3.4 | 5.8 | **1.4** |
| Read every column | SEC numbers | 151 | 37 | **28** |
| | SEC filings text | 222 | 54 | **36** |
| | Online retail | 44 | 10 | **9.9** |
| | SBA awards | 227 | 66 | **52** |

Per-browser figures for every cell are in the same run's files. Streams (format 2 written page group by page group) save as fast as or faster than a 0.27 save, and read within noise of it.

Rows as plain JavaScript objects, median of 7 warm reads, ms (lower is better; lfc-pack takes 0.24 to 0.62 of the time of the faster reader, hyparquet, and 0.10 to 0.45 of parquet-wasm's):

<!-- title: lfc-pack hands rows to JavaScript 2.7 to 4.2 times faster than the next best -->
<!-- chart: libs=cols use=2,3,4 merge=1 us=lfc-pack unit=ms -->
| Data | Browser | lfc-pack | parquet-wasm + Arrow JS | hyparquet |
|---|---|---|---|---|
| Logs | Chromium 156 | **53.1** | 348 | 186 |
| | Firefox 158 | **32.0** | 222 | 130 |
| | WebKitGTK 2.52.6 | **35.0** | 166 | 135 |
| Orders | Chromium 156 | **16.9** | 172 | 57.6 |
| | Firefox 158 | **25.0** | 175 | 71.0 |
| | WebKitGTK 2.52.6 | **17.0** | 119 | 71.0 |
| Taxi | Chromium 156 | **37.1** | 93.2 | 60.2 |
| | Firefox 158 | **22.0** | 84.0 | 64.0 |
| | WebKitGTK 2.52.6 | **21.0** | 47.0 | 44.0 |

From here to the end of this comparison the numbers are lfc-pack 0.10.1 from 2026-11-12 on the older data sets, not re-run. DuckDB-WASM 1.33.1 read taxi trips in 147 ms (Chromium 156) and 96 ms (WebKitGTK 2.52.6), orders in 209 and 170 ms, and logs in 373 and 259 ms, and did not run in Firefox 158.

Fresh page to first rows (library start-up plus one read, taxi trips, ms): lfc-pack 81.4 / 53.0 / 79.0 (Chromium 156 / Firefox 158 / WebKitGTK 2.52.6), hyparquet 120 / 118 / 103, parquet-wasm 250 / 262 / 280, DuckDB-WASM 1,716 (Chromium) and 6,155 (WebKitGTK), which loads a 36 MB WebAssembly file.

Rows with one value, 12 equality queries, total ms (0.10.1; taxi `rate`, 5 values; lfc-pack `equals` and, in brackets, with `cache: true`), against the fastest Parquet reader (DuckDB-WASM `SELECT ... WHERE` where it ran, else parquet-wasm filtering the Arrow column):

<!-- title: lfc-pack finds rows with one value sooner than the fastest Parquet reader -->
<!-- chart: trans=1 libs=rows use=1,2,3 browsers=1 us=lfc-pack unit=ms label=12_equality_queries -->
| Browser | lfc-pack | fastest Parquet reader |
|---|---|---|
| Chromium 156 | **244** (73.2) | 386 (DuckDB-WASM) |
| Firefox 158 | **306** (64.0) | 798 (parquet-wasm, Arrow column filter) |
| WebKitGTK 2.52.6 | **190** (61.0) | 492 (DuckDB-WASM) |

The logs (`ip`) and orders (`cust`) sets give the same order of results: with `cache: true` lfc-pack takes 38 to 68 ms in every browser; without it, 139 to 180 ms. DuckDB-WASM is the closest Parquet reader (Chromium 156: 285 ms on logs `ip` against 170 for lfc-pack; WebKitGTK 2.52.6: 537 against 139). In every cell where it ran, uncached lfc-pack was ahead. Every reader returned the same rows (checked by row count).

Older size comparison (an early version, measured then, not re-run):
Sizes are exact byte counts, the same everywhere. Parquet numbers are from the project's research runs (pyarrow, zstd level 3 unless stated), see `columns-v2` in the LFC-pack research folder.

<!-- title: lfc-pack files are about half the size of Parquet on FHIR records -->
<!-- chart: libs=cols use=2,3 rows=0,2,3 us=lfc-pack unit=B names=lfc-pack_0.1.1_(measured_then),Parquet -->
| Data | Input | lfc-pack 0.1.1 (measured then; not re-run) | Parquet |
|---|---|---|---|
| FHIR resources (Synthea), first 21 MB, 11,448 rows | 20,972,170 | **620,636** | 1,467,703 (zstd 3) |
| same, 260 MB, 140,468 rows | 259,998,467 | **7,708,261** | not measured here |
| same, 757 MB, 409,973 rows, 35 blocks | 757,639,905 | **22,637,152** | 45,140,567 (zstd 3); 38,106,898 (zstd 19, 1M-row groups, dictionary) |
| Made-up web logs, 20,000 rows | 2,305,577 | **262,039** | 343,535 (zstd 19, research set) |
| LogHub HDFS 2k lines as `{"msg": line}` | 309,848 | **37,579** (31% less with templates) | not measured here |

`exact: true` costs size: the 21 MB FHIR file is 727,040 bytes (about 800 rows are spelled `0.0`).

Speed: measured results, each labeled with its browser and machine (the real laptop run against `JSON.parse` and gzip, and cloud runs for each release since), are on the module page under "Speed and efficiency numbers". The browser check `tests/lfc-pack-browser.js` prints pack time, unpack time and `JSON.parse` time for the same rows, and with `FILE=...` the 1, 2, 4 and all-helper times for a real file. Round trips pass in all three test browsers.

## Limits
- WebAssembly is required; there is no plain-JavaScript fallback for zstd.
- Input is NDJSON, one value per line. Blank lines and `\r` are dropped in value mode (kept in `exact` mode). Lines that are not valid JSON make `pack` throw.
- Value mode returns the values `JSON.parse` returns: numbers are doubles (9007199254740993 comes back as 9007199254740992), `1.0` comes back as `1`, `-0` stays `-0`, duplicate keys keep the last value, object keys come back in first-seen order per block (integer-like keys first, as in any JavaScript object).
- Memory: the writer's wasm instance reserves about 400 MB of address space (not all touched) for a 21 MB block; since 0.4.0 `trim()` gives grown memory back after a job, and idle `packParallel` helpers keep theirs until they close, 3 s after the last call (giving it back at once made each call grow it again, 7 to 25% slower); the packer also gives its memory back by itself after 30 s without packing. Blocks are capped at 48 MB, 4 million numbers and 262,144 rows; a block that exceeds the caps is split.
- `rows: 'lazy'` and `'lazycols'` rows are not plain objects: `Object.keys`, spread, `structuredClone` and `postMessage` lose the values (see "Lazy rows").
- Rows are objects; a file of bare numbers or arrays works (nested layout) but gains little.
- **Format 1 files from 0.x keep opening in 1.0.0.** Format 2 files need 1.0.0 or later in JavaScript; the Python and Go readers read them since 1.0.1, and since 1.2.0 every number column too (1.0.x and 1.1.x refuse number columns stored as memory-compression 2.x blocks with a plain message). Files with row templates (since 1.1.0) need 1.1.0 or later in all three readers; 1.0.x refuses them with a plain message.
- Format 2 in 1.0.0 holds flat tables (numbers, text, dates as text), documents and files. Nested JSON rows, exact copies, and the `geo`, `views`, `graph`, `sortBy` and chart-bin extras still write format 1 until 1.1.
- Not built yet: the number-spelling section (smaller `exact` files), a streaming reader, the SQL subset, Parquet and CSV converters, and a command-line tool.

## See it in action

Used right now in Netflow Map (its repository is private, so there is no link), through `packTables` and `unpackTables`. Checked in its shipped file on its main branch on 2026.10.31. The module's own page is `demo.html` in this folder, and `viewer.html` opens any `.json.lfc` file.

## Prior art and credits
Zstandard (Yann Collet and Meta Platforms, BSD-3-Clause) does the compression; the library is compiled unchanged by [zstd-kit](../zstd-kit/README.md)'s `wasm/build.sh` and embedded here (see [NOTICE-zstd.txt](NOTICE-zstd.txt)). The ideas of columns plus a footer with per-block statistics come from Apache Parquet and ORC; the shape-plus-columns split for nested data follows the "shredding" of Dremel (Melnik et al., Google, 2010) and the Parquet and Arrow nesting rules, with a simpler path-hash column naming. Log templates follow the log-parsing line of work (Drain, He et al. 2017; LogHub samples by the Logpai group were used for tests). The code here is written from scratch for this repository.

**Original sources** (links checked 2026-11-14; ideas only unless the section above says code is included):

- [Zstandard](https://facebook.github.io/zstd/) by Yann Collet and Meta Platforms (BSD-3-Clause); format in [RFC 8878](https://www.rfc-editor.org/rfc/rfc8878)
- [XXH64](https://xxhash.com/) by Yann Collet
- CRC-32: W. Wesley Peterson and D. T. Brown, ["Cyclic Codes for Error Detection"](https://doi.org/10.1109/JRPROC.1961.287814), 1961, with lookup tables; the table-per-byte "slicing" speedup: Kounavis and Berry (Intel), ["A Systematic Approach to Building High Performance Software-Based CRC Generators"](https://doi.org/10.1109/ISCC.2005.18), 2005
- [FNV-1a](http://www.isthe.com/chongo/tech/comp/fnv/index.html) by Glenn Fowler, Landon Curt Noll and Kiem-Phong Vo
- LEB128 varints and ZigZag signed numbers as described in the [Protocol Buffers encoding guide](https://protobuf.dev/programming-guides/encoding/) (Google)
- Frame of reference plus bit packing: Goldstein, Ramakrishnan and Shaft, ["Compressing relations and indexes"](https://doi.org/10.1109/ICDE.1998.655800), ICDE 1998; related fast-unpacking work: Lemire and Boytsov, ["Decoding billions of integers per second through vectorization"](https://arxiv.org/abs/1209.2137), 2015
- Columns with per-block min/max statistics: [Apache Parquet](https://parquet.apache.org/) and [Apache ORC](https://orc.apache.org/); zone maps as used by DuckDB ([lightweight compression notes](https://duckdb.org/2022/10/28/lightweight-compression))
- Nested-data shredding: Melnik et al., ["Dremel: Interactive Analysis of Web-Scale Datasets"](https://research.google/pubs/dremel-interactive-analysis-of-web-scale-datasets-2/), Google, 2010
- Branchless select for skipping empty values (B48): Daniel Lemire, ["Mispredicted branches can multiply your running times"](https://lemire.me/blog/2019/10/15/mispredicted-branches-can-multiply-your-running-times/), 2019
- Warming WebAssembly kernels before the first long call (B50): the V8 team, ["WebAssembly Dynamic Tiering ready to try in Chrome 96"](https://v8.dev/blog/wasm-dynamic-tiering), 2021
- Text of quick open files squeezed value by value (2.0): Boncz, Neumann and Leis, ["FSST: Fast Random Access String Compression"](https://doi.org/10.14778/3407790.3407851), VLDB 2020 ([code](https://github.com/cwida/fsst); written new here, none of that code included)
- Log templates: He, Zhu, Zheng and Lyu, ["Drain: An Online Log Parsing Approach with Fixed Depth Tree"](https://doi.org/10.1109/ICWS.2017.13), ICWS 2017; test samples from LogHub by the Logpai group ([github.com/logpai/loghub](https://github.com/logpai/loghub))

## For AI agents
Load `lfc-pack.js` (global `LfcPack`) or `require` it; call `init()` first and wait for it. For tables you hold as columns, use format 2: `LfcPack.tables.packParallel(cols, { plan, app })`, `tables.open`, `tables.read`, `tables.readAll` and `tables.head` (metadata from the first bytes), `tables.edit` for cell edits and `tables.writer`/`tables.reader` for streams; `packColumnsParallel` writes format 2 too unless a format 1 option is passed. Pack once with `pack(text)` and keep the `Uint8Array`. Read with `unpack(file, { keys, range })` when you need a few fields or a time slice (blocks outside the range are never decoded), and with `pool()` for files over a few blocks. Use `exact: true` only when the original bytes must come back. For big saves from row arrays use `packRowsParallel(rows)`, or `packColumnsParallel({ key: array })` when you already hold columns; for big reads of flat tables use `await unpackColumnsParallel(bytes, { keys })`, which gives `{ key: array }` without row objects (all three keep the page responsive and need `init()` first). WebAssembly memory only grows, so after a big job call `trim()` to give back what it grew: the next call starts with fresh, small memory and gives the same results. The sources are `src/*.js` joined by `build.py`; the wasm sources are in `wasm/` (zstd and its JavaScript wrapper come from `../zstd-kit/` (`wasm/build.sh`, `src/zstd-core.js`), `build-core.sh` for the tokenizer and string dictionary); `python/lfc_pack.py` reads files in Python. Run `node test/roundtrip.cjs`, `node test/exact.cjs`, `node test/query.cjs`, `node test/pool.cjs` and `python3 -I test/pyread.py <file.lfc>=<source.ndjson>` after any change.

## Decoder-only build

`lfc-pack-read.js` is the same code with only the 57 KB zstd decoder embedded: 264 KB (92 KB gzipped) against 356 KB (190 KB gzipped) for `lfc-pack.js` (0.4.14; the reader keeps its WebAssembly as plain base64). Use it on pages that only open files. `init()` loads the decoder, `unpack`, `unpackTables`, `info` and the helper pool work as usual, and writing (`pack`, `packRows`, `packTables`) throws. Written by `python3 build.py` next to `lfc-pack.js`.

## Format 1 only build

`lfc-pack-format1.js` (since 1.3.0) is the same code without format 2: no `LfcPack.tables`, no memory-compression copy. It is 1.0 MB against 1.45 MB for `lfc-pack.js` and loads about 8 to 10 ms faster in each fresh worker (Chromium 156 20 against 28 ms, Firefox 158 22 against 31 ms; WebKitGTK 2.52.6 22 against 30 ms in one of two runs). Use it in helper workers that only write and read format 1, such as an app's own CSV and packBlock helpers. It writes the same format 1 bytes as `lfc-pack.js`; `packColumnsParallel` writes format 1 here; a format 2 file is refused with a plain message (`LfcPack.isTableFile(bytes)` tells them apart). `LfcPack.format1Only` is `true`.

## Link-list columns

A column whose values are arrays of whole numbers from 0 to 4,294,967,295 (neighbor or link lists) is stored as list lengths plus deltas when the block uses the flat layout. The writer does not pick the flat layout for such rows on its own, because that would make packing slower than 0.1.0: pass `{ block: "flat" }` to `pack`, `packRows` or `packTables` for link-list tables. On 30,000 made-up nodes with out and in lists this was 211,344 bytes against 357,110 before, and reads back value-exact.
