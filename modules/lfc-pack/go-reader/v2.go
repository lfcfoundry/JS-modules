// Copyright (c) 2026 LFC Foundry. MIT License.
// Format 2 tables (lfc-pack 1.0.0 and later): a port of the reader side of src/v2/core.js and src/v2/stream.js.
// A format 2 file starts with "LFCP" and a head of column facts, and ends with a 24-byte tail whose last 4 bytes are
// "LFC1" and whose major is 2. A column comes back as numbers (NaN for an empty cell) or text (nil for empty).
package main

import (
	"bytes"
	"compress/flate"
	"encoding/binary"
	"encoding/json"
	"hash/adler32"
	"hash/crc32"
	"io"
	"math"
	"math/bits"
	"runtime"
	"strings"
	"time"
)

const (
	v2Page  = 65536
	v2Group = 0x50474c32
	eF64    = 1
	eIDelta = 4
	eMC     = 7
	eDict   = 8
	eText   = 12
	eDate   = 14 // date-time text (format 2.2): params [form, inner number encoding, inner params...]
)

var v2TypeNames = map[int]string{1: "whole", 2: "decimal", 3: "double", 4: "date-time text", 6: "text", 7: "label"}

// IsTableFile: true for a format 2 file (a table or a stream).
func IsTableFile(b []byte) bool {
	n := len(b)
	m := binary.LittleEndian.Uint16(b[n-8:])
	return n >= 24 && string(b[n-4:]) == "LFC1" && (m == 2 || m == 3) // 2.0: format 3 too
}

// V2Col is one column: Num (NaN = empty) for numbers, Text (nil = empty) for text.
type V2Col struct {
	Name   string
	IsText bool
	Num    []float64
	Text   []*string
}

type V2HeadCol struct {
	Name, TypeName, Sorted, Format                  string
	Type, Param, Nulls, Distinct, Longest, Encoding int
	Min, Max                                        float64
	HasMinMax                                       bool
}

type V2Head struct {
	Mode      string
	Final     bool
	Rows      int
	Cols      []V2HeadCol
	App       any
	HeadBytes int
	parts     []v2Part
	major     int
}

type v2Part struct {
	name               string
	kind, off, ln, raw int
}

type rd2 struct {
	b []byte
	p int
}

func (r *rd2) vu() int {
	x, m := 0, 1
	for k := 0; ; k++ {
		if r.p >= len(r.b) || k > 9 {
			fail("LFCP: damaged file (cut off)")
		}
		c := r.b[r.p]
		r.p++
		x += int(c&127) * m
		m *= 128
		if c&128 == 0 {
			return x
		}
	}
}
func (r *rd2) take(n int) []byte {
	if n < 0 || r.p+n > len(r.b) {
		fail("LFCP: damaged file (cut off)")
	}
	s := r.b[r.p : r.p+n]
	r.p += n
	return s
}
func (r *rd2) str() string { return strings.ToValidUTF8(string(r.take(r.vu())), "\xef\xbf\xbd") }

func uvarints(b []byte, n int) []int {
	r := &rd2{b: b}
	out := make([]int, n)
	for i := range out {
		out[i] = r.vu()
	}
	return out
}

func catchV2(err *error) {
	if r := recover(); r != nil {
		if e, ok := r.(readErr); ok {
			*err = e
			return
		}
		if re, ok := r.(runtime.Error); ok {
			*err = readErr("damaged file: " + re.Error())
			return
		}
		panic(r)
	}
}

// ---- memory-compression containers (the number pages)
func lz4dec(src []byte, n int) []byte {
	dst := make([]byte, n)
	ip, op, se := 0, 0, len(src)
	for ip < se {
		tok := int(src[ip])
		ip++
		lit := tok >> 4
		if lit == 15 {
			for {
				e := int(src[ip])
				ip++
				lit += e
				if e != 255 {
					break
				}
			}
		}
		if lit > 0 {
			if ip+lit > se || op+lit > n {
				fail("LZ4 literal runs past its buffer")
			}
			copy(dst[op:], src[ip:ip+lit])
			ip += lit
			op += lit
		}
		if ip >= se {
			break
		}
		off := int(src[ip]) | int(src[ip+1])<<8
		ip += 2
		ml := tok & 15
		if ml == 15 {
			for {
				e := int(src[ip])
				ip++
				ml += e
				if e != 255 {
					break
				}
			}
		}
		ml += 4
		s := op - off
		if off == 0 || s < 0 || op+ml > n {
			fail("LZ4 data is damaged")
		}
		for k := 0; k < ml; k++ {
			dst[op+k] = dst[s+k]
		}
		op += ml
	}
	if op != n {
		fail("LZ4 data decodes to %d bytes, expected %d", op, n)
	}
	return dst
}

func mcUnpack(b []byte) []byte {
	if len(b) < 8 || b[0] != 'M' || b[1] != 'C' || b[2] != 1 {
		fail("not a memory-compression container")
	}
	engine, flags := b[3], b[5]
	if engine != 1 && engine != 2 {
		fail("memory-compression: unknown coder")
	}
	r := &rd2{b: b, p: 6}
	n, chunk := r.vu(), r.vu()
	w := 0
	var mask []byte
	if flags&1 != 0 {
		w = int(r.take(1)[0])
		mask = r.take((w + 7) >> 3)
		if w == 0 || chunk%w != 0 {
			fail("memory-compression: damaged header")
		}
	}
	if n > (len(b)+64)*1100 || (n > 0 && chunk < 1) {
		fail("memory-compression: damaged header")
	}
	out := make([]byte, 0, n)
	for off := 0; off < n; {
		clen := min(chunk, n-off)
		mode := r.take(1)[0]
		d := r.take(r.vu())
		var x []byte
		switch mode {
		case 0:
			if len(d) != clen {
				fail("memory-compression: damaged chunk")
			}
			x = d
		case 1:
			if engine == 1 {
				x = lz4dec(d, clen)
			} else {
				y, err := io.ReadAll(io.LimitReader(flate.NewReader(bytes.NewReader(d)), int64(clen)+1))
				if err != nil || len(y) != clen {
					fail("memory-compression: damaged chunk")
				}
				x = y
			}
			if w > 0 {
				N := clen / w
				for p := 0; p < w; p++ {
					if mask[p>>3]>>(p&7)&1 != 0 {
						a := p * N
						for i := a + 1; i < a+N; i++ {
							x[i] += x[i-1]
						}
					}
				}
				y := make([]byte, clen)
				for p := 0; p < w; p++ {
					for i := 0; i < N; i++ {
						y[i*w+p] = x[p*N+i]
					}
				}
				copy(y[N*w:], x[N*w:])
				x = y
			}
		default:
			fail("memory-compression: damaged chunk")
		}
		out = append(out, x...)
		off += clen
	}
	return out
}

func f64s(b []byte, n int) []float64 {
	if len(b) < n*8 {
		fail("number page cut off")
	}
	out := make([]float64, n)
	for i := range out {
		out[i] = math.Float64frombits(binary.LittleEndian.Uint64(b[i*8:]))
	}
	return out
}

// mjNumbers: the Float64Array in a memory-compression pack() result ("MC", or "MJ" holding one typed array)
func mjNumbers(b []byte) []float64 {
	if len(b) >= 2 && b[0] == 'M' && b[1] == 'C' {
		raw := mcUnpack(b)
		return f64s(raw, len(raw)/8)
	}
	if len(b) < 6 || b[0] != 'M' || b[1] != 'J' || b[2] < 1 || b[2] > 5 {
		fail("not a memory-compression number page")
	}
	flags, end := b[3], len(b)
	if flags&1 != 0 {
		fail("memory-compression: shared references are not used in number pages")
	}
	if flags&4 != 0 {
		end -= 4
		if crc32.ChecksumIEEE(b[:end]) != binary.LittleEndian.Uint32(b[end:]) {
			fail("memory-compression: checksum does not match")
		}
	}
	r := &rd2{b: b[:end], p: 4}
	clen, slen := r.vu(), r.vu()
	ctl := r.take(slen)
	if flags&2 != 0 {
		ctl = mcUnpack(ctl)
	}
	if len(ctl) != clen || clen < 1 {
		fail("memory-compression: damaged control bytes")
	}
	c := &rd2{b: ctl, p: 1}
	bl := &rd2{b: b[r.p:end]}
	switch ctl[0] {
	case 14: // T_TYPED: kind, count, then a blob (0/2 raw, 1 packed)
		kind := c.take(1)[0]
		n := c.vu()
		if kind != 8 {
			fail("memory-compression: not a Float64Array")
		}
		switch bl.take(1)[0] {
		case 0, 2:
			return f64s(bl.take(n*8), n)
		case 1:
			v := f64s(mcUnpack(bl.take(bl.vu())), n)
			return v
		}
		fail("memory-compression: bad blob")
	case 20: // T_TYPEDA: the number picker's column
		z := c.take(1)[0]
		n, tm := c.vu(), c.vu()
		u := bl.take(tm)
		if z != 0 {
			u = mcUnpack(u)
		}
		m := &rd2{b: u}
		m.vu()
		if uint64(m.vu()) != v3Mark {
			return pkColumn(u, n) // memory-compression 2.x blocks (columns of mostly non-decimal numbers), since 1.2.0
		}
		return v3column(u, n)
	}
	fail("memory-compression: unexpected value tag %d in a number page", ctl[0])
	return nil
}

// ---- XXH64 (stream page checks use its low 32 bits)
const (
	xp1 uint64 = 11400714785074694791
	xp2 uint64 = 14029467366897019727
	xp3 uint64 = 1609587929392839161
	xp4 uint64 = 9650029242287828579
	xp5 uint64 = 2870177450012600261
)

func xround(acc, in uint64) uint64 { return bits.RotateLeft64(acc+in*xp2, 31) * xp1 }

func xxh64(b []byte) uint64 {
	n, p := len(b), 0
	var h uint64
	if n >= 32 {
		p1, p2 := xp1, xp2
		v1, v2, v3, v4 := p1+p2, p2, uint64(0), -p1
		for ; p+32 <= n; p += 32 {
			v1 = xround(v1, binary.LittleEndian.Uint64(b[p:]))
			v2 = xround(v2, binary.LittleEndian.Uint64(b[p+8:]))
			v3 = xround(v3, binary.LittleEndian.Uint64(b[p+16:]))
			v4 = xround(v4, binary.LittleEndian.Uint64(b[p+24:]))
		}
		h = bits.RotateLeft64(v1, 1) + bits.RotateLeft64(v2, 7) + bits.RotateLeft64(v3, 12) + bits.RotateLeft64(v4, 18)
		for _, v := range []uint64{v1, v2, v3, v4} {
			h ^= xround(0, v)
			h = h*xp1 + xp4
		}
	} else {
		h = xp5
	}
	h += uint64(n)
	for ; p+8 <= n; p += 8 {
		h ^= xround(0, binary.LittleEndian.Uint64(b[p:]))
		h = bits.RotateLeft64(h, 27)*xp1 + xp4
	}
	if p+4 <= n {
		h ^= uint64(binary.LittleEndian.Uint32(b[p:])) * xp1
		h = bits.RotateLeft64(h, 23)*xp2 + xp3
		p += 4
	}
	for ; p < n; p++ {
		h ^= uint64(b[p]) * xp5
		h = bits.RotateLeft64(h, 11) * xp1
	}
	h ^= h >> 33
	h *= xp2
	h ^= h >> 29
	h *= xp3
	h ^= h >> 32
	return h
}

// ---- the start head
func v2HeadBody(b []byte) *V2Head {
	r := &rd2{b: b}
	v := r.vu()
	h := &V2Head{Rows: r.vu()}
	nc := r.vu()
	if v >= 2 {
		np := r.vu()
		for i := 0; i < np; i++ {
			h.parts = append(h.parts, v2Part{name: r.str(), kind: r.vu(), off: r.vu(), ln: r.vu(), raw: r.vu()})
		}
	}
	for i := 0; i < nc; i++ {
		c := V2HeadCol{Name: r.str(), Type: r.vu(), Param: r.vu()}
		r.vu() // flags
		so := r.vu()
		if so < 3 {
			c.Sorted = []string{"", "ascending", "descending"}[so]
		}
		c.Nulls, c.Distinct, c.Longest = r.vu(), r.vu(), r.vu()
		r.vu()
		r.vu()
		c.Encoding = r.vu()
		if c.Type >= 1 && c.Type <= 3 {
			mm := r.take(16)
			c.Min, c.Max, c.HasMinMax = math.Float64frombits(binary.LittleEndian.Uint64(mm)), math.Float64frombits(binary.LittleEndian.Uint64(mm[8:])), true
		}
		if fl := r.vu(); fl > 0 {
			c.Format = string(r.take(fl))
		}
		tc := r.vu()
		for j := 0; j < tc; j++ {
			r.vu()
			r.vu()
		}
		c.TypeName = v2TypeNames[c.Type]
		if c.TypeName == "" {
			c.TypeName = "unknown"
		}
		h.Cols = append(h.Cols, c)
	}
	if al := r.vu(); al > 0 {
		app, err := parseJSON(r.take(al))
		if err != nil {
			fail("LFCP: damaged app state")
		}
		h.App = app
	}
	return h
}

// TableHead reads the column facts at the start of a format 2 file (works on the first bytes of a stream).
func TableHead(b []byte) (h *V2Head, err error) {
	defer catchV2(&err)
	return tableHead(b), nil
}

func tableHead(b []byte) *V2Head {
	if len(b) < 24 || string(b[:4]) != "LFCP" {
		fail("LFCP: no format 2 head at the start")
	}
	major, flags := binary.LittleEndian.Uint16(b[4:]), binary.LittleEndian.Uint16(b[6:])
	hl, crc, area := int(binary.LittleEndian.Uint32(b[8:])), binary.LittleEndian.Uint32(b[12:]), int(binary.LittleEndian.Uint32(b[16:]))
	if major == 2 {
		fail("LFCP: this is a format 2 file; %s", retired)
	}
	if major != 3 {
		fail("LFCP: unsupported format major %d", major)
	}
	if hl < 0 || len(b) < 24+hl {
		fail("LFCP: head cut off")
	}
	body := b[24 : 24+hl]
	if crc32.ChecksumIEEE(body) != crc {
		fail("LFCP: head check failed (damaged file)")
	}
	h := v2HeadBody(body)
	h.Mode, h.HeadBytes, h.major = "static", 24+area, int(major)
	if flags&1 != 0 {
		h.Mode, h.Final = "stream", flags&4 != 0
	}
	return h
}

// ---- static tables
type v2Enc struct {
	kind, enc int
	params    []int
	refs      [][4]int // offset, stored length, raw length, (format 3) CRC-32 + 1 of the stored bytes (0: none)
	ps        [][]byte // (2.0) stream pages: pieces already cut out
}

type v2ColIdx struct {
	name                              string
	link, src, src2, kA, ne, kind, np int
	missing                           []int // format 3: features this reader does not have (the column is skipped)
	nat                               bool  // (2.0) feature 22: a one-source link numbered by its root word list's codes
	e, t, ei, ev, pp, pv, pl          *v2Enc
	srcs                              []int // row templates (link 3): source columns
	P                                 int   // row templates: pattern count
	pat, cd                           *v2Enc
}

type v2File struct {
	b     []byte
	rows  int
	cols  []v2ColIdx
	parts []v2Part
	memo  map[int]*V2Col
	busy  map[int]bool
	// format 3 (lfc-pack 2.0)
	major   int
	skipped []string
	rmap    *v2RowMap // (2.0) rows inserted or deleted while packed
}

// v2RowMap: the rows as read (runs of stored row numbers) and the added rows (a small table of their own), tail flag 8.
type v2RowMap struct {
	base, n int
	ord, xt [4]int
}

// retired: the plain sentence for a format 2 file (format 2 is retired in 2.0).
const retired = "format 2 is retired: this reader opens format 3 only. lfc-pack 1.8.9 is the last version that opens a format 2 file; open it there and save it again to make a format 3 file"

// v3Features: the format 3 core features (2.0) this reader has; a column needing any other is skipped and named.
var v3Features = map[int]bool{25: true, 24: true, 23: true, 22: true, 1: true, 4: true, 7: true, 8: true, 10: true, 11: true, 12: true, 13: true, 14: true, 15: true, 16: true, 20: true, 21: true} // 15 JSON row shapes (a text column here), 16 UUID text, 21 row order

func v2Open(b []byte) *v2File {
	n := len(b)
	if !IsTableFile(b) {
		fail("LFCP: not a format 2 file")
	}
	ilen, iraw, crc, tfl := int(binary.LittleEndian.Uint32(b[n-24:])), int(binary.LittleEndian.Uint32(b[n-20:])), binary.LittleEndian.Uint32(b[n-16:]), binary.LittleEndian.Uint32(b[n-12:])
	if tfl&1 != 0 {
		fail("LFCP: this is a stream file")
	}
	major := int(binary.LittleEndian.Uint16(b[n-8:]))
	if major == 2 {
		fail("LFCP: this is a format 2 file; %s", retired)
	}
	if major != 3 {
		fail("LFCP: unsupported format major %d", major)
	}
	if ilen > n-24 {
		fail("LFCP: damaged file (index out of range)")
	}
	ib := b[n-24-ilen : n-24]
	if crc32.ChecksumIEEE(ib) != crc {
		fail("LFCP: index check failed (damaged file)")
	}
	if iraw > 0 {
		ib = unzstd(ib)
		if len(ib) != iraw {
			fail("LFCP: damaged index")
		}
	}
	r := &rd2{b: ib}
	enc := func() *v2Enc {
		e := &v2Enc{kind: r.vu(), enc: r.vu()}
		np := r.vu()
		for i := 0; i < np; i++ {
			e.params = append(e.params, r.vu())
		}
		nr := r.vu()
		for i := 0; i < nr; i++ {
			rf := [4]int{r.vu(), r.vu(), r.vu(), 0}
			if major == 3 {
				rf[3] = r.vu()
			}
			if rf[0]+rf[1] > n {
				fail("LFCP: damaged file (piece out of range)")
			}
			e.refs = append(e.refs, rf)
		}
		return e
	}
	f := &v2File{b: b, rows: r.vu(), memo: map[int]*V2Col{}, busy: map[int]bool{}, major: major}
	nc := r.vu()
	if major == 3 {
		r.vu() // oldest reader the file was written for
		r.vu()
	}
	for i := 0; i < nc; i++ {
		name, endAt, nat := r.str(), -1, false
		if major == 3 { // format 3: the features this column needs, then its entry length
			nf := r.vu()
			var miss []int
			for j := 0; j < nf; j++ {
				x := r.vu()
				if !v3Features[x] {
					miss = append(miss, x)
				}
				if x == 22 {
					nat = true
				}
			}
			ln := r.vu()
			endAt = r.p + ln
			if endAt > len(r.b) {
				fail("LFCP: damaged file (column entry length)")
			}
			if len(miss) > 0 {
				r.p = endAt
				f.cols = append(f.cols, v2ColIdx{name: name, kind: -1, missing: miss})
				f.skipped = append(f.skipped, name)
				continue
			}
		}
		c := v2ColIdx{name: name, link: r.vu()}
		c.nat = nat && (c.link == 1 || c.link == 2)
		if c.link == 3 {
			// row template (format 2.1): sources, pattern count, own-text rows, patterns, codes, own text
			ns := r.vu()
			for j := 0; j < ns; j++ {
				c.srcs = append(c.srcs, r.vu())
			}
			c.P, c.ne = r.vu(), r.vu()
			c.pat, c.cd = enc(), enc()
			if c.ne > 0 {
				c.ev = enc()
			}
			c.kind = 1
		} else if c.link != 0 {
			c.src = r.vu()
			if c.link == 2 {
				c.src2 = r.vu()
			}
			c.kA, c.ne, c.t = r.vu(), r.vu(), enc()
			if c.ne > 0 {
				c.ei, c.ev = enc(), enc()
			}
			if c.nat && c.link == 2 {
				c.pl = enc() // (2.0) the pairs of root codes, in group order
			}
			c.kind = c.t.kind
		} else {
			c.e = enc()
			c.kind = c.e.kind
		}
		if tfl&4 != 0 {
			c.np = r.vu()
			if c.np > 0 {
				c.pp, c.pv = enc(), enc()
			}
		}
		if endAt >= 0 && r.p != endAt {
			fail("LFCP: damaged file (column entry length)")
		}
		f.cols = append(f.cols, c)
	}
	if major == 3 {
		r.vu() // the facts part: offset, length, raw length, check
		r.vu()
		r.vu()
		r.vu()
		for i, ns := 0, r.vu(); i < ns; i++ { // stale facts
			r.vu()
		}
	}
	if tfl&2 != 0 { // edit saves: bytes left dead by re-packed columns
		r.vu()
	}
	if tfl&8 != 0 {
		f.rmap = &v2RowMap{base: f.rows, n: r.vu(), ord: [4]int{r.vu(), r.vu(), r.vu(), r.vu()}, xt: [4]int{r.vu(), r.vu(), r.vu(), 0}}
	}
	for changed := len(f.skipped) > 0; changed; { // a column built on a skipped column is skipped too
		changed = false
		for i := range f.cols {
			c := &f.cols[i]
			if c.missing != nil {
				continue
			}
			src := c.srcs
			if c.link == 1 {
				src = []int{c.src}
			} else if c.link == 2 {
				src = []int{c.src, c.src2}
			} else if c.link == 0 {
				src = nil
			}
			for _, x := range src {
				if x < nc && f.cols[x].missing != nil {
					c.missing = f.cols[x].missing
					f.skipped = append(f.skipped, c.name)
					changed = true
					break
				}
			}
		}
	}
	for _, c := range f.cols {
		if c.missing != nil {
			continue
		}
		if c.link == 3 {
			for _, x := range c.srcs {
				if x >= nc || f.cols[x].link == 3 {
					fail("LFCP: damaged file (template source)")
				}
			}
			continue
		}
		if c.link != 0 && (c.src >= nc || c.src2 >= nc) {
			fail("LFCP: damaged file (link source)")
		}
	}
	if string(b[:4]) == "LFCP" {
		f.parts = tableHead(b).parts
	}
	return f
}

// checked (2.0): a piece's stored bytes; a format 3 piece carries CRC-32 + 1 of them (0: not checked)
func checked(b []byte, rf [4]int) []byte {
	p := b[rf[0] : rf[0]+rf[1]]
	if rf[3] != 0 && int(adler32.Checksum(p))+1 != rf[3] {
		fail("LFCP: piece check failed (damaged file)")
	}
	return p
}

func (f *v2File) pieces(e *v2Enc) [][]byte {
	if e.ps != nil {
		return e.ps
	}
	out := make([][]byte, len(e.refs))
	for i, rf := range e.refs {
		p := checked(f.b, rf)
		if rf[2] > 0 {
			if len(p) > 272 && string(p[:4]) == "SQT1" {
				p = unsqueeze(p, rf[2])
			} else if len(p) >= 20 && string(p[:4]) == "SQC1" {
				p = unpackCodes(p, rf[2])
			} else {
				p = unzstd(p)
			}
			if len(p) != rf[2] {
				fail("LFCP: damaged piece")
			}
		}
		out[i] = p
	}
	return out
}

// unsqueeze (2.0, feature 24): text squeezed value by value: "SQT1", pieces in the table, shift, 2 zero bytes, values, bytes of
// codes, 256 lengths, 8 bytes a piece of text, starting points (not needed for a whole read), codes; code 255: the next byte as it is
func unsqueeze(b []byte, raw int) []byte {
	ns, sh := int(b[4]), uint(b[5])
	n, nc := int(binary.LittleEndian.Uint32(b[8:])), int(binary.LittleEndian.Uint32(b[12:]))
	if n == 0 || sh > 6 {
		fail("LFCP: damaged text piece")
	}
	c := 272 + 8*ns + 4*((n-1)>>sh)
	if c+nc != len(b) {
		fail("LFCP: damaged text piece")
	}
	out := make([]byte, 0, raw+8)
	for c < len(b) {
		x := int(b[c])
		c++
		if x == 255 && c < len(b) {
			out = append(out, b[c])
			c++
		} else if x < ns && b[16+x] >= 1 && b[16+x] <= 8 {
			out = append(out, b[272+8*x:272+8*x+int(b[16+x])]...)
		} else {
			fail("LFCP: damaged text piece")
		}
		if len(out) > raw {
			fail("LFCP: damaged text piece")
		}
	}
	return out
}

// unpackCodes (2.0, feature 24): word codes packed to the bits they need: "SQC1", bits, bytes a code, 2 zero bytes, codes,
// 4 zero bytes, the packed codes, 4 spare bytes
func unpackCodes(b []byte, raw int) []byte {
	t, w, n := int(b[4]), int(b[5]), int(binary.LittleEndian.Uint32(b[8:]))
	if t > 24 || w != 1 && w != 2 && w != 4 || n*w != raw || len(b) != 20+(n*t+7)/8 {
		fail("LFCP: damaged code page")
	}
	out := make([]byte, raw)
	for i, q := 0, 128; i < n; i, q = i+1, q+t {
		v := binary.LittleEndian.Uint32(b[q>>3:]) >> (q & 7) & (1<<t - 1)
		for k := 0; k < w; k++ {
			out[i*w+k] = byte(v >> (8 * k))
		}
	}
	return out
}

func need(ps [][]byte, i int) []byte {
	if i >= len(ps) {
		fail("LFCP: damaged file (missing piece)")
	}
	return ps[i]
}

func strsOf(bb []byte, lens []int) []*string {
	out := make([]*string, len(lens))
	p := 0
	for i, l := range lens {
		if p+l > len(bb) {
			fail("LFCP: damaged text piece")
		}
		s := strings.ToValidUTF8(string(bb[p:p+l]), "\xef\xbf\xbd")
		out[i] = &s
		p += l
	}
	return out
}

func unFront(pb, lb, bb []byte, k int) []*string {
	pre, sl := uvarints(pb, k), uvarints(lb, k)
	out := make([]*string, k)
	var prev []byte
	q := 0
	for i := 0; i < k; i++ {
		if pre[i] > len(prev) || q+sl[i] > len(bb) {
			fail("LFCP: damaged word list")
		}
		w := append(append(make([]byte, 0, pre[i]+sl[i]), prev[:pre[i]]...), bb[q:q+sl[i]]...)
		q += sl[i]
		s := strings.ToValidUTF8(string(w), "\xef\xbf\xbd")
		out[i] = &s
		prev = w
	}
	return out
}

func codesOf(p []byte, w, cnt int) []int {
	if len(p) < cnt*w || (w != 1 && w != 2 && w != 4) {
		fail("LFCP: code page cut off")
	}
	out := make([]int, cnt)
	for i := range out {
		switch w {
		case 1:
			out[i] = int(p[i])
		case 2:
			out[i] = int(binary.LittleEndian.Uint16(p[i*2:]))
		default:
			out[i] = int(binary.LittleEndian.Uint32(p[i*4:]))
		}
	}
	return out
}

// fixNumbers (2.0, feature 23): a number page of blocks with one bit width each: scale, block shift, 2 zero bytes, block count; each
// block's smallest whole number, place of its codes and bits per row (128 added: empty rows, whose code is all ones); the codes.
func fixNumbers(p []byte, n int, out []float64) []float64 {
	const msg = "LFCP: number page has the wrong size (damaged file)"
	if len(p) < 16 || p[0] > 9 || p[1] < 4 || p[1] > 16 {
		fail(msg)
	}
	sh, nb := uint(p[1]), int(binary.LittleEndian.Uint32(p[4:]))
	xk := int(binary.LittleEndian.Uint16(p[2:]))
	end, first := len(p)-8-12*xk, len(out)
	if nb != (n+(1<<sh)-1)>>sh || 8+nb*13 > end {
		fail(msg)
	}
	d, h := math.Pow10(int(p[0])), 8+nb*13
	for b := 0; b < nb; b++ {
		cnt, wb := min(n-(b<<sh), 1<<sh), p[8+nb*12+b]
		w, lo := int(wb&63), math.Float64frombits(binary.LittleEndian.Uint64(p[8+b*8:]))
		q := h + int(binary.LittleEndian.Uint32(p[8+nb*8+b*4:]))
		if w > 53 || w > 0 && q+(w*cnt+7)>>3 > end {
			fail(msg)
		}
		mk := uint64(1)<<uint(w) - 1
		for i := 0; i < cnt; i++ {
			var v uint64
			if w > 0 {
				bit := i * w
				at, s := q+bit>>3, uint(bit&7)
				v = binary.LittleEndian.Uint64(p[at:]) >> s
				if s+uint(w) > 64 {
					v |= uint64(p[at+8]) << (64 - s)
				}
				v &= mk
			}
			if wb > 127 && v == mk {
				out = append(out, math.NaN())
			} else {
				out = append(out, (lo+float64(v))/d)
			}
		}
	}
	for i := 0; i < xk; i++ { // odd values, kept apart
		r := int(binary.LittleEndian.Uint32(p[end+8+4*i:]))
		if r >= n {
			fail(msg)
		}
		out[first+r] = math.Float64frombits(binary.LittleEndian.Uint64(p[end+8+4*xk+8*i:]))
	}
	return out
}

func (f *v2File) dec(e *v2Enc, n int) *V2Col {
	ps, P := f.pieces(e), e.params
	if e.kind == 0 {
		out := make([]float64, 0, n)
		if e.enc == 23 {
			for j, s := 0, 0; s < n; j, s = j+1, s+v2Page {
				out = fixNumbers(need(ps, j), min(n, s+v2Page)-s, out)
			}
			return &V2Col{Num: out}
		}
		if e.enc == eMC {
			for j, s := 0, 0; s < n; j, s = j+1, s+v2Page {
				v := mjNumbers(need(ps, j))
				if len(v) != min(n, s+v2Page)-s {
					fail("LFCP: number page has the wrong count")
				}
				out = append(out, v...)
			}
			return &V2Col{Num: out}
		}
		if len(P) < 2 {
			fail("LFCP: damaged encoding")
		}
		has, nn, pi := P[0], P[1], 0
		var nm []byte
		if has != 0 {
			nm, pi = need(ps, 0), 1
		}
		vals := make([]float64, 0, nn)
		prev := int64(0)
		for s := 0; s < nn; s += v2Page {
			cnt, pg := min(nn, s+v2Page)-s, need(ps, pi)
			pi++
			switch e.enc {
			case eIDelta:
				for _, u := range uvarints(pg, cnt) {
					if u%2 == 1 {
						prev -= int64(u+1) / 2
					} else {
						prev += int64(u / 2)
					}
					vals = append(vals, float64(prev))
				}
			case eF64:
				vals = append(vals, f64s(pg, cnt)...)
			default:
				fail("LFCP: unknown number encoding %d", e.enc)
			}
		}
		if nm == nil {
			return &V2Col{Num: vals}
		}
		k := 0
		for i := 0; i < n; i++ {
			if nm[i>>3]>>(i&7)&1 != 0 {
				out = append(out, math.NaN())
			} else {
				if k >= len(vals) {
					fail("LFCP: damaged null map")
				}
				out = append(out, vals[k])
				k++
			}
		}
		return &V2Col{Num: out}
	}
	out := make([]*string, 0, n)
	switch e.enc {
	case eDict:
		if len(P) < 4 {
			fail("LFCP: damaged encoding")
		}
		k, w, srt := P[0], P[2], P[3]
		var words []*string
		pi := 2
		if srt != 0 {
			words, pi = unFront(need(ps, 0), need(ps, 1), need(ps, 2), k), 3
		} else {
			words = strsOf(need(ps, 1), uvarints(need(ps, 0), k))
		}
		words = append(words, nil)
		for s := 0; s < n; s += v2Page {
			for _, c := range codesOf(need(ps, pi), w, min(n, s+v2Page)-s) {
				if c > k {
					fail("LFCP: word code out of range")
				}
				out = append(out, words[c])
			}
			pi++
		}
	case 16:
		// UUID text (format 3): params [nulls, upper case]; per page the 16 bytes of each value, byte 0 of all values first
		if len(P) < 2 {
			fail("LFCP: damaged encoding")
		}
		has, pi := P[0], 0
		var nm []byte
		if has != 0 {
			nm, pi = need(ps, 0), 1
		}
		hx := "0123456789abcdef"
		if P[1] != 0 {
			hx = "0123456789ABCDEF"
		}
		for s := 0; s < n; s += v2Page {
			e2 := min(n, s+v2Page)
			cnt := 0
			for i := s; i < e2; i++ {
				if nm == nil || nm[i>>3]>>(i&7)&1 == 0 {
					cnt++
				}
			}
			pg := need(ps, pi)
			pi++
			if len(pg) != cnt*16 {
				fail("LFCP: UUID page has the wrong size (damaged file)")
			}
			r := 0
			for i := s; i < e2; i++ {
				if nm != nil && nm[i>>3]>>(i&7)&1 != 0 {
					out = append(out, nil)
					continue
				}
				b := make([]byte, 0, 36)
				for j := 0; j < 16; j++ {
					if j == 4 || j == 6 || j == 8 || j == 10 {
						b = append(b, '-')
					}
					x := pg[j*cnt+r]
					b = append(b, hx[x>>4], hx[x&15])
				}
				str := string(b)
				out = append(out, &str)
				r++
			}
		}
	case eText:
		if len(P) < 2 {
			fail("LFCP: damaged encoding")
		}
		has, nn, pi := P[0], P[1], 0
		var nm []byte
		if has != 0 {
			nm, pi = need(ps, 0), 1
		}
		vals := make([]*string, 0, nn)
		for s := 0; s < nn; s += v2Page {
			cnt := min(nn, s+v2Page) - s
			vals = append(vals, strsOf(need(ps, pi+1), uvarints(need(ps, pi), cnt))...)
			pi += 2
		}
		if nm == nil {
			return &V2Col{IsText: true, Text: vals}
		}
		q := 0
		for i := 0; i < n; i++ {
			if nm[i>>3]>>(i&7)&1 != 0 {
				out = append(out, nil)
			} else {
				if q >= len(vals) {
					fail("LFCP: damaged null map")
				}
				out = append(out, vals[q])
				q++
			}
		}
	case eDate:
		// epoch ms (us for form bit 4; whole seconds with form bit 8) through a number encoding; NaN = null. The forms are format 1's W forms
		if len(P) < 2 {
			fail("LFCP: damaged encoding")
		}
		wf, sc := P[0], int64(1)
		if wf > 63 {
			fail("unknown date format")
		}
		if wf&8 != 0 {
			sc = 1000
			if wf&4 != 0 {
				sc = 1000000
			}
		}
		// (2.0, feature 25) form bit 16: the text ends in Z; bit 32: years 1 to 1969 too (negative numbers)
		tail, low := "", int64(0)
		if wf&16 != 0 {
			tail = "Z"
		}
		if wf&32 != 0 {
			low = -62135596800000
			if wf&4 != 0 {
				low = -9007199254740991
			}
		}
		wf &= 7
		if wf != 0 && wf != 1 && wf != 2 && wf != 3 && wf != 4 && wf != 6 {
			fail("unknown date format")
		}
		layout := map[int]string{0: "2006-01-02T15:04:05.000", 1: "2006-01-02T15:04:05", 2: "2006-01-02 15:04:05.000", 3: "2006-01-02 15:04:05", 4: "2006-01-02T15:04:05.000000", 6: "2006-01-02 15:04:05.000000"}[wf]
		lim := int64(253402300799999)
		if wf&4 != 0 {
			lim = 9007199254740991
		}
		for _, v := range f.dec(&v2Enc{kind: 0, enc: P[1], params: P[2:], refs: e.refs}, n).Num {
			if v != v {
				out = append(out, nil)
				continue
			}
			t := int64(v) * sc
			if float64(int64(v)) != v || t < low || t > lim {
				fail("damaged block: date out of range")
			}
			var s string
			if wf&4 != 0 {
				s = time.UnixMicro(t).UTC().Format(layout)
			} else {
				s = time.UnixMilli(t).UTC().Format(layout)
			}
			s += tail
			out = append(out, &s)
		}
	default:
		fail("LFCP: unknown text encoding %d", e.enc)
	}
	return &V2Col{IsText: true, Text: out}
}

func (c *V2Col) length() int {
	if c.IsText {
		return len(c.Text)
	}
	return len(c.Num)
}

// first-seen groups of a column's values: every empty cell is one group, 0 and -0 are one group
func groupsOf(c *V2Col) []int {
	g := make([]int, c.length())
	if c.IsText {
		seen, nullG := map[string]int{}, -1
		for i, s := range c.Text {
			if s == nil {
				if nullG < 0 {
					nullG = len(seen)
					seen["\x00null"+string(rune(0))] = nullG
				}
				g[i] = nullG
				continue
			}
			x, ok := seen[*s]
			if !ok {
				x = len(seen)
				seen[*s] = x
			}
			g[i] = x
		}
		return g
	}
	seen := map[uint64]int{}
	nan := math.Float64bits(math.NaN())
	for i, v := range c.Num {
		k := math.Float64bits(v)
		if v != v {
			k = nan
		} else if v == 0 {
			k = 0
		}
		x, ok := seen[k]
		if !ok {
			x = len(seen)
			seen[k] = x
		}
		g[i] = x
	}
	return g
}

// natPairs (2.0, feature 22): a pair link's group per row from its sources' root codes and its listed pairs
func (f *v2File) natPairs(c v2ColIdx) []int {
	a, b := f.natCodes(c.src), f.natCodes(c.src2)
	v := uvarints(need(f.pieces(c.pl), 0), c.kA*2)
	idx := make(map[[2]int]int, c.kA)
	for i := 0; i < c.kA; i++ {
		idx[[2]int{v[i*2], v[i*2+1]}] = i
	}
	g := make([]int, len(a))
	for i := range a {
		x, ok := idx[[2]int{a[i], b[i]}]
		if !ok {
			fail("LFCP: damaged file (pair not listed)")
		}
		g[i] = x
	}
	return g
}

// natCodes (2.0, feature 22): the stored word codes of the word list at the end of a chain of links numbered by codes
func (f *v2File) natCodes(ci int) []int {
	c := f.cols[ci]
	for hop := 0; c.link == 1 && c.nat; hop++ {
		if hop > 64 {
			fail("LFCP: damaged file (link loop)")
		}
		c = f.cols[c.src]
	}
	if c.link != 0 || c.e == nil || c.e.enc != eDict || len(c.e.params) < 4 {
		fail("LFCP: damaged file (a link numbered by codes has no word list)")
	}
	ps, P, n := f.pieces(c.e), c.e.params, f.rows
	k, w, pi := P[0], P[2], 2
	if P[3] != 0 {
		pi = 3
	}
	out := make([]int, 0, n)
	for s := 0; s < n; s += v2Page {
		for _, x := range codesOf(need(ps, pi), w, min(n, s+v2Page)-s) {
			if x > k {
				fail("LFCP: word code out of range")
			}
			out = append(out, x)
		}
		pi++
	}
	return out
}

// base: a column's values as the writer saw them (edits left out), which links look up by
func (f *v2File) base(ci int) *V2Col {
	if c, ok := f.memo[ci]; ok {
		return c
	}
	if f.busy[ci] {
		fail("LFCP: damaged file (link loop)")
	}
	f.busy[ci] = true
	c, n := f.cols[ci], f.rows
	var out *V2Col
	if c.link == 0 {
		out = f.dec(c.e, n)
	} else if c.link == 3 {
		out = f.template(c, n)
	} else {
		var ga []int
		if c.nat && c.link == 1 {
			ga = f.natCodes(ci)
		} else if !c.nat {
			ga = groupsOf(f.base(c.src))
		}
		g := ga
		if c.nat && c.link == 2 {
			g = f.natPairs(c)
		} else if c.link == 2 {
			gb := groupsOf(f.base(c.src2))
			seen := map[[2]int]int{}
			g = make([]int, n)
			for i := 0; i < n; i++ {
				key := [2]int{ga[i], gb[i]}
				x, ok := seen[key]
				if !ok {
					x = len(seen)
					seen[key] = x
				}
				g[i] = x
			}
		}
		tab := f.dec(c.t, c.kA)
		if len(g) != n {
			fail("LFCP: damaged file (link source length)")
		}
		out = &V2Col{IsText: tab.IsText}
		for _, x := range g {
			if x >= tab.length() {
				fail("LFCP: damaged file (link table)")
			}
			if tab.IsText {
				out.Text = append(out.Text, tab.Text[x])
			} else {
				out.Num = append(out.Num, tab.Num[x])
			}
		}
		if c.ne > 0 {
			d := uvarints(need(f.pieces(c.ei), 0), c.ne)
			ev := f.dec(c.ev, c.ne)
			p := 0
			for i := 0; i < c.ne; i++ {
				p += d[i]
				if p >= n || ev.IsText != out.IsText {
					fail("LFCP: damaged file (link exception row)")
				}
				if out.IsText {
					out.Text[p] = ev.Text[i]
				} else {
					out.Num[p] = ev.Num[i]
				}
			}
		}
	}
	if out.length() != n {
		fail("LFCP: column %s has %d rows, the table %d", c.name, out.length(), n)
	}
	f.busy[ci] = false
	f.memo[ci] = out
	return out
}

// template: a templated text column; per row a pattern (literal text and source values of the same row), own text,
// or null
func (f *v2File) template(c v2ColIdx, n int) *V2Col {
	S := make([]*V2Col, len(c.srcs))
	for j, x := range c.srcs {
		S[j] = f.base(x)
		if !S[j].IsText || S[j].length() != n {
			fail("LFCP: damaged file (template source)")
		}
	}
	pp := f.pieces(c.pat)
	vb, lb := need(pp, 0), need(pp, 1)
	r := &rd2{b: vb}
	type part struct {
		lit  string
		slot int
	}
	pats := make([][]part, c.P)
	lp := 0
	for j := 0; j < c.P; j++ {
		np := r.vu()
		for k := 0; k < np; k++ {
			x := r.vu()
			if x&1 == 1 {
				if (x-1)/2 >= len(S) {
					fail("LFCP: damaged file (template slot)")
				}
				pats[j] = append(pats[j], part{slot: (x - 1) / 2})
			} else {
				l := x / 2
				if lp+l > len(lb) {
					fail("LFCP: damaged file (template text)")
				}
				pats[j] = append(pats[j], part{lit: strings.ToValidUTF8(string(lb[lp:lp+l]), "\xef\xbf\xbd"), slot: -1})
				lp += l
			}
		}
	}
	var ev *V2Col
	if c.ne > 0 {
		ev = f.dec(c.ev, c.ne)
		if !ev.IsText {
			fail("LFCP: damaged file (template own text)")
		}
	}
	w := 0
	if len(c.cd.params) > 0 {
		w = c.cd.params[0]
	}
	cps := f.pieces(c.cd)
	out := &V2Col{IsText: true, Text: make([]*string, 0, n)}
	q := 0
	for pg, s := 0, 0; s < n; pg, s = pg+1, s+v2Page {
		cnt := n - s
		if cnt > v2Page {
			cnt = v2Page
		}
		for _, x := range codesOf(need(cps, pg), w, cnt) {
			i := len(out.Text)
			switch {
			case x < c.P:
				var sb strings.Builder
				for _, pt := range pats[x] {
					if pt.slot < 0 {
						sb.WriteString(pt.lit)
					} else {
						v := S[pt.slot].Text[i]
						if v == nil {
							fail("LFCP: damaged file (template source is empty)")
						}
						sb.WriteString(*v)
					}
				}
				t := sb.String()
				out.Text = append(out.Text, &t)
			case x == c.P:
				if q >= ev.length() {
					fail("LFCP: damaged file (template own text)")
				}
				out.Text = append(out.Text, ev.Text[q])
				q++
			case x == c.P+1:
				out.Text = append(out.Text, nil)
			default:
				fail("LFCP: damaged file (template code)")
			}
		}
	}
	return out
}

func (f *v2File) col(ci int) *V2Col {
	c, b := f.cols[ci], f.base(ci)
	out := &V2Col{Name: c.name, IsText: b.IsText}
	if b.IsText {
		out.Text = append([]*string(nil), b.Text...)
	} else {
		out.Num = append([]float64(nil), b.Num...)
	}
	if c.np > 0 {
		d := uvarints(need(f.pieces(c.pp), 0), c.np)
		pv := f.dec(c.pv, c.np)
		p := 0
		for i := 0; i < c.np; i++ {
			p += d[i]
			if p >= f.rows || pv.IsText != out.IsText {
				fail("LFCP: damaged file (edited row)")
			}
			if out.IsText {
				out.Text[p] = pv.Text[i]
			} else {
				out.Num[p] = pv.Num[i]
			}
		}
	}
	return out
}

// ---- streams
func v2Stream(b []byte) []*V2Col {
	hd, n := tableHead(b), len(b)
	ilen := int(binary.LittleEndian.Uint32(b[n-24:]))
	if ilen > n-24 || crc32.ChecksumIEEE(b[n-24-ilen:n-24]) != binary.LittleEndian.Uint32(b[n-16:]) {
		fail("LFCP: stream end index check failed (damaged file)")
	}
	wantRows := (&rd2{b: b[n-24-ilen : n-24]}).vu()
	cols := make([]*V2Col, len(hd.Cols))
	dicts := make([][]*string, len(hd.Cols))
	for i, c := range hd.Cols {
		cols[i] = &V2Col{Name: c.Name, IsText: c.Encoding == eDict}
		dicts[i] = []*string{nil}
	}
	piece := func(r *rd2) []byte {
		ln, raw := r.vu(), r.vu()
		p := r.take(ln)
		if raw > 0 {
			p = unzstd(p)
			if len(p) != raw {
				fail("LFCP: damaged piece")
			}
		}
		return p
	}
	s3 := &v3Stream{}
	pos, rows := hd.HeadBytes, 0
	for pos+12 <= n-24-ilen && binary.LittleEndian.Uint32(b[pos:]) == v2Group {
		ln, chk := int(binary.LittleEndian.Uint32(b[pos+4:])), binary.LittleEndian.Uint32(b[pos+8:])
		if pos+12+ln > n-24-ilen {
			fail("LFCP: page group cut off")
		}
		body := b[pos+12 : pos+12+ln]
		if uint32(xxh64(body)) != chk {
			fail("LFCP: page group check failed (damaged file)")
		}
		pos += 12 + ln
		r := &rd2{b: body}
		m := r.vu()
		if hd.major == 3 {
			s3.group(r, m, cols, dicts, piece)
			rows += m
			continue
		}
		r.take(r.vu())
		for i, c := range cols {
			cr := &rd2{b: r.take(r.vu())}
			if c.IsText {
				before, k := cr.vu(), cr.vu()
				if before != len(dicts[i])-1 {
					fail("LFCP: damaged stream (word count)")
				}
				pb, lb, bb := piece(cr), piece(cr), piece(cr)
				dicts[i] = append(dicts[i], unFront(pb, lb, bb, k)...)
				w := cr.vu()
				for _, x := range codesOf(piece(cr), w, m) {
					if x >= len(dicts[i]) {
						fail("LFCP: word code out of range")
					}
					c.Text = append(c.Text, dicts[i][x])
				}
			} else {
				v := mjNumbers(piece(cr))
				if len(v) != m {
					fail("LFCP: number page has the wrong count")
				}
				c.Num = append(c.Num, v...)
			}
		}
		rows += m
	}
	if rows != wantRows {
		fail("LFCP: stream holds %d rows, its end index says %d", rows, wantRows)
	}
	return cols
}

// v3Stream (2.0): what a format 3 stream carries from page group to page group: the plan (first group) and link values.
type v3Stream struct {
	P *struct {
		Cls []string `json:"cls"`
		Src []int    `json:"src"`
	}
	link []map[int]*string
}

// group reads one format 3 page group (see group3 in src/v2/stream.js).
func (s *v3Stream) group(r *rd2, m int, cols []*V2Col, dicts [][]*string, piece func(*rd2) []byte) {
	nc := len(cols)
	if pl := r.vu(); pl > 0 {
		s.P = nil
		if json.Unmarshal(r.take(pl), &s.P) != nil || s.P == nil || len(s.P.Cls) != nc || len(s.P.Src) != nc {
			fail("LFCP: damaged stream (plan)")
		}
		s.link = make([]map[int]*string, nc)
		for i := range s.link {
			s.link[i] = map[int]*string{}
		}
	}
	if s.P == nil {
		fail("LFCP: joined mid-stream (format 3 streams need their first page group)")
	}
	r.take(r.vu()) // page facts
	at := make([][]byte, nc)
	for i := range at {
		at[i] = r.take(r.vu())
	}
	order := []int{}
	for i := 0; i < nc; i++ {
		if s.P.Cls[i] != "L" {
			order = append(order, i)
		}
	}
	for i := 0; i < nc; i++ {
		if s.P.Cls[i] == "L" {
			order = append(order, i)
		}
	}
	codesBy := make([][]int, nc)
	for _, i := range order {
		c, cr := cols[i], &rd2{b: at[i]}
		switch ft := cr.vu(); ft {
		case 1, 4, 7:
			e := &v2Enc{kind: 0, enc: ft}
			for j, np := 0, cr.vu(); j < np; j++ {
				e.params = append(e.params, cr.vu())
			}
			for j, np := 0, cr.vu(); j < np; j++ {
				e.ps = append(e.ps, piece(cr))
			}
			if e.ps == nil {
				e.ps = [][]byte{}
			}
			v := (&v2File{}).dec(e, m).Num
			if len(v) != m {
				fail("LFCP: number page has the wrong count")
			}
			c.Num = append(c.Num, v...)
		case 18: // the page as a small saved table
			tb := readTable(cr.take(cr.vu()))
			var tc *V2Col
			for _, x := range tb {
				if x.Name == c.Name {
					tc = x
				}
			}
			if tc == nil || tc.IsText != c.IsText || (c.IsText && len(tc.Text) != m) || (!c.IsText && len(tc.Num) != m) {
				fail("LFCP: damaged stream (page table)")
			}
			c.Num, c.Text = append(c.Num, tc.Num...), append(c.Text, tc.Text...)
		case 8:
			srt, before, k := cr.vu(), cr.vu(), cr.vu()
			if before != len(dicts[i])-1 {
				fail("LFCP: joined mid-stream (column %s word count)", c.Name)
			}
			if srt != 0 {
				pb, lb, bb := piece(cr), piece(cr), piece(cr)
				dicts[i] = append(dicts[i], unFront(pb, lb, bb, k)...)
			} else {
				lp, wb := piece(cr), piece(cr)
				dicts[i] = append(dicts[i], strsOf(wb, uvarints(lp, k))...)
			}
			w, cp := cr.vu(), piece(cr)
			var codes []int
			if w == 9 {
				codes = v3Steps(cp, m)
			} else {
				codes = codesOf(cp, w, m)
			}
			for _, x := range codes {
				if x < 0 || x >= len(dicts[i]) {
					fail("LFCP: word code out of range")
				}
				c.Text = append(c.Text, dicts[i][x])
			}
			codesBy[i] = codes
		case 10:
			var nk, exv []*string
			if json.Unmarshal(piece(cr), &nk) != nil {
				fail("LFCP: damaged stream (link words)")
			}
			ne := cr.vu()
			ex := uvarints(piece(cr), ne)
			if json.Unmarshal(piece(cr), &exv) != nil || len(exv) != ne {
				fail("LFCP: damaged stream (link exceptions)")
			}
			src := s.P.Src[i]
			if src < 0 || src >= nc || codesBy[src] == nil {
				fail("LFCP: damaged stream (link %s has no source page)", c.Name)
			}
			cs, V, q, e, nx := codesBy[src], s.link[i], 0, 0, -1
			if ne > 0 {
				nx = ex[0]
			}
			for j := 0; j < m; j++ {
				cc := cs[j]
				if v, ok := V[cc]; !ok {
					if q >= len(nk) {
						fail("LFCP: damaged stream (link words)")
					}
					V[cc] = nk[q]
					q++
					c.Text = append(c.Text, V[cc])
				} else if j == nx {
					c.Text = append(c.Text, exv[e])
					e++
					if e < ne {
						nx += ex[e]
					} else {
						nx = -1
					}
				} else {
					c.Text = append(c.Text, v)
				}
			}
		default:
			fail("LFCP: column %s needs a newer reader (stream feature %d)", c.Name, ft)
		}
	}
}

// v3Steps: word codes as zigzag steps, each a varint.
func v3Steps(p []byte, n int) []int {
	o, q, c := make([]int, n), 0, 0
	for j := 0; j < n; j++ {
		z, sh := 0, 0
		for {
			if q >= len(p) {
				fail("LFCP: code page cut off")
			}
			x := p[q]
			q++
			z |= int(x&127) << sh
			sh += 7
			if x&128 == 0 || sh > 35 {
				break
			}
		}
		c += (z >> 1) ^ -(z & 1)
		o[j] = c
	}
	return o
}

// ReadTable reads a format 2 table or stream: one V2Col per column, in the file's order.
func ReadTable(b []byte) (cols []*V2Col, err error) {
	defer catchV2(&err)
	return readTable(b), nil
}

func readTable(b []byte) []*V2Col {
	if !IsTableFile(b) {
		fail("LFCP: not a format 2 file")
	}
	if binary.LittleEndian.Uint32(b[len(b)-12:])&1 != 0 {
		return v2Stream(b)
	}
	f := v2Open(b)
	out := make([]*V2Col, 0, len(f.cols))
	for i := range f.cols {
		if f.cols[i].missing == nil { // format 3: columns needing features this reader lacks are left out (see Skipped)
			out = append(out, f.col(i))
		}
	}
	if f.rmap != nil {
		return f.mapped(out)
	}
	return out
}

// mapped (2.0): stored rows and added rows put in read order, for a file with rows inserted or deleted while packed.
func (f *v2File) mapped(cols []*V2Col) []*V2Col {
	R := f.rmap
	piece := func(rf [4]int) []byte {
		if rf[0] < 0 || rf[1] < 0 || rf[0]+rf[1] > len(f.b) {
			fail("LFCP: damaged file (row order out of range)")
		}
		p := checked(f.b, rf)
		if rf[2] > 0 {
			p = unzstd(p)
			if len(p) != rf[2] {
				fail("LFCP: damaged piece")
			}
		}
		return p
	}
	rd := &rd2{b: piece(R.ord)}
	nr := rd.vu()
	runs := make([][2]int, 0, nr)
	k := 0
	for i := 0; i < nr; i++ {
		a, l := rd.vu(), rd.vu()
		if l < 0 || a < 0 {
			fail("LFCP: damaged file (row order)")
		}
		runs = append(runs, [2]int{a, l})
		k += l
	}
	if k != R.n {
		fail("LFCP: row order does not match the row count (damaged file)")
	}
	extra := map[string]*V2Col{}
	if R.xt[1] > 0 {
		for _, c := range readTable(piece(R.xt)) {
			extra[c.Name] = c
		}
	}
	nb := R.base
	for _, c := range cols {
		x := extra[c.Name]
		var num []float64
		var txt []*string
		for _, run := range runs {
			a, l := run[0], run[1]
			if a < nb {
				cut := l
				if nb-a < cut {
					cut = nb - a
				}
				if c.IsText {
					txt = append(txt, c.Text[a:a+cut]...)
				} else {
					num = append(num, c.Num[a:a+cut]...)
				}
				a += cut
				l -= cut
			}
			if l > 0 {
				lo, hi := a-nb, a-nb+l
				if x != nil && ((c.IsText && hi > len(x.Text)) || (!c.IsText && hi > len(x.Num))) {
					fail("LFCP: damaged file (added rows)")
				}
				for j := lo; j < hi; j++ {
					if c.IsText {
						if x != nil {
							txt = append(txt, x.Text[j])
						} else {
							txt = append(txt, nil)
						}
					} else if x != nil {
						num = append(num, x.Num[j])
					} else {
						num = append(num, math.NaN())
					}
				}
			}
		}
		c.Num, c.Text = num, txt
	}
	return cols
}

// Skipped names the columns of a format 3 table this reader cannot read (they need a newer feature); ReadTable leaves them out.
func Skipped(b []byte) (names []string, err error) {
	defer catchV2(&err)
	if binary.LittleEndian.Uint32(b[len(b)-12:])&1 != 0 {
		return nil, nil
	}
	return v2Open(b).skipped, nil
}

// ReadParts reads the extra parts of a file written by LfcPack.tables.packFile: tables (as columns), documents
// (JSON values) and files (bytes).
func ReadParts(b []byte) (tables map[string][]*V2Col, docs map[string]any, blobs map[string][]byte, err error) {
	defer catchV2(&err)
	f := v2Open(b)
	tables, docs, blobs = map[string][]*V2Col{}, map[string]any{}, map[string][]byte{}
	for _, p := range f.parts {
		if p.off+p.ln > len(b) {
			fail("LFCP: damaged file (part out of range)")
		}
		x := b[p.off : p.off+p.ln]
		if p.raw > 0 {
			x = unzstd(x)
		}
		switch p.kind {
		case 1:
			tables[p.name] = readTable(x)
		case 2:
			v, e := parseJSON(x)
			if e != nil {
				fail("LFCP: damaged document part")
			}
			docs[p.name] = v
		case 3:
			blobs[p.name] = x
		}
	}
	return
}

// v2Rows: the table as row objects (numbers as float64, empty cells as nil; whole-number columns stay float64,
// which the JSON writer prints without a decimal point)
func v2Rows(b []byte) (rows []any, err error) {
	defer catchV2(&err)
	cols := readTable(b)
	if len(cols) == 0 {
		return nil, nil
	}
	n := cols[0].length()
	for i := 0; i < n; i++ {
		o := &Obj{}
		for _, c := range cols {
			if c.IsText {
				if c.Text[i] == nil {
					o.Set(c.Name, nil)
				} else {
					o.Set(c.Name, *c.Text[i])
				}
			} else if v := c.Num[i]; v != v {
				o.Set(c.Name, nil)
			} else {
				o.Set(c.Name, v)
			}
		}
		rows = append(rows, o)
	}
	return rows, nil
}

// v2Exact: the columns in the test form of test/v2/vectors.cjs ({name: {kind, v}} with numbers as the 16 hex digits of
// their float64 bits), so a check compares every bit
func v2Exact(cols []*V2Col) []byte {
	var buf bytes.Buffer
	buf.WriteByte('{')
	for i, c := range cols {
		if i > 0 {
			buf.WriteByte(',')
		}
		k, _ := json.Marshal(c.Name)
		buf.Write(k)
		if c.IsText {
			buf.WriteString(`:{"kind":"text","v":[`)
			for j, s := range c.Text {
				if j > 0 {
					buf.WriteByte(',')
				}
				if s == nil {
					buf.WriteString("null")
				} else {
					x, _ := json.Marshal(*s)
					buf.Write(x)
				}
			}
		} else {
			buf.WriteString(`:{"kind":"num","v":[`)
			for j, v := range c.Num {
				if j > 0 {
					buf.WriteByte(',')
				}
				buf.WriteString(hexNum(v))
			}
		}
		buf.WriteString("]}")
	}
	buf.WriteByte('}')
	return buf.Bytes()
}

func hexNum(v float64) string {
	if v != v {
		return "null"
	}
	const d = "0123456789abcdef"
	u := math.Float64bits(v)
	s := make([]byte, 18)
	s[0], s[17] = '"', '"'
	for i := 0; i < 16; i++ {
		s[16-i] = d[u&15]
		u >>= 4
	}
	return string(s)
}
