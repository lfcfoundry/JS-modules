// Package lfcp4 reads LFCP format 4 files ("F4D1"). Written from LAYOUT-format4.md.
// Copyright (c) 2026 LFC Foundry. MIT License. Version 0.1.0 (API 0)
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
	"bufio"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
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
	order []uint32
	own   map[uint32]string // cells whose own text is kept beside the number, by stored row
}

// Written gives a cell the way the original CSV had it: its own kept text, zeros in front or at the end, zeros after a date's seconds.
// An empty cell gives "". Any other number is given in its shortest form, as JavaScript does.
func (c *Column) Written(r int) string {
	row := int64(r)
	if c.order != nil {
		row = int64(c.order[r])
	}
	switch c.Kind[r] {
	case Text:
		return c.Text(r)
	case Date:
		if v := c.Num[r]; v != math.Floor(v) || v < -62135596800 || v >= 253402300800 {
			return shortest(v) // only an edit can make one: not a whole second, or outside the years 1 to 9999
		}
		s := time.Unix(int64(c.Num[r]), 0).UTC().Format("2006-01-02 15:04:05")
		if n := c.head.FS.at(row); n > 0 {
			s += "." + strings.Repeat("0", n)
		}
		return s
	case Number:
		if t, ok := c.own[uint32(row)]; ok {
			return t
		}
		v, sign := math.Abs(c.Num[r]), ""
		if math.Signbit(c.Num[r]) {
			sign = "-"
		}
		s := shortest(v)
		if d := c.head.DP.at(row); d > 0 && !strings.ContainsAny(s, "eI") {
			have := 0
			if dot := strings.IndexByte(s, '.'); dot >= 0 {
				have = len(s) - dot - 1
			} else {
				s += "."
			}
			s += strings.Repeat("0", max(0, d-have))
		}
		if n := c.head.Pad.at(row) - len(s); n > 0 {
			s = strings.Repeat("0", n) + s
		}
		return sign + s
	}
	return ""
}

func shortest(v float64) string {
	if v < 0 {
		return "-" + shortest(-v)
	}
	if math.IsInf(v, 0) {
		return "Infinity"
	}
	if v == 0 || v >= 1e-6 && v < 1e21 {
		return strconv.FormatFloat(v, 'f', -1, 64)
	}
	s := strconv.FormatFloat(v, 'e', -1, 64) // 1e-07 -> 1e-7
	if n := len(s); s[n-2] == '0' && (s[n-3] == '-' || s[n-3] == '+') {
		s = s[:n-2] + s[n-1:]
	}
	return s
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
	T     string     `json:"t"`
	F     []pieceRef `json:"f"`
	Segs  [][2]int64 `json:"segs"`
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
}
type header struct {
	F4     int       `json:"f4"`
	Rows   *int64    `json:"rows"`
	Cols   []colHead `json:"cols"`
	Groups []ref     `json:"groups"`
	Need   []string  `json:"need"`
	Ed     *struct {
		V     int  `json:"v"`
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

func (r *ref) UnmarshalJSON(b []byte) error {
	var a []int64
	if json.Unmarshal(b, &a) != nil || len(a) != 4 || a[0] < 0 || a[1] < 0 || a[2] < 0 || a[3] < 0 || a[3] > math.MaxUint32 {
		return errors.New("a frame's place is not four whole numbers")
	}
	copy(r[:], a)
	return nil
}

// runs: [first row, value], in row order: how the original text was written from that row on
type runs [][2]int64

func (d *runs) UnmarshalJSON(b []byte) error {
	var one int64
	if json.Unmarshal(b, &one) == nil {
		*d = runs{{0, one}}
	} else if json.Unmarshal(b, (*[][2]int64)(d)) != nil {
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
	// first the parts that say a newer reader is needed, so such a file is never called damaged
	var first struct {
		F4   int
		Need []string
		Cols []struct{ T string }
	}
	if err := json.Unmarshal(j, &first); err != nil {
		return nil, bad("header: %v", err)
	}
	if first.F4 != 1 {
		return nil, fmt.Errorf("this file needs a newer reader (f4 = %d)", first.F4)
	}
	for _, n := range first.Need {
		if n != "ed" {
			return nil, fmt.Errorf("this file needs a newer reader (%s)", n)
		}
	}
	for _, c := range first.Cols {
		if c.T != "packed" && c.T != "list" {
			return nil, fmt.Errorf("this file needs a newer reader (column kind %q)", c.T)
		}
	}
	if err := json.Unmarshal(j, &f.h); err != nil {
		return nil, bad("header: %v", err)
	}
	f.base, f.size = 12+hz, size-12-hz
	h := &f.h
	if h.Rows == nil || *h.Rows < 0 || *h.Rows > math.MaxUint32 {
		return nil, bad("row count missing or out of range")
	}
	if len(h.Cols) == 0 && *h.Rows > 0 {
		return nil, bad("rows but no columns")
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
	f.Rows = int(*h.Rows)
	if h.Ed != nil {
		if h.Ed.V != 1 {
			return nil, fmt.Errorf("this file needs a newer reader (edits version %d)", h.Ed.V)
		}
		if h.Ed.Patch != nil {
			if err := f.readPatch(); err != nil {
				return nil, err
			}
		}
	}
	return f, nil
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
	if c.Name == nil {
		return bad("column %d has no name", i)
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
	if rows := *f.h.Rows; c.T == "packed" && raw < (rows+1023)/1024*16 || c.T == "list" && raw != rows*int64(c.W) {
		return bad("column %d cannot hold %d rows", i, rows)
	}
	switch c.T {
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
	var h zstd.Header
	if err := h.Decode(z); err != nil || !h.HasFCS || h.Skippable || h.FrameContentSize != uint64(r[2]) {
		return nil, bad("a squeezed piece does not start as it should")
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

// Describe says in a few words how a column is stored.
func (f *File) Describe(i int) string {
	c := f.h.Cols[i]
	if c.T == "list" {
		return map[string]string{"n": "number list", "s": "text list"}[c.LT]
	}
	names := [5]string{"whole numbers", "dates", "numbers", "words", "text"}
	seen, s := [5]bool{}, ""
	for _, g := range c.Segs {
		if g[0] > 0 && !seen[g[1]] {
			seen[g[1]] = true
			if s != "" {
				s += " + "
			}
			s += names[g[1]]
		}
	}
	return s
}

// WriteCSV writes the whole table as CSV, cells the way the original had them. An empty text is "", an empty cell is nothing.
func (f *File) WriteCSV(w io.Writer) error {
	names, cols := f.Names(), make([]*Column, len(f.h.Cols))
	for i := range cols {
		c, err := f.Column(i)
		if err != nil {
			return err
		}
		cols[i] = c
	}
	out := bufio.NewWriterSize(w, 1<<16)
	for i, n := range names {
		if i > 0 {
			out.WriteByte(',')
		}
		out.WriteString(quote(n))
	}
	out.WriteByte('\n')
	for r := 0; r < f.Rows; r++ {
		for i, c := range cols {
			if i > 0 {
				out.WriteByte(',')
			}
			if c.Kind[r] != Empty {
				out.WriteString(quote(c.Written(r)))
			}
		}
		out.WriteByte('\n')
	}
	return out.Flush()
}

func quote(s string) string {
	if s == "" || strings.ContainsAny(s, ",\"\r\n") {
		return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
	}
	return s
}

// Column reads one column, edits applied.
func (f *File) Column(i int) (*Column, error) {
	if i < 0 || i >= len(f.h.Cols) {
		return nil, fmt.Errorf("no column %d", i)
	}
	h := &f.h.Cols[i]
	if *f.h.Rows > f.MaxRows {
		return nil, fmt.Errorf("the table has %d rows, more than the limit of %d (raise File.MaxRows to read it)", *f.h.Rows, f.MaxRows)
	}
	c := &Column{Name: *h.Name, head: h, order: f.order}
	var err error
	if h.T == "list" {
		err = f.listColumn(h, c)
	} else {
		err = f.packedColumn(h, c)
	}
	if err != nil {
		return nil, fmt.Errorf("column %d: %w", i, err)
	}
	if len(c.Kind) != int(*f.h.Rows) {
		return nil, bad("column %d has %d rows, the table has %d", i, len(c.Kind), *f.h.Rows)
	}
	if h.NZ != nil {
		if err := f.minusZero(*h.NZ, c); err != nil {
			return nil, fmt.Errorf("column %d: %w", i, err)
		}
	}
	if h.TX != nil {
		if err := f.ownTexts(*h.TX, c); err != nil {
			return nil, fmt.Errorf("column %d: %w", i, err)
		}
	}
	f.applyPatch(uint32(i), c)
	return c, nil
}

// ownTexts: how the listed number cells were written, where the number alone cannot tell.
func (f *File) ownTexts(r ref, c *Column) error {
	b, err := f.frame(r)
	if err != nil {
		return err
	}
	if len(b) < 4 {
		return bad("the list of own texts is cut short")
	}
	n := uint64(binary.LittleEndian.Uint32(b))
	if n > uint64(len(c.Kind)) || uint64(len(b)) < 4+4*n {
		return bad("the list of own texts is cut short")
	}
	gaps, text := b[4:4+4*n], string(b[4+4*n:])
	if n == 0 && text != "" || n > 0 && uint64(strings.Count(text, "\n")) != n-1 {
		return bad("the list of own texts has the wrong number of texts")
	}
	if !utf8.ValidString(text) {
		return bad("the list of own texts is not UTF-8")
	}
	c.own = make(map[uint32]string, n)
	row := uint64(0)
	for i := uint64(0); i < n; i++ {
		d := uint64(binary.LittleEndian.Uint32(gaps[4*i:]))
		row += d
		if i > 0 && d == 0 || row >= uint64(len(c.Kind)) || c.Kind[row] != Number {
			return bad("the list of own texts names a row that holds no number")
		}
		var t string
		t, text, _ = strings.Cut(text, "\n")
		c.own[uint32(row)] = t
	}
	return nil
}

// minusZero: the listed rows hold 0 in the column and mean -0.
func (f *File) minusZero(r ref, c *Column) error {
	b, err := f.frame(r)
	if err != nil {
		return err
	}
	if len(b)%4 != 0 {
		return bad("the minus zero list has the wrong size")
	}
	row := uint64(0)
	for i := 0; i < len(b); i += 4 {
		d := uint64(binary.LittleEndian.Uint32(b[i:]))
		row += d
		if i > 0 && d == 0 || row >= uint64(len(c.Kind)) || c.Kind[row] != Number || c.Num[row] != 0 {
			return bad("the minus zero list names a row that is not zero")
		}
		c.Num[row] = math.Copysign(0, -1)
	}
	return nil
}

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

func (f *File) packedColumn(h *colHead, c *Column) error {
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
	if h.FK != nil && len(h.FK) != len(h.F) {
		return bad("the segment counts do not match the frames")
	}
	si, tmp := 0, []int64(nil)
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
			n := int(rows)
			switch pk {
			case 2:
				if size != uint64(n)*8 {
					return bad("a number segment has the wrong size")
				}
				kind, nums, _ := c.grow(n, true, false)
				for i := range nums {
					if v := math.Float64frombits(binary.LittleEndian.Uint64(data[8*i:])); v == v {
						kind[i], nums[i] = Number, v
					}
				}
			case 3:
				if err := textSegment(data, n, c); err != nil {
					return err
				}
			default:
				if tmp, err = c.blocks(data, n, ty, pow10[scale], words, tmp); err != nil {
					return err
				}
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

func textSegment(b []byte, n int, c *Column) error {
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
		kind[i], strs[i] = Text, s[at:at+int(l)]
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

func (f *File) listColumn(h *colHead, c *Column) error {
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
			if h.Ty != nil && (v != math.Trunc(v) || math.Abs(v) > maxDate || v == 0 && math.Signbit(v)) {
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
	for _, p := range h.F {
		b, err := f.piece(p)
		if err != nil {
			return err
		}
		if len(b)%h.W != 0 || len(b)/h.W > int(*f.h.Rows)-len(c.Kind) {
			return bad("a list column has the wrong number of rows")
		}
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
	if h := f.h.Cols[i]; h.Ty != nil || slices.ContainsFunc(h.Segs, func(s [2]int64) bool { return s[1] == 1 }) {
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
