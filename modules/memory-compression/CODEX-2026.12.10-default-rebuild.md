# CODEX notes: memory-compression default-layout rebuild, Dec 10, 2026

For Codex: what was tried for a faster default layout on top of 4.1.0 (PR 1033), and what the measurements say. Prototype sources are in the project files (default-rebuild-2026.12.10/proto); the module source on this branch is unchanged.

## Bottom line (measured)
- Reading at Arrow speed with a default-sized file is out of reach with these layouts. On SEC (Chromium 156), page setup plus summing the values, with **no** number decoding at all (kit/bt3-tblonly.c), already takes 0.98 ms. Arrow's whole read+use is 1.0-1.2 ms. Today's default spends about 2.3 ms decoding (tANS bins) and 0.7 ms unpacking offsets.
- SEC default pages are kind 1 (e=0) with multiples (mk 3 or 5): **two** bins streams per value, plus 1.3-2.7K set-aside values per 64K page. Dividing by 10^e is not SEC's cost.
- Bit-length layouts that SIMD can read stop at about 0.85-0.95x of fastRead's size (kit/est2.py: one width per group of 4/8/16 values; per-value widths are no better). Today's default is 1.15-2.4x smaller than fastRead. The default's edge comes from entropy coding, multiples, dictionary, lookback and context tables, and all of those run one value at a time.

## Prototype "k11" (prefix codes on bins, 8 side-by-side lanes, one pass)
- proto/k11v: encoder + reader (lanes into a latent buffer, then the action). proto/k11f: fused one-pass plain/delta/multiples. proto/k11g: + fused lookback. proto/k11q: 4 lanes. proto/k11m: lanes only when a stream carries >= 6 bits a value, else today's tANS (flag: high bit of the L byte).
- Same values back exactly on all 7 columns (kit/chk.cjs). Files: k11v/f/g +0.7% to +3.8% (bins pages only; kind 9 context pages, the covid columns, not converted). k11m: +0.02% to +0.73%.
- Read+use, median ratio new/today over 4 launches with alternating order (results/ml-*.txt):
  - k11g: Chromium SEC 0.84, sba-zip 0.86, retail 0.89-0.92. Firefox SEC 0.91, sba-zip **1.08**. WebKitGTK SEC 0.83, sba-zip **1.14**, retail **1.07**.
  - k11m: Chromium SEC 0.90, sba-zip 0.88. Firefox SEC **1.06**, sba-zip **1.06**. WebKitGTK SEC 0.93, sba-zip **1.10**.
  - Arrow stays about 3.5x faster on SEC in every browser.
- Dropped tonight: fastRead "multiply instead of divide" packer rule (files +0.13% on SEC, reads 0-6% slower: SEC fastRead does not use the divide path); 4 lanes (no better than 8).


## Idle swap trial and the SEC read gap (3:03-3:15 AM Eastern)
- swapFast() (trial, branch only, 205ce7d): unpack once, copy every page whose place matches the old file, pack only pages that may switch to fast pages (budget 1.5x). Same bytes as packing with fastRead 0.5 at Save; idle step 40-44% less time, about one Save.
- Measured dead ends for the SEC read gap to Arrow within +11% size: 8 lanes on top (SEC -7..-13%, retail up to +16% slower, format break), 64/128-value fast blocks (no size gain), dictionary + packed index (bigger), one-stream SEC pages without the multiples split (1.22x size, reads -4..-13%). SEC stays 2.0-2.5x Arrow unless its pages go fast (1.72x size).

## 4.2.0 swapFast() (Dec 11, owner card "Build the idle swap for real")
- Public swapFast(bytes, opts) in router.js; fast-page budget fixed at 1.5x (SWAP_BUDGET in v3.js), not a pack() setting: pack(), Save and every option write the same bytes as 4.1.0 (33 of 33).
- Earlier columns are kept as { b: bytes, out: array } when read during the swap (picker unpack). A column packed on the way out uses the column its array was read from (pages copied without a check), else the first unused column of the same count whose first page reads back the same (each copied page then checked bit for bit by samePage()).
- Idle step 1.1-1.3x a Save; reads after it 17-34% faster; files +11%. Arrow still faster in 5 of 6 groups (SEC column is most of the gap).
- Open: PR not opened (the permission check refused creating it from this thread); owner ship card decides.
