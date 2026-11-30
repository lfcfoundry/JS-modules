# Test data for lfc-pack-vs-parquet-tester.html

These three Parquet files are the held-out test sets the tester races on. They are used for testing only; lfc-pack is never tuned on them. They were written by pyarrow (zstd level 3, the library default row groups), and the tester also re-saves them with parquet-wasm.

| File | Contents | Public source |
|---|---|---|
| sec.parquet | First 200,000 rows of num.txt: numbers from US public-company financial statements | U.S. Securities and Exchange Commission, Financial Statement Data Sets (public domain): https://www.sec.gov/data-research/sec-markets-data/financial-statement-data-sets |
| ecom.parquet | First 100,000 rows: online retail sales lines | UCI Machine Learning Repository, "Online Retail" (CC BY 4.0, Daqing Chen): https://archive.ics.uci.edu/dataset/352/online+retail |
| sba.parquet | 25,000 rows, 116 columns: federal assistance awards made by the U.S. Small Business Administration in fiscal year 2025 | USAspending.gov award data, agency 073 (public domain): https://www.usaspending.gov/download_center/award_data_archive |

Values are unchanged apart from column types chosen when the files were written.
