# Sheet Open

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Opens tables that are not plain text and hands each one back as comma-separated text.

- Old Excel (`.xls`), binary Excel (`.xlsb`), OpenDocument (`.ods`), dBase (`.dbf`), Stata (`.dta`), Arrow and Feather 2, XML records, and tables inside web pages.
- It knows a file by its first bytes, so a wrong ending does not matter.
- For `.xlsx`, use [zip-open](../zip-open/README.md).

## Why it exists

These readers grew inside the LFCP Workbench. Other pages needed them too, so they moved here.

## Use

```js
const r = await SheetOpen.open(file);            // { kind, label, sheets, notes }
for (const s of r.sheets) console.log(s.name, s.rows, await s.csv.text());
await SheetOpen.kind(file);                      // 'xls', 'ods', ... or null
```

## How it compares

| | Old Excel | Stata, dBase, Arrow | License |
|---|---|---|---|
| sheet-open | yes | yes | MIT |
| [SheetJS](https://sheetjs.com/) | yes | dBase only | Apache 2.0 |

SheetJS also writes files and reads formulas and styles. Use it if you need those. Speed: not measured.

## Limits

- Values only: no formulas, charts or styles.
- Hidden sheets are shown like the others.
- A merged cell fills its first cell only.

## Prior art and credits

- Written from the public format descriptions by Microsoft, OASIS, dBase, Stata and Apache Arrow.
- The readers come from the LFCP Workbench (MIT).

## For AI agents

`SheetOpen` is the browser global; `require` works too. It needs: none. Everything runs in the page or in a worker, and nothing is sent anywhere. Run `node modules/sheet-open/test/run.js`.
