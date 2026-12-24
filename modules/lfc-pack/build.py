#!/usr/bin/env python3
# Copyright (c) 2026 LFC Foundry. MIT License.
# Version 2.0.6 (API 2)
# Concatenates src/*.js into lfc-pack.js and embeds the wasm modules (the four big ones deflated, then base64; lfc-pack-read.js keeps plain base64). Run from anywhere.
import base64, os, struct, sys, zlib
here = os.path.dirname(os.path.abspath(__file__))
order = ['head', 'util', 'mcv3', 'wasm', 'zstd', 'shred', 'nested', 'flat', 'container', 'summary', 'sort', 'graph', 'geo', 'views', 'api', 'delta', 'pool', 'v2', 'v2-api', 'tail']
kit = os.path.join(here, '..', 'zstd-kit')   # zstd-kit holds the Zstandard WebAssembly build and its JavaScript wrapper (split out 0.10.32)
import re
MC_SRC = os.environ.get('MC_SRC') or os.path.join(here, '..', 'memory-compression', 'src')   # 2.0 build: MC_SRC names the memory-compression source the build pins (see HANDOFF)
def mcv3():   # 0.27.0: the number format of memory-compression (its src/v3.js, owned by that module) inside one closure, so both modules write and read the same 'M' column bytes
    t = open(os.path.join(MC_SRC, 'v3.js'), encoding='utf-8').read()
    t = re.sub(r'\A// Copyright \(c\) 2026 LFC Foundry[^\n]*\n', '', t)
    t = t.replace('modelling', 'modeling').replace('Integer maths', 'Integer math')   # the pinned source predates the American English pass (comments only)
    return ("  // ================================================================ memory-compression's V3 number format (built from modules/memory-compression/src/v3.js; do not edit here)\n"
            "  var MCV3 = (function () {\n"
            "  function wasmForbidden() { return false; }   // lfc-pack does not read page policies; a failed WebAssembly start falls back to the JavaScript inside\n"
            "  function idleSoon() { }   // memory-compression's buffer pool hint; lfc-pack keeps no pool\n"
            "  function b64bytes(t) { if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(t); var bin = atob(t), u = new Uint8Array(bin.length), i; for (i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }\n"
            + t + "\n  return V3;\n  })();\n")
def mcslim():   # 1.2.3: only the memory-compression pieces format 2 calls (see src/mc-slim.js), from that module's src/, so the bytes stay its bytes
    mcs = MC_SRC
    def rd(n): return re.sub(r'\A// Copyright \(c\) 2026 LFC Foundry[^\n]*\n', '', open(os.path.join(mcs, n), encoding='utf-8').read())
    core = rd('core.js'); m = "})(typeof self !== 'undefined' ? self : this, function () {\n"
    core = core[core.index(m) + len(m):core.rindex('});')]
    jso = rd('jso-layer.js')
    i = jso.index('  var TRIE_NODES = 1024, KERNELS_B64 = '); j = jso.index('  function kwRoom('); j = jso.index('\n  }\n', j) + 5
    kw = jso[i:j]; assert 'function kwGet(' in kw and 'function kwTrim(' in kw and 'function b64bytes(' in kw
    i = jso.index('  function narrow(lens, n) {'); j = jso.index('\n  }\n', i) + 5; nar = jso[i:j]
    t = rd('picker.js')
    sl = re.sub(r'\A// Copyright \(c\) 2026 LFC Foundry[^\n]*\n', '', open(os.path.join(here, 'src', 'mc-slim.js'), encoding='utf-8').read())
    for k, v in (('KW', kw), ('NARROW', nar), ('PK', t)):
        mk = '  /*MC-SLIM:%s*/\n' % k; assert sl.count(mk) == 1; sl = sl.replace(mk, v.rstrip('\n') + '\n')
    return ("  var MC = (function () {\n" + core + "  })();\n" + sl).replace('modelling', 'modeling').replace('Integer maths', 'Integer math')

def v2():   # 1.0.0: format 2 tables. zstd-kit's API over its own instance of this file's Zstandard build (no second copy of the bytes), memory-compression in a closure (no globals), then src/v2/*.js
    zk = open(os.path.join(kit, 'src', 'api.js'), encoding='utf-8').read().rstrip()
    assert zk.endswith('});'); zk = zk[:-3]
    a = "if (!P) P = WebAssembly.instantiate(fromB64(B64), {}).then(function (r) { Z = makeZstd(r.instance); return true; }, function (e) { P = null; throw e; });"
    assert a in zk; zk = zk.replace(a, "if (!P) P = WebAssembly.instantiate(wasmBytes(WASM['zstd-full'] ? 'zstd-full' : 'zstd-dec'), {}).then(function (r) { Z = makeZstd(r.instance); return true; }, function (e) { P = null; throw e; });   // its own compile of the Zstandard build above (sharing the format 1 instance, or a second instance of its module, made WebKitGTK reads 5 to 13% slower)")
    # 1.2.2: initSync() compiles it at once (format 2 is set up on its first use, which can be a plain read; every test browser compiles this size on the page thread)
    a = "  function need() {"; assert a in zk
    zk = zk.replace(a, "  function initSync() { if (!Z) { Z = makeZstd(new WebAssembly.Instance(new WebAssembly.Module(wasmBytes(WASM['zstd-full'] ? 'zstd-full' : 'zstd-dec')), {})); P = Promise.resolve(true); } return true; }\n" + a, 1)
    assert zk.count('init: init,') == 1; zk = zk.replace('init: init,', 'init: init, initSync: initSync,')
    zk = zk.replace('/*ZK:BEGIN*//*ZK:END*/', "''").replace('/*ZK-DEC*/false', "!WASM['zstd-full']")
    mc = mcslim()
    out = ("  // ================================================================ zstd-kit's API over the Zstandard build above (built from modules/zstd-kit/src/api.js; do not edit here)\n"
           "  var ZK = (function () {\n" + zk + "\n  })();\n"
           "  // ================================================================ memory-compression (modules/memory-compression/memory-compression.js, unchanged; its globals stay inside)\n"
           "  // made on first format 2 use (1.2.1): building it when the file loads doubled helper start-up for format 1 saves\n"
           "  var MC_MAKE = function () {\n  'use strict';\n" + mc + "\n  };\n")
    for n in ('core', 'edit', 'stream'):
        out += open(os.path.join(here, 'src', 'v2', n + '.js'), encoding='utf-8').read() + '\n'
    return out
src = ''.join(v2() if n == 'v2' else mcv3() if n == 'mcv3' else open(os.path.join(kit, 'src', 'zstd-core.js') if n == 'zstd' else os.path.join(here, 'src', n + '.js'), encoding='utf-8').read() for n in order)
mods = {'zstd-dec': '../zstd-kit/wasm/zstd-dec.wasm', 'zstd-full': '../zstd-kit/wasm/zstd-full.wasm', 'core': 'wasm/core.wasm', 'core-plain': 'wasm/core-plain.wasm'}
def packed(path):   # 4-byte size, then raw DEFLATE (level 9), then base64; src/wasm.js unpacks it
    raw = open(os.path.join(here, path), 'rb').read(); c = zlib.compressobj(9, zlib.DEFLATED, -15, 9)
    return base64.b64encode(struct.pack('<I', len(raw)) + c.compress(raw) + c.flush()).decode()
lit = '{' + ','.join('"%s":"%s"' % (k, packed(v)) for k, v in mods.items()) + '}'
a, b = '/*WASM:BEGIN*/', '/*WASM:END*/'; a_w, b_w = a, b
i = src.index(a); j = src.index(b)
tpl = base64.b64encode(open(os.path.join(here, 'wasm/tpl4.wasm'), 'rb').read()).decode()
src = src.replace('/*TPL:BEGIN*//*TPL:END*/', tpl)
src = src.replace('/*BD:BEGIN*//*BD:END*/', base64.b64encode(open(os.path.join(here, 'wasm/bdec.wasm'), 'rb').read()).decode())   # B40/B41: bit-packed column kernels (aggregate, wasm unpack), both builds
src = src.replace('/*FS:BEGIN*//*FS:END*/', base64.b64encode(open(os.path.join(here, 'wasm/flatscan.wasm'), 'rb').read()).decode())
fp = base64.b64encode(open(os.path.join(here, 'wasm/flatscan-plain.wasm'), 'rb').read()).decode()   # no-SIMD copy of the flat scanner: only the full build (it packs) carries it
src = src.replace('/*RS:BEGIN*//*RS:END*/', base64.b64encode(open(os.path.join(here, 'wasm/rowscan.wasm'), 'rb').read()).decode())
i = src.index(a); j = src.index(b)
out = (src[:i + len(a)] + lit + src[j:]).replace('/*FP:BEGIN*//*FP:END*/', fp)
open(os.path.join(here, 'lfc-pack.js'), 'w', encoding='utf-8').write(out)
print('lfc-pack.js', len(out))
# format 1 only (1.2.5, owner card 12.3): no format 2 and no memory-compression copy, for helper workers that only use format 1
src1 = ''.join('' if n == 'v2' else mcv3() if n == 'mcv3' else open(os.path.join(kit, 'src', 'zstd-core.js') if n == 'zstd' else os.path.join(here, 'src', ('v1-api' if n == 'v2-api' else n) + '.js'), encoding='utf-8').read() for n in order)
for k, v in (('TPL', tpl), ('BD', base64.b64encode(open(os.path.join(here, 'wasm/bdec.wasm'), 'rb').read()).decode()), ('FS', base64.b64encode(open(os.path.join(here, 'wasm/flatscan.wasm'), 'rb').read()).decode()), ('RS', base64.b64encode(open(os.path.join(here, 'wasm/rowscan.wasm'), 'rb').read()).decode())):
    src1 = src1.replace('/*%s:BEGIN*//*%s:END*/' % (k, k), v)
i1 = src1.index(a_w); j1 = src1.index(b_w)
out1 = (src1[:i1 + len(a_w)] + lit + src1[j1:]).replace('/*FP:BEGIN*//*FP:END*/', fp)
h1 = ' * lfc-pack.js: JSON archive format'; assert out1.count(h1) == 1; out1 = out1.replace(h1, ' * lfc-pack-format1.js (lfc-pack.js without format 2 tables, for helper workers): JSON archive format')
open(os.path.join(here, 'lfc-pack-format1.js'), 'w', encoding='utf-8').write(out1)
print('lfc-pack-format1.js', len(out1))
# decoder-only build for pages that only open files: same code, only the 57 KB zstd decoder embedded
lit2 = '{"zstd-dec":"%s"}' % base64.b64encode(open(os.path.join(here, mods['zstd-dec']), 'rb').read()).decode()
out2 = re.sub(r"/\*V3E:BEGIN\*/'[^']*'/\*V3E:END\*/", "/*V3E:BEGIN*/''/*V3E:END*/", src[:i + len(a)] + lit2 + src[j:])   # the reader keeps only the V3 decoder's WebAssembly (it packs with the JavaScript one)
open(os.path.join(here, 'lfc-pack-read.js'), 'w', encoding='utf-8').write(out2)
print('lfc-pack-read.js', len(out2))
# offline file viewer: the decoder-only build is inlined into viewer.html (one file, no network)
vs = os.path.join(here, 'viewer.src.html')
if os.path.exists(vs):
    page = open(vs, encoding='utf-8').read().replace('/*LFC-READ*/', out2.replace('</script', '<\\/script'))
    open(os.path.join(here, 'viewer.html'), 'w', encoding='utf-8').write(page)
    print('viewer.html', len(page))
