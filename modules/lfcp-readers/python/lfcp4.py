"""Read LFCP format 4 files ("F4D1"). Written from LAYOUT-format4.md.
Copyright (c) 2026 LFC Foundry. MIT License. Version 0.3.1 (API 0)

Preview: the layout is final, but no released app makes these files yet.

    import lfcp4
    t = lfcp4.open("table.f4d")          # reads the header only
    t.rows, t.names
    t.column("price")                    # list: None, float, str or datetime.datetime per row
    for row in t.records(): ...          # tuples, one per row

    python lfcp4.py info|csv|sums FILE

Needs `zstandard` (pip install zstandard) or Python 3.14's compression.zstd. numpy is optional and makes it much faster.
A damaged file raises lfcp4.DamagedFile; a file made for a newer reader raises lfcp4.NewerFile. Both are ValueError.
"""
import array, bisect, builtins, datetime, hashlib, itertools, json, math, os, re, struct, sys, zlib

try:
    import numpy as np
except ImportError:
    np = None

__all__ = ["open", "Table", "DamagedFile", "NewerFile"]
EMPTY, NUMBER, DATE, TEXT = 0, 1, 2, 3
NONE = 0xFFFFFFFF
ROW_MARK = 65535
UNIT = 65536                 # rows are reordered inside units of this many
NEED = ("ed", "ro", "rc")    # what a file may need that this reader knows
MAX_FRAME = 1 << 30          # a bigger single piece is refused
MAX_ROWS = 250_000_000       # a tiny file can claim billions of empty rows; raise lfcp4.MAX_ROWS to read more
MAX_DATE = 8_640_000_000_000  # seconds, either way: the range of a date in the layout page
STRETCH = 65536              # write_csv() and records() hand out this many rows at a time
_BIG = sys.byteorder == "big"
_OWN = object()              # "the stored value" in a patch


class DamagedFile(ValueError):
    pass


class NewerFile(ValueError):
    pass


try:
    import zstandard as _zs

    def _content_size(z):
        n = _zs.frame_content_size(z)
        return None if n < 0 else n

    def _unzstd(z, n):
        return _zs.ZstdDecompressor().decompress(z, max_output_size=n)
except ImportError:
    from compression import zstd as _z

    def _content_size(z):
        return _z.get_frame_info(z).decompressed_size

    def _unzstd(z, n):
        d = _z.ZstdDecompressor()
        out = d.decompress(z, max_length=n + 1)
        if not d.eof:
            raise ValueError("frame not finished")
        return out


def _u32s(b, at, n):
    if np is not None:
        return np.frombuffer(b, "<u4", n, at)
    a = array.array("I", bytes(b[at:at + 4 * n]))
    if _BIG: a.byteswap()
    return a


def _f64s(b, at, n):
    if np is not None:
        return np.frombuffer(b, "<f8", n, at)
    a = array.array("d", bytes(b[at:at + 8 * n]))
    if _BIG: a.byteswap()
    return a


class _Obj(list):
    """A JSON object as its [key, value] pairs, so a key that is there twice is seen."""


# the keys of each kind of header object, and the kind of the objects inside them
_KEYS = dict.fromkeys(("f4", "rows", "groups", "need", "rp", "more"))
_KEYS["ed"] = dict.fromkeys(("v", "patch", "hist"))
_KEYS["cols"] = dict.fromkeys(("n", "t", "f", "segs", "fk", "words", "lt", "W", "list", "ty", "nz", "tx", "fs", "pad", "dp", "ro"))
_KEYS["cols"]["rc"] = dict.fromkeys(("k", "a", "c", "d", "e", "t"))
_FOLD = {**{c: c + 32 for c in range(65, 91)}, 0x17F: "s", 0x212A: "k"}      # some JSON readers also take these two letters for s and k


def _tidy(v, keys, nulls=False):
    """Refuses keys that repeat or differ only in capitals, and null inside a list (but not in the parts of a recipe). Leaves out
    what a reader ignores: unknown keys, and keys that are null, which count as missing. "more" is kept as it is."""
    if type(v) is _Obj:
        if keys is None:
            return _plain(v)
        out, seen = {}, set()
        for k, x in v:
            f = k.translate(_FOLD)
            if f in seen:
                raise ValueError("the key %r is there twice, perhaps in other capitals" % k)
            seen.add(f)
            if k in keys and x is not None:
                out[k] = _plain(x) if k == "more" else _tidy(x, keys[k], k == "a")
        return out
    if type(v) is list:
        if not nulls and None in v:
            raise ValueError("a list holds null")
        return [_tidy(x, keys) if type(x) in (list, _Obj) else x for x in v]
    return v


def _plain(v):
    return {k: _plain(x) for k, x in v} if type(v) is _Obj else [_plain(x) for x in v] if type(v) is list else v


def _no_constant(name):
    raise ValueError("%s is not JSON" % name)


def _whole(*v):
    return all(type(x) is int and x >= 0 for x in v)


# ---- parts of a column. Each has rows, and values() -> list of None / float / bytes; dates are float seconds with .kind DATE
class _Numbers:
    def __init__(self, nums, kind=NUMBER):          # NaN = empty
        self.nums, self.kind, self.rows = nums, kind, len(nums)

    def values(self):
        return [None if v != v else v for v in self.nums.tolist()]

    def cut(self, a, b):
        return self if b - a == self.rows else _Numbers(self.nums[a:b], self.kind)


class _Texts:
    kind = TEXT

    def __init__(self, items):                      # list of bytes or None
        self.items, self.rows = items, len(items)

    def values(self):
        return self.items

    def cut(self, a, b):
        return self if b - a == self.rows else _Texts(self.items[a:b])


def _one_frame(z, raw):
    """True when z is exactly one whole zstd frame that says it holds raw bytes: nothing cut off, nothing after it."""
    n = len(z)
    if n < 9 or z[:4] != b"\x28\xb5\x2f\xfd":
        return False
    d = z[4]
    single, wide = d >> 5 & 1, d >> 6
    at = 5 + (1 - single) + (0, 1, 2, 4)[d & 3]
    size = 1 << wide if wide or single else 0
    if not size or at + size > n or int.from_bytes(z[at:at + size], "little") + (256 if size == 2 else 0) != raw:
        return False
    at += size
    while at + 3 <= n:
        b = int.from_bytes(z[at:at + 3], "little")
        kind = b >> 1 & 3
        at += 3 + (1 if kind == 1 else b >> 3)
        if kind == 3:
            return False
        if b & 1:
            return at + (4 if d & 4 else 0) == n
    return False


class Table:
    """An open format 4 file. rows, names, edited; column(), columns(), records()."""

    def __init__(self, fh, size):
        self._fh, self._base, self._size = fh, 12, max(size - 12, 0)
        self._group = (-1, b"")
        head = self._read(0, 12) if size >= 12 else b""
        if head[:4] != b"F4D1":
            raise DamagedFile("not an LFCP format 4 file")
        hz, hj = struct.unpack("<II", head[4:])
        if hj > 1 << 26:
            raise DamagedFile("damaged file: the header claims an impossible size")
        j = self._frame([0, hz, hj])
        m = re.search(rb',"crc":(\d{1,10})\}\Z', j)      # the last key; it covers everything before its comma
        if not m or zlib.crc32(j[:m.start()]) != int(m[1]):
            raise DamagedFile("damaged file: the header does not match its checksum")
        try:
            h = _tidy(json.loads(j.decode("utf-8"), object_pairs_hook=_Obj, parse_constant=_no_constant), _KEYS)
        except (ValueError, RecursionError) as e:
            raise DamagedFile("damaged file: the header is not readable (%s)" % (str(e)[:80] or type(e).__name__)) from None
        self._base, self._size = 12 + hz, size - 12 - hz
        self._check(h)
        self._h, self.rows, self.edited = h, h["rows"], False
        self.names = [c["n"] for c in h["cols"]]
        self._patch, self._order, self._places = {}, None, {}
        if h.get("ed") and h["ed"].get("patch") is not None:
            self._read_patch(h["ed"]["patch"])

    # ---- file and frames
    def _read(self, at, n):
        self._fh.seek(at)
        b = self._fh.read(n)
        if len(b) != n:
            raise DamagedFile("damaged file: the file is cut off")
        return b

    def _squeezed(self, r):
        """The bytes of a frame as they are in the file, sizes and checksum checked."""
        at, z, raw = r[:3]
        if at + z > self._size:
            raise DamagedFile("damaged file: the file is cut off (a piece ends past the end of the file)")
        if raw > z * 32768 or raw > MAX_FRAME:
            raise DamagedFile("damaged file: a piece claims an impossible size (%d bytes from %d)" % (raw, z))
        b = self._read(self._base + at, z)
        if len(r) == 4 and zlib.crc32(b) != r[3]:
            raise DamagedFile("damaged file: a piece does not match its checksum")
        return b

    def _frame(self, r):
        b, raw = self._squeezed(r), r[2]
        try:
            ok = _one_frame(b, raw)
            out = _unzstd(b, raw) if ok and raw else b""
        except Exception as e:
            raise DamagedFile("damaged file: a squeezed piece cannot be read (%s)" % str(e)[:80]) from None
        if not ok or len(out) != raw:
            raise DamagedFile("damaged file: a squeezed piece is not the size the header says")
        return out

    def _piece(self, p):
        if p[0] != "g":
            return self._frame(p)
        if self._group[0] != p[1]:
            self._group = (p[1], self._frame(self._h["groups"][p[1]]))
        return self._group[1][p[2]:p[2] + p[3]]

    # ---- header rules
    def _check(self, h):
        def no(why):
            raise DamagedFile("damaged file: " + why)

        def piece(p, i):                              # a frame of its own or a slice of a shared one: its length
            if type(p) is list and len(p) == 4 and p[0] == "g" and _whole(*p[1:]):
                if p[1] >= len(groups) or p[2] + p[3] > groups[p[1]][2]:
                    no("column %d points outside a shared frame" % i)
                n, z = p[3], groups[p[1]][1]
            else:
                z, n = ref(p)[1:3]
            if z > self._size or n > z * 32768:
                no("column %d has a piece with an impossible size" % i)
            return n

        def ref(r):
            if not (type(r) is list and len(r) == 4 and _whole(*r) and max(r) < 1 << 53):
                no("a frame's place is not four whole numbers")
            if r[0] + r[1] > self._size:
                no("the file is cut off (a piece ends past the end of the file)")
            return r
        if type(h) is not dict or type(h.get("f4")) is not int or abs(h["f4"]) >= 1 << 63:
            no("the header is not a format 4 header")
        if h["f4"] != 1:
            raise NewerFile("this file needs a newer reader (f4 = %d)" % h["f4"])
        need = h.get("need", [])
        if type(need) is not list or not all(type(n) is str for n in need):
            no("the list of needed features is not a list of names")
        for n in need:
            if n not in NEED:
                raise NewerFile("this file needs a newer reader (%s)" % (n,))
        rows, cols, groups, rp = h.get("rows"), h.get("cols"), h.get("groups", []), h.get("rp", [])
        for i, c in enumerate(cols if type(cols) is list else ()):
            if type(c) is not dict or type(c.get("t")) is not str:
                no("column %d is not described" % i)
            if c["t"] not in ("packed", "list"):
                raise NewerFile("this file needs a newer reader (column kind %r)" % (c["t"],))
        if not _whole(rows) or rows > NONE or type(cols) is not list or type(groups) is not list or rows and not cols:
            no("rows or columns are missing")
        if type(rp) is not list or not all(type(x) is int for x in rp):
            no("the rows of the pieces are not a list of numbers")
        h["groups"] = groups
        for g in groups:
            ref(g)
        for i, c in enumerate(cols):
            if type(c.get("n")) is not str or type(c.get("f")) is not list:
                no("column %d is not described" % i)
            for k, kind in (("lt", str), ("W", int), ("ty", int), ("ro", int), ("rc", dict), ("segs", list), ("fk", list)):   # also where this kind of column does not use the key
                if k in c and (type(c[k]) is not kind or kind is int and abs(c[k]) >= 1 << 63):
                    no("column %d has a key %r of the wrong kind" % (i, k))
            if not all(type(s) is list and len(s) == 2 and all(type(x) is int for x in s) for s in c.get("segs", ())) or not all(type(x) is int for x in c.get("fk", ())):
                no("column %d has a broken segment list" % i)
            raw = 0
            for p in c["f"]:
                n = piece(p, i)
                raw += n
            for k in ("nz", "tx"):
                if c.get(k) is not None:
                    ref(c[k])
            for k in ("words", "list"):
                if k in c:
                    piece(c[k], i)
            for k in ("fs", "pad", "dp"):
                x = c[k] = [[0, c[k]]] if type(c.get(k)) is int else c.get(k, [])
                if type(x) is not list or not all(type(y) is list and len(y) == 2 and _whole(y[0]) and type(y[1]) is int and 0 <= y[1] <= 30 for y in x) or any(a[0] >= b[0] for a, b in zip(x, x[1:])):
                    no("column %d has a broken writing style" % i)
            if c.get("t") == "packed":
                segs = c.get("segs")
                if type(segs) is not list or not all(type(s) is list and len(s) == 2 and _whole(*s) and s[1] <= 4 for s in segs):
                    no("column %d has a broken segment list" % i)
                if sum(s[0] for s in segs) != rows or raw < (rows + 1023) // 1024 * 16:
                    no("column %d does not have %d rows" % (i, rows))
                fk = c.get("fk")
                if fk is not None and (type(fk) is not list or not _whole(*fk) or len(fk) != len(c["f"]) or sum(fk) != len(segs)):
                    no("column %d has segment counts that do not match" % i)
            else:
                if not 1 <= c.get("W", 0) <= 4 or c.get("lt") not in ("n", "s") or "list" not in c:
                    no("column %d has a broken value list entry" % i)
                if "ty" in c and (c["ty"] != 1 or c["lt"] != "n"):
                    raise NewerFile("this file needs a newer reader (value list type %r)" % (c["ty"],))
                if raw != rows * c["W"]:
                    no("column %d does not have %d rows" % (i, rows))
            if "rc" in c:
                self._check_recipe(h, i, no)
        self._check_order(h, no)
        ed = h.get("ed")
        if ed is not None:
            if type(ed) is not dict or type(ed.get("v")) is not int:
                no("the edits are not described")
            if ed["v"] != 1:
                raise NewerFile("this file needs a newer reader (edits version %d)" % ed["v"])
            for k in ("patch", "hist"):
                if ed.get(k) is not None:
                    ref(ed[k])

    # ---- columns
    def _index(self, c):
        if isinstance(c, str):
            if c not in self.names:
                raise KeyError(c)
            return self.names.index(c)
        if not 0 <= c < len(self.names):
            raise IndexError("no column %d" % c)
        return c

    def _check_recipe(self, h, i, no):
        """rc: the column is worked out from others, and its frames hold only what the recipe gets wrong."""
        rc, cols = h["cols"][i]["rc"], h["cols"]
        real = lambda x: type(x) in (int, float) and abs(x) < 1e300
        if "rc" not in h.get("need", ()) or type(rc.get("a")) is not list or type(rc.get("k")) is not str:
            no("column %d has a broken recipe" % i)
        k, a = rc.get("k"), rc["a"]
        if k not in ("cat", "sum", "mul", "div"):
            raise NewerFile("this file needs a newer reader (recipe kind %r)" % (k,))
        if k == "cat":
            src = [x for x in a if x is not None and type(x) is not str]
            ok = len(a) > 0 and a.count(None) < 2 and rc.get("t") == 4
        else:
            pairs = k == "sum" and all(type(x) is list and len(x) == 2 and real(x[1]) for x in a)
            src = [x[0] for x in a] if pairs else a
            ok = (pairs or k != "sum" and len(a) == 2 and real(rc.get("c"))) and rc.get("t") in (0, 1, 2)
        ok = ok and real(rc.get("c", 0)) and type(rc["t"]) is int and type(rc.get("e", 0)) is int and rc.get("e", 0) in (0, 1) and (rc.get("d") is None or _whole(rc["d"]) and rc["d"] <= 12)
        if not ok or not all(_whole(x) and x < len(cols) and x != i and type(cols[x]) is dict and "rc" not in cols[x] for x in src):
            no("column %d has a broken recipe" % i)
        if k == "cat" and any(cols[x].get(s) is not None for x in src for s in ("tx", "nz")):
            no("the recipe of column %d uses a column it cannot use" % i)

    def _check_order(self, h, no):
        """ro: the column's cells are stored in the order of another column's codes. rp: rows of each piece."""
        cols, moved = h["cols"], set()
        if "ro" not in h.get("need", ()):
            if any("ro" in c for c in cols):
                no("the row order is not announced")
            return
        rp = h.get("rp")
        if type(rp) is not list or not _whole(*rp) or sum(rp) != h["rows"] or any([s[0] for s in c["segs"]] != rp for c in cols if c["t"] == "packed"):
            no("the pieces do not match the rows")
        for i, c in enumerate(cols):
            if "ro" not in c:
                continue
            k = c["ro"]
            if type(k) is not int or not -1 <= k < len(cols) or k == -1 and c["t"] == "list" or k >= 0 and cols[k]["t"] != "list" and "ro" not in cols[k]:
                no("column %d has a broken row order" % i)
            moved.add(i)
            if k >= 0:
                moved.add(k)
        for i in moved:                              # a key can lean on another key, but not for long and never in a circle
            steps, k = 0, cols[i].get("ro", -1)
            while k >= 0:
                steps += 1
                if steps > 8:
                    no("column %d has a row order that goes in a circle" % i)
                k = cols[k].get("ro", -1)
        use = {}                                     # a shared frame holds cells of these columns, or anything else, never both
        for i, c in enumerate(cols):
            for p, kind in [(p, i in moved) for p in c["f"]] + [(c[k], False) for k in ("words", "list") if c.get(k) is not None]:
                if p[0] == "g" and use.setdefault(p[1], kind) != kind:
                    no("a shared frame mixes reordered cells with others")

    def _places_of(self, k):
        """For key column k: where each stored cell belongs, one list per piece."""
        if k not in self._places:
            out = []
            for v in self._codes(k):
                if np is not None:
                    v = np.concatenate([np.argsort(v[a:a + UNIT], kind="stable") + a for a in range(0, len(v), UNIT)] or [v[:0].astype("i8")])
                else:
                    v = [r for a in range(0, len(v), UNIT) for r in sorted(range(a, min(a + UNIT, len(v))), key=v.__getitem__)]
                out.append(v)
            self._places[k] = out
        return self._places[k]

    def _codes(self, k):
        """The stored codes of key column k in normal row order, one list per piece."""
        h, out = self._h["cols"][k], []
        if h["t"] == "list":
            codes = self._list_codes(h)
            r = 0
            for n in self._h["rp"]:
                out.append(codes[r:r + n])
                r += n
            return out
        places = self._places_of(h["ro"]) if h["ro"] >= 0 else None
        for i, (rows, ty, pk, scale, data) in enumerate(self._segments(h)):
            if pk > 1:
                raise DamagedFile("damaged file: a column that gives the row order cannot be used for it")
            low, w, codes, top = _one_block(data, rows)
            if w > 4:
                raise DamagedFile("damaged file: a column that gives the row order cannot be used for it")
            out.append(codes if places is None else _put_back(codes, places[i]))
        return out

    def answers(self):
        """Totals saved in the file: [{"by": column number, "rows", "keys", "count", "of": {column number: {"values", "sum", "min", "max"}}}]; [] when there are none or the table was edited."""
        more, out = self._h.get("more"), []
        ans = more.get("ans") if type(more) is dict and self._h.get("ed") is None else None
        if type(ans) is not dict or type(ans.get("v")) is not int or ans["v"] != 1:
            return out
        try:
            for by, n, rows, keys, of in ans["b"]:
                if not (_whole(by, n, rows) and by < len(self.names) and all(_whole(c) and c < len(self.names) for c, _ in of)):
                    raise ValueError
                b = self._loose(keys)
                cut = len(b) - 8 * n
                names = json.loads(b[:max(cut, 0)].decode("utf-8"))
                one = {"by": by, "rows": rows, "keys": names, "count": _planes(b[cut:], n), "of": {}}
                if cut < 0 or cut % 8 or len(names) != n:
                    raise ValueError
                for c, r in of:
                    v = _planes(self._loose(r), 4 * n)
                    one["of"][c] = {k: v[i * n:i * n + n] for i, k in enumerate(("values", "sum", "min", "max"))}
                out.append(one)
        except DamagedFile:
            raise
        except (ValueError, TypeError, KeyError):
            raise DamagedFile("damaged file: the saved answers cannot be read") from None
        return out

    def _loose(self, r):
        if type(r) is not list or len(r) != 4 or not _whole(*r) or max(r) >= 1 << 53:
            raise ValueError
        return self._frame(r)

    def _worked_out(self, h):
        """A recipe column: the recipe's value, put right by the leftover."""
        rc, cols, n = h["rc"], self._h["cols"], self._h["rows"]
        left = list(self._stored(h))
        if rc["k"] == "cat":
            if any(p.kind != TEXT for p in left):
                raise DamagedFile("damaged file: a recipe's leftover has the wrong type")
            src = []
            for x in rc["a"]:
                if x is None or type(x) is str:
                    src.append(x if x is None else x.encode("utf-8", "surrogatepass"))
                    continue
                c, items, r = cols[x], [], 0
                for p in self._stored(c):
                    v = p.values()
                    if p.kind == DATE:
                        raise DamagedFile("damaged file: a recipe uses a column it cannot use")
                    if p.kind == NUMBER:
                        pad, dp = _run_list(c["pad"], r, p.rows), _run_list(c["dp"], r, p.rows)
                        v = [None if y is None else _num(y, a, b).encode() for y, a, b in zip(v, pad, dp)]
                    items.extend(v)
                    r += p.rows
                if len(items) != n:
                    raise DamagedFile("damaged file: a recipe uses a column with the wrong number of rows")
                src.append(items)
            out, r, one = [], 0, len(src) == 1
            for p in left:
                for y in p.values():
                    if y is None or y[:1] == b"+":
                        v = [(y or b"")[1:] if s is None else s if type(s) is bytes else s[r] for s in src]
                        out.append(v[0] if one else b"".join(s for s in v if s is not None))
                    elif not y:
                        out.append(None)
                    elif y[:1] == b"=":
                        out.append(y[1:])
                    else:
                        raise DamagedFile("damaged file: a recipe's leftover does not start as it should")
                    r += 1
            return [_Texts(out)]
        if any(p.kind == TEXT for p in left):
            raise DamagedFile("damaged file: a recipe's leftover has the wrong type")

        def nums(c):
            parts = list(self._stored(c))
            if any(p.kind == TEXT for p in parts) or sum(p.rows for p in parts) != n:
                raise DamagedFile("damaged file: a recipe uses a column it cannot use")
            return _join([p.nums for p in parts])
        a = rc["a"]
        v = _work_out(rc, [nums(cols[x[0] if rc["k"] == "sum" else x]) for x in a], _join([p.nums for p in left]), n)
        kind = DATE if rc["t"] == 1 else NUMBER
        if kind == DATE and not _dates_ok(v):
            raise DamagedFile("damaged file: a date is out of range")
        return [_Numbers(v, kind)]

    def _stored(self, h):
        return self._list_parts(h) if h["t"] == "list" else self._packed_parts(h)

    def _parts(self, i):
        h = self._h["cols"][i]
        if self._h["rows"] > MAX_ROWS:
            raise ValueError("the table has %d rows, more than the limit of %d (raise lfcp4.MAX_ROWS to read it)" % (self._h["rows"], MAX_ROWS))
        parts = list(self._stored(h) if "rc" not in h else self._worked_out(h))
        if sum(p.rows for p in parts) != self._h["rows"]:
            raise DamagedFile("damaged file: column %d does not have %d rows" % (i, self._h["rows"]))
        if h.get("nz") is not None:
            self._minus_zero(h["nz"], parts)
        self._own = self._own_texts(h["tx"], parts) if h.get("tx") is not None else {}
        return self._edit(i, parts)

    def _minus_zero(self, r, parts):
        """The listed rows hold 0 in the column and mean -0."""
        b = self._frame(r)
        if len(b) % 4:
            raise DamagedFile("damaged file: the minus zero list has the wrong size")
        gaps, row, k, r0 = _u32s(b, 0, len(b) // 4).tolist(), 0, 0, 0
        for i, g in enumerate(gaps):
            row += g
            while k < len(parts) and row >= r0 + parts[k].rows:
                r0 += parts[k].rows
                k += 1
            if i and not g or k == len(parts) or parts[k].kind != NUMBER or parts[k].nums[row - r0] != 0:
                raise DamagedFile("damaged file: the minus zero list names a row that is not zero")
            if np is not None and not parts[k].nums.flags.writeable:
                parts[k].nums = parts[k].nums.copy()
            parts[k].nums[row - r0] = -0.0

    def _own_texts(self, r, parts):
        """How the listed number cells were written, where the number alone cannot tell: {stored row: text}."""
        b = self._frame(r)
        n = int.from_bytes(b[:4], "little")
        if len(b) < 4 + 4 * n or n > self._h["rows"]:
            raise DamagedFile("damaged file: the list of own texts is cut short")
        try:
            texts = str(b[4 + 4 * n:], "utf-8").split("\n")
        except UnicodeDecodeError:
            raise DamagedFile("damaged file: the list of own texts is not UTF-8") from None
        if len(texts) != max(n, 1) or not n and texts[0]:
            raise DamagedFile("damaged file: the list of own texts has the wrong number of texts")
        own, row, k, r0 = {}, 0, 0, 0
        for i, (g, t) in enumerate(zip(_u32s(b, 4, n).tolist(), texts)):
            row += g
            while k < len(parts) and row >= r0 + parts[k].rows:
                r0 += parts[k].rows
                k += 1
            if i and not g or k == len(parts) or parts[k].kind != NUMBER or parts[k].nums[row - r0] != parts[k].nums[row - r0]:
                raise DamagedFile("damaged file: the list of own texts names a row that holds no number")
            own[row] = t
        return own

    def _segments(self, h):
        """(rows, cell type, packing, scale, body) of each segment, checked against the header."""
        si, segs = 0, h["segs"]
        for fi, p in enumerate(h["f"]):
            b, at, first = self._piece(p), 0, si
            while at < len(b):
                if len(b) - at < 20:
                    raise DamagedFile("damaged file: a segment is cut short")
                rows, ty, one, pk, scale, zero, size = struct.unpack_from("<IIIBBHI", b, at)
                if si >= len(segs) or [rows, ty] != segs[si] or one != 1 or zero:
                    raise DamagedFile("damaged file: a segment does not match the header")
                si += 1
                if size > len(b) - at - 20:
                    raise DamagedFile("damaged file: a segment ends past its frame")
                if pk not in ((0,), (0,), (1, 2), (0,), (3,))[ty] or scale and pk != 1 or scale > 22:
                    raise DamagedFile("damaged file: a segment's packing does not fit its type")
                data = b[at + 20:at + 20 + size]
                at += 20 + size
                yield rows, ty, pk, scale, data
            if h.get("fk") is not None and si - first != h["fk"][fi]:
                raise DamagedFile("damaged file: a frame does not hold the number of segments the header says")
        if si != len(segs):
            raise DamagedFile("damaged file: segments are missing")

    def _packed_parts(self, h):
        words = _text_list(self._piece(h["words"])) if h.get("words") is not None else []
        ro = h.get("ro")
        places = self._places_of(ro) if ro is not None and ro >= 0 else None
        for i, (rows, ty, pk, scale, data) in enumerate(self._segments(h)):
            back = places[i] if places else None
            if pk == 2:
                if len(data) != 8 * rows:
                    raise DamagedFile("damaged file: a number segment has the wrong size")
                yield _Numbers(_put_back(_f64s(data, 0, rows), back))
            elif pk == 3:
                yield _Texts(_put_back(_text_segment(data, rows), back))
            else:
                v = _blocks(data, rows, scale, ty == 3) if ro is None else _block_values(data, rows, scale, ty == 3, back)
                if ty == 3:
                    yield _pick(v, words)
                    continue
                if ty == 1 and not _dates_ok(v):
                    raise DamagedFile("damaged file: a date is out of range")
                yield _Numbers(v, DATE if ty == 1 else NUMBER)

    def _list_codes(self, h, only=None):
        """The codes of a value-list column in normal row order."""
        W, all_ = h["W"], []
        for b in ([self._piece(p) for p in h["f"]] if only is None else [only]):
            n = len(b) // W
            if len(b) % W:
                raise DamagedFile("damaged file: a list column has the wrong size")
            if np is not None:
                u = np.frombuffer(b, "u1").reshape(n, W)
                codes = np.zeros(n, "i8")
                for k in range(W):
                    codes |= u[:, k].astype("i8") << (8 * k)
            else:
                codes = list(b) if W == 1 else [int.from_bytes(b[r:r + W], "little") for r in range(0, len(b), W)]
            all_.append(codes)
        codes = _join(all_) if len(all_) != 1 else all_[0]
        if h.get("ro") is not None and only is None:
            if len(codes) != self._h["rows"]:
                raise DamagedFile("damaged file: a list column has the wrong size")
            r, out = 0, []
            for back in self._places_of(h["ro"]):
                out.append(_put_back(codes[r:r + len(back)], back))
                r += len(back)
            codes = _join(out)
        return codes

    def _list_parts(self, h):
        b = self._piece(h["list"])
        if h["lt"] == "n":
            if len(b) % 8:
                raise DamagedFile("damaged file: a number list has the wrong size")
            keys = _f64s(b, 0, len(b) // 8)
            if h.get("ty") and not all(k != k or k % 1 == 0 and abs(k) <= MAX_DATE and (k or math.copysign(1, k) > 0) for k in keys.tolist()):
                raise DamagedFile("damaged file: a date is not a whole second or is out of range")
        else:
            keys = _text_list(b)
        for p in h["f"] if h.get("ro") is None else (None,):
            codes = self._list_codes(h, None if p is None else self._piece(p))
            n = len(codes)
            if h["lt"] == "s":
                yield _pick(codes, keys, 1)
                continue
            if n and max(codes.max() if np is not None else max(codes), 0) > len(keys):
                raise DamagedFile("damaged file: a code is not in the value list")
            if np is not None:
                yield _Numbers(np.concatenate(([math.nan], keys))[codes], DATE if h.get("ty") else NUMBER)
            else:
                k0 = [math.nan] + keys.tolist()
                yield _Numbers(array.array("d", [k0[c] for c in codes]), DATE if h.get("ty") else NUMBER)

    # ---- edits
    def _read_patch(self, r):
        b, at = self._frame(r), 0

        def take(n):
            nonlocal at
            if n > len(b) - at:
                raise DamagedFile("damaged file: the edits are cut short")
            at += n
            return b[at - n:at]
        for _ in range(struct.unpack("<I", take(4))[0]):
            col, n = struct.unpack("<II", take(8))
            if col in self._patch or col != ROW_MARK and col >= len(self.names):
                raise DamagedFile("damaged file: the edits name a column that is not there")
            steps, kinds = _u32s(take(4 * n), 0, n).tolist(), take(n)
            if n and max(kinds) > 3:
                raise DamagedFile("damaged file: an edit has an unknown kind")
            nums = iter(_f64s(take(8 * kinds.count(1)), 0, kinds.count(1)).tolist())
            lens = iter(_u32s(take(4 * kinds.count(2)), 0, kinds.count(2)).tolist())
            cells, row = {}, 0
            for i in range(n):
                if i and not steps[i] or row + steps[i] > NONE:
                    raise DamagedFile("damaged file: the edits are out of order")
                row += steps[i]
                k = kinds[i]
                v = None if k == 0 else next(nums) if k == 1 else take(next(lens)) if k == 2 else _OWN
                cells[row] = None if v != v else v
            self._patch[col] = cells
        if at != len(b):
            raise DamagedFile("damaged file: the edits have bytes left over")
        self.edited, marks, stored = True, self._patch.pop(ROW_MARK, {}), self.rows
        if any(v not in (0.0, 1.0) and v is not _OWN for v in marks.values()):
            raise DamagedFile("damaged file: a row mark is neither added nor deleted")
        if marks:
            self._gone = sorted(r for r, v in marks.items() if v == 0 and r < stored)
            self._added = [r for r, v in marks.items() if v == 1 and r >= stored]   # rows come in order
            self._order, self.rows = True, stored - len(self._gone) + len(self._added)

    def _edit(self, i, parts):
        if not self.edited:
            return parts
        cells, out, r0 = self._patch.get(i, {}), [], 0
        h = self._h["cols"][i]                       # in a date column an edited number is a date too
        num = DATE if (h["rc"]["t"] == 1 if "rc" in h else h.get("ty") or any(s[1] == 1 for s in h.get("segs", ()))) else NUMBER
        gone = self._gone if self._order else []
        touched, g = sorted(r for r, v in cells.items() if v is not _OWN), 0
        for r in touched:                            # an edited cell no longer has its old text
            self._own.pop(r, None)
        for p in parts:
            r1 = r0 + p.rows
            a, z = bisect.bisect_left(touched, r0), bisect.bisect_left(touched, r1)
            ga, gz = bisect.bisect_left(gone, r0), bisect.bisect_left(gone, r1)
            if a == z and ga == gz:
                out.append(p)
            else:
                v = list(p.values())
                kinds = None if a == z else {}
                for r in touched[a:z]:
                    v[r - r0] = cells[r]
                    kinds[r - r0] = TEXT if isinstance(cells[r], bytes) else num
                k = [EMPTY if x is None else p.kind for x in v]
                for j, t in (kinds or {}).items():
                    k[j] = EMPTY if v[j] is None else t
                for r in reversed(gone[ga:gz]):
                    del v[r - r0], k[r - r0]
                out.append(_Mixed(v, k))
            r0 = r1
        if self._order and self._added:
            v = [None if (x := cells.get(r)) is _OWN else x for r in self._added]
            out.append(_Mixed(v, [EMPTY if x is None else TEXT if isinstance(x, bytes) else num for x in v]))
        return out

    # ---- what people call
    def column(self, c, text=None):
        """One column as a list: None, float, datetime or str. Text that is not UTF-8 is read as Windows-1252, like browsers do; text="bytes" keeps the stored bytes."""
        out = []
        for p in self._parts(self._index(c)):
            out.extend(_cells(p, text))
        return out

    def written(self, c):
        """One column as texts, the way the original CSV had them: its own kept text, zeros in front or at the end, zeros after a date's seconds. Empty = None."""
        i = self._index(c)
        h, n, out = self._h["cols"][i], self._h["rows"], []
        style = [h["fs"], h["pad"], h["dp"]]
        values, own = self.column(i), self._own
        if own or any(style):                        # style per visible row
            rows = range(n) if not self._order else sorted(set(range(n)) - set(self._gone)) + self._added
            starts = sorted({0} | {r for x in style for r, _ in x})
            at = {s: tuple(max([0] + [d for r, d in x if r <= s][-1:]) for x in style) for s in starts}
        k, now = -1, (0, 0, 0)
        for j, x in enumerate(values):
            if own and rows[j] in own:
                out.append(own[rows[j]])
                continue
            if any(style):
                while k + 1 < len(starts) and rows[j] >= starts[k + 1]:
                    k += 1
                    now = at[starts[k]]
            out.append(x if x is None or type(x) is str else _num(x, now[1], now[2]) if type(x) is float else str(x) + ("." + "0" * now[0] if now[0] else ""))
        return out

    def columns(self, text=None):
        """The whole table: list of (name, values)."""
        return [(n, self.column(i, text)) for i, n in enumerate(self.names)]

    def records(self, text=None):
        """Rows as tuples. An unedited table is read a stretch of rows at a time, so the first rows come soon and big tables fit.
        All checksums are checked at the call; a file that is wrong in another way can raise DamagedFile later."""
        if not self.names:
            return iter(())
        if self.edited:
            return zip(*(v for _, v in self.columns(text)))
        self._sums()
        return itertools.chain.from_iterable(zip(*(_cells(p, text) for p, _ in row)) for _, row in self._stretches())

    def write_csv(self, file):
        """Writes the table as CSV to an open binary file, every cell the way the original had it. Memory and late errors: as in records()."""
        names = b",".join(_quote(n.encode("utf-8", "surrogatepass")) for n in self.names) + b"\n"
        if self.edited:
            cols = [[b"" if x is None else _quote(x.encode()) for x in self.written(i)] for i in range(len(self.names))]
            file.write(names)
            for at in range(0, len(cols[0]) if cols else 0, STRETCH):
                _write_rows(file, [c[at:at + STRETCH] for c in cols])
            return
        self._sums()
        file.write(names)
        for at, row in self._stretches():
            _write_rows(file, [_csv_cells(p, own, h, at) for (p, own), h in zip(row, self._h["cols"])])

    def _flow(self, i):
        """The parts of one column of an unedited table, as (part, own texts), read when they are asked for."""
        h, rows = self._h["cols"][i], 0
        if "rc" in h or h.get("nz") is not None or h.get("tx") is not None:
            parts = self._parts(i)                   # these need the whole column
            own = self._own
            parts.reverse()
            while parts:
                yield parts.pop(), own
            return
        for p in self._stored(h):
            rows += p.rows
            yield p, {}
        if rows != self._h["rows"]:
            raise DamagedFile("damaged file: column %d does not have %d rows" % (i, self._h["rows"]))

    def _stretches(self):
        """(first row, [(part, own texts) of every column]): the whole unedited table, at most STRETCH rows at a time."""
        n = self._h["rows"]
        flows, now, at = [self._flow(i) for i in range(len(self.names))], [(_Texts([]), {}, 0)] * len(self.names), 0
        while at < n and now:
            for i, (p, own, k) in enumerate(now):
                while k == p.rows:
                    p, own = next(flows[i], (None, None))
                    if p is None:
                        raise DamagedFile("damaged file: column %d does not have %d rows" % (i, n))
                    k = 0
                now[i] = p, own, k
            m = min(STRETCH, min(p.rows - k for p, _, k in now))
            yield at, [(p.cut(k, k + m), own) for p, own, k in now]
            now, at = [(p, own, k + m) for p, own, k in now], at + m
        for f in flows:
            for p, _ in f:
                if p.rows:
                    raise DamagedFile("damaged file: a column has too many rows")

    def _sums(self):
        """Checks the size of the table and the checksum of every piece the columns use, before anything is given out."""
        if self._h["rows"] > MAX_ROWS:
            raise ValueError("the table has %d rows, more than the limit of %d (raise lfcp4.MAX_ROWS to read it)" % (self._h["rows"], MAX_ROWS))
        seen, groups = set(), self._h["groups"]
        for h in self._h["cols"]:
            ps = list(h["f"]) + [h[k] for k in ("words", "list") if h.get(k) is not None]
            for r in [groups[p[1]] if p[0] == "g" else p for p in ps] + [h[k] for k in ("nz", "tx") if h.get(k) is not None]:
                if tuple(r) not in seen:
                    seen.add(tuple(r))
                    self._squeezed(r)

    def fingerprint(self, c):
        """The same fingerprint as `lfcp4-read sums` (Go): SHA-256 over kinds, numbers, text lengths and text bytes."""
        hs = [hashlib.sha256() for _ in range(4)]
        for p in self._parts(self._index(c)):
            if isinstance(p, _Numbers) and np is not None:
                full = ~np.isnan(p.nums)
                hs[0].update((full * np.uint8(p.kind)).tobytes())
                hs[1].update(p.nums[full].astype("<f8").tobytes())
                continue
            v = p.values()
            hs[0].update(bytes(p.kinds if isinstance(p, _Mixed) else [EMPTY if x is None else p.kind for x in v]))
            n = [x for x in v if type(x) is float]
            t = [x for x in v if type(x) is bytes]
            hs[1].update(struct.pack("<%dd" % len(n), *n))
            hs[2].update(struct.pack("<%dI" % len(t), *map(len, t)))
            hs[3].update(b"".join(t))
        return hashlib.sha256(b"".join(h.digest() for h in hs)).hexdigest()[:32]

    def close(self):
        self._fh.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()


class _Mixed:                                        # a part with edits in it
    def __init__(self, v, kinds):
        self.v, self.kinds, self.rows = v, kinds, len(v)

    def values(self):
        return self.v


_EPOCH = datetime.datetime(1970, 1, 1)


def _join(parts):
    if np is not None:
        return np.concatenate(parts) if parts else np.zeros(0, "i8")
    return [x for p in parts for x in p]


def _put_back(v, places):
    """Stored cell i belongs in row places[i]."""
    if places is None:
        return v
    if len(v) != len(places):
        raise DamagedFile("damaged file: reordered cells have the wrong number of rows")
    if np is not None and type(v) is not list:
        out = np.empty_like(v)
        out[places] = v
        return out
    out = [None] * len(v)
    for x, r in zip(v, places.tolist() if hasattr(places, "tolist") else places):
        out[r] = x
    return array.array("d", out) if type(v) is array.array else out


def _one_block(b, n):
    """A reordered number segment: one block for all rows, whole bytes per code. (smallest, bytes per code, codes, the code of an empty cell or None)"""
    if not n:
        return 0, 1, np.zeros(0, "u8") if np is not None else [], None
    if len(b) < 16:
        raise DamagedFile("damaged file: a block is cut short")
    low, w, hn, planes, z1, z2 = struct.unpack_from("<qBBBBI", b, 0)
    if w % 8 or not 8 <= w <= 64 or hn > 1 or planes > 1 or z1 or z2 or len(b) != 16 + n * (w // 8):
        raise DamagedFile("damaged file: a block header is wrong")
    W, top = w // 8, (1 << w) - 1
    if np is not None:
        u = np.frombuffer(b, "u1", offset=16)
        u = u.reshape(W, n).T if planes else u.reshape(n, W)
        codes = np.zeros(n, "u8")
        for k in range(W):
            codes |= u[:, k].astype("u8") << np.uint64(8 * k)
    elif planes:
        codes = [int.from_bytes(bytes(b[16 + i::n]), "little") for i in range(n)]
    else:
        codes = [int.from_bytes(b[i:i + W], "little") for i in range(16, len(b), W)]
    return low, W, codes, top if hn else None


def _block_values(b, n, scale, words, back):
    """Values of a reordered number segment in normal order, as _blocks gives them."""
    low, _, codes, none = _one_block(b, n)
    codes, div = _put_back(codes, back), 10.0 ** scale
    if np is not None:
        empty = codes == np.uint64(none) if none is not None else np.zeros(n, "?")
        any_full = not empty.all()
        most, least = (int(codes[~empty].max()), int(codes[~empty].min())) if any_full else (0, 0)
        x = codes.astype("i8") + low if low + most <= 0x7FFFFFFFFFFFFFFF else None      # wraps the right way for codes past 2^63
        out = x if words or x is None else x.astype("f8") / div
        if out is not None:
            out[empty] = -1 if words else math.nan
    else:
        full = [c for c in codes if c != none]
        any_full, most, least = bool(full), max(full, default=0), min(full, default=0)
        out = [(-1 if words else math.nan) if c == none else c + low if words else float(c + low) / div for c in codes]
        out = out if words else array.array("d", out)
    if low + most > 0x7FFFFFFFFFFFFFFF:
        raise DamagedFile("damaged file: a block holds a number that is too large")
    if words and low + least < 0 and any_full:
        raise DamagedFile("damaged file: a code is not in the word list")
    return out


def _run_list(x, r, n):
    """The number that holds for each of the rows r to r+n of a run list."""
    out, k = [], -1
    for i in range(r, r + n):
        while k + 1 < len(x) and x[k + 1][0] <= i:
            k += 1
        out.append(x[k][1] if k >= 0 else 0)
    return out


def _work_out(rc, src, left, n):
    """A number recipe, worked out exactly as a browser does (IEEE doubles, left to right)."""
    d, c, k = rc.get("d"), float(rc.get("c") or 0), rc["k"]
    fs = [float(x[1]) for x in rc["a"]] if k == "sum" else ()
    if np is not None:
        with np.errstate(all="ignore"):
            nan = np.zeros(n, "?")
            for v in src:
                nan |= v != v
            if k == "sum":
                p = np.zeros(n)
                for v, f in zip(src, fs):
                    p += np.where(v == v, v * f, 0)
                if c:
                    p += c
            else:
                p = src[0] * c * src[1] if k == "mul" else src[0] * c / src[1]
                p[~np.isfinite(p)] = 0
            full = left == left
            if (np.floor(left[full]) != left[full]).any() or full.any() and np.abs(left[full]).max() > 2 ** 53:
                raise DamagedFile("damaged file: a recipe's leftover is not a whole number")
            if d is None:
                out = (p.view("i8") + np.where(full, left, 0).astype("i8")).view("f8").copy()
            else:
                out = (np.floor(p * 10.0 ** d + .5) + left) / 10.0 ** d
            out[~full | (left == 0) & (nan if rc.get("e") else False)] = math.nan
        return out
    out = array.array("d")
    for i, x in enumerate(left):
        if x != x or not x and rc.get("e") and any(v[i] != v[i] for v in src):
            out.append(math.nan)
            continue
        if x % 1 or abs(x) > 2 ** 53:
            raise DamagedFile("damaged file: a recipe's leftover is not a whole number")
        if k == "sum":
            p = 0.0
            for v, f in zip(src, fs):
                p += v[i] * f if v[i] == v[i] else 0
            p += c
        else:
            b = src[1][i]
            p = src[0][i] * c * b if k == "mul" else src[0][i] * c / b if b else math.nan
            p = p if math.isfinite(p) else 0.0
        if d is None:
            bits = (struct.unpack("<q", struct.pack("<d", p))[0] + int(x)) & 0xFFFFFFFFFFFFFFFF
            out.append(struct.unpack("<d", struct.pack("<Q", bits))[0])
        else:
            y = p * 10.0 ** d + .5
            out.append(((math.floor(y) if math.isfinite(y) else y) + x) / 10.0 ** d)
    return out


def _planes(b, n):
    """n doubles stored as 8 byte planes."""
    if len(b) != 8 * n:
        raise ValueError
    b = bytes(b)
    return list(struct.unpack("<%dd" % n, b"".join(b[i::n] for i in range(n)))) if n else []


def _dates_ok(v):
    if np is not None:
        return not (np.abs(v) > MAX_DATE).any()
    return not any(abs(x) > MAX_DATE for x in v)


def _date(s):
    """A datetime; the plain number of seconds when only that is exact (an edit can make one: part of a second, or outside the years 1 to 9999)."""
    return _EPOCH + datetime.timedelta(seconds=s) if s % 1 == 0 and -62135596800 <= s < 253402300800 else s


_CP1252 = {b: bytes([b]).decode("cp1252", "ignore") or chr(b) for b in range(128, 256)}


def _text(b):
    try:
        return b.decode("utf-8")
    except UnicodeDecodeError:
        return "".join(_CP1252.get(x) or chr(x) for x in b)


def _pick(codes, words, first=0):
    """words by code; first=0: NaN/None/-1 = empty, first=1: code 0 = empty, codes count from 1"""
    codes = codes.tolist() if hasattr(codes, "tolist") else codes
    if first == 0:
        codes = [c + 1 for c in codes]               # -1 = empty
    if codes and (min(codes) < 0 or max(codes) > len(words)):
        raise DamagedFile("damaged file: a code is not in the word list")
    w = [None] + words
    return _Texts([w[c] for c in codes])


def _text_list(b):
    if len(b) < 4 or (n := struct.unpack_from("<I", b)[0]) > (len(b) - 4) // 4:
        raise DamagedFile("damaged file: a word list is cut short")
    out, at = _cut(b, _u32s(b, 4, n), 4 + 4 * n)
    if at != len(b):
        raise DamagedFile("damaged file: a word list has the wrong size")
    return out


def _text_segment(b, n):
    if n > len(b) // 4:
        raise DamagedFile("damaged file: a text segment is too short for its rows")
    out, at = _cut(b, _u32s(b, 0, n), 4 * n)
    if not 0 <= len(b) - at <= 3:
        raise DamagedFile("damaged file: a text segment has the wrong size")
    return out


def _cut(b, lens, at):
    b, out = bytes(b), []
    for n in lens.tolist():
        if n == NONE:
            out.append(None)
        else:
            out.append(b[at:at + n])
            at += n
    if at > len(b):
        raise DamagedFile("damaged file: a text ends past its piece")
    return out, at


def _blocks(b, rows, scale, codes):
    """1,024-row blocks of whole numbers. codes=True: whole numbers with -1 for empty; otherwise f64 with NaN for empty."""
    if (rows + 1023) // 1024 > len(b) // 16:
        raise DamagedFile("damaged file: a block segment is too short for its rows")
    if np is not None:
        out = np.empty(rows, "i8" if codes else "f8")
        b = bytes(b)
        pad = b + bytes(8)
        at64 = np.ndarray((len(b) + 1,), "<u8", pad, strides=(1,))      # 8 bytes starting at any byte
    else:
        out = array.array("q" if codes else "d")
    div, at = 10.0 ** scale, 0
    for r in range(0, rows, 1024):
        m = min(1024, rows - r)
        if len(b) - at < 16:
            raise DamagedFile("damaged file: a block is cut short")
        low, w, hn, z1, z2 = struct.unpack_from("<qBBHI", b, at)
        size = (m * w + 31) // 32 * 4
        if w > 64 or hn > 1 or z1 or z2:
            raise DamagedFile("damaged file: a block header is wrong")
        at += 16
        if len(b) - at < size:
            raise DamagedFile("damaged file: a block is cut short")
        if np is not None and w <= 57:
            if w == 0:
                v, top = np.zeros(m, "i8"), 0
            else:
                bit = np.arange(m, dtype="i8") * w
                v = ((at64[at + (bit >> 3)] >> (bit & 7).astype("u8")) & np.uint64((1 << w) - 1)).astype("i8")
                top = int(v.max())
        else:
            big, mask = int.from_bytes(b[at:at + size], "little"), (1 << w) - 1
            if w:                                    # cut the block into 32-value steps so the shifts stay short
                v, step = [], 32 * w
                for k in range(0, m, 32):
                    x = int.from_bytes(b[at + k * w // 8:at + min(size, (k + 32) * w // 8)], "little")
                    v.extend([(x >> (i * w)) & mask for i in range(min(32, m - k))])
            else:
                v = [0] * m
            top = max(v)
        at += size
        if low + top - hn > 0x7FFFFFFFFFFFFFFF:
            raise DamagedFile("damaged file: a block holds a number that is too large")
        if codes and low < 0:                        # the smallest filled code must not be negative; the block's minimum alone may be
            least = min(v) if type(v) is list else int(v.min())
            if low + least < 0 and not (hn and least == top):
                raise DamagedFile("damaged file: a code is not in the word list")
        if type(v) is list:
            if codes:
                v = [-1 if hn and x == top else x + low for x in v]
            else:
                v = [math.nan if hn and x == top else (x + low) / div if scale == 0 else float(x + low) / div for x in v]
            if np is not None:
                out[r:r + m] = v
            else:
                out.extend(v)
            continue
        x = v + low
        if not codes:
            x = x.astype("f8") if scale == 0 else x.astype("f8") / div
        if hn:
            x[v == top] = -1 if codes else math.nan
        out[r:r + m] = x
    if at != len(b):
        raise DamagedFile("damaged file: a block segment has the wrong size")
    return out


def open(file):
    """Open a file by name, or any object with read() and seek()."""
    fh = file if hasattr(file, "read") else builtins.open(file, "rb")
    try:
        return Table(fh, fh.seek(0, os.SEEK_END))
    except BaseException:
        if fh is not file:
            fh.close()
        raise


# ---- command line
def _num(v, pad=0, dp=0):
    a = abs(v)
    if a == math.inf:
        s = "Infinity"
    else:                                            # shortest form, written as JavaScript does
        m, _, e = repr(a).partition("e")
        m = m[:-2] if m.endswith(".0") else m
        whole, _, frac = m.partition(".")
        if a and (a < 1e-6 or a >= 1e21):
            if not e:
                d = (whole + frac).lstrip("0")
                e, m = -(len(frac) - len(d) + 1), d[0] + ("." + d[1:] if d[1:] else "")
            s = "%se%+d" % (m, int(e))
        elif e:
            e = int(e)
            s = whole + frac.ljust(e, "0") if e > 0 else "0." + "0" * (-e - 1) + whole + frac
            if e > 0 and len(frac) > e:
                s = whole + frac[:e] + "." + frac[e:]
        else:
            s = m
        if dp and "e" not in s:                      # at least dp decimals
            whole, _, frac = s.partition(".")
            s = whole + "." + frac.ljust(dp, "0")
    return ("-" if math.copysign(1, v) < 0 else "") + s.rjust(pad, "0")


def _cells(p, text=None):
    """The cells of a part as people get them: None, float, datetime or str (bytes when text is "bytes")."""
    v, kinds = p.values(), p.kinds if isinstance(p, _Mixed) else None
    if kinds is None and (p.kind == NUMBER or p.kind == TEXT and text == "bytes"):
        return v
    if kinds is None and p.kind == TEXT:
        seen = {x: _text(x) for x in set(v) if x is not None}
        seen[None] = None
        return [seen[x] for x in v]
    return [None if x is None else _date(x) if k == DATE else _text(x) if k == TEXT and text != "bytes" else x for x, k in zip(v, kinds or (DATE,) * len(v))]


def _csv_cells(p, own, h, at):
    """The cells of a part that starts in row `at`, as CSV bytes, written the way the original had them."""
    if p.kind == TEXT:
        try:                                         # all plain: as they are
            if b"" not in p.items:
                all_ = b" ".join([x for x in p.items if x is not None])
                all_.decode("utf-8")
                if not any(c in all_ for c in b',"\r\n'):
                    return [x or b"" for x in p.items]
        except UnicodeDecodeError:
            pass
        seen = {x: _quote(_text(x).encode()) for x in set(p.items) if x is not None}
        seen[None] = b""
        return [seen[x] for x in p.items]
    style, end, out = ("fs",) if p.kind == DATE else ("pad", "dp"), at + p.rows, []
    cuts = sorted({at, end} | {r for k in style for r, _ in h[k] if at < r < end})
    for a, b in zip(cuts, cuts[1:]):                 # rows written in one style
        now = [([0] + [d for r, d in h[k] if r <= a])[-1] for k in style]
        nums = p.nums[a - at:b - at]
        if np is not None:                           # every different value once
            bits, back = np.unique(np.ascontiguousarray(nums).view("i8"), return_inverse=True)
            if len(bits) * 2 < len(nums):
                out.extend(np.array(_number_texts(bits.view("f8"), p.kind, now), "O")[back].tolist())
                continue
        out.extend(_number_texts(nums, p.kind, now))
    if own:
        for r in own.keys() & range(at, end) if len(own) < p.rows else [r for r in range(at, end) if r in own]:
            out[r - at] = _quote(own[r].encode())
    return out


def _number_texts(nums, kind, now):
    if kind == DATE:
        tail = b"." + b"0" * now[0] if now[0] else b""
        return [b"" if x != x else str(d).encode() + tail if type(d := _date(x)) is not float else _num(x).encode() for x in nums.tolist()]
    pad, dp = now
    if np is not None and not pad and not dp and len(nums):
        with np.errstate(invalid="ignore"):
            whole = nums.astype("i8")
        if (whole == nums).all() and abs(whole).max() < 10 ** 15 and not (np.signbit(nums) & (nums == 0)).any():
            return [b"%d" % x for x in whole.tolist()]
    return [b"" if x != x else _num(x, pad, dp).encode() for x in nums.tolist()]


def _write_rows(file, cols):
    file.write(b"\n".join(map(b",".join, zip(*cols))) + b"\n")


def _quote(b):
    return b'"' + b.replace(b'"', b'""') + b'"' if not b or any(c in b for c in b',"\r\n') else b


def main(argv):
    if len(argv) != 3 or argv[1] not in ("info", "csv", "sums"):
        print(__doc__.split("\n\n")[1], file=sys.stderr)
        return 2
    try:
        with open(argv[2]) as t:
            if argv[1] == "info":
                print("%d rows, %d columns%s" % (t.rows, len(t.names), ", edits applied" if t.edited else ""))
                for i, n in enumerate(t.names):
                    print("%d\t%s" % (i, n))
            elif argv[1] == "sums":
                for i in range(len(t.names)):
                    print("%d\t%s" % (i, t.fingerprint(i)))
            else:
                t.write_csv(sys.stdout.buffer)
    except (ValueError, OSError) as e:
        print("lfcp4:", e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
