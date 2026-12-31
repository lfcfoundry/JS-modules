# save-kit changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 2.9.0 · API 2 · 2026-12-31
- With the durable option, newer progress is no longer lost after a visit in which the browser's second copy would not open or answered late.
- When two saves both hold progress of their own, the one that is not used is set aside instead of thrown away.
- Games that cannot use the recovered save right away can ask for it again later.

## 2.8.0 · API 2 · 2026-12-31
- A stored save that changed by even one character is now noticed, and the backup is used instead.
- Your game can ask whether the backup was used, so it can tell the player.
- Players can save their progress to a file and open it again.
- Fixes opening a save code in games that use version and migrate: the save was upgraded twice.

## 2.7.0 · API 2 · 2026-12-31
- createLarge: when the browser cannot read its storage, readFailed() says so, and the good save and its backup stay until it can be read again or you call startOver().

## 2.6.2 · API 2 · 2026-12-24
- When browser storage is full, the second copy (durable option) is still written, so the save can be recovered after a reload.

## 2.6.1 · API 2 · 2026-12-24
- Fixes saving with completely full storage: the backup's room is used so the save still lands.

## 2.6.0 · API 2 · 2026-11-26
- Loads of small real game saves are faster: a save that needs no repair is used as it is, and a repeated load of the same save starts from a kept copy.

## 2.5.0 · API 2 · 2026-11-07
- New save-kit-small.min.js: create() only, the fastest page open.

## 2.4.1 · API 2 · 2026-11-07
- New save-kit.min.js, the same code minified, opens faster than localForage.

## 2.4.0 · API 2 · 2026-11-07
- Big saves of many same-shape records are faster in Chrome and Edge too; older copies cannot read those saves.

## 2.3.0 · API 2 · 2026-11-07
- New trust option (off by default) skips all checks for the fastest small saves and loads.

## 2.2.1 · API 2 · 2026-11-07
- Loads are a little faster in Safari and other WebKit browsers.

## 2.2.0 · API 2 · 2026-11-07
- Big saves of many same-shape records open faster in Firefox and Safari-family browsers; older copies cannot read those saves.

## 2.1.0 · API 2 · 2026-11-07
- New warm(): start the load early so it is ready when the game asks. Big saves are faster to open; older copies cannot read big saves written by this one.

## 2.0.2 · API 2 · 2026-11-06
- Loads are a little faster in Safari and other WebKit browsers.

## 2.0.1 · API 2 · 2026-11-06
- Small loads are a little faster.

## 2.0.0 · API 2 · 2026-11-06
- Faster saves and loads in Chrome and Edge; go-back warning: older copies cannot read the new Chrome saves.

## 1.6.3 · API 1 · 2026-11-06
- Loads of saves with big count lists take 16 to 31% less time.

## 1.6.2 · API 1 · 2026-11-06
- A 16 MB load with a raw field is 0.72x of the time in Chromium (120 to 87 ms) and 0.93x in WebKitGTK; Firefox unchanged within noise.

## 1.6.1 · API 1 · 2026-11-05
- Loads are a little faster: small saves 5 to 15%, big saves up to 12% (Chromium, Firefox and WebKitGTK).

## 1.6.0 · API 1 · 2026-10-31
- New save-kit-lite.js: checked fields and a backup slot in 966 bytes minified and gzipped, for small games.
- Same answers and speed as create() for those field types.

## 1.5.2 · API 1 · 2026-10-31
- On Safari and other WebKit browsers the number check is faster: a 20 KB save takes 59% less time and a load 19% less; tiny saves are a few microseconds slower.

## 1.5.1 · API 1 · 2026-10-31
- Loading a save with big counts lists takes 16 to 21% less time (cloud Chromium, Firefox and WebKitGTK); nothing a game sees changes.

## 1.5.0 · API 1 · 2026-10-31
- createLarge() gets an opt-in skipUnchangedMs: an unchanged big save is not written again; 57 to 66% less time.

## 1.4.0 · API 1 · 2026-10-31
- New durable option keeps a second copy of each save that survives a browser crash. In a real crash test, saves kept only in browser storage lost 29 to 30 of 80; with durable on, none were lost.

## 1.3.1 · API 1 · 2026-10-30
- Loads with a raw field are 2 to 3 times faster (same clean state): parsed objects are used as they are when the text names no __proto__, constructor or prototype key.

## 1.3.0 · API 1 · 2026-10-30
- New SaveKit.createLarge(): big saves in IndexedDB with a backup slot and an optional cross-tab lock. Up to 4x faster than idb-keyval and localForage on 16 MB; slower in a few cases (README). create() is unchanged.

## 1.2.2 · API 1 · 2026-10-27
- A zero limit in a schema now means zero: max 0 or maxKeys 0 rejects nonempty text and count entries.

## 1.2.1 · API 1 · 2026-10-17
- Loading and saving is a little faster. Nothing a game sees changes.

## 1.2.0 · API 1 · 2026-10-17
- Six new options (all off unless given) so a game with saves already in the wild can move to save-kit, including support for old save-code endings.

## 1.1.0 · API 1 · 2026-10-17
- Two fixes: default values are now copied for each state, and a default for counts is used when the field is missing.
- Loading is about a third faster or more.

## 1.0.0 · API 1 · 2026-10-16
- First labeled version. Nothing in the code changed.

## Before version labels

- Early October 2026: First version: safe saves with a backup slot, and checksummed copy-paste save codes.
- 2026-10-15: Pasted save codes now have a length limit and a limit on what they may unpack to (before, a short paste could unpack to 100 MB).
- 2026-10-15: A save with one bad number keeps its good parts instead of being thrown away; a new on-by-default setting loads as on; a blocked or broken `localStorage` no longer stops the game from starting.
- 2026-10-16: README: documented `pause()` and `forceBackupNext()`.
