# browser-control developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 1.0.0 · API 1 · 2026-12-29

### Quick
Added a local MCP stdio server for interactive control of the pinned browsers through the shared JS-modules test-runner.

### Deep
Added a local MCP stdio server for interactive control of the pinned browsers through the shared JS-modules test-runner. Verified navigation, input and replacement, selection, click, keys, viewport, snapshot, evaluation, console capture, screenshot, status and close in Firefox 158.0, ungoogled Chromium 156.0.8078.79-1 and WebKitGTK 2.54.5. Not tested: Safari, macOS or mobile browsers.
