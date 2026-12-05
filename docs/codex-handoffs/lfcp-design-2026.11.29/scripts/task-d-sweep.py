# Copyright (c) 2026 LFC Foundry. MIT License
"""Run the Task D proto8 size matrix, saving each completed cell for resume."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

SETS = ['sec_num', 'sec_pre', 'ecom', 'sba', 'sec_tag', 'sba_late',
        'ipl', 'landreg', 'exo', 'pv', 'wiki']
EXCEPTIONS = ['0.005', '0.01', '0.02', '0.05', '0.1', '0.25']
SAMPLES = [1024, 4096, 16384]
CANDIDATES = [3, 6, 10]
OUT = Path('work/cs')
RESULTS = OUT / 'task-d-matrix.json'
LOG = OUT / 'task-d-matrix.log'
NODE = os.environ.get('NODE', 'node')


def output_path(name, exception, sample, candidate):
    return OUT / (f'proto5s-L3-FD1-E{exception}-S{sample}-C{candidate}-{name}.json')


def read_cell(name, exception, sample, candidate):
    path = output_path(name, exception, sample, candidate)
    record = json.loads(path.read_text(encoding='utf-8'))[name]
    return {
        'dataset': name,
        'exceptionCap': float(exception),
        'sampleRequested': sample,
        'sampleUsed': record['pairSample'],
        'candidates': candidate,
        'rows': record['n'],
        'columns': record['cols'],
        'totalBytes': record['total'],
        'dataBytes': record['data'],
        'indexEstimateBytes': record['index'],
        'pairCandidatesFullyChecked': record['pairCandidatesFullyChecked'],
        'pairLinksSelected': record['pairLinks'],
        'roundTripBadCols': record['roundTripBadCols'],
    }


def save_results(results):
    temporary = RESULTS.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
    temporary.replace(RESULTS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    results = json.loads(RESULTS.read_text(encoding='utf-8')) if RESULTS.exists() else []
    done = {(r['dataset'], str(r['exceptionCap']), r['sampleRequested'], r['candidates'])
            for r in results}
    total = len(SETS) * len(EXCEPTIONS) * len(SAMPLES) * len(CANDIDATES)
    for dataset in SETS:
        for exception in EXCEPTIONS:
            for sample in SAMPLES:
                for candidate in CANDIDATES:
                    key = (dataset, str(float(exception)), sample, candidate)
                    if key in done:
                        continue
                    path = output_path(dataset, exception, sample, candidate)
                    if path.exists():
                        cell = read_cell(dataset, exception, sample, candidate)
                        results.append(cell)
                        save_results(results)
                        done.add(key)
                        print(f'reused {len(done)}/{total}: {dataset} EXC={exception} SAMPLE={sample} CANDIDATES={candidate}', flush=True)
                        continue

                    environment = os.environ.copy()
                    for name in ('LV', 'FD', 'PAIR', 'MINSAVE', 'MINB', 'MCM', 'FRONTM', 'STREAM', 'SIZE_ONLY'):
                        environment.pop(name, None)
                    environment.update({
                        'EXC': exception,
                        'PAIR_SAMPLE': str(sample),
                        'PAIR_CANDIDATES': str(candidate),
                        'SIZE_ONLY': '1',
                    })
                    command = [NODE, '--max-old-space-size=12000', '--stack-size=65500',
                               'scripts/proto8.cjs', dataset]
                    start = time.monotonic()
                    print(f'start {len(done)+1}/{total}: {dataset} EXC={exception} SAMPLE={sample} CANDIDATES={candidate}', flush=True)
                    run = subprocess.run(command, env=environment, text=True,
                                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                    elapsed = round(time.monotonic() - start, 3)
                    with LOG.open('a', encoding='utf-8') as stream:
                        stream.write(f'\n$ EXC={exception} PAIR_SAMPLE={sample} PAIR_CANDIDATES={candidate} SIZE_ONLY=1 {" ".join(command)}\n')
                        stream.write(run.stdout)
                        stream.write(f'\nexit={run.returncode} elapsed_s={elapsed}\n')
                    if run.returncode:
                        print(run.stdout[-6000:], file=sys.stderr, flush=True)
                        raise SystemExit(f'{dataset} EXC={exception} SAMPLE={sample} CANDIDATES={candidate} failed ({run.returncode}); completed cells retained')
                    cell = read_cell(dataset, exception, sample, candidate)
                    cell['elapsedSeconds'] = elapsed
                    results.append(cell)
                    save_results(results)
                    done.add(key)
                    print(f'done {len(done)}/{total}: {dataset} bytes={cell["totalBytes"]} pair_checks={cell["pairCandidatesFullyChecked"]} elapsed_s={elapsed}', flush=True)

    print(f'complete: {len(results)} cells in {RESULTS}', flush=True)


if __name__ == '__main__':
    main()
