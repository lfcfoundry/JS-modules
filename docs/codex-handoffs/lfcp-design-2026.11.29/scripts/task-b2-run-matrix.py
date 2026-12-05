# Copyright (c) 2026 LFC Foundry. MIT License
"""Run five alternating one/two-copy Task B memory trials per pinned browser."""
import json
import os
import statistics
import subprocess
import sys
from pathlib import Path

KB = Path('/home/foolhardy/Projects/LFCFoundry/knowledge-base')
KB_REF = '64968b0023fbaa054b5e8d8426511737496793bb'
REPO = Path(__file__).resolve().parents[4]
HANDOFF = REPO / 'docs/codex-handoffs/lfcp-design-2026.11.29'
RUNNER = HANDOFF / 'scripts/task-b-edit-memory.cjs'
SCRATCH = HANDOFF / 'work/cs'
RESULTS = SCRATCH / 'task-b2-memory-runs.json'
LOG_ROOT = Path('/var/tmp/lfcp-b2-run-results-2026-12-05')
FIREFOX = Path('/var/tmp/lfcp-b2-firefox-158-20261204/firefox/firefox')
GECKODRIVER = Path('/home/foolhardy/.local/opt/lfcfoundry-js-modules/bin/geckodriver')
CHROMIUM = Path('/home/foolhardy/.local/opt/lfcfoundry-js-modules/browsers/ungoogled-chromium-156.0.8078.79-1-x86_64_linux/chrome')
WEBKIT_PREFIX = Path('/home/foolhardy/.local/opt/lfcfoundry-js-modules/webkitgtk-2.52.6/prefix')
EXPECTED = {
    'firefox': ('Firefox', '158.0'),
    'chromium': ('Chrome', '156.0.8078.79'),
    'webkit': ('MiniBrowser', '2.52.6'),
}


def read_pinned_policy():
    result = subprocess.run(['git', 'show', f'{KB_REF}:README.md'], cwd=KB,
                            check=True, text=True, stdout=subprocess.PIPE)
    readme = result.stdout
    for phrase in ('Firefox 158.0', '156.0.8078.79', 'WebKitGTK 2.52.6'):
        if phrase not in readme:
            raise SystemExit(f'Cached browsers README {KB_REF} no longer lists {phrase}')
    return readme


def save(results):
    SCRATCH.mkdir(parents=True, exist_ok=True)
    temporary = RESULTS.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
    temporary.replace(RESULTS)


def parse_result(output):
    for line in reversed(output.splitlines()):
        try:
            value = json.loads(line)
            if isinstance(value, dict) and 'processRssEndBytes' in value:
                return value
        except json.JSONDecodeError:
            continue
    return None


def expected_runtime(browser, reported):
    expected_name, expected_version = EXPECTED[browser]
    low = reported.lower()
    if expected_name.lower() not in low or expected_version not in reported:
        raise SystemExit(f'Unexpected runtime for {browser}: {reported!r}; wanted {expected_name} {expected_version}')


def summary(results):
    print('\n### Paired 2-copy minus 1-copy RSS deltas (MiB)')
    print('| Browser | Metric | Median | Range |')
    print('|---|---|---:|---:|')
    for browser in ('firefox', 'chromium', 'webkit'):
        one = {row['repetition']: row for row in results if row['browserKey'] == browser and row['copies'] == 1}
        two = {row['repetition']: row for row in results if row['browserKey'] == browser and row['copies'] == 2}
        for field, label in (('processRssEndBytes', 'end RSS'), ('processRssMaxBytes', 'max sampled RSS'),
                             ('processRssGrowthMaxBytes', 'max RSS growth')):
            deltas = [(two[i][field] - one[i][field]) / 1048576 for i in sorted(one)]
            print(f'| {two[1]["browser"]} | {label} | {statistics.median(deltas):.2f} | {min(deltas):.2f} to {max(deltas):.2f} |')
        heaps = [(two[i]['pageHeapFinalBytes'] - one[i]['pageHeapFinalBytes']) / 1048576
                 for i in sorted(one) if two[i]['pageHeapFinalBytes'] is not None and one[i]['pageHeapFinalBytes'] is not None]
        if heaps:
            print(f'| {two[1]["browser"]} | final page heap | {statistics.median(heaps):.2f} | {min(heaps):.2f} to {max(heaps):.2f} |')


def main():
    if not RUNNER.is_file() or not FIREFOX.is_file() or not GECKODRIVER.is_file() or not CHROMIUM.is_file() or not (WEBKIT_PREFIX / 'bin/WebKitWebDriver').is_file():
        raise SystemExit('A runner or pinned browser prerequisite is missing')
    results = json.loads(RESULTS.read_text(encoding='utf-8')) if RESULTS.exists() else []
    if any(row['browserKey'] not in EXPECTED for row in results):
        raise SystemExit('Unexpected browser in existing Task B2 results')
    LOG_ROOT.mkdir(parents=True, exist_ok=True)
    total = 30
    for browser in ('firefox', 'chromium', 'webkit'):
        first = 2 if browser == 'chromium' else 1
        for repetition in range(1, 6):
            for copies in (first, 3 - first):
                key = (browser, repetition, copies)
                if any((row['browserKey'], row['repetition'], row['copies']) == key for row in results):
                    continue
                # Read the pinned browser policy immediately before every browser launch.
                read_pinned_policy()
                env = os.environ.copy()
                env.update({'FIREFOX_PATH': str(FIREFOX), 'GECKODRIVER_PATH': str(GECKODRIVER),
                            'CHROMIUM': str(CHROMIUM), 'WEBKIT_PREFIX': str(WEBKIT_PREFIX)})
                command = ['node', str(RUNNER), browser, str(copies), '0.001', '10']
                print(f'start {len(results) + 1}/{total}: {browser} repetition {repetition}, copies {copies}', flush=True)
                run = subprocess.run(command, cwd=REPO, env=env, text=True,
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
                name = f'{browser}-r{repetition}-c{copies}.log'
                log_path = LOG_ROOT / name
                log_path.write_text(run.stdout + '\n$ ' + ' '.join(command) + '\n', encoding='utf-8')
                result = parse_result(run.stdout)
                if run.returncode or result is None:
                    print(run.stdout[-5000:], file=sys.stderr)
                    raise SystemExit(f'{browser} repetition {repetition} copies {copies} failed; log preserved at {log_path}')
                expected_runtime(browser, result['browser'])
                if result['completedSaveSteps'] != result['totalSaveSteps']:
                    raise SystemExit(f'{browser} repetition {repetition} copies {copies} completed {result["completedSaveSteps"]}/{result["totalSaveSteps"]}; log preserved at {log_path}')
                results.append({
                    'browserKey': browser, 'browser': result['browser'],
                    'repetition': repetition, 'copies': copies,
                    'completedSaveSteps': result['completedSaveSteps'],
                    'totalSaveSteps': result['totalSaveSteps'],
                    'processRssStartBytes': result['processRssStartBytes'],
                    'processRssMaxBytes': result['processRssMaxBytes'],
                    'processRssEndBytes': result['processRssEndBytes'],
                    'processRssGrowthMaxBytes': result['processRssGrowthMaxBytes'],
                    'pageHeapMaxBytes': result['pageHeapMaxBytes'],
                    'pageHeapFinalBytes': result['pageHeapFinalBytes'],
                    'sampleCount': result['sampleCount'], 'log': str(log_path),
                })
                save(results)
                print(f'done {len(results)}/{total}: {result["browser"]}; {result["completedSaveSteps"]}/{result["totalSaveSteps"]} save steps', flush=True)
    if len(results) != total:
        raise SystemExit(f'Expected {total} successful cells, found {len(results)}')
    summary(results)
    print(f'\nSaved {len(results)}/{total} successful runs in {RESULTS}; raw logs: {LOG_ROOT}')


if __name__ == '__main__':
    main()
