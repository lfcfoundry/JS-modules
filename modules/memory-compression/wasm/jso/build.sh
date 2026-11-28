#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds jso-kernels.wasm from jso-kernels.c and prints its size. Needs clang with the wasm32 target and wasm-ld.
set -e
cd "$(dirname "$0")"
clang --target=wasm32 -O3 -nostdlib -ffreestanding -fno-builtin -ffp-contract=off \
  -Wl,--no-entry -Wl,--export=__heap_base -Wl,--export=tpl_scan -Wl,--export=ts_pack -Wl,--export=fsst_tbl -Wl,--export=fsst_init -Wl,--export=fsst_encode_col -Wl,--export=fsst_decode_col -Wl,--export=rans_dec -Wl,--export=rans_enc -Wl,--export=planes_split -Wl,--export=planes_join -Wl,--export=plane_stats -Wl,--export=bp_unpack -Wl,--export=bp_pack -Wl,--export=delta_enc -Wl,--export=delta2_enc -Wl,--export=delta_dec -Wl,--export=block_stats -Wl,--export=alp_enc -Wl,--export=dec_split -Wl,--export=eg_enc -Wl,--export=ent_split -Wl,--export=enc_tree -Wl,--export=eg_bits -Wl,--export=eg_dec -Wl,--export=ent_dec -Wl,--export=rle_dec -Wl,--export=dec_join -Wl,--export=dec_block -Wl,--export=set_tbl -Wl,--export=enc_search -Wl,--export=fdict_map \
  -Wl,--initial-memory=1048576 -Wl,--max-memory=1073741824 -Wl,-z,stack-size=262144 -Wl,--strip-all -Wl,--global-base=1024 \
  -o jso-kernels.wasm jso-kernels.c
wc -c jso-kernels.wasm
