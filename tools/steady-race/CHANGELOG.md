# steady-race changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.0.0 · API 1 · 2026-12-05
- New: in-page timing for speed testers. A job raced against itself reads at most 1.6% apart in Firefox 158, 2.7% in WebKitGTK and 8.3% in Chromium 156 (old one-call timing: 67%, 100%, 104%).
