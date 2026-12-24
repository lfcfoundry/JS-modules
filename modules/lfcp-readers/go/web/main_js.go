//go:build js && wasm

// Copyright (c) 2026 LFC Foundry. MIT License.
// Browser entry for web/lfcp-readers.js: puts open, cells, csv and close on globalThis.__lfcp4Go. Each returns {ok} or {error}.
package main

import (
	"bytes"
	"fmt"
	"strings"
	"syscall/js"

	lfcp4 "github.com/lfcfoundry/JS-modules/modules/lfcp-readers/go"
)

type table struct {
	f    *lfcp4.File
	cols []*lfcp4.Column
}

var tables, last = map[int]*table{}, 0

func (t *table) column(i int) (*lfcp4.Column, error) {
	if i < 0 || i >= len(t.cols) {
		return nil, fmt.Errorf("no column %d", i)
	}
	if t.cols[i] == nil {
		c, err := t.f.Column(i)
		if err != nil {
			return nil, err
		}
		t.cols[i] = c
	}
	return t.cols[i], nil
}

func call(fn func(a []js.Value) (any, error)) js.Func {
	return js.FuncOf(func(_ js.Value, a []js.Value) any {
		v, err := fn(a)
		if err != nil {
			return map[string]any{"error": err.Error()}
		}
		return map[string]any{"ok": v}
	})
}

// text readies a string for the page: the hand-over drops one byte-order mark at the start, so a text that begins with one gets a second.
func text(s string) string {
	if strings.HasPrefix(s, "\ufeff") {
		return "\ufeff" + s
	}
	return s
}

func get(a js.Value) (*table, error) {
	if t := tables[a.Int()]; t != nil {
		return t, nil
	}
	return nil, fmt.Errorf("this table was closed")
}

func main() {
	js.Global().Set("__lfcp4Go", map[string]any{
		"open": call(func(a []js.Value) (any, error) {
			b := make([]byte, a[0].Get("length").Int())
			js.CopyBytesToGo(b, a[0])
			f, err := lfcp4.New(bytes.NewReader(b), int64(len(b)))
			if err != nil {
				return nil, err
			}
			f.MaxFrame, f.MaxRows = 256<<20, 20_000_000 // a page has far less room than a program
			names, kinds := []any{}, []any{}
			for i, n := range f.Names() {
				names, kinds = append(names, text(n)), append(kinds, f.Describe(i))
			}
			last++
			tables[last] = &table{f, make([]*lfcp4.Column, len(names))}
			return map[string]any{"id": last, "rows": f.Rows, "edited": f.Edited, "names": names, "kinds": kinds}, nil
		}),
		// cells(id, column, from, n): the cells as written in the original CSV, null = empty
		"cells": call(func(a []js.Value) (any, error) {
			t, err := get(a[0])
			if err != nil {
				return nil, err
			}
			c, err := t.column(a[1].Int())
			if err != nil {
				return nil, err
			}
			from := max(0, a[2].Int())
			out := []any{}
			for r := from; r < min(t.f.Rows, from+a[3].Int()); r++ {
				if c.Kind[r] == lfcp4.Empty {
					out = append(out, nil)
				} else {
					out = append(out, text(c.Written(r)))
				}
			}
			return out, nil
		}),
		"csv": call(func(a []js.Value) (any, error) {
			t, err := get(a[0])
			if err != nil {
				return nil, err
			}
			var b bytes.Buffer
			if err := t.f.WriteCSV(&b); err != nil {
				return nil, err
			}
			u := js.Global().Get("Uint8Array").New(b.Len())
			js.CopyBytesToJS(u, b.Bytes())
			return u, nil
		}),
		"close": call(func(a []js.Value) (any, error) {
			delete(tables, a[0].Int())
			return true, nil
		}),
	})
	select {} // keep the runtime alive for later calls
}
