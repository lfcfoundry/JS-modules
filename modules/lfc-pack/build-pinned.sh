#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# lfc-pack 2.0 work: build.py with memory-compression's source pinned to the commit lfc-pack 1.8.4 was built from (4.1.0,
# 4272591), so the number pieces stay byte-identical to 1.8.4 until format 3 takes memory-compression 4.2 on purpose.
set -e
here=$(cd "$(dirname "$0")" && pwd); pin=${MC_PIN:-4272591}; t=$(mktemp -d)
git -C "$here/../.." archive "$pin" modules/memory-compression/src | tar -x -C "$t"
MC_SRC="$t/modules/memory-compression/src" python3 "$here/build.py"; rm -rf "$t"
