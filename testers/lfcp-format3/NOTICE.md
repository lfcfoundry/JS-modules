# lfc-pack 2.0 test copy for the format 3 tester

`lfc-pack-2.0-f3-2026.12.19.0951.js` is a test-only copy of the unreleased lfc-pack 2.0 build (LFCP format 3) from branch `claude/lfcp-format3-202612112016`, commit 52e3177 (not yet on the branch; test-only), built with `modules/lfc-pack/build-pinned.sh`. It is used only by `../lfcp-format3-scattered-tester.html` and is not the released module. MIT license, Copyright (c) 2026 LFC Foundry.

The tester reads the public data sets in `../lfcp-rivals/` (see its NOTICE.md) and loads hyparquet 1.33.2, hyparquet-compressors 1.1.3 and apache-arrow 21.2.0 from jsDelivr when a run starts.
