# Copyright (c) 2026 LFC Foundry. MIT License.
"""Extract a deterministic prefix sample of non-empty Open Food Facts ingredients_text rows."""
import csv, gzip, hashlib, json, sys
from pathlib import Path

count=int(sys.argv[1]) if len(sys.argv)>1 else 50000
src=Path("work/data/openfoodfacts.csv.gz")
out=Path("work/data/openfoodfacts-ingredients.bin")
selected=[]; source_records=0
with gzip.open(src,"rt",encoding="utf-8",newline="") as f:
    rows=csv.DictReader(f,delimiter="\t")
    if not rows.fieldnames or "ingredients_text" not in rows.fieldnames:
        raise SystemExit("ingredients_text column missing from current source")
    for row in rows:
        source_records+=1
        value=row.get("ingredients_text") or ""
        if value.strip():
            selected.append((source_records,value))
            if len(selected)==count:break
raw="\x00".join(value for _,value in selected).encode("utf-8")
out.write_bytes(raw)
print(json.dumps({
    "source_url":"https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz",
    "source_records_scanned":source_records,
    "nonempty_rows_selected":len(selected),
    "first_source_record":selected[0][0] if selected else None,
    "last_source_record":selected[-1][0] if selected else None,
    "sample_bytes":len(raw),
    "sample_sha256":hashlib.sha256(raw).hexdigest()
},indent=2))
