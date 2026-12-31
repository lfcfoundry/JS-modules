# spotlight-tour

**Version 1.1.1 · API 1**

**Tested in:** tests/pieces-browser.js spotlight-tour one browser at a time on 2026-10-24: ungoogled Chromium 155.0.8059.39-1, Firefox 158.0, WebKitGTK 2.52.6, all passed (new check: scroll and resize listeners exist only while the tour is open); finger scroll under an open tour on a midrange phone (Android, Chrome 155), window drift 0.0 px; not tried with a screen reader

## What it is and how it works

A short guided tour of a page: one dimmed layer, a bright window over the current part, and a card with Skip, Back and Next. 4.9 KB gzipped.

- The window is measured live, so it follows scrolling and resizing.
- It remembers that a visitor has seen the tour.
- It can give a finishing gift once, only to people who reach the end.

## Why it exists

A first visit is the one chance to explain a page, and long tours get skipped. Keeping "seen" apart from "gift given" lets the tour come back on request without giving the gift twice.

**Where it helps**

- First-time tours in games and apps.
- Pointing out new features after an update.
- Help that can be replayed any time.

**Not for:** several tours or pop-ups at once.

## Try it and test it
**Test it:** `node modules/spotlight-tour/test/run.js` (5 checks on where the window and card go) and `node tests/pieces-browser.js` (the whole tour in Firefox 158 and ungoogled Chromium 155: opens once, window over the part, Back, Skip, Escape, Tab, `#tour`, the gift, scrolling to a far part, blocked storage). **Try it:** `demo.html`.

## Use
The shortest version: a list of steps, then start it.
```js
SpotlightTour.create({ steps: [{ title: "Welcome!", text: "A short look around." }, { target: "#bigButton", title: "The big button", text: "Tap it." }] }).start();
```
The full set of options:
```js
var tour = SpotlightTour.create({
  key: "mygame-tour",              // remembers "seen" (localStorage)
  giftKey: "mygame-tourgift",      // remembers "gift given", separately
  steps: [
    { title: "Welcome!", text: "This is a short look around.", button: "Show me!" },     // no target: a centered card, no window
    { target: "#bigButton", title: "The big button", text: "Tap it." },                  // a selector, an element, or a function that finds it
    { target: function () { return firstUpgrade(); }, title: "Upgrades", text: "These make your game better." },
    { title: "Ready?", text: "Now go and play!", button: "Let's go!" }
  ],
  onGift: function () { giveTheGift(); }
});
tour.maybeStart();      // once for a new visitor; always when the address ends in #tour; never for an address matching blockHash
tour.start();           // always (a "Show me around" button)
```
- **Steps** can also be a function that returns the list when the tour starts, so the text can use live numbers. The first step is a welcome without a step number ("Step 1 of 5" counts from the second step; `welcome: false` numbers every step). `Back` shows from the third step on, so nobody goes back into the welcome.
- **Seen and gift are remembered separately.** Closing the tour any way (Skip, Escape, finishing) marks it seen. Only finishing gives the gift, once per browser: `onGift` runs `giftDelayMs` (700) after the tour closes, and never again, even if the visitor takes the tour twice. `tour.reset()` forgets "seen", `tour.reset('gift')` forgets the gift and `tour.reset('all')` both.
- **`maybeStart` options:** `autoStart()` (return false to hold it back, for example for a player with a saved game), `forceHash` (default `#tour`, for testing), `blockHash` (a RegExp of addresses that must never show it).
- **Other options:** `texts` (`next`, `back`, `skip`, `welcome`, `done`, `step(i, n)`), `topOffset` (room for a sticky bar when scrolling a tall part into view, default 120), `scroll: false`, `still` (true to turn the sliding off; it is off already for "reduce motion"), `onStep(i, step)`, `onClose(finished)`, `storage`, `root`.
- **Methods:** `start`, `maybeStart`, `seen`, `giftGiven`, `reset`, `isOpen`, `goTo(n)`, `close`, `destroy`.
- **Keyboard:** Escape skips; Tab stays on the card's buttons; focus goes back to what had it when the tour closes. The card is a native modal `<dialog>` (opened with `showModal`): it sits in the browser's top layer, so a page's own pop-ups cannot cover it, the page behind cannot take keyboard focus, and the browser's own close request (Escape, the Android back button) ends the tour. `tour.element` is that `<dialog>`; it is open when `tour.element.open` is true. A browser without `<dialog>` gets a fixed full-screen layer instead (not tested). Colors come from `--stt-bg`, `--stt-text`, `--stt-accent` and follow the dark color scheme.
- `SpotlightTour.layout(targetBox, cardSize, viewSize, margin)` is the placing math on its own: the card goes below the part, else above it, else at the bottom with the window shrunk to fit above it; a part with less than 20 pixels showing counts as no part.

## How it compares
About 23% of the size of driver.js, the closest match (7.1 KB against 31.0 KB minified with stylesheets; smaller is better), and MIT where Shepherd.js and Intro.js are AGPL-3.0, but it has far fewer features: it is made for a short first-time tour with "seen" and a finishing gift built in. Measured against all three on one page with eight targets and a six-step tour: spotlight-tour moves to the next step 2.7 to 3.8 times as fast in Chromium and WebKitGTK (0.4 ms against 1.2 to 1.5 in Chromium) and runs the whole six steps 2.0 to 2.7 times as fast; in Firefox it is 1.3 to 1.5 times as fast over a whole tour (11.2 ms against 14.6 to 17.2), which sits near that browser's 1 ms clock steps.

<!-- title: spotlight-tour moves to the next step about 3 times faster than the other tour libraries -->
<!-- chart: libs=rows use=1,2,3 part=0 browsers=1 short=1 us=spotlight unit=ms label=First_start -->
<!-- chart: libs=rows use=1,2,3 part=1 browsers=1 short=1 us=spotlight unit=ms label=Next_step -->
<!-- chart: libs=rows use=1,2,3 part=2 browsers=1 short=1 us=spotlight unit=ms label=Whole_tour -->
| Six-step tour, ms, medians of 5 fresh pages x 11 tours (smaller is better) | Chromium 155 | Firefox 158 (mean of 39 tours) | WebKitGTK 2.52.6 |
|---|---|---|---|
| spotlight-tour: first start / next step / whole tour | 8.5 / 0.4 / 3.5 | 11.0 / 1.9 / 11.2 | 4.0 / 0.6 / 5.0 |
| driver.js 1.10.2 | 10.1 / 1.2 / 7.8 | 13.0 / 2.6 / 14.6 | 3.0 / 1.8 / 11.0 |
| Shepherd.js 15.3.0 | 11.3 / 1.4 / 9.3 | 11.0 / 2.9 / 17.2 | 5.0 / 1.6 / 10.0 |
| Intro.js 8.6.0 | 10.4 / 1.5 / 9.5 | 11.0 / 2.6 / 15.0 | 6.0 / 1.8 / 11.0 |

Each number is the work from the call to the card being in the page and laid out (one timer tick waited so Shepherd's positioning promises finish), animation off for the libraries that have a switch; WebKitGTK and Firefox clocks step 1 ms and WebKitGTK showed whole milliseconds, so read differences under 1 ms there as ties. Tool: `tests/compare/spotlight-tour-compare-browser.js`. Not measured: a phone, scrolling cost of the others, long tours, pages with hundreds of targets.

| Alternative | Size (smaller is better) | Speed (faster is better) | Features | Where it wins / loses |
|---|---|---|---|---|
| [driver.js](https://github.com/kamranahmedse/driver.js) 1.10.2 (MIT) | 27.6 KB minified (7.9 KB gzipped) plus a 3.3 KB stylesheet (1.1 KB gzipped): 31.0 KB and 9.0 KB together (terser, comments stripped) | next step 3.0 times slower than spotlight-tour in Chromium and in WebKitGTK; whole tour 2.2 times in both (charts above) | popover positioning, hints, checklist, arrow keys, waiting for a part to appear, skipping a missing part, progress dots, clicking the highlighted part; whether it remembers who has seen a tour or gives a finishing gift: not checked | Wins on features. Loses on size. Use it when you need those features. |
| [Shepherd.js](https://github.com/shipshapecode/shepherd) 15.3.0 (AGPL-3.0 on npm) | 45.4 KB minified (15.5 KB gzipped) plus a 3.4 KB stylesheet (1.0 KB gzipped) with its two packages bundled: 48.8 KB and 16.5 KB together | next step 3.5 times slower in Chromium and 2.7 in WebKitGTK; whole tour 2.7 and 2.0 times (charts above) | not checked | AGPL-3.0 asks anyone who serves a modified or combined version over a network to publish the source, which does not fit a page you want to keep under MIT. |
| [Intro.js](https://github.com/usablica/intro.js) 8.6.0 (AGPL-3.0 on npm) | 73.0 KB minified (20.0 KB gzipped) plus an 8.5 KB stylesheet (1.9 KB gzipped): 81.6 KB and 21.9 KB together | next step 3.8 times slower in Chromium and 3.0 in WebKitGTK; whole tour 2.7 and 2.2 times (charts above) | not checked | Same license issue. |
| **spotlight-tour 1.1.1** | 7.1 KB minified, 3.1 KB gzipped, stylesheet included (same minifier and method as the rows above; the figure with the license comment kept is 8.1 KB and 3.6 KB) | next step 0.4 ms in Chromium; scrolling with the tour open: about 75 ms of browser work per second on a phone-size screen and 76 on a desktop-size screen in ungoogled-chromium 155.0.8059.39-1 (lower is better; the other libraries were not measured for scrolling) | seen and gift remembered separately, `#tour` address, native `<dialog>`, window follows scrolling and reflow, MIT | see below |

Licenses of Shepherd.js and Intro.js checked 2026-10-17.

Where it loses:
- Far fewer features than driver.js: no arrow-key stepping, no waiting for a part to appear, no skipping of a missing part, no progress dots, no per-step window padding.
- The bright window is a rectangle around the part (6 pixels larger), and the part itself cannot be clicked while the tour is open.
- Text is plain text (no HTML or links inside steps); one tour at a time.
- Tried by hand on a midrange phone (Android, Chrome 155) on 2026-10-24: finger scrolling with the tour open kept the bright window on the part (0.0 px drift over 259 frames), buttons 40 px. Not tried with a screen reader. The scroll timings are from Chromium only.
- Not measured: speed against any other library, and the sizes of Shepherd.js and Intro.js.

## Limits
- One tour at a time; it does not stack with other pop-ups, so close yours before starting it.
- The bright window is a rectangle around the part's box (6 pixels larger), and the part itself cannot be clicked while the tour is open.
- A part inside a scrolling box is scrolled into view (nearest edge), and the window follows the part when the page reflows (an image loads, a block above grows). A part that moves by animation is followed only as fast as the browser reports size changes.
- Text is set as plain text (`textContent`), so no HTML or links inside steps.
- Tried by hand on a midrange phone (Android, Chrome 155) on 2026-10-24: finger scrolling with the tour open kept the bright window on the part (0.0 px drift over 259 frames), buttons 40 px. Not tried with a screen reader.

## See it in action

Used right now in [Apple Press](https://lfcfoundry.github.io/apple-press/play/). Checked in each app's shipped file on its main branch on 2026.10.29. The module's own page is `demo.html` in this folder.

## Prior art and credits
- [driver.js](https://github.com/kamranahmedse/driver.js) (MIT, 1.10.1): the closest match: a small, well-liked highlighter and tour library, 26.9 KB as one script (7.7 KB gzipped) plus a 1 KB (gzipped) stylesheet. It has more features (popover positioning, hints, a checklist). I did not check whether it remembers who has seen a tour or gives a finishing gift. Use it when you need those features.
- [Shepherd.js](https://github.com/shipshapecode/shepherd) 15.3.0 and [Intro.js](https://github.com/usablica/intro.js) 8.6.0 are the other well-known choices. Both are licensed **AGPL-3.0** on npm (checked 2026-10-17), which asks anyone who serves a modified or combined version over a network to publish the source; that does not fit a page you want to keep under MIT. Shepherd also pulls in two packages.
- This module is smaller and has the first-time pieces built in (seen, gift once, `#tour`); it has only what a short first-time tour needs.

Credits, what was taken from others:
- Cut from Apple Press's first-time tour (same maker, LFC Foundry), with the game's own steps taken out.
- driver.js (MIT), Shepherd.js (AGPL-3.0) and Intro.js (AGPL-3.0): compared only. No code from any of them was copied.
- The native `<dialog>` element and `showModal()`: browser features used as written in MDN; no code.
No code from others; the ideas above are theirs.

## For AI agents
Write steps in plain words for the audience (a child's tour is short sentences). Give each step a `target` that exists when the step shows, or leave it out for a centered card. Wire `onGift` to the game's reward and let the module remember it; do not remember it yourself. Call `maybeStart` once after your title screen or first paint; use `autoStart` to keep it from interrupting a returning player.
