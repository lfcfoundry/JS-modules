#!/usr/bin/env python3
# Copyright (c) 2026 LFC Foundry. MIT License.
"""Puts wasm/v3/bt3e.wasm and bt3.wasm into src/v3.js between the V3E and V3D markers (base64 text).
Run after build.sh:  python3 modules/memory-compression/wasm/v3/embed.py, then python3 modules/memory-compression/build.py"""
import base64, os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
js_path = os.path.join(here, '..', '..', 'src', 'v3.js')
src = open(js_path).read()
for tag, name in (('V3E', 'bt3e.wasm'), ('V3D', 'bt3.wasm')):
    b64 = base64.b64encode(open(os.path.join(here, name), 'rb').read()).decode()
    src, n = re.subn(r"(/\*" + tag + r":BEGIN\*/)'[^']*'(/\*" + tag + r":END\*/)", lambda m: m.group(1) + "'" + b64 + "'" + m.group(2), src)
    if n != 1: sys.exit(tag + ' markers not found exactly once')
    print('%s: embedded %d bytes as %d characters' % (name, len(b64) * 3 // 4, len(b64)))
open(js_path, 'w').write(src)
