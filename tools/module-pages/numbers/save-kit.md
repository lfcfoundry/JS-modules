**What the 2.8.0 check mark costs.** Extra time per call against 2.6.2, in microseconds (millionths of a second), in cloud Chromium 156 and Firefox 158: a 448-byte save 0.3 to 1.7 and its load up to 1.4; a 20 KB save 5 to 33 and its load up to 38 (Firefox's clock counts in steps of 17 here). Four fresh pages in each browser, taking turns, with a second copy of 2.6.2 as a control. A big save of 60,000 items is level: both versions move by up to 1.7 milliseconds between runs. Opening a page with a real game save is level in Chromium (about 1 ms, the same as localForage) and 0.1 to 0.6 ms later in Firefox, where the clock counts whole milliseconds.

**When the browser itself crashes.** With normal saves, a killed browser lost 29 of 80 saves in Chromium and 30 of 80 in Firefox. With the `durable` option on, none were lost (measured with 1.4.0).

**Big saves on a real laptop.** Windows, 16 cores, 2026.10.30, medians. save-kit also checks the save and keeps a backup; the other two store it as it is. Every save came back the same.

<!-- title: On a laptop, save-kit saves and loads 16 MB 1.5 to 2.3 times faster than the next best -->
<!-- chart: cell=save-kit,idb-keyval,localForage use=1 us=save-kit unit=ms note=Milliseconds_in_ungoogled_Chromium_156. -->
<!-- chart: cell=save-kit,idb-keyval,localForage use=2 us=save-kit unit=ms note=Milliseconds_in_Firefox_160. -->
| Save | Chromium 156, save-kit / idb-keyval / localForage | Firefox 160, save-kit / idb-keyval / localForage |
|---|---|---|
| 16 MB save | 48 / 109 / 121 | 70 / 161 / 156 |
| 16 MB load | 52 / 94 / 80 | 71 / 147 / 148 |
| 1 MB save | 4.3 / 7.1 / 7.5 | 4 / 15 / 14 |
| 1 MB load | 6.9 / 10 / 10 | 3.1 / 11 / 10 |
