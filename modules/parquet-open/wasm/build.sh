#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds pq.wasm from pq.c together with the decoders of the pinned zstd and libdeflate releases. Needs clang 18 with the wasm32 target, wasm-ld, curl and sha256sum.
# Nothing from the two packages is run, only compiled.
#   sh wasm/build.sh            then: python3 wasm/embed.py
#   sh wasm/build.sh --check    builds to a temporary file and exits 1 when it is not byte for byte the file that ships
set -e
cd "$(dirname "$0")"
W=${PQ_WORK:-/tmp/lfc-parquet-open-src}; mkdir -p "$W"
get() { [ -d "$W/$1" ] && return; curl -fsSL -o "$W/$1.tar.gz" "$2"; echo "$3  $W/$1.tar.gz" | sha256sum -c -; tar xzf "$W/$1.tar.gz" -C "$W"; }
get zstd-1.6.0 https://github.com/facebook/zstd/releases/download/v1.6.0/zstd-1.6.0.tar.gz 2ba599ae2a257976278e7e71e998433a387bfd18aa7b78678229fd5d84f5e9b8
get libdeflate-1.25 https://github.com/ebiggers/libdeflate/releases/download/v1.25/libdeflate-1.25.tar.gz fed5cd22f00f30cc4c2e5329f94e2b8a901df9fa45ee255cb70e2b0b42344477
Z="$W/zstd-1.6.0/lib"; L="$W/libdeflate-1.25"; K="$(cd ../../zstd-kit/wasm && pwd)"
F="--target=wasm32 -O3 -msimd128 -mbulk-memory -mnontrapping-fptoint -nostdlib -ffreestanding -fno-builtin-memcpy -fno-builtin-memset -DNDEBUG -DDEBUGLEVEL=0 -DZSTD_DISABLE_ASM -DZSTD_NO_TRACE -DZSTD_LEGACY_SUPPORT=0 -DZSTD_STRIP_ERROR_STRINGS -DHAVE_CONFIG_H=0 -DFREESTANDING -include $K/zstd-freestanding.h -I$K/stubs -I$Z -I$Z/common -I$L"
LD="-Wl,--no-entry -Wl,--export=__heap_base -Wl,--initial-memory=1048576 -Wl,--max-memory=1073741824 -Wl,-z,stack-size=65536 -Wl,--strip-all -Wl,--global-base=1024"
b() { clang $F $LD -o "$1" pq.c "$Z/common/entropy_common.c" "$Z/common/error_private.c" "$Z/common/fse_decompress.c" "$Z/common/zstd_common.c" "$Z/common/xxhash.c" "$Z/decompress/huf_decompress.c" "$Z/decompress/zstd_ddict.c" "$Z/decompress/zstd_decompress.c" "$Z/decompress/zstd_decompress_block.c" "$L/lib/deflate_decompress.c" "$L/lib/gzip_decompress.c" "$L/lib/zlib_decompress.c" "$L/lib/adler32.c" "$L/lib/crc32.c" "$L/lib/utils.c"; }
case "$1" in
  --check) T=$(mktemp); b "$T"; if cmp -s "$T" pq.wasm; then echo "pq.wasm is what pq.c builds"; rm -f "$T"; else echo "pq.wasm is NOT what pq.c builds"; rm -f "$T"; exit 1; fi ;;
  *) b pq.wasm; wc -c pq.wasm ;;
esac
