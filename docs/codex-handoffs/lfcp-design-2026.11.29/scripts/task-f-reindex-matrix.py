# Copyright (c) 2026 LFC Foundry. MIT License
"""Recalculate Task D totals with measured lfc-pack 1.1.0 stored index bytes."""
import json
from pathlib import Path

ROOT = Path('work/cs')
MATRIX = ROOT / 'task-d-matrix.json'
INDEXES = ROOT / 'task-f-index-1.1.0.json'
OUTPUT = ROOT / 'task-d-matrix-lfcpack-1.1.0-index.json'

rows = json.loads(MATRIX.read_text(encoding='utf-8'))
indexes = {item['dataset']: item for item in json.loads(INDEXES.read_text(encoding='utf-8'))}
if len(rows) != 594 or len(indexes) != 11:
    raise SystemExit(f'Unexpected inputs: {len(rows)} cells, {len(indexes)} index records')
for row in rows:
    index = indexes.get(row['dataset'])
    if not index:
        raise SystemExit(f"Missing real index for {row['dataset']}")
    row['prototypeEstimatedIndexBytes'] = row['indexEstimateBytes']
    row['lfcPack110StoredIndexBytes'] = index['storedIndexBytes']
    row['lfcPack110RawIndexBytes'] = index['rawIndexBytes']
    row['estimatedTotalBytes'] = row['totalBytes']
    row['totalBytes'] = row['dataBytes'] + index['storedIndexBytes']
    row['indexSource'] = 'lfc-pack 1.1.0 stored index; external size charge'
OUTPUT.write_text(json.dumps(rows, indent=2) + '\n', encoding='utf-8')
print(f'reindexed {len(rows)}/594 cells using 11 measured lfc-pack 1.1.0 index sizes: {OUTPUT}')
