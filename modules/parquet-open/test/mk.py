#!/usr/bin/env python3
# Copyright (c) 2026 LFC Foundry. MIT License.
"""Makes the test files: python3 mk.py FOLDER      (needs pyarrow; only for making test/files.json.gz again)
or writes what pyarrow reads from given files: python3 mk.py --expect OUT.json FILE...
Every expected cell is one short string: ~ empty, T/F, d + the 16 hex digits of a 64-bit float, s + text, b + hex bytes, [..] list, {..} record or map entry."""
import base64, datetime as dt, decimal, gzip, json, os, random, struct, sys, uuid
import pyarrow as pa, pyarrow.parquet as pq
def num(v): v = float(v); return 'dnan' if v != v else 'd' + struct.pack('>d', v).hex()
def big(v):
    try: return num(v)
    except OverflowError: return num(float('inf') if v > 0 else float('-inf'))
def ms(raw, unit): return raw * 1000.0 if unit == 's' else float(raw) if unit == 'ms' else raw / 1000 if unit == 'us' else (raw // 1000) / 1000
def cell(v, t):   # v: raw arrow scalar
    if not v.is_valid: return '~'
    if isinstance(v, pa.ExtensionScalar): v = v.value; t = v.type
    if pa.types.is_dictionary(t): return cell(v.value, t.value_type) if v.value is not None else '~'
    if pa.types.is_boolean(t): return 'T' if v.as_py() else 'F'
    if pa.types.is_date32(t): return num(v.value * 86400000)
    if pa.types.is_timestamp(t): return num(ms(v.value, t.unit))
    if pa.types.is_time(t): return num(ms(v.cast(pa.int32() if t.bit_width == 32 else pa.int64()).as_py(), t.unit))
    if pa.types.is_integer(t) or pa.types.is_floating(t) or pa.types.is_decimal(t): return big(v.as_py())
    if pa.types.is_string(t) or pa.types.is_large_string(t): return 's' + v.as_buffer().to_pybytes().decode('utf-8', 'replace')
    if pa.types.is_binary(t) or pa.types.is_large_binary(t) or pa.types.is_fixed_size_binary(t): return 'b' + v.as_py().hex()
    if pa.types.is_map(t): return '[' + ','.join('{key:' + cell(e['key'], t.key_type) + ',value:' + cell(e['value'], t.item_type) + '}' for e in v.values) + ']' if v.values is not None else '[]'
    if pa.types.is_list(t) or pa.types.is_large_list(t) or pa.types.is_fixed_size_list(t): return '[' + ','.join(cell(e, t.value_type) for e in v.values) + ']'
    if pa.types.is_struct(t): return '{' + ','.join(t.field(i).name + ':' + cell(v[i], t.field(i).type) for i in range(t.num_fields)) + '}'
    raise Exception('type ' + str(t))
def exact(v, t):
    if not v.is_valid: return '0'
    if pa.types.is_decimal(t): return str(int(v.as_py().scaleb(t.scale, decimal.Context(prec=80))))
    if pa.types.is_timestamp(t): return str(v.value)
    if pa.types.is_time(t): return str(v.cast(pa.int64()).as_py())
    return str(v.as_py())
def expect(t):
    cols = []
    for n, c in zip(t.schema.names, t.columns):
        x = {'name': n, 'cells': [cell(v, c.type) for v in c]}
        if (pa.types.is_integer(c.type) or pa.types.is_decimal(c.type) or pa.types.is_timestamp(c.type) and c.type.unit == 'ns' or pa.types.is_time64(c.type)): x['exact'] = [exact(v, c.type) for v in c]
        cols.append(x)
    return {'rows': t.num_rows, 'cols': cols}
def table(n, seed=5):
    r = random.Random(seed); D = decimal.Decimal
    words = ['', 'a', 'Zürich', '東京', '😀 smile', 'New York', 'line\nbreak', 'x' * 300, 'ﬁ', '\ufeffmark', 'zero\0inside', 'é' * 20, 'prefix-shared-one', 'prefix-shared-two']
    def some(f, p=0.15): return [None if r.random() < p else f(i) for i in range(n)]
    def runs(f): return [None if (i // 200) % 3 == 1 else f(i) for i in range(n)]
    ri = r.randint; ts = lambda i: 1.6e18 + ri(-10**17, 10**17)
    c = [
        ('i8', pa.array(some(lambda i: ri(-128, 127)), pa.int8())), ('u8', pa.array(some(lambda i: ri(0, 255)), pa.uint8())), ('i16', pa.array(runs(lambda i: ri(-32768, 32767)), pa.int16())), ('u16', pa.array(some(lambda i: ri(0, 65535)), pa.uint16())),
        ('i32', pa.array(some(lambda i: ri(-2**31, 2**31 - 1)), pa.int32())), ('u32', pa.array(some(lambda i: ri(0, 2**32 - 1)), pa.uint32())), ('i64', pa.array(some(lambda i: ri(-2**53, 2**53)), pa.int64())), ('i64big', pa.array(some(lambda i: ri(-2**63, 2**63 - 1)), pa.int64())), ('u64big', pa.array(some(lambda i: ri(0, 2**64 - 1)), pa.uint64())),
        ('id', pa.array(list(range(n)), pa.int64())), ('small', pa.array(some(lambda i: i % 7), pa.int64())), ('none', pa.array([None] * n, pa.int32())), ('f16', pa.array(some(lambda i: r.choice([0.0, -0.0, 1.5, -2.25, float('inf'), float('nan'), 6e-8, 65504.0, 0.333251953125])), pa.float16())),
        ('f32', pa.array(some(lambda i: r.choice([r.uniform(-1e6, 1e6), 0.1, float('-inf')])), pa.float32())), ('f64', pa.array(some(lambda i: r.choice([r.gauss(0, 1), 1e300, -0.0, float('nan'), 5e-324])), pa.float64())), ('yes', pa.array(some(lambda i: r.random() < 0.4), pa.bool_())), ('yesreq', pa.array([i % 50 < 25 for i in range(n)], pa.bool_())),
        ('text', pa.array(some(lambda i: r.choice(words)), pa.string())), ('long', pa.array(some(lambda i: 'row %d ' % i + r.choice(words) * ri(0, 3)), pa.string())), ('plainascii', pa.array(['item %05d' % (i * 7919 % n) for i in range(n)], pa.string())), ('cat', pa.array(runs(lambda i: r.choice(['red', 'green', 'blue'])), pa.string()).dictionary_encode()),
        ('bin', pa.array(some(lambda i: bytes(ri(0, 255) for _ in range(ri(0, 9)))), pa.binary())), ('fix', pa.array(some(lambda i: bytes(ri(0, 255) for _ in range(5))), pa.binary(5))),
        ('d9', pa.array(some(lambda i: D(ri(-10**9 + 1, 10**9 - 1)).scaleb(-2)), pa.decimal128(9, 2))), ('d18', pa.array(some(lambda i: D(ri(-10**18 + 1, 10**18 - 1)).scaleb(-4)), pa.decimal128(18, 4))), ('d38', pa.array(some(lambda i: D(ri(-10**ri(2, 37), 10**ri(2, 37))).scaleb(-10, decimal.Context(prec=60))), pa.decimal128(38, 10))), ('d60', pa.array(some(lambda i: D(ri(-10**ri(2, 59), 10**ri(2, 59))).scaleb(-30, decimal.Context(prec=80))), pa.decimal256(60, 30))),
        ('date', pa.array(some(lambda i: ri(-40000, 60000)), pa.int32()).cast(pa.date32())), ('tms', pa.array(some(lambda i: int(ts(i)) // 10**6), pa.timestamp('ms', 'UTC'))), ('tus', pa.array(some(lambda i: int(ts(i)) // 1000), pa.timestamp('us'))), ('tns', pa.array(some(lambda i: int(ts(i))), pa.timestamp('ns'))), ('tnsround', pa.array(some(lambda i: int(ts(i)) // 1000 * 1000), pa.timestamp('ns'))),
        ('ms', pa.array(some(lambda i: ri(0, 86399999)), pa.time32('ms'))), ('us', pa.array(some(lambda i: ri(0, 86399999999)), pa.time64('us'))), ('ns', pa.array(some(lambda i: ri(0, 86399999999999)), pa.time64('ns'))),
        ('li', pa.array(some(lambda i: [None if r.random() < .2 else ri(0, 99) for _ in range(ri(0, 4))]), pa.list_(pa.int32()))), ('ll', pa.array(some(lambda i: [None if r.random() < .2 else [r.choice(words[:6]) for _ in range(ri(0, 3))] for _ in range(ri(0, 3))]), pa.list_(pa.list_(pa.string())))),
        ('st', pa.array(some(lambda i: {'a': None if i % 5 == 0 else i, 'b': r.choice(words[:5] + [None]), 'in': None if i % 11 == 0 else {'z': i / 3}}), pa.struct([('a', pa.int64()), ('b', pa.string()), ('in', pa.struct([('z', pa.float64())]))]))),
        ('ls', pa.array(some(lambda i: [{'k': j, 'v': [True, None, False][: ri(0, 3)] if j else None} for j in range(ri(0, 3))]), pa.list_(pa.struct([('k', pa.int32()), ('v', pa.list_(pa.bool_()))])))),
        ('mp', pa.array(some(lambda i: [(w, None if r.random() < .3 else ri(0, 9)) for w in r.sample(['x', 'y', 'z'], ri(0, 3))]), pa.map_(pa.string(), pa.int32()))),
    ]
    f = [pa.field(k, a.type, nullable=k not in ('id', 'yesreq', 'plainascii')) for k, a in c]; return pa.table([a for _, a in c], schema=pa.schema(f))
def files(d):
    t = table(400); flat = t.select([n for n in t.column_names if n not in ('li', 'll', 'st', 'ls', 'mp')]); w = lambda n, t, **k: pq.write_table(t, os.path.join(d, n + '.parquet'), write_statistics=False, store_schema=False, **k)
    w('snappy', t, compression='snappy', row_group_size=150, version='2.6'); w('plain-v1', t, compression='none', use_dictionary=False, data_page_size=600, write_batch_size=50); w('zstd-v2', t, compression='zstd', data_page_version='2.0', row_group_size=170, data_page_size=700, write_batch_size=60)
    w('gzip', flat, compression='gzip', data_page_size=900, write_batch_size=100); w('brotli', flat, compression='brotli'); w('lz4', t, compression='lz4', data_page_version='2.0', use_dictionary=False)
    w('mixed', t, compression='snappy', dictionary_pagesize_limit=400, data_page_size=500, write_batch_size=40); w('int96', t.select(['tns', 'tus', 'id']), use_deprecated_int96_timestamps=True)
    e = {'i8': 'D', 'i32': 'D', 'u32': 'D', 'i64': 'D', 'i64big': 'D', 'u64big': 'D', 'id': 'D', 'small': 'D', 'none': 'D', 'tus': 'D', 'date': 'D', 'text': 'L', 'long': 'A', 'plainascii': 'A', 'bin': 'L', 'fix': 'A', 'f32': 'S', 'f64': 'S', 'f16': 'S', 'tns': 'S', 'i16': 'S', 'd9': 'S', 'd38': 'S', 'yes': 'R', 'yesreq': 'R'}
    q = {'D': 'DELTA_BINARY_PACKED', 'L': 'DELTA_LENGTH_BYTE_ARRAY', 'A': 'DELTA_BYTE_ARRAY', 'S': 'BYTE_STREAM_SPLIT', 'R': 'RLE'}; x = t.select(list(e))
    for v in ('1.0', '2.0'): w('enc-v' + v[0], x, compression='snappy', use_dictionary=False, column_encoding={k: q[z] for k, z in e.items()}, data_page_version=v, data_page_size=800, write_batch_size=70)
    w('decint', t.select(['d9', 'd18']), store_decimal_as_integer=True); w('empty', t.slice(0, 0)); w('one', t.slice(3, 1)); 
    n = 20000; w('split', pa.table({'n': pa.array([None if i % 9 == 0 else i * 1.5 for i in range(n)]), 's': pa.array([None if i % 13 == 0 else ('ä' if i % 3 else '') + str(i * 7919 % 20011) for i in range(n)]), 'l': pa.array([[i, i + 1][: i % 3] for i in range(n)])}), compression='snappy', use_dictionary=['s'], dictionary_pagesize_limit=30000, data_page_size=4096, write_batch_size=512)   # what it holds is worked out again in run.js
    return t
if __name__ == '__main__':
    if sys.argv[1] == '--expect':
        o = {}
        for f in sys.argv[3:]:
            try: o[f] = expect(pq.ParquetFile(f).read())
            except Exception as e: o[f] = {'error': str(e)[:200]}
        json.dump(o, open(sys.argv[2], 'w')); sys.exit()
    d = sys.argv[1]; t = files(d); all_ = expect(t); o = []; names = t.column_names
    for f in sorted(os.listdir(d)):
        if not f.endswith('.parquet'): continue
        p = os.path.join(d, f); x = {'name': f[:-8], 'file': base64.b64encode(open(p, 'rb').read()).decode()}; o.append(x)
        if f != 'split.parquet':   # each file holds some columns and rows of the one table; make sure pyarrow reads them back like that
            q = pq.read_table(p); e = expect(q); x['cols'] = [names.index(n) for n in q.column_names]; x['from'] = 3 if f == 'one.parquet' else 0; x['rows'] = q.num_rows
            for c in e['cols']:
                if c['cells'] != all_['cols'][names.index(c['name'])]['cells'][x['from']:x['from'] + q.num_rows]: sys.exit(f + ': ' + c['name'] + ' reads back differently')
    b = gzip.compress(json.dumps({'table': all_, 'files': o}, ensure_ascii=False).encode(), 9, mtime=0); open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'files.json.gz'), 'wb').write(b); print(len(o), 'files', len(b), 'bytes')
