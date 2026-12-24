// Copyright (c) 2026 LFC Foundry. MIT License.
package main

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Conformance (SPEC.md section 5): NAME.json.lfc decodes to the rows of NAME.ndjson; NAME.x.json.lfc returns the NDJSON bytes exactly.
// Rows are compared as canonical text of this program's own parser, so check_vectors.py repeats the value check with Python's json module.
func TestVectors(t *testing.T) {
	files, _ := filepath.Glob("../vectors/*.ndjson")
	if len(files) == 0 {
		t.Fatal("no vectors found")
	}
	for _, src := range files {
		base := strings.TrimSuffix(src, ".ndjson")
		raw, _ := os.ReadFile(src)
		var want [][]byte
		for _, l := range bytes.Split(raw, []byte{'\n'}) {
			if len(bytes.TrimSpace(l)) == 0 {
				continue
			}
			v, err := parseJSON(l)
			if err != nil {
				t.Fatalf("%s: %v", src, err)
			}
			want = append(want, appendJSON(nil, v))
		}
		for _, name := range []string{base + ".json.lfc", base + ".x.json.lfc"} {
			data, _ := os.ReadFile(name)
			f, err := Open(data)
			if err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			rows, err := f.ReadRows()
			if err != nil || len(rows) != len(want) {
				t.Fatalf("%s: %d rows (%v), want %d", name, len(rows), err, len(want))
			}
			for i, r := range rows {
				if got := appendJSON(nil, r); !bytes.Equal(got, want[i]) {
					t.Errorf("%s row %d: %s want %s", name, i, got, want[i])
				}
			}
		}
		data, _ := os.ReadFile(base + ".x.json.lfc")
		f, _ := Open(data)
		if text, err := f.ReadText(); err != nil || !bytes.Equal(text, raw) {
			t.Errorf("%s.x: byte-exact text differs (%v)", base, err)
		}
	}
}

// Files with right checksums but a broken block table, header or flags: refused when opened, with a plain message.
func TestBrokenTables(t *testing.T) {
	src, err := os.ReadFile("../vectors/flat-mixed.json.lfc")
	if err != nil {
		t.Fatal(err)
	}
	good, err := Open(src)
	if err != nil {
		t.Fatal(err)
	}
	table := string(good.sec[2])
	build := func(change map[int]string, twice int) []byte {
		foot := []byte{0}
		put := func(id int, b []byte) {
			foot = binary.LittleEndian.AppendUint16(foot, uint16(id))
			foot = binary.LittleEndian.AppendUint16(foot, 1)
			foot = append(binary.LittleEndian.AppendUint32(foot, uint32(len(b))), b...)
		}
		for _, id := range []int{1, 2, 12} {
			if c, ok := change[id]; !ok {
				put(id, good.sec[id])
			} else if c != "" {
				put(id, []byte(c))
			}
			if id == twice {
				put(id, good.sec[id])
			}
		}
		out := append(append([]byte{}, src[:good.bodyEnd]...), foot...)
		out = binary.LittleEndian.AppendUint32(out, uint32(len(foot)))
		out = binary.LittleEndian.AppendUint32(out, crc32.ChecksumIEEE(foot))
		return append(out, src[len(src)-8:]...)
	}
	if f, err := Open(build(nil, 0)); err != nil {
		t.Fatal("the rebuilt file does not open: ", err)
	} else if rows, err := f.ReadRows(); err != nil || len(rows) != 3 {
		t.Fatal("the rebuilt file reads wrongly: ", len(rows), err)
	}
	v, _ := parseJSON([]byte(table))
	entry := func(i int, with string) string { // the table with item i of its first entry replaced
		a, out := v.([]any)[0].([]any), "[["
		for k, x := range a {
			if k > 0 {
				out += ","
			}
			if k == i {
				out += with
			} else {
				out += string(appendJSON(nil, x))
			}
		}
		return out + "]]"
	}
	broken := map[string][]byte{"no block table": build(map[int]string{2: ""}, 0), "no header": build(map[int]string{1: ""}, 0), "no flags": build(map[int]string{12: ""}, 0), "two block tables": build(nil, 2)}
	for _, x := range []string{"null", "false", "0", `""`, `"x"`, "{}", "[]", "[null]", "[[]]", "[{}]", `["abcde"]`, "[[0,1,2,3,4]]"} {
		broken["block table "+x] = build(map[int]string{2: x}, 0)
	}
	for i := range 6 {
		for _, x := range []string{"null", "false", `"xy"`, "[]", "{}", "-1", "0.5", "1e300"} {
			broken["block entry "+entry(i, x)] = build(map[int]string{2: entry(i, x)}, 0)
		}
	}
	for _, x := range []string{"0", "1", "2", "4"} {
		broken["wrong row count "+x] = build(map[int]string{2: entry(3, x)}, 0)
	}
	for _, x := range []string{"null", "[]", "0", `"x"`, `{"rows":null}`, `{"rows":"3"}`, `{"rows":-3}`, `{"rows":4}`} {
		broken["header "+x] = build(map[int]string{1: x}, 0)
	}
	for _, x := range []string{"null", "[]", "0"} {
		broken["flags "+x] = build(map[int]string{12: x}, 0)
	}
	for what, b := range broken {
		if f, err := Open(b); err == nil {
			t.Errorf("%s: was opened, %d blocks", what, len(f.blocks))
		} else if strings.Contains(err.Error(), "runtime error") {
			t.Errorf("%s: %v", what, err)
		}
	}
	// header and table agree on a wrong count: the block itself shows it
	f, err := Open(build(map[int]string{1: `{"rows":2}`, 2: entry(3, "2")}, 0))
	if err != nil {
		t.Fatal(err)
	}
	if rows, err := f.ReadRows(); err == nil || rows != nil {
		t.Error("a block with another row count was read")
	}
}
