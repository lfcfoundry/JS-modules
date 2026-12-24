#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds re.wasm from re.c. Needs clang 18 with the wasm32 target.
# take.wasm is built from take.wat with binaryen 134 (npm): wasm-as take.wat --enable-gc --enable-reference-types --enable-bulk-memory -o take.wasm
#   sh wasm/build.sh            then: python3 wasm/embed.py
#   sh wasm/build.sh --check    builds to a temporary file and exits 1 when it is not byte for byte the file that ships
set -e
cd "$(dirname "$0")"
b() { clang --target=wasm32 -O3 -msimd128 -mbulk-memory -nostdlib -fno-builtin-memset -Wl,--no-entry -Wl,--export-memory -Wl,-z,stack-size=1048576 -Wl,--strip-all -o "$1" re.c; }
case "$1" in
  --check) T=$(mktemp); b "$T"; if cmp -s "$T" re.wasm; then echo "re.wasm is what re.c builds"; rm -f "$T"; else echo "re.wasm is NOT what re.c builds"; rm -f "$T"; exit 1; fi ;;
  *) b re.wasm; wc -c re.wasm ;;
esac
