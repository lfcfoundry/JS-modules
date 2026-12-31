# slow-note developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 1.1.0 · API 1 · 2026-12-31

### Quick
Script errors are kept from the first moment, and two different errors at once are both kept.

### Details
The quiet time now applies only to slow taps and slow frames. A repeating error is noted once per second, at most 5 different ones per second, 30 lines in all.

### Deep
Errors in the first 4 seconds, and a second error within the same second, used to be dropped.

## 1.0.0 · API 1 · 2026-10-17

### Quick
New module: keeps the last 30 slow or broken moments of a page on the device and copies them as plain text for a player to paste into a message. Nothing is sent anywhere.

### Deep
New module, cut from Apple Press's slow-moment note. It keeps the last 30 slow or broken moments of a page on the device only (errors, rejected promises, taps the browser measured at 104 ms or more, frames of 100 ms or more) and copies them as plain text for a player to paste into a message; nothing is sent anywhere. It listens for events only, so a note costs about 1 microsecond (Node 22) and nothing runs while the page is smooth. 9.7 KB (3.7 KB gzipped); web-vitals 6.2.3's attribution build, which does a different job, is 15.7 KB. Checked 2026-10-17: ungoogled Chromium 155 sees errors, slow taps and slow frames; Firefox 158 sees errors and slow taps (it has no Long Animation Frames). Changed from the Apple Press original, which was built into the game: the storage key, report header, start-up marks and the "where" tag added to each note (`context`) are options, `createLog` works without a page, and `supports` says what the browser can see. 7 checks on the log plus a real-browser check.
