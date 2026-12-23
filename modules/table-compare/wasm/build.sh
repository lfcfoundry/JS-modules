#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds tc.wasm from tc.c. Needs clang 18 with the wasm32 target.
#   sh wasm/build.sh            then: python3 wasm/embed.py
#   sh wasm/build.sh --check    builds to a temporary file and exits 1 when it is not byte for byte the file that ships
set -e
cd "$(dirname "$0")"
b() { clang --target=wasm32 -O3 -nostdlib -msimd128 -mbulk-memory -Wall -Wno-unused-function -Wl,--no-entry -Wl,--initial-memory=1048576 -Wl,--max-memory=536870912 -Wl,-z,stack-size=65536 -Wl,--export=__heap_base -Wl,--strip-all -o "$1" tc.c; }
case "$1" in
  --check) T=$(mktemp); b "$T"; if cmp -s "$T" tc.wasm; then echo "tc.wasm is what tc.c builds"; rm -f "$T"; else echo "tc.wasm is NOT what tc.c builds"; rm -f "$T"; exit 1; fi ;;
  *) b tc.wasm; wc -c tc.wasm ;;
esac
