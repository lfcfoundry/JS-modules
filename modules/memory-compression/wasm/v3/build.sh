#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds the V3 number format helpers: bt3e.wasm (packs pages) and bt3.wasm (reads pages), and prints their sizes. Needs clang with the wasm32 target and wasm-ld.
# Then: python3 modules/memory-compression/wasm/v3/embed.py, then python3 modules/memory-compression/build.py
set -e
cd "$(dirname "$0")"
F="--target=wasm32 -mnontrapping-fptoint -mbulk-memory -nostdlib -ffreestanding -fno-builtin -ffp-contract=off -Wall -Wl,--no-entry -Wl,--export=__heap_base -Wl,--max-memory=1073741824 -Wl,--strip-all -Wl,--global-base=1024"
clang $F -O2 -Wl,--export=v3_enc -Wl,--export=v3_split -Wl,--export=v3_pk10 -Wl,--initial-memory=16777216 -Wl,-z,stack-size=262144 -o bt3e.wasm bt3e.c
clang $F -O3 -msimd128 -Wl,--export=v3_page -Wl,--initial-memory=16777216 -Wl,-z,stack-size=65536 -o bt3.wasm bt3.c
wc -c bt3e.wasm bt3.wasm
