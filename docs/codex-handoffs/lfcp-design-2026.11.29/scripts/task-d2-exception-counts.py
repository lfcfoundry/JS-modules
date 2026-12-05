# Copyright (c) 2026 LFC Foundry. MIT License
"""Record per-linked-column exception counts at one fixed Task D grid setting."""
import hashlib
import csv
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

SETS = ['sec_num', 'sec_pre', 'ecom', 'sba', 'sec_tag', 'sba_late',
        'ipl', 'landreg', 'exo', 'pv', 'wiki']
CAPS = ['0.01', '0.05', '0.1', '0.25']
SAMPLE = 1024
CANDIDATES = 3
TAG = 'taskd2-1024-c3-2026-12-04'
SCRATCH = Path('work/cs')
RESULTS = SCRATCH / 'task-d2-exceptions-1024-c3.json'
LOG = SCRATCH / 'task-d2-exceptions-1024-c3.log'
CSV_REPORT = Path('results/EXCEPTION-ROWS-D2-2026-12-04.csv')
PROTO = Path('scripts/proto8.cjs')
NODE = os.environ.get('NODE', 'node')


def output_path(dataset, cap):
    return SCRATCH / (f'proto5s-L3-FD1-{TAG}-E{cap}-S{SAMPLE}-C{CANDIDATES}-{dataset}.json')


def old_matrix_path(dataset, cap):
    return SCRATCH / (f'proto5s-L3-FD1-E{cap}-S{SAMPLE}-C{CANDIDATES}-{dataset}.json')


def contains_negative_zero(dataset):
    columns = json.loads(Path(f'work/out/{dataset}.cols.json').read_text(encoding='utf-8'))
    return any(isinstance(value, float) and value == 0 and math.copysign(1, value) < 0
               for column in columns.values() for value in column['v'])


def link_counts(record):
    links = record.get('linkExceptions')
    if isinstance(links, dict):
        return {column: info['rows'] for column, info in links.items()}
    counts = {}
    for column, description in record.get('how', {}).items():
        match = re.match(r'^link<-.*?\s+exc\s+(\d+)(?:\s|$)', description)
        if match:
            counts[column] = int(match.group(1))
    return counts


def save(results):
    temp = RESULTS.with_suffix('.json.tmp')
    temp.write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
    temp.replace(RESULTS)


def main():
    SCRATCH.mkdir(parents=True, exist_ok=True)
    source_sha = hashlib.sha256(PROTO.read_bytes()).hexdigest()
    results = json.loads(RESULTS.read_text(encoding='utf-8')) if RESULTS.exists() else []
    for row in results:
        rerun = output_path(row['dataset'], f"{row['cap']:g}").exists()
        row['basis'] = ('recomputed with signed-zero fix' if rerun else
                        'reused Task D cell; input verified to contain no negative zero')
        row['proto8SourceSha256'] = source_sha if rerun else None
    if results:
        save(results)
    done = {(row['dataset'], row['cap']) for row in results}
    total = len(SETS) * len(CAPS)
    for dataset in SETS:
        for cap in CAPS:
            key = (dataset, float(cap))
            if key in done:
                continue
            path = output_path(dataset, cap)
            old_path = old_matrix_path(dataset, cap)
            needs_rerun = contains_negative_zero(dataset) or not old_path.exists()
            if path.exists():
                record = json.loads(path.read_text(encoding='utf-8'))[dataset]
                if record.get('exceptionCap') != float(cap) or record.get('pairSample') != SAMPLE or record.get('pairCandidateLimit') != CANDIDATES:
                    raise SystemExit(f'Refusing mismatched prior output: {path}')
            elif not needs_rerun:
                record = json.loads(old_path.read_text(encoding='utf-8'))[dataset]
                if record.get('exceptionCap') != float(cap) or record.get('pairSample') != SAMPLE or record.get('pairCandidateLimit') != CANDIDATES:
                    raise SystemExit(f'Refusing mismatched Task D matrix cell: {old_path}')
            else:
                env = os.environ.copy()
                for name in ('LV', 'FD', 'PAIR', 'MINSAVE', 'MINB', 'MCM', 'FRONTM', 'STREAM', 'SIZE_ONLY', 'INDEX_BYTES_JSON', 'TAG'):
                    env.pop(name, None)
                env.update({'LV': '3', 'EXC': cap, 'PAIR_SAMPLE': str(SAMPLE),
                            'PAIR_CANDIDATES': str(CANDIDATES), 'SIZE_ONLY': '1', 'TAG': TAG})
                command = [NODE, '--max-old-space-size=12000', '--stack-size=65500', str(PROTO), dataset]
                print(f'start {len(done) + 1}/{total}: {dataset} EXC={cap}', flush=True)
                run = subprocess.run(command, env=env, text=True, stdout=subprocess.PIPE,
                                     stderr=subprocess.STDOUT)
                with LOG.open('a', encoding='utf-8') as stream:
                    stream.write(f'\n$ EXC={cap} PAIR_SAMPLE={SAMPLE} PAIR_CANDIDATES={CANDIDATES} SIZE_ONLY=1 TAG={TAG} {" ".join(command)}\n')
                    stream.write(run.stdout)
                    stream.write(f'\nexit={run.returncode}\n')
                if run.returncode:
                    print(run.stdout[-4000:], file=sys.stderr)
                    raise SystemExit(f'{dataset} EXC={cap} failed ({run.returncode}); earlier cells are retained')
                record = json.loads(path.read_text(encoding='utf-8'))[dataset]

            if record.get('roundTripBadCols') is not None:
                raise SystemExit(f'{dataset} EXC={cap} unexpectedly ran round-trip checks; expected SIZE_ONLY=1')
            links = link_counts(record)
            result = {
                'dataset': dataset, 'cap': float(cap), 'rows': record['n'],
                'columns': record['cols'], 'linkedColumns': links,
                'linkedColumnCount': len(links), 'roundTrip': 'not run (size-only)',
                'basis': ('recomputed with signed-zero fix' if path.exists() else
                          'reused Task D cell; input verified to contain no negative zero'),
                'proto8SourceSha256': source_sha if path.exists() else None,
            }
            results.append(result)
            save(results)
            done.add(key)
            print(f'done {len(done)}/{total}: {dataset} EXC={cap}; linked columns={len(links)}', flush=True)

    if len(results) != total:
        raise SystemExit(f'Expected {total} cells; saved {len(results)}')
    CSV_REPORT.parent.mkdir(parents=True, exist_ok=True)
    with CSV_REPORT.open('w', encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['slice', 'rows', 'exception_cap_percent', 'ranking_sample',
                         'pair_candidates', 'linked_column', 'exception_rows', 'basis'])
        for row in results:
            for column, count in row['linkedColumns'].items():
                writer.writerow([row['dataset'], row['rows'], row['cap'] * 100,
                                 SAMPLE, CANDIDATES, column, count, row['basis']])

    print('\n### Exception-row summary (complete per-column counts are in ' + str(CSV_REPORT) + ')')
    print('| Slice | Cap | Linked columns | Total exception rows |')
    print('|---|---:|---:|---:|')
    for cap in CAPS:
        for dataset in SETS:
            row = next(item for item in results if item['dataset'] == dataset and item['cap'] == float(cap))
            links = row['linkedColumns']
            print(f"| `{dataset}` | {float(cap) * 100:g}% | {len(links)} | {sum(links.values())} |")
    print(f'\nSaved {len(results)}/{total} cells to {RESULTS}; proto8 source SHA-256 {source_sha}.')


if __name__ == '__main__':
    main()
