#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License. Builds v2-text.wasm from v2-text.c (format 2 word finding; paste its base64 into src/v2/core.js TEXT_WASM) (clang 18+, wasm32 target, wasm-ld).
set -e; cd "$(dirname "$0")"
clang --target=wasm32 -O3 -nostdlib -fno-builtin -mbulk-memory -Wl,--no-entry -Wl,--export-dynamic -Wl,--export=__heap_base -Wl,--max-memory=2147483648 -Wl,-z,stack-size=65536 -Wl,--strip-all -o v2-text.wasm v2-text.c
wc -c v2-text.wasm; base64 -w0 v2-text.wasm
