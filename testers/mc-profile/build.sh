#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds bt3e-prof.wasm for memory-compression-pack-profile.html: the V3 page packer of memory-compression with its step timers on (V3PROF).
# Same flags as modules/memory-compression/wasm/v3/build.sh, plus the timers' clock (imported as env.now). Needs clang with the wasm32 target and wasm-ld.
set -e
cd "$(dirname "$0")"
clang --target=wasm32 -O2 -DV3PROF -mnontrapping-fptoint -mbulk-memory -nostdlib -ffreestanding -fno-builtin -ffp-contract=off -Wall -Wl,--no-entry -Wl,--export=__heap_base -Wl,--export=v3_enc -Wl,--export=v3_split -Wl,--export=v3_prof -Wl,--allow-undefined -Wl,--max-memory=1073741824 -Wl,--strip-all -Wl,--global-base=1024 -Wl,--initial-memory=16777216 -Wl,-z,stack-size=262144 -o bt3e-prof.wasm ../../modules/memory-compression/wasm/v3/bt3e.c
wc -c bt3e-prof.wasm
