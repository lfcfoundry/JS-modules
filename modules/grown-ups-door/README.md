# grown-ups-door

**Version 1.1.0 · API 1**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

A short task a young child will not finish, placed in front of buttons a grown-up should press (start over, save and load, links out). 6.2 KB gzipped.

- Hold a round button for 3 seconds, then drag an item to a target (tap or keyboard also work).
- Once passed, the guarded controls stay open for 2 minutes.
- It is a speed bump, not security, and not a legal age check.

## Why it exists

Children's games have buttons that erase progress or leave for the web, and a child presses anything that glows. A hold-and-drag task needs no reading or math and is easy for adults. Apple's Kids category asks for this kind of "adult-level task".

**Where it helps**

- Reset and delete buttons in kids' games.
- Links that leave the game.
- Settings parents should change, not children.

**Not for:** real security; anyone who can read the page can get past it.

## Try it and test it
**Test it:** `node tests/pieces-browser.js` (hold, early lift, sliding off, drag, tap then tap, keyboard only, Escape and focus, links, middle click, a door above an open pop-up, touch, and the open time running out; Firefox 158 and ungoogled Chromium 155). **Try it:** `demo.html`.

## Use
```js
var door = GrownUpsDoor.attach({
  guard: "#reset, #saveBtn, .more-games a",     // a selector (or a function(el) that says yes or no): clicks on these ask for the task first
  texts: { itemName: "Apple", targetName: "Basket", drag: "Drag the apple into the basket. Or tap the apple, then tap the basket." },
  itemHtml: "<svg>...</svg>", targetHtml: "<svg>...</svg>"      // your own art (default: a plain red fruit and a basket)
});
door.isOpen();   // true while a pass is still good
door.lock();     // forget the pass now
door.destroy();  // remove the door and its listeners
```
- **How it guards:** one click listener on the page, in the capture phase. A click on a guarded control shows the door instead and stops the click; when the task is passed the original button is clicked for you. A guarded **link** is not followed (a pop-up opened later by a script can be blocked by the browser): the door shows an "Open ..." link after the task, and the grown-up taps that.
- **Links before the task:** a guarded link has no address until the task is done, so a middle click, a long press and "open in new tab" find nothing to open. It keeps its place for the keyboard and for screen readers (it is still announced as a link), and the address comes back when the task is passed and goes away again after `openMs`. `destroy()` gives every address back. If your styles use `a:link`, use plain `a` for guarded links, because a link without an address does not match `:link`.
- **Above your own pop-ups:** the door is a real `<dialog>`, so it opens on top of a page's own open `<dialog>`.
- **The task:** hold 3 seconds (letting go early, sliding more than 24 pixels off the button, a canceled touch, or hiding the page starts the hold over); then drag the item to the target (the target is 10 pixels more forgiving than it looks), or tap the item and then the target. Space or Enter holds, and Space, Enter or a tap picks and drops, so a keyboard or switch user can finish it. Escape, "Not now" or a tap outside closes it and gives the focus back to the control that was pressed; Tab stays inside the door.
- **Options:** `holdMs` (3000), `openMs` (120000: how long a pass stays good), `texts` (every sentence; `title`, `hold`, `drag`, `notNow`, `itemName`, `targetName`, `opened`, and the functions `whyButton(name)`, `whyLink(name)`, `openLink(name)`), `nameOf(el)` (what the door calls the control; default its `data-door-name`, text or aria-label), `skip` (a boolean or function that turns the door off, for automated tests), `onOpen(pending)`, `onPass(pending)`, `root` (where to put the door).
- **Methods:** `isOpen()`, `isShown()`, `ask(control)` (show it from your own code; returns false when it is already open, so go ahead), `lock()`, `close()`, `destroy()`.
- **Looks:** the box takes `--gud-bg`, `--gud-text` and `--gud-accent` from your page's CSS, follows the dark color scheme and the focus ring is visible. The stylesheet is added once, with class names starting `gud`.

## How it compares
I found no maintained standalone web library for a parental gate, so the real alternatives are the two hand-written tasks games usually use. This module is larger than either, needs no reading, and is still only a speed bump. Speed in browsers: not applicable to the task (the hold is 3 seconds by design) and the code was not timed.

| Alternative | Size (smaller is better) | Speed (faster is better) | Features | Where it wins / loses |
|---|---|---|---|---|
| A math question by hand | a few lines | not measured | needs reading and arithmetic | Wins on size. Loses: it needs reading and arithmetic, which an older child can do. |
| "Type the word shown" by hand | a few lines | not measured | needs reading | Wins on size. Loses: same need to read. |
| A parental-gate package from npm (the one search found a React Native package, version 0.1.1, 2023; one search, not exhaustive) | not measured | not measured | for React Native, not the web | Not usable on a web page. |
| **grown-ups-door 1.1.0** | 18 KB as written with comments and stylesheet, 6.2 KB gzipped (minified: not measured) | not measured | hold then drag or tap, keyboard works, guarded links, pass stays open for 2 minutes, replaceable art and text | see below |

Where it loses:
- Larger than a hand-written question (18 KB as written against a few lines), and a determined older child can still get past it: a speed bump, not security.
- Not a legal age check and not a guarantee of meeting any store's rules for children's apps.
- Not tried with a screen reader or on a real phone; the checks run in real browsers only.
- Not measured: speed in any browser, the minified size, and the size of other approaches.

## Limits
- Not security and not a legal compliance product (see above). Nothing is stored: the pass lives only in the page's memory, so a reload locks it again.
- It can only guard what you point it at, and a keyboard shortcut or script in your own code that does the same thing has to be sent through `ask()` too.
- A link that your page adds later is caught when someone first points at it, touches it or moves the focus to it. A screen reader that lists links without focusing them can see its address until then.
- The hold uses pointer events and `requestAnimationFrame`; a page that is frozen for seconds can make the hold complete late. Hiding the page starts the hold over.
- Assistive technology: the door is a labeled modal dialog and works from the keyboard; it has not been tried with a screen reader.
- Real phones were not available for this check. Touch was driven by the browsers' own test drivers in Chromium and Firefox, not a hand on a screen.

## See it in action

Used right now in [Apple Press](https://lfcfoundry.github.io/apple-press/play/). Checked in each app's shipped file on its main branch on 2026.10.29. The module's own page is `demo.html` in this folder.

## Prior art and credits
- Apple's Kids category page (above) names parental gates as a requirement, with the example of tasks "an adult can do"; it leaves the design to you.
- I found no maintained standalone web library for this: an npm search for "parental gate" returned a React Native package at version 0.1.1 (2023) and unrelated results (one search, not exhaustive).
- The common alternatives are a math question or "type the word shown", which need reading. The hold-and-drag task needs neither.

Credits, what was taken from others:
- Apple's page on the Kids category: the wording "adult-level tasks that must be completed in order to continue" is quoted in "Why"; Apple's page names parental gates as a requirement and leaves the design to you. Quoted for context, no code.
- The module is cut from Apple Press's Grown-ups door (same maker, LFC Foundry), with the apple art made replaceable.
- The math-question and typed-word gates: common ideas, no code.
No code from others; the ideas above are theirs.

## For AI agents
Attach it once, early, and guard only the controls that erase progress or leave the page. Say in the page that it is a speed bump. Do not use it to claim a game is "safe for kids" or compliant with a children's privacy law. Keep `skip` for automated tests and turn it off in the shipped page.
