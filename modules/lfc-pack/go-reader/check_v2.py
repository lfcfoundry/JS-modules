# Copyright (c) 2026 LFC Foundry. MIT License.
# Runs the Go reader over the format 2 test files (made by ../test/v2/vectors.cjs into <dir>) and compares every bit.
# usage: python3 -I check_v2.py /path/to/lfcp-read <dir>
import sys, os, glob, json, subprocess
exe, d = sys.argv[1], sys.argv[2]
def run(*a):
    r = subprocess.run([exe, *a], capture_output=True)
    return r.returncode, r.stdout, r.stderr.decode()
bad = n = 0
for f in sorted(glob.glob(os.path.join(d, '*.lfc'))):
    want = json.load(open(f[:-4] + '.want.json')); n += 1
    rc, out, err = run('exact', f)
    e = err.strip() if rc else (None if json.loads(out) == want['columns'] else 'values differ')
    if not e and 'parts' in want:
        rc, out, err = run('parts', f); p = json.loads(out) if not rc else None
        e = err.strip() if rc else (None if p['tables']['extra'] == want['parts']['tables']['extra'] and p['docs'] == want['parts']['docs'] and p['blobs'] == want['parts']['blobs'] else 'parts differ')
    if not e:
        rc, out, err = run('rows', f); k0 = list(want['columns'])[0]
        if rc or len(out.decode().splitlines()) != len(want['columns'][k0]['v']): e = 'rows: ' + err.strip()
        rc2, out2, err2 = run('head', f)
        if rc2 or [c['name'] for c in json.loads(out2)['cols']] != list(want['columns']): e = 'head: ' + err2.strip()
    print('ok  ' if not e else 'FAIL', os.path.basename(f), e or ''); bad += bool(e)
for f in sorted(glob.glob(os.path.join(d, 'mj-*.bin'))):
    want = json.load(open(f[:-4] + '.want.json'))['v']; n += 1
    rc, out, err = run('mj', f)
    if os.path.basename(f) == 'mj-random.bin':   # memory-compression 2.x blocks: a plain refusal until the reader learns them (owner card 11.30: Thursday)
        e = None if rc == 1 and '2.x' in err and 'panic' not in err else 'no plain refusal: ' + err[:100]
    else: e = err.strip() if rc else (None if json.loads(out)['v']['v'] == want else 'values differ')
    print('ok  ' if not e else 'FAIL', os.path.basename(f), e or ''); bad += bool(e)
# damaged files: a plain message and exit 1, never a crash
src = open(os.path.join(d, 'basic.lfc'), 'rb').read(); odd = 0; n += 1
import tempfile
for pos in list(range(0, 60, 7)) + list(range(len(src) - 60, len(src), 5)) + list(range(100, len(src) - 100, len(src) // 40)) + [-1]:
    x = bytearray(src[:len(src) // 2]) if pos < 0 else bytearray(src)
    if pos >= 0: x[pos] ^= 0x5a
    with tempfile.NamedTemporaryFile(suffix='.lfc') as t:
        t.write(x); t.flush(); rc, out, err = run('exact', t.name)
        if rc == 0 and pos < 0 or rc not in (0, 1) or 'panic' in err or 'goroutine' in err: odd += 1; print('damaged byte %d: rc %d %s' % (pos, rc, err[:100]))
if odd: bad += 1
print('go format 2 reader: checked', n, 'files, bad', bad)
sys.exit(1 if bad else 0)
