Copyright (c) 2026 LFC Foundry. MIT License.

# Handoff: zip-open 1.21.1 and elias-fano 3.1.10 (2026-12-17)

State: branch claude/project-thread-1xqbik on lfcfoundry/JS-modules, one PR with both versions. Node checks pass (zip-open 51 of 51, all 21 elias-fano test files). Browser A/B and rival races done in Firefox 158.0, ungoogled Chromium 156.0.8078.79 and WebKitGTK 2.54.5, one at a time.

Next: merge after the owner's tap. Nothing else is owed. A follow-up idea is in the CODEX notes (wasm-side bounds check), measured-gain only.

Rebuild: `sh modules/zip-open/wasm/build.sh && python3 modules/zip-open/wasm/embed.py` (clang 18). Re-run the browser checks with the harness in /mnt/project-files/js-modules-research/zip-ef-update-2026.12.17/harness/ (bb.js = old vs new, race.js = rivals; needs puppeteer-core in /tmp/pp and the browsers from the knowledge-base browsers branch).
