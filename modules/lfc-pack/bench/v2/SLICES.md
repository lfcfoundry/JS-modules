# Held-out slices (rebuild in about 1 minute)
Measure only, never tune. Same slices as the research thread.
- sec_num.tsv / sec_pre.tsv: first 200,000 rows of num.txt / pre.txt in "/mnt/project-files/2026q1 SEC.zip" (`unzip -p ... | head -n 200001`).
- ecom.csv: first 100,000 records of /mnt/project-files/lfc-workbench/holdout-datasets-2026.11.15/ecommerce/data.csv (Latin-1, quote-aware).
- sba.csv: first 25,000 records of /mnt/project-files/FY2025_073_Assistance_Full_20261106.zip (quote-aware).
Then `python3 -I prep.py` (needs pyarrow in /tmp/claude-0/l2/py: `pip install --target /tmp/claude-0/l2/py pyarrow`), which writes Parquet zstd-3 baselines and the `.cols` bundles into ../out.
Parquet zstd-3 (pyarrow 26): sec_num 1,976,825; sec_pre 2,176,095; ecom 557,918; sba 2,498,711 bytes.
