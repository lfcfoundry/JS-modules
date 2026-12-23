#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License. Builds fix.wasm from fix.c (number pages of quickOpen files; paste its base64 into src/v2/core.js FIX_WASM) (clang 18+, wasm32 target, wasm-ld).
set -e; cd "$(dirname "$0")"
clang --target=wasm32 -O3 -nostdlib -ffreestanding -fno-builtin -ffp-contract=off -msimd128 -mbulk-memory -mnontrapping-fptoint -Wl,--no-entry -Wl,--export-dynamic -Wl,--max-memory=2147483648 -Wl,-z,stack-size=65536 -Wl,--strip-all -o fix.wasm fix.c
