// lfcp4-read: look into LFCP format 4 files. Copyright (c) 2026 LFC Foundry. MIT License.
package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math"
	"os"

	lfcp4 "github.com/lfcfoundry/JS-modules/modules/lfcp-readers/go"
)

const usage = `lfcp4-read info FILE   rows and columns
lfcp4-read csv  FILE   the table as CSV
lfcp4-read sums FILE   one fingerprint per column (compare readers with it)`

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, usage)
		os.Exit(2)
	}
	if err := run(os.Args[1], os.Args[2]); err != nil {
		fmt.Fprintln(os.Stderr, "lfcp4-read:", err)
		os.Exit(1)
	}
}

func run(cmd, name string) error {
	f, err := lfcp4.Open(name)
	if err != nil {
		return err
	}
	defer f.Close()
	out := bufio.NewWriterSize(os.Stdout, 1<<16)
	defer out.Flush()
	names := f.Names()
	switch cmd {
	case "info":
		fmt.Fprintf(out, "%d rows, %d columns", f.Rows, len(names))
		if f.Edited {
			fmt.Fprint(out, ", edits applied")
		}
		fmt.Fprintln(out)
		for i, n := range names {
			fmt.Fprintf(out, "%d\t%s\t%s\n", i, n, f.Describe(i))
		}
	case "sums":
		for i := range names {
			c, err := f.Column(i)
			if err != nil {
				return err
			}
			fmt.Fprintf(out, "%d\t%s\n", i, Sum(c))
		}
	case "csv":
		return f.WriteCSV(out)
	default:
		return fmt.Errorf("unknown command %q\n%s", cmd, usage)
	}
	return nil
}

// Sum is a fingerprint of every value: SHA-256 over the four parts' own SHA-256
// (a kind byte per row; f64 of numbers and dates; u32 text lengths; text bytes).
func Sum(c *lfcp4.Column) string {
	var h [4][]byte
	kinds, nums, lens, text := sha256.New(), sha256.New(), sha256.New(), sha256.New()
	kinds.Write(c.Kind)
	nb, lb, tb := bufio.NewWriterSize(nums, 1<<16), bufio.NewWriterSize(lens, 1<<16), bufio.NewWriterSize(text, 1<<16)
	var b [8]byte
	for r, k := range c.Kind {
		switch k {
		case lfcp4.Number, lfcp4.Date:
			binary.LittleEndian.PutUint64(b[:], math.Float64bits(c.Num[r]))
			nb.Write(b[:])
		case lfcp4.Text:
			binary.LittleEndian.PutUint32(b[:], uint32(len(c.Str[r])))
			lb.Write(b[:4])
			tb.WriteString(c.Str[r])
		}
	}
	nb.Flush()
	lb.Flush()
	tb.Flush()
	h[0], h[1], h[2], h[3] = kinds.Sum(nil), nums.Sum(nil), lens.Sum(nil), text.Sum(nil)
	all := sha256.New()
	for _, x := range h {
		all.Write(x)
	}
	return fmt.Sprintf("%x", all.Sum(nil))[:32]
}
