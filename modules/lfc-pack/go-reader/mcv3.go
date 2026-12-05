// Copyright (c) 2026 LFC Foundry. MIT License.
package main

// 'M' columns (lfc-pack 0.27.0): memory-compression's V3 number format, read only. A port of decodePage, decode and expand in
// modules/memory-compression/src/v3.js; every step is float64 arithmetic in the same order as the JavaScript, so the values are bit-identical.

import (
	"encoding/binary"
	"math"
	"math/bits"
	"strconv"
)

const v3Mark = 4194304

var v3F10, v3IF10 [23]float64

func init() {
	for i := 0; i <= 22; i++ {
		v3F10[i], _ = strconv.ParseFloat("1e"+strconv.Itoa(i), 64)
		v3IF10[i], _ = strconv.ParseFloat("1e-"+strconv.Itoa(i), 64)
	}
}

type v3r struct {
	b []byte
	p int
}

func (r *v3r) u8() int {
	if r.p >= len(r.b) {
		fail("M column cut off")
	}
	r.p++
	return int(r.b[r.p-1])
}

func (r *v3r) vi() uint64 {
	var x, m uint64 = 0, 1
	for k := 0; ; k++ {
		if r.p >= len(r.b) || k > 8 {
			fail("M column cut off")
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

func (r *v3r) zi() float64 {
	z := r.vi()
	if z%2 == 1 {
		return -float64((z + 1) / 2)
	}
	return float64(z / 2)
}

func (r *v3r) f64() float64 {
	if r.p+8 > len(r.b) {
		fail("M column cut off")
	}
	v := math.Float64frombits(binary.LittleEndian.Uint64(r.b[r.p:]))
	r.p += 8
	return v
}

func (r *v3r) sub(n uint64) []byte {
	if uint64(len(r.b)-r.p) < n {
		fail("M column cut off")
	}
	s := r.b[r.p : r.p+int(n)]
	r.p += int(n)
	return s
}

// bits least significant first
type v3bits struct {
	b   []byte
	pos uint
}

func (br *v3bits) get(nb uint) uint64 {
	if nb == 0 {
		return 0
	}
	i := br.pos >> 3
	var w [16]byte
	if int(i) < len(br.b) {
		copy(w[:], br.b[i:])
	}
	lo := binary.LittleEndian.Uint64(w[:8])
	hi := binary.LittleEndian.Uint64(w[8:])
	o := br.pos & 7
	v := lo >> o
	if o > 0 {
		v |= hi << (64 - o)
	}
	br.pos += nb
	return v & (1<<nb - 1)
}

// latents: bins plus 4-way tANS in batches of 256
func v3decode(u []byte) []float64 {
	r := &v3r{b: u}
	n := r.vi()
	if n > 1<<21 {
		fail("M column: bad count")
	}
	out := make([]float64, n)
	if n == 0 {
		return out
	}
	K := int(r.vi())
	L := r.u8()
	if K < 1 || K > 4096 || L < 1 || L > 12 {
		fail("M column: bad bins")
	}
	lo := make([]float64, K)
	ob := make([]uint, K)
	prev := 0.0
	for k := 0; k < K; k++ {
		lo[k] = prev + float64(r.vi())
		ob[k] = uint(r.u8())
		if ob[k] > 53 {
			fail("M column: bad bins")
		}
		prev = lo[k] + 1
	}
	if K == 1 {
		br := &v3bits{b: u[r.p:]}
		for i := range out {
			out[i] = lo[0] + float64(br.get(ob[0]))
		}
		return out
	}
	wt := make([]int, K)
	tot := 0
	for k := range wt {
		wt[k] = int(r.vi()) + 1
		tot += wt[k]
	}
	if tot != 1<<L {
		fail("M column: bad weights")
	}
	T := 1 << L
	sym := make([]int, T)
	step, mask, p := (T>>1)+(T>>3)+3, T-1, 0
	for s := 0; s < K; s++ {
		for k := 0; k < wt[s]; k++ {
			sym[p] = s
			p = (p + step) & mask
		}
	}
	if p != 0 {
		fail("M column: bad table")
	}
	nxt := append([]int(nil), wt...)
	ts, tn, tb := make([]int, T), make([]uint, T), make([]int, T)
	for x0 := 0; x0 < T; x0++ {
		s := sym[x0]
		x := nxt[s]
		nxt[s]++
		nb := uint(L - (bits.Len(uint(x)) - 1))
		ts[x0], tn[x0], tb[x0] = s, nb, (x<<nb)-T
	}
	br := &v3bits{b: u[r.p:]}
	var xs [4]int
	for j := range xs {
		xs[j] = int(br.get(uint(L)))
	}
	var bi [256]int
	for b0 := 0; b0 < int(n); b0 += 256 {
		b1 := b0 + 256
		if b1 > int(n) {
			b1 = int(n)
		}
		for i := b0; i < b1; i++ {
			j := i & 3
			x := xs[j]
			bi[i-b0] = ts[x]
			xs[j] = tb[x] + int(br.get(tn[x]))
		}
		for i := b0; i < b1; i++ {
			k := bi[i-b0]
			out[i] = lo[k] + float64(br.get(ob[k]))
		}
	}
	if br.pos > uint(len(u)-r.p)*8 {
		fail("M column cut off")
	}
	return out
}

func v3scl(v float64, e, f, dv int) float64 {
	if dv != 0 {
		return v * v3F10[f] / v3F10[e]
	}
	return v * v3F10[f] * v3IF10[e]
}

func v3expand(mode int, base, g, dmin, d1 float64, lat []float64, n int, out []float64) {
	if n > len(lat)+2 || (mode == 0 && n > len(lat)) {
		fail("M column: too few values")
	}
	switch mode {
	case 0:
		for i := 0; i < n; i++ {
			out[i] = base + g*lat[i]
		}
	case 1:
		v := base
		if n > 0 {
			out[0] = v
		}
		for i := 1; i < n; i++ {
			v += g*lat[i-1] + dmin
			out[i] = v
		}
	default:
		v, d := base, d1
		if n > 0 {
			out[0] = v
		}
		if n > 1 {
			v += d
			out[1] = v
		}
		for i := 2; i < n; i++ {
			d += g*lat[i-2] + dmin
			v += d
			out[i] = v
		}
	}
}

func v3exc(r *v3r) ([]int, []float64) {
	ne := int(r.vi())
	pos, raw := make([]int, 0, ne), make([]float64, 0, ne)
	pp := -1
	for k := 0; k < ne; k++ {
		pp += int(r.vi()) + 1
		pos = append(pos, pp)
		raw = append(raw, r.f64())
	}
	return pos, raw
}

func v3need(a []float64, n int) {
	if len(a) < n {
		fail("M column: too few values")
	}
}

func v3setExc(out []float64, pos []int, raw []float64) {
	for k, p := range pos {
		if p < 0 || p >= len(out) {
			fail("M column: bad exception")
		}
		out[p] = raw[k]
	}
}

func v3page(u []byte, n int) []float64 {
	r := &v3r{b: u}
	kind := r.u8()
	out := make([]float64, n)
	switch kind {
	case 2:
		for i := range out {
			out[i] = r.f64()
		}
		return out
	case 9:
		return v3ctx(r, u, n, out)
	case 5, 7:
		isAlp := r.u8()
		e7, f := 0, 0
		if isAlp != 0 {
			e7 = r.u8()
			f = r.u8()
		}
		e, dv := e7&127, e7>>7
		if e > 22 || f > 22 {
			fail("M column: bad exponent")
		}
		pos, raw := v3exc(r)
		if kind == 5 {
			nn := int(r.vi())
			mode := r.u8()
			base, g, dmin := r.zi(), float64(r.vi()), r.zi()
			d1 := 0.0
			if mode == 2 {
				d1 = r.zi()
			}
			lat := v3decode(r.sub(r.vi()))
			dist := v3decode(r.sub(r.vi()))
			v3need(dist, n)
			nv := make([]float64, nn)
			v3expand(mode, base, g, dmin, d1, lat, nn, nv)
			k := 0
			for i := 0; i < n; i++ {
				if d := int(dist[i]); d != 0 {
					if d > i {
						fail("M column: bad lookback")
					}
					out[i] = out[i-d]
				} else {
					if k >= nn {
						fail("M column: too few values")
					}
					out[i] = nv[k]
					k++
				}
			}
		} else {
			mk := r.u8()
			if mk > 22 {
				fail("M column: bad multiple")
			}
			mb := v3F10[mk]
			q := v3page(r.sub(r.vi()), n)
			rr := v3decode(r.sub(r.vi()))
			v3need(rr, n)
			for i := 0; i < n; i++ {
				out[i] = q[i]*mb + rr[i]
			}
		}
		if isAlp != 0 {
			for i := range out {
				out[i] = v3scl(out[i], e, f, dv)
			}
		}
		v3setExc(out, pos, raw)
		return out
	case 6:
		R := int(r.vi())
		if R < 1 || R > n {
			fail("M column: bad runs")
		}
		vals := v3page(r.sub(r.vi()), R)
		lens := v3decode(r.sub(r.vi()))
		v3need(lens, R)
		o := 0
		for k := 0; k < R; k++ {
			e := o + int(lens[k]) + 1
			if e > n {
				fail("M column: bad runs")
			}
			for ; o < e; o++ {
				out[o] = vals[k]
			}
		}
		if o != n {
			fail("M column: bad runs")
		}
		return out
	case 3:
		D := int(r.vi())
		if D < 1 || D > n {
			fail("M column: bad dictionary")
		}
		keys := v3page(r.sub(r.vi()), D)
		idx := v3decode(r.sub(r.vi()))
		v3need(idx, n)
		for i := 0; i < n; i++ {
			k := int(idx[i])
			if k >= D {
				fail("M column: bad dictionary")
			}
			out[i] = keys[k]
		}
		return out
	case 0, 1:
	default:
		fail("M column: unknown page kind %d", kind)
	}
	e7, f := 0, 0
	if kind == 1 {
		e7 = r.u8()
		f = r.u8()
	}
	e, dv := e7&127, e7>>7
	if e > 22 || f > 22 {
		fail("M column: bad exponent")
	}
	mode := r.u8()
	base, g, dmin := r.zi(), float64(r.vi()), r.zi()
	d1 := 0.0
	if mode == 2 {
		d1 = r.zi()
	}
	pos, raw := v3exc(r)
	lat := v3decode(r.sub(r.vi()))
	v3expand(mode, base, g, dmin, d1, lat, n, out)
	if mk := r.u8(); mk != 0 {
		if mk > 22 {
			fail("M column: bad multiple")
		}
		mb := v3F10[mk]
		rr := v3decode(r.sub(r.vi()))
		v3need(rr, n)
		for i := 0; i < n; i++ {
			out[i] = out[i]*mb + rr[i]
		}
	}
	if kind == 1 {
		for i := range out {
			out[i] = v3scl(out[i], e, f, dv)
		}
	}
	v3setExc(out, pos, raw)
	return out
}

// v3column: vi(count), vi(mark), then per page vi(bytes * 4 + f) [vi(values) when f is 1] and the page bytes
func v3column(u []byte, n int) []float64 {
	r := &v3r{b: u}
	if int(r.vi()) != n || r.vi() != v3Mark {
		fail("M column: bad header")
	}
	out := make([]float64, 0, n)
	for i := 0; i < n; {
		x := r.vi()
		ln, f := x/4, x%4
		var m int
		switch f {
		case 0:
			m = min(65536, n-i)
		case 2:
			m = min(16384, n-i)
		case 1:
			m = int(r.vi())
			if !(m > 65536 && m <= 1<<21 && m <= n-i && (m%65536 == 0 || m == n-i)) {
				fail("M column: bad page")
			}
		default:
			fail("M column: bad page")
		}
		if ln < 1 {
			fail("M column cut off")
		}
		out = append(out, v3page(r.sub(ln), m)...)
		i += m
	}
	if r.p != len(u) {
		fail("M column: extra data")
	}
	return out
}

// kind 9 (memory-compression 4.0.0, context tables): bins coded with 16 tables; each value's table is picked by the size group of the value
// before it in its lane. A port of decodeIP in modules/memory-compression/src/v3.js.
func v3ctx(r *v3r, u []byte, n int, out []float64) []float64 {
	const C = 16
	ord := r.u8()
	isA := r.u8()
	e7, af := 0, 0
	if isA != 0 {
		e7 = r.u8()
		af = r.u8()
	}
	if e7&127 > 22 || af > 22 {
		fail("M column: bad exponent")
	}
	mn := r.zi()
	K := int(r.vi())
	L := r.u8()
	if K < 2 || K > 4096 || L < 4 || L > 12 {
		fail("M column: bad bins")
	}
	lo := make([]float64, K)
	ob := make([]uint, K)
	prev := 0.0
	for k := 0; k < K; k++ {
		lo[k] = prev + float64(r.vi())
		ob[k] = uint(r.u8())
		if ob[k] > 53 {
			fail("M column: bad bins")
		}
		prev = lo[k] + 1
	}
	th := r.sub(C - 1)
	T := 1 << L
	TS, TN, TB := make([]int, C*T), make([]uint, C*T), make([]int, C*T)
	var pres [C]bool
	wt := make([]int, K)
	sym := make([]int, T)
	nxt := make([]int, K)
	step, mask := (T>>1)+(T>>3)+3, T-1
	for t := 0; t < C; t++ {
		if r.u8() == 0 {
			continue
		}
		pres[t] = true
		tot := 0
		for k := range wt {
			wt[k] = int(r.vi())
			tot += wt[k]
		}
		if tot != T {
			fail("M column: bad weights")
		}
		p := 0
		for s := 0; s < K; s++ {
			for k := 0; k < wt[s]; k++ {
				sym[p] = s
				p = (p + step) & mask
			}
		}
		if p != 0 {
			fail("M column: bad table")
		}
		copy(nxt, wt)
		o := t * T
		for x0 := 0; x0 < T; x0++ {
			s := sym[x0]
			x := nxt[s]
			nxt[s]++
			nb := uint(L - (bits.Len(uint(x)) - 1))
			TS[o+x0], TN[o+x0], TB[o+x0] = s, nb, (x<<nb)-T
		}
	}
	CM := make([]int, K)
	for k := 0; k < K; k++ {
		c0 := mn + lo[k]
		if ob[k] > 0 {
			c0 += math.Pow(2, float64(ob[k]-1))
		}
		ky := bits.Len64(uint64(math.Abs(c0)))
		q := 0
		for g := 0; g < C-1; g++ {
			if ky >= int(th[g]) {
				q++
			}
		}
		CM[k] = q
		lo[k] += mn
	}
	for x0 := 0; x0 < C*T; x0++ {
		if pres[x0/T] {
			TB[x0] += CM[TS[x0]] * T
		}
	}
	bs := r.sub(r.vi())
	br := &v3bits{b: bs}
	var xs [4]int
	for j := range xs {
		xs[j] = int(br.get(uint(L)))
	}
	var bi [256]int
	for b0 := 0; b0 < n; b0 += 256 {
		b1 := b0 + 256
		if b1 > n {
			b1 = n
		}
		for i := b0; i < b1; i++ {
			j := i & 3
			x := xs[j]
			bi[i-b0] = TS[x]
			xs[j] = TB[x] + int(br.get(TN[x]))
		}
		for i := b0; i < b1; i++ {
			k := bi[i-b0]
			out[i] = lo[k] + float64(br.get(ob[k]))
		}
	}
	if br.pos > uint(len(bs))*8 {
		fail("M column cut off")
	}
	if ord != 0 {
		acc := 0.0
		for i := 0; i < n; i++ {
			acc += out[i]
			out[i] = acc
		}
	}
	if isA != 0 {
		e, dv := e7&127, e7>>7
		for i := 0; i < n; i++ {
			out[i] = v3scl(out[i], e, af, dv)
		}
	}
	return out
}
