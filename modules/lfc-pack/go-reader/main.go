//go:build !js

// Copyright (c) 2026 LFC Foundry. MIT License.
// lfcp-read: read an LFC-pack file (.json.lfc) and write NDJSON.
//
//	lfcp-read info FILE    rows, blocks, size, format version
//	lfcp-read rows FILE    canonical JSON, one row per line (what a value-exact file means)
//	lfcp-read text FILE    the NDJSON text: canonical for value-exact files, the original bytes for byte-exact files
//
// Format 2 tables (lfc-pack 1.0.0 and later) take the same commands (rows and text both give one JSON object per row), and:
//
//	lfcp-read head FILE    the column facts at the start of the file, as JSON
//	lfcp-read exact FILE   every column with numbers as the 16 hex digits of their bits (what the checks compare)
//	lfcp-read parts FILE   the names of the extra tables, documents and files inside the file
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"math"
	"os"
)

func mainV2(cmd string, data []byte) int {
	w := bufio.NewWriterSize(os.Stdout, 1<<20)
	defer w.Flush()
	bad := func(err error) int { w.Flush(); fmt.Fprintln(os.Stderr, "lfcp-read:", err); return 1 }
	switch cmd {
	case "info", "head":
		h, err := TableHead(data)
		if err != nil {
			return bad(err)
		}
		if cmd == "info" {
			fmt.Fprintf(w, "rows=%d columns=%d size=%d format=2 mode=%s\n", h.Rows, len(h.Cols), len(data), h.Mode)
			return 0
		}
		o, cols := &Obj{}, []any{}
		for _, c := range h.Cols {
			co := &Obj{}
			co.Set("name", c.Name)
			co.Set("type", c.TypeName)
			co.Set("nulls", float64(c.Nulls))
			co.Set("distinct", float64(c.Distinct))
			co.Set("longest", float64(c.Longest))
			if c.HasMinMax && !math.IsInf(c.Min, 0) && !math.IsInf(c.Max, 0) && c.Min == c.Min {
				co.Set("min", c.Min)
				co.Set("max", c.Max)
			}
			if c.Sorted != "" {
				co.Set("sorted", c.Sorted)
			}
			if c.Format != "" {
				co.Set("format", c.Format)
			}
			cols = append(cols, co)
		}
		o.Set("mode", h.Mode)
		o.Set("rows", float64(h.Rows))
		o.Set("cols", cols)
		o.Set("app", h.App)
		w.Write(append(appendJSON(nil, o), '\n'))
	case "rows", "text":
		rows, err := v2Rows(data)
		if err != nil {
			return bad(err)
		}
		var buf []byte
		for _, r := range rows {
			buf = append(appendJSON(buf[:0], r), '\n')
			w.Write(buf)
		}
	case "exact":
		cols, err := ReadTable(data)
		if err != nil {
			return bad(err)
		}
		w.Write(v2Exact(cols))
	case "parts":
		t, d, b, err := ReadParts(data)
		if err != nil {
			return bad(err)
		}
		out := map[string]any{"tables": map[string]json.RawMessage{}, "docs": map[string]json.RawMessage{}, "blobs": map[string]string{}}
		for k, v := range t {
			out["tables"].(map[string]json.RawMessage)[k] = v2Exact(v)
		}
		for k, v := range d {
			out["docs"].(map[string]json.RawMessage)[k] = appendJSON(nil, v)
		}
		for k, v := range b {
			out["blobs"].(map[string]string)[k] = fmt.Sprintf("%x", v)
		}
		j, _ := json.Marshal(out)
		w.Write(j)
	default:
		fmt.Fprintln(os.Stderr, "unknown command", cmd)
		return 2
	}
	return 0
}

func main() {
	if len(os.Args) < 3 {
		fmt.Fprintln(os.Stderr, "usage: lfcp-read info|rows|text|head|exact|parts FILE.lfc")
		os.Exit(2)
	}
	data, err := os.ReadFile(os.Args[2])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if os.Args[1] == "mj" { // a memory-compression number page (the checks use it)
		var out []float64
		func() {
			defer catchV2(&err)
			if len(data) > 2 && (data[0] != 'M' || (data[1] != 'J' && data[1] != 'C')) { // a bare picker column (its count comes first)
				r := &pkr{b: data}
				out = pkColumn(data, int(r.vi()))
			} else {
				out = mjNumbers(data)
			}
		}()
		if err != nil {
			fmt.Fprintln(os.Stderr, "lfcp-read:", err)
			os.Exit(1)
		}
		os.Stdout.Write(v2Exact([]*V2Col{{Name: "v", Num: out}}))
		return
	}
	if IsTableFile(data) {
		os.Exit(mainV2(os.Args[1], data))
	}
	f, err := Open(data)
	if err != nil {
		fmt.Fprintln(os.Stderr, "lfcp-read:", err)
		os.Exit(1)
	}
	w := bufio.NewWriterSize(os.Stdout, 1<<20)
	defer w.Flush()
	switch os.Args[1] {
	case "info":
		fmt.Fprintf(w, "rows=%d blocks=%d size=%d format=%d.%d\n", f.Rows(), len(f.blocks), len(data), f.major, f.minor)
		if len(os.Args) > 3 && os.Args[3] == "-v" { // decode everything once and list the flat column types met
			f.ReadRows()
			fmt.Fprintln(w, "column types:", colTypes)
		}
	case "rows":
		rows, err := f.ReadRows()
		if err != nil {
			w.Flush()
			fmt.Fprintln(os.Stderr, "lfcp-read:", err)
			os.Exit(1)
		}
		var buf []byte
		for _, r := range rows {
			buf = appendJSON(buf[:0], r)
			buf = append(buf, '\n')
			w.Write(buf)
		}
	case "text":
		t, err := f.ReadText()
		if err != nil {
			fmt.Fprintln(os.Stderr, "lfcp-read:", err)
			os.Exit(1)
		}
		w.Write(t)
	default:
		fmt.Fprintln(os.Stderr, "unknown command", os.Args[1])
		os.Exit(2)
	}
}
