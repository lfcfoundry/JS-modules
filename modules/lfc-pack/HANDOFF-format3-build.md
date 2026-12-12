# Handoff: Build LFCP format 3 (lfc-pack 2.0), stage 2

Thread "Build LFCP format 3". Requested by the owner. JS-modules branch `claude/lfcp-format3-202612112016` (cut from main 17d26f3, lfc-pack 1.8.4). No PR until an owner card says so.

## Build
`modules/lfc-pack/build-pinned.sh` (NOT plain build.py): pins memory-compression source to 4272591 (4.1.0), the source 1.8.4 was built from. Plain build.py pulls mc 4.2.0 (swapFast) and breaks byte identity and the mcslim test. Moving to mc 4.2 is a deliberate later step (fastRead pages need their own feature id).

## Done
- 2.1 Setting name: `oldestReader` (owner tap 8:18 PM Dec 11).
- 2.2/2.3 (commit 3791559): format 3 = format 2 layout, major 3 in start head and tail, tail minor 0. Index: after rows/cols, vu 2, vu 0 (oldest reader 2.0); each column: name, feature count, feature ids, entry length, entry (format 2 entry). Feature ids = encoding ids (1,4,7,8,10,12,13,14) + 11 two-source link + 20 patched rows. Unknown feature -> column skipped, named in open().skipped, read() says which feature; columns built on it skipped too. oldestReader '1.x' -> format 2, byte-identical to 1.8.4. 1.8.4 refuses format 3 plainly. Edits keep file format. Streams still format 2 (step 2.8 redoes them). Overhead: 18 bytes on a 5-column 70k-row test.
- Tests: test/v2/format3.test.js (OLD=/path/lfc-pack-1.8.4.js for the byte checks); `node test/run.js` all pass.

## Next
2.5 facts part (include Workbench lead 4 ask: type, decimals shown, date layout, empty-cell count per page), then 2.4, 2.6-2.12. Speed: no browser timing yet for this step (bytes and code path change only in the index).

## Losses to keep listed
A long text squeezed Save vs Arrow; B SEC first Save WebKitGTK; C e-com first Save one thread; D stream write speed; E grants stream +11.2%. Temporary cost (owner OK 8:16 PM): raw long text at Save bigger than Parquet until idle squeeze (wiki 21.4 vs 7.8 MB).
