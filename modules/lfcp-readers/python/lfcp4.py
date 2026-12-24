"""Read LFCP format 4 files ("F4D1"). Written from LAYOUT-format4.md.
Copyright (c) 2026 LFC Foundry. MIT License. Version 0.1.0 (API 0)

Preview: format 4 is not final yet, so a later version may be needed for the files of the finished format.

    import lfcp4
    t = lfcp4.open("table.f4d")          # reads the header only
    t.rows, t.names
    t.column("price")                    # list: None, float, str or datetime.datetime per row
    for row in t.records(): ...          # tuples, one per row

    python lfcp4.py info|csv|sums FILE

Needs `zstandard` (pip install zstandard) or Python 3.14's compression.zstd. numpy is optional and makes it much faster.
A damaged file raises lfcp4.DamagedFile; a file made for a newer reader raises lfcp4.NewerFile. Both are ValueError.
"""
import array, bisect, builtins, datetime, hashlib, json, math, os, re, struct, sys, zlib

try:
    import numpy as np
except ImportError:
    np = None

__all__ = ["open", "Table", "DamagedFile", "NewerFile"]
EMPTY, NUMBER, DATE, TEXT = 0, 1, 2, 3
NONE = 0xFFFFFFFF
ROW_MARK = 65535
MAX_FRAME = 1 << 30          # a bigger single piece is refused
MAX_ROWS = 250_000_000       # a tiny file can claim billions of empty rows; raise lfcp4.MAX_ROWS to read more
MAX_DATE = 8_640_000_000_000  # seconds, either way: the range of a date in the layout page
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


def _whole(*v):
    return all(type(x) is int and x >= 0 for x in v)


# ---- parts of a column. Each has rows, and values() -> list of None / float / bytes; dates are float seconds with .kind DATE
class _Numbers:
    def __init__(self, nums, kind=NUMBER):          # NaN = empty
        self.nums, self.kind, self.rows = nums, kind, len(nums)

    def values(self):
        return [None if v != v else v for v in self.nums.tolist()]


class _Texts:
    kind = TEXT

    def __init__(self, items):                      # list of bytes or None
        self.items, self.rows = items, len(items)

    def values(self):
        return self.items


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
            h = json.loads(j.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as e:
            raise DamagedFile("damaged file: the header is not readable (%s)" % type(e).__name__) from None
        self._base, self._size = 12 + hz, size - 12 - hz
        self._check(h)
        self._h, self.rows, self.edited = h, h["rows"], False
        self.names = [c["n"] for c in h["cols"]]
        self._patch, self._order = {}, None
        if h.get("ed") and h["ed"].get("patch") is not None:
            self._read_patch(h["ed"]["patch"])

    # ---- file and frames
    def _read(self, at, n):
        self._fh.seek(at)
        b = self._fh.read(n)
        if len(b) != n:
            raise DamagedFile("damaged file: the file is cut off")
        return b

    def _frame(self, r):
        at, z, raw = r[:3]
        if at + z > self._size:
            raise DamagedFile("damaged file: the file is cut off (a piece ends past the end of the file)")
        if raw > z * 32768 or raw > MAX_FRAME:
            raise DamagedFile("damaged file: a piece claims an impossible size (%d bytes from %d)" % (raw, z))
        b = self._read(self._base + at, z)
        if len(r) == 4 and zlib.crc32(b) != r[3]:
            raise DamagedFile("damaged file: a piece does not match its checksum")
        try:
            ok = b[:4] == b"\x28\xb5\x2f\xfd" and _content_size(b) == raw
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
        if type(h) is not dict or type(h.get("f4")) is not int:
            no("the header is not a format 4 header")
        if h["f4"] != 1:
            raise NewerFile("this file needs a newer reader (f4 = %d)" % h["f4"])
        need = h.get("need") or []
        if type(need) is not list:
            no("the list of needed features is not a list")
        for n in need:
            if n != "ed":
                raise NewerFile("this file needs a newer reader (%s)" % (n,))
        for c in h.get("cols") if type(h.get("cols")) is list else ():
            if type(c) is dict and c.get("t") not in ("packed", "list"):
                raise NewerFile("this file needs a newer reader (column kind %r)" % (c.get("t"),))
        rows, cols, groups = h.get("rows"), h.get("cols"), h.get("groups") or []
        if not _whole(rows) or rows > NONE or type(cols) is not list or type(groups) is not list or rows and not cols:
            no("rows or columns are missing")
        h["groups"] = groups
        for g in groups:
            ref(g)
        for i, c in enumerate(cols):
            if type(c) is not dict or type(c.get("n")) is not str or type(c.get("f")) is not list:
                no("column %d is not described" % i)
            raw = 0
            for p in c["f"]:
                n = piece(p, i)
                raw += n
            for k in ("nz", "tx"):
                if c.get(k) is not None:
                    ref(c[k])
            for k in ("fs", "pad", "dp"):
                x = c[k] = [[0, c[k]]] if type(c.get(k)) is int else c.get(k) or []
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
                if c.get("words") is not None:
                    piece(c["words"], i)
            else:
                if type(c.get("W")) is not int or not 1 <= c["W"] <= 4 or c.get("lt") not in ("n", "s"):
                    no("column %d has a broken value list entry" % i)
                if c.get("ty") is not None and (type(c["ty"]) is not int or c["ty"] != 1 or c["lt"] != "n"):
                    raise NewerFile("this file needs a newer reader (value list type %r)" % (c["ty"],))
                piece(c.get("list"), i)
                if raw != rows * c["W"]:
                    no("column %d does not have %d rows" % (i, rows))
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

    def _parts(self, i):
        h = self._h["cols"][i]
        if self._h["rows"] > MAX_ROWS:
            raise ValueError("the table has %d rows, more than the limit of %d (raise lfcp4.MAX_ROWS to read it)" % (self._h["rows"], MAX_ROWS))
        parts = list(self._list_parts(h) if h["t"] == "list" else self._packed_parts(h))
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

    def _packed_parts(self, h):
        words = _text_list(self._piece(h["words"])) if h.get("words") is not None else []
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
                if pk == 2:
                    if size != 8 * rows:
                        raise DamagedFile("damaged file: a number segment has the wrong size")
                    yield _Numbers(_f64s(data, 0, rows))
                elif pk == 3:
                    yield _Texts(_text_segment(data, rows))
                elif ty == 3:
                    yield _pick(_blocks(data, rows, 0, True), words)
                else:
                    v = _blocks(data, rows, scale, False)
                    if ty == 1 and not _dates_ok(v):
                        raise DamagedFile("damaged file: a date is out of range")
                    yield _Numbers(v, DATE if ty == 1 else NUMBER)
            if h.get("fk") is not None and si - first != h["fk"][fi]:
                raise DamagedFile("damaged file: a frame does not hold the number of segments the header says")
        if si != len(segs):
            raise DamagedFile("damaged file: segments are missing")

    def _list_parts(self, h):
        b, W = self._piece(h["list"]), h["W"]
        if h["lt"] == "n":
            if len(b) % 8:
                raise DamagedFile("damaged file: a number list has the wrong size")
            keys = _f64s(b, 0, len(b) // 8)
            if h.get("ty") and not all(k % 1 == 0 and abs(k) <= MAX_DATE and (k or math.copysign(1, k) > 0) for k in keys.tolist()):
                raise DamagedFile("damaged file: a date is not a whole second or is out of range")
        else:
            keys = _text_list(b)
        for p in h["f"]:
            b = self._piece(p)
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
        num = DATE if h.get("ty") or any(s[1] == 1 for s in h.get("segs", ())) else NUMBER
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
            v = p.values()
            kinds = p.kinds if isinstance(p, _Mixed) else None
            if kinds is None and p.kind == NUMBER or kinds is None and p.kind == TEXT and text == "bytes":
                out.extend(v)
            elif kinds is None and p.kind == TEXT:
                seen = {}
                for x in v:
                    if x is not None and x not in seen:
                        seen[x] = _text(x)
                out.extend([None if x is None else seen[x] for x in v])
            else:
                for x, k in zip(v, kinds or (DATE,) * len(v)):
                    out.append(None if x is None else _date(x) if k == DATE else _text(x) if k == TEXT and text != "bytes" else x)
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
        """Rows as tuples."""
        return zip(*(v for _, v in self.columns(text))) if self.names else iter(())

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
        if type(v) is list:
            if codes:
                v = [-1 if hn and x == top else x + low for x in v]
                if min(v) < -1 or low < 0:
                    raise DamagedFile("damaged file: a code is not in the word list")
            else:
                v = [math.nan if hn and x == top else (x + low) / div if scale == 0 else float(x + low) / div for x in v]
            if np is not None:
                out[r:r + m] = v
            else:
                out.extend(v)
            continue
        x = v + low
        if codes:
            if low < 0:
                raise DamagedFile("damaged file: a code is not in the word list")
        else:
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
                w = sys.stdout.buffer
                cols = [[b"" if x is None else _quote(x.encode()) for x in t.written(i)] for i in range(len(t.names))]
                w.write(b",".join(_quote(n.encode("utf-8", "surrogatepass")) for n in t.names) + b"\n")
                for row in zip(*cols):
                    w.write(b",".join(row) + b"\n")
    except (ValueError, OSError) as e:
        print("lfcp4:", e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
