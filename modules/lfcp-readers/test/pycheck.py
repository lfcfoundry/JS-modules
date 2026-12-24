"""Helper of run.js: python3 pycheck.py csv FILE OUT, answers FILE, stretch FILE, or damage FILE COUNT SEED. Copyright (c) 2026 LFC Foundry. MIT License."""
import io, os, random, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'python'))
sys.dont_write_bytecode = True
import lfcp4

how, name = sys.argv[1:3]
if how == 'plain':                       # the same reader without numpy
    lfcp4.np = None
if how in ('csv', 'plain'):
    sys.stdout = io.TextIOWrapper(open(sys.argv[3], 'wb'), encoding='utf-8')
    sys.exit(lfcp4.main(['lfcp4', 'csv', name]))
if how == 'answers':                     # the totals saved in a file must be those of its columns
    with lfcp4.open(name) as t:
        found = t.answers()
        for a in found:
            by, i = t.column(a['by']), {k: n for n, k in enumerate(a['keys'])}
            assert [by.count(k) for k in a['keys']] == list(a['count'])
            for c, o in a['of'].items():
                got = [[] for _ in i]
                for k, v in zip(by, t.column(c)):
                    if v is not None:
                        got[i[k]].append(v)
                for n, v in enumerate(got):
                    assert len(v) == o['values'][n] and (not v or min(v) == o['min'][n] and max(v) == o['max'][n] and abs(sum(v) - o['sum'][n]) <= 1e-9 * max(1, abs(sum(v)))), (a['by'], c, n)
    print(len(found))
    sys.exit()
if how == 'stretch':                     # rows read a stretch at a time must be those of the whole columns
    for lfcp4.np in (lfcp4.np, None):
        t = lfcp4.open(name)
        n, q = range(len(t.names)), lfcp4._quote
        want = b''.join(b','.join(b'' if x is None else q(x.encode()) for x in r) + b'\n' for r in [t.names, *zip(*map(t.written, n))])
        rows = repr(list(zip(*map(t.column, n))))
        for lfcp4.STRETCH in (65536, 1000, 7):
            out = io.BytesIO()
            t.write_csv(out)
            assert out.getvalue() == want and repr(list(t.records())) == rows, lfcp4.STRETCH
    if not t.edited:                     # a wrong checksum is seen before anything is given out
        t._h['groups'][-1][3] ^= 1
        for give in (t.records, lambda: t.write_csv(out)):
            out = io.BytesIO()
            try:
                give()
                sys.exit('a wrong checksum was not seen')
            except lfcp4.DamagedFile:
                assert not out.getvalue()
    sys.exit()
good, R, refused, same = open(name, 'rb').read(), random.Random(int(sys.argv[4])), 0, 0
want = [c for _, c in lfcp4.open(name).columns(text='bytes')]
for i in range(int(sys.argv[3])):
    b = bytearray(good)
    if i % 3 == 0:
        b = b[:R.randrange(len(b))]
    else:
        for _ in range(1 if i % 3 == 1 else 8):
            b[R.randrange(len(b))] ^= 1 << R.randrange(8)
    try:
        t = lfcp4.open(io.BytesIO(bytes(b)))
        got = [c for _, c in t.columns(text='bytes')]
        if repr(got) != repr(want):      # repr: tells 0.0 from -0.0
            sys.exit('damage %d gave wrong values without a message' % i)
        same += 1
    except ValueError:                   # DamagedFile and NewerFile are ValueErrors; anything else is a crash and fails the run
        refused += 1
print(refused, same)
