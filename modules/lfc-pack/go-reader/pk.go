// Copyright (c) 2026 LFC Foundry. MIT License.
package main

// Number columns stored as memory-compression 2.x blocks (the number picker), read only (lfc-pack 1.2.0). A port of the
// decoding half of modules/memory-compression/src/picker.js (unpackRun, decChunk, decInts, decALP, decRD, decFDict,
// decPlanesJS, egDecode and the rANS decoders). Every value is made with the same float64 steps in the same order (each
// product is rounded on its own, never fused), so the numbers are bit-identical to lfc-pack.js.

import (
	"encoding/binary"
	"math"
	"math/bits"
)

const pkRL = 1 << 23
const pkTblMark = 2097152

func pkfail(m string) { fail("LFCP: damaged number column (memory-compression 2.x: %s)", m) }

type pkr struct {
	b []byte
	p int
}

func (r *pkr) u8() int {
	if r.p >= len(r.b) {
		pkfail("cut off")
	}
	r.p++
	return int(r.b[r.p-1])
}

func (r *pkr) vi() uint64 {
	var x, m uint64 = 0, 1
	for k := 0; ; k++ {
		if r.p >= len(r.b) || k >= 8 {
			pkfail("cut off or damaged")
		}
		c := r.b[r.p]
		r.p++
		x += uint64(c&127) * m
		m *= 128
		if c&128 == 0 {
			return x
		}
	}
}

func (r *pkr) zi() float64 {
	z := r.vi()
	if z%2 == 1 {
		return -float64((z + 1) / 2)
	}
	return float64(z / 2)
}

func (r *pkr) f64() float64 {
	if r.p+8 > len(r.b) {
		pkfail("cut off")
	}
	v := math.Float64frombits(binary.LittleEndian.Uint64(r.b[r.p:]))
	r.p += 8
	return v
}

func (r *pkr) bytes(k uint64) []byte {
	if uint64(len(r.b)-r.p) < k {
		pkfail("cut off or damaged")
	}
	s := r.b[r.p : r.p+int(k)]
	r.p += int(k)
	return s
}

// n values of bw bits each (a little-endian bit stream)
func pkBpRead(r *pkr, n, bw int) []uint32 {
	out := make([]uint32, n)
	if bw == 0 {
		return out
	}
	if bw > 32 {
		pkfail("bad bit width")
	}
	src := r.bytes(uint64((n*bw + 7) / 8))
	pad := make([]byte, len(src)+8)
	copy(pad, src)
	mask := uint64(1)<<uint(bw) - 1
	pos := 0
	for i := 0; i < n; i++ {
		out[i] = uint32((binary.LittleEndian.Uint64(pad[pos>>3:]) >> uint(pos&7)) & mask)
		pos += bw
	}
	return out
}

func pkBpReadF(r *pkr, n, bw int, base float64) []float64 {
	if bw > 32 {
		pkfail("bad bit width")
	}
	out := make([]float64, n)
	if bw == 0 {
		if base != 0 {
			for i := range out {
				out[i] = base
			}
		}
		return out
	}
	res := pkBpRead(r, n, bw)
	for i := 0; i < n; i++ {
		out[i] = float64(res[i]) + base
	}
	return out
}

type pkTable struct {
	freq [256]uint32
	cum  [257]uint32
	slot [4096]byte
}

func pkReadTable(r *pkr, tbl2 bool) *pkTable {
	t := &pkTable{}
	k, tot := 0, uint32(0)
	if tbl2 {
		k = r.u8()
	}
	if k > 0 {
		sl := make([]int, k)
		s0 := r.u8()
		sl[0] = s0
		for i := 1; i < k; i++ {
			s0 += int(r.vi()) + 1
			if s0 > 255 {
				pkfail("bad frequencies")
			}
			sl[i] = s0
		}
		for _, s := range sl {
			v := r.vi() + 1
			if v > 4096 || tot+uint32(v) > 4096 {
				pkfail("bad frequencies")
			}
			tot += uint32(v)
			t.freq[s] = uint32(v)
		}
	} else {
		bm := r.bytes(32)
		for i := 0; i < 256; i++ {
			if (bm[i>>3]>>uint(i&7))&1 == 1 {
				v := r.vi() + 1
				if v > 4096 || tot+uint32(v) > 4096 {
					pkfail("bad frequencies")
				}
				tot += uint32(v)
				t.freq[i] = uint32(v)
			}
		}
	}
	if tot != 4096 {
		pkfail("bad frequencies")
	}
	for i := 0; i < 256; i++ {
		t.cum[i+1] = t.cum[i] + t.freq[i]
		for j := t.cum[i]; j < t.cum[i+1]; j++ {
			t.slot[j] = byte(i)
		}
	}
	return t
}

func pkRans(b []byte, n int, t *pkTable, tbl2 bool) []byte {
	out := make([]byte, n)
	ln := len(b)
	if ln < 4 {
		pkfail("bad entropy data")
	}
	ns := 1
	if tbl2 && n >= 256 && n < 2048 {
		ns = 2
	} else if b[3]&128 != 0 {
		ns = 4
	}
	if ln < 4*ns {
		pkfail("bad entropy data")
	}
	var xs [4]uint32
	for j := 0; j < ns; j++ {
		xs[j] = binary.LittleEndian.Uint32(b[4*j:])
	}
	if ns == 4 {
		xs[0] &= 0x7FFFFFFF
	}
	if ns == 2 && (xs[0] < pkRL || xs[1] < pkRL) {
		pkfail("bad entropy data")
	}
	p, msk := 4*ns, ns-1
	for i := 0; i < n; i++ {
		j := i & msk
		x := xs[j]
		m := x & 4095
		s := t.slot[m]
		out[i] = s
		x = t.freq[s]*(x>>12) + m - t.cum[s]
		for x < pkRL {
			if p >= ln {
				pkfail("bad entropy data")
			}
			x = x<<8 | uint32(b[p])
			p++
		}
		xs[j] = x
	}
	return out
}

func pkEG(r *pkr, n int, tbl2 bool) []float64 {
	t := pkReadTable(r, tbl2)
	rb := r.bytes(r.vi())
	syms := pkRans(rb, n, t, tbl2)
	md := 0
	if n > 0 {
		switch {
		case syms[0] >= 162:
			md = 3
		case syms[0] >= 108:
			md = 2
		case syms[0] >= 54:
			md = 1
		}
	}
	base, nbits := 54*md, 0
	for _, s := range syms {
		c := int(s) - base
		if md > 2 || c < 0 || c > 53 {
			pkfail("bad size class")
		}
		if c > 1 {
			nbits += c - 1
		}
	}
	src := r.bytes(uint64((nbits + 7) / 8))
	pad := make([]byte, len(src)+16)
	copy(pad, src)
	out := make([]float64, n)
	pos := 0
	for i := 0; i < n; i++ {
		c := int(syms[i]) - base
		var u float64
		if c < 2 {
			u = float64(c)
		} else {
			nb := uint(c - 1)
			v := (binary.LittleEndian.Uint64(pad[pos>>3:]) >> uint(pos&7)) & (uint64(1)<<nb - 1)
			pos += int(nb)
			u = math.Ldexp(1, c-1) + float64(float64(v>>32)*4294967296.0) + float64(v&0xFFFFFFFF)
		}
		switch {
		case md == 2:
			out[i] = 2 * u
		case md == 1:
			out[i] = u
		case math.Mod(u, 2) == 0:
			out[i] = u / 2
		default:
			out[i] = -(u + 1) / 2
		}
	}
	return out
}

func pkInts(r *pkr, n, depth int, tbl2 bool) []float64 {
	sch := r.u8()
	if depth > 4 {
		pkfail("nested too deep")
	}
	switch sch {
	case 0: // RAW
		out := make([]float64, n)
		for i := range out {
			out[i] = r.f64()
		}
		return out
	case 1: // CONST
		v := r.zi()
		out := make([]float64, n)
		for i := range out {
			out[i] = v
		}
		return out
	case 2: // FOR
		mn := r.zi()
		bw := r.u8()
		return pkBpReadF(r, n, bw, mn)
	case 8: // ENT
		mn := r.zi()
		sh := r.u8()
		if sh > 40 {
			pkfail("bad shift")
		}
		t := pkReadTable(r, tbl2)
		rb := r.bytes(r.vi())
		syms := pkRans(rb, n, t, tbl2)
		low := pkBpRead(r, n, sh)
		div := math.Ldexp(1, sh)
		out := make([]float64, n)
		for i := 0; i < n; i++ {
			out[i] = float64(float64(syms[i])*div) + float64(low[i]) + mn
		}
		return out
	case 9: // EG
		if n < 1 {
			pkfail("bad column")
		}
		return pkEG(r, n, tbl2)
	case 10: // DEC
		g := pkInts(r, n, depth+1, tbl2)
		d := pkInts(r, n, depth+1, tbl2)
		out := make([]float64, n)
		for i := 0; i < n; i++ {
			k := g[i]
			if !(k >= 0 && k <= 22) {
				pkfail("bad power of ten")
			}
			out[i] = d[i] * v3F10[int(k)]
		}
		return out
	case 12: // LB (look back)
		m := int(r.vi())
		if !(m >= 1 && m <= n) {
			pkfail("bad lookback column")
		}
		d := pkInts(r, n, depth+1, tbl2)
		vals := pkInts(r, m, depth+1, tbl2)
		out := make([]float64, n)
		seen := make([]int, n+1)
		o, k, lim1 := 0, 0, 1
		for lim1*2 <= n {
			lim1 *= 2
		}
		for i := 0; i < n; i++ {
			z := d[i]
			var x float64
			if z == 0 {
				if o >= m {
					pkfail("bad lookback column")
				}
				x = vals[o]
				o++
				k++
			} else {
				if !(z >= 1 && z <= float64(k)) {
					pkfail("bad lookback place")
				}
				p, q := 0, k-int(z)+1
				for y := lim1; y > 0; y >>= 1 {
					if p+y <= n && seen[p+y] < q {
						p += y
						q -= seen[p]
					}
				}
				x = out[p]
				for t := p + 1; t <= n; t += t & -t {
					seen[t]--
				}
			}
			for t := i + 1; t <= n; t += t & -t {
				seen[t]++
			}
			out[i] = x
		}
		if o != m {
			pkfail("bad lookback column")
		}
		return out
	case 11: // DELTA2
		if n < 3 {
			pkfail("bad column")
		}
		c := r.zi()
		b := r.zi()
		d := pkInts(r, n-2, depth+1, tbl2)
		out := make([]float64, n)
		out[0] = c
		c += b
		out[1] = c
		for i := 2; i < n; i++ {
			b += d[i-2]
			c += b
			out[i] = c
		}
		return out
	case 3: // DELTA
		if n < 1 {
			pkfail("bad column")
		}
		c := r.zi()
		d := pkInts(r, n-1, depth+1, tbl2)
		out := make([]float64, n)
		out[0] = c
		for i := 1; i < n; i++ {
			z := d[i-1]
			if math.Mod(z, 2) != 0 {
				c += -(z + 1) / 2
			} else {
				c += z / 2
			}
			out[i] = c
		}
		return out
	case 7: // DIV
		b := r.zi()
		g := float64(r.vi())
		d := pkInts(r, n, depth+1, tbl2)
		out := make([]float64, n)
		for i := 0; i < n; i++ {
			out[i] = float64(d[i]*g) + b
		}
		return out
	case 4: // RLE
		m := int(r.vi())
		if m > n {
			pkfail("bad run count")
		}
		vals := pkInts(r, m, depth+1, tbl2)
		runs := pkInts(r, m, depth+1, tbl2)
		out := make([]float64, 0, n)
		for k := 0; k < m; k++ {
			c := runs[k] + 1
			if !(c >= 1) || float64(len(out))+c > float64(n) {
				pkfail("bad run lengths")
			}
			for j := 0; j < int(c); j++ {
				out = append(out, vals[k])
			}
		}
		if len(out) != n {
			pkfail("bad run lengths")
		}
		return out
	case 5: // DICT
		m := int(r.vi())
		if m > n || m > 65536 {
			pkfail("bad dictionary")
		}
		keys := pkInts(r, m, depth+1, tbl2)
		codes := pkInts(r, n, depth+1, tbl2)
		out := make([]float64, n)
		for i := 0; i < n; i++ {
			c := codes[i]
			if !(c >= 0 && c < float64(m)) {
				pkfail("bad dictionary code")
			}
			out[i] = keys[int(c)]
		}
		return out
	case 6: // PFOR
		mn := r.zi()
		bw := r.u8()
		ne := int(r.vi())
		if ne > n || bw > 31 {
			pkfail("bad outliers")
		}
		out := pkBpReadF(r, n, bw, mn)
		gaps := pkInts(r, ne, depth+1, tbl2)
		hi := pkInts(r, ne, depth+1, tbl2)
		lim1 := math.Ldexp(1, bw)
		p := -1
		for k := 0; k < ne; k++ {
			p += int(gaps[k]) + 1
			if !(p >= 0 && p < n) {
				pkfail("bad outlier position")
			}
			out[p] += float64(hi[k] * lim1)
		}
		return out
	}
	pkfail("unknown way")
	return nil
}

func pkALP(r *pkr, n int, tbl2 bool) []float64 {
	e, f, ne := r.u8(), r.u8(), int(r.vi())
	if e > 22 || f > e || ne > n {
		pkfail("bad decimal column")
	}
	ints := pkInts(r, n, 1, tbl2)
	out := make([]float64, n)
	for i := 0; i < n; i++ {
		out[i] = float64(ints[i]*v3F10[f]) / v3F10[e]
	}
	if ne > 0 {
		gaps := pkInts(r, ne, 1, tbl2)
		near := pkInts(r, ne, 1, tbl2)
		at := make([]int, ne)
		p := -1
		for k := 0; k < ne; k++ {
			p += int(gaps[k]) + 1
			if !(p >= 0 && p < n) {
				pkfail("bad exception position")
			}
			at[k] = p
		}
		for k := 0; k < ne; k++ {
			c, q := near[k], at[k]
			if c == 0 {
				out[q] = r.f64()
			} else {
				if !(c >= 1 && c <= 2097153) {
					pkfail("bad near miss")
				}
				z := int64(c) - 1
				var d int64
				if z%2 == 1 {
					d = -(z + 1) / 2
				} else {
					d = z / 2
				}
				out[q] = math.Float64frombits(math.Float64bits(out[q]) + uint64(d))
			}
		}
	}
	return out
}

func pkRD(r *pkr, n int, tbl2 bool) []float64 {
	p, nd := r.u8(), r.u8()
	if p < 4 || p > 16 || nd > 8 {
		pkfail("bad column")
	}
	dict := make([]uint32, nd)
	for i := range dict {
		dict[i] = uint32(r.vi())
	}
	ne := int(r.vi())
	if ne > n {
		pkfail("bad exception count")
	}
	lb := uint(32 - p)
	cw := 0
	if nd > 1 {
		cw = bits.Len32(uint32(nd - 1))
	}
	codes := pkBpRead(r, n, cw)
	hl := pkBpRead(r, n, int(lb))
	lo := pkBpRead(r, n, 32)
	front := make([]uint32, n)
	for i := 0; i < n; i++ {
		if int(codes[i]) < nd {
			front[i] = dict[codes[i]]
		}
	}
	if ne > 0 {
		gaps := pkInts(r, ne, 1, tbl2)
		q := -1
		for k := 0; k < ne; k++ {
			q += int(gaps[k]) + 1
			if !(q >= 0 && q < n) {
				pkfail("bad exception position")
			}
			front[q] = uint32(r.vi())
		}
	}
	out := make([]float64, n)
	for i := 0; i < n; i++ {
		out[i] = math.Float64frombits(uint64(front[i]<<lb|hl[i])<<32 | uint64(lo[i]))
	}
	return out
}

func pkFDict(r *pkr, n int, tbl2 bool) []float64 {
	m := int(r.vi())
	if m > n || m > 65536 {
		pkfail("bad dictionary")
	}
	keys := make([]float64, m)
	for i := range keys {
		keys[i] = r.f64()
	}
	codes := pkInts(r, n, 1, tbl2)
	out := make([]float64, n)
	for i := 0; i < n; i++ {
		c := codes[i]
		if !(c >= 0 && c < float64(m)) {
			pkfail("bad dictionary code")
		}
		out[i] = keys[int(c)]
	}
	return out
}

func pkPlanes(r *pkr, n int, tbl2 bool) []float64 {
	variant := r.u8()
	if variant > 1 {
		pkfail("bad column")
	}
	var planes [8][]byte
	for b := 0; b < 8; b++ {
		mode := r.u8()
		switch mode {
		case 1:
			v := byte(r.u8())
			pl := make([]byte, n)
			for i := range pl {
				pl[i] = v
			}
			planes[b] = pl
		case 0:
			planes[b] = r.bytes(uint64(n))
		case 2, 3:
			t := pkReadTable(r, tbl2)
			pl := pkRans(r.bytes(r.vi()), n, t, tbl2)
			if mode == 3 {
				for i := 1; i < n; i++ {
					pl[i] += pl[i-1]
				}
			}
			planes[b] = pl
		default:
			pkfail("bad column")
		}
	}
	out := make([]float64, n)
	var prev uint64
	for i := 0; i < n; i++ {
		var x uint64
		for b := 7; b >= 0; b-- {
			x = x<<8 | uint64(planes[b][i])
		}
		if variant == 1 {
			x ^= prev
			prev = x
		}
		out[i] = math.Float64frombits(x)
	}
	return out
}

func pkChunk(r *pkr, n int, tbl2 bool) []float64 {
	switch r.u8() {
	case 0:
		return pkInts(r, n, 0, tbl2)
	case 1:
		return pkALP(r, n, tbl2)
	case 2:
		return pkRD(r, n, tbl2)
	case 4:
		return pkFDict(r, n, tbl2)
	case 5:
		return pkPlanes(r, n, tbl2)
	case 3:
		out := make([]float64, n)
		for i := range out {
			out[i] = r.f64()
		}
		return out
	}
	pkfail("unknown way")
	return nil
}

// pkColumn: the numbers of a memory-compression 2.x picker column (unpackRun in picker.js)
func pkColumn(u []byte, count int) []float64 {
	r := &pkr{b: u}
	n := int(r.vi())
	c := int(r.vi())
	tbl2 := c > pkTblMark
	if tbl2 {
		c -= pkTblMark
	}
	if n != count || c < 1 || c > 1048576 {
		pkfail("the data does not match the column")
	}
	out := make([]float64, 0, n)
	for i := 0; i < n; i += c {
		ln := r.vi()
		c2 := c
		if n-i < c2 {
			c2 = n - i
		}
		blk := pkChunk(&pkr{b: r.bytes(ln)}, c2, tbl2)
		if len(blk) != c2 {
			pkfail("bad block")
		}
		out = append(out, blk...)
	}
	return out
}
