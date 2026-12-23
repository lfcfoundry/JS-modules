#!/usr/bin/env python3
# Copyright (c) 2026 LFC Foundry. MIT License.
"""Reader for LFC-pack files (.json.lfc), the format written by lfc-pack.js.

    import lfc_pack
    rows = lfc_pack.read('events.json.lfc')          # list of dicts, one per input line (value-exact)
    data = lfc_pack.read_text('events.json.lfc')     # bytes of the NDJSON text (byte-exact if the file was packed with exact=true)
    info = lfc_pack.info('events.json.lfc')
    cols = lfc_pack.read_table('table.lfc')            # format 2 tables (lfc-pack 1.0.0+): {column name: list of values}
    head = lfc_pack.table_head('table.lfc')            # format 2: column facts from the start of the file

Needs the `zstandard` package (pip install zstandard) or Python 3.14's compression.zstd. Reads whole files; blocks are checked with CRC32.
Whole numbers come back as int and numbers with decimals as float. Keys are in the order the writer kept (first seen per block, or the row's own order when packed with exact=true).
"""
import array, json, math, re, struct, sys, zlib
from decimal import Decimal

try:
    from compression import zstd as _z
    def _decompress(b): return _z.decompress(b)
except ImportError:
    import zstandard as _zs
    def _decompress(b):
        # format 3: a piece may be several frames back to back (long text split at the idle repack); decompressobj stops at
        # the end of one frame, so go on with what it leaves over
        out, d = b'', bytes(b)
        while d:
            o = _zs.ZstdDecompressor().decompressobj(); out += o.decompress(d); d = o.unused_data
        return out

def _dz(b, n):
    # a frame must decode to exactly the length the block layout declares (LAYOUT-SPEC.md 1.1)
    try: out = _decompress(b)
    except Exception as e: raise ValueError('damaged zstd frame (%s)' % str(e)[:60])
    if len(out) != n: raise ValueError('zstd frame decodes to %d bytes, layout says %d' % (len(out), n))
    return out


MAGIC = b'LFC1'
_WIDTH = ['<u1', '<u2', '<u4', '<i1', '<i2', '<i4', '<f8']
_ITEM = [1, 2, 4, 1, 2, 4, 8]
_FMT = ['B', 'H', 'I', 'b', 'h', 'i', 'd']
CODES_KEY = 2147483001


def _fnv(s):
    h = 2166136261
    b = s.encode('utf-16-le')
    for i in range(0, len(b), 2):
        h = ((h ^ (b[i] | (b[i + 1] << 8))) * 16777619) & 0xFFFFFFFF
    return h


def _typed(raw, kind, n):
    import array
    a = array.array(_FMT[kind]); a.frombytes(raw[:n * _ITEM[kind]])
    return a


def _num(x):
    return int(x) if isinstance(x, float) and x == x and abs(x) < 9007199254740992 and x == int(x) else x


_LONE = re.compile('[\ud800-\udfff]')


def _jsnum(x):
    # the text JavaScript's JSON.stringify gives for a number (so read_text matches the writer's canonical text)
    if isinstance(x, bool): return 'true' if x else 'false'
    if isinstance(x, int):
        return str(x) if abs(x) < 10 ** 21 else _jsnum(float(x))
    if x != x or x in (float('inf'), float('-inf')): return 'null'
    if x == 0: return '0'   # JSON.stringify(-0) is "0"
    sign = '-' if x < 0 else ''
    d = Decimal(repr(abs(x))).normalize().as_tuple()
    digits = ''.join(map(str, d.digits)).rstrip('0') or '0'; k = len(digits); n = d.exponent + len(d.digits)   # value = 0.DIGITS * 10^n
    if k <= n <= 21: r = digits + '0' * (n - k)
    elif 0 < n <= 21: r = digits[:n] + '.' + digits[n:]
    elif -6 < n <= 0: r = '0.' + '0' * (-n) + digits
    else:
        e = n - 1; es = ('+' if e >= 0 else '-') + str(abs(e))
        r = digits[0] + ('.' + digits[1:] if k > 1 else '') + 'e' + es
    return sign + r


def _jsstr(s):
    t = json.dumps(s, ensure_ascii=False)
    return _LONE.sub(lambda m: '\\u%04x' % ord(m.group()), t) if _LONE.search(t) else t


def _jsdumps(o):
    out, stack = [], [('value', o)]
    while stack:
        kind, value = stack.pop()
        if kind == 'text':
            out.append(value)
        elif value is None:
            out.append('null')
        elif isinstance(value, str):
            out.append(_jsstr(value))
        elif isinstance(value, (bool, int, float)):
            out.append(_jsnum(value))
        elif isinstance(value, list):
            out.append('['); stack.append(('text', ']'))
            for i in range(len(value) - 1, -1, -1):
                stack.append(('value', value[i]))
                if i: stack.append(('text', ','))
        else:
            # JavaScript puts keys that look like array indexes first, in numeric order
            keys = list(value.keys()); indexes = sorted((k for k in keys if k.isascii() and k.isdigit() and (k == '0' or k[0] != '0') and len(k) <= 10 and int(k) < 4294967295), key=int)
            seen = set(indexes); keys = indexes + [k for k in keys if k not in seen]
            out.append('{'); stack.append(('text', '}'))
            for i in range(len(keys) - 1, -1, -1):
                key = keys[i]
                stack.append(('value', value[key])); stack.append(('text', ':')); stack.append(('text', _jsstr(key)))
                if i: stack.append(('text', ','))
    return ''.join(out)


_NUM = re.compile(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?')


def _num_tokens(text):
    out = []; i = 0; n = len(text)
    while i < n:
        c = text[i]
        if c == '"':
            i += 1
            while i < n and text[i] != '"': i += 2 if text[i] == '\\' else 1
            i += 1
        elif c == '-' or c.isdigit():
            m = _NUM.match(text, i); out.append((m.start(), m.end())); i = m.end()
        else: i += 1
    return out


def _respell(canon, spells):
    toks = _num_tokens(canon); rep = dict((k, t) for k, t in spells); out = []; p = 0
    for k, (a, b) in enumerate(toks):
        out.append(canon[p:a]); out.append(rep.get(k, canon[a:b])); p = b
    out.append(canon[p:]); return ''.join(out)



def read_footer(data):
    if len(data) < 17 or data[-4:] != MAGIC: raise ValueError('not an LFC-pack file')
    flen, fcrc, major, minor = struct.unpack('<IIHH', data[-16:-4])
    if major == 2: raise ValueError('LFCP: this is a format 2 file; ' + _RETIRED)
    if major == 3: raise ValueError('this is a format 3 table file (lfc-pack 2.0.0 or later): use read_table(), read() or table_head()')
    if major > 1: raise ValueError('unsupported format major %d' % major)
    if flen > len(data) - 16: raise ValueError('footer length out of range')
    f = data[len(data) - 16 - flen:len(data) - 16]
    if zlib.crc32(f) != fcrc: raise ValueError('footer checksum mismatch')
    body = _decompress(f[1:]) if f[0] == 1 else f[1:]
    sec, p = {}, 0
    known = {1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 19}   # 19 = label tables of flat blocks (format minor 4); 15 = number spellings (byte-exact files written with spelling mode), 16 = shared tables of nested blocks
    while p < len(body):
        sid, fl, ln = struct.unpack('<HHI', body[p:p + 8])
        if sid in known: sec[sid] = body[p + 8:p + 8 + ln]
        elif fl & 1: raise ValueError('required section %d not supported by this reader' % sid)
        p += 8 + ln
    if 19 in sec: _reg_labels(sec[19])
    return {'major': major, 'minor': minor, 'body_end': len(data) - 16 - flen, 'sec': sec}


def _json(b): return json.loads(b.decode('utf-8')) if b is not None else None


class _Cur:
    def __init__(self, data, pos): self.d, self.p = data, pos
    def take(self, n):
        x = self.d[self.p:self.p + n]; self.p += n; return x


def _block_header(b):
    hl = struct.unpack('<I', b[:4])[0]
    return json.loads(b[4:4 + hl].decode('utf-8')), 4 + hl


# ---------------------------------------------------------------- nested blocks
def _decimals(raw, n):
    # width-7 number column: byte 0 is the decimals d (bits 0-3; bit 7: differences against the value k places back, k - 1 in bits 4-6), then n varints of the zigzag whole numbers; value = whole / 10^d
    if len(raw) < 1 or (raw[0] & 15) > 9: raise ValueError('bad decimal column')
    d, delta, k = raw[0] & 15, raw[0] & 128, ((raw[0] >> 4) & 7) + 1
    u = _varints(raw[1:], n); sc = 10 ** d; out = []; w = []
    for i, x in enumerate(u):
        v = _unzz(x)
        if delta:
            v += w[i - k] if i >= k else 0
            if abs(v) > 2 ** 53: raise ValueError('number column out of range')
        w.append(v); out.append(v / sc)
    return out


def _read_nested(b, shared=None):
    h, p = _block_header(b); c = _Cur(b, p)
    if (h.get('sp') == 1 and h.get('g') == 1) or (h.get('sp') == 2 and h.get('g') != 1): raise ValueError('bad string layout')
    if h.get('g') == 1: return _read_nested_shared(b, h, c, shared)
    cmeta = json.loads(_dz(c.take(h['cm'][1]), h['cm'][0]).decode('utf-8'))
    D = _dz(c.take(h['p'][0]), h['len'][0]).decode('ascii').split('\0')
    sd = json.loads(_dz(c.take(h['p'][1]), h['len'][1]).decode('utf-8'))
    for i, ix in enumerate(sd['idx']):
        if not 0 <= ix < len(D): raise ValueError('side list index out of range')
        D[ix] = sd['str'][i]
    skel = _dz(c.take(h['p'][2]), h['len'][2]).decode('utf-8').split('\n')
    ids = _typed(_dz(c.take(h['ids'][2]), h['ids'][1] * _ITEM[h['ids'][0]]), h['ids'][0], h['ids'][1])
    if h.get('sp') == 1: return _read_nested_paths(h, c, D, skel, ids, cmeta)
    fa = h['fa']
    flags = _dz(c.take(fa[1]), fa[0]); rep = _typed(_dz(c.take(fa[4]), fa[3] * _ITEM[fa[2]]), fa[2], fa[3])
    cols = {}
    for ent in cmeta:
        key, kind, count, plen = ent[:4]
        if kind == 7:
            if len(ent) < 5: raise ValueError('decimal column without raw length')
            cols[key] = _decimals(_dz(c.take(plen), ent[4]), count)
        else: cols[key] = _typed(_dz(c.take(plen), count * _ITEM[kind]), kind, count)
    codes = []; nxt = 0; ri = 0
    for i in range(fa[5]):
        if (flags[i >> 3] >> (i & 7)) & 1: codes.append(nxt); nxt += 1
        else: codes.append(int(rep[ri])); ri += 1
    strs = [D[k] for k in codes]
    return _build_nested(cols, strs, [skel[i] for i in ids[:h['n']]])


def _nested_cols(c, cmeta):
    cols = {}
    for ent in cmeta:
        key, kind, count, plen = ent[:4]
        if kind == 7:
            if len(ent) < 5: raise ValueError('decimal column without raw length')
            cols[key] = _decimals(_dz(c.take(plen), ent[4]), count)
        else: cols[key] = _typed(_dz(c.take(plen), count * _ITEM[kind]), kind, count)
    return cols


def _path_codes(h, c):
    # per-path strings (header sp = 1): a table [hash, entries, cells] per string path; each path has its own flags (starting on a fresh byte) and repeats -> (table, entry number of every cell, path after path: path base + local number)
    sf = h['sf']
    tab = json.loads(_dz(c.take(sf[1]), sf[0]).decode('utf-8'))
    flags = _dz(c.take(sf[3]), sf[2])
    if sf[4] not in (0, 1, 2): raise ValueError('bad repeat width')
    rep = _typed(_dz(c.take(sf[6]), sf[5] * _ITEM[sf[4]]), sf[4], sf[5])
    if not isinstance(tab, list): raise ValueError('string path table')
    for e in tab:
        if not isinstance(e, list) or len(e) < 3 or not all(isinstance(x, int) and not isinstance(x, bool) for x in e[:3]) or not (0 <= e[1] <= e[2]) or (e[1] == 0 and e[2] != 0): raise ValueError('string path table')
    if sum(e[2] - e[1] for e in tab) != sf[5] or sum((e[2] + 7) >> 3 for e in tab) != sf[2]: raise ValueError('string path table')
    if len({e[0] for e in tab}) != len(tab): raise ValueError('string path table')
    out, base, ri, fo = [], 0, 0, 0
    for hh, e, n in (x[:3] for x in tab):
        nxt = 0
        for i in range(n):
            if (flags[fo + (i >> 3)] >> (i & 7)) & 1: out.append(base + nxt); nxt += 1
            else:
                k = int(rep[ri]); ri += 1
                if k >= e: raise ValueError('string code out of range')
                out.append(base + k)
        if nxt != e: raise ValueError('string flags')
        base += e; fo += (n + 7) >> 3
    return tab, out, base


def _path_strings(tab, strs):
    # the strings of the cells (path after path) cut into one list per path: hash -> [strings, next]
    sp, p = {}, 0
    for e in tab:
        sp[e[0]] = [strs[p:p + e[2]], 0]; p += e[2]
    return sp


def _read_nested_paths(h, c, D, skel, ids, cmeta):
    tab, codes, ET = _path_codes(h, c)
    cols = _nested_cols(c, cmeta)
    if ET != h['count']: raise ValueError('string path table')
    if h['count'] and len(D) != h['count']: raise ValueError('dictionary count')
    return _build_nested(cols, None, [skel[i] for i in ids[:h['n']]], _path_strings(tab, [D[k] for k in codes]))


def _build_nested(cols, strs, shapes, sp=None):
    # rows from the column arrays, the strings in walk order (or, with sp, per string path: hash -> [strings, next]) and each row's shape (skeleton JSON text)
    state = {'ti': 0}
    cur = {}

    def col(hh):
        if hh not in cur: cur[hh] = [cols.get(hh, []), 0]
        return cur[hh]

    def scol(hh):
        if hh not in sp: raise ValueError('string path table')
        return sp[hh]

    def desc(s, path):
        if s == 1: return ('S', scol(_fnv(path))) if sp is not None else ('s',)
        if s == 2: return ('n', col(_fnv(path)))
        if s == 3: return ('b', col(_fnv(path + '?')))
        if s == 4: return ('z',)
        if s == 5: return ('J', scol(_fnv(path))) if sp is not None else ('j',)
        if isinstance(s, list): return ('a', [desc(x, path + '[]') for x in s])
        items = []
        for k, v in s.items():
            if v == 1 and sp is not None: items.append((k, 'S', scol(_fnv(path + '.' + k))))
            elif v == 1: items.append((k, 's', None))
            elif v == 2: items.append((k, 'n', col(_fnv(path + '.' + k))))
            elif v == 3: items.append((k, 'b', col(_fnv(path + '.' + k + '?'))))
            elif v == 4: items.append((k, 'z', None))
            else: items.append((k, 'o', desc(v, path + '.' + k)))
        return ('o', items)

    def build(d):
        t = d[0]
        if t == 'o':
            o = {}
            for k, kind, x in d[1]:
                if kind == 's': v = strs[state['ti']]; state['ti'] += 1
                elif kind == 'S': v = x[0][x[1]]; x[1] += 1
                elif kind == 'n': v = _num(x[0][x[1]]); x[1] += 1
                elif kind == 'b': v = x[0][x[1]] == 1; x[1] += 1
                elif kind == 'z': v = None
                else: v = build(x)
                o[k] = v
            return o
        if t == 's': v = strs[state['ti']]; state['ti'] += 1; return v
        if t == 'n': x = d[1]; v = _num(x[0][x[1]]); x[1] += 1; return v
        if t == 'b': x = d[1]; v = x[0][x[1]] == 1; x[1] += 1; return v
        if t == 'z': return None
        if t == 'j': v = json.loads(strs[state['ti']]); state['ti'] += 1; return v
        if t == 'S': x = d[1]; v = x[0][x[1]]; x[1] += 1; return v
        if t == 'J': x = d[1]; v = json.loads(x[0][x[1]]); x[1] += 1; return v
        return [build(x) for x in d[1]]

    plans, out = {}, []
    for sk in shapes:
        d = plans.get(sk)
        if d is None: d = plans[sk] = desc(json.loads(sk), '')
        out.append(build(d))
    if sp is not None:
        for x in sp.values():
            if x[1] != len(x[0]): raise ValueError('string cells left over')
    return out


def _read_nested_shared(b, h, c, shared):
    # a nested block that uses the file's shared tables (header g = 1): no first-appearance flags; codes below count pick the block's own strings, the rest the shared strings (code - count); shape ids below kc the block's own shapes, the rest the shared shapes
    if shared is None: raise ValueError('shared tables missing')
    cmeta = json.loads(_dz(c.take(h['cm'][1]), h['cm'][0]).decode('utf-8'))
    D = _dz(c.take(h['p'][0]), h['len'][0]).decode('ascii').split('\0')
    L, LK = h['count'], h['kc']
    if L and len(D) != L: raise ValueError('dictionary count')
    sd = json.loads(_dz(c.take(h['p'][1]), h['len'][1]).decode('utf-8'))
    for i, ix in enumerate(sd['idx']):
        if not 0 <= ix < len(D): raise ValueError('side list index out of range')
        D[ix] = sd['str'][i]
    skel = _dz(c.take(h['p'][2]), h['len'][2]).decode('utf-8').split('\n')
    if not LK: skel = []
    if len(skel) != LK: raise ValueError('shape count')
    ids = _typed(_dz(c.take(h['ids'][2]), h['ids'][1] * _ITEM[h['ids'][0]]), h['ids'][0], h['ids'][1])
    tab = None
    if h.get('sp') == 2:   # with per-path strings: a path table [hash, cells], then the codes as below, path after path
        t2 = json.loads(_dz(c.take(h['pt'][1]), h['pt'][0]).decode('utf-8'))
        if not isinstance(t2, list): raise ValueError('string path table')
        for e in t2:
            if not isinstance(e, list) or len(e) < 2 or not all(isinstance(x, int) and not isinstance(x, bool) for x in e[:2]) or e[1] < 0: raise ValueError('string path table')
        if len({e[0] for e in t2}) != len(t2) or sum(e[1] for e in t2) != h['cd'][1]: raise ValueError('string path table')
        tab = [[e[0], 0, e[1]] for e in t2]
    if h['cd'][0] not in (0, 1, 2): raise ValueError('bad string code width')
    codes = _typed(_dz(c.take(h['cd'][2]), h['cd'][1] * _ITEM[h['cd'][0]]), h['cd'][0], h['cd'][1])
    cols = {}
    for ent in cmeta:
        key, kind, count, plen = ent[:4]
        if kind == 7:
            if len(ent) < 5: raise ValueError('decimal column without raw length')
            cols[key] = _decimals(_dz(c.take(plen), ent[4]), count)
        else: cols[key] = _typed(_dz(c.take(plen), count * _ITEM[kind]), kind, count)
    GS, GK = shared['s'], shared['k']
    strs = []
    for k in codes:
        k = int(k)
        if k < L: strs.append(D[k])
        elif k - L < len(GS): strs.append(GS[k - L])
        else: raise ValueError('string code out of range')
    shapes = []
    for i in ids[:h['n']]:
        i = int(i)
        if i < LK: shapes.append(skel[i])
        elif i - LK < len(GK): shapes.append(GK[i - LK])
        else: raise ValueError('shape id out of range')
    if tab is not None: return _build_nested(cols, None, shapes, _path_strings(tab, strs))
    return _build_nested(cols, strs, shapes)


# ---------------------------------------------------------------- flat blocks
def _bitunpack(b, n, w):
    out, mask, bp = [0] * n, (1 << w) - 1, 0
    for i in range(n):
        byte = bp >> 3
        v = int.from_bytes(b[byte:byte + 5].ljust(5, b'\0'), 'little') >> (bp & 7)
        out[i] = v & mask; bp += w
    return out


def _varints(b, n):
    out, p = [0] * n, 0
    for i in range(n):
        c = b[p]; p += 1
        if c < 128: out[i] = c; continue
        u, m = c & 127, 128
        while True:
            c = b[p]; p += 1; u += (c & 127) * m; m *= 128
            if u > 2 ** 53 or m > 2 ** 56: raise ValueError('varint over 2^53')
            if not c & 128: break
        out[i] = u
    return out


def _unzz(x): return x // 2 if x % 2 == 0 else -(x + 1) // 2


def _untemplate(n, fr):
    tl = fr[0].decode('utf-8').split('\0') if n else []
    parts = [t.split('\x01') for t in tl]
    ids = [fr[1][i] | (fr[1][n + i] << 8) for i in range(n)]
    kinds, nb = fr[4], fr[3]
    tx = fr[2].decode('utf-8').split('\0') if len(fr[2]) else []
    cnt = [0] * len(tl); first = [False] * len(tl); order = []
    for i in ids:
        cnt[i] += 1
        if not first[i]:
            first[i] = True
            for k in range(len(parts[i]) - 1): order.append((i, k))
    store, np_, tp = {}, 0, 0
    for j, key in enumerate(order):
        c = cnt[key[0]]
        if kinds[j]:
            vals, a = [], 0
            for _ in range(c):
                b = nb[np_]; np_ += 1; u = b & 127; mul = 128
                while b & 128: b = nb[np_]; np_ += 1; u += (b & 127) * mul; mul *= 128
                a += _unzz(u); vals.append(str(a))
        else:
            vals = tx[tp].split('\n'); tp += 1
        store[key] = vals
    seen = [0] * len(tl); out = []
    for i in ids:
        arr = parts[i]; s = arr[0]; c = seen[i]; seen[i] += 1
        for k in range(1, len(arr)): s += store[(i, k - 1)][c] + arr[k]
        out.append(s)
    return out


def _date_text(t, f):
    # f bit 1: no fraction; bit 2: a space instead of T; bit 4: six fraction digits, t in whole microseconds (else milliseconds)
    if f not in (0, 1, 2, 3, 4, 6) or t < 0 or t > (2 ** 53 if f & 4 else 253402300799999): raise ValueError('damaged block: unknown date form or out of range')
    us = 0
    if f & 4: us = t % 1000; t = t // 1000
    ms = t % 1000; s = t // 1000; se = s % 60; m = s // 60; mi = m % 60; h = (m // 60) % 24; z = (m // 60) // 24 + 719468
    era = z // 146097; doe = z - era * 146097; yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365; y = yoe + era * 400
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100); mp = (5 * doy + 2) // 153; d = doy - (153 * mp + 2) // 5 + 1; mo = mp + 3 if mp < 10 else mp - 9
    if mo <= 2: y += 1
    out = '%04d-%02d-%02d%s%02d:%02d:%02d' % (y, mo, d, ' ' if f & 2 else 'T', h, mi, se)
    if f & 1: return out
    return out + ('.%03d%03d' % (ms, us) if f & 4 else '.%03d' % ms)


_LABTAB = {}   # label tables by name (footer section 19: u32 hl, JSON {name: [offset, length, count]}, then the joined labels)


def _reg_labels(b):
    hl = struct.unpack('<I', b[:4])[0]; t = json.loads(b[4:4 + hl].decode('utf-8')); base = 4 + hl
    for name, e in t.items():
        if not (isinstance(e, list) and len(e) == 3 and e[0] >= 0 and e[1] >= 0 and base + e[0] + e[1] <= len(b) and e[2] >= 1): raise ValueError('damaged file: label tables')
        if name not in _LABTAB:
            lab = bytes(b[base + e[0]:base + e[0] + e[1]]).decode('utf-8').split('\0')
            if len(lab) != e[2]: raise ValueError('damaged file: label table count')
            _LABTAB[name] = lab


# ---------------------------------------------------------------- 'M' columns (0.27.0): memory-compression's V3 number format, read only.
# A port of decodePage/decode/expand in modules/memory-compression/src/v3.js; every step is double arithmetic in the same order, so the values are bit-identical.
_V3_MARK = 4194304
_F10 = [float('1e' + str(i)) for i in range(23)]
_IF10 = [float('1e-' + str(i)) for i in range(23)]


class _V3R:
    __slots__ = ('b', 'p')

    def __init__(self, b): self.b = b; self.p = 0

    def u8(self):
        if self.p >= len(self.b): raise ValueError('M column cut off')
        x = self.b[self.p]; self.p += 1; return x

    def vi(self):
        x = 0; m = 1; k = 0
        while True:
            if self.p >= len(self.b) or k > 8: raise ValueError('M column cut off')
            c = self.b[self.p]; self.p += 1; k += 1; x += (c & 127) * m; m *= 128
            if not c & 128: return x

    def zi(self):
        z = self.vi(); return -(z + 1) // 2 if z % 2 else z // 2

    def f64(self):
        v = struct.unpack_from('<d', self.b, self.p)[0]; self.p += 8; return v


def _v3_spread(w, L):
    T = 1 << L; sym = [0] * T; step = (T >> 1) + (T >> 3) + 3; mask = T - 1; p = 0
    for s in range(len(w)):
        for _ in range(w[s]): sym[p] = s; p = (p + step) & mask
    if p: raise ValueError('M column: bad table')
    return sym


def _v3_decode(u):   # latents: bins + 4-way tANS in batches of 256
    r = _V3R(u); n = r.vi()
    if n > (1 << 21): raise ValueError('M column: bad count')
    if not n: return []
    K = r.vi(); L = r.u8()
    if not (1 <= K <= 4096 and 1 <= L <= 12): raise ValueError('M column: bad bins')
    lo = [0] * K; ob = [0] * K; prev = 0
    for k in range(K):
        lo[k] = prev + r.vi(); ob[k] = r.u8()
        if ob[k] > 53: raise ValueError('M column: bad bins')
        prev = lo[k] + 1
    wt = None
    if K > 1:
        wt = [r.vi() + 1 for _ in range(K)]
        if sum(wt) != 1 << L: raise ValueError('M column: bad weights')
    bits = bytes(u[r.p:]) + bytes(16); pos = 0; mx = (len(u) - r.p) * 8
    fb = int.from_bytes

    def get(nb):
        nonlocal pos
        if not nb: return 0
        i = pos >> 3; v = (fb(bits[i:i + 8], 'little') >> (pos & 7)) & ((1 << nb) - 1); pos += nb
        return v
    if K == 1:
        b = ob[0]; l0 = lo[0]; return [l0 + get(b) for _ in range(n)]
    T = 1 << L; sym = _v3_spread(wt, L); nxt = list(wt); ts = [0] * T; tn = [0] * T; tb = [0] * T
    for x0 in range(T):
        s = sym[x0]; x = nxt[s]; nxt[s] += 1; nb = L - (x.bit_length() - 1); ts[x0] = s; tn[x0] = nb; tb[x0] = (x << nb) - T
    xs = [get(L) for _ in range(4)]; out = [0] * n
    for b0 in range(0, n, 256):
        b1 = min(n, b0 + 256); bi = [0] * (b1 - b0)
        for i in range(b0, b1):
            j = i & 3; x = xs[j]; bi[i - b0] = ts[x]; xs[j] = tb[x] + get(tn[x])
        for i in range(b0, b1):
            k = bi[i - b0]; out[i] = lo[k] + get(ob[k])
    if pos > mx: raise ValueError('M column cut off')
    return out


def _v3_scl(v, e, f, dv): return v * _F10[f] / _F10[e] if dv else v * _F10[f] * _IF10[e]


def _v3_expand(mode, base, g, dmin, d1, lat, n):
    base = float(base); g = float(g); dmin = float(dmin); out = [0.0] * n
    if mode == 0:
        for i in range(n): out[i] = base + g * lat[i]
    elif mode == 1:
        v = base; out[0] = v
        for i in range(1, n): v += g * lat[i - 1] + dmin; out[i] = v
    else:
        v = base; d = float(d1); out[0] = v
        if n > 1: v += d; out[1] = v
        for i in range(2, n): d += g * lat[i - 2] + dmin; v += d; out[i] = v
    return out


def _v3_exc(r):
    ne = r.vi(); pos = []; raw = []; pp = -1
    for _ in range(ne): pp += r.vi() + 1; pos.append(pp); raw.append(r.f64())
    return pos, raw


def _v3_ctx(u, r, n):   # kind 9 (memory-compression 4.0.0): bins coded with 16 tables, each value's table picked by the size group of the value before it in its lane
    ord_ = r.u8(); isA = r.u8(); e7 = r.u8() if isA else 0; af = r.u8() if isA else 0; mn = r.zi(); K = r.vi(); L = r.u8()
    if not (2 <= K <= 4096 and 4 <= L <= 12): raise ValueError('M column: bad bins')
    lo = [0] * K; ob = [0] * K; prev = 0
    for k in range(K):
        lo[k] = prev + r.vi(); ob[k] = r.u8()
        if ob[k] > 53: raise ValueError('M column: bad bins')
        prev = lo[k] + 1
    C = 16
    if r.p + C - 1 > len(u): raise ValueError('M column cut off')
    th = u[r.p:r.p + C - 1]; r.p += C - 1
    T = 1 << L; TS = [0] * (C * T); TN = [0] * (C * T); TB = [0] * (C * T); pres = [0] * C
    for t in range(C):
        if not r.u8(): continue
        pres[t] = 1; wt = [r.vi() for _ in range(K)]
        if sum(wt) != T: raise ValueError('M column: bad weights')
        sym = _v3_spread(wt, L); nxt = list(wt); o = t * T
        for x0 in range(T):
            s = sym[x0]; x = nxt[s]; nxt[s] += 1; nb = L - (x.bit_length() - 1); TS[o + x0] = s; TN[o + x0] = nb; TB[o + x0] = (x << nb) - T
    CM = [0] * K
    for k in range(K):
        c0 = float(mn) + float(lo[k]) + (float(2 ** (ob[k] - 1)) if ob[k] else 0.0); ky = int(abs(c0)).bit_length(); q = 0
        for g in range(C - 1):
            if ky >= th[g]: q += 1
        CM[k] = q; lo[k] = float(lo[k]) + float(mn)
    for x0 in range(C * T):
        if pres[x0 // T]: TB[x0] += CM[TS[x0]] * T
    bl2 = r.vi()
    if r.p + bl2 > len(u): raise ValueError('M column cut off')
    bits = bytes(u[r.p:r.p + bl2]) + bytes(16); r.p += bl2; pos = 0; mx = bl2 * 8; fb = int.from_bytes

    def get(nb):
        nonlocal pos
        if not nb: return 0
        i = pos >> 3; v = (fb(bits[i:i + 8], 'little') >> (pos & 7)) & ((1 << nb) - 1); pos += nb
        return v
    xs = [get(L) for _ in range(4)]; out = [0] * n
    for b0 in range(0, n, 256):
        b1 = min(n, b0 + 256); bi = [0] * (b1 - b0)
        for i in range(b0, b1):
            j = i & 3; x = xs[j]; bi[i - b0] = TS[x]; xs[j] = TB[x] + get(TN[x])
        for i in range(b0, b1):
            k = bi[i - b0]; out[i] = lo[k] + get(ob[k])
    if pos > mx: raise ValueError('M column cut off')
    if ord_:
        acc = 0.0
        for i in range(n): acc += out[i]; out[i] = acc
    if isA: out = [_v3_scl(x, e7 & 127, af, e7 >> 7) for x in out]
    return out


def _v3_page(u, n):
    r = _V3R(u); kind = r.u8()
    if kind == 2: return [r.f64() for _ in range(n)]
    if kind == 9: return _v3_ctx(u, r, n)
    if kind in (5, 7):
        isAlp = r.u8(); e7 = r.u8() if isAlp else 0; e = e7 & 127; dv = e7 >> 7; f = r.u8() if isAlp else 0
        pos, raw = _v3_exc(r)
        if kind == 5:
            nn = r.vi(); mode = r.u8(); base = r.zi(); g = r.vi(); dmin = r.zi(); d1 = r.zi() if mode == 2 else 0; ll = r.vi()
            lat = _v3_decode(u[r.p:r.p + ll]); r.p += ll; dl = r.vi(); dist = _v3_decode(u[r.p:r.p + dl])
            nv = _v3_expand(mode, base, g, dmin, d1, lat, nn); out = [0.0] * n; k = 0
            for i in range(n):
                if dist[i]: out[i] = out[i - dist[i]]
                else: out[i] = nv[k]; k += 1
        else:
            mb = _F10[r.u8()]; ql = r.vi(); q = _v3_page(u[r.p:r.p + ql], n); r.p += ql
            rl = r.vi(); rr = _v3_decode(u[r.p:r.p + rl]); out = [q[i] * mb + rr[i] for i in range(n)]
        if isAlp: out = [_v3_scl(x, e, f, dv) for x in out]
        for q2 in range(len(pos)): out[pos[q2]] = raw[q2]
        return out
    if kind == 6:
        R = r.vi(); vl = r.vi()
        if not 1 <= R <= n: raise ValueError('M column: bad runs')
        vals = _v3_page(u[r.p:r.p + vl], R); r.p += vl; ll = r.vi(); lens = _v3_decode(u[r.p:r.p + ll]); out = []
        for k in range(R):
            out.extend([vals[k]] * (lens[k] + 1))
            if len(out) > n: raise ValueError('M column: bad runs')
        if len(out) != n: raise ValueError('M column: bad runs')
        return out
    if kind == 3:
        D = r.vi(); kl = r.vi()
        if not 1 <= D <= n: raise ValueError('M column: bad dictionary')
        keys = _v3_page(u[r.p:r.p + kl], D); r.p += kl; il = r.vi(); idx = _v3_decode(u[r.p:r.p + il])
        return [keys[i] for i in idx]
    if kind not in (0, 1): raise ValueError('M column: unknown page kind %d' % kind)
    e7 = r.u8() if kind == 1 else 0; e = e7 & 127; dv = e7 >> 7; f = r.u8() if kind == 1 else 0
    mode = r.u8(); base = r.zi(); g = r.vi(); dmin = r.zi(); d1 = r.zi() if mode == 2 else 0
    pos, raw = _v3_exc(r); ln = r.vi(); lat = _v3_decode(u[r.p:r.p + ln]); out = _v3_expand(mode, base, g, dmin, d1, lat, n); r.p += ln
    mk = r.u8(); mb = _F10[mk] if mk else 0
    if mb: rl = r.vi(); rr = _v3_decode(u[r.p:r.p + rl]); out = [out[i] * mb + rr[i] for i in range(n)]
    if kind == 1: out = [_v3_scl(x, e, f, dv) for x in out]
    for k in range(len(pos)): out[pos[k]] = raw[k]
    return out


def _v3_column(u, n):   # vi(count), vi(mark), then per page vi(bytes * 4 + f) [vi(values) when f is 1] and the page
    r = _V3R(u)
    if r.vi() != n or r.vi() != _V3_MARK: raise ValueError('M column: bad header')
    out = []; i = 0
    while i < n:
        x = r.vi(); ln = x // 4; f = x % 4
        if f == 0: m = min(65536, n - i)
        elif f == 2: m = min(16384, n - i)
        elif f == 1:
            m = r.vi()
            if not (65536 < m <= (1 << 21) and m <= n - i and (m % 65536 == 0 or m == n - i)): raise ValueError('M column: bad page')
        else: raise ValueError('M column: bad page')
        if ln < 1 or r.p + ln > len(u): raise ValueError('M column cut off')
        out.extend(_v3_page(u[r.p:r.p + ln], m)); r.p += ln; i += m
    if r.p != len(u): raise ValueError('M column: extra data')
    return out


def _decode_col(c, fr):
    n, t, p = c['n'], c['t'], c['p']
    if t == 'N':   # null plane (format minor 1): frame 0 marks the null rows, the other frames hold the inner column of the non-null values
        m = p['m']; pn = fr[0]
        if len(pn) < (n + 7) // 8: raise ValueError('damaged block: N plane cut off')
        inner = _decode_col({'t': p['t'], 'p': p['p'], 'n': m}, fr[1:])
        o, q = [], 0
        for i in range(n):
            if (pn[i >> 3] >> (i & 7)) & 1: o.append(None)
            else:
                if q >= len(inner): raise ValueError('damaged block: N count')
                o.append(inner[q]); q += 1
        if q != m: raise ValueError('damaged block: N count')
        return o
    if t == 'W':   # date-time text (format minor 2): the inner column is the epoch milliseconds; f 0 is YYYY-MM-DDTHH:MM:SS.mmm, f 1 is YYYY-MM-DDTHH:MM:SS
        wf = p.get('f'); sc = (1000000 if wf & 4 else 1000) if isinstance(wf, int) and wf & 8 else 1; wf = wf & 7 if isinstance(wf, int) else wf   # form bit 8: the stored numbers are whole seconds
        if wf not in (0, 1, 2, 3, 4, 6): raise ValueError('unknown date format')
        return [_date_text(int(x) * sc, wf) for x in _decode_col({'t': p['t'], 'p': p['p'], 'n': n}, fr)]
    if t == 'V':
        u = _varints(fr[0], n)
        if p['mono']:
            s = 0
            for i in range(n): s += u[i]; u[i] = s
            if s > 2 ** 53: raise ValueError('number column out of range')
        elif p.get('delta'):
            s = 0
            for i in range(n):
                s += _unzz(u[i]); u[i] = s
                if abs(s) > 2 ** 53: raise ValueError('number column out of range')
        else: u = [_unzz(x) for x in u]
        return [x / p['scale'] for x in u] if p['scale'] != 1 else u
    if t == 'B':
        u = _bitunpack(fr[0], n, p['w'])
        return [(x + p['mn']) / p['scale'] if p['scale'] != 1 else x + p['mn'] for x in u]
    if t == 'M':
        return [_num(x) for x in _v3_column(fr[0], n)]
    if t == 'F':
        return [_num(x) for x in _typed(fr[0], 6, n)]
    if t == 'T': return [x == 1 for x in _bitunpack(fr[0], n, 1)]
    if t in ('H', 'U', 'I') and len(fr[0]) < n * {'H': p.get('L', 0) // 2, 'U': 16, 'I': 4}[t]: raise ValueError('%s column cut off' % t)
    if t == 'H':
        bl = p['L'] // 2; r = fr[0]
        return [r[i * bl:(i + 1) * bl].hex() for i in range(n)]
    if t == 'U':
        r = fr[0]; o = []
        for i in range(n):
            h = r[i * 16:(i + 1) * 16].hex(); o.append('%s-%s-%s-%s-%s' % (h[:8], h[8:12], h[12:16], h[16:20], h[20:]))
        return o
    if t == 'I':
        r = fr[0]; return ['%d.%d.%d.%d' % tuple(r[4 * i:4 * i + 4]) for i in range(n)]
    if t == 's': return fr[0].decode('utf-8').split('\0') if n else []
    if t == 'A':
        lens = _varints(fr[0], n); vals = _varints(fr[1], p['m']); out = []; pos = 0
        for ln in lens:
            acc = 0; lst = []
            for _ in range(int(ln)):
                d = int(vals[pos]); pos += 1
                acc += d if p['asc'] else _unzz(d); lst.append(acc)
            out.append(lst)
        return out
    if t == 'L': return _untemplate(n, fr)
    if t == 'D':
        if p.get('sh') is not None:
            if p['sh'] not in _LABTAB: raise ValueError('damaged file: label table %s is missing' % p['sh'])
            lab = _LABTAB[p['sh']]
        else: lab = fr[0].decode('utf-8').split('\0')
        if p['w']: cd = _bitunpack(fr[1], n, p['w'])
        elif p['wide']: cd = list(_typed(fr[1], 1, n))
        else: cd = list(fr[1][:n])
        return [lab[x] for x in cd]
    js = fr[0].decode('utf-8').split('\n') if n else []
    return [json.loads(x) for x in js]


def _read_flat(b):
    h, p = _block_header(b); c = _Cur(b, p)
    meta = json.loads(_dz(c.take(h['m'][1]), h['m'][0]).decode('utf-8'))
    n = h['n']; keys = meta['keys']; K = len(keys)
    pl = _dz(c.take(h['pl'][1]), h['pl'][0])
    ordl = ordids = None
    if 'ord' in meta:
        om = meta['ord']
        ordl = json.loads(_dz(c.take(om[1]), om[0]).decode('utf-8'))
        ordids = _typed(_dz(c.take(om[4]), om[3]), om[2], n)
    vals = []
    for cm in meta['cols']:
        fr = []
        for rawlen, slen, z in cm['f']:
            sb = c.take(slen); fr.append(_dz(sb, rawlen) if z else bytes(sb))
        vals.append(_decode_col(cm, fr))
    ptr = [0] * K; out = []
    if ordl is not None:
        for i in range(n):
            o = {}
            for kk in ordl[ordids[i]]: o[keys[kk]] = vals[kk][ptr[kk]]; ptr[kk] += 1
            out.append(o)
        return out
    pb = (n + 7) >> 3
    for i in range(n):
        o = {}
        for j in range(K):
            if (pl[j * pb + (i >> 3)] >> (i & 7)) & 1: o[keys[j]] = vals[j][ptr[j]]; ptr[j] += 1
        out.append(o)
    for j in range(K):
        if ptr[j] != len(vals[j]): raise ValueError('presence bits do not match the column')
    return out


def _read_raw(b):
    return _dz(b[4:], struct.unpack('<I', b[:4])[0])


def _open(data):
    f = read_footer(data)
    blocks = _json(f['sec'].get(2))
    if blocks is None: raise ValueError('damaged file: block table missing')
    return f, blocks


def _shared(f):
    # the shared tables of nested blocks (section 16, written with share: true): {'s': strings, 'k': row shapes}, parsed once per file; None when the file has none
    if '_shared' not in f:
        t = _json(f['sec'].get(16))
        if t is not None and not (isinstance(t.get('s'), list) and isinstance(t.get('k'), list) and all(isinstance(x, str) for x in t['s']) and all(isinstance(x, str) for x in t['k'])):
            raise ValueError('damaged file: shared tables')
        f['_shared'] = t
    return f['_shared']


def _decode(kind, b, i, f):
    # damaged tables that passed the checksums must give one plain error, not a stray IndexError or UnicodeDecodeError
    try: return _read_flat(b) if kind == 'f' else _read_nested(b, _shared(f))
    except ValueError as e:
        if not isinstance(e, UnicodeError): raise
        raise ValueError('damaged block %d: invalid text' % i)
    except Exception as e: raise ValueError('damaged block %d: %s: %s' % (i, type(e).__name__, str(e)[:80]))


def _block(data, f, blocks, i):
    off, ln, crc, rows, kind = blocks[i][:5]
    if off + ln > f['body_end']: raise ValueError('block %d out of range' % i)
    b = data[off:off + ln]
    if zlib.crc32(b) != crc: raise ValueError('block %d checksum mismatch' % i)
    return kind, b


# ---------------------------------------------------------------- format 2 tables (lfc-pack 1.0.0 and later)
# A port of src/v2/core.js and src/v2/stream.js (reader side). A format 2 file starts with "LFCP" and a head of column
# facts, and ends with the 24-byte tail whose last 4 bytes are "LFC1" and major 2. Numbers come back as float (None
# for an empty cell; whole-number columns as int), text as str (None for empty).
_V2_HEAD = b'LFCP'; _V2_PAGE = 65536; _V2_GROUP = 0x50474c32
_E_F64, _E_IDELTA, _E_MC, _E_DICT, _E_TEXT, _E_DATE = 1, 4, 7, 8, 12, 14
_V2_TYPES = {1: 'whole', 2: 'decimal', 3: 'double', 4: 'date-time text', 6: 'text', 7: 'label'}


def is_table_file(data):
    """True for a format 2 file (a table or a stream written by lfc-pack 1.0.0 or later)."""
    return len(data) >= 24 and data[-4:] == MAGIC and struct.unpack_from('<H', data, len(data) - 8)[0] in (2, 3)   # 2.0: format 3 too


class _R2:
    __slots__ = ('b', 'p')

    def __init__(self, b, p=0): self.b = b; self.p = p

    def vu(self):
        x = 0; m = 1
        while True:
            if self.p >= len(self.b): raise ValueError('LFCP: damaged file (cut off)')
            c = self.b[self.p]; self.p += 1; x += (c & 127) * m; m *= 128
            if not c & 128: return x

    def str(self):
        n = self.vu(); s = self.b[self.p:self.p + n]; self.p += n; return s.decode('utf-8', 'replace')

    def take(self, n):
        if self.p + n > len(self.b): raise ValueError('LFCP: damaged file (cut off)')
        s = self.b[self.p:self.p + n]; self.p += n; return s


def _uvarints(b, n):
    out = [0] * n; p = 0
    for i in range(n):
        x = 0; m = 1
        while True:
            c = b[p]; p += 1; x += (c & 127) * m; m *= 128
            if not c & 128: break
        out[i] = x
    return out


# ---- memory-compression containers (the number pages): "MC" byte containers and "MJ" containers of one Float64Array
def _lz4(src, n):
    dst = bytearray(n); ip = 0; op = 0; se = len(src)
    while ip < se:
        tok = src[ip]; ip += 1; lit = tok >> 4
        if lit == 15:
            while True:
                e = src[ip]; ip += 1; lit += e
                if e != 255: break
        if lit:
            if ip + lit > se or op + lit > n: raise ValueError('LZ4 literal runs past its buffer')
            dst[op:op + lit] = src[ip:ip + lit]; ip += lit; op += lit
        if ip >= se: break
        off = src[ip] | src[ip + 1] << 8; ip += 2; ml = tok & 15
        if ml == 15:
            while True:
                e = src[ip]; ip += 1; ml += e
                if e != 255: break
        ml += 4; s = op - off
        if off == 0 or s < 0 or op + ml > n: raise ValueError('LZ4 data is damaged')
        if off >= ml: dst[op:op + ml] = dst[s:s + ml]
        else:
            for k in range(ml): dst[op + k] = dst[s + k]
        op += ml
    if op != n: raise ValueError('LZ4 data decodes to %d bytes, expected %d' % (op, n))
    return dst


def _mc_unpack(b):
    """bytes of a memory-compression "MC" container (core.js unpack)"""
    if len(b) < 8 or b[0] != 0x4D or b[1] != 0x43 or b[2] != 1: raise ValueError('not a memory-compression container')
    engine, flags = b[3], b[5]
    if engine not in (1, 2): raise ValueError('memory-compression: unknown coder')
    r = _R2(b, 6); n = r.vu(); chunk = r.vu(); w = 0; mask = None
    if flags & 1:
        w = b[r.p]; r.p += 1; mb = (w + 7) >> 3; mask = b[r.p:r.p + mb]; r.p += mb
        if not w or chunk % w: raise ValueError('memory-compression: damaged header')
    out = bytearray(); off = 0
    while off < n:
        clen = min(chunk, n - off); mode = r.take(1)[0]; ln = r.vu(); d = r.take(ln)
        if mode == 0:
            if ln != clen: raise ValueError('memory-compression: damaged chunk')
            out += d
        elif mode == 1:
            x = _lz4(d, clen) if engine == 1 else bytearray(zlib.decompress(bytes(d), -15))
            if len(x) != clen: raise ValueError('memory-compression: damaged chunk')
            if w:
                N = clen // w
                for p in range(w):
                    if mask[p >> 3] >> (p & 7) & 1:
                        a = p * N; acc = 0
                        for i in range(a, a + N): acc = (acc + x[i]) & 255; x[i] = acc
                y = bytearray(clen)
                for p in range(w): y[p:N * w:w] = x[p * N:(p + 1) * N]
                y[N * w:] = x[N * w:]; x = y
            out += x
        else: raise ValueError('memory-compression: damaged chunk')
        off += clen
    return bytes(out)


def _f64s(b, n):
    if len(b) < n * 8: raise ValueError('number page cut off')
    return list(struct.unpack_from('<%dd' % n, b, 0))


def _mj_numbers(b):
    """the Float64Array in a memory-compression pack() result (an "MC" container, or "MJ" holding one typed array)"""
    if b[:2] == b'MC':
        raw = _mc_unpack(b); return _f64s(raw, len(raw) // 8)
    if len(b) < 6 or b[:2] != b'MJ' or not 1 <= b[2] <= 5: raise ValueError('not a memory-compression number page')
    flags = b[3]; end = len(b)
    if flags & 1: raise ValueError('memory-compression: shared references are not used in number pages')
    if flags & 4:
        end -= 4
        if zlib.crc32(b[:end]) != struct.unpack_from('<I', b, end)[0]: raise ValueError('memory-compression: checksum does not match')
    r = _R2(b, 4); clen = r.vu(); slen = r.vu(); ctl = r.take(slen)
    if flags & 2: ctl = _mc_unpack(ctl)
    if len(ctl) != clen: raise ValueError('memory-compression: damaged control bytes')
    c = _R2(ctl); bl = _R2(b[r.p:end]); tag = ctl[0]; c.p = 1
    if tag == 14:   # T_TYPED: kind, count, then a blob (0/2 raw, 1 packed)
        kind = ctl[c.p]; c.p += 1; n = c.vu()
        if kind != 8: raise ValueError('memory-compression: not a Float64Array')
        bk = bl.take(1)[0]
        if bk in (0, 2): return _f64s(bl.take(n * 8), n)
        if bk != 1: raise ValueError('memory-compression: bad blob')
        return _f64s(_mc_unpack(bl.take(bl.vu())), n)
    if tag == 20:   # T_TYPEDA: the number picker's column (memory-compression 3.x writes the V3 form)
        z = ctl[c.p]; c.p += 1; n = c.vu(); tm = c.vu(); u = bl.take(tm)
        if z: u = _mc_unpack(u)
        m = _R2(u); m.vu()
        if m.vu() != _V3_MARK: return _pk_column(u, n)      # memory-compression 2.x blocks (columns of mostly non-decimal numbers), since 1.2.0
        return [float(x) for x in _v3_column(u, n)]
    raise ValueError('memory-compression: unexpected value tag %d in a number page' % tag)


# ---- memory-compression 2.x number blocks (the number picker), read only (lfc-pack 1.2.0).
# A port of the decoding half of modules/memory-compression/src/picker.js (unpackRun, decChunk, decInts, decALP, decRD,
# decFDict, decPlanesJS, egDecode, the rANS decoders); every value is made with the same double arithmetic in the same
# order, so the numbers are bit-identical to lfc-pack.js.
_PK_F10 = [float('1e%d' % _i) for _i in range(23)]
_PK_RL = 1 << 23
_PK_TBL_MARK = 2097152
_PK_S_D = struct.Struct('<d')
_PK_S_Q = struct.Struct('<Q')


def _pkfail(m): raise ValueError('LFCP: damaged number column (memory-compression 2.x: %s)' % m)


class _PkR:
    __slots__ = ('b', 'p')

    def __init__(self, b): self.b = b; self.p = 0

    def u8(self):
        if self.p >= len(self.b): _pkfail('cut off')
        v = self.b[self.p]; self.p += 1; return v

    def vi(self):
        x = 0; m = 1; k = 0
        while True:
            if self.p >= len(self.b) or k >= 8: _pkfail('cut off or damaged')
            k += 1; c = self.b[self.p]; self.p += 1; x += (c & 127) * m; m *= 128
            if not c & 128: return x

    def zi(self):
        z = self.vi(); return float(-(z + 1) // 2) if z % 2 else float(z // 2)

    def f64(self):
        if self.p + 8 > len(self.b): _pkfail('cut off')
        v = _PK_S_D.unpack_from(self.b, self.p)[0]; self.p += 8; return v

    def bytes(self, k):
        if k < 0 or self.p + k > len(self.b): _pkfail('cut off or damaged')
        o = self.b[self.p:self.p + k]; self.p += k; return o


def _pk_bpread(r, n, bw):
    """n values of bw bits (little-endian bit stream), as ints"""
    if not bw: return [0] * n
    if bw > 32: _pkfail('bad bit width')
    src = bytes(r.bytes((n * bw + 7) // 8)) + b'\0' * 8; mask = (1 << bw) - 1; out = [0] * n; fb = int.from_bytes; pos = 0
    for i in range(n):
        q = pos >> 3; out[i] = (fb(src[q:q + 5], 'little') >> (pos & 7)) & mask; pos += bw
    return out


def _pk_bpreadf(r, n, bw, base):
    if bw > 32: _pkfail('bad bit width')
    if not bw: return [float(base)] * n if base else [0.0] * n
    return [x + base for x in _pk_bpread(r, n, bw)]


def _pk_table(r, tbl2):
    """the rANS frequency table (must add up to 4096), with its cum and slot tables"""
    k = r.u8() if tbl2 else 0; freq = [0] * 256; tot = 0
    if k:
        s0 = r.u8(); sl = [s0]
        for _ in range(1, k):
            s0 += r.vi() + 1
            if s0 > 255: _pkfail('bad frequencies')
            sl.append(s0)
        for s in sl:
            v = r.vi() + 1; tot += v
            if tot > 4096: _pkfail('bad frequencies')
            freq[s] = v
    else:
        bm = r.bytes(32)
        for i in range(256):
            if (bm[i >> 3] >> (i & 7)) & 1:
                v = r.vi() + 1; tot += v
                if tot > 4096: _pkfail('bad frequencies')
                freq[i] = v
    if tot != 4096: _pkfail('bad frequencies')
    cum = [0] * 257; slot = bytearray(4096)
    for i in range(256):
        cum[i + 1] = cum[i] + freq[i]
        if freq[i]: slot[cum[i]:cum[i + 1]] = bytes([i]) * freq[i]
    return freq, cum, slot


def _pk_rans(b, n, tb, tbl2):
    freq, cum, slot = tb; ln = len(b); out = bytearray(n); RL = _PK_RL
    if ln < 4: _pkfail('bad entropy data')
    if tbl2 and 256 <= n < 2048: ns = 2
    elif b[3] & 128: ns = 4
    else: ns = 1
    if ln < 4 * ns: _pkfail('bad entropy data')
    xs = [b[4 * j] | b[4 * j + 1] << 8 | b[4 * j + 2] << 16 | b[4 * j + 3] << 24 for j in range(ns)]
    if ns == 4: xs[0] &= 0x7FFFFFFF
    if ns == 2 and (xs[0] < RL or xs[1] < RL): _pkfail('bad entropy data')
    p = 4 * ns; msk = ns - 1
    for i in range(n):
        j = i & msk; x = xs[j]; m = x & 4095; s = slot[m]; out[i] = s; x = freq[s] * (x >> 12) + m - cum[s]
        while x < RL:
            if p >= ln: _pkfail('bad entropy data')
            x = (x << 8) | b[p]; p += 1
        xs[j] = x
    return out


def _pk_eg(r, n, tbl2):
    t = _pk_table(r, tbl2); rb = r.bytes(r.vi()); syms = _pk_rans(rb, n, t, tbl2)
    md = (3 if syms[0] >= 162 else 2 if syms[0] >= 108 else 1 if syms[0] >= 54 else 0) if n else 0; base = 54 * md; bits = 0
    for s in syms:
        c = s - base
        if md > 2 or c < 0 or c > 53: _pkfail('bad size class')
        if c > 1: bits += c - 1
    src = bytes(r.bytes((bits + 7) // 8)) + b'\0' * 16; out = [0.0] * n; pos = 0; fb = int.from_bytes
    for i in range(n):
        c = syms[i] - base
        if c < 2: u = float(c)
        else:
            nb = c - 1; q = pos >> 3; v = (fb(src[q:q + 8], 'little') >> (pos & 7)) & ((1 << nb) - 1); pos += nb
            u = float(2 ** (c - 1)) + float(v >> 32) * 4294967296.0 + float(v & 0xFFFFFFFF)
        out[i] = 2 * u if md == 2 else u if md else (u / 2 if u % 2 == 0 else -(u + 1) / 2)
    return out


def _pk_ints(r, n, depth, tbl2):
    sch = r.u8()
    if depth > 4: _pkfail('nested too deep')
    if sch == 0: return [r.f64() for _ in range(n)]                                    # RAW
    if sch == 1: return [r.zi()] * n                                                    # CONST
    if sch == 2: mn = r.zi(); bw = r.u8(); return _pk_bpreadf(r, n, bw, mn)            # FOR
    if sch == 8:                                                                        # ENT
        mn = r.zi(); sh = r.u8()
        if sh > 40: _pkfail('bad shift')
        t = _pk_table(r, tbl2); rb = r.bytes(r.vi()); syms = _pk_rans(rb, n, t, tbl2); low = _pk_bpread(r, n, sh); div = 2.0 ** sh
        return [syms[i] * div + low[i] + mn for i in range(n)]
    if sch == 9:                                                                        # EG
        if n < 1: _pkfail('bad column')
        return _pk_eg(r, n, tbl2)
    if sch == 10:                                                                       # DEC
        g = _pk_ints(r, n, depth + 1, tbl2); d = _pk_ints(r, n, depth + 1, tbl2); out = [0.0] * n
        for i in range(n):
            k = g[i]
            if not (0 <= k <= 22): _pkfail('bad power of ten')
            out[i] = d[i] * _PK_F10[int(k)]
        return out
    if sch == 12:                                                                       # LB (look back)
        m = r.vi()
        if not 1 <= m <= n: _pkfail('bad lookback column')
        d = _pk_ints(r, n, depth + 1, tbl2); vals = _pk_ints(r, m, depth + 1, tbl2); o = 0; out = [0.0] * n
        seen = [0] * (n + 1); k = 0; lim1 = 1
        while lim1 * 2 <= n: lim1 *= 2
        for i in range(n):
            z = d[i]
            if z == 0:
                if o >= m: _pkfail('bad lookback column')
                x = vals[o]; o += 1; k += 1
            else:
                if not 1 <= z <= k: _pkfail('bad lookback place')
                p = 0; q = k - int(z) + 1; y = lim1
                while y > 0:
                    if p + y <= n and seen[p + y] < q: p += y; q -= seen[p]
                    y >>= 1
                x = out[p]; t = p + 1
                while t <= n: seen[t] -= 1; t += t & -t
            t = i + 1
            while t <= n: seen[t] += 1; t += t & -t
            out[i] = x
        if o != m: _pkfail('bad lookback column')
        return out
    if sch == 11:                                                                       # DELTA2
        if n < 3: _pkfail('bad column')
        c = r.zi(); b = r.zi(); d = _pk_ints(r, n - 2, depth + 1, tbl2); out = [0.0] * n; out[0] = c; c += b; out[1] = c
        for i in range(2, n): b += d[i - 2]; c += b; out[i] = c
        return out
    if sch == 3:                                                                        # DELTA
        if n < 1: _pkfail('bad column')
        c = r.zi(); d = _pk_ints(r, n - 1, depth + 1, tbl2); out = [0.0] * n; out[0] = c
        for i in range(1, n):
            z = d[i - 1]; c += -(z + 1) / 2 if z % 2 else z / 2; out[i] = c
        return out
    if sch == 7:                                                                        # DIV
        b = r.zi(); g = r.vi(); d = _pk_ints(r, n, depth + 1, tbl2); return [x * g + b for x in d]
    if sch == 4:                                                                        # RLE
        m = r.vi()
        if m > n: _pkfail('bad run count')
        vals = _pk_ints(r, m, depth + 1, tbl2); runs = _pk_ints(r, m, depth + 1, tbl2); out = []
        for k in range(m):
            c = runs[k] + 1
            if not c >= 1 or len(out) + c > n: _pkfail('bad run lengths')
            out.extend([vals[k]] * int(c))
        if len(out) != n: _pkfail('bad run lengths')
        return out
    if sch == 5:                                                                        # DICT
        m = r.vi()
        if m > n or m > 65536: _pkfail('bad dictionary')
        keys = _pk_ints(r, m, depth + 1, tbl2); codes = _pk_ints(r, n, depth + 1, tbl2); out = [0.0] * n
        for i in range(n):
            c = codes[i]
            if not 0 <= c < m: _pkfail('bad dictionary code')
            out[i] = keys[int(c)]
        return out
    if sch == 6:                                                                        # PFOR
        mn = r.zi(); bw = r.u8(); ne = r.vi()
        if ne > n or bw > 31: _pkfail('bad outliers')
        out = _pk_bpreadf(r, n, bw, mn); gaps = _pk_ints(r, ne, depth + 1, tbl2); hi = _pk_ints(r, ne, depth + 1, tbl2); lim1 = 2.0 ** bw; p = -1
        for k in range(ne):
            p += int(gaps[k]) + 1
            if not 0 <= p < n: _pkfail('bad outlier position')
            out[p] += hi[k] * lim1
        return out
    _pkfail('unknown way %d' % sch)


def _pk_adddist(pred, d):
    return _PK_S_D.unpack(_PK_S_Q.pack((_PK_S_Q.unpack(_PK_S_D.pack(pred))[0] + d) & 0xFFFFFFFFFFFFFFFF))[0]


def _pk_alp(r, n, tbl2):
    e = r.u8(); f = r.u8(); ne = r.vi()
    if e > 22 or f > e or ne > n: _pkfail('bad decimal column')
    ints = _pk_ints(r, n, 1, tbl2); F = _PK_F10[f]; E = _PK_F10[e]; out = [x * F / E for x in ints]
    if ne:
        gaps = _pk_ints(r, ne, 1, tbl2); near = _pk_ints(r, ne, 1, tbl2); at = []; p = -1
        for k in range(ne):
            p += int(gaps[k]) + 1
            if not 0 <= p < n: _pkfail('bad exception position')
            at.append(p)
        for k in range(ne):
            c = near[k]; q = at[k]
            if c == 0: out[q] = r.f64()
            else:
                if not 1 <= c <= 2097153: _pkfail('bad near miss')
                z = int(c) - 1; out[q] = _pk_adddist(out[q], -(z + 1) // 2 if z % 2 else z // 2)
    return out


def _pk_rd(r, n, tbl2):
    p = r.u8(); nd = r.u8()
    if p < 4 or p > 16 or nd > 8: _pkfail('bad column')
    dic = [r.vi() for _ in range(nd)]; ne = r.vi()
    if ne > n: _pkfail('bad exception count')
    lb = 32 - p; codes = _pk_bpread(r, n, (nd - 1).bit_length() if nd > 1 else 0); hl = _pk_bpread(r, n, lb); lo = _pk_bpread(r, n, 32)
    front = [dic[c] if c < nd else 0 for c in codes]
    if ne:
        gaps = _pk_ints(r, ne, 1, tbl2); q = -1
        for k in range(ne):
            q += int(gaps[k]) + 1
            if not 0 <= q < n: _pkfail('bad exception position')
            front[q] = r.vi()
    return [_PK_S_D.unpack(_PK_S_Q.pack(((((front[i] << lb) | hl[i]) & 0xFFFFFFFF) << 32) | lo[i]))[0] for i in range(n)]


def _pk_fdict(r, n, tbl2):
    m = r.vi()
    if m > n or m > 65536: _pkfail('bad dictionary')
    keys = [r.f64() for _ in range(m)]; codes = _pk_ints(r, n, 1, tbl2); out = [0.0] * n
    for i in range(n):
        c = codes[i]
        if not 0 <= c < m: _pkfail('bad dictionary code')
        out[i] = keys[int(c)]
    return out


def _pk_planes(r, n, tbl2):
    variant = r.u8()
    if variant > 1: _pkfail('bad column')
    planes = []
    for _ in range(8):
        mode = r.u8()
        if mode == 1: planes.append(bytes([r.u8()]) * n); continue
        if mode == 0: planes.append(bytes(r.bytes(n))); continue
        if mode not in (2, 3): _pkfail('bad column')
        t = _pk_table(r, tbl2); p = _pk_rans(r.bytes(r.vi()), n, t, tbl2)
        if mode == 3:
            for i in range(1, n): p[i] = (p[i - 1] + p[i]) & 255
        planes.append(bytes(p))
    # byte j of every double is plane j: interleave the planes, then (variant 1) undo the XOR with the previous double
    raw = bytearray(8 * n)
    for j in range(8): raw[j::8] = planes[j]
    if variant:
        q = struct.unpack('<%dQ' % n, raw); out = []; prev = 0
        for x in q: prev ^= x; out.append(prev)
        raw = struct.pack('<%dQ' % n, *out)
    return list(struct.unpack('<%dd' % n, raw))


def _pk_chunk(r, n, tbl2):
    cs = r.u8()
    if cs == 0: return _pk_ints(r, n, 0, tbl2)
    if cs == 1: return _pk_alp(r, n, tbl2)
    if cs == 2: return _pk_rd(r, n, tbl2)
    if cs == 4: return _pk_fdict(r, n, tbl2)
    if cs == 5: return _pk_planes(r, n, tbl2)
    if cs != 3: _pkfail('unknown way %d' % cs)
    return [r.f64() for _ in range(n)]


def _pk_column(u, count):
    """the numbers of a memory-compression 2.x picker column (unpackRun in picker.js)"""
    r = _PkR(u); n = r.vi(); c = r.vi(); tbl2 = c > _PK_TBL_MARK
    if tbl2: c -= _PK_TBL_MARK
    if n != count or c < 1 or c > 1048576: _pkfail('the data does not match the column')
    out = []
    for i in range(0, n, c):
        ln = r.vi(); c2 = min(c, n - i); blk = _pk_chunk(_PkR(r.bytes(ln)), c2, tbl2)
        if len(blk) != c2: _pkfail('bad block')
        out.extend(blk)
    return out

# ---- XXH64 (stream page checks use its low 32 bits)
_P1, _P2, _P3, _P4, _P5 = 11400714785074694791, 14029467366897019727, 1609587929392839161, 9650029242287828579, 2870177450012600261
_M64 = (1 << 64) - 1


def _rotl(x, r): return ((x << r) | (x >> (64 - r))) & _M64


def _xxh64(b, seed=0):
    try:
        import xxhash
        return xxhash.xxh64_intdigest(bytes(b), seed)
    except ImportError: pass
    n = len(b); p = 0
    if n >= 32:
        v1 = (seed + _P1 + _P2) & _M64; v2 = (seed + _P2) & _M64; v3 = seed; v4 = (seed - _P1) & _M64
        lanes = struct.unpack_from('<%dQ' % ((n // 32) * 4), b, 0); k = 0
        for k in range(0, len(lanes), 4):
            v1 = _rotl((v1 + lanes[k] * _P2) & _M64, 31) * _P1 & _M64
            v2 = _rotl((v2 + lanes[k + 1] * _P2) & _M64, 31) * _P1 & _M64
            v3 = _rotl((v3 + lanes[k + 2] * _P2) & _M64, 31) * _P1 & _M64
            v4 = _rotl((v4 + lanes[k + 3] * _P2) & _M64, 31) * _P1 & _M64
        p = (n // 32) * 32
        h = (_rotl(v1, 1) + _rotl(v2, 7) + _rotl(v3, 12) + _rotl(v4, 18)) & _M64
        for v in (v1, v2, v3, v4):
            h ^= _rotl(v * _P2 & _M64, 31) * _P1 & _M64; h = (h * _P1 + _P4) & _M64
    else: h = (seed + _P5) & _M64
    h = (h + n) & _M64
    while p + 8 <= n:
        k1 = _rotl(struct.unpack_from('<Q', b, p)[0] * _P2 & _M64, 31) * _P1 & _M64
        h ^= k1; h = (_rotl(h, 27) * _P1 + _P4) & _M64; p += 8
    if p + 4 <= n:
        h ^= struct.unpack_from('<I', b, p)[0] * _P1 & _M64; h = (_rotl(h, 23) * _P2 + _P3) & _M64; p += 4
    while p < n:
        h ^= b[p] * _P5 & _M64; h = _rotl(h, 11) * _P1 & _M64; p += 1
    h ^= h >> 33; h = h * _P2 & _M64; h ^= h >> 29; h = h * _P3 & _M64; h ^= h >> 32
    return h


# ---- the start head
def _v2_head_body(b):
    r = _R2(b); v = r.vu(); rows = r.vu(); nc = r.vu(); parts = []
    if v >= 2:
        for _ in range(r.vu()): parts.append({'name': r.str(), 'kind': r.vu(), 'off': r.vu(), 'len': r.vu(), 'raw': r.vu()})
    cols = []
    for _ in range(nc):
        c = {'name': r.str(), 'type': r.vu(), 'param': r.vu()}; fl = r.vu()
        c['nullable'] = bool(fl & 1); c['ascii'] = bool(fl & 2); c['unique'] = bool(fl & 4); c['wordsSorted'] = bool(fl & 8); c['unsigned'] = bool(fl & 16)
        so = r.vu(); c['sorted'] = ['', 'ascending', 'descending'][so] if so < 3 else ''
        c['nulls'] = r.vu(); c['distinct'] = r.vu(); c['longest'] = r.vu()
        s1 = r.vu(); s2 = r.vu()
        if fl & 32: c['linkFrom'] = [s1, s2] if fl & 64 else [s1]
        c['encoding'] = r.vu()
        if c['type'] in (1, 2, 3): c['min'], c['max'] = struct.unpack('<dd', r.take(16))
        fl2 = r.vu()
        if fl2: c['format'] = r.take(fl2).decode('utf-8', 'replace')
        tc = r.vu()
        if tc: c['topWords'] = [[r.vu(), r.vu()] for _ in range(tc)]
        c['typeName'] = _V2_TYPES.get(c['type'], 'unknown'); cols.append(c)
    al = r.vu(); app = json.loads(r.take(al).decode('utf-8')) if al else None
    return {'version': v, 'rows': rows, 'cols': cols, 'app': app, 'parts': parts}


def table_head(path_or_bytes):
    """The column facts at the start of a format 2 file (works on just the first bytes of a stream):
    {'mode': 'static' | 'stream', 'rows', 'cols': [{name, typeName, nulls, distinct, min, max, sorted, ...}], 'app', 'parts', 'headBytes'}"""
    b = _load(path_or_bytes)
    if len(b) < 24 or b[:4] != _V2_HEAD: raise ValueError('LFCP: no format 2 head at the start')
    major, flags, hl, crc, area = struct.unpack_from('<HHIII', b, 4)
    if major == 2: raise ValueError('LFCP: this is a format 2 file; ' + _RETIRED)
    if major != 3: raise ValueError('LFCP: unsupported format major %d' % major)
    if len(b) < 24 + hl: raise ValueError('LFCP: head cut off')
    body = b[24:24 + hl]
    if zlib.crc32(body) != crc: raise ValueError('LFCP: head check failed (damaged file)')
    o = _v2_head_body(body); o['mode'] = 'stream' if flags & 1 else 'static'; o['headBytes'] = 24 + area
    if flags & 1: o['final'] = bool(flags & 4)
    return o


# ---- static tables
_RETIRED = 'format 2 is retired: this reader (lfc-pack 2.0) opens format 3 only. lfc-pack 1.8.9 is the last version that opens a format 2 file; open it there and save it again to make a format 3 file'
_V3_FEATURES = {1, 4, 7, 8, 10, 11, 12, 13, 14, 15, 16, 20, 21, 22, 23, 24, 25}   # 15: JSON row shapes (a plain text column here), 16: UUID text, 21: row order (rows inserted or deleted while packed)   # format 3 (lfc-pack 2.0) core features this reader has


def _v2_open(b):
    n = len(b)
    if not is_table_file(b): raise ValueError('LFCP: not a format 2 file')
    ilen, iraw, crc, tfl = struct.unpack_from('<IIII', b, n - 24)
    if tfl & 1: raise ValueError('LFCP: this is a stream file')
    minor = struct.unpack_from('<H', b, n - 6)[0]; major = struct.unpack_from('<H', b, n - 8)[0]
    if major == 2: raise ValueError('LFCP: this is a format 2 file; ' + _RETIRED)
    if major != 3: raise ValueError('LFCP: unsupported format major %d' % major)
    if ilen > n - 24: raise ValueError('LFCP: damaged file (index out of range)')
    ib = b[n - 24 - ilen:n - 24]
    if zlib.crc32(ib) != crc: raise ValueError('LFCP: index check failed (damaged file)')
    r = _R2(_dz(ib, iraw) if iraw else ib)

    def enc():
        e = {'kind': r.vu(), 'enc': r.vu()}; e['params'] = [r.vu() for _ in range(r.vu())]
        e['refs'] = [(r.vu(), r.vu(), r.vu(), r.vu()) if major == 3 else (r.vu(), r.vu(), r.vu()) for _ in range(r.vu())]   # format 3: CRC-32 + 1 of the stored bytes (0: none)
        for off, ln, *_ in e['refs']:
            if off + ln > n: raise ValueError('LFCP: damaged file (piece out of range)')
        return e
    rows = r.vu(); nc = r.vu(); cols = []; skipped = []
    if major == 3: r.vu(); r.vu()   # format 3: the oldest reader the file was written for
    for _ in range(nc):
        name = r.str(); end_at = None; feats = []
        if major == 3:   # format 3: features this column needs, then its entry length (a reader skips columns with unknown features)
            feats = [r.vu() for _ in range(r.vu())]; ln = r.vu(); end_at = r.p + ln
            miss = [f for f in feats if f not in _V3_FEATURES]
            if miss:
                r.p = end_at; cols.append({'name': name, 'link': 0, 'kind': -1, 'missing': miss, 'np': 0}); skipped.append(name); continue
        c = {'name': name, 'link': r.vu()}
        if c['link'] == 3:   # row template (format 2.1): sources, pattern count, own-text rows, patterns, codes, own text
            c['srcs'] = [r.vu() for _ in range(r.vu())]; c['P'] = r.vu(); c['ne'] = r.vu()
            c['pat'] = enc(); c['cd'] = enc(); c['ev'] = enc() if c['ne'] else None; c['kind'] = 1
        elif c['link']:
            c['src'] = r.vu()
            if c['link'] == 2: c['src2'] = r.vu()
            c['kA'] = r.vu(); c['ne'] = r.vu(); c['t'] = enc()
            if c['ne']: c['ei'] = enc(); c['ev'] = enc()
            c['kind'] = c['t']['kind']; c['nat'] = 22 in feats   # 22 (2.0): numbered by the root word list's codes (a pair link lists its pairs of codes)
            if c['nat'] and c['link'] == 2: c['pl'] = enc()
        else: c['e'] = enc(); c['kind'] = c['e']['kind']
        c['np'] = 0
        if tfl & 4:
            c['np'] = r.vu()
            if c['np']: c['pp'] = enc(); c['pv'] = enc()
        if end_at is not None and r.p != end_at: raise ValueError('LFCP: damaged file (column entry length)')
        cols.append(c)
    facts_ref = None
    if major == 3:
        facts_ref = (r.vu(), r.vu(), r.vu(), r.vu()); stale = [r.vu() for _ in range(r.vu())]
    if tfl & 2: r.vu()   # edit saves: bytes left dead by re-packed columns
    rmap = None
    if tfl & 8:   # (2.0) rows inserted or deleted while packed: the rows as read (runs of stored row numbers) and the added rows (a small table)
        rmap = {'base': rows, 'n': r.vu(), 'ord': (r.vu(), r.vu(), r.vu(), r.vu()), 'xt': (r.vu(), r.vu(), r.vu())}
    changed = True
    while changed:   # a column built on a skipped column is skipped too
        changed = False
        for c in cols:
            if c.get('missing'): continue
            src = c['srcs'] if c['link'] == 3 else ([c['src']] + ([c['src2']] if c['link'] == 2 else [])) if c['link'] else []
            if any(x < nc and cols[x].get('missing') for x in src): c['missing'] = cols[[x for x in src if cols[x].get('missing')][0]]['missing']; skipped.append(c['name']); changed = True
    for c in cols:
        if c.get('missing'): continue
        if c['link'] == 3:
            if any(x >= nc or cols[x]['link'] == 3 for x in c['srcs']): raise ValueError('LFCP: damaged file (template source)')
        elif c['link'] and (c['src'] >= nc or c.get('src2', 0) >= nc): raise ValueError('LFCP: damaged file (link source)')
    parts = []
    if b[:4] == _V2_HEAD:
        hl = struct.unpack_from('<I', b, 8)[0]; hr = _R2(b[24:24 + hl])
        if hr.vu() >= 2:
            hr.vu(); hr.vu()
            for _ in range(hr.vu()): parts.append({'name': hr.str(), 'kind': hr.vu(), 'off': hr.vu(), 'len': hr.vu(), 'raw': hr.vu()})
    return {'file': b, 'rows': rows, 'cols': cols, 'parts': parts, 'major': major, 'skipped': skipped, 'rmap': rmap}


def _v2_checked(b, rf):
    """(2.0) a piece's stored bytes; format 3 pieces carry CRC-32 + 1 of them (0: not checked)"""
    p = b[rf[0]:rf[0] + rf[1]]
    if len(rf) > 3 and rf[3] and zlib.adler32(p) + 1 != rf[3]: raise ValueError('LFCP: piece check failed (damaged file)')
    return p

def _v2_pieces(h, e):
    if 'ps' in e: return e['ps']   # (2.0) stream pages: pieces already cut out
    out = []
    for rf in e['refs']:
        p = _v2_checked(h['file'], rf); raw = rf[2]; out.append((_v2_sq(p, raw) if p[:4] == b'SQT1' else _v2_sc(p, raw) if p[:4] == b'SQC1' else _dz(p, raw)) if raw else p)
    return out


def _v2_sq(b, raw):
    # (2.0, feature 24) text squeezed value by value: "SQT1", pieces in the table, shift, 2 zero bytes, values, bytes of codes, 256 lengths,
    # 8 bytes a piece of text, starting points (not needed for a whole read), codes; code 255: the next byte as it is
    if len(b) < 272: raise ValueError('LFCP: damaged text piece')
    ns, sh, n, nc = b[4], b[5], int.from_bytes(b[8:12], 'little'), int.from_bytes(b[12:16], 'little')
    c = 272 + 8 * ns + 4 * ((n - 1) >> sh)
    if not n or sh > 6 or c + nc != len(b): raise ValueError('LFCP: damaged text piece')
    tab = [bytes(b[272 + 8 * i:272 + 8 * i + b[16 + i]]) for i in range(ns)]; out = []; e = len(b)
    if any(not 0 < b[16 + i] <= 8 for i in range(ns)): raise ValueError('LFCP: damaged text piece')
    while c < e:
        x = b[c]; c += 1
        if x < ns: out.append(tab[x])
        elif x == 255 and c < e: out.append(b[c:c + 1]); c += 1
        else: raise ValueError('LFCP: damaged text piece')
    out = b''.join(out)
    if len(out) != raw: raise ValueError('LFCP: damaged text piece')
    return out


def _v2_sc(b, raw):
    # (2.0, feature 24) word codes packed to the bits they need: "SQC1", bits, bytes a code, 2 zero bytes, codes, 4 zero bytes, the packed codes, 4 spare bytes
    t, w, n = b[4], b[5], int.from_bytes(b[8:12], 'little')
    if t > 24 or w not in (1, 2, 4) or n * w != raw or len(b) != 20 + (n * t + 7) // 8: raise ValueError('LFCP: damaged code page')
    if not t: return bytes(raw)
    out = array.array({1: 'B', 2: 'H', 4: 'I'}[w], bytes(raw)); mk = (1 << t) - 1; q = 128
    try:
        for i in range(n): out[i] = (int.from_bytes(b[q >> 3:(q >> 3) + 4], 'little') >> (q & 7)) & mk; q += t
    except OverflowError: raise ValueError('LFCP: damaged code page')
    if sys.byteorder == 'big': out.byteswap()
    return out.tobytes()


def _v2_strs(bb, lens):
    out = []; p = 0
    for l in lens: out.append(bb[p:p + l].decode('utf-8', 'replace')); p += l
    if p > len(bb): raise ValueError('LFCP: damaged text piece')
    return out


def _v2_unfront(pb, lb, bb, k):
    pre = _uvarints(pb, k); sl = _uvarints(lb, k); out = []; prev = b''; q = 0
    for i in range(k):
        w = prev[:pre[i]] + bb[q:q + sl[i]]; q += sl[i]; out.append(w); prev = w
    return [w.decode('utf-8', 'replace') for w in out]


def _v2_codes(p, w, cnt):
    if len(p) < cnt * w: raise ValueError('LFCP: code page cut off')
    return list(p[:cnt]) if w == 1 else list(struct.unpack_from('<%d%s' % (cnt, 'H' if w == 2 else 'I'), p, 0))


def _v2_fix(p, n):
    """(2.0, feature 23) a number page of blocks with one bit width each: scale, block shift, count of odd values, block count; each block's smallest
    whole number, place of its codes and bits per row (128 added: empty rows, whose code is all ones; 64 added: odd values); the codes, lowest bit first;
    8 zero bytes; the odd values' rows and values"""
    bad = ValueError('LFCP: number page has the wrong size (damaged file)')
    if len(p) < 16: raise bad
    m, sh, nb, xk = p[0], p[1], struct.unpack_from('<I', p, 4)[0], struct.unpack_from('<H', p, 2)[0]; end = len(p) - 8 - 12 * xk
    if m > 9 or not 4 <= sh <= 16 or nb != (n + (1 << sh) - 1) >> sh or 8 + nb * 13 > end: raise bad
    lo = struct.unpack_from('<%dd' % nb, p, 8); at = struct.unpack_from('<%dI' % nb, p, 8 + nb * 8); H = 8 + nb * 13; d = float(10 ** m); out = []; nan = float('nan')
    for b in range(nb):
        cnt = min(n - (b << sh), 1 << sh); wb = p[8 + nb * 12 + b]; w = wb & 63
        if not w: out.extend([nan if wb > 127 else lo[b] / d] * cnt); continue
        q = H + at[b]; ln = (w * cnt + 7) >> 3
        if w > 53 or q + ln > end: raise bad
        x = int.from_bytes(p[q:q + ln], 'little'); mk = (1 << w) - 1; no = mk if wb > 127 else -1; base = lo[b]
        for i in range(cnt):
            v = (x >> (i * w)) & mk; out.append(nan if v == no else (base + v) / d)
    for r, v in zip(struct.unpack_from('<%dI' % xk, p, end + 8), struct.unpack_from('<%dd' % xk, p, end + 8 + 4 * xk)):
        if r >= n: raise bad
        out[r] = v
    return out


def _v2_dec(h, e, n):
    """values of one encoding: numbers as float (NaN for empty), text as str or None"""
    ps = _v2_pieces(h, e); enc = e['enc']; P = e['params']
    if e['kind'] == 0:
        if enc == 23:
            out = []
            for j, s in enumerate(range(0, n, _V2_PAGE)): out.extend(_v2_fix(ps[j], min(n, s + _V2_PAGE) - s))
            return out
        if enc == _E_MC:
            out = []
            for j, s in enumerate(range(0, n, _V2_PAGE)):
                v = _mj_numbers(ps[j])
                if len(v) != min(n, s + _V2_PAGE) - s: raise ValueError('LFCP: number page has the wrong count')
                out.extend(v)
            return out
        has, nn = P[0], P[1]; pi = 0; nm = None
        if has: nm = ps[0]; pi = 1
        vals = []
        for s in range(0, nn, _V2_PAGE):
            cnt = min(nn, s + _V2_PAGE) - s; pg = ps[pi]; pi += 1
            if enc == _E_IDELTA:
                prev = 0
                if vals: prev = vals[-1]
                for u in _uvarints(pg, cnt):
                    prev += -(u + 1) // 2 if u % 2 else u // 2; vals.append(prev)
            elif enc == _E_F64: vals.extend(_f64s(pg, cnt))
            else: raise ValueError('LFCP: unknown number encoding %d' % enc)
        vals = [float(x) for x in vals]
        if nm is None: return vals
        out = []; k = 0
        for i in range(n):
            if (nm[i >> 3] >> (i & 7)) & 1: out.append(float('nan'))
            else: out.append(vals[k]); k += 1
        return out
    if enc == _E_DATE:   # date-time text (format 2.2): params [form, inner number encoding, inner params...]; the numbers are epoch ms (us for form bit 4), whole seconds with form bit 8
        if len(P) < 2: raise ValueError('LFCP: damaged encoding')
        wf = P[0]; sc = (1000000 if wf & 4 else 1000) if wf & 8 else 1; tail = 'Z' if wf & 16 else ''; old = wf & 32   # (2.0, feature 25) bit 16: the text ends in Z, bit 32: years 1 to 1969 too
        if wf > 63: raise ValueError('unknown date format')
        wf &= 7
        if wf not in (0, 1, 2, 3, 4, 6): raise ValueError('unknown date format')
        lim = 9007199254740991 if wf & 4 else 253402300799999
        out = []
        for x in _v2_dec(h, dict(e, kind=0, enc=P[1], params=P[2:]), n):
            if x != x: out.append(None); continue
            t = int(x) * sc
            if x != int(x) or t > lim or t < (-9007199254740991 if wf & 4 else -62135596800000) * (1 if old else 0): raise ValueError('damaged block: date out of range')
            if t >= 0: out.append(_date_text(t, wf) + tail); continue
            u = t % 1000 if wf & 4 else 0; ms = (t - u) // 1000 if wf & 4 else t   # the calendar repeats: worked out 2,000 years later
            s = _date_text(ms + 63113904000000, wf & 2); s = '%04d' % (int(s[:4]) - 2000) + s[4:]
            out.append((s[:19] if wf & 1 else s + '%03d' % u if wf & 4 else s) + tail)
        return out
    if enc == 16:   # UUID text (format 3): params [nulls, upper case]; per page the 16 bytes of each value, byte 0 of all first
        has, up = P[0], P[1]; nm = ps[0] if has else None; pi = 1 if has else 0; out = []
        hx = '%02X' if up else '%02x'
        for s in range(0, n, _V2_PAGE):
            e2 = min(n, s + _V2_PAGE)
            live = [i for i in range(s, e2) if nm is None or not (nm[i >> 3] >> (i & 7)) & 1]
            cnt = len(live); pg = ps[pi]; pi += 1
            if len(pg) != cnt * 16: raise ValueError('LFCP: UUID page has the wrong size (damaged file)')
            vals = {}
            for r, i in enumerate(live):
                h16 = ''.join(hx % pg[j * cnt + r] for j in range(16))
                vals[i] = h16[0:8] + '-' + h16[8:12] + '-' + h16[12:16] + '-' + h16[16:20] + '-' + h16[20:32]
            out.extend(vals.get(i) for i in range(s, e2))
        return out
    if enc == _E_DICT:
        k, has, w, srt = P[0], P[1], P[2], P[3]
        words = _v2_unfront(ps[0], ps[1], ps[2], k) if srt else _v2_strs(ps[1], _uvarints(ps[0], k))
        words.append(None); pi = 3 if srt else 2; out = []
        for s in range(0, n, _V2_PAGE):
            cnt = min(n, s + _V2_PAGE) - s
            for c in _v2_codes(ps[pi], w, cnt):
                if c > k: raise ValueError('LFCP: word code out of range')
                out.append(words[c])
            pi += 1
        return out
    if enc == _E_TEXT:
        has, nn = P[0], P[1]; pi = 0; nm = None
        if has: nm = ps[0]; pi = 1
        vals = []
        for s in range(0, nn, _V2_PAGE):
            cnt = min(nn, s + _V2_PAGE) - s; vals.extend(_v2_strs(ps[pi + 1], _uvarints(ps[pi], cnt))); pi += 2
        if nm is None: return vals
        out = []; q = 0
        for i in range(n):
            if (nm[i >> 3] >> (i & 7)) & 1: out.append(None)
            else: out.append(vals[q]); q += 1
        return out
    raise ValueError('LFCP: unknown text encoding %d' % enc)


def _v2_key(v):
    # first-seen groups: every empty cell is one group, and 0 and -0 are one group (Python's 0.0 == -0.0 does that)
    return None if v is None or v != v else v


def _v2_groups(vals):
    seen = {}; out = [0] * len(vals)
    for i, v in enumerate(vals):
        k = _v2_key(v); g = seen.get(k)
        if g is None: g = seen[k] = len(seen)
        out[i] = g
    return out


def _v2_nat_codes(h, ci):
    """(2.0, feature 22) the stored word codes of the word list at the end of a chain of links numbered by codes"""
    c = h['cols'][ci]; hop = 0
    while c['link'] == 1 and c.get('nat'):
        hop += 1
        if hop > 64: raise ValueError('LFCP: damaged file (link loop)')
        c = h['cols'][c['src']]
    e = c.get('e')
    if c['link'] or not e or e['enc'] != _E_DICT: raise ValueError('LFCP: damaged file (a link numbered by codes has no word list)')
    ps = _v2_pieces(h, e); P = e['params']; k, w = P[0], P[2]; pi = 3 if P[3] else 2; n = h['rows']; out = []
    for s in range(0, n, _V2_PAGE):
        cnt = min(n, s + _V2_PAGE) - s
        for x in _v2_codes(ps[pi], w, cnt):
            if x > k: raise ValueError('LFCP: word code out of range')
            out.append(x)
        pi += 1
    return out

def _v2_base(h, ci, memo):
    """a column's values as the writer saw them (edits left out): what links look up by"""
    if ci in memo: return memo[ci]
    if memo.get('busy', set()) and ci in memo['busy']: raise ValueError('LFCP: damaged file (link loop)')
    memo.setdefault('busy', set()).add(ci)
    c = h['cols'][ci]; n = h['rows']
    if not c['link']: out = _v2_dec(h, c['e'], n)
    elif c['link'] == 3: out = _v2_template(h, c, [_v2_base(h, x, memo) for x in c['srcs']], n)
    else:
        ga = _v2_nat_codes(h, ci) if c.get('nat') and c['link'] == 1 else None if c.get('nat') else _v2_groups(_v2_base(h, c['src'], memo))
        if c.get('nat') and c['link'] == 2:
            a = _v2_nat_codes(h, c['src']); b = _v2_nat_codes(h, c['src2']); v = _uvarints(_v2_pieces(h, c['pl'])[0], c['kA'] * 2)
            idx = {(v[i * 2], v[i * 2 + 1]): i for i in range(c['kA'])}
            try: g = [idx[(a[i], b[i])] for i in range(n)]
            except KeyError: raise ValueError('LFCP: damaged file (pair not listed)')
        elif c['link'] == 2:
            gb = _v2_groups(_v2_base(h, c['src2'], memo)); seen = {}; g = [0] * n
            for i in range(n):
                key = (ga[i], gb[i]); x = seen.get(key)
                if x is None: x = seen[key] = len(seen)
                g[i] = x
        else: g = ga
        tab = _v2_dec(h, c['t'], c['kA'])
        if g and max(g) >= len(tab): raise ValueError('LFCP: damaged file (link table)')
        out = [tab[x] for x in g]
        if c['ne']:
            d = _uvarints(_v2_pieces(h, c['ei'])[0], c['ne']); ev = _v2_dec(h, c['ev'], c['ne']); p = 0
            for i in range(c['ne']):
                p += d[i]
                if p >= n: raise ValueError('LFCP: damaged file (link exception row)')
                out[p] = ev[i]
    memo['busy'].discard(ci); memo[ci] = out
    return out


def _v2_template(h, c, S, n):
    """a templated text column: per row a pattern (literal text and source values of the same row), own text, or null"""
    vb, lb = _v2_pieces(h, c['pat']); P = c['P']; r = _R2(vb); pats = []; lp = 0
    for _ in range(P):
        parts = []
        for k in range(r.vu()):
            x = r.vu()
            if x & 1:
                if (x - 1) // 2 >= len(S): raise ValueError('LFCP: damaged file (template slot)')
                parts.append((x - 1) // 2)
            else: parts.append(lb[lp:lp + x // 2].decode('utf-8', 'replace')); lp += x // 2
        pats.append(parts)
    ev = _v2_dec(h, c['ev'], c['ne']) if c['ne'] else []
    w = c['cd']['params'][0]; ps = _v2_pieces(h, c['cd']); out = []; q = 0
    for pg, s in enumerate(range(0, n, _V2_PAGE)):
        for x in _v2_codes(ps[pg], w, min(n, s + _V2_PAGE) - s):
            i = len(out)
            if x < P:
                p = pats[x]; t = p[0]
                for j in range(1, len(p), 2):
                    v = S[p[j]][i]
                    if v is None: raise ValueError('LFCP: damaged file (template source is empty)')
                    t += v + p[j + 1]
                out.append(t)
            elif x == P:
                if q >= len(ev): raise ValueError('LFCP: damaged file (template own text)')
                out.append(ev[q]); q += 1
            elif x == P + 1: out.append(None)
            else: raise ValueError('LFCP: damaged file (template code)')
    return out


def _v2_col(h, ci, memo, head):
    c = h['cols'][ci]; out = list(_v2_base(h, ci, memo))
    if c['np']:
        d = _uvarints(_v2_pieces(h, c['pp'])[0], c['np']); pv = _v2_dec(h, c['pv'], c['np']); p = 0
        for i in range(c['np']):
            p += d[i]
            if p >= len(out): raise ValueError('LFCP: damaged file (edited row)')
            out[p] = pv[i]
    return _v2_finish(out, c['kind'], head)


def _v2_finish(vals, kind, hc):
    if kind != 0: return vals
    whole = hc is not None and hc.get('type') == 1
    out = []
    for x in vals:
        if x != x: out.append(None)
        elif whole and x == int(x) and abs(x) < 9007199254740992 and not (x == 0 and math.copysign(1, x) < 0): out.append(int(x))
        else: out.append(x)
    return out


# ---- streams
def _v2_stream(b):
    hd = table_head(b); n = len(b); cols = hd['cols']
    ilen = struct.unpack_from('<I', b, n - 24)[0]
    if ilen > n - 24 or zlib.crc32(b[n - 24 - ilen:n - 24]) != struct.unpack_from('<I', b, n - 16)[0]: raise ValueError('LFCP: stream end index check failed (damaged file)')
    want_rows = _R2(b[n - 24 - ilen:n - 24]).vu()
    out = {c['name']: [] for c in cols}; dicts = [[None] for _ in cols]; pos = hd['headBytes']; rows = 0
    major = struct.unpack_from('<H', b, 4)[0]; S3 = {}   # (2.0) format 3 streams: the plan (first page group) and link values

    def piece(r):
        ln = r.vu(); raw = r.vu(); p = r.take(ln); return _dz(p, raw) if raw else p
    while pos + 12 <= n - 24 - ilen:
        magic, ln, chk = struct.unpack_from('<III', b, pos)
        if magic != _V2_GROUP: break
        body = b[pos + 12:pos + 12 + ln]
        if len(body) != ln or (_xxh64(body) & 0xffffffff) != chk: raise ValueError('LFCP: page group check failed (damaged file)')
        pos += 12 + ln; r = _R2(body); m = r.vu()
        if major == 3:
            _v3_group(r, m, cols, dicts, out, S3, piece); rows += m; continue
        fl = r.vu(); r.p += fl
        for i, c in enumerate(cols):
            cl = r.vu(); cr = _R2(r.take(cl))
            if c['encoding'] == 8:
                D = dicts[i]; before = cr.vu(); k = cr.vu()
                if before != len(D) - 1: raise ValueError('LFCP: damaged stream (word count)')
                pb = piece(cr); lb = piece(cr); bb = piece(cr); D.extend(_v2_unfront(pb, lb, bb, k))
                w = cr.vu(); codes = _v2_codes(piece(cr), w, m)
                if codes and max(codes) >= len(D): raise ValueError('LFCP: word code out of range')
                out[c['name']].extend(D[x] for x in codes)
            else:
                v = _mj_numbers(piece(cr))
                if len(v) != m: raise ValueError('LFCP: number page has the wrong count')
                out[c['name']].extend(v)
        rows += m
    if rows != want_rows: raise ValueError('LFCP: stream holds %d rows, its end index says %d' % (rows, want_rows))
    return {c['name']: _v2_finish(out[c['name']], 1 if c['encoding'] == 8 else 0, c) for c in cols}


def _v3_group(r, m, cols, dicts, out, S3, piece):
    """(2.0) one format 3 page group (see group3 in src/v2/stream.js)"""
    pl = r.vu()
    if pl:
        S3['P'] = json.loads(r.take(pl).decode('utf-8')); S3['L'] = [{} for _ in cols]
    P = S3.get('P')
    if P is None: raise ValueError('LFCP: joined mid-stream (format 3 streams need their first page group)')
    fl = r.vu(); r.take(fl)   # page facts
    at = []
    for i in range(len(cols)): cl = r.vu(); at.append(r.take(cl))
    order = [i for i in range(len(cols)) if P['cls'][i] != 'L'] + [i for i in range(len(cols)) if P['cls'][i] == 'L']
    codes_of = {}
    for i in order:
        c = cols[i]; cr = _R2(at[i]); ft = cr.vu(); name = c['name']
        if ft in (1, 4, 7):
            params = [cr.vu() for _ in range(cr.vu())]; ps = [piece(cr) for _ in range(cr.vu())]
            v = _v2_dec(None, {'kind': 0, 'enc': ft, 'params': params, 'ps': ps}, m)
            if len(v) != m: raise ValueError('LFCP: number page has the wrong count')
            out[name].extend(v)
        elif ft == 18:   # the page as a small saved table
            tv = read_table(cr.take(cr.vu()))[name]
            if len(tv) != m: raise ValueError('LFCP: damaged stream (page table rows)')
            out[name].extend(float('nan') if x is None and c['encoding'] != 8 else x for x in tv)
        elif ft == 8:
            D = dicts[i]; srt = cr.vu(); before = cr.vu(); k = cr.vu()
            if before != len(D) - 1: raise ValueError('LFCP: joined mid-stream (column %s word count)' % name)
            if srt: pb = piece(cr); lb = piece(cr); bb = piece(cr); D.extend(_v2_unfront(pb, lb, bb, k))
            else: lp = piece(cr); wb = piece(cr); D.extend(_v2_strs(wb, _uvarints(lp, k)))
            w = cr.vu(); cp = piece(cr)
            codes = _v3_steps(cp, m) if w == 9 else _v2_codes(cp, w, m)
            if codes and (max(codes) >= len(D) or min(codes) < 0): raise ValueError('LFCP: word code out of range')
            codes_of[i] = codes; out[name].extend(D[x] for x in codes)
        elif ft == 10:
            nk = json.loads(piece(cr).decode('utf-8')); ne = cr.vu(); ex = _uvarints(piece(cr), ne); exv = json.loads(piece(cr).decode('utf-8'))
            cs = codes_of.get(P['src'][i])
            if cs is None: raise ValueError('LFCP: damaged stream (link %s has no source page)' % name)
            V = S3['L'][i]; q = e = 0; nx = ex[0] if ne else -1; o = out[name]
            for j in range(m):
                cc = cs[j]
                if cc not in V: V[cc] = nk[q]; q += 1; o.append(V[cc])
                elif j == nx:
                    o.append(exv[e]); e += 1; nx = nx + ex[e] if e < ne else -1
                else: o.append(V[cc])
        else: raise ValueError('LFCP: column %s needs a newer reader (stream feature %d)' % (name, ft))


def _v3_steps(p, n):
    """word codes as zigzag steps, each a varint"""
    o = []; q = 0; c = 0
    for _ in range(n):
        z = 0; s = 0
        while True:
            x = p[q]; q += 1; z |= (x & 127) << s; s += 7
            if not x & 128: break
        c += (z >> 1) ^ -(z & 1); o.append(c)
    return o


def read_table(path_or_bytes, columns=None):
    """A format 2 table or stream as {column name: list of values}, in the file's column order.
    columns: only these columns (a static table then decodes only them and the columns they are linked from)."""
    b = _load(path_or_bytes)
    if not is_table_file(b): raise ValueError('LFCP: not a format 2 file (read() reads format 1)')
    if struct.unpack_from('<I', b, len(b) - 12)[0] & 1:
        all_ = _v2_stream(b); return {k: v for k, v in all_.items() if columns is None or k in columns}
    h = _v2_open(b); heads = {c['name']: c for c in table_head(b)['cols']} if b[:4] == _V2_HEAD else {}
    memo = {}; out = {}
    for ci, c in enumerate(h['cols']):
        if c.get('missing'):   # format 3: a column needing a feature this reader lacks is left out (named in info()['skipped'])
            if columns is not None and c['name'] in columns: raise ValueError('LFCP: column %s needs format 3 feature(s) %s that this lfc_pack.py does not have; update it to read this column' % (c['name'], c['missing']))
            continue
        if columns is None or c['name'] in columns: out[c['name']] = _v2_col(h, ci, memo, heads.get(c['name']))
    if h.get('rmap'): out = _v2_mapped(h, out)
    if columns is not None:
        for k in columns:
            if k not in out: raise ValueError('LFCP: no column %s' % k)
    return out


def _v2_mapped(h, out):
    """(2.0) a file with rows inserted or deleted while packed: stored rows and added rows put in read order"""
    R = h['rmap']; b = h['file']; nb = R['base']
    def piece(ref):
        off, ln, raw = ref[:3]
        if off + ln > len(b): raise ValueError('LFCP: damaged file (row order out of range)')
        x = _v2_checked(b, ref); return _dz(x, raw) if raw else x
    rd = _R2(piece(R['ord'])); runs = []; k = 0
    for _ in range(rd.vu()):
        a = rd.vu(); l = rd.vu(); runs.append((a, l)); k += l
    if k != R['n']: raise ValueError('LFCP: row order does not match the row count (damaged file)')
    extra = read_table(piece(R['xt'])) if R['xt'][1] else {}
    res = {}
    for name, base in out.items():
        x = extra.get(name); col = []
        for a, l in runs:
            if a < nb:
                cut = min(l, nb - a); col.extend(base[a:a + cut]); a += cut; l -= cut
            if l > 0:
                if a - nb + l > (len(x) if x is not None else l): raise ValueError('LFCP: damaged file (added rows)')
                col.extend(x[a - nb:a - nb + l] if x is not None else [None] * l)
        res[name] = col
    return res


def read_parts(path_or_bytes):
    """The extra parts of a format 2 file written by LfcPack.tables.packFile: {'tables': {name: columns},
    'docs': {name: JSON value}, 'blobs': {name: bytes}}. The file's main table is read with read_table."""
    b = _load(path_or_bytes); h = _v2_open(b); out = {'tables': {}, 'docs': {}, 'blobs': {}}
    for p in h['parts']:
        if p['off'] + p['len'] > len(b): raise ValueError('LFCP: damaged file (part out of range)')
        x = b[p['off']:p['off'] + p['len']]
        if p['raw']: x = _dz(x, p['raw'])
        if p['kind'] == 1: out['tables'][p['name']] = read_table(x)
        elif p['kind'] == 2: out['docs'][p['name']] = json.loads(x.decode('utf-8'))
        elif p['kind'] == 3: out['blobs'][p['name']] = bytes(x)
    return out


def _v2_rows(b):
    cols = read_table(b); keys = list(cols); n = len(cols[keys[0]]) if keys else 0
    return [{k: cols[k][i] for k in keys} for i in range(n)]


def info(path_or_bytes):
    data = _load(path_or_bytes)
    if is_table_file(data):
        hd = table_head(data); fl = struct.unpack_from('<I', data, len(data) - 12)[0]
        rows = hd['rows'] if hd['mode'] == 'static' or hd.get('final') else _R2(data[len(data) - 24 - struct.unpack_from('<I', data, len(data) - 24)[0]:]).vu()
        return {'rows': rows, 'columns': len(hd['cols']), 'size': len(data), 'major': struct.unpack_from('<H', data, len(data) - 8)[0], 'minor': struct.unpack_from('<H', data, len(data) - 6)[0], 'mode': hd['mode'], 'edited': bool(fl & 4), 'skipped': [] if fl & 1 else _v2_open(data)['skipped']}
    f, blocks = _open(data); h = _json(f['sec'].get(1)) or {}
    return {'rows': h.get('rows'), 'blocks': len(blocks), 'size': len(data), 'major': f['major'], 'minor': f['minor']}


def metadata(path_or_bytes):
    """The metadata object the file was packed with (footer section 6), or None. Reads the footer only.
    For a format 2 file: the app state kept in its start head (the app option), or None."""
    data = _load(path_or_bytes)
    if is_table_file(data): return table_head(data)['app']
    f, _ = _open(data)
    return _json(f['sec'].get(6))


def _load(x):
    if isinstance(x, (bytes, bytearray, memoryview)): return bytes(x)
    with open(x, 'rb') as fh: return fh.read()


def read(path_or_bytes):
    data = _load(path_or_bytes)
    if is_table_file(data): return _v2_rows(data)   # a format 2 table: one dict per row
    f, blocks = _open(data); out = []
    for i in range(len(blocks)):
        kind, b = _block(data, f, blocks, i)
        if kind == 'r': out.extend(json.loads(l) for l in _read_raw(b).decode('utf-8').split('\n') if l.strip())
        else: out.extend(_decode(kind, b, i, f))
    return out


def read_tables(path_or_bytes):
    """The object LfcPack.packTables was given: named tables come back as lists of rows, plain values as they were."""
    data = _load(path_or_bytes); f, blocks = _open(data)
    tables = (_json(f['sec'].get(1)) or {}).get('tables') or [['', 'rows']]
    out = {name: [] for name, _ in tables}
    for i in range(len(blocks)):
        kind, b = _block(data, f, blocks, i); ti = blocks[i][5] if len(blocks[i]) > 5 else 0
        rows = [json.loads(l) for l in _read_raw(b).decode('utf-8').split('\n') if l.strip()] if kind == 'r' else _decode(kind, b, i, f)
        out[tables[ti][0]].extend(rows)
    return {name: (out[name][0]['v'] if out[name] else None) if k == 'value' else out[name] for name, k in tables}


def read_text(path_or_bytes):
    data = _load(path_or_bytes)
    if is_table_file(data): return b''.join(_jsdumps(r).encode('utf-8') + b'\n' for r in _v2_rows(data))
    f, blocks = _open(data); flags = _json(f['sec'].get(12)) or {}
    exc = {}
    raw = f['sec'].get(9)
    if raw:
        hl = struct.unpack('<I', raw[:4])[0]; idx = json.loads(raw[4:4 + hl].decode('utf-8')); p = 4 + hl
        for k, lst in idx.items():
            exc[int(k)] = {}
            for row, ln in lst: exc[int(k)][row] = raw[p:p + ln]; p += ln
    spell = json.loads(f['sec'][15].decode('utf-8')) if 15 in f['sec'] else {}
    parts = []
    for i in range(len(blocks)):
        kind, b = _block(data, f, blocks, i)
        if kind == 'r': parts.append(_read_raw(b)); continue
        rows = _decode(kind, b, i, f); ex = exc.get(i, {}); sp = dict((r, s) for r, s in spell.get(str(i), []))
        for j, r in enumerate(rows):
            parts.append(ex[j] if j in ex else (_respell(_jsdumps(r), sp[j]) if j in sp else _jsdumps(r)).encode('utf-8')); parts.append(b'\n')
    out = b''.join(parts)
    if flags.get('tail') is False and out and blocks[-1][4] != 'r': out = out[:-1]
    return out


if __name__ == '__main__':
    import sys
    if len(sys.argv) < 2: print('usage: lfc_pack.py file.json.lfc [out.ndjson]'); sys.exit(2)
    if len(sys.argv) > 2:
        open(sys.argv[2], 'wb').write(read_text(sys.argv[1]))
    else:
        print(info(sys.argv[1]))
