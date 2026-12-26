// Package lfcp4 reads LFCP format 4 files ("F4D1"). Written from LAYOUT-format4.md.
// Copyright (c) 2026 LFC Foundry. MIT License. Version 0.3.1 (API 0)
//
// Preview: format 4 is not final yet, so a later version may be needed for the files of the finished format.
//
//	f, err := lfcp4.Open("table.f4d")   // reads the header only
//	c, err := f.Column(2)               // reads one column
//	c.Kind[r]                           // Empty, Number, Date or Text
//
// A damaged file gives an error, never a panic and never a guess.
package lfcp4

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"iter"
	"math"
	"math/bits"
	"os"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/klauspost/compress/zstd"
)

// What a cell holds.
const (
	Empty  = 0 // no value
	Number = 1 // Num[r]
	Date   = 2 // Num[r] = seconds since 1970-01-01 00:00:00, no time zone
	Text   = 3 // Str[r], the stored bytes (normally UTF-8)
)

const maxDate = 8_640_000_000_000 // seconds, either way: the range of a date in the layout page

const rowMark = 65535 // the made-up column that marks deleted and added rows

// Column is one column, one entry per row.
type Column struct {
	Name string
	Kind []uint8
	Num  []float64 // nil when the column has no numbers or dates
	Str  []string  // nil when the column has no text

	head  *colHead
	first int64 // the table row of the first entry, when this is only a stretch of the column
	order []uint32
	own   map[uint32]string // cells whose own text is kept beside the number, by stored row
	due   []uint32          // in a stretch: its rows with a text of their own, in order
}

// Written gives a cell the way the original CSV had it: its own kept text, zeros in front or at the end, zeros after a date's seconds.
// An empty cell gives "". Any other number is given in its shortest form, as JavaScript does.
func (c *Column) Written(r int) string {
	if c.Kind[r] == Text {
		return c.Text(r)
	}
	return string(c.appendNumber(nil, r))
}

// appendNumber adds the text of a number or date cell to b.
func (c *Column) appendNumber(b []byte, r int) []byte {
	row := c.first + int64(r)
	if c.order != nil {
		row = int64(c.order[r])
	}
	switch c.Kind[r] {
	case Date:
		v := c.Num[r]
		if v != math.Floor(v) || v < -62135596800 || v >= 253402300800 {
			return appendShortest(b, v) // only an edit can make one: not a whole second, or outside the years 1 to 9999
		}
		b = appendDate(b, int64(v))
		if n := c.head.FS.at(row); n > 0 {
			b = appendZeros(append(b, '.'), n)
		}
	case Number:
		if c.own != nil && c.due == nil {
			if t, ok := c.own[uint32(row)]; ok {
				return append(b, t...)
			}
		}
		v := math.Abs(c.Num[r])
		if math.Signbit(c.Num[r]) {
			b = append(b, '-')
		}
		at := len(b)
		b = appendShortest(b, v)
		if d := c.head.DP.at(row); d > 0 && bytes.IndexByte(b[at:], 'e') < 0 && b[at] != 'I' {
			have := 0
			if dot := bytes.IndexByte(b[at:], '.'); dot >= 0 {
				have = len(b) - at - dot - 1
			} else {
				b = append(b, '.')
			}
			b = appendZeros(b, d-have)
		}
		if n := c.head.Pad.at(row) - (len(b) - at); n > 0 {
			b = appendZeros(b, n)
			copy(b[at+n:], b[at:])
			for i := range b[at : at+n] {
				b[at+i] = '0'
			}
		}
	}
	return b
}

func appendZeros(b []byte, n int) []byte {
	for ; n > 0; n-- {
		b = append(b, '0')
	}
	return b
}

// appendDate writes a second within the years 1 to 9999 as 2006-01-02 15:04:05.
func appendDate(b []byte, v int64) []byte {
	y, m, d := time.Unix(v, 0).UTC().Date()
	day := int((v%86400 + 86400) % 86400)
	two := func(sep byte, n int) { b = append(b, sep, byte('0'+n/10), byte('0'+n%10)) }
	b = append(b, byte('0'+y/1000), byte('0'+y/100%10), byte('0'+y/10%10), byte('0'+y%10))
	two('-', int(m))
	two('-', d)
	two(' ', day/3600)
	two(':', day/60%60)
	two(':', day%60)
	return b
}

func appendShortest(b []byte, v float64) []byte {
	if v < 0 {
		return appendShortest(append(b, '-'), -v)
	}
	if v < 1e15 && v == float64(int64(v)) {
		return strconv.AppendInt(b, int64(v), 10)
	}
	if math.IsInf(v, 0) {
		return append(b, "Infinity"...)
	}
	if v >= 1e-6 && v < 1e21 {
		return strconv.AppendFloat(b, v, 'f', -1, 64)
	}
	b = strconv.AppendFloat(b, v, 'e', -1, 64) // 1e-07 -> 1e-7
	if n := len(b); b[n-2] == '0' && (b[n-3] == '-' || b[n-3] == '+') {
		b[n-2] = b[n-1]
		b = b[:n-1]
	}
	return b
}

// Text gives a text cell as UTF-8. Bytes that are not UTF-8 are read as Windows-1252, the way browsers do.
func (c *Column) Text(r int) string {
	s := c.Str[r]
	if utf8.ValidString(s) {
		return s
	}
	out := make([]rune, len(s))
	for i := range out {
		b := s[i]
		out[i] = rune(b)
		if b >= 0x80 && b < 0xa0 {
			out[i] = cp1252[b-0x80]
		}
	}
	return string(out)
}

var cp1252 = [32]rune{0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
	0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178}

// File is an open format 4 file.
type File struct {
	Rows     int   // rows as a reader sees them, edits applied
	Edited   bool  // the file carries edits (they are applied)
	MaxFrame int64 // largest single piece to unsqueeze, in bytes (1 GB); a bigger one is refused
	MaxRows  int64 // most rows Column will make room for, about 17 bytes each (250 million); a tiny file can claim billions of empty rows

	r        io.ReaderAt
	closer   io.Closer
	size     int64 // of the body
	base     int64
	h        header
	dec      *zstd.Decoder
	group    int // last shared frame unsqueezed
	groupRaw []byte
	places   map[int][][]uint32 // for a key column: where each stored cell belongs, per piece
	patch    map[uint32]patchCol
	order    []uint32 // stored row for each visible row; nil = all rows in order
}

type ref [4]int64 // place, squeezed length, raw length, CRC-32 of the squeezed bytes
const noCRC = -1  // only for the header, which carries its own

type pieceRef struct {
	shared bool
	group  int
	at, n  int64
	ref    ref
}
type colHead struct {
	Name  *string    `json:"n"`
	T     *string    `json:"t"`
	F     []pieceRef `json:"f"`
	Segs  pairs      `json:"segs"`
	FK    []int64    `json:"fk"` // segments in each frame
	Words *pieceRef  `json:"words"`
	LT    string     `json:"lt"`
	W     int        `json:"W"`
	List  *pieceRef  `json:"list"`
	Ty    *int       `json:"ty"` // list of numbers: 1 = the numbers are dates
	NZ    *ref       `json:"nz"` // rows whose 0 is a minus zero
	TX    *ref       `json:"tx"` // cells whose own text is kept beside the number
	FS    runs       `json:"fs"` // zeros after a date's seconds
	Pad   runs       `json:"pad"`
	DP    runs       `json:"dp"`
	RO    *int       `json:"ro"` // the cells are stored in the order of this column's codes; -1: only in the one-block form
	RC    *recipe    `json:"rc"` // worked out from other columns; the frames hold what the recipe gets wrong
}
type header struct {
	F4     int             `json:"f4"`
	Rows   *int64          `json:"rows"`
	Cols   []colHead       `json:"cols"`
	Groups []ref           `json:"groups"`
	Need   []string        `json:"need"`
	RP     []int64         `json:"rp"` // rows of each piece, when cells are reordered
	More   json.RawMessage `json:"more"`
	Ed     *struct {
		V     *int `json:"v"`
		Patch *ref `json:"patch"`
		Hist  *ref `json:"hist"`
	} `json:"ed"`
}
type patchCol struct {
	rows []uint32
	vals []value
}
type value struct {
	kind uint8 // Empty, Number, Text, or own
	num  float64
	str  string
}

const own = 255

func bad(f string, a ...any) error { return fmt.Errorf("damaged file: "+f, a...) }

// whole reads the usual spelling of a list of whole numbers, [12,0,7], and returns what comes after it. For any other
// spelling ok is false and encoding/json decides; for these short lists it takes many times longer.
func whole(b []byte, to []int64) (a []int64, rest []byte, ok bool) {
	if len(b) == 0 || b[0] != '[' {
		return nil, nil, false
	}
	for b = b[1:]; ; b = b[1:] {
		i, x := 0, int64(0)
		for ; i < len(b) && i < 16 && b[i] >= '0' && b[i] <= '9'; i++ {
			x = x*10 + int64(b[i]-'0')
		}
		if i == 0 || i == 16 || i == len(b) || b[0] == '0' && i > 1 {
			return nil, nil, false
		}
		to, b = append(to, x), b[i:]
		if b[0] == ']' {
			return to, b[1:], true
		} else if b[0] != ',' {
			return nil, nil, false
		}
	}
}

func (r *ref) UnmarshalJSON(b []byte) error {
	var four [4]int64
	a, rest, ok := whole(b, four[:0])
	if !ok || len(rest) > 0 {
		a = nil
		if json.Unmarshal(b, &a) != nil {
			a = nil
		}
	}
	if len(a) != 4 || a[0] < 0 || a[1] < 0 || a[2] < 0 || a[3] < 0 || a[3] > math.MaxUint32 {
		return errors.New("a frame's place is not four whole numbers")
	}
	copy(r[:], a)
	return nil
}

// pairs: a list of [number, number]. Go alone would fill up a short one and cut a long one.
type pairs [][2]int64

func (d *pairs) UnmarshalJSON(b []byte) error {
	*d = nil
	for rest, ok := b, len(b) > 1 && b[1] == '['; ok; {
		var two [2]int64
		var a []int64
		if a, rest, ok = whole(rest[1:], two[:0]); !ok || len(a) != 2 || len(rest) == 0 {
			break
		}
		*d = append(*d, [2]int64(a))
		if len(rest) == 1 && rest[0] == ']' {
			return nil
		}
		ok = rest[0] == ','
	}
	var a [][]int64
	if json.Unmarshal(b, &a) != nil {
		return errors.New("a list of number pairs is something else")
	}
	*d = make(pairs, len(a))
	for i, x := range a {
		if len(x) != 2 {
			return errors.New("a list of number pairs is something else")
		}
		(*d)[i] = [2]int64(x)
	}
	return nil
}

// runs: [first row, value], in row order: how the original text was written from that row on
type runs [][2]int64

func (d *runs) UnmarshalJSON(b []byte) error {
	var one int64
	if b[0] != '[' && json.Unmarshal(b, &one) == nil {
		*d = runs{{0, one}}
	} else if (*pairs)(d).UnmarshalJSON(b) != nil {
		return errors.New("a column's writing style is not described")
	}
	for i, x := range *d {
		if x[1] < 0 || x[1] > 30 || x[0] < 0 || i > 0 && x[0] <= (*d)[i-1][0] {
			return errors.New("a column's writing style is out of range")
		}
	}
	return nil
}

func (d runs) at(row int64) int {
	i := sort.Search(len(d), func(i int) bool { return d[i][0] > row })
	if i == 0 {
		return 0
	}
	return int(d[i-1][1])
}

func (p *pieceRef) UnmarshalJSON(b []byte) error {
	var a []json.RawMessage
	if json.Unmarshal(b, &a) != nil || len(a) == 0 {
		return errors.New("a frame's place is not a list")
	}
	if len(a) == 4 && string(a[0]) == `"g"` {
		var g int
		if json.Unmarshal(a[1], &g) != nil || json.Unmarshal(a[2], &p.at) != nil || json.Unmarshal(a[3], &p.n) != nil || g < 0 || p.at < 0 || p.n < 0 {
			return errors.New("a shared frame's place is not whole numbers")
		}
		p.shared, p.group = true, g
		return nil
	}
	return p.ref.UnmarshalJSON(b)
}

// Open opens a file from disk.
func Open(name string) (*File, error) {
	o, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	st, err := o.Stat()
	if err == nil {
		var f *File
		if f, err = New(o, st.Size()); err == nil {
			f.closer = o
			return f, nil
		}
	}
	o.Close()
	return nil, err
}

// Close closes a file opened with Open.
func (f *File) Close() error {
	f.dec.Close()
	if f.closer != nil {
		return f.closer.Close()
	}
	return nil
}

// New reads the header of a file held anywhere.
func New(r io.ReaderAt, size int64) (*File, error) {
	var b [12]byte
	if size < 12 {
		return nil, errors.New("not an LFCP format 4 file")
	}
	if err := readAt(r, b[:], 0); err != nil {
		return nil, err
	}
	if string(b[:4]) != "F4D1" {
		return nil, errors.New("not an LFCP format 4 file")
	}
	hz, hj := int64(binary.LittleEndian.Uint32(b[4:])), int64(binary.LittleEndian.Uint32(b[8:]))
	dec, err := zstd.NewReader(nil, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxMemory(1<<32))
	if err != nil {
		return nil, err
	}
	f := &File{r: r, base: 12, size: size - 12, dec: dec, group: -1, MaxFrame: 1 << 30, MaxRows: 250e6}
	if hj > 1<<26 {
		return nil, bad("the header claims an impossible size")
	}
	j, err := f.frame(ref{0, hz, hj, noCRC})
	if err != nil {
		return nil, fmt.Errorf("header: %w", err)
	}
	// the checksum is the last key and covers everything before its comma
	m := endCRC.FindSubmatchIndex(j)
	if m == nil {
		return nil, bad("the header has no checksum at its end")
	}
	if want, _ := strconv.ParseUint(string(j[m[2]:m[3]]), 10, 64); uint64(crc32.ChecksumIEEE(j[:m[0]])) != want {
		return nil, bad("the header does not match its checksum")
	}
	if j, err = tidy(j); err != nil {
		return nil, bad("header: %v", err)
	}
	err = json.Unmarshal(j, &f.h)
	if err != nil || !f.h.known() {
		if err := newer(j); err != nil {
			return nil, err
		}
		return nil, bad("header: %v", err)
	}

	f.base, f.size = 12+hz, size-12-hz
	h := &f.h
	if h.Rows == nil || *h.Rows < 0 || *h.Rows > math.MaxUint32 {
		return nil, bad("row count missing or out of range")
	}
	if h.Cols == nil || len(h.Cols) == 0 && *h.Rows > 0 {
		return nil, bad("columns are missing")
	}
	for i := range h.Groups {
		if err := f.inFile(&h.Groups[i]); err != nil {
			return nil, err
		}
	}
	if h.Ed != nil {
		if err := f.inFile(h.Ed.Patch, h.Ed.Hist); err != nil {
			return nil, err
		}
	}
	for i := range h.Cols {
		if err := f.checkHead(i); err != nil {
			return nil, err
		}
	}
	if err := f.checkOrder(); err != nil {
		return nil, err
	}
	for i := range h.Cols {
		if err := f.checkRecipe(i); err != nil {
			return nil, err
		}
	}
	f.Rows = int(*h.Rows)
	if h.Ed != nil {
		if h.Ed.V == nil {
			return nil, bad("the edits are not described")
		}
		if *h.Ed.V != 1 {
			return nil, fmt.Errorf("this file needs a newer reader (edits version %d)", *h.Ed.V)
		}
		if h.Ed.Patch != nil {
			if err := f.readPatch(); err != nil {
				return nil, err
			}
		}
	}
	return f, nil
}

// known says whether this reader knows everything the header needs.
func (h *header) known() bool {
	if h.F4 != 1 || slices.ContainsFunc(h.Need, func(n string) bool { return n != "ed" && n != "ro" && n != "rc" }) {
		return false
	}
	return !slices.ContainsFunc(h.Cols, func(c colHead) bool { return c.T == nil || *c.T != "packed" && *c.T != "list" })
}

// newer looks at a header that could not be used: first the parts that say a newer reader is needed, so such a file is never called damaged.
func newer(j []byte) error {
	var first struct {
		F4   *int              `json:"f4"`
		Need []string          `json:"need"`
		Cols []json.RawMessage `json:"cols"`
	}
	var version struct {
		F4 *int `json:"f4"`
	}
	if json.Unmarshal(j, &version) != nil || version.F4 == nil {
		return bad("the header is not a format 4 header")
	}
	if *version.F4 != 1 {
		return fmt.Errorf("this file needs a newer reader (f4 = %d)", *version.F4)
	}
	if err := json.Unmarshal(j, &first); err != nil {
		return bad("header: %v", err)
	}
	for _, n := range first.Need {
		if n != "ed" && n != "ro" && n != "rc" {
			return fmt.Errorf("this file needs a newer reader (%s)", n)
		}
	}
	for i, b := range first.Cols {
		var c struct {
			T *string `json:"t"`
		}
		if json.Unmarshal(b, &c) != nil || c.T == nil {
			return bad("column %d is not described", i)
		}
		if *c.T != "packed" && *c.T != "list" {
			return fmt.Errorf("this file needs a newer reader (column kind %q)", *c.T)
		}
	}
	return nil
}

// level names the keys of one kind of header object, and the kind of the objects inside them.
type level map[string]level

var headerKeys = level{"f4": nil, "rows": nil, "groups": nil, "need": nil, "rp": nil, "more": nil,
	"ed": {"v": nil, "patch": nil, "hist": nil},
	"cols": {"n": nil, "t": nil, "f": nil, "segs": nil, "fk": nil, "words": nil, "lt": nil, "W": nil, "list": nil, "ty": nil, "nz": nil, "tx": nil, "fs": nil, "pad": nil, "dp": nil, "ro": nil,
		"rc": {"k": nil, "a": nil, "c": nil, "d": nil, "e": nil, "t": nil}}}

// foldKey is the form in which encoding/json compares keys: no capitals, and two odd letters count as s and k.
func foldKey(k string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r >= 'A' && r <= 'Z':
			return r + 32
		case r == 0x17f:
			return 's'
		case r == 0x212a:
			return 'k'
		}
		return r
	}, k)
}

// tidy makes the header safe for encoding/json, which takes "ROWS" for "rows", lets a repeated key win and reads null as 0.
// It refuses keys that repeat or differ only in capitals, and null inside a list (but not in the parts of a recipe),
// and leaves out what a reader ignores: unknown keys, and keys that are null, which count as missing. "more" is kept as it is.
func tidy(j []byte) ([]byte, error) {
	if !utf8.Valid(j) || !json.Valid(j) {
		return nil, errors.New("not readable")
	}
	i, out := 0, make([]byte, 0, len(j))
	next := func() byte { // the next byte that is not a space
		for j[i] == ' ' || j[i] == '\t' || j[i] == '\n' || j[i] == '\r' {
			i++
		}
		return j[i]
	}
	skip := func() []byte { // steps over one value (j is known to be right)
		next()
		for from, depth := i, 0; ; {
			switch c := j[i]; c {
			case '"':
				for i++; j[i] != '"'; i++ {
					if j[i] == '\\' {
						i++
					}
				}
				i++
			case '[', '{':
				depth++
				i++
			case ']', '}':
				depth--
				i++
			case ',', ':', ' ', '\t', '\n', '\r':
				i++
			default:
				for i < len(j) && strings.IndexByte(",:]} \t\n\r", j[i]) < 0 {
					i++
				}
			}
			if depth == 0 {
				return j[from:i]
			}
		}
	}
	var value func(l level, nulls bool) error
	value = func(l level, nulls bool) error {
		switch c := next(); {
		case c == '[':
			i++
			out = append(out, '[')
			for next() != ']' {
				if j[i] == ',' {
					i++
					out = append(out, ',')
				}
				if next() == 'n' && !nulls {
					return errors.New("a list holds null")
				}
				if err := value(l, false); err != nil {
					return err
				}
			}
			i++
			out = append(out, ']')
		case c == '{' && l != nil:
			i++
			out = append(out, '{')
			var seen []string
			var many map[string]bool
			for next() != '}' {
				if j[i] == ',' {
					i++
				}
				raw := skip()
				key := string(raw[1 : len(raw)-1])
				if strings.IndexByte(key, '\\') >= 0 {
					if err := json.Unmarshal(raw, &key); err != nil {
						return err
					}
				}
				f := foldKey(key)
				if many == nil && slices.Contains(seen, f) || many[f] {
					return fmt.Errorf("the key %q is there twice, perhaps in other capitals", key)
				}
				if seen = append(seen, f); len(seen) == 50 { // a map costs more than looking through a few
					many = map[string]bool{}
					for _, k := range seen {
						many[k] = true
					}
				} else if many != nil {
					many[f] = true
				}
				next()
				i++ // the colon
				if in, known := l[key]; !known || next() == 'n' {
					skip()
				} else {
					if out[len(out)-1] != '{' {
						out = append(out, ',')
					}
					out = append(append(out, raw...), ':')
					if key == "more" {
						out = append(out, skip()...)
					} else if err := value(in, key == "a"); err != nil {
						return err
					}
				}
			}
			i++
			out = append(out, '}')
		default:
			out = append(out, skip()...)
		}
		return nil
	}
	err := value(headerKeys, false)
	return out, err
}

var endCRC = regexp.MustCompile(`,"crc":(\d{1,10})\}$`)

// inFile checks a frame's place against the file, so a file that is cut off is refused at once.
func (f *File) inFile(rs ...*ref) error {
	for _, r := range rs {
		if r == nil {
			continue
		}
		if r[1] > f.size || r[0] > f.size-r[1] {
			return bad("the file is cut off (a piece ends past the end of the file)")
		}
	}
	return nil
}

func (f *File) checkHead(i int) error {
	c := &f.h.Cols[i]
	if c.Name == nil || c.F == nil {
		return bad("column %d is not described", i)
	}
	if err := f.inFile(c.NZ, c.TX); err != nil {
		return err
	}
	size := func(p *pieceRef) (int64, error) { // the piece's length, once its place is known to be possible
		n, z := p.n, int64(0)
		if !p.shared {
			if err := f.inFile(&p.ref); err != nil {
				return 0, err
			}
			n, z = p.ref[2], p.ref[1]
		} else {
			if p.group >= len(f.h.Groups) {
				return 0, bad("column %d points at a shared frame that is not there", i)
			}
			g := f.h.Groups[p.group]
			z = g[1]
			if n > g[2] || p.at > g[2]-n {
				return 0, bad("a shared piece ends past its frame")
			}
		}
		if z > f.size || n > z*32768 {
			return 0, bad("column %d has a piece with an impossible size", i)
		}
		return n, nil
	}
	for _, p := range []*pieceRef{c.Words, c.List} {
		if p != nil {
			if _, err := size(p); err != nil {
				return err
			}
		}
	}
	var raw int64 // what the frames hold in all, going by the header; Column checks that it is true
	for k := range c.F {
		n, err := size(&c.F[k])
		if err != nil {
			return err
		}
		if raw += n; raw > 1<<50 {
			return bad("column %d has a piece with an impossible size", i)
		}
	}
	if rows := *f.h.Rows; *c.T == "packed" && raw < (rows+1023)/1024*16 || *c.T == "list" && raw != rows*int64(c.W) {
		return bad("column %d cannot hold %d rows", i, rows)
	}
	switch *c.T {
	case "packed":
		n := int64(0)
		for _, s := range c.Segs {
			if s[0] < 0 || s[0] > *f.h.Rows || s[1] < 0 || s[1] > 4 {
				return bad("column %d has a segment with impossible rows or type", i)
			}
			if n += s[0]; n > *f.h.Rows {
				break
			}
		}
		if n != *f.h.Rows {
			return bad("column %d has %d rows, the table has %d", i, n, *f.h.Rows)
		}
		if len(c.Segs) == 0 && c.Segs == nil {
			return bad("column %d has no segment list", i)
		}
	case "list":
		if c.W < 1 || c.W > 4 || c.List == nil || c.LT != "n" && c.LT != "s" {
			return bad("column %d has a broken value list entry", i)
		}
		if c.Ty != nil && (*c.Ty != 1 || c.LT != "n") {
			return fmt.Errorf("this file needs a newer reader (value list type %d)", *c.Ty)
		}
	}
	return nil
}

func readAt(r io.ReaderAt, b []byte, at int64) error {
	n, err := r.ReadAt(b, at)
	if n == len(b) {
		return nil
	}
	if err == io.EOF {
		return bad("the file is cut off")
	}
	return err
}

// oneFrame tells whether z is exactly one whole zstd frame that says it holds raw bytes: nothing cut off, nothing after it.
func oneFrame(z []byte, raw int64) bool {
	n := len(z)
	if n < 9 || binary.LittleEndian.Uint32(z) != 0xFD2FB528 {
		return false
	}
	d := z[4]
	single, wide := d>>5&1, d>>6
	if single == 0 && wide == 0 {
		return false
	}
	at, size := 6-int(single)+[]int{0, 1, 2, 4}[d&3], 1<<wide
	if at+size > n {
		return false
	}
	var told [8]byte
	copy(told[:], z[at:at+size])
	v := binary.LittleEndian.Uint64(told[:])
	if size == 2 {
		v += 256
	}
	if v != uint64(raw) {
		return false
	}
	for at += size; at+3 <= n; {
		b := int(z[at]) | int(z[at+1])<<8 | int(z[at+2])<<16
		at += 3 + b>>3
		if b>>1&3 == 1 {
			at += 1 - b>>3
		}
		if b>>1&3 == 3 {
			return false
		}
		if b&1 == 1 {
			return at+int(d>>2&1)*4 == n
		}
	}
	return false
}

// frame reads and unsqueezes one zstd frame, checking its sizes before reserving room.
func (f *File) frame(r ref) ([]byte, error) {
	if r[1] > f.size || r[0] > f.size-r[1] {
		return nil, bad("the file is cut off (a piece ends past the end of the file)")
	}
	if r[2] > r[1]*32768 || r[2] > f.MaxFrame {
		return nil, bad("a piece claims an impossible size (%d bytes from %d)", r[2], r[1])
	}
	z := make([]byte, r[1])
	if err := readAt(f.r, z, f.base+r[0]); err != nil {
		return nil, err
	}
	if r[3] >= 0 && int64(crc32.ChecksumIEEE(z)) != r[3] {
		return nil, bad("a piece does not match its checksum")
	}
	if !oneFrame(z, r[2]) {
		return nil, bad("a squeezed piece is not one whole zstd frame of the size the header says")
	}
	out, err := f.dec.DecodeAll(z, make([]byte, 0, r[2]))
	if err != nil {
		return nil, bad("a squeezed piece cannot be read (%v)", err)
	}
	if int64(len(out)) != r[2] {
		return nil, bad("a piece has %d bytes, the header says %d", len(out), r[2])
	}
	return out, nil
}

func (f *File) piece(p pieceRef) ([]byte, error) {
	if !p.shared {
		return f.frame(p.ref)
	}
	if f.group != p.group {
		b, err := f.frame(f.h.Groups[p.group])
		if err != nil {
			return nil, err
		}
		f.group, f.groupRaw = p.group, b
	}
	n := int64(len(f.groupRaw))
	if p.n > n || p.at > n-p.n {
		return nil, bad("a shared piece ends past its frame")
	}
	return f.groupRaw[p.at : p.at+p.n], nil
}

// Names lists the column names in table order.
func (f *File) Names() []string {
	out := make([]string, len(f.h.Cols))
	for i, c := range f.h.Cols {
		out[i] = *c.Name
	}
	return out
}

var typeNames = [5]string{"whole numbers", "dates", "numbers", "words", "text"}

// Describe says in a few words how a column is stored.
func (f *File) Describe(i int) string {
	c := f.h.Cols[i]
	if c.RC != nil {
		return typeNames[*c.RC.T] + ", worked out from other columns"
	}
	if *c.T == "list" {
		return map[string]string{"n": "number list", "s": "text list"}[c.LT]
	}
	seen, s := [5]bool{}, ""
	for _, g := range c.Segs {
		if g[0] > 0 && !seen[g[1]] {
			seen[g[1]] = true
			if s != "" {
				s += " + "
			}
			s += typeNames[g[1]]
		}
	}
	return s
}

var stretch = 1 << 16 // WriteCSV reads at most this many rows at a time

// WriteCSV writes the table as CSV, every cell the way the original file had it. An unedited table is read a stretch of rows at a time,
// so it needs far less memory than the whole table. All checksums are checked before the first byte is written; a file that is wrong in
// another way can fail later, so do not use what was written when WriteCSV returns an error.
func (f *File) WriteCSV(w io.Writer) error {
	var b []byte
	for i, n := range f.Names() {
		if i > 0 {
			b = append(b, ',')
		}
		b = appendQuoted(b, n)
	}
	b = append(b, '\n')
	cols := make([]*Column, len(f.h.Cols))
	rows := func(n int) error {
		for r := 0; r < n; r++ {
			for i, c := range cols {
				if i > 0 {
					b = append(b, ',')
				}
				switch k := c.Kind[r]; {
				case k == Text:
					b = appendQuoted(b, c.Text(r))
				case k == Number && c.own != nil:
					row := uint32(c.first + int64(r))
					for len(c.due) > 0 && c.due[0] < row {
						c.due = c.due[1:]
					}
					switch {
					case c.due == nil: // not a stretch
						b = appendQuoted(b, c.Written(r))
					case len(c.due) > 0 && c.due[0] == row:
						b = appendQuoted(b, c.own[row])
					default:
						b = c.appendNumber(b, r)
					}
				case k != Empty:
					b = c.appendNumber(b, r)
				}
			}
			b = append(b, '\n')
			if len(b) >= 1<<16 {
				if _, err := w.Write(b); err != nil {
					return err
				}
				b = b[:0]
			}
		}
		return nil
	}
	if f.h.Ed != nil {
		for i := range cols {
			c, err := f.Column(i)
			if err != nil {
				return err
			}
			cols[i] = c
		}
		if err := rows(f.Rows); err != nil {
			return err
		}
	} else {
		if err := f.sums(); err != nil {
			return err
		}
		from := make([]*stretches, len(cols))
		defer func() {
			for _, s := range from {
				if s != nil {
					s.stop()
				}
			}
		}()
		for i := range from {
			from[i] = f.stretches(i, true)
		}
		for at := 0; at < f.Rows; {
			n := min(f.Rows-at, stretch)
			for _, s := range from { // up to the nearest end of a stretch, so nothing has to be copied
				left, err := s.left()
				if err != nil {
					return err
				}
				n = min(n, left)
			}
			for i, s := range from {
				cols[i] = s.take(n)
			}
			if err := rows(n); err != nil {
				return err
			}
			at += n
		}
		for _, s := range from {
			if err := s.end(); err != nil {
				return err
			}
		}
	}
	_, err := w.Write(b)
	return err
}

func appendQuoted(b []byte, s string) []byte {
	plain := s != ""
	for i := 0; i < len(s) && plain; i++ {
		c := s[i]
		plain = c != ',' && c != '"' && c != '\r' && c != '\n'
	}
	if plain {
		return append(b, s...)
	}
	return append(append(append(b, '"'), strings.ReplaceAll(s, `"`, `""`)...), '"')
}

// sums checks the checksum of every piece the columns use.
func (f *File) sums() error {
	seen, buf := map[ref]bool{}, []byte(nil)
	check := func(r *ref) error {
		if r == nil || seen[*r] {
			return nil
		}
		seen[*r] = true
		if r[1] > f.size || r[0] > f.size-r[1] {
			return bad("the file is cut off (a piece ends past the end of the file)")
		}
		sum := uint32(0)
		for at, left := f.base+r[0], r[1]; left > 0; {
			if buf == nil {
				buf = make([]byte, 1<<18)
			}
			n := min(left, int64(len(buf)))
			if err := readAt(f.r, buf[:n], at); err != nil {
				return err
			}
			sum, at, left = crc32.Update(sum, crc32.IEEETable, buf[:n]), at+n, left-n
		}
		if int64(sum) != r[3] {
			return bad("a piece does not match its checksum")
		}
		return nil
	}
	piece := func(p *pieceRef) error {
		if p == nil {
			return nil
		}
		if p.shared {
			return check(&f.h.Groups[p.group])
		}
		return check(&p.ref)
	}
	for i := range f.h.Cols {
		h := &f.h.Cols[i]
		err := errors.Join(piece(h.Words), piece(h.List), check(h.NZ), check(h.TX))
		for j := range h.F {
			if err == nil {
				err = piece(&h.F[j])
			}
		}
		if err != nil {
			return fmt.Errorf("column %d: %w", i, err)
		}
	}
	return nil
}

// stretches gives a column a stretch of rows at a time. A stretch is good until the next one is asked for.
type stretches struct {
	next func() (*Column, error, bool)
	stop func()
	now  *Column
	at   int // rows of now that were given out
	out  Column
}

// left: the rows that can be given out now, at least one.
func (s *stretches) left() (int, error) {
	for s.now == nil || s.at == len(s.now.Kind) {
		c, err, ok := s.next()
		if err != nil {
			return 0, err
		}
		if !ok {
			return 0, bad("a column has too few rows")
		}
		s.now, s.at = c, 0
	}
	return len(s.now.Kind) - s.at, nil
}

func (s *stretches) take(n int) *Column {
	a, b, c := s.at, s.at+n, s.now
	s.at, s.out = b, *c
	s.out.first += int64(a)
	s.out.Kind = c.Kind[a:b]
	if c.Num != nil {
		s.out.Num = c.Num[a:b]
	}
	if c.Str != nil {
		s.out.Str = c.Str[a:b]
	}
	return &s.out
}

// end: the column must stop here, and what it checks last must be right.
func (s *stretches) end() error {
	for {
		c, err, ok := s.next()
		if err != nil {
			return err
		}
		if !ok {
			return nil
		}
		if len(c.Kind) > 0 {
			return bad("a column has too many rows")
		}
	}
}

var errStop = errors.New("stop")

// stretches of column i of an unedited table; whole: with its recipe, minus zeros and own texts, not only the stored cells.
func (f *File) stretches(i int, whole bool) *stretches {
	h, s := &f.h.Cols[i], &stretches{}
	s.next, s.stop = iter.Pull2(func(yield func(*Column, error) bool) {
		c, rows := &Column{head: h}, int64(0)
		give := func() error {
			c.first, rows = rows, rows+int64(len(c.Kind))
			if !yield(c, nil) {
				return errStop
			}
			clear(c.Str) // or the old texts stay in memory
			c.Kind, c.Num, c.Str = c.Kind[:0], c.Num[:0], c.Str[:0]
			return nil
		}
		var err error
		if *f.h.Rows > f.MaxRows {
			err = f.tooMany()
		} else if whole && h.RC != nil {
			err = f.workOutStretches(i, c, give)
		} else if whole && (h.NZ != nil || h.TX != nil) {
			err = f.markedStretches(i, c, give)
		} else if *h.T == "list" {
			err = f.listColumn(h, c, give)
		} else {
			err = f.packedColumn(h, c, give)
		}
		if err == nil && rows != *f.h.Rows {
			err = bad("it has %d rows, the table has %d", rows, *f.h.Rows)
		}
		if err != nil && err != errStop {
			yield(nil, fmt.Errorf("column %d: %w", i, err))
		}
	})
	return s
}

// markedStretches: the stored cells with the minus zeros and own texts of the column.
func (f *File) markedStretches(i int, c *Column, give func() error) error {
	h := &f.h.Cols[i]
	s := f.stretches(i, false)
	defer s.stop()
	return f.marked(h, s, c, give)
}

func (f *File) marked(h *colHead, s *stretches, c *Column, give func() error) error {
	var zeros, owned []uint32
	var own map[uint32]string
	var err error
	if h.NZ != nil {
		if zeros, err = f.minusZero(*h.NZ); err != nil {
			return err
		}
	}
	if h.TX != nil {
		if owned, own, err = f.ownTexts(*h.TX); err != nil {
			return err
		}
	}
	for at := int64(0); at < *f.h.Rows; {
		n, err := s.left()
		if err != nil {
			return err
		}
		kind, num, str := c.Kind, c.Num, c.Str // the caller's room, handed back after use
		*c = *s.take(n)
		c.own = own
		if zeros, err = c.setZeros(zeros); err == nil {
			c.due = owned
			owned, err = c.checkOwn(owned)
			c.due = c.due[: len(c.due)-len(owned) : len(c.due)-len(owned)]
		}
		if err == nil {
			err = give()
		}
		c.Kind, c.Num, c.Str = kind, num, str
		if err != nil {
			return err
		}
		at += int64(n)
	}
	if len(zeros)+len(owned) > 0 {
		return bad("a list of cells names a row past the end")
	}
	return s.end()
}

// workOutStretches: a recipe column from stretches of the columns it is made of.
func (f *File) workOutStretches(i int, c *Column, give func() error) error {
	rc := f.h.Cols[i].RC
	all := []*stretches{f.stretches(i, false)}
	defer func() {
		for _, s := range all {
			s.stop()
		}
	}()
	src := make([]*Column, len(rc.parts))
	for _, p := range rc.parts {
		if p.col >= 0 {
			all = append(all, f.stretches(p.col, false))
		}
	}
	done, at := &stretches{}, int64(0)
	done.next = func() (*Column, error, bool) {
		if at == *f.h.Rows {
			for _, s := range all {
				if err := s.end(); err != nil {
					return nil, err, false
				}
			}
			return nil, nil, false
		}
		n := 1 << 16
		for _, s := range all {
			left, err := s.left()
			if err != nil {
				return nil, err, false
			}
			n = min(n, left)
		}
		k := 1
		for j, p := range rc.parts {
			if p.col >= 0 {
				src[j] = all[k].take(n)
				k++
			}
		}
		out, err := rc.workOut(src, all[0].take(n))
		if err != nil {
			return nil, err, false
		}
		out.first, out.head = at, &f.h.Cols[i]
		at += int64(n)
		return out, nil, true
	}
	return f.marked(&f.h.Cols[i], done, c, give)
}

func (f *File) tooMany() error {
	return fmt.Errorf("the table has %d rows, more than the limit of %d (raise File.MaxRows to read it)", *f.h.Rows, f.MaxRows)
}

// Column reads one column, edits applied.
func (f *File) Column(i int) (*Column, error) {
	if i < 0 || i >= len(f.h.Cols) {
		return nil, fmt.Errorf("no column %d", i)
	}
	h := &f.h.Cols[i]
	if *f.h.Rows > f.MaxRows {
		return nil, f.tooMany()
	}
	c, err := f.stored(i)
	if err == nil && h.RC != nil {
		c, err = f.workOut(h.RC, c)
	}
	if err != nil {
		return nil, err
	}
	c.Name, c.head, c.order = *h.Name, h, f.order
	if h.NZ != nil {
		rows, err := f.minusZero(*h.NZ)
		if err == nil {
			err = c.allOf(c.setZeros(rows))
		}
		if err != nil {
			return nil, fmt.Errorf("column %d: %w", i, err)
		}
	}
	if h.TX != nil {
		rows, own, err := f.ownTexts(*h.TX)
		if c.own = own; err == nil {
			err = c.allOf(c.checkOwn(rows))
		}
		if err != nil {
			return nil, fmt.Errorf("column %d: %w", i, err)
		}
	}
	f.applyPatch(uint32(i), c)
	return c, nil
}

// stored reads a column's own cells, in row order: no recipe, no edits.
func (f *File) stored(i int) (*Column, error) {
	h, c := &f.h.Cols[i], &Column{}
	err := error(nil)
	if *h.T == "list" {
		err = f.listColumn(h, c, nil)
	} else {
		err = f.packedColumn(h, c, nil)
	}
	if err != nil {
		return nil, fmt.Errorf("column %d: %w", i, err)
	}
	if len(c.Kind) != int(*f.h.Rows) {
		return nil, bad("column %d has %d rows, the table has %d", i, len(c.Kind), *f.h.Rows)
	}
	return c, nil
}

// ownTexts: how the listed number cells were written, where the number alone cannot tell. Gives their rows in order, and the texts.
func (f *File) ownTexts(r ref) (rows []uint32, own map[uint32]string, err error) {
	b, err := f.frame(r)
	if err != nil {
		return nil, nil, err
	}
	if len(b) < 4 {
		return nil, nil, bad("the list of own texts is cut short")
	}
	n := uint64(binary.LittleEndian.Uint32(b))
	if n > uint64(*f.h.Rows) || uint64(len(b)) < 4+4*n {
		return nil, nil, bad("the list of own texts is cut short")
	}
	gaps, text := b[4:4+4*n], string(b[4+4*n:])
	if n == 0 && text != "" || n > 0 && uint64(strings.Count(text, "\n")) != n-1 {
		return nil, nil, bad("the list of own texts has the wrong number of texts")
	}
	if !utf8.ValidString(text) {
		return nil, nil, bad("the list of own texts is not UTF-8")
	}
	if rows = f.rowList(gaps); rows == nil {
		return nil, nil, errNoNumber
	}
	own = make(map[uint32]string, n)
	for _, row := range rows {
		own[row], text, _ = strings.Cut(text, "\n")
	}
	return rows, own, nil
}

var errNoNumber, errNoZero = bad("the list of own texts names a row that holds no number"), bad("the minus zero list names a row that is not zero")

// minusZero: the listed rows hold 0 in the column and mean -0.
func (f *File) minusZero(r ref) ([]uint32, error) {
	b, err := f.frame(r)
	if err != nil {
		return nil, err
	}
	if len(b)%4 != 0 {
		return nil, bad("the minus zero list has the wrong size")
	}
	rows := f.rowList(b)
	if rows == nil {
		return nil, errNoZero
	}
	return rows, nil
}

// rowList reads rows written as steps from the one before; nil when they do not go up or end past the table.
func (f *File) rowList(b []byte) []uint32 {
	rows, row := make([]uint32, len(b)/4), uint64(0)
	for i := range rows {
		d := uint64(binary.LittleEndian.Uint32(b[4*i:]))
		if row += d; i > 0 && d == 0 || row >= uint64(*f.h.Rows) {
			return nil
		}
		rows[i] = uint32(row)
	}
	return rows
}

// setZeros and checkOwn deal with the listed rows inside this stretch and give back the later ones.
func (c *Column) setZeros(rows []uint32) ([]uint32, error) {
	for len(rows) > 0 && int64(rows[0]) < c.first+int64(len(c.Kind)) {
		r := int64(rows[0]) - c.first
		if c.Kind[r] != Number || c.Num[r] != 0 {
			return nil, errNoZero
		}
		c.Num[r], rows = math.Copysign(0, -1), rows[1:]
	}
	return rows, nil
}

func (c *Column) checkOwn(rows []uint32) ([]uint32, error) {
	for len(rows) > 0 && int64(rows[0]) < c.first+int64(len(c.Kind)) {
		if c.Kind[int64(rows[0])-c.first] != Number {
			return nil, errNoNumber
		}
		rows = rows[1:]
	}
	return rows, nil
}

func (c *Column) allOf(_ []uint32, err error) error { return err }

// grow adds n rows to a column that holds numbers and/or text.
func (c *Column) grow(n int, num, str bool) (kind []uint8, nums []float64, strs []string) {
	at := len(c.Kind)
	c.Kind = append(c.Kind, make([]uint8, n)...)
	if num || c.Num != nil {
		c.Num = append(c.Num, make([]float64, at+n-len(c.Num))...)
		nums = c.Num[at:]
	}
	if str || c.Str != nil {
		c.Str = append(c.Str, make([]string, at+n-len(c.Str))...)
		strs = c.Str[at:]
	}
	return c.Kind[at:], nums, strs
}

// packedColumn adds the cells to c. With give, c holds one segment at a time: give hands it on and empties it.
func (f *File) packedColumn(h *colHead, c *Column, give func() error) error {
	var words []*string
	if h.Words != nil {
		b, err := f.piece(*h.Words)
		if err != nil {
			return err
		}
		if words, err = textList(b); err != nil {
			return err
		}
	}
	places, err := f.placesFor(h)
	if err != nil {
		return err
	}
	var tmp []int64
	one := func(i, n int, ty uint32, pk, scale byte, data []byte) (err error) {
		var to []uint32
		if places != nil {
			to = places[i]
		}
		switch pk {
		case 2:
			if len(data) != n*8 {
				return bad("a number segment has the wrong size")
			}
			kind, nums, _ := c.grow(n, true, false)
			for i := range nums {
				if v := math.Float64frombits(binary.LittleEndian.Uint64(data[8*i:])); v == v {
					if to != nil {
						i = int(to[i])
					}
					kind[i], nums[i] = Number, v
				}
			}
		case 3:
			return textSegment(data, n, c, to)
		default:
			if h.RO != nil {
				return c.oneBlock(data, n, ty, pow10[scale], words, to)
			}
			tmp, err = c.blocks(data, n, ty, pow10[scale], words, tmp)
		}
		return err
	}
	if give == nil {
		return f.segments(h, one)
	}
	return f.segments(h, func(i, n int, ty uint32, pk, scale byte, data []byte) error {
		if err := one(i, n, ty, pk, scale, data); err != nil {
			return err
		}
		return give()
	})
}

// segments hands on every segment of a packed column, checked against the header.
func (f *File) segments(h *colHead, do func(i, n int, ty uint32, pk, scale byte, data []byte) error) error {
	if h.FK != nil && len(h.FK) != len(h.F) {
		return bad("the segment counts do not match the frames")
	}
	si := 0
	for fi, p := range h.F {
		first := si
		b, err := f.piece(p)
		if err != nil {
			return err
		}
		for len(b) > 0 {
			if len(b) < 20 {
				return bad("a segment is cut short")
			}
			rows, ty, one := binary.LittleEndian.Uint32(b), binary.LittleEndian.Uint32(b[4:]), binary.LittleEndian.Uint32(b[8:])
			pk, scale, size := b[12], b[13], uint64(binary.LittleEndian.Uint32(b[16:]))
			if si >= len(h.Segs) || int64(rows) != h.Segs[si][0] || int64(ty) != h.Segs[si][1] || one != 1 || b[14] != 0 || b[15] != 0 {
				return bad("a segment does not match the header")
			}
			si++
			if size > uint64(len(b)-20) {
				return bad("a segment ends past its frame")
			}
			data := b[20 : 20+size]
			b = b[20+size:]
			if want := [5]string{"\x00", "\x00", "\x01\x02", "\x00", "\x03"}[ty]; strings.IndexByte(want, pk) < 0 || pk != 1 && scale != 0 || scale > 22 {
				return bad("a segment's packing does not fit its type")
			}
			if err := do(si-1, int(rows), ty, pk, scale, data); err != nil {
				return err
			}
		}
		if h.FK != nil && int64(si-first) != h.FK[fi] {
			return bad("a frame does not hold the number of segments the header says")
		}
	}
	if si != len(h.Segs) {
		return bad("segments are missing")
	}
	return nil
}

var pow10 = [23]float64{1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22}

// blocks unpacks 1,024-row blocks of whole numbers (cell types 0 to 3).
func (c *Column) blocks(b []byte, n int, ty uint32, div float64, words []*string, tmp []int64) ([]int64, error) {
	if len(b)/16 < (n+1023)/1024 {
		return tmp, bad("a block segment is too short for its rows")
	}
	if tmp == nil {
		tmp = make([]int64, 1024)
	}
	kind, nums, strs := c.grow(n, ty != 3, ty == 3)
	for at := 0; at < n; at += 1024 {
		m := min(1024, n-at)
		if len(b) < 16 {
			return tmp, bad("a block is cut short")
		}
		low, w, empties := int64(binary.LittleEndian.Uint64(b)), uint(b[8]), b[9]
		if w > 64 || empties > 1 || binary.LittleEndian.Uint32(b[10:]) != 0 || b[14] != 0 || b[15] != 0 {
			return tmp, bad("a block header is wrong")
		}
		size := (m*int(w) + 31) / 32 * 4
		if len(b)-16 < size {
			return tmp, bad("a block is cut short")
		}
		q := b[16 : 16+size]
		b = b[16+size:]
		// unpack, and find the largest: it stands for "empty" when the block has empty cells
		var acc, top uint64
		have, k := uint(0), 0
		mask := ^uint64(0) >> (64 - w)
		if w == 0 {
			mask = 0
		}
		for i := 0; i < m; i++ {
			v := acc
			if have < w { // take the next 4 or 8 bytes
				var x uint64
				got := uint(32)
				if len(q)-k >= 8 {
					x, got = binary.LittleEndian.Uint64(q[k:]), 64
				} else {
					x = uint64(binary.LittleEndian.Uint32(q[k:]))
				}
				k += int(got / 8)
				v |= x << have
				if used := w - have; used >= 64 {
					acc = 0
				} else {
					acc = x >> used
				}
				have = have + got - w
				if have > 64 { // cannot happen: got <= 64 and have < w
					return tmp, bad("a block is wrong")
				}
			} else {
				acc >>= w
				have -= w
			}
			v &= mask
			if v > top {
				top = v
			}
			tmp[i] = int64(v)
		}
		if hi, carry := bits.Add64(uint64(low)^1<<63, top, 0); carry != 0 && !(empties == 1 && hi == 0) {
			return tmp, bad("a block holds a number that is too large")
		}
		for i, v := range tmp[:m] {
			if empties == 1 && uint64(v) == top {
				continue
			}
			x := low + v
			switch ty {
			case 3:
				if x < 0 || x >= int64(len(words)) {
					return tmp, bad("a word number is not in the word list")
				}
				if s := words[x]; s != nil {
					kind[at+i], strs[at+i] = Text, *s
				}
			case 1:
				if x > maxDate || x < -maxDate {
					return tmp, bad("a date is out of range")
				}
				kind[at+i], nums[at+i] = Date, float64(x)
			default:
				kind[at+i], nums[at+i] = Number, float64(x)/div
			}
		}
	}
	if len(b) != 0 {
		return tmp, bad("a block segment has bytes left over")
	}
	return tmp, nil
}

func textSegment(b []byte, n int, c *Column, to []uint32) error {
	if len(b)/4 < n {
		return bad("a text segment is too short for its rows")
	}
	s := string(b[4*n:])
	kind, _, strs := c.grow(n, false, true)
	at := 0
	for i := range kind {
		l := binary.LittleEndian.Uint32(b[4*i:])
		if l == math.MaxUint32 {
			continue
		}
		if uint64(l) > uint64(len(s)-at) {
			return bad("a text ends past its segment")
		}
		r := i
		if to != nil {
			r = int(to[i])
		}
		kind[r], strs[r] = Text, s[at:at+int(l)]
		at += int(l)
	}
	if len(s)-at > 3 {
		return bad("a text segment has bytes left over")
	}
	return nil
}

func textList(b []byte) ([]*string, error) {
	if len(b) < 4 {
		return nil, bad("a word list is cut short")
	}
	n := int64(binary.LittleEndian.Uint32(b))
	if n > int64(len(b)-4)/4 {
		return nil, bad("a word list is cut short")
	}
	s := string(b[4+4*n:])
	out, vals, at := make([]*string, n), make([]string, n), 0
	for i := range out {
		l := binary.LittleEndian.Uint32(b[4+4*i:])
		if l == math.MaxUint32 {
			continue
		}
		if uint64(l) > uint64(len(s)-at) {
			return nil, bad("a word ends past its list")
		}
		vals[i] = s[at : at+int(l)]
		out[i] = &vals[i]
		at += int(l)
	}
	if at != len(s) {
		return nil, bad("a word list has bytes left over")
	}
	return out, nil
}

func (f *File) listColumn(h *colHead, c *Column, give func() error) error {
	b, err := f.piece(*h.List)
	if err != nil {
		return err
	}
	var keys []float64
	var words []*string
	if h.LT == "n" {
		if len(b)%8 != 0 {
			return bad("a number list has the wrong size")
		}
		keys = make([]float64, len(b)/8)
		for i := range keys {
			v := math.Float64frombits(binary.LittleEndian.Uint64(b[8*i:]))
			if h.Ty != nil && v == v && (v != math.Trunc(v) || math.Abs(v) > maxDate || v == 0 && math.Signbit(v)) {
				return bad("a date is not a whole second or is out of range")
			}
			keys[i] = v
		}
	} else if words, err = textList(b); err != nil {
		return err
	}
	nk, isNum := max(len(keys), len(words)), uint8(Number)
	if h.Ty != nil {
		isNum = Date
	}
	places, err := f.placesFor(h)
	if err != nil {
		return err
	}
	pieces, rows := h.F, 0
	if places != nil {
		pieces = make([]pieceRef, 1) // all codes at once: they are put back piece by piece
	}
	for _, p := range pieces {
		var b []byte
		if places != nil {
			b, err = f.listCodes(h, places)
		} else {
			b, err = f.piece(p)
		}
		if err != nil {
			return err
		}
		if rows += len(b) / h.W; len(b)%h.W != 0 || rows > int(*f.h.Rows) {
			return bad("a list column has the wrong number of rows")
		}
		for all := b; ; {
			if b = all; give != nil {
				b = all[:min(len(all), h.W<<16)]
			}
			all = all[len(b):]
			kind, nums, strs := c.grow(len(b)/h.W, h.LT == "n", h.LT == "s")
			for r := range kind {
				k := 0
				for j := h.W - 1; j >= 0; j-- {
					k = k<<8 | int(b[r*h.W+j])
				}
				if k == 0 {
					continue
				}
				if k > nk {
					return bad("a code is not in the value list")
				}
				if keys != nil {
					if v := keys[k-1]; v == v {
						kind[r], nums[r] = isNum, v
					}
				} else if s := words[k-1]; s != nil {
					kind[r], strs[r] = Text, *s
				}
			}
			if give != nil {
				if err := give(); err != nil {
					return err
				}
			}
			if len(all) == 0 {
				break
			}
		}
	}
	return nil
}

// readPatch reads the edits and works out which rows are there.
func (f *File) readPatch() error {
	b, err := f.frame(*f.h.Ed.Patch)
	if err != nil {
		return fmt.Errorf("edits: %w", err)
	}
	f.patch, f.Edited = map[uint32]patchCol{}, true
	take := func(n uint64) []byte {
		if n > uint64(len(b)) {
			return nil
		}
		x := b[:n:n]
		b = b[n:]
		return x
	}
	cut := bad("the edits are cut short")
	x := take(4)
	if x == nil {
		return cut
	}
	for nc := binary.LittleEndian.Uint32(x); nc > 0; nc-- {
		if x = take(8); x == nil {
			return cut
		}
		col, n := binary.LittleEndian.Uint32(x), uint64(binary.LittleEndian.Uint32(x[4:]))
		if _, twice := f.patch[col]; twice || col != rowMark && int(col) >= len(f.h.Cols) {
			return bad("the edits name a column that is not there")
		}
		rows, kinds := take(4*n), take(n)
		if rows == nil || kinds == nil {
			return cut
		}
		p := patchCol{make([]uint32, n), make([]value, n)}
		row, nn, ns := uint64(0), uint64(0), uint64(0)
		for i := range p.rows {
			d := binary.LittleEndian.Uint32(rows[4*i:])
			if row += uint64(d); row > math.MaxUint32 || i > 0 && d == 0 {
				return bad("the edits are out of order")
			}
			p.rows[i] = uint32(row)
			switch kinds[i] {
			case 1:
				nn++
			case 2:
				ns++
			case 0, 3:
			default:
				return bad("an edit has an unknown kind")
			}
		}
		nums, lens := take(8*nn), take(4*ns)
		if nums == nil || lens == nil {
			return cut
		}
		for i, k := range kinds {
			v := &p.vals[i]
			switch k {
			case 0:
				v.kind = Empty
			case 1:
				v.kind, v.num = Number, math.Float64frombits(binary.LittleEndian.Uint64(nums))
				nums = nums[8:]
				if v.num != v.num {
					v.kind = Empty
				}
			case 2:
				s := take(uint64(binary.LittleEndian.Uint32(lens)))
				if s == nil {
					return cut
				}
				v.kind, v.str = Text, string(s)
				lens = lens[4:]
			case 3:
				v.kind = own
			}
		}
		f.patch[col] = p
	}
	if len(b) != 0 {
		return bad("the edits have bytes left over")
	}
	marks := f.patch[rowMark]
	gone, stored, added := map[uint32]bool{}, uint32(*f.h.Rows), []uint32(nil)
	for i, r := range marks.rows {
		v := marks.vals[i]
		switch {
		case v.kind == own:
		case v.kind == Number && v.num == 0:
			gone[r] = true
		case v.kind == Number && v.num == 1:
			if r >= stored {
				added = append(added, r)
			}
		default:
			return bad("a row mark is neither added nor deleted")
		}
	}
	if len(marks.rows) > 0 {
		f.order = make([]uint32, 0, int(stored)+len(added))
		for r := uint32(0); r < stored; r++ {
			if !gone[r] {
				f.order = append(f.order, r)
			}
		}
		f.order = append(f.order, added...)
		f.Rows = len(f.order)
	}
	return nil
}

func (f *File) applyPatch(i uint32, c *Column) {
	if f.patch == nil {
		return
	}
	p, isNum := f.patch[i], uint8(Number)
	if h := f.h.Cols[i]; h.RC != nil && *h.RC.T == 1 || h.RC == nil && (h.Ty != nil || slices.ContainsFunc(h.Segs, func(s [2]int64) bool { return s[1] == 1 })) {
		isNum = Date // in a date column an edited number is a date too
	}
	if f.order != nil {
		// move the visible rows together; patched rows are found by their new place
		stored := uint32(*f.h.Rows)
		k := 0
		for _, r := range f.order {
			if r >= stored {
				break
			}
			c.Kind[k] = c.Kind[r]
			if c.Num != nil {
				c.Num[k] = c.Num[r]
			}
			if c.Str != nil {
				c.Str[k] = c.Str[r]
			}
			k++
		}
		c.Kind = c.Kind[:k]
		if c.Num != nil {
			c.Num = c.Num[:k]
		}
		if c.Str != nil {
			c.Str = c.Str[:k]
		}
		c.grow(len(f.order)-k, false, false)
	}
	for j, r := range p.rows {
		at := int(r)
		if f.order != nil {
			at = sort.Search(len(f.order), func(x int) bool { return f.order[x] >= r })
			if at == len(f.order) || f.order[at] != r {
				continue // a cell of a deleted row
			}
		} else if at >= len(c.Kind) {
			continue
		}
		v := p.vals[j]
		if v.kind == own {
			continue
		}
		delete(c.own, r) // an edited cell no longer has its old text
		c.Kind[at] = v.kind
		if v.kind == Number {
			c.Kind[at] = isNum
			if c.Num == nil {
				c.Num = make([]float64, len(c.Kind))
			}
			c.Num[at] = v.num
		} else if v.kind == Text {
			if c.Str == nil {
				c.Str = make([]string, len(c.Kind))
			}
			c.Str[at] = v.str
		}
	}
}

// ---- cells stored in another column's order (layout page, section 8b)

const unit = 65536 // rows are reordered inside units of this many

func (f *File) checkOrder() error {
	h := &f.h
	if !slices.Contains(h.Need, "ro") {
		if slices.ContainsFunc(h.Cols, func(c colHead) bool { return c.RO != nil }) {
			return bad("the row order is not announced")
		}
		return nil
	}
	sum := int64(0)
	for _, n := range h.RP {
		if n < 0 || n > *h.Rows {
			return bad("the pieces do not match the rows")
		}
		if sum += n; sum > *h.Rows {
			break
		}
	}
	if sum != *h.Rows {
		return bad("the pieces do not match the rows")
	}
	moved := map[int]bool{}
	for i := range h.Cols {
		c := &h.Cols[i]
		if *c.T == "packed" && !slices.EqualFunc(c.Segs, h.RP, func(s [2]int64, n int64) bool { return s[0] == n }) {
			return bad("the pieces do not match the rows")
		}
		if c.RO == nil {
			continue
		}
		k := *c.RO
		if k < -1 || k >= len(h.Cols) || k == -1 && *c.T == "list" || k >= 0 && *h.Cols[k].T != "list" && h.Cols[k].RO == nil {
			return bad("column %d has a broken row order", i)
		}
		if moved[i] = true; k >= 0 {
			moved[k] = true
		}
	}
	for i := range moved { // a key can lean on another key, but not for long and never in a circle
		for k, steps := h.Cols[i].RO, 0; k != nil && *k >= 0; k = h.Cols[*k].RO {
			if steps++; steps > 8 {
				return bad("column %d has a row order that goes in a circle", i)
			}
		}
	}
	use := map[int]bool{} // a shared frame holds cells of these columns, or anything else, never both
	for i := range h.Cols {
		c := &h.Cols[i]
		check := func(p *pieceRef, cells bool) bool {
			if p == nil || !p.shared {
				return true
			}
			was, seen := use[p.group]
			use[p.group] = cells
			return !seen || was == cells
		}
		ok := check(c.Words, false) && check(c.List, false)
		for j := range c.F {
			ok = ok && check(&c.F[j], moved[i])
		}
		if !ok {
			return bad("a shared frame mixes reordered cells with others")
		}
	}
	return nil
}

// placesFor gives, per piece, the row each stored cell belongs to; nil when the cells are in row order.
func (f *File) placesFor(h *colHead) ([][]uint32, error) {
	if h.RO == nil || *h.RO < 0 {
		return nil, nil
	}
	k := *h.RO
	if p, ok := f.places[k]; ok {
		return p, nil
	}
	codes, err := f.keyCodes(k)
	if err != nil {
		return nil, fmt.Errorf("column %d: %w", k, err)
	}
	out, tmp := make([][]uint32, len(codes)), make([]uint32, unit)
	for i, v := range codes {
		p := make([]uint32, len(v))
		for a := 0; a < len(v); a += unit {
			sortUnit(v[a:min(a+unit, len(v))], p[a:min(a+unit, len(v))], tmp, uint32(a))
		}
		out[i] = p
	}
	if f.places == nil {
		f.places = map[int][][]uint32{}
	}
	f.places[k] = out
	return out, nil
}

// sortUnit writes the rows of one unit sorted by code, equal codes in row order (a counting sort, one byte at a time).
func sortUnit(v, p, tmp []uint32, first uint32) {
	all := uint32(0)
	for i, x := range v {
		p[i] = uint32(i)
		all |= x
	}
	for s := uint(0); s < 32 && all>>s != 0; s += 8 {
		var at [256]int
		for _, x := range v {
			at[x>>s&255]++
		}
		n := 0
		for b, c := range at {
			at[b], n = n, n+c
		}
		for _, r := range p {
			b := v[r] >> s & 255
			tmp[at[b]] = r
			at[b]++
		}
		copy(p, tmp)
	}
	for i := range p {
		p[i] += first
	}
}

// keyCodes: the stored codes of a key column in normal row order, per piece.
func (f *File) keyCodes(k int) ([][]uint32, error) {
	h := &f.h.Cols[k]
	places, err := f.placesFor(h)
	if err != nil {
		return nil, err
	}
	var out [][]uint32
	if *h.T == "list" {
		b, err := f.listCodes(h, places)
		if err != nil {
			return nil, err
		}
		for _, n := range f.h.RP {
			v := make([]uint32, n)
			for i := range v {
				v[i] = uint32(code(b[i*h.W:], h.W))
			}
			b, out = b[int(n)*h.W:], append(out, v)
		}
		return out, nil
	}
	err = f.segments(h, func(i, n int, ty uint32, pk, scale byte, data []byte) error {
		v := make([]uint32, n)
		out = append(out, v)
		if n == 0 {
			return nil
		}
		b, err := newBlock(data, n)
		if err != nil {
			return err
		}
		if pk > 1 || b.w > 4 {
			return bad("a column that gives the row order cannot be used for it")
		}
		for j := range v {
			r := j
			if places != nil {
				r = int(places[i][j])
			}
			v[r] = uint32(b.code(j))
		}
		return nil
	})
	return out, err
}

func code(b []byte, w int) (x uint64) {
	for j := w - 1; j >= 0; j-- {
		x = x<<8 | uint64(b[j])
	}
	return x
}

// listCodes: all codes of a value-list column, W bytes each, in normal row order.
func (f *File) listCodes(h *colHead, places [][]uint32) ([]byte, error) {
	w, all := h.W, []byte(nil)
	for _, p := range h.F {
		b, err := f.piece(p)
		if err != nil {
			return nil, err
		}
		if len(b)%w != 0 {
			return nil, bad("a list column has the wrong number of rows")
		}
		all = append(all, b...)
	}
	if len(all) != int(*f.h.Rows)*w {
		return nil, bad("a list column has the wrong number of rows")
	}
	if places == nil {
		return all, nil
	}
	out, at := make([]byte, len(all)), 0
	for _, p := range places {
		for i, r := range p {
			copy(out[at+int(r)*w:at+int(r)*w+w], all[at+i*w:])
		}
		at += len(p) * w
	}
	return out, nil
}

// block: a reordered number segment is one block for all its rows, whole bytes per code.
type block struct {
	low    int64
	w, n   int
	empty  bool // the code with all bits set is an empty cell
	planes bool
	b      []byte
}

func newBlock(b []byte, n int) (block, error) {
	if len(b) < 16 {
		return block{}, bad("a block is cut short")
	}
	w := int(b[8]) / 8
	if b[8]%8 != 0 || w < 1 || w > 8 || b[9] > 1 || b[10] > 1 || b[11] != 0 || binary.LittleEndian.Uint32(b[12:]) != 0 || (len(b)-16)/w != n || (len(b)-16)%w != 0 {
		return block{}, bad("a block header is wrong")
	}
	return block{int64(binary.LittleEndian.Uint64(b)), w, n, b[9] == 1, b[10] == 1, b[16:]}, nil
}

func (b *block) code(i int) (x uint64) {
	if !b.planes {
		return code(b.b[i*b.w:], b.w)
	}
	for j := b.w - 1; j >= 0; j-- {
		x = x<<8 | uint64(b.b[j*b.n+i])
	}
	return x
}

func (c *Column) oneBlock(data []byte, n int, ty uint32, div float64, words []*string, to []uint32) error {
	kind, nums, strs := c.grow(n, ty != 3, ty == 3)
	if n == 0 {
		return nil
	}
	b, err := newBlock(data, n)
	if err != nil {
		return err
	}
	none := ^uint64(0) >> (64 - 8*b.w)
	for i := 0; i < n; i++ {
		v, r := b.code(i), i
		if b.empty && v == none {
			continue
		}
		if to != nil {
			r = int(to[i])
		}
		if _, carry := bits.Add64(uint64(b.low)^1<<63, v, 0); carry != 0 {
			return bad("a block holds a number that is too large")
		}
		x := b.low + int64(v)
		switch ty {
		case 3:
			if x < 0 || x >= int64(len(words)) {
				return bad("a word number is not in the word list")
			}
			if s := words[x]; s != nil {
				kind[r], strs[r] = Text, *s
			}
		case 1:
			if x > maxDate || x < -maxDate {
				return bad("a date is out of range")
			}
			kind[r], nums[r] = Date, float64(x)
		default:
			kind[r], nums[r] = Number, float64(x)/div
		}
	}
	return nil
}

// ---- recipe columns (layout page, section 8c)

type recipe struct {
	K *string           `json:"k"`
	A []json.RawMessage `json:"a"`
	C *float64          `json:"c"`
	D *int              `json:"d"`
	E int               `json:"e"`
	T *int              `json:"t"`

	parts []part
}
type part struct {
	col    int     // -1: fixed text, -2: the part that varies
	factor float64 // sum only
	text   string
}

func (f *File) checkRecipe(i int) error {
	rc := f.h.Cols[i].RC
	if rc == nil {
		return nil
	}
	broken := bad("column %d has a broken recipe", i)
	if !slices.Contains(f.h.Need, "rc") || rc.K == nil || rc.A == nil || rc.T == nil {
		return broken
	}
	vary := 0
	for _, a := range rc.A {
		p, err := part{factor: 1}, error(nil)
		if *rc.K != "cat" && string(a) == "null" {
			return broken
		}
		switch {
		case *rc.K == "sum":
			var x []json.RawMessage
			if json.Unmarshal(a, &x) != nil || len(x) != 2 || json.Unmarshal(x[0], &p.col) != nil || json.Unmarshal(x[1], &p.factor) != nil || math.Abs(p.factor) >= 1e300 {
				return broken
			}
		case *rc.K == "cat" && string(a) == "null":
			p.col = -2
			vary++
		case *rc.K == "cat" && a[0] == '"':
			p.col = -1
			err = json.Unmarshal(a, &p.text)
		case *rc.K == "cat" || *rc.K == "mul" || *rc.K == "div":
			err = json.Unmarshal(a, &p.col)
			if err == nil && p.col < 0 {
				return broken
			}
		default:
			return fmt.Errorf("this file needs a newer reader (recipe kind %q)", *rc.K)
		}
		if err != nil || p.col >= len(f.h.Cols) || p.col < 0 && *rc.K != "cat" || p.col == i || p.col >= 0 && f.h.Cols[p.col].RC != nil {
			return broken
		}
		if *rc.K == "cat" && p.col >= 0 && (f.h.Cols[p.col].TX != nil || f.h.Cols[p.col].NZ != nil) {
			return bad("the recipe of column %d uses a column it cannot use", i)
		}
		rc.parts = append(rc.parts, p)
	}
	text := *rc.K == "cat"
	if !text && *rc.K != "sum" && *rc.K != "mul" && *rc.K != "div" {
		return fmt.Errorf("this file needs a newer reader (recipe kind %q)", *rc.K)
	}
	if t := *rc.T; text != (t == 4) || t < 0 || t == 3 || t > 4 || rc.E < 0 || rc.E > 1 || rc.C != nil && math.Abs(*rc.C) >= 1e300 || vary > 1 || text && len(rc.parts) == 0 || (*rc.K == "mul" || *rc.K == "div") && (len(rc.parts) != 2 || rc.C == nil) || rc.D != nil && (*rc.D < 0 || *rc.D > 12) {
		return broken
	}
	return nil
}

// workOut gives a recipe column: the recipe's value, put right by the leftover.
func (f *File) workOut(rc *recipe, left *Column) (*Column, error) {
	src := make([]*Column, len(rc.parts))
	for i, p := range rc.parts {
		if p.col < 0 {
			continue
		}
		var err error
		if src[i], err = f.stored(p.col); err != nil {
			return nil, err
		}
		src[i].head = &f.h.Cols[p.col]
	}
	return rc.workOut(src, left)
}

func (rc *recipe) workOut(src []*Column, left *Column) (*Column, error) {
	n := len(left.Kind)
	out := &Column{Kind: make([]uint8, n)}
	if *rc.K == "cat" {
		out.Str = make([]string, n)
		for _, s := range src {
			if s != nil && slices.Contains(s.Kind, uint8(Date)) {
				return nil, bad("a recipe uses a column it cannot use")
			}
		}
		var b []byte
		for r := range out.Kind {
			mid := ""
			switch k := left.Kind[r]; {
			case k == Text && left.Str[r] == "":
				continue // the cell is empty
			case k == Text && left.Str[r][0] == '=':
				out.Kind[r], out.Str[r] = Text, left.Str[r][1:]
				continue
			case k == Text && left.Str[r][0] == '+':
				mid = left.Str[r][1:]
			case k != Empty:
				return nil, bad("a recipe's leftover does not start as it should")
			}
			if len(src) == 1 && src[0] != nil && src[0].Kind[r] == Empty {
				continue
			}
			b = b[:0]
			for i, p := range rc.parts {
				switch {
				case p.col == -1:
					b = append(b, p.text...)
				case p.col == -2:
					b = append(b, mid...)
				case src[i].Kind[r] == Text:
					b = append(b, src[i].Str[r]...)
				case src[i].Kind[r] == Number:
					b = append(b, src[i].Written(r)...)
				}
			}
			out.Kind[r], out.Str[r] = Text, string(b)
		}
		return out, nil
	}
	for _, s := range append(src, left) {
		if slices.Contains(s.Kind, uint8(Text)) {
			return nil, bad("a recipe uses a column it cannot use")
		}
	}
	out.Num = make([]float64, n)
	c := 0.0
	if rc.C != nil {
		c = *rc.C
	}
	is, nan := uint8(Number), math.NaN()
	if *rc.T == 1 {
		is = Date
	}
	num := func(c *Column, r int) float64 {
		if c.Kind[r] == Empty {
			return nan
		}
		return c.Num[r]
	}
	for r := range out.Kind {
		if left.Kind[r] == Empty {
			continue
		}
		x, p, gap := left.Num[r], 0.0, false
		if x != math.Trunc(x) || math.Abs(x) > 1<<53 {
			return nil, bad("a recipe's leftover is not a whole number")
		}
		if *rc.K == "sum" {
			for i, s := range src {
				if v := num(s, r); v == v {
					y := v * rc.parts[i].factor // its own step: never joined with the addition
					p = float64(p) + float64(y)
				} else {
					gap = true
				}
			}
			p += c
		} else {
			a, b := num(src[0], r), num(src[1], r)
			gap = a != a || b != b
			if p = float64(a * c); *rc.K == "mul" {
				p = float64(p * b)
			} else {
				p /= b
			}
			if p-p != 0 {
				p = 0
			}
		}
		if gap && rc.E != 0 && x == 0 {
			continue
		}
		var v float64
		if rc.D == nil {
			v = math.Float64frombits(math.Float64bits(p) + uint64(int64(x)))
		} else {
			q := pow10[*rc.D]
			v = (math.Floor(float64(p*q)+.5) + x) / q
		}
		if v != v {
			continue
		}
		if is == Date && (v != math.Trunc(v) || math.Abs(v) > maxDate) {
			return nil, bad("a date is not a whole second or is out of range")
		}
		out.Kind[r], out.Num[r] = is, v
	}
	return out, nil
}

// ---- totals saved in the file (layout page, section 8a)

// Answer holds, for every value of column By, the number of rows and totals of other columns.
type Answer struct {
	By, Rows int
	Keys     []any     // string, float64, bool, or nil for empty cells
	Count    []float64 // rows per key
	Of       map[int]Totals
}

// Totals has one entry per key: cells that hold a value, their sum, the smallest and the largest.
type Totals struct{ Values, Sum, Min, Max []float64 }

// Answers gives the totals saved in the file, or none when there are none or the table was edited.
func (f *File) Answers() ([]Answer, error) {
	var more, ans map[string]json.RawMessage // maps, because a struct would also take ANS for ans
	v, list := 0, [][]json.RawMessage(nil)
	if len(f.h.More) == 0 || f.h.Ed != nil || json.Unmarshal(f.h.More, &more) != nil || json.Unmarshal(more["ans"], &ans) != nil || json.Unmarshal(ans["v"], &v) != nil || v != 1 {
		return nil, nil
	}
	broken := bad("the saved answers cannot be read")
	if json.Unmarshal(ans["b"], &list) != nil || list == nil {
		return nil, broken
	}
	planes := func(b []byte, n int) []float64 {
		out := make([]float64, n)
		for i := range out {
			x := uint64(0)
			for y := 7; y >= 0; y-- {
				x = x<<8 | uint64(b[y*n+i])
			}
			out[i] = math.Float64frombits(x)
		}
		return out
	}
	var out []Answer
	for _, b := range list {
		a, n, r, of := Answer{Of: map[int]Totals{}}, 0, ref{}, [][]json.RawMessage(nil)
		if len(b) != 5 || json.Unmarshal(b[0], &a.By) != nil || json.Unmarshal(b[1], &n) != nil || json.Unmarshal(b[2], &a.Rows) != nil || r.UnmarshalJSON(b[3]) != nil || json.Unmarshal(b[4], &of) != nil || a.By < 0 || a.By >= len(f.h.Cols) || n < 0 || int64(n) > r[2]/8 {
			return nil, broken
		}
		k, err := f.frame(r)
		if err != nil {
			return nil, err
		}
		cut := len(k) - 8*n
		if cut%8 != 0 || json.Unmarshal(k[:cut], &a.Keys) != nil || len(a.Keys) != n {
			return nil, broken
		}
		a.Count = planes(k[cut:], n)
		for _, x := range of {
			var c int
			if len(x) != 2 || json.Unmarshal(x[0], &c) != nil || c < 0 || c >= len(f.h.Cols) || r.UnmarshalJSON(x[1]) != nil || r[2] != int64(32*n) {
				return nil, broken
			}
			b, err := f.frame(r)
			if err != nil {
				return nil, err
			}
			v := planes(b, 4*n)
			a.Of[c] = Totals{v[:n], v[n : 2*n], v[2*n : 3*n], v[3*n:]}
		}
		out = append(out, a)
	}
	return out, nil
}
