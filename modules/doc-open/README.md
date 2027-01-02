# Doc Open

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Gets the words and the tables out of documents.

- PDF, Word (`.docx`), PowerPoint (`.pptx`), OpenDocument text and slides, e-books (`.epub`), rich text, email, web pages, Markdown, contacts and calendars.
- A PDF holds no tables, only words at places on a page. This finds rows and columns from how the words line up, on sideways pages too.
- Email attachments are handed back as files.

## Why it exists

Much of the world's data is a table in a PDF or a Word report. Typing it over by hand is slow and brings mistakes.

## Use

```js
const r = await DocOpen.open(file);       // { kind, label, text, tables, files, notes }
r.tables[0].rows;                         // [['County', 'Visits'], ['Kent', '77.5'], ...]
```
Every cell is text, just as the document shows it: `1,204` stays `1,204`.

## How it compares

| | PDF | Word | Tables as rows | License |
|---|---|---|---|---|
| doc-open | words and tables | words and tables | yes | MIT |
| [PDF.js](https://mozilla.github.io/pdf.js/) | words, and draws the page | no | no | Apache 2.0 |
| [mammoth](https://www.npmjs.com/package/mammoth) | no | as a web page | inside the web page | BSD 2-Clause |

Use PDF.js to show a PDF. Speed: not measured.

## Limits

- Scanned PDFs are pictures of text. They are refused with a sentence.
- PDFs locked with a password are refused. Ones that open without a password are read.
- Table finding in a PDF is a best guess. Check numbers that matter. In two long Census reports, small raised footnote numbers were sometimes read as part of a number.
- Old Word `.doc` is not read.

## Prior art and credits

- Written from the public PDF, Office Open XML, OpenDocument, RTF and email descriptions.
- Checked against `pdftotext` from [Poppler](https://poppler.freedesktop.org/) and test files from PDF.js. None of their code is used.

## For AI agents

`DocOpen` is the browser global; `require` works too. It needs: zip-open for Word, PowerPoint, OpenDocument and e-books; sheet-open for tables in web pages. Everything runs in the page or in a worker, and nothing is sent anywhere. Run `node modules/doc-open/test/run.js`.
