#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License. Builds squeeze.wasm from squeeze.c (text squeezed value by value for quickOpen files; paste its base64 into src/v2/core.js SQ_WASM) (clang 18+, wasm32 target, wasm-ld).
set -e; cd "$(dirname "$0")"
clang --target=wasm32 -O3 -nostdlib -fno-builtin -mbulk-memory -Wl,--no-entry -Wl,--export-dynamic -Wl,--max-memory=2147483648 -Wl,-z,stack-size=65536 -Wl,--strip-all -o squeeze.wasm squeeze.c
