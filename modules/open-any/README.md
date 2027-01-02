# Open Any

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Takes any file, folder, zip, drop or pasted text and hands back tables, map shapes, photo places and text.

- It looks at what is inside a file, never only at its name.
- Zips inside zips, `.tar` and `.gz` are unpacked on the way, with limits.
- Each kind of file goes to the module that reads it. A kind whose module is not on the page is named, not guessed.
- One bad file never stops the rest. Every file that gave nothing comes back with one plain sentence saying why.

## Why it exists

People have files, not "data". A page that only takes CSV sends most of them away. With this, a page can say "drop anything here" and mean it.

## Use

```html
<script src="zip-open.js"></script> <script src="sqlite-open.js"></script> <script src="parquet-open.js"></script> <script src="json-open.js"></script>
<script src="sheet-open.js"></script> <script src="shape-open.js"></script> <script src="photo-open.js"></script> <script src="doc-open.js"></script>
<script src="open-any.js"></script>
```
```js
const r = await OpenAny.open(input.files);        // files, a folder handle, a drop event's dataTransfer, bytes or text
r.summary;                                        // 'Found 2 tables and 1 map layer.'
for (const i of r.items) if (i.kind === 'table') show(i.name, await i.csv.text());
for (const x of r.left) say(x.path + ': ' + x.why);
```
Leave out a module you do not need. In a background worker, load the same files with `importScripts`.

| Item | What it holds |
|---|---|
| `table` | `name`, `path`, `from`, `rows`, `csv` (a Blob of comma-separated text, column names first) |
| `shapes` | `features` in longitude and latitude, and `rows()` |
| `photos` | `photos` and `csv`: every photo's name, time and place |
| `text` | the words of a document |

`OpenAny.gather(dataTransfer)` reads a drop into a list first. Call it at once inside the drop event. `open(input, { onProgress, signal, limits })` reports each file and can be stopped.

## How it compares

| | Takes | Folders and zips |
|---|---|---|
| open-any | tables, documents, maps, photos, databases | yes |
| [Papa Parse](https://www.papaparse.com/) (MIT) | CSV text | no |
| [SheetJS](https://sheetjs.com/) (Apache 2.0) | spreadsheets and CSV | no |

For one known kind of file, use the reader for that kind by itself. Speed: not measured.

## Limits

- Not read: scanned pages (pictures of text), 7-Zip, RAR, SPSS, SAS, Access, Avro, HDF5 and old Word `.doc`. Each one says so.
- At most 5,000 files at a time, 400 MB for one file inside a zip, 2 GB in all.

## Prior art and credits

- Each reader's README names its own sources.

## For AI agents

`OpenAny` is the browser global; `require` works too. It needs: zip-open, sqlite-open, parquet-open, json-open, sheet-open, shape-open, photo-open, doc-open (each only for its own kinds of file). Everything runs in the page or in a worker, and nothing is sent anywhere. Run `node modules/open-any/test/run.js`.
