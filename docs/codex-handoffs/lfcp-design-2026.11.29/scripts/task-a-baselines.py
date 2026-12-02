# Copyright (c) 2026 LFC Foundry. MIT License.
"""Build single-text-column Parquet/lfc-pack inputs and a wiki-only zstd dictionary."""
import hashlib, json, os
from pathlib import Path
import pyarrow as pa
import pyarrow.parquet as pq
import zstandard as zstd

ROOT = Path("work")
OUT = ROOT / "out"
DATA = ROOT / "data"
BENCH = ROOT / "task-a"
OUT.mkdir(parents=True, exist_ok=True)
BENCH.mkdir(parents=True, exist_ok=True)

wiki_cols = json.loads((OUT / "wiki.cols.json").read_text())
wiki = wiki_cols["text"]["v"]
off_raw = (DATA / "openfoodfacts-ingredients.bin").read_bytes()
off = [x.decode("utf-8") for x in off_raw.split(b"\0")]
if len(wiki) != 5000 or len(off) < 5000:
    raise SystemExit(f"unexpected row counts: wiki={len(wiki)}, off={len(off)}")

def save(name, rows):
    colname = "text"
    payload = {colname: {"num": False, "v": rows}}
    (OUT / f"{name}_text.cols.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    table = pa.table({colname: pa.array(rows, type=pa.string())})
    sizes = {}
    for level in (3, 19):
        p = BENCH / f"{name}-parquet-zstd{level}.parquet"
        pq.write_table(table, p, compression="zstd", compression_level=level)
        readback = pq.read_table(p, columns=[colname]).column(colname).to_pylist()
        if readback != rows:
            raise ValueError(f"Parquet zstd-{level} read-back mismatch for {name}")
        sizes[f"parquet_zstd{level}"] = p.stat().st_size
    raw = b"\0".join(x.encode("utf-8") for x in rows)
    meta = {
        "rows": len(rows),
        "raw_bytes_nul_joined": len(raw),
        "raw_sha256_nul_joined": hashlib.sha256(raw).hexdigest(),
        **sizes,
    }
    (BENCH / f"{name}-metadata.json").write_text(json.dumps(meta, indent=2) + "\n")
    return rows, meta

wiki, wm = save("wiki", wiki)
off, om = save("off", off)
# Task A explicitly permits a dictionary trained from sample pages. Train on only
# the first 500 Wikipedia rows; this dictionary is never trained on Open Food Facts.
samples = [x.encode("utf-8") for x in wiki[:500] if x]
dict_bytes = zstd.train_dictionary(65536, samples).as_bytes()
( BENCH / "wiki-64k.dict").write_bytes(dict_bytes)
print(json.dumps({
    "wiki": wm,
    "off": om,
    "wiki_dictionary": {
        "training_rows": 500,
        "training_bytes": sum(map(len, samples)),
        "bytes": len(dict_bytes),
        "sha256": hashlib.sha256(dict_bytes).hexdigest(),
    },
}, indent=2))
