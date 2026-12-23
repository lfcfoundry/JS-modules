#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License. Builds jump.wasm from jump.c (format 3 jump reads of number pages; paste its base64 into src/v2/core.js JUMP_WASM) (clang 18+, wasm32 target, wasm-ld).
set -e; cd "$(dirname "$0")"
clang --target=wasm32 -mnontrapping-fptoint -mbulk-memory -nostdlib -ffreestanding -fno-builtin -ffp-contract=off -O3 -msimd128 -Wl,--no-entry -Wl,--export=__heap_base -Wl,--export=jw_vprep -Wl,--export=jw_vread -Wl,--max-memory=1073741824 -Wl,--initial-memory=4194304 -Wl,-z,stack-size=65536 -Wl,--strip-all -Wl,--global-base=1024 -o jump.wasm jump.c
wc -c jump.wasm
