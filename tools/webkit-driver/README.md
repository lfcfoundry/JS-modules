# webkit-driver

**Version 1.4.2 · API 1**

**Tested in:** WebKitGTK 2.54.5 GTK4, GTK 4.24, Node v26.15.0, CachyOS; focused input 7/7 passed. Under isolated Xvfb/X11 the browser suite completes, with viewport, screenshot and reduced-motion checks passing; GTK4 dark color-scheme emulation remains failing.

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
**Test it:** `node tools/webkit-driver/test/run.js` (no browser, 7 checks), `node tools/webkit-driver/test/gtk4-input.js` (7 mouse, keyboard and wheel checks on the pinned GTK4 WebKitGTK 2.54.5), and `node tools/webkit-driver/test/webkit.js` (the broader browser API checks).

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

- `launch(opts)` resolves to `{ page, version, inputMode, close() }`. Options: `browser` (`'webkitgtk'`), `width`, `height` (default 1280 x 800), `timeout` (how long one page script may run, default 600000 ms), `driver` and `binary` (paths), `xvfb` (default: only when there is no `DISPLAY`), `port`, `inputMode` (`'auto'` by default, or force `'webdriver'` / `'script'`), and four that are off by default:
  - `deviceScaleFactor` (whole numbers only): the page sees `devicePixelRatio` 2 with the same page area.
  - `colorScheme: 'dark'`: requests the dark GTK theme; whether page media queries change depends on the WebKitGTK build.
  - `reducedMotion: true`: `prefers-reduced-motion: reduce` becomes true.
  - `serve` (`true` serves the current folder, or give a folder path): `goto('file:///...')` for a file under that folder is loaded over `http://127.0.0.1` through a small local web server, so errors thrown while the page loads are reported with their real text. Two things change: the page's origin is `http://127.0.0.1:...`, so `localStorage` is not shared with `file://`; and a page whose security policy only allows hashed or nonce scripts would block the hook that reports errors. `close()` ends the driver and the whole process group; exiting Node does too.
- With `inputMode: 'auto'`, WebKitGTK 2.54.5 uses script-dispatched pointer and wheel DOM events because its GTK4 WebDriver pointer-move command can block the session. Keyboard actions still use WebDriver. Script-dispatched events have `isTrusted === false`; force `inputMode: 'webdriver'` only when qualifying native pointer input in a build where those actions are known to respond. Other versions keep WebDriver input by default.
- For predictable headless viewport sizing and screenshots, run with an isolated Xvfb display and clear inherited `DISPLAY` and `WAYLAND_DISPLAY`; the driver automatically starts Xvfb when `DISPLAY` is absent.
- `page.goto(url)`: loads and waits for the load event.
- `page.evaluate(fn, arg)`: runs `fn(arg)` in the page. The argument and the answer must be JSON-able; a returned promise is awaited; an error thrown in the page is thrown here with its message. Answers travel as one JSON string, so a large array (a million numbers) works.
- `page.waitForFunction(fn, arg, { timeout })`: checks inside the page about every 16 ms until `fn(arg)` is truthy; rejects after the timeout (default 20000 ms), and rejects at once if `fn` throws. The timer works when headless GTK4 WebKit suspends animation frames.
- `page.mouse.move(x, y, { steps })`, `.down()`, `.up()`, `.click(x, y)`, `.wheel(dx, dy)`; `page.keyboard.press('Escape' | 'ArrowRight' | 'a' | 'Control+a')`.
- `page.setViewport({ width, height })`: sizes the window so the page area is exactly that.
- `page.screenshot({ path })`: PNG of the page area; resolves to a Buffer.
- `page.on('pageerror', fn)` and `page.on('console', fn)` (console errors only; `m.type()` is `'error'`, `m.text()` is the text).

## How it differs from what exists

`selenium-webdriver` and WebdriverIO can talk to WebKitGTK too, but they are large packages and they have their own page API, so a test written for Playwright or Puppeteer has to be rewritten. This file is about 200 lines, has no dependencies and copies the Playwright and Puppeteer call names for the handful of calls a test needs, so an existing test needs only a new launch line. Its sibling [firefox-stand-in](../firefox-stand-in/README.md) does the same job for stock Firefox and Playwright for Python. The smoke test in the knowledge base's `browsers` branch (`webkitgtk/webdriver-smoke.py`) proves the driver starts; this is what you then write tests with.

## Limits

- **Linux only**, and WebKitGTK is not Safari: it catches many but not all iPhone-only problems. WebGPU is not available in it.
- Errors thrown **while the page is loading** are not seen on a plain `file://` page (the hook goes in right after the load event); with the `serve` option they are. Errors after the load are always seen.
- The pinned WebKitGTK 2.54.5 build has **no WebDriver BiDi** or touch interactions. On this CachyOS GTK4 package, WebDriver `/actions` pointer-move blocks; `inputMode: 'auto'` uses script-dispatched pointer/wheel events and keeps keyboard input native. Pointer and wheel events from the script fallback are untrusted.
- On this host's WebKitGTK 2.54.5 GTK4 build, `colorScheme: 'dark'` does not make page media queries match dark, even though GTK reports the dark setting.
- The `reducedMotion` option writes GTK 3 and GTK 4 settings. GTK 4.22 or newer supports the `gtk-interface-reduced-motion` setting; older GTK4 builds may not expose `prefers-reduced-motion` to the page. It works on this host's GTK 4.24 build.
- Only **console errors** are reported, not other console output.
- A WebGL canvas that has been shown on screen is **empty if read back in a later task** (WebKit clears it); draw and read in the same task, as the Netflow Map browser test does.
- Never run it at the same time as another browser: timings go flaky.
- On CachyOS with WebKitGTK 2.54.5 GTK4, GTK 4.24 and Node v26.15.0, the focused input check passed 7/7. Under isolated Xvfb/X11, the broad browser suite completed: viewport sizing, PNG screenshot, scale factor and reduced-motion checks passed, while the dark-color-scheme check failed. GTK itself reports dark, but WebKit's page reports light. With the inherited desktop display, viewport was 1024x674 instead of 800x500 and screenshot stalled. The pinned Ubuntu 24.04 bundle previously completed 17/18 suite checks. Not run on a phone, Safari or macOS.

## Prior art and credits
- Playwright and Puppeteer: the call names (`goto`, `evaluate`, `waitForFunction`, `mouse`, `keyboard`, `screenshot`, `on('pageerror')`) are copied so an existing test needs only a new launch line. Names only, no code from them.
- selenium-webdriver and WebdriverIO: named for comparison only (see "How it differs from what exists"). No code from them.
- The W3C WebDriver protocol: the published standard this file speaks to `WebKitWebDriver` over plain HTTP.
- `WebKitWebDriver`, WebKitGTK are programs it starts; none of them is included here.
- The code is written for this repository (LFC Foundry, MIT). It uses only Node's own modules (`http`, `net`, `child_process`, `fs`, `path`, `os`) and its header names no outside code.

## For AI agents

- Use it when a test already written for Playwright or Puppeteer must also run in WebKit: copy the file, add a `webkit` branch to your browser opener that calls `launch`, and map your helper calls to the page methods above.
- Run the browsers one at a time and label each result with the version `b.version` prints.
- Read back WebGL pixels in the same task as the draw call (see Limits).
- Put anything the page needs to answer into `evaluate`'s return value as JSON; do not return DOM nodes.

---
Part of [JS-modules](../../README.md) · MIT License · Copyright (c) 2026 LFC Foundry
