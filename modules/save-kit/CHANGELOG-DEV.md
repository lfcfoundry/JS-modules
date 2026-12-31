# save-kit developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 2.9.0 · API 2 · 2026-12-31

### Quick
durable: true and durableCopy() tell the newer save by descent, not by the clock, and a copy that could not be read is never treated as empty. Old code, old saves and save codes work; call recover() in every visit, and recoverLater() if you drop what it gives.

### Details
- New on create() with durable: recoverLater(), lastRecover() -> { failed, waiting, fork }, otherSave(clear), startOver(); options pick(copy, current) and otherKey. New on durableCopy(): next(seq), readFailed(), and fork: true in the answer of newer().
- No save replaces a newer IndexedDB copy until recover() has handed it over. An app that never calls recover() keeps that copy and saves to the main slot only.
- Stored text with durable: 24 to 152 blanks before the first brace; the 2.8.0 check mark is unchanged. 1.4.0, 2.6.2 and 2.8.0 open the new saves and the other way round (176 checks). Without durable the stored text is the same as in 2.8.0.
- Speed against 2.8.0, Chromium 156, lower is better: durable save() 448 B 12.7 against 10.7 to 12 us, 2 KB 25 against 25, 20 KB 135 against 135 to 140, 200 KB 2,250 against 2,200 to 2,225; load() within 5% on saves of 20 KB and more. Firefox 158: no difference seen, but its timer is too coarse for small saves. WebKitGTK: not measured.
- Upgrade: if your game ignores the recovered save in some states, call recoverLater() there. If a reset or an opened code is saved with save(), call startOver() first. With durableCopy, take numbers from next().

### Deep
The IndexedDB copy could be lost in three ways: a failed open or read counted as no copy; a late answer let the older game be written over it; and the newer one was picked by the time of the last save, so an older game that saved again won. Now each durable save says which visit made it, which save the visit started from and which copies it contains, as blanks in front of the JSON, and an IndexedDB copy the game does not contain is offered by recover() and never written over before that. Saves of 2.8.0 and older have no such line, so between those the clock still decides. durableCopy keeps the app's own text untouched, so it uses numbers: whole steps once the copy was read, half a step until then. Tests: 26 new Node checks (one, two and twenty visits with the database closed, a read that fails, a late answer, random visits with a jumping clock); the visit checks fail on 2.8.0. In Firefox 158, Chromium 156 and WebKitGTK 2.54.5, 38 of 38 browser checks pass, where 2.8.0 passes 14. A line that was first joined to the save text made durable save() 9 to 13% slower at 20 and 200 KB in Chromium; the check mark's sums now run on from the line instead.

## 2.8.0 · API 2 · 2026-12-31

### Quick
create() and save-kit-lite.js saves end in a check mark; new lastLoad(), saveFile() and openFile(). Old code and old saves work unchanged, and older copies open new saves.

### Details
- Stored text = JSON + 16 blanks (space, tab, LF, CR = 2 bits each, 32 bits). No mark: read as before. Mark does not fit: counts like one broken number, so a sound backup wins; with no better backup the main save is still used, field by field. Not with trust: true. A durable copy whose mark does not fit is not brought back.
- lastLoad() -> { from, damaged, savedAt } on create() and createLarge(). saveFile(state, name) and openFile(file) on create() (lean.py part `files`, inside `codes`).
- stageImport() stamps `v` when `version` is set: before (2.6.2 and older too), the next load() ran migrate a second time on the opened save.
- damagedKey also keeps the text of a damaged save that is used because nothing better exists; recover() then prefers a sound durable copy.
- Page and README lead with damaged saves instead of small-save speed.

### Deep
In 2.6.2, 102 of 448 one-character changes to a small save were accepted without notice although a good backup sat beside it (a damaged field name becomes the default). The mark is two running sums over 8 characters a step, each step reversible, so one changed character always changes it. After each step the high bits are folded back down (`a ^= a >>> 15`): without that, two changes 8 places apart could cancel out (3 of 62,488 digit swaps, found before release). Blanks after the brace rather than a field, so migrate, afterValidate, trust and older copies never see it. tests/save-kit-damage-browser.js: 4,484 to 4,488 damaged saves per browser, all whole again. Cost: under 2 us on 448 B, 8 to 36 us on 20 KB (Chromium 156, Firefox 158); createLarge() level with 2.6.2.

## 2.7.0 · API 2 · 2026-12-31

### Quick
createLarge(): load() answered null both for no save and for storage that could not be opened or read, so an app could start a new game and replace the good save.

### Deep
createLarge(): load() answered null both for no save and for storage that could not be opened or read, so an app could start a new game and replace the good save. load() still answers null (old code keeps working); new readFailed() is true after a failed open or read. Until a load() works, save() answers false and writes nothing, unless both slots are seen to be empty; startOver() lifts that. create() is unchanged; saved bytes are unchanged. README also states three limits: text over its limit, counts lists over 1,000 names, older apps dropping newer fields.

## 2.6.2 · API 2 · 2026-12-24

### Quick
save() in 2.6.1 failed before writing the durable copy when localStorage was full.

### Deep
save() in 2.6.1 failed before writing the durable copy when localStorage was full. Now recover() brings it back; save() still returns false.

## 2.6.1 · API 2 · 2026-12-24

### Quick
create() and save-kit-lite save(): when the main write throws, the backup is removed and the write tried once more; if that fails too the backup is put back and save() returns false as before.

### Deep
create() and save-kit-lite save(): when the main write throws, the backup is removed and the write tried once more; if that fails too the backup is put back and save() returns false as before. Successful saves run the same code as 2.6.0. While storage stays full there may be no backup slot.

## 2.6.0 · API 2 · 2026-11-26

### Quick
load(): a sound main slot is checked in place and handed back without building a second object (V8 had turned that object into a slow dictionary past a dozen names); in Chromium-family browsers the trailing stamp is parsed away instead of…

### Deep
load(): a sound main slot is checked in place and handed back without building a second object (V8 had turned that object into a slow dictionary past a dozen names); in Chromium-family browsers the trailing stamp is parsed away instead of deleted; validate() builds its result from a ready shape and does whole-number fields inline; from the third load() of the same main-slot text on, load() starts from a copy kept at the second (afterValidate still runs every time on fresh copies; not with migrate or trust). Real game saves (Pineapple Defense 400 B, Fancy 275 B, Apple Press 352 B), steady state per call, save-kit 2.6.0 / localForage, us: Chromium 156 0.55-0.6/2.4-3.45, 1.5-2/1.6-2.2, 2.65-5.5/1.95-2.6; Firefox 158 0.5/5.5-9, 2-2.5/5-7.5, 2-2.5/5-6; WebKitGTK 2.52.6 1/3-4.5, 2.5-3/2, 3.5-5/2.5. First load (new text each call, memory storage, Pineapple), 2.6.0/2.5.0: Chromium 4.7-5.6/8.5-9.3, Firefox 2.9-3.2/4.7-4.9, WebKitGTK 3.0-4.4/3.5-5.2. Still losing: Apple Press load in Chromium/WebKitGTK (its afterValidate alone ~5 us) and Apple Press save 1.5-2.2x. New test/load-paths.js: 90,000 random slot pairs under Node, Chromium and WebKit user agents, 4 loads each, same answers as 2.5.0. Names now come in stored order on the in-place path; the file uses object spread.

## 2.5.0 · API 2 · 2026-11-07

### Quick
save-kit-small.min.js added (create() without codes, big saves or the crash copy; terser, ASCII only, header kept).

### Deep
New save-kit-small.min.js (owner card): save-kit.js without codes, createLarge and the durable crash copy (lean.py --without codes,compact,nativeBase64,streamLimit,large,durable), minified with terser 5 (ASCII only, MIT header kept). For games that only use create(). test/min.js checks both minified files and runs the checks that apply to each. No code change to save-kit.js.

## 2.4.1 · API 2 · 2026-11-07

### Quick
save-kit.min.js added (terser, ASCII only, header kept); page-open comparison against localForage.

### Deep
New save-kit.min.js: the same code as save-kit.js, minified with terser 5 (-c passes=2 -m, ASCII only, MIT header kept); the 54 Node checks run on both files. Page open (script, create() and the first load of a 20 KB save, library inline in a fresh page, mean of 40 pages, ms, lower is better), save-kit.min.js / localForage 1.10.0 min with its localStorage driver: Chromium 155 5.47 / 8.31 (0.66x), Firefox 158 5.30 / 6.17 (0.86x), WebKitGTK 2.52.6 1.13 / 1.55 (0.73x). The readable save-kit.js: 6.10 / 6.38 / 1.57 ms (0.73x / 1.03x / 1.01x). No code change.

## 2.4.0 · API 2 · 2026-11-07

### Quick
Columns for createLarge now in Chromium-family browsers too (owner card 'Columns in Chromium too'). Chromium 155 ms 2.3.0 / 2.4.0: 20 MB save 97-100 / 79-82, load 100-116 / 80-113; 5 MB save 34-36 / 23-26; 1 MB save 10-11 / 7.5-8. Now faster than idb-keyval and localForage from 4 MB up in all 3 browsers, equal or faster below (WebKitGTK 0.8 MB load ties on its 1 ms clock).

### Deep
COLS flag removed: columns are written in every browser. The 2.2.0 Chromium test that kept rows ran on a build that parsed IndexedDB pieces as they arrived, which made the next Chromium save about 30% slower; the clean retest (3 runs each, tests/save-kit-large-browser.js ROUNDS=10) shows columns faster at every size. Full table, Chromium 155, ms ours / idb-keyval / localForage: 1 MB save 7.7 / 9.6 / 8.6, load 5.7 / 8.2 / 7.8; 5 MB save 23.5 / 36.4 / 38.4, load 21.7 / 33.5 / 32.9; 20 MB save 76.2 / 148.3 / 164, load 83.2 / 169.1 / 166.8. Equivalence: 133 cases (Chromium writer and reader) equal to 2.3.0 (which reads columns too); 43 large-save checks pass in all three browsers. Upgrade note: save-kit 2.1.0 or older cannot read column saves, now also when they were written in Chromium.

## 2.3.0 · API 2 · 2026-11-07

### Quick
create({ trust: true }) (off by default, owner card 'Add opt-in trust: true switch'): load returns the stored JSON as is (backup only when main is missing or not JSON), save writes without checks. Against localForage localStorage driver: 448 B load 0.16-0.54, save 0.33-0.68; 20 KB load 0.86-1.02, save 0.80-0.91.

### Deep
trust: true for create(). Owner card 11.07 10:45 AM ET. Skips schema, defaults, soundKeys refusal, migrate and afterValidate; still reads [names, counts] saves written by a checked Chromium kit (unpack with its checks), still falls back to the backup when the main slot is missing (readBackupWithoutMain) or not a JSON object. warm() works with it. Small A/B, tests/save-kit-small-browser.js with trust forced, ours/theirs vs localForage localStorage driver: WebKitGTK 2.52.6 448 B save 0.56 load 0.52, 20 KB save 0.84 load 1.02; Firefox 158 448 B 0.33 / 0.16, 20 KB 0.80 / 0.86; Chromium 155 448 B 0.68 / 0.54, 20 KB 0.91 / 1.01. The 20 KB load is the JSON.parse floor (microbench WebKit: trust load 108 us vs getItem + JSON.parse 108.5). Tried: trust saves in Chromium as unchecked [names, counts] - save 110 -> 183 us (Object.keys/values on big maps is slow in V8) and load no faster; dropped. Checks: 54 Node checks (new trust test), also with a Chromium user agent; 17 lean builds.

## 2.2.1 · API 2 · 2026-11-07

### Quick
WebKit create().load: the long-name text test is now a sampled scan (every 201st character) instead of a regular expression: about 19 us to 1 us on a 14 KB save; 20 KB kit.load 153-158 to 140-143 us; against localForage's localStorage driver 1.27x to 1.20x.

### Deep
longRun(t) replaces LONGKEY = /"[^"]{201}/ in parseSlot (JSC only). It answers exactly /[^"]{201}/ (300,000 random texts, 0 differ), a superset of the old test, so the fast values-only check is used only when no name can exceed 200 characters. Cost: WebKitGTK 2.52.6 regex 19.0 us vs sampled scan 1.3 us on 14 KB; worst case linear (stops at the first long run). Equivalence vs 2.2.0 under a WebKit user agent: 20,000 random loads and 4,000 long-name loads (names of 195-206 and up to 600 characters, broken counts), 0 differ. Small-save A/B (tests/save-kit-small-browser.js, WebKitGTK): 20 KB load vs localForage localStorage driver 1.20 (range 1.06-1.44). Profile of what is left: kit.load 140 us vs getItem + JSON.parse 106 us; save 34.5 us vs stringify + setItem 19.5 us, of which about 9.5 us is the counts check (Object.values of two 400-name maps). Also tried: column form for create() counts maps (helper, slower: rebuild costs more than the parse saves).

## 2.2.0 · API 2 · 2026-11-07

### Quick
Outside Chromium, createLarge stores an array of 10,000+ same-shape plain records (numbers, strings, true/false, null) as columns {k, c}: about 40% less text. WebKitGTK 20 MB load 0.70-0.77x, save 0.80-0.84x; Firefox 20 MB load 0.70x, save 0.73x; 5 MB load 0.7-0.8x. Chromium unchanged. 2.1.0 and older cannot read column saves.

### Deep
Columns for createLarge. Outside Chromium-family browsers an array field of 10,000+ entries that are all plain objects (constructor Object) with the same names in the same order and only number, string, boolean or null values is stored as {k: names, c: columns}; pieces saves (100,000+) do this per piece (piece f: 1), smaller arrays keep one columns piece inside the head record (rec.q), so still one read. load() rebuilds the same objects (same names, order, values). Refused as broken: short column, repeated or __proto__ name, wrong total, wrong save id. Chromium keeps rows: columns there made 20 MB saves 17-30% slower for an 8% faster load. Hidden cost found and avoided: reading pieces as they arrive (parse on arrival) made the NEXT Chromium save about 30% slower (JSON.stringify of the unrelated state 58-62 -> 73-78 ms); kept the old gather-then-parse order. Parse-on-arrival and asking for pieces with the head gave no gain in WebKit. Measured ms 2.1.0/2.2.0 (2 runs): WebKitGTK 2.52.6 20 MB load 111-116/78-89, save 72-75/58-63, 5 MB load 31/24-26; Firefox 158 20 MB load 143-156/102-109, save 148-150/104-113, 5 MB load 37-38/26-27; Chromium 155 20 MB 88-90/89-92 save, 93-99/93-98 load. Equivalence: 133 cases per browser (odd shapes, undefined, nested, Date, class, null-prototype, toJSON, holes, unicode, -0, NaN, integer-like names, damaged columns) equal to 2.1.0 in Chromium 155, Firefox 158, WebKitGTK 2.52.6; the pieces test (60 cases, WebKitGTK) equal; 43 large-save checks pass in all three. Upgrade note: save-kit 2.1.0 or older cannot read a save written as columns.

## 2.1.0 · API 2 · 2026-11-07

### Quick
New kit.warm() (off unless called) does the load early, so the next load() takes about 0.5 us (Chromium) to 1.5 us (WebKitGTK) instead of 85-140 us for 20 KB. Big createLarge saves (an array of 100,000+ entries) are stored in up to 8 pieces: 20 MB load 0.76x of the time in WebKitGTK, 0.90x in Chromium and Firefox; saves 0.63-0.99x.

### Deep
New kit.warm() (off unless called) does the load early, so the next load() takes about 0.5 us (Chromium) to 1.5 us (WebKitGTK) instead of 85-140 us for 20 KB. Big createLarge saves (an array of 100,000+ entries) are stored in up to 8 pieces: 20 MB load 0.76x of the time in WebKitGTK, 0.90x in Chromium and Firefox; saves 0.63-0.99x. Owner cards: Add it, off by default (warm); Yes, all browsers (pieces). Pieces patch from the helper thread Speed up save-kit big loads in WebKit. Upgrade note: save-kit 2.0.2 or older cannot read a big save written in pieces.

## 2.0.2 · API 2 · 2026-11-06

### Quick
WebKitGTK 2.52.6 20 KB load is about 7% faster in one page harness (128.5-132.5 to 120-121 us; helper harness 10-13%): when the save text holds no backslash and no 201-character quoted run, the counts check reads the values only.

### Deep
WebKitGTK 2.52.6 20 KB load is about 7% faster in one page harness (128.5-132.5 to 120-121 us; helper harness 10-13%): when the save text holds no backslash and no 201-character quoted run, the counts check reads the values only. Names are still checked: the text test proves no name is over 200 characters, and the three prototype names are looked up once. Chromium and Firefox paths unchanged. Patch from the research helper thread.

## 2.0.1 · API 2 · 2026-11-06

### Quick
Small loads skip a second walk of each counts map: 448 B load against localForage's localStorage driver in Chromium 155 went from 1.16-1.20x to 1.09-1.10x; same answers as 2.0.0.

### Deep
Small loads skip a second walk of each counts map: 448 B load against localForage's localStorage driver in Chromium 155 went from 1.16-1.20x to 1.09-1.10x; same answers as 2.0.0. The full counts loop now notes whether a map held a broken number (the same test as the backup check), so load() counts broken fields without walking the maps again.

## 2.0.0 · API 2 · 2026-11-06

### Quick
In Chromium-family browsers create() saves counts maps of 32 or more names as [names, counts]: a 20 KB save is now faster than localForage's localStorage driver (0.81x, was 1.25x), load 1.05x (was 1.39x). Older copies and save-kit-lite cannot read those saves.

### Deep
In Chromium-family browsers create() saves counts maps of 32 or more names as [names, counts]: a 20 KB save is now faster than localForage's localStorage driver (0.81x, was 1.25x), load 1.05x (was 1.39x). Older copies and save-kit-lite cannot read those saves. Every browser reads both shapes; the [names, counts] lists are checked entry by entry while the map is rebuilt (a repeated name keeps its first place and last count, as JSON.parse does), and anything off hands the ordinary checks a plain map. Firefox and WebKitGTK keep the object shape (rebuilding maps costs about 50 us there). Owner cards: Chromium only, 2.0.0 with API 2.

## 1.6.3 · API 1 · 2026-11-06

### Quick
A 20 KB load against localForage's localStorage driver went from 1.78 to 1.41x of its time in Chromium, 1.45 to 1.22 in Firefox and 2.03 to 1.41 in WebKitGTK; same answers.

### Deep
A 20 KB load against localForage's localStorage driver went from 1.78 to 1.41x of its time in Chromium, 1.45 to 1.22 in Firefox and 2.03 to 1.41 in WebKitGTK; same answers. A clean load now checks each counts map once (a map whose entries are all whole numbers in range keeps the parsed object, without a prototype) and skips the second scan that looked for damaged fields; any miss falls back to the old path. On WebKit the key loop uses for...in (about 12% faster there, about 7% slower in Chromium, so WebKit only). Tried and dropped: for...in everywhere.

## 1.6.2 · API 1 · 2026-11-06

### Quick
A 16 MB load with a raw field is 0.72x of the time in Chromium (120 to 87 ms) and 0.93x in WebKitGTK; Firefox unchanged within noise.

### Deep
A 16 MB load with a raw field is 0.72x of the time in Chromium (120 to 87 ms) and 0.93x in WebKitGTK; Firefox unchanged within noise. The depth check on the loaded raw field now uses for...in instead of Object.keys; the answers are the same.

## 1.6.1 · API 1 · 2026-11-05

### Quick
Faster loads, same answers.

### Deep
Faster loads, same answers. create().load: a 448-byte save loads 5 to 6% faster and a 20 KB save 6 to 15% faster (new over old, paired alternating runs, early-stop rule, ratio below 1 is faster: 448 B Chromium 0.94, Firefox 0.95, WebKitGTK 0.94; 20 KB Chromium 0.93, Firefox 0.85, WebKitGTK 0.87). Why: the two commonest field types (num, flag) are checked inside the loop instead of a call each, a field is read straight from a plain parsed object (the own-property call stays for names that also exist on Object.prototype and for objects with another prototype), and numbers and key names are tested with a subtraction and string compares instead of isFinite and an object lookup. createLarge().load: a save with no 'raw' field no longer scans the saved text for prototype-pollution names, and one with a raw field scans once with a regular expression instead of three indexOf passes (13 MB of text: 8.5 to 10 ms down to 2.2 to 3 ms in Chromium 155, Firefox 158 and WebKitGTK 2.52.6). Paired 16 MB load, new over old: Chromium 0.72 (noisy), Firefox 0.95, WebKitGTK 0.88; 1 MB and 4 MB: faster or inconclusive within noise, never slower than 5%. Same output: 52 module checks pass, 17 lean builds pass, 20,000 random inputs (inherited fields, objects with no prototype, field names like constructor and toString) validate to identical text in old and new. Not measured: a phone, Safari itself, saves that are mostly raw data.

## 1.6.0 · API 1 · 2026-10-31

### Quick
New file save-kit-lite.js (SaveKitLite): num, int, flag and str fields, main plus backup slot, refuses broken numbers, load, save, validate, clear. 1,811 bytes minified, 966 gzipped, against 3,978 and 1,847 for save-kit with every part cut. 7 Node checks, including 3,000 random damaged slots that give identical answers to create(). Speed against create() on a six-field save (lite/full): Chromium 155 save 0.98, load 0.91; Firefox 158 save 1.01, load 0.95; WebKitGTK 2.52.6 save 0.89, load 0.97; none slower than 5%. save-kit.js itself is unchanged except its version header.

## 1.5.2 · API 1 · 2026-10-31

### Quick
The check that every number in a counts list is sound (run on every save and load) now uses Object.values when the browser is WebKit (user agent has AppleWebKit and none of Chrome, Chromium, Edg, Firefox).

### Deep
The check that every number in a counts list is sound (run on every save and load) now uses Object.values when the browser is WebKit (user agent has AppleWebKit and none of Chrome, Chromium, Edg, Firefox). Object.values over 400 names: 4.5 us in WebKitGTK 2.52.6 against 19.7 us for Object.keys plus a loop; in Chromium 155 it is 34 against 12.8 and in Firefox 158 22 against 18, so the other browsers keep the old loop. Same answers (new Node case with a WebKit user agent: bad, negative, NaN and string values refused). Early-stop A/B rule, new/old time, WebKitGTK 2.52.6: 20 KB save 0.41 (0.35 to 0.50, noisy), 20 KB load 0.81 (0.79 to 0.91), unchanged 20 KB save 0.43; 448 B save 1.04 (inconclusive), 448 B load 1.29 (1.11 to 1.51, noisy), 448 B unchanged save 1.12 (1.08 to 1.20): a few microseconds slower on tiny saves. Chromium 155 and Firefox 158: all within noise (one Chromium 20 KB unchanged-save reading of 1.22 on code that is identical there). Cloud container, no noise guard.

## 1.5.1 · API 1 · 2026-10-31

### Quick
load() keeps a parsed counts map that is already clean (every entry a whole number from 1 to its cap, no prototype-pollution key, key under 201 characters, at most maxKeys entries, 32 or more entries) and drops its prototype instead of cop…

### Deep
load() keeps a parsed counts map that is already clean (every entry a whole number from 1 to its cap, no prototype-pollution key, key under 201 characters, at most maxKeys entries, 32 or more entries) and drops its prototype instead of copying it entry by entry. Anything less clean takes the old copy path, so results are identical (new test with 8 clean and dirty cases). 20 KB save (800 counts entries), load time new/old, early-stop A/B rule: Chromium 155 0.79 (0.79 to 0.81, 4 rounds), Firefox 158 0.82 (0.77 to 0.89), WebKitGTK 2.52.6 0.84 (0.78 to 0.88). 448 B save load new/old 1.00 (0.98 to 1.04, Chromium), 0.90 (Firefox), 1.10 inconclusive (1.00 to 1.21, WebKitGTK; the fast path only starts at 32 entries so this is noise). Save time unchanged (new/old 0.93 to 1.01 except one noisy WebKitGTK 1.20). Memory kept per 20 KB load in Chromium 155: 24,814 bytes old, 24,900 new (same; other browsers cannot measure). Cloud container.

## 1.5.0 · API 1 · 2026-10-31

### Quick
New option, off by default: createLarge skipUnchangedMs.

### Deep
New option, off by default: createLarge skipUnchangedMs. A save whose fields equal the last stored one resolves true without a write until that many ms pass; save(state, true) always writes; the stamp is kept beside the text. Unchanged 16 MB save, ms (normal / with the option): Chromium 155 222.8 / 95.6, Firefox 158 168 / 61, WebKitGTK 2.52.6 102 / 35; 5 MB 39.2 / 27.1, 43 / 23, 20 / 8 (cloud container, median of 14, no noise guard). Not zero because the text is still built to compare. Option off: same code path as 1.4.0 (Chromium read slower in one run, 222.8 vs 155 to 182 earlier, treated as noise).

## 1.4.0 · API 1 · 2026-10-31

### Quick
durable: true mirrors each save to IndexedDB (strict); recover() returns the newer copy after a crash. SaveKit.durableCopy(name) does the same for any text.

### Details
create({durable:true}) keeps the synchronous localStorage load. Each save is also put in IndexedDB with durability 'strict', newest only while a write runs. The record present at page open is read once before any write, so an early save cannot hide it. recover() compares the copy's stamp with the save load() returned (no parse when nothing was lost) and writes a newer copy back. flushed() resolves when the newest save is on disk. SaveKit.durableCopy(name) exposes the same copy for any text: write(text, seq), newer(seq), flushed(); a 3.9 MB text is on disk 11-25 ms after write() and newer() answers in 10-24 ms. Real crash test (SIGKILL after 8 s of saves every 100 ms): Chromium lost 29 of 80 saves in localStorage, Firefox 30; recover() lost 0 in both. Page cost within noise; copy on disk 2 ms (2 KB) to 8-12 ms (200 KB) later. lean.py part 'durable'.

### Deep
New opt-in durable option with recover() and flushed(), plus SaveKit.durableCopy() for any text: saves survive a browser crash.

## 1.3.1 · API 1 · 2026-10-30

### Quick
Raw-field load prefilter (research thread brief A, 2026.10.31): when a slot's text has no __proto__/constructor/prototype and nesting is at most 32 deep, raw fields reuse JSON.parse objects instead of deep copy + scrub.

### Deep
Raw-field load prefilter (research thread brief A, 2026.10.31): when a slot's text has no __proto__/constructor/prototype and nesting is at most 32 deep, raw fields reuse JSON.parse objects instead of deep copy + scrub. Load time per call, 2 runs, old->new us: Chromium small raw 13.9->6.1, medium 196->82, large 2020->810; Firefox 18.7->6.0, 225->67, 2450->750; WebKitGTK 17.6->7.9, 264->107, 2450->1100. Saves without raw fields: prefilter skipped (0.92-1.00x). Same clean state on all cases; test/raw-equivalence.js compares against 1.3.0 (poisoned keys, 40-deep, migrate, afterValidate). Note: afterValidate's raw and clean may share raw-field objects.

## 1.3.0 · API 1 · 2026-10-30

### Quick
New SaveKit.createLarge(): big saves in IndexedDB with a backup slot and an optional cross-tab lock. Up to 4x faster than idb-keyval and localForage on 16 MB; slower in a few cases (README). create() is unchanged.

### Deep
New, off unless used: SaveKit.createLarge() for saves of a few MB and up (localStorage holds about 5 MB per site). Stores the JSON text and its length in an IndexedDB main slot and backup slot in one transaction; load() falls back to the other slot when a slot is cut short or not a JSON object; a broken number refuses the save; quick saves in a row write only the newest; lock:true lets one tab write (claim(true) takes over, onLost tells the old holder); onOtherTab uses a BroadcastChannel; raw fields skip the deep copy when the text names no __proto__, constructor or prototype key. A 32-bit check of our own was built and dropped: it cost 8 to 54 ms on 16 MB (JSON text 16 MB: encode 54 ms, check 8 ms in Chromium 155) and the save was 2x slower than idb-keyval with it. Speed against idb-keyval 6.3.0 and localForage 1.10.0, ms for the whole call, median of 14 over two passes, cloud container, no noise guard (ours / idb-keyval / localForage): 16 MB save Chromium 155 182.5 / 190.6 / 174.4, Firefox 158 191 / 405 / 441, WebKitGTK 2.52.6 102 / 375 / 405; 16 MB load Chromium 126.6 / 224.5 / 206.3, Firefox 199 / 389 / 386, WebKitGTK 157 / 130 / 167; 4 MB save Chromium 36.6 / 41.0 / 46.9, Firefox 41 / 91 / 90, WebKitGTK 26 / 79 / 73; 4 MB load Chromium 27.5 / 39.5 / 34.8, Firefox 40 / 97 / 95, WebKitGTK 39 / 34 / 35. Slower: Chromium 0.8 MB save (11.6 vs 9.4 ms), Chromium 16 MB save 5% slower than localForage, WebKitGTK loads 15 to 22% slower than idb-keyval (6% faster than localForage at 16 MB). The old create() is unchanged: node test 45 of 45 and all 16 lean builds pass; lean.py gained the part large (file 37,123 bytes with comments, 26,321 without large). Not measured: minified size, phones, a laptop.

## 1.2.2 · API 1 · 2026-10-27

### Quick
A zero limit in a schema now means zero: max 0 or maxKeys 0 rejects nonempty text and count entries.

## 1.2.1 · API 1 · 2026-10-17

### Quick
Loading and saving is a little faster. Nothing a game sees changes.

### Deep
Speed only; nothing a game sees changes. The field rules (the schema) were read again for every save and load; they are now read once when the kit is made. One game-sized save (13 fields and 3 lists, like Apple Press), smaller is better, old to new: a small save (448 bytes) loads 1.40x as fast in Chromium (4.54 to 3.24 microseconds), 1.65x in Firefox (4.3 to 2.6), 1.72x in WebKitGTK (3.35 to 1.95) and 1.73x in GNOME Web (3.55 to 2.05); a medium save (about 2.5 KB) loads 1.07x, 1.54x, 1.20x and 1.17x as fast in the same four; saving a small one is 1.05 to 1.20x as fast; a large save (about 25 KB, far beyond a real game) is within 4% either way because its time is the real checking of 2,000 list entries, not the rules. The same stored text and the same loaded save came out of the old and new file in all four browsers and in Node, and 0 of 4,000 random saves differed. Size cost (terser 5.51.2 -c passes=2 -m): 12,475 to 12,725 bytes minified (+250, about 2%) and 5,296 to 5,409 gzipped (+113); the readable file goes from 26,506 to 27,186 bytes.

## 1.2.0 · API 1 · 2026-10-17

### Quick
Six new options (all off unless given) so a game with saves already in the wild can move to save-kit, including support for old save-code endings.

### Deep
Six new options, all off unless given, so a game with saves already in the wild can move to save-kit: codeCheck (write and read the 8-hex ending Fancy the Banana's old codes use, or the base-36 ending without padding Apple Press's use; the default ending is unchanged), backupKey (name of the backup slot), damagedKey (keeps main-slot text that could not be used), readBackupWithoutMain:false (an empty main slot never brings back a leftover backup), afterValidate(clean, raw) (the game's own checks after the schema, in load, importCode and onOtherTab; may change, replace or refuse the save), and stamp (name of the timestamp field instead of seen). New tool lean.py makes a smaller file without the parts a game does not use: with the parts Fancy the Banana needs the file is 6,341 bytes instead of 8,894 (29% smaller, minified with terser 5.36.0), with Apple Press's set 6,281 (29% smaller); the full file grew by 558 bytes for the new options (8,336 in 1.1.0, 8,894 now; smaller is better). Same behavior as 1.1.0 when no new option is given (all 35 old checks pass, plus 8 new ones).

## 1.1.0 · API 1 · 2026-10-17

### Quick
Two fixes: default values are now copied for each state, and a default for counts is used when the field is missing. Loading is about a third faster or more.

### Deep
Two fixes: a "raw" default is now copied for each state (before, editing the state edited the defaults, so a later reset gave back the edited data), and a "counts" default is now used when the field is missing (before it was ignored and started empty). load() reads the backup slot only when the main slot is missing or has a broken number: about 37% less time to load a 500-name save in Chromium (210 to 133 microseconds), 28% in Firefox (97 to 70) and 36% in WebKitGTK (323 to 207), and about 38% to 50% less for a 20-name save (medians of 5 runs, 3 in WebKitGTK). Exporting and importing a code ask the browser once whether compression exists instead of building two streams each time: in Chromium about 30% less per call (export 3.2 to 2.2 ms, import 1.2 to 0.7 ms for a 20-name save), no change in WebKitGTK. New: kit.onOtherTab(cb) tells a tab when another tab of the same site wrote or cleared the save (checked with a real second page in all three browsers) so an old tab can stop overwriting newer progress; kit.persist() asks the browser to keep the storage (Chromium answers false by itself, Firefox 158 asks the player and waits, WebKitGTK 2.52.6 has no persist and answers false); options version + migrate upgrade old saves and codes; skipUnchangedMs skips rewriting a save that did not change (40 unchanged saves make 1 storage write instead of 40, same in all three browsers; default off); compactCodes makes shorter codes (a 5-field save went from 116 to 48 characters, 59% shorter; a 20-name save about 9% shorter, a 500-name save about 1%; default off). The file grew from 9,292 to 11,245 bytes minified (4,036 to 4,771 gzipped). The module test also no longer fails about 1 run in 15 (it compared a code letter that depends on the clock). The API is unchanged and every new option is off unless you set it.

## 1.0.0 · API 1 · 2026-10-16

### Quick
First labeled version. Nothing in the code changed.

### Deep
First labeled version. Nothing in the code changed; everything under "Before version labels" is already in it.

## Version-to-version numbers moved from the README (2026-11-08)

- 20 KB, ours/theirs against localForage's localStorage driver, Chromium 155: save 1.25 to 0.81 (now faster), load 1.39 to 1.05 (about even).
- Since 1.6.3, a 20 KB load against localForage's localStorage driver (which checks nothing) went from 1.78 to 1.41x of its time in Chromium 155, 1.45 to 1.22 in Firefox 158 and 2.03 to 1.41 in WebKitGTK 2.52.6 (early-stop rule; `JSON.parse` alone is about two thirds of the load). It is still slower there; the rest is the per-key checks.
- Since 1.6.1 (13 MB of text: 8.5 to 10 ms down to 2.2 to 3 ms)
- Since 1.6.1: 16 MB load, new over old, paired runs: Chromium 0.72 (noisy), Firefox 0.95, WebKitGTK 0.88.
