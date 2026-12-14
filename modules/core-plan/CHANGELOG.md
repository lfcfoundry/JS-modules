# core-plan changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.1.0 · API 1 · 2026-12-13
- Optionally plan zero helpers when no safe worker fits, for callers with a main-thread fallback.

## 1.0.0 · API 1 · 2026-11-26
- First version: picks a safe number of helper workers from the device's threads and memory, and remembers which step a crashed run was on.
