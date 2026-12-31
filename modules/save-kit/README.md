# save-kit

**Version 2.9.0 · API 2**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

save-kit keeps your players' progress when a save goes bad. It stores game or app progress in the browser, notices when a stored save has been damaged, and brings back the backup. One file, no dependencies.

- **Every save carries a damage check.** If even one character changes after it was written, the next load notices.
- **A backup is kept beside it.** A damaged save is replaced by the last good one, and your game is told, so you can tell the player.
- **A broken number cannot overwrite good progress.** A save with one is refused and the good one stays.
- **Progress can leave the browser.** Players can save it to a file, or copy it as a short code, and open it on another device.

## Why it exists

Browser saves fail quietly: a broken number gets written, a phone closes the page before it saves, two tabs overwrite each other. The usual storage libraries give back whatever is there, damaged or not. save-kit was cut out of Apple Press and Fancy, the Banana.

**Where it helps**

- Progress and settings in browser games and small apps.
- Moving a save to another device with no account.
- Changing the save format later without breaking old saves.

**Not for:** secrets, stopping cheats (a code can be edited), or general storage with no fixed shape.

## Use

Copy `save-kit.min.js` (40 KB, 14.8 KB gzipped) or the readable `save-kit.js`. For a game that needs no codes, files or big saves, `save-kit-small.min.js` is 20 KB, 7.9 KB gzipped.

```js
var kit = SaveKit.create({ key: 'mygame', prefix: 'MG1',
  schema: { score: 'num', level: 'int:99', sound: 'flag', name: 'str:20', owned: { type: 'counts', max: 20 } },
  defaults: { sound: 1 } });
var state = kit.load() || kit.validate({});   // the save, or its backup if the save is damaged, or a new game
var went = kit.lastLoad();
if (went.damaged && went.from === 'backup') tellPlayer('Your last save was damaged, so we brought back an earlier one.');
kit.save(state);   // false, and nothing written, if a number is NaN, Infinity or below zero, or storage is full
var stop = kit.autosave(function () { return state; }, 2000);   // every 2 seconds, and when the page is hidden or closed
saveButton.onclick = function () { kit.saveFile(state).catch(showMessage); };   // progress in a file
fileInput.onchange = function () { kit.openFile(fileInput.files[0]).then(function (clean) { kit.stageImport(clean, state); location.reload(); }, showMessage); };
kit.exportCode(state).then(show, showMessage);   // or as a code: 'MG1z.<data>.<7-char check>', opened by kit.importCode(text)
```

Try `demo.html`: it has a button that damages the save. Checks: `node modules/save-kit/test/run.js` (plain Node), and in a real browser `tests/save-kit-damage-browser.js` and `tests/save-kit-large-browser.js` (see the first lines of each file).

## How it compares

### When a save goes bad

Three real game saves (Pineapple Defense, Fancy, the Banana and Apple Press), damaged one way at a time and loaded again: cut short at every place, one character changed at every place, and a broken number written by a bug. About 4,200 to 4,500 tries for each library (the broken number is one try per game). Only the main save was damaged, never save-kit's backup, with the same result in Chromium 156, Firefox 158 and WebKitGTK 2.54.5.

<!-- title: save-kit brought the whole save back every time; localForage and plain JSON almost never did -->
<!-- chart: libs=cols use=1,2,3 us=save-kit better=high unit=% note=How_often_the_whole_save_came_back. -->
| Damage | save-kit | localForage | plain JSON |
|---|---|---|---|
| One character changed | 100% | 2% | 2% |
| Save cut short | 100% | 0% | 0% |
| A bug writes a broken number | 100% | 0% | 0% |

When one character changed, localForage and plain JSON handed back a wrong save as if it were fine in 37% of the tries, and nothing at all in 61%.

This is save-kit at its best: the backup was as new as the save, where in a game it can be up to a minute older. localForage was set to keep its data in `localStorage`. Its normal setting is the browser's database, which this test does not cover, because a page cannot damage the browser's own database on purpose; that also leaves out idb-keyval, which only uses the database. How often a save gets damaged in real life is not known.

### Speed

**Small saves: nobody can feel the difference.** In Chromium and Firefox, saving or loading a game save of up to 20 KB takes less than a fifth of a thousandth of a second with save-kit, and a game loads once per visit. localForage in its `localStorage` mode checks nothing, so it saves and loads some of them sooner. The check mark added in 2.8.0 costs less than 2 millionths of a second on a 448-byte save, and at most 38 on a 20 KB one (Chromium 156 and Firefox 158).

**Large saves (`createLarge`)** are where speed can be felt. One game-like save, from the call to the data being stored or in hand. idb-keyval 6.3.0 and localForage 1.10.0 store it as it is; `createLarge` also checks it and keeps a backup. Cloud machine, November 2026, save-kit 2.3.0 and 2.4.0; 2.8.0 is level with the version before it on a save of 60,000 items.

<!-- title: At 16 MB, save-kit saves 1.9 to 5 times faster and loads 1.3 to 2.9 times faster -->
<!-- chart: cell=save-kit,idb-keyval,localForage use=1,2,3 us=save-kit unit=ms -->
| Save size, call | Chromium 155 ours / idb-keyval / localForage | Firefox 158 ours / idb-keyval / localForage | WebKitGTK 2.52.6 ours / idb-keyval / localForage |
|---|---|---|---|
| 0.8 MB save | 7.7 / 9.6 / 8.6 | 6 / 21 / 19 | 5 / 15 / 15 |
| 0.8 MB load | 5.7 / 8.2 / 7.8 | 6 / 19 / 18 | 7 / 7 / 8 |
| 4 MB save | 23.5 / 36.4 / 38.4 | 33 / 89 / 87 | 17 / 77 / 69 |
| 4 MB load | 21.7 / 33.5 / 32.9 | 36 / 88 / 79 | 23 / 35 / 34 |
| 16 MB save | 76.2 / 148.3 / 164 | 124 / 354 / 357 | 65 / 328 / 339 |
| 16 MB load | 83.2 / 169.1 / 166.8 | 115 / 328 / 351 | 91 / 123 / 120 |

save-kit is level with both when loading 0.8 MB in WebKitGTK. Writing a backup on every save (`backupEveryMs: 0`) makes large saves slower in Firefox (111 against 41 ms at 4 MB).

### Other choices

| Alternative | Features | Where it wins / loses |
|---|---|---|
| Plain `JSON.stringify` into `localStorage` (built in) | none of the checks, backup, codes or files | Wins on size and simplicity. Loses: one broken value can ruin the whole save |
| [localForage](https://localforage.github.io/localForage/) 1.10.0 (Apache-2.0) | stores in the browser's database, with older ways as a fallback; no checks, backup or codes | Wins as general storage for any kind of data. Loses: does not protect a game save |
| [idb-keyval](https://github.com/jakearchibald/idb-keyval) 6.3.0 (Apache-2.0) | a very small store on the browser's database; no checks, backup or codes | Wins on size (about 0.4 KB gzipped when only get and set are used). Loses: does not protect a game save |
| [zod](https://zod.dev) 3.25.76 (MIT), with JSON in `localStorage` | field checks; no backup, codes or files | Wins as a checker for any data. Loses: a damaged save gives an error and nothing back |
| [lz-string](https://github.com/pieroxy/lz-string) 1.5.0 (MIT) | short text for sharing; no check, fields or size limit | Wins on old browsers. Loses: a cut-off code is not caught |

## API

Also exported: `SaveKit.validate(schema, defaults, untrusted)`, `SaveKit.has(obj, key)` (for counts) and `SaveKit.twoTap(fn, ms, onArm)` ("tap again to confirm" on destructive buttons). Schema types are listed at the top of `save-kit.js`.

- `kit.lastLoad()` (new in 2.8.0) says how the last `load()` went: `{ from: 'main' | 'backup' | null, damaged: true | false, savedAt: ms }`. When `from` is `'backup'` and `damaged` is `true`, tell the player: "Your last save was damaged, so we brought back the one from 3:05 PM."
- `kit.saveFile(state, name)` (new in 2.8.0) lets the player download their progress as a small text file; call it from a click. `kit.openFile(file)` opens one from `<input type="file">` and gives the clean state, like `importCode`. Both reject with a message you can show. `true` from `saveFile` means the browser was asked to download it; the browser may still block it. The file holds a save code, so it can also be opened in a text editor and pasted.
- `kit.pause(true)` switches saving off (`false` on again); `stageImport` uses it while a loaded save waits for a reload. `kit.forceBackupNext()` makes the next `save()` also refresh the backup slot.
- `kit.warm()` (new in 2.1.0, off unless you call it) does `load()`'s reading and checking right away, for example at the top of the page while images and sounds still load; the next `load()` only checks that the stored text did not change and hands over the same result (20 KB save: about 0.5 us in Chromium 155 and 1.5 us in WebKitGTK 2.52.6, against 85 to 140 us for a full load). Same total work, done earlier. A `save()` or a slot changed by another tab makes `load()` read again. `afterValidate` runs during `warm()`. Returns `true` when a save was found.
- `kit.save(state, true)` writes even when `skipUnchangedMs` would skip it (autosave does this by itself when the page is hidden or closed).
- `kit.onOtherTab(function (state, event) {...})` is called when another tab of the same site writes the save (`state` is the clean new save, or `null` if removed). The browser never tells the tab that wrote it. Use it so an old tab does not overwrite newer progress: `kit.pause(true)` and show "This game changed in another tab. Reload." Returns a function that stops listening. Does nothing outside a browser.
- `kit.persist()` asks the browser not to delete this site's storage when space runs low. Resolves `true`/`false`, never rejects. Chrome answers by itself (often `false` for a page nobody installed), Firefox 158 asks the player and the promise waits for the answer, WebKitGTK 2.52.6 has no `persist()` (so `false`). Call it after a first save, never at page load.

| `create()` option | Meaning | Default |
|---|---|---|
| `key`, `schema`, `defaults` | Storage key, field types, fallback values | required (`defaults` optional) |
| `prefix` | Start of a save code | `'SK1'` |
| `storage` | Any object with synchronous `getItem`/`setItem` that gives the text back exactly as stored | `localStorage`; `null` if blocked |
| `soundKeys` | Numbers that must be sound to write a save | every `num` and `int` field |
| `backupEveryMs` | Least time between backup writes | 60000 |
| `backupKey` | Name of the backup slot | `<key>-backup` |
| `version`, `migrate` | `version: 2` stamps every save and code with `v: 2`. A save with a lower `v` (or none) goes through `migrate(copyOfOldSave, fromVersion)` first, then the usual checks. A `migrate` that throws leaves the save as it was | off |
| `skipUnchangedMs` | If only `seen` differs from the last write, `save()` returns `true` without touching storage until this many ms pass. Idle games that read `seen` should pick a small value | `0` (always write) |
| `compactCodes` | `exportCode` leaves out fields equal to their default. Opens in any 1.x; only safe if a default never changes later | `false` |
| `codeCheck` | Ending of a save code: `'padded36'` (7 base-36 characters), `'plain36'` (base 36 without leading zeros, 1 to 7 characters; Apple Press's old codes), `'hex8'` (8 hex characters; Fancy the Banana's old codes). Same FNV-1a hash behind all three | `'padded36'` |
| `damagedKey` | Damaged or unusable main-slot text is copied here first so it can be looked at | off |
| `readBackupWithoutMain` | `false`: no main slot means `load()` returns `null`, not a leftover backup | `true` |
| `trust` | `true` (new in 2.3.0): skip every check. `load()` returns the stored JSON as it is (the backup only when the main slot is missing or not JSON), `save()` writes without looking. No schema, defaults, broken-number refusal, `migrate` or `afterValidate`. No check mark either. Codes and save files still need a schema. For games that check their own data | `false` (all checks on) |
| `afterValidate` | `function (clean, raw)` at the end of `load()`, `importCode()`, `onOtherTab()`: change `clean`, return a replacement, or `false`/`null` to refuse. A throwing hook is ignored | off |
| `stamp` | Name of the timestamp field written on every save, code and staged import | `'seen'` |
| `maxCodeBytes` | Biggest save a code may unpack to and `exportCode` will write | 262144 (256 KiB) |
| `durable` | `true` (or a database name): every save is also kept in IndexedDB, written through to disk. See "Crash-safe saves" below | off |
| `pick` | With `durable` (new in 2.9.0): `function (copy, current)`, called only when the IndexedDB copy and the main save each have progress the other lacks. Return `false` to keep the current game; anything else takes the copy | takes the copy |
| `otherKey` | With `durable` (new in 2.9.0): the slot that keeps the save that was not used in such a case | `<key>-other` |
| `maxCodeChars` | Longest pasted text `importCode` will look at | `maxCodeBytes` x 4/3 + 1024 (350549) |

Moving a game that already has saves: these options keep existing saves and codes working, but check an old save and an old code through the new code before shipping (field names and order come from your schema and state).

`importCode` reads the unpacked data in pieces and stops once it passes `maxCodeBytes`, so a code that expands 1000 to 1 is cut off early. It rejects with a short string, never an exception. Importing keeps the old game in `<key>-before-load` and pauses saving until the reload.

### Crash-safe saves (new in 1.4.0)

When a browser crashes or is killed, it can lose the last stretch of `localStorage` writes: in our tests about 3 s (Firefox 158) to 1 minute (Chromium) of saves. `durable: true` also puts each save in IndexedDB with strict durability (on disk before the browser says done). Start-up stays the same fast synchronous `load()`; `recover()` then answers within a few ms with the IndexedDB copy only if it is newer.

```js
var kit = SaveKit.create({ key: 'mygame', schema: schema, durable: true });
var state = kit.load() || fresh();
kit.recover().then(function (newer) {
  if (!newer) return;                          // null almost always
  if (stillOnTheTitleScreen()) state = newer;
  else kit.recoverLater();                     // in the middle of a game: keep the copy, offer it again at the next start
});
```

- Only the newest save is written while an IndexedDB write is running, so autosave every second costs one write at a time.
- **Which one is newer goes by descent, not by the clock (since 2.9.0).** Each save says which visit made it, which save that visit started from and which IndexedDB copies it already contains. So an older game that saves again never counts as newer than the copy. Before 2.9.0 one visit in which IndexedDB did not open, or answered late, was enough to lose the newer copy. Saves written by 2.8.0 or older carry no such line; between those the clock still decides.
- **A copy that could not be read is not the same as no copy (since 2.9.0).** Nothing is written over it until it was read and `recover()` has handed it over. So call `recover()` in every visit; without that call a newer copy stays where it is and new saves go to the main slot only. `kit.lastRecover()` gives `{ failed, waiting, fork }`: the copy could not be read, it is waiting for you, or both saves had progress of their own.
- **When both have progress of their own** (`fork`), `recover()` gives the copy and keeps the other save aside; `pick` can turn that around. `kit.otherSave()` gives the one that was set aside (`null` if none), so you can let the player choose: use it as the state and `save()` it. `kit.otherSave(true)` also removes it. Two games that grew apart cannot be added together here; only your game knows whether that makes sense.
- **If you drop the state `recover()` gives, say so** with `kit.recoverLater()`, right there and before the next `save()`. Without it save-kit takes it that you use the state, and your next save replaces the copy.
- `kit.startOver()` goes right before a `save()` that replaces the old game on purpose ("reset", an opened save code). Without it, a copy that could not be read yet would come back at a later start. `stageImport()` does this by itself.
- When `localStorage` is full (about 5 MB, shared by every page of the site), `save()` returns `false`, but the IndexedDB copy, which has room of its own, still takes the save and `recover()` brings it back at the next start. A game that reloads its page to use the recovered save must carry it across (for example in `sessionStorage`), because the main slot may still hold the older one.
- `kit.flushed()` resolves `true` once the newest save is on disk (`false` with no IndexedDB). Without IndexedDB, saving works as before.
- `SaveKit.durableCopy(name)` is the same copy for an app with its own save format: `newer(seq)` resolves `{ text, seq }` when the copy that was there when the page opened is newer than what the app loaded (else `null`), `next(seq)` gives the number for your next save, `write(text, seq)` stores it, `flushed()` waits, and `readFailed()` says that the copy could not be read. A 3.9 MB text is on disk 11 to 25 ms after `write()`, and `newer()` answers in 10 to 24 ms.
- With `durableCopy`, take every number from `next()` (new in 2.9.0), not from the clock: `seq = copy.next(seq)`. It goes up a whole step only when the copy was read and is not newer; until then it stays half a step up, so saves made without seeing the copy stay below it. After `newer()` gives a text, set your `seq` to its `seq` if you use the text or already have the same text; keep your own `seq` if you turn it down. `fork: true` in the answer means that your own text was changed too.
- Cost in the three test browsers: no measurable extra time in `save()` or `load()` from 2 KB up (Chromium 156, 2.9.0 against 2.8.0: at most about 2 millionths of a second more per `save()` of a 448-byte save); the copy is on disk 2 ms (2 KB save) to 8-12 ms (200 KB) later, off the page's critical path.

### Large saves (new in 1.3.0)

`localStorage` holds about 5 MB for the whole site and every call blocks the page. For a bigger save (a big map, a long log) use `SaveKit.createLarge`, which keeps the same ideas over IndexedDB. Every method returns a Promise and none rejects.

```js
var big = SaveKit.createLarge({ name: 'mygame-big', schema: { gold: 'num', world: { type: 'raw' } }, defaults: { world: [] }, lock: true });
big.load().then(function (state) {
  if (big.readFailed()) { /* the browser could not read its storage: a save may be there. Say so, try load() again; do not start a new game */ }
  else { /* clean state, or null: no save yet */ }
});
big.save(state).then(function (ok) { /* true once stored */ });
big.onOtherTab(function (state) { /* another tab of this game stored a save */ });
```

- The main slot and a backup slot are written in one transaction, so a half-written save cannot exist. The save is stored as its JSON text plus the text length; `load()` ignores a slot that is cut short or is not a JSON object and uses the other one. Big saves have no check mark of ours: the browser's own database looks after its data, and a mark cost 8 to 54 ms on 16 MB.
- **When the browser cannot read its storage (since 2.7.0):** `load()` still answers `null`, as for no save, but `readFailed()` is then `true`. If only one of the two slots could be read, `load()` gives that one and `readFailed()` is also `true`. Until a later `load()` works, `save()` answers `false` and leaves both slots as they are (a save made before that `load()` has answered is refused too), so a hiccup cannot replace a good save with a new game; it writes only when it can see that both slots are empty. If the person chooses to go on without the old save, call `startOver()` and `save()` writes again. If the read behind `onOtherTab` fails, your function is not called, and a page that already loaded or saved goes on saving.
- Same checks as `create()`: a broken or negative number refuses the save (`false`, nothing written); fields are rebuilt with the schema; `afterValidate`, `stamp`, `version` (stamps `v`; there is no `migrate` here yet), `soundKeys`, `backupEveryMs`, `pause()` and `forceBackupNext()` work the same. `raw` fields skip the deep copy when the stored text names no `__proto__`, `constructor` or `prototype` key (otherwise they are scrubbed as before).
- Since 2.1.0 a save whose biggest array field has 100,000 or more entries stores that array in pieces of about 40,000 entries (at most 8), each with its index, the piece count, the total and a save id, read side by side and parsed one by one; a missing, cut, reordered, duplicated or foreign piece makes the slot count as broken (the backup is used, as for any broken slot). **Upgrade note:** save-kit 2.0.2 or older cannot read a big save written in pieces.
- Since 2.2.0 (in Chromium-family browsers since 2.4.0), an array field of 10,000 or more entries that are all plain objects with the same names in the same order, holding only numbers, strings, `true`/`false` or `null`, is stored as columns: `{ k: names, c: one array per name }` (about 40% less text). `load()` builds the same objects again (same names, same order, same values); any other array keeps the plain text. Every browser reads both forms. A short column, a repeated or `__proto__` name or a wrong total makes the slot count as broken. **Upgrade note:** save-kit 2.1.0 or older cannot read a save written as columns.
- Quick saves in a row: while one write runs, newer saves wait and only the newest is written; every caller's Promise resolves `true` once its save or a newer one is stored.
- `lock: true`: the first tab to save takes a lock (`navigator.locks`); another tab with the same `name` gets `false` from `save()` until it calls `claim(true)` to take over, and the old holder's `onLost(cb)` runs. Without Web Locks every tab may write.
- `skipUnchangedMs: 60000` (off by default): a `save()` whose fields equal the last stored save (only the stamp differs) resolves `true` without writing until that many ms pass; `save(state, true)` always writes. The text is still built to compare, so an unchanged save costs about 34 to 43% of a normal one, not zero. The stamp is kept beside the text and put back on load.
- IndexedDB is used from the page only. In WebKitGTK, a blob Worker started from a `file://` page sees a separate, empty database, so a save written there would not be found by the page.
- `onOtherTab(cb)` uses a `BroadcastChannel` and calls `cb(cleanState)` when another tab stored a save; it does not call in the tab that wrote. `clear()` removes both slots; `close()` closes the database.
- `lastLoad()` (new in 2.8.0) works as in `create()`.
- Not included (use `create()` for small saves): codes, save files, `migrate`, `persist()`, `autosave()`. Pass `indexedDB: null` to see the no-IndexedDB path (saves `false`, loads `null`, `readFailed()` is `true`).

Speed is under "How it compares".

### Lean builds (new in 1.2.0)

`python3 modules/save-kit/lean.py --without autosave,twoTap,persist` writes `save-kit-lean.js` without those parts (`--list` names every part); kept parts behave exactly as in the full file, a cut method is missing. Minify the result yourself. `lean.py` edits nothing: keep the `//@begin` / `//@else` / `//@end` marker lines in `save-kit.js` balanced.

### Lite build: save-kit-lite.js (new in 1.6.0)

For a small game that only needs checked numbers, whole numbers, flags and short text with a backup slot, copy `save-kit-lite.js` instead (global `SaveKitLite`). **2,396 bytes minified, 1,273 gzipped** (terser 5.51.2; 966 gzipped before 2.8.0 added the check mark). It has `load()`, `save()`, `validate()` and `clear()` and the options `key`, `schema`, `defaults`, `storage`, `backupEveryMs`, `backupKey`, `stamp`. No `counts` or `raw` fields, codes, autosave, versions, other-tab notice, IndexedDB or damaged-slot copy; those stay in `save-kit.js`.

It reads and writes the same stored text as `create()` and gives the same answers (except since 2.0.0 a `create()` save written in a Chromium-family browser with a counts map of 32 or more names, which lite cannot read; see "Good to know"): `test/lite.js` feeds 3,000 random damaged main and backup slots to both and requires identical results, and checks hostile keys, the backup interval and blocked storage.

## What it is not

- It cannot bring back a save when the person clears the site's data: the save and its backup both go. Offer `saveFile()` or a save code.
- The backup can be up to a minute older than the main save (`backupEveryMs`), so a rescued player may lose that minute. When storage is nearly full the backup can be older than that, or missing.
- It refuses broken numbers, not wrong ones: a bug that saves a score of 0, or leaves a field out, still replaces the save.
- `create()` and `createLarge()` refuse numbers below zero. For a balance that can go negative, store it as text or as two numbers.
- If the main save and the backup are both damaged, it uses what it can still read, field by field, and `lastLoad().damaged` is `true`.
- Not encryption and not anti-cheat: a code can be edited by anyone, and codes are only as private as the place they are pasted. The check marks catch damage and copy mistakes, not tampering.
- `localStorage` holds about 5 MiB per origin and can be blocked or full (private windows): `save` returns `false` instead of throwing, and `load()` returns `null`. For bigger saves use `createLarge()`.
- Text longer than its limit (`str:20` holds 20 characters) is saved, but comes back as the field's default. Cut it to the limit before saving, or give the field more room.
- A `counts` list keeps 1,000 names unless its `maxKeys` says otherwise; names past that are dropped on load.
- An older copy of your app that opens a newer save keeps only the fields it knows, and its next save drops the others.
- Squeezed codes need `CompressionStream`/`DecompressionStream` with `deflate-raw` (Chrome 103, Firefox 113, Safari 16.4); older browsers make plain codes and cannot open squeezed ones.
- Safari may delete script-written storage of a site not visited for a while (the 2020 rule was seven days, not re-verified; the 2023 webkit.org post gives no day count). Offer a save file and call `kit.persist()`.
- With `durable`, `recover()` cannot help with a save that was lost before the page moved to 2.9.0, or while an older copy of the app ran: those go by the clock. If two tabs save by turns and are killed together, the copy may belong to the other tab; the save that is not used is set aside. When storage is full, setting it aside can fail.
- Two tabs of one game write to the same slot and the last write wins; use `kit.onOtherTab`.
- Firefox partitions `localStorage` by the top-level site, so an embedded game may not see the save it made on its own page. Chrome and Safari: not checked.
- Phones may close a page with no event at all; autosave keeps the loss small, it cannot remove it.
- The unpack limit is a safety net for one save, not a memory promise: the text itself can still be about 350,000 characters.

## Good to know

- **Counts have no prototype** (`Object.create(null)`), so `owned.hasOwnProperty('a')` fails. Use `SaveKit.has(owned, 'a')`, `'a' in owned` or `Object.keys(owned)`.
- **`seen`** (or your `stamp` name) is stamped on every save and export and removed again by `load()`/`validate()` unless your schema lists it (`seen: 'num'`). Idle games that need the time away should list it. Saving adds `seen` (and `v` with `version`) to your state object; hand it a copy if that matters.
- **The damage check (since 2.8.0)** is a mark of 16 blanks (spaces, tabs, line ends) after the save's last brace. JSON ignores them, so older save-kit copies and any `JSON.parse` open the save as before, and saves written before 2.8.0 open as before. If you edit a save by hand, take the blanks off, or it counts as damaged.
- **The line of descent (since 2.9.0, only with `durable`)** is 24 to 152 blanks before the save's first brace. JSON ignores them too, and 2.8.0 and older open the save. An older copy that saves in between drops the line, and the clock decides again for that save.
- **Large counts lists in Chromium-family browsers (since 2.0.0)** are stored as two lists, `[names, counts]`. save-kit 1.6.3 or older and `save-kit-lite.js` cannot read such a save, so do not go back to an older copy once players have saved.
- **Names in the order they were saved (since 2.6.0):** when a saved main slot needs no repair, `load()` hands back the parsed save itself, so its names come in the stored order rather than the schema's (same names, same values). A repeated `load()` of the same text still gives a fresh object each time. The file now uses object spread (`{ ...x }`), so it needs Chrome 60, Firefox 55, Safari 11.1 or newer.
- **`flag` uses its default** when missing or broken, so a new on-by-default setting stays on for players who saved before it existed. A saved `0` stays `0`.
- **Never throws:** `create()`, `load()`, `save()`, `exportCode()`, `importCode()`, `autosave()`. `save(null)` returns `false`; `exportCode(null)` rejects with a message; a `getState()` that throws is skipped for that tick.

## See it in action

Used right now in [Apple Press](https://lfcfoundry.github.io/apple-press/play/), [Fancy, the Banana](https://lfcfoundry.github.io/fancy-banana/play/), [Pineapple Defense](https://lfcfoundry.github.io/pineapple-defense/play/). Checked in each app's shipped file on its main branch on 2026.10.29. The module's own page is `demo.html` in this folder.

## For AI agents

- Call `SaveKit.create({ key, prefix, schema, defaults })` once, then `load()` at start, look at `lastLoad()` and tell the player when `from` is `'backup'` and `damaged` is `true`, `autosave()` after, and `exportCode`/`importCode` for a "copy your save" box, `saveFile`/`openFile` for "Save to a file".
- Always give `defaults` for new fields (a new on-by-default setting's value goes there) and add the field to `schema` or it is dropped on load.
- Show the string a rejected `importCode`/`exportCode` gives. Do not wrap storage calls in your own try/catch.
- After `importCode` succeeds call `stageImport(clean, currentState)` then `location.reload()`; do not call `save()` in between (saving is paused).
- Do not add a second "save codes" module: save-kit already covers it (base64url, FNV-1a checksum, `deflate-raw` with plain fallback, size limits). For several tabs call `kit.onOtherTab` once and `kit.pause(true)` there; add `version`/`migrate` the first time a schema field is renamed.

## Prior art and credits

No code from others; the ideas below are theirs. The base64url alphabet, FNV-1a checksum and raw deflate are standard pieces; the combination for hand-pasted game saves is what this file adds.

- **FNV-1a hash** (Fowler, Noll and Vo, [FNV page](http://www.isthe.com/chongo/tech/comp/fnv/index.html)): the algorithm only, written out here; no code copied.
- **Stored check mark:** running sums in the FNV style with a second multiplier, kept in blanks that JSON ignores; written out here, no code copied. The second multiplier is the one used in MurmurHash2 (Austin Appleby, public domain).
- **base64url alphabet ([RFC 4648](https://www.rfc-editor.org/rfc/rfc4648)) and raw deflate ([RFC 1951](https://www.rfc-editor.org/rfc/rfc1951))**, the latter through the browser's own `CompressionStream` / `DecompressionStream`: standards used as written; no library code included. `Uint8Array.toBase64` / `fromBase64` are the browser's own functions, used when present.
- **[localForage](https://github.com/localForage/localForage), [store.js](https://github.com/marcuswestin/store.js), [lz-string](https://github.com/pieroxy/lz-string), [fflate](https://github.com/101arrowz/fflate)** and [tiny-inflate](https://github.com/foliojs/tiny-inflate): compared as ideas only, no code from them. **[idb-keyval](https://github.com/jakearchibald/idb-keyval)** (Jake Archibald, Apache-2.0) and localForage (Apache-2.0) were also run as the speed comparison for `createLarge()` (versions 6.3.0 and 1.10.0); no code from them.
- Browser facts in "What it is not" were read from MDN (`StorageManager.persist()`, the `storage` event) and webkit.org ("Updates to Storage Policy"); nothing copied.
- The `plain36` and `hex8` code endings copy the save-code formats of Apple Press and Fancy the Banana (same maker, LFC Foundry), so their old codes keep opening.

**Original sources** (links checked 2026-11-14; ideas only unless the section above says code is included):

- [FNV-1a](http://www.isthe.com/chongo/tech/comp/fnv/index.html) by Glenn Fowler, Landon Curt Noll and Kiem-Phong Vo
- base64url ([RFC 4648](https://www.rfc-editor.org/rfc/rfc4648))
- Deflate: [RFC 1951](https://www.rfc-editor.org/rfc/rfc1951) (Phil Katz; zlib by Jean-loup Gailly and Mark Adler)

## Full research notes

The long version of this page, with every speed measurement since 1.1.0, is kept in the project's private knowledge base. The changelog is `CHANGELOG.md` in this folder.
