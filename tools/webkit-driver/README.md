# webkit-driver

**Version 1.5.1 · API 1**

**Tested in:** WebKitGTK 2.54.5

## What it is and how it works

A Node file with no dependencies that starts WebKitGTK (the nearest thing to Safari on Linux) and gives you the common page controls Playwright and Puppeteer give.

- It starts `WebKitWebDriver`, the WebDriver program WebKitGTK ships.
- Each call is sent over plain HTTP in the W3C WebDriver protocol.
- `goto`, `evaluate`, mouse, keyboard, screenshots and page errors work as you would expect.

## Why it exists

Playwright and Puppeteer cannot drive WebKitGTK, and Playwright's own WebKit build often cannot be downloaded. WebKitGTK already ships a WebDriver; this file speaks to it.

**Where it helps**

- Testing Safari-like behavior on Linux.
- Adding a third browser to existing checks.
- Screenshots in a WebKit engine.

**Not for:** real graphics speed or iPhone-only problems; WebKitGTK is not Safari.

## Try it and test it
**Test it:** `node tools/webkit-driver/test/run.js` (no browser, 7 checks) and `node tools/webkit-driver/test/webkit.js` (17 checks against a real browser; run with the pinned WebKitGTK version from the `browsers` branch). `node tools/webkit-driver/test/stuck-mouse.js` checks the switch to script events with a driver that goes silent.

## Quick start

```js
var WD = require('./webkit-driver.js');
var b = await WD.launch({ width: 1280, height: 800 });
console.log(b.version);                                       // "MiniBrowser 2.54.5"
var p = b.page;
p.on('pageerror', function (e) { console.log('page error', e.message); });
await p.goto('file:///path/to/page.html');
await p.waitForFunction(function () { return window.ready; }, null, { timeout: 20000 });
var n = await p.evaluate(function (x) { return document.querySelectorAll('li').length + x; }, 2);
await p.mouse.click(120, 120); await p.keyboard.press('Escape');
await p.screenshot({ path: 'shot.png' });
await b.close();
```

It needs `WebKitWebDriver` on the machine, plus `xvfb-run` and `dbus-run-session` when there is no screen (a cloud container). The knowledge base's `browsers` setup installs the pinned WebKitGTK 2.54.5 build under `/opt/wk254` and links its driver at `/usr/local/bin/WebKitWebDriver`; set `LD_LIBRARY_PATH=/opt/wk254/lib` when running it. `/usr/bin/WebKitWebDriver` remains the explicit 2.52.6 fallback.

## API

- `launch(opts)` resolves to `{ page, version, inputMode, close() }`. Options: `browser` (`'webkitgtk'`), `width`, `height` (default 1280 x 800), `timeout` (how long one page script may run, default 600000 ms), `driver` and `binary` (paths), `xvfb` (default: only when there is no `DISPLAY`), `port`, `input`, and four that are off by default:
  - `input` (since 1.5.0, `'auto'` by default): `launch` tries one mouse move. Some builds of WebKitGTK 2.54.5 never answer it and then answer nothing else; `launch` waits 5 seconds, starts the browser again and sends mouse and wheel events by script (`inputMode` says `'script-pointer'`; keys stay real). Such events are untrusted, so a page that insists on real ones will not react. `'script'` skips the wait on a machine known to do this, and so does the environment variable `WEBKIT_DRIVER_INPUT=script`. `'webdriver'` never switches.
  - `deviceScaleFactor` (whole numbers only): the page sees `devicePixelRatio` 2 with the same page area.
  - `colorScheme: 'dark'`: `prefers-color-scheme: dark` becomes true.
  - `reducedMotion: true`: `prefers-reduced-motion: reduce` becomes true.
  - `serve` (`true` serves the current folder, or give a folder path): `goto('file:///...')` for a file under that folder is loaded over `http://127.0.0.1` through a small local web server, so errors thrown while the page loads are reported with their real text. Two things change: the page's origin is `http://127.0.0.1:...`, so `localStorage` is not shared with `file://`; and a page whose security policy only allows hashed or nonce scripts would block the hook that reports errors. `close()` ends the driver and the whole process group; exiting Node does too.
- `page.goto(url)`: loads and waits for the load event.
- `page.evaluate(fn, arg)`: runs `fn(arg)` in the page. The argument and the answer must be JSON-able; a returned promise is awaited; an error thrown in the page is thrown here with its message. Answers travel as one JSON string, so a large array (a million numbers) works.
- `page.waitForFunction(fn, arg, { timeout })`: checks inside the page, about every 16 ms, until `fn(arg)` is truthy; rejects after the timeout (default 20000 ms), and rejects at once if `fn` throws.
- `page.mouse.move(x, y, { steps })`, `.down()`, `.up()`, `.click(x, y)`, `.wheel(dx, dy)`; `page.keyboard.press('Escape' | 'ArrowRight' | 'a' | 'Control+a')`.
- `page.setViewport({ width, height })`: sizes the window so the page area is exactly that. Without a display the virtual screen is 2560 x 1600, so pages up to 2560 x 1440 fit at scale 1 (at `deviceScaleFactor: 2`, half that). When the window comes out smaller, `console.warn` says what was asked and what you got.
- `page.screenshot({ path })`: PNG of the page area; resolves to a Buffer.
- `page.on('pageerror', fn)` and `page.on('console', fn)` (console errors only; `m.type()` is `'error'`, `m.text()` is the text).

## How it differs from what exists

`selenium-webdriver` and WebdriverIO can talk to WebKitGTK too, but they are large packages and they have their own page API, so a test written for Playwright or Puppeteer has to be rewritten. This file is about 200 lines, has no dependencies and copies the Playwright and Puppeteer call names for the handful of calls a test needs, so an existing test needs only a new launch line. Its sibling [firefox-stand-in](../firefox-stand-in/README.md) does the same job for stock Firefox and Playwright for Python. The smoke test in the knowledge base's `browsers` branch (`webkitgtk/webdriver-smoke.py`) proves the driver starts; this is what you then write tests with.

## Limits

- **Linux only**, and WebKitGTK is not Safari: it catches many but not all iPhone-only problems. WebGPU is not available in it.
- Errors thrown **while the page is loading** are not seen on a plain `file://` page (the hook goes in right after the load event); with the `serve` option they are. Errors after the load are always seen.
- The pinned WebKitGTK 2.54.5 build has **no WebDriver BiDi** or touch interactions. The `reducedMotion` launch option works on it too: the driver writes the setting for both GTK 3 (2.52.6) and GTK 4 (2.54.5), which reads `gtk-4.0/settings.ini`.
- Only **console errors** are reported, not other console output.
- A WebGL canvas that has been shown on screen is **empty if read back in a later task** (WebKit clears it); draw and read in the same task, as the Netflow Map browser test does.
- Never run it at the same time as another browser: timings go flaky.
- Smoke tested with WebKitGTK 2.54.5 on CachyOS Linux (MiniBrowser startup and a WebDriver element click) and Node v26.15.0. The full `test/webkit.js` suite on the pinned `/opt/wk254` build (Ubuntu 24.04 cloud container, 2026-12-17) passed 17 of 18 checks, mouse, drag, keyboard and wheel included; the one failure was the `reducedMotion` check (fixed in 1.4.2: every check passes now). Not run on a phone, Safari or macOS.

## Prior art and credits
- Playwright and Puppeteer: the call names (`goto`, `evaluate`, `waitForFunction`, `mouse`, `keyboard`, `screenshot`, `on('pageerror')`) are copied so an existing test needs only a new launch line. Names only, no code from them.
- selenium-webdriver and WebdriverIO: named for comparison only (see "How it differs from what exists"). No code from them.
- The W3C WebDriver protocol: the published standard this file speaks to `WebKitWebDriver` over plain HTTP.
- `WebKitWebDriver`, WebKitGTK are programs it starts; none of them is included here.
- The code is written for this repository (LFC Foundry, MIT). It uses only Node's own modules (`http`, `net`, `child_process`, `fs`, `path`, `os`) and its header names no outside code.

- Codex found and first fixed the stuck mouse actions on CachyOS ([pull request 1077](https://github.com/lfcfoundry/JS-modules/pull/1077)); the script fallback for mouse and wheel and the timer in `waitForFunction` come from there.

## For AI agents

- Use it when a test already written for Playwright or Puppeteer must also run in WebKit: copy the file, add a `webkit` branch to your browser opener that calls `launch`, and map your helper calls to the page methods above.
- Run the browsers one at a time and label each result with the version `b.version` prints.
- Read back WebGL pixels in the same task as the draw call (see Limits).
- Put anything the page needs to answer into `evaluate`'s return value as JSON; do not return DOM nodes.

---
Part of [JS-modules](../../README.md) · MIT License · Copyright (c) 2026 LFC Foundry
