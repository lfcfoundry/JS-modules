#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License. Builds text.wasm from text.c (clang 18+, wasm32 target, wasm-ld).
set -e; cd "$(dirname "$0")"
clang --target=wasm32 -O3 -nostdlib -fno-builtin -mbulk-memory -Wl,--no-entry -Wl,--export-dynamic -Wl,--export=__heap_base -Wl,--max-memory=2147483648 -Wl,-z,stack-size=65536 -Wl,--strip-all -o text.wasm text.c
wc -c text.wasm; base64 -w0 text.wasm > text.wasm.b64
