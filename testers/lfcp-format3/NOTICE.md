# lfc-pack 2.0 test copy for the format 3 tester

`lfc-pack-2.0.0-2026.12.23.0017.js` is a test-only copy of the lfc-pack 2.0.0 release build (LFCP format 3) from branch `claude/lfcp-format3-202612112016`, commit 583b841 (lfc-pack 2.0.0), built with `modules/lfc-pack/build-pinned.sh`. It is used only by `../lfcp-format3-scattered-tester.html` and is not the released module. MIT license, Copyright (c) 2026 LFC Foundry.

The tester reads the public data sets in `../lfcp-rivals/` (see its NOTICE.md) and loads hyparquet 1.33.2, hyparquet-compressors 1.1.3 and apache-arrow 21.2.0 from jsDelivr when a run starts.
