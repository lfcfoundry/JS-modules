**Measured on real files: cloud Chromium 156.0.8078.79, Firefox 158.0 and WebKitGTK 2.52.6, one browser at a time, 2026.11.22.** Medians of 3 to 5 runs inside a fresh page. The zip holds 400 real CSV files: the first 8 MB of the retail e-commerce table cut into 400 equal pieces (each with the header row), zipped by fflate at level 6 (1,838,778 bytes). Every library opens the zip and reads every file as text. This replaces the earlier generated 400-file zip measured on the laptop.

Compared: zip-open against fflate and JSZip 3.10 (400 real CSV files, ms; Chromium / Firefox / WebKitGTK).

<!-- title: zip-open expands 400 real CSV files 1.3 to 3.3 times faster than fflate and 2.8 to 4.7 times faster than JSZip, while also checking every checksum and refusing zip bombs -->
<!-- chart: libs=rows use=1 us=zip-open browsers=1 unit=ms label=Time_to_expand_400_CSV_files -->
| library | ms (Chromium / Firefox / WebKitGTK) |
|---|---|
| zip-open expand (safe, text out) | 34.8 / 40 / 33 |
| fflate (unzip, then decode) | 56.4 / 57 / 108 |
| JSZip | 137.7 / 110 / 156 |

Two runs of the same test gave fflate / zip-open ratios of 1.62 and 1.59 (Chromium), 1.43 and 1.29 (Firefox), 3.27 and 2.48 (WebKitGTK); the range above covers both. zip-open also checks every checksum and size limit and refuses zip bombs; the others do the plain work. Harness: `tools/real-corpus`.


**Version against version, real laptop, ungoogled Chromium 156 (Windows), 16 cores, 2026.10.30, 9:47 PM.** Medians; lower is better. One browser on one machine.

| work | 1.3.1 ms | 1.5.0 ms |
|---|---:|---:|
| 3,000 small text files (WebAssembly inflate in 1.5.0) | 71 | 15 |

| big zip from a File (5 CSV files, 9.0 MB) | ms |
|---|---:|
| 1.3.1 expand (whole zip in memory) | 64 |
| 1.5.0 expandBlob (File in pieces) | 82 |
| 1.5.0 expandBlob, 4 helpers | 53 |

Many small files are about 4.7x faster. For one big zip, reading a File in pieces is slower than in memory (it saves memory instead) and helpers bring it level.


**Same tests in Firefox 160 (Windows), real laptop, 16 cores, 2026.10.30, 9:41 PM.** Medians; lower is better.

| work | 1.3.1 ms | 1.5.0 ms |
|---|---:|---:|
| 3,000 small text files | 100 | 17 |

| big zip from a File (5 CSV files, 9.0 MB) | ms |
|---|---:|
| 1.3.1 expand (whole zip in memory) | 60 |
| 1.5.0 expandBlob (File in pieces) | 68 |
| 1.5.0 expandBlob, 4 helpers | 33 |

Many small files are about 5.9x faster. Reading a File in pieces is slightly slower than in memory, and with 4 helpers it takes 0.55 of the time.


**New in 1.5.1: a File of up to 16 MB opens in one read.** The code thread's cloud-browser runs (Firefox 158, ungoogled Chromium 155 and WebKitGTK 2.52.6 on a shared machine, not noise-guarded, not the laptop). A laptop run will replace these.

`expandBlob` on a 9 MB zip takes 0.80 to 0.93 of the earlier time, which brings it level with the in-memory open.


**New in 1.5.2: page load back to its old cost, helpers let go when idle.** The code thread's cloud-browser runs (Firefox 158, ungoogled Chromium 155 and WebKitGTK 2.52.6 on a shared machine, not noise-guarded, not the laptop).

The small-entry inflate is now its own 9.5 KB module, compiled only when a small entry is first opened, so the checksum module is back to 1,476 bytes. 2,000 tiny files, lower is better:

| Browser | 1.5.1 ms | 1.5.2 ms |
|---|---:|---:|
| Firefox 158 | 195 | 101 |
| Chromium 155 | 153 | 109 |
| WebKitGTK 2.52.6 | 167 | 122 |

Helpers from `expandBlob({ workers })` close 5 s after the last call (`idleMs` changes it); starting them again cost nothing measurable in all three browsers.


**New in 1.6.0: one reused buffer for text entries.** Text entries are unpacked into one shared buffer that is reused for the next entry and let go 5 s after the last one. Paired runs, time with 1.6.0 divided by 1.5.2, 12 rounds; lower is better.

| Where | Time new / old |
|---|---:|
| Laptop, Chromium 156, 16 cores, zip in memory | 0.86 to 0.98 |
| Laptop, Chromium 156, 16 cores, zip from a File | 0.91 to 1.02 |
| Laptop, Firefox 160, 16 cores (two runs) | 0.93 to 1.00 |
| Cloud, Chromium 153 | 0.82 to 0.92 |

One Firefox case was slower in one run: 400 small files from bytes took 0.94 of the time in one run and 1.15 in the other. Those timings are a few milliseconds each, so the range is wide (0.84 to 1.22). WebKitGTK was not measured for this change.


**New in 1.7.0: faster Excel sheet reading, same output.** The sheet scanner does less work per tag and decodes text only when it is needed; a test compares the new and old scanners on 40,000 random pieces. Time with 1.7.0 divided by 1.6.0, lower is better.

| Where | 6,000 rows | 60,000 rows |
|---|---:|---:|
| Laptop, Chromium 156, 16 cores | 0.77 | 0.76 (noisy) |
| Laptop, Firefox 160, 16 cores | 0.80 | 0.89 |
| Cloud, Chromium 155 | not run | 0.71 |
| Cloud, Firefox 158 | not run | 0.78 |
| Cloud, WebKitGTK 2.52.6 | not run | 0.77 |


**New in 1.8.0 and 1.9.0: Excel files read much faster, same output.** 1.8.0 adds a fast reader for the usual row shape, skips formulas instead of falling back, and reads plain shared text and whole-day dates directly. 1.9.0 reads cell attributes in place and quotes each shared text for CSV once. Workbook to CSV, cloud browsers, time new / old (lower is better):

| Sheet | 1.8.0 / 1.7.0 (Chromium 155 / Firefox 158 / WebKitGTK 2.52.6) | 1.9.0 / 1.8.0 |
|---|---|---|
| 60,000 rows | 0.33 / 0.39 / 0.38 | 0.73 / 0.79 / 0.69 |
| 6,000 rows | 0.35 / 0.41 / 0.39 | 0.76 / 0.82 / 0.76 |
| 20,000 rows with formulas | 0.33 / 0.55 / 0.42 | 0.71 / 0.81 / 0.87 |
| 30,000 rows, all text | 0.43 / 0.42 / 0.30 | 0.94 / 0.88 / 0.72 |

In the cloud, 1.8.0 and 1.9.0 together read these sheets in 0.22 to 0.45 of 1.7.0's time; on the laptop below, 0.31 to 0.55. Tried and dropped: building CSV lines directly (WebKitGTK up to 1.41 times slower) and remembering repeated dates (Firefox 1.24 to 1.60 times slower).

**zip-open 1.9.0 against 1.7.0, Excel files, real laptop, 16 cores, 2026.10.31, 6:28 PM.** Whole open including unzip; early-stop A/B, 4 rounds each; time 1.9.0 / 1.7.0, lower is better.

| Excel file | Firefox 160 | Chromium 156 |
|---|---:|---:|
| 60,000 rows | 0.41 | 0.35 |
| 6,000 rows | 0.40 | 0.37 |
| 20,000 rows with formulas | 0.39 | 0.31 |
| 30,000 rows of text | 0.45 (noisy) | 0.55 |

**New in 1.10.0: a WebAssembly Excel reader.** It reads the sheet's raw bytes straight to CSV; anything unusual still goes to the JavaScript reader. Whole open, time 1.10.0 / 1.9.0, lower is better (laptop runs 2026.10.31, 6:50 PM, early-stop A/B, 4 rounds each).

| Where | 60,000 rows | 6,000 rows | 20,000 rows with formulas | 30,000 rows of text |
|---|---:|---:|---:|---:|
| Laptop, Chromium 156, 16 cores | 0.34 | 0.42 | 0.40 | 0.41 |
| Laptop, Firefox 160, 16 cores | 0.30 | 0.30 (noisy) | 0.27 | 0.37 |
| Cloud, Chromium 155 | 0.37 | 0.34 | 0.38 | 0.36 |
| Cloud, Firefox 158 | 0.30 | 0.28 | 0.30 | 0.34 |
| Cloud, WebKitGTK 2.52.6 | 0.41 | 0.42 | 0.36 | 0.52 |

With 1.8.0 and 1.9.0, Excel files now open on the laptop in 0.11 to 0.22 of the 1.7.0 time (about 4.5 to 9.5 times as fast). Size: 21.8 KB gzipped before 1.8.0, 32.4 KB now. A big sheet still runs as one main-thread task (115 ms for 60,000 rows in Chromium 155, down from 387 ms); moving it into a helper is the next step.

**New in 1.11.0: no page freeze with helpers.** With helpers on (`workers`), an Excel file is read whole inside one helper. Longest page freeze during an open, laptop, 16 cores, 2026.10.31 (lower is better):

| Excel file | Firefox 160: 1.10.0 / 1.11.0 | Chromium 156: 1.10.0 / 1.11.0 |
|---|---:|---:|
| 200,000 rows | 119 / 6 ms | 185 / 6 ms |
| 60,000 rows | 57 / 5 ms | 52 / 6 ms |
| 30,000 rows of text | 27 / 5 ms | 29 / 6 ms |

Total time stays about the same (0.96 to 1.18 of 1.10.0).

**New in 1.12.0: a SIMD Excel reader.** Browsers with WebAssembly SIMD scan shared text 16 bytes at a time; others keep the plain reader. Whole open, time 1.12.0 / 1.11.0, cloud, lower is better: text-heavy sheets 0.87 to 0.96 in Chromium 155, Firefox 158 and WebKitGTK 2.52.6; other sheets about the same. Size: 39.7 KB gzipped (was 33.5).

**New in 1.13.0: one copy fewer.** When the file is already in memory, the biggest sheet unpacks straight into the WebAssembly reader. Whole open, time 1.13.0 / 1.12.0, cloud, lower is better: Chromium 155 0.83 to 0.92, Firefox 158 0.87 to 0.95, WebKitGTK 2.52.6 0.79 to 1.02.

**New in 1.14.0: the same inside a helper.** When workers are on, the helper that reads the workbook also unpacks the biggest sheet straight into the WebAssembly reader. Whole open with 2 helpers, time 1.14.0 / 1.13.0, cloud, lower is better: Chromium 155 0.80 to 0.95, Firefox 158 0.72 to 0.89, WebKitGTK 2.52.6 0.86 to 0.98.

**New in 1.14.2: big files on the page too.** A file over 16 MB opened without helpers is read in pieces; its biggest sheet now also unpacks straight into the WebAssembly reader. Whole open, time 1.14.2 / 1.14.1, cloud, lower is better: Chromium 155 0.89 to 0.91, Firefox 158 0.76 to 0.92, WebKitGTK 2.52.6 0.86 to 0.97.

**New in 1.15.0: our own unzipper.** A new built-in WebAssembly unzipper, written for zip-open, now unpacks every entry of a zip in memory, faster than the browser's own. Whole open, time 1.15.0 / 1.14.3, cloud, lower is better: Chromium 155 0.71 to 0.97, Firefox 158 0.68 to 0.91, WebKitGTK 2.52.6 0.76 to 0.86; with helpers 0.77 to 0.99.

**New in 1.15.2: a faster first open.** Browsers start WebAssembly on quick-to-compile code and switch to fast code only when a function is called again. The unzipper and the Excel reader now work in short calls, so the first file you open in a page switches to fast code partway through. First open in a fresh page, time 1.15.2 / 1.15.1, cloud, lower is better: Chromium 155 0.64 to 0.80, Firefox 158 0.68 to 0.88, WebKitGTK 2.52.6 0.78 to 0.92. Opening it again: about the same.

**New in 1.16.0: one module, one copy fewer.** The unzipper now lives inside the Excel reader's WebAssembly module, so the biggest sheet unpacks right where it is read: no copy between the two and less new memory on the first open. Whole open, time 1.16.0 / 1.15.2, cloud, lower is better: first open in a fresh page Chromium 155 0.88 to 1.09 (text: 0.91 and 1.09 in two runs), Firefox 158 0.86 to 0.98, WebKitGTK 2.52.6 0.82 to 0.97; later opens 0.87 to 0.99.

**New in 1.17.0: two threads for big sheets.** After the first big open in a page, zip-open starts one helper thread. On later opens it unpacks the biggest sheet (4 MB or more unpacked) in pieces while the page reads rows from the piece before. Whole open, time 1.17.0 / 1.16.0, cloud Chromium 155, Firefox 158 and WebKitGTK 2.52.6, lower is better: later opens of files in memory 0.65 to 0.97, Files read in pieces 0.70 to 0.86, inside helpers 0.70 to 0.90. First opens and small files: about the same.

**New in 1.17.1: faster row reading.** A shared string that needs no quotes is copied straight through after its first use, and the usual cell shape is read in one pass. The row-reading step alone, time 1.17.1 / 1.17.0, cloud, lower is better: 0.79 to 0.91 in Chromium 155, Firefox 158 and WebKitGTK 2.52.6 (corrected 2026-11-05: an earlier bench kept shared-string state between runs and showed 0.63 for text-heavy sheets). Whole open: first open 0.89 to 1.01, later opens 0.81 to 0.99.

**New in 1.18.0: a warm-up for the first open.** Browsers start WebAssembly on quick-to-compile code and switch to fast code only after it has done some work. Shortly after it loads on a page, zip-open now runs its reader on a tiny made-up workbook (about 20 to 30 ms of work, no file, no network; a real open stops it). First open 6 s after load, time 1.18.0 / 1.17.1, cloud, lower is better: Chromium 155 0.65 to 0.87, Firefox 158 0.78 to 0.89, WebKitGTK 2.52.6 0.55 to 0.75. An open right after load: about the same (0.89 to 1.02).

**New in 1.18.1: faster row reading again.** Fixed tags are checked 4 bytes at a time, row tags are scanned 16 bytes at a time where the browser has SIMD, and only date cells get the date digit check. The row-reading step alone, time 1.18.1 / 1.18.0, cloud, lower is better: Chromium 155 0.83 to 0.92, Firefox 158 0.78 to 0.90 (text-heavy about the same), WebKitGTK 2.52.6 0.80 to 0.83 (re-measured 2026-11-05 with the shared strings read fresh each run). Whole open: 0.86 to 0.96 for sheets with many numbers and dates; text-heavy sheets about the same.

**New in 1.18.2: faster plain text cells.** Cell text with no entities and no spaces at either end is copied and checked for quotes in one pass. The row-reading step alone on a text-heavy sheet, time 1.18.2 / 1.18.1, cloud, lower is better: Chromium 155 0.93, Firefox 158 0.90, WebKitGTK 2.52.6 0.91; other sheets about the same. Whole open of a text-heavy sheet, later opens: 0.92 to 0.99.

**New in 1.19.0: two threads from the first open.** The warm-up after load now also starts the second thread that unpacks big sheets, so the first big open already runs on two threads. First open 6 s after load, time 1.19.0 / 1.18.2, cloud, lower is better: Files read in pieces Chromium 155 0.75 to 0.95, Firefox 158 0.81 to 0.93, WebKitGTK 2.52.6 0.85 to 0.95; files in memory Chromium 0.86 to 1.01, Firefox 0.84 to 0.91, WebKitGTK about the same.

**New in 1.20.0: a third thread for shared text.** When a big sheet is unpacked on the second thread and its list of shared texts is 1 MB or more, a third thread unpacks that list while the page reads the rows. The page reads the list as it arrives and puts each text in as soon as it is read. Whole open, file read in pieces, time 1.20.0 / 1.19.1, cloud, lower is better, text-heavy sheet: repeat opens Chromium 155 0.62 to 0.65, Firefox 158 0.60 to 0.62, WebKitGTK 2.52.6 0.66 to 0.71; first open Chromium 0.74, Firefox 0.65, WebKitGTK 0.86. Other sheets about the same.
