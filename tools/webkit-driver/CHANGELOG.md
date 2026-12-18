# webkit-driver changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.4.2 · API 1 · 2026-12-17
- GTK4 WebKitGTK 2.54.5 pointer and wheel actions no longer hang; keyboard stays on WebDriver. Reduced-motion emulation now configures GTK 4. Viewport and screenshot checks pass under isolated Xvfb; dark color-scheme emulation remains a WebKitGTK limitation.

## 1.4.1 · API 1 · 2026-10-24
- README says GNOME Web is no longer a test browser; the option still works. No code change.

## 1.4.0 · API 1 · 2026-10-22
- 1.4.0: new runScript() runs script text without eval, waitForFunction no longer needs eval, and fuzz-kit debug messages are passed on.

## 1.3.0 · API 1 · 2026-10-18
- New attach() lets a check reuse a WebKit browser that is already open instead of starting a new one.

## 1.2.0 · API 1 · 2026-10-17
- Scripted input in GNOME Web now behaves like a real mouse and keyboard for pages that use pointer events, so all five piece checks pass there.

## 1.1.0 · API 1 · 2026-10-17
- Killing a test run no longer leaves stray processes behind, and clicks are faster.

## 1.0.0 · API 1 · 2026-10-17
- First version: starts WebKitGTK or GNOME Web and gives Playwright-style page calls with no packages.
