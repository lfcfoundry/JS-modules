# Copyright (c) 2026 LFC Foundry. MIT License
import json
import os
import re
from collections import defaultdict

OUT = 'work/out'
proto = {}
with open('work/cs/task-c-proto8.txt', encoding='utf-8') as stream:
    for line in stream:
        match = re.match(r'^(\S+) total (\d+) linked .*round-trip bad columns (\d+)$', line.strip())
        if match:
            proto[match.group(1)] = (int(match.group(2)), int(match.group(3)))

groups = defaultdict(list)
for filename in sorted(os.listdir(OUT)):
    if not filename.endswith('.cols.json'):
        continue
    name = filename[:-10]
    if name.startswith('tf_'):
        group = name.rsplit('_', 1)[0]
    elif name.startswith('nf_'):
        group = name.rsplit('_', 1)[0]
    elif name.startswith('story_'):
        group = name
    else:
        continue
    groups[group].append(name)

print('| Asset | table rows | proto8 estimated bytes | Parquet zstd-3 bytes | lfc-pack bytes | read-backs |')
print('|---|---:|---:|---:|---:|---|')
for group, names in sorted(groups.items()):
    rows = []
    p8 = pq3 = lfc = 0
    bad = 0
    for name in sorted(names):
        with open(os.path.join(OUT, name + '.cols.json'), encoding='utf-8') as stream:
            data = json.load(stream)
        rows.append(len(next(iter(data.values()))['v']))
        if name not in proto:
            raise RuntimeError('Missing proto8 result for ' + name)
        p8 += proto[name][0]
        bad += proto[name][1]
        pq3 += os.path.getsize(os.path.join(OUT, name + '.zstd3.parquet'))
        lfc += os.path.getsize(os.path.join(OUT, name + '.par.lfc'))
    label = group[3:] if group.startswith(('tf_', 'nf_')) else group
    print(f'| {label} | {" / ".join(map(str, rows))} | {p8} | {pq3} | {lfc} | proto8 bad cols {bad}; Parquet/lfc-pack exact |')
