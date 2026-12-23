# Copyright (c) 2026 LFC Foundry. MIT License.
# Reads the format 2 and 3 test files (made by test/v2/vectors.cjs into <dir>) with python/lfc_pack.py and compares every value.
# usage: python3 -I pyv2.py <dir> [K/N]   (K/N: only every Nth file starting at K, so N copies can share the work; the damaged-file checks run in copy 0)
import sys, os, glob, json, struct, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'python'))
try: import lfc_pack
except ImportError: print('skipped: no zstandard package and Python older than 3.14'); sys.exit(0)

def hexf(x): return struct.pack('>d', x).hex()
def same(got, want):
    for k, w in want.items():
        g = got.get(k)
        if g is None or len(g) != len(w['v']): return 'column %s: %s rows, want %d' % (k, None if g is None else len(g), len(w['v']))
        for i, (a, b) in enumerate(zip(g, w['v'])):
            if w['kind'] == 'num':
                ok = (a is None and b is None) or (a is not None and b is not None and isinstance(a, (int, float)) and hexf(float(a)) == b)
            else: ok = a == b
            if not ok: return 'column %s row %d: %r, want %r' % (k, i, a, b)
    if list(got) != list(want): return 'column order %s' % list(got)
    return None
d = sys.argv[1]; bad = n = 0; K, N = map(int, sys.argv[2].split('/')) if len(sys.argv) > 2 else (0, 1)
for f in sorted(glob.glob(os.path.join(d, '*.lfc')))[K::N]:
    want = json.load(open(f[:-4] + '.want.json')); n += 1; t = time.time()
    try:
        err = same(lfc_pack.read_table(f), want['columns'])
        if not err and 'parts' in want:
            P = lfc_pack.read_parts(f); wp = want['parts']
            err = same(P['tables']['extra'], wp['tables']['extra']) or (None if P['docs'] == wp['docs'] and {k: v.hex() for k, v in P['blobs'].items()} == wp['blobs'] else 'parts differ')
        if not err:
            rows = lfc_pack.read(f); k0 = list(want['columns'])[0]
            if len(rows) != len(want['columns'][k0]['v']): err = 'read() rows'
            hd = lfc_pack.table_head(f); inf = lfc_pack.info(f)
            if [c['name'] for c in hd['cols']] != list(want['columns']) or inf['rows'] != len(rows) or inf['major'] not in (2, 3): err = 'head or info'   # 2.0: saves are format 3
            if not err and not lfc_pack.read_text(f).startswith(b'{'): err = 'read_text'
    except Exception as e: err = '%s: %s' % (type(e).__name__, str(e)[:120])
    print('ok  ' if not err else 'FAIL', os.path.basename(f), '%.1f s' % (time.time() - t), err or ''); bad += bool(err)
for f in sorted(glob.glob(os.path.join(d, 'mj-*.bin')))[K::N]:
    want = json.load(open(f[:-4] + '.want.json'))['v']; n += 1
    try:
        raw = open(f, 'rb').read()   # mj-pk-*: a bare memory-compression 2.x picker column (count first); the rest are containers
        got = lfc_pack._pk_column(raw, lfc_pack._PkR(raw).vi()) if os.path.basename(f).startswith('mj-pk-') else lfc_pack._mj_numbers(raw)
        err = None if [None if x != x else hexf(x) for x in got] == want else 'values differ'
    except Exception as e: err = '%s: %s' % (type(e).__name__, str(e)[:120])
    print('ok  ' if not err else 'FAIL', os.path.basename(f), err or ''); bad += bool(err)
# damaged files are refused with a ValueError, never another error
if K == 0:
    src = open(os.path.join(d, 'basic.lfc'), 'rb').read(); n += 1; odd = 0
    for pos in list(range(0, 60, 7)) + list(range(len(src) - 60, len(src), 5)) + list(range(100, len(src) - 100, len(src) // 40)):
        x = bytearray(src); x[pos] ^= 0x5a
        try: lfc_pack.read_table(bytes(x))
        except ValueError: pass
        except Exception as e: odd += 1; print('damaged byte %d: %s %s' % (pos, type(e).__name__, str(e)[:80]))
    if odd: bad += 1
    try: lfc_pack.read_table(src[:len(src) // 2]); bad += 1; print('FAIL cut-off file read')
    except ValueError: pass
print('python format 2 reader: checked', n, 'files, bad', bad)
sys.exit(1 if bad else 0)
