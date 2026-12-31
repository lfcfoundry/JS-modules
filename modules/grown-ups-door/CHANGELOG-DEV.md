# grown-ups-door developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 1.1.0 · API 1 · 2026-12-31

### Quick
The door now opens above a page's own pop-ups, and a guarded link cannot be opened around it with a middle click, a long press or 'open in new tab'.

### Details
The door is a real dialog element. A guarded link has no address until the task is done; it stays a link for the keyboard and for screen readers. Pages that style a:link should style plain a for guarded links.

### Deep
Uses showModal. Links lose their href until the pass and get it back afterwards; destroy() restores them. New browser checks for all of this.

## 1.0.1 · API 1 · 2026-10-31

### Quick
Characters above U+00FF in the source are written as \uXXXX escapes (the same strings at run time), so the file is Latin-1 only.

### Deep
Characters above U+00FF in the source are written as \uXXXX escapes (the same strings at run time), so the file is Latin-1 only. Browsers store a script's text at 1 byte per character only when every character is at most U+00FF; research round 33 measured 9% less renderer memory for Netflow Map in Chromium once its whole file was Latin-1. Tests pass.

## 1.0.0 · API 1 · 2026-10-17

### Quick
New module: buttons and links ask for a short task first (hold a round button, then drag an item to a target). It is a speed bump for small children, not security.

### Deep
New module, cut from Apple Press's Grown-ups door. Buttons and links you point it at ask for a short task first: hold a round button for 3 seconds, then drag the item into the target (or tap the item, then the target; the keyboard works). After a pass the controls stay open for 2 minutes. It is a speed bump for small children, not security. Changed from the Apple Press original, which guarded three fixed controls with a fixed apple and basket: the guarded controls (`guard`), the art, every sentence, the hold time and open time are options; a guarded link shows an "Open ..." link after the task instead of being followed; new `ask()`, `lock()`, `destroy()`, `onOpen`, `onPass`, a Tab trap inside the door and a `skip` switch for tests. 15 KB (5.2 KB gzipped). Real-browser check in Firefox 158 and ungoogled Chromium 155 covers 10 situations: early lift, sliding off the button, hold then drag, tap then tap, keyboard only, Escape and focus, a guarded link, touch, the open time running out, and a key press on a guarded button.
