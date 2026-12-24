// Copyright (c) 2026 LFC Foundry. MIT License.
package lfcp4

import (
	"math"
	"testing"
)

// The totals saved in a file must be those of its columns.
func TestAnswers(t *testing.T) {
	for _, name := range []string{"moved", "recipes"} {
		f, err := Open("../test/samples/" + name + ".small.f4d")
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		all, err := f.Answers()
		if err != nil || len(all) == 0 {
			t.Fatal(name, "has no saved totals:", err)
		}
		for _, a := range all {
			by, err := f.Column(a.By)
			if err != nil {
				t.Fatal(err)
			}
			place, rows := map[any]int{}, make([]float64, len(a.Keys))
			for i, k := range a.Keys {
				place[k] = i
			}
			key := make([]int, f.Rows)
			for r := range key {
				var k any
				switch by.Kind[r] {
				case Text:
					k = by.Text(r)
				case Number, Date:
					k = by.Num[r]
				}
				i, ok := place[k]
				if !ok {
					t.Fatal(name, "a group is missing:", k)
				}
				key[r] = i
				rows[i]++
			}
			for i := range rows {
				if rows[i] != a.Count[i] {
					t.Error(name, a.Keys[i], "rows", a.Count[i], "want", rows[i])
				}
			}
			for c, got := range a.Of {
				col, err := f.Column(c)
				if err != nil {
					t.Fatal(err)
				}
				n, sum := make([]float64, len(rows)), make([]float64, len(rows))
				for r, i := range key {
					if col.Kind[r] != Empty {
						v := col.Num[r]
						n[i]++
						sum[i] += v
						if v < got.Min[i] || v > got.Max[i] {
							t.Fatal(name, "column", c, "has", v, "outside its smallest and largest")
						}
					}
				}
				for i := range n {
					if n[i] != got.Values[i] || math.Abs(sum[i]-got.Sum[i]) > 1e-9*math.Max(1, math.Abs(sum[i])) {
						t.Error(name, "column", c, a.Keys[i], n[i], sum[i], "saved:", got.Values[i], got.Sum[i])
					}
				}
			}
		}
	}
	if f, err := Open("../test/samples/moved.edit.small.f4d"); err != nil {
		t.Fatal(err)
	} else if a, err := f.Answers(); a != nil || err != nil {
		t.Error("an edited table has saved totals", err)
	}
}
