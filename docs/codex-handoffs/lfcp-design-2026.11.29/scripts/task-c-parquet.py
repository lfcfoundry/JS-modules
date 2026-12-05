# Copyright (c) 2026 LFC Foundry. MIT License
import json
import os
import sys
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

OUT = 'work/out'
names = sys.argv[1:]
if not names:
    names = [path.name[:-10] for path in sorted(Path(OUT).glob('*.cols.json'))
             if path.name.startswith(('tf_', 'nf_', 'story_'))]
if not names:
    raise SystemExit('No Task C column sets found under ' + OUT)

for name in names:
    source = os.path.join(OUT, name + '.cols.json')
    with open(source, encoding='utf-8') as stream:
        columns = json.load(stream)
    arrays = {}
    expected = {}
    for key, column in columns.items():
        values = column['v']
        dtype = pa.float64() if column['num'] else pa.string()
        arrays[key] = pa.array(values, type=dtype)
        expected[key] = values
    table = pa.table(arrays)
    path = os.path.join(OUT, name + '.zstd3.parquet')
    pq.write_table(table, path, compression='zstd', compression_level=3)
    read_back = pq.read_table(path)
    exact = all(read_back[key].to_pylist() == expected[key] for key in expected)
    if not exact:
        raise RuntimeError(f'{name}: Parquet read-back mismatch')
    print(name, 'rows', table.num_rows, 'columns', table.num_columns,
          'zstd3-bytes', os.path.getsize(path), 'read-back exact', exact, flush=True)
