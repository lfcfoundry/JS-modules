#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License.
# Rebuilds web/lfcp-readers.js from the Go source. Needs Go and python3 (standard library only).
# The result depends only on the source, go.sum and the Go version (the shipped file: go1.27.5): -trimpath, no build id, no commit stamp, gzip without a timestamp.
set -eu
cd "$(dirname "$0")/../go"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
GOOS=js GOARCH=wasm go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o "$T/r.wasm" ./web
gzip -9 -n -c "$T/r.wasm" > "$T/r.gz"
python3 -I - "$T" <<'PY'
import base64, re, subprocess, sys
glue = open(subprocess.check_output(['go', 'env', 'GOROOT']).decode().strip() + '/lib/wasm/wasm_exec.js').read()
glue = re.sub(r'^"use strict";\n', '', glue, flags=re.M)
out = open('../web/lfcp-readers.src.js').read().replace('/*@@WASM_EXEC@@*/', glue).replace('@@WASM@@', base64.b64encode(open(sys.argv[1] + '/r.gz', 'rb').read()).decode())
out.encode('ascii')
open('../web/lfcp-readers.js', 'w').write(out)
print('lfcp-readers.js', len(out), 'bytes; wasm', len(open(sys.argv[1] + '/r.wasm', 'rb').read()), 'bytes; gz', len(open(sys.argv[1] + '/r.gz', 'rb').read()), 'bytes')
PY
