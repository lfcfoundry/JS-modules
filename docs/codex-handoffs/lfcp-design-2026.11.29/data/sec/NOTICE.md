# SEC slices (bundled copy)

These three files are the first 200,001 lines (header plus 200,000 rows) of `num.txt`, `pre.txt` and `tag.txt` from the SEC Financial Statement Data Sets file `2026q1.zip` (U.S. Securities and Exchange Commission, public data). `tag.txt` is the whole file.

They are bundled because sec.gov answers automated downloads with HTTP 403. `sh data/fetch.sh sec` unpacks them into `work/data/sec_num.tsv`, `sec_pre.tsv` and `sec_tag.tsv` and checks every file against `data/SHA256SUMS` (the unpacked files match the checksums recorded on 2026.11.29, so DESIGN.md numbers apply).

The full `2026q1.zip` (85 MB) and `sub.txt` are not bundled. Task A does not need them.
