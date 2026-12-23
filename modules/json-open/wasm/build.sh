#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds jo.wasm from jo.c. Needs clang 18 with the wasm32 target.
#   sh wasm/build.sh            then: python3 wasm/embed.py
#   sh wasm/build.sh --check    builds to a temporary file and exits 1 when it is not byte for byte the file that ships
set -e
cd "$(dirname "$0")"
b() { clang --target=wasm32 -O3 -msimd128 -mbulk-memory -mnontrapping-fptoint -nostdlib -ffreestanding -Wno-int-to-pointer-cast -Wno-pointer-to-int-cast -Wl,--no-entry -Wl,--export=__heap_base -Wl,--initial-memory=4194304 -Wl,-z,stack-size=16384 -Wl,--strip-all -Wl,--global-base=1024 -o "$1" jo.c; }
case "$1" in
  --check) T=$(mktemp); b "$T"; if cmp -s "$T" jo.wasm; then echo "jo.wasm is what jo.c builds"; rm -f "$T"; else echo "jo.wasm is NOT what jo.c builds"; rm -f "$T"; exit 1; fi ;;
  *) b jo.wasm; wc -c jo.wasm ;;
esac
