# Copyright (c) 2026 LFC Foundry. MIT License.
"""Encode Task A row-aligned PPMd7 pages; verify them with the shipped decoder."""
import hashlib, json
from pathlib import Path
import pyppmd

ROOT = Path("work")
OUT = ROOT / "task-a"
ASSETS = OUT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)

def split_pages(raw, target):
    rows = raw.decode("utf-8").split("\0")
    pages, chunks, size = [], [], 0
    for i, row in enumerate(rows):
        b = row.encode("utf-8") + (b"\0" if i + 1 < len(rows) else b"")
        if chunks and size + len(b) > target:
            pages.append(b"".join(chunks)); chunks=[]; size=0
        chunks.append(b); size += len(b)
    if chunks: pages.append(b"".join(chunks))
    if b"".join(pages) != raw:
        raise ValueError("page split changed input bytes")
    return pages

manifest = {"encoder": "pyppmd 1.3.1 Ppmd7 variant H; verified separately with modules/ppmd-decode", "order": 8, "memoryBytes": 16 * 1024 * 1024, "variants": []}
for dataset, src in (("wiki", ROOT / "data/wikitext.bin"), ("off", ROOT / "data/openfoodfacts-ingredients.bin")):
    raw = src.read_bytes()
    rows = raw.decode("utf-8").count("\0") + 1
    for mib in (1, 4):
        parts = split_pages(raw, mib * 1024 * 1024)
        entries=[]; total=0
        d=ASSETS / dataset / f"pages-{mib}m-ppmd8"
        d.mkdir(parents=True, exist_ok=True)
        for i, part in enumerate(parts):
            packed=pyppmd.compress(part, max_order=8, mem_size=16 * 1024 * 1024, variant="H")
            # Exact decoding is verified in a separate Node step using the shipped decoder.
            p=d / f"frame-{i:03}.ppmd"
            p.write_bytes(packed); total += len(packed)
            entries.append({"url": "/" + str(p.relative_to(OUT)).replace("\\", "/"), "rawBytes": len(part), "compressedBytes": len(packed), "rawSha256": hashlib.sha256(part).hexdigest()})
        manifest["variants"].append({"dataset": dataset, "name": f"pages-{mib}m-ppmd8", "rows": rows, "rawBytes": len(raw), "compressedBytes": total, "pages": len(parts), "targetPageMiB": mib, "frames": entries, "roundTrip": "pending JS decoder"})
        print(dataset, f"pages-{mib}m-ppmd8", "pages", len(parts), "bytes", total, flush=True)
    zmanifest = json.loads((OUT / "variants.json").read_text())
    zfirst = next(v for s in zmanifest["variants"] if s["dataset"] == dataset for v in s["variants"] if v["name"] == "pages-1m-zstd3")
    first_frame = zfirst["frames"][0]
    first_path = OUT / first_frame["url"].lstrip("/")
    first_raw = split_pages(raw, 1024 * 1024)[0]
    first_rows = first_raw.count(b"\0")
    rest_rows = raw.decode("utf-8").split("\0")[first_rows:]
    rest_raw = "\0".join(rest_rows).encode("utf-8")
    rest_parts = split_pages(rest_raw, 4 * 1024 * 1024)
    hybrid_dir = ASSETS / dataset / "hybrid-first1m-zstd3-rest4m-ppmd8"
    hybrid_dir.mkdir(parents=True, exist_ok=True)
    hybrid_frames = [{**first_frame, "codec": "zstd"}]
    hybrid_total = first_frame["compressedBytes"]
    for i, part in enumerate(rest_parts):
        packed = pyppmd.compress(part, max_order=8, mem_size=16 * 1024 * 1024, variant="H")
        p = hybrid_dir / f"frame-{i:03}.ppmd"
        p.write_bytes(packed); hybrid_total += len(packed)
        hybrid_frames.append({"url": "/" + str(p.relative_to(OUT)).replace("\\", "/"), "codec": "ppmd", "rawBytes": len(part), "compressedBytes": len(packed), "rawSha256": hashlib.sha256(part).hexdigest()})
    manifest["variants"].append({"dataset": dataset, "name": "hybrid-first1m-zstd3-rest4m-ppmd8", "rows": rows, "rawBytes": len(raw), "compressedBytes": hybrid_total, "pages": len(hybrid_frames), "firstPageRawBytes": first_frame["rawBytes"], "frames": hybrid_frames, "roundTrip": "pending JS decoder"})
    print(dataset, "hybrid-first1m-zstd3-rest4m-ppmd8", "pages", len(hybrid_frames), "bytes", hybrid_total, flush=True)
(OUT / "ppmd-variants.json").write_text(json.dumps(manifest, indent=2) + "\n")
