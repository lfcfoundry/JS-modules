"""Checks for lzma-pack that need no browser: Python 3 and (for the loader checks) Node.js.  Copyright (c) 2026 LFC Foundry. MIT License.
Run: python3 tools/lzma-pack/test/run.py        (the browser checks are in browser.py)
Set LZMA_PACK_DIR to another folder holding pack.py to check an older copy (it should fail the checks that cover the old defects).
Each check names the defect it covers: the global payload variable, the Python-only self-check, accepting non-UTF-8, the white flash,
the wrong usage path and the inconsistent fallback encoding."""
import contextlib, io, os, pathlib, re, shutil, sys, tempfile

HERE = pathlib.Path(os.environ.get("LZMA_PACK_DIR") or pathlib.Path(__file__).resolve().parent.parent)
sys.path.insert(0, str(HERE))
import pack  # noqa: E402

NODE = shutil.which("node")
passed = failed = skipped = 0


def check(name, fn):
    global passed, failed
    try:
        fn()
        passed += 1
        print("ok   " + name)
    except BaseException as e:   # SystemExit counts as a failure of the check, not of the run
        failed += 1
        print("FAIL " + name + "\n       " + (str(e) or type(e).__name__)[:300])


def needs_node(name, fn):
    global skipped
    if NODE:
        check(name, fn)
    else:
        skipped += 1
        print("skip " + name + " (Node.js not found; install it to run this check)")


def raises(fn, text=""):
    try:
        fn()
    except SystemExit as e:
        assert text in str(e), "wrong message: %s" % e
        return
    raise AssertionError("expected the packer to refuse, but it did not")


def page_text(size=6000):
    return ("<!doctype html><meta charset=utf-8><title>t</title><body style='background:#101018;color:#eee'><p id=h>café ☃ hello</p>"
            + "<script>var s=1;let q=2;" + "".join("function f%d(){return %d*%d}\n" % (i, i, i + 1) for i in range(size // 30)) + "</script>").encode("utf-8")


APP = page_text()


# ---- the global payload variable ------------------------------------------------------------------------------------------------
def t_no_global_s():
    for enc in ("bytes", "base64"):
        page, _ = pack.pack(APP, encoding=enc, check_node=False)
        assert b'var s="' not in page, "the payload is still stored in a global 'var s'"
        assert pack.PAYLOAD_NAME.encode() in page and len(pack.PAYLOAD_NAME) >= 16


check("payload is not stored in a global named s", t_no_global_s)


def t_cleared():
    for enc in ("bytes", "base64"):
        page, info = pack.pack(APP, encoding=enc)   # the Node harness also fails if a global is left behind
        assert info["node"] == "ok"


needs_node("the loader deletes its payload global and leaves no globals (checked in Node)", t_cleared)


# ---- Node round trip with the shipped decoder ---------------------------------------------------------------------------------------
def t_node_ok():
    for enc in ("bytes", "base64"):
        page, info = pack.pack(APP, encoding=enc)
        assert info["node"] == "ok", info


needs_node("packing runs the embedded JavaScript decoder and hash in Node and they match", t_node_ok)


def t_node_catches_decoder_bug():
    real = pack.decoder_source
    try:
        src = real()
        assert "(2048 - p) >> 5)" in src, "the probability update was not found in the decoder; update this test"
        pack.decoder_source = lambda: src.replace("(2048 - p) >> 5)", "(2048 - p) >> 4)")   # every bit step adapts at the wrong speed
        raises(lambda: pack.pack(APP, encoding="base64"), "self-check failed")
    finally:
        pack.decoder_source = real


needs_node("a bug in the shipped JavaScript decoder is caught at pack time (Python's decoder alone would not see it)", t_node_catches_decoder_bug)


def t_node_catches_bad_payload():
    page, _ = pack.pack(APP, encoding="base64", check_node=False)
    i = page.index(pack.PAYLOAD_NAME.encode() + b'="') + len(pack.PAYLOAD_NAME) + 30
    bad = page[:i] + (b"A" if page[i:i + 1] != b"A" else b"B") + page[i + 1:]
    raises(lambda: pack.node_roundtrip(bad, APP), "self-check failed")


needs_node("a damaged payload fails the Node round trip", t_node_catches_bad_payload)


def t_skip_message():
    real = shutil.which
    shutil.which = lambda name, *a, **k: None if name == "node" else real(name, *a, **k)
    err = io.StringIO()
    try:
        with contextlib.redirect_stderr(err):
            page, info = pack.pack(APP, encoding="base64")
        assert info["node"] == "skipped" and "Node.js was not found" in err.getvalue(), err.getvalue()
    finally:
        shutil.which = real


check("without Node the packer says so and still packs", t_skip_message)


# ---- UTF-8 -----------------------------------------------------------------------------------------------------------------------------
def t_utf8():
    raises(lambda: pack.pack(b"<p>caf\xe9</p>" * 50, check_node=False), "not valid UTF-8")
    raises(lambda: pack.pack("<p>café</p>".encode("cp1252") * 50, check_node=False), "UTF-8")
    pack.pack("<p>café ☃</p>".encode("utf-8") * 50, check_node=False)


check("input that is not valid UTF-8 is refused", t_utf8)


def t_bom():
    data = b"\xef\xbb\xbf" + APP
    page, info = pack.pack(data, encoding="base64")
    assert info["node"] in ("ok", "skipped")


check("a UTF-8 byte order mark is accepted (and the Node round trip expects it gone)", t_bom)


# ---- the Opening... line --------------------------------------------------------------------------------------------------------------
def t_detect():
    d = pack.detect_bg
    assert d("<style>body{margin:0;background:#101018;color:#fff}</style>") == "#101018"
    assert d("<style>html,body{background-color:rgb(10, 20, 30)}</style>") == "rgb(10, 20, 30)"
    assert d("<style>:root{--bg:#001122}body{background:var(--bg)}</style>") == "#001122"
    assert d("<style>body{background:url(a.png) #222 no-repeat}</style>") == "#222"
    assert d("<body style='background:#000'>") == "#000"
    assert d("<meta name=theme-color content='#123456'>") == "#123456"
    assert d("<meta content=\"#654321\" name=\"theme-color\">") == "#654321"
    assert d("<style>body{background:#fff}</style><style>body{background:#111}</style>") == "#111"
    assert d("<p>no colors here</p><script>document.body{x}</script>") is None
    assert d("<style>.panel{background:#f00}</style>") is None
    assert d("<style>body{background:#fff}@media(prefers-color-scheme:dark){body{color:#eee;background:#0b1522}a{color:#48f}}</style>") == "#fff"


check("background color is found from body rules, variables, inline styles and theme-color", t_detect)


def t_opening():
    page, _ = pack.pack(APP, check_node=False)
    assert b"Opening..." in page and b"background:#101018" in page and b"color:#ccc" in page, page[:400]
    light, _ = pack.pack(b"<style>body{background:#fafafa}</style><p>hi</p>" * 50, check_node=False)
    assert b"background:#fafafa" in light and b"color:#444" in light
    none, _ = pack.pack(APP, bg="none", check_node=False)
    assert b"Opening..." not in none
    white, _ = pack.pack(b"<p>hello</p>" * 200, check_node=False)
    assert b"background:#fff" in white
    given, _ = pack.pack(APP, bg="#0a0a0a", check_node=False)
    assert b"background:#0a0a0a" in given
    raises(lambda: pack.pack(APP, bg="red;}</style><script>alert(1)</script>", check_node=False), "--bg")


check("the wrapper shows 'Opening...' in the page's own background color (and a given or no color)", t_opening)


def t_opening_message_visible():
    # the damaged-file message replaces the body text, so the colors must sit on the body itself
    page, _ = pack.pack(APP, check_node=False)
    assert re.search(rb'<body style="[^"]*background:#101018[^"]*">Opening\.\.\.<script>', page)


check("colors are on the body element, so the error message stays readable too", t_opening_message_visible)


# ---- smaller fixes ---------------------------------------------------------------------------------------------------------------------
def t_usage():
    doc = pack.__doc__ or ""
    m = re.search(r"python3 (\S+pack\.py)", doc)
    assert m and m.group(1) == "tools/lzma-pack/pack.py", m and m.group(1)


check("the usage line names tools/lzma-pack/pack.py", t_usage)


def t_ascii():
    src = "var a='café';"
    assert pack.minify(src, "none") == b"var a='caf\\xe9';"
    assert pack.to_ascii("abc") == b"abc"
    page, _ = pack.pack(APP, minifier="none", encoding="base64", check_node=False)
    page.decode("ascii")   # the whole wrapper is plain ASCII when the input page is


check("without a minifier the loader is ASCII too (no UTF-8 fallback)", t_ascii)


def t_sizes():
    big = ("<p>" + "line of text for the size check %d\n" % 1 * 1) .encode()
    page, info = pack.pack(page_text(60000), encoding="bytes", check_node=False)
    assert info["compressed"] < 20000 and len(page) < 70000


check("a larger page packs", t_sizes)

# --- lean loader and the optional page minifier ---
def t_lean_loader():
    page, info = pack.pack(APP, encoding="bytes", minifier="none", check_node=False)
    s = page.decode("latin-1")
    assert "LZMA:" not in s, "a long error message is still in the loader"
    assert not any(l.rstrip().endswith("// lean-cut") for l in s.split("\n")) and "allowed maxSize" not in s, "a check meant for outside files is still in the loader"


check("the packed loader carries no long error messages or outside-file checks", t_lean_loader)


def t_lean_roundtrip():
    page, info = pack.pack(APP, encoding="bytes", check_node=True)
    assert info["node"] in ("ok",), info["node"]


needs_node("the lean loader still unpacks the page byte for byte (Node)", t_lean_roundtrip)

MIXED = ("<!doctype html><meta charset=utf-8><title>m</title><body style='background:#111'><button onclick='hello()'>go</button>"
         "<script>function hello(){ var message = 'hi there'; var counter = 0; counter = counter + 1; return message + counter }  // comment\n"
         "window.hello = hello;</script>"
         "<script type=module>import.meta; const longName = 1; console.log(longName)</script>"
         "<script type=application/json>{ \"a\" :  1 }</script>"
         "<script src=other.js></script>").encode("utf-8")


def t_minify_page():
    if not pack.find_minifier("auto"):
        raise AssertionError("SKIP")
    page, info = pack.pack(MIXED, encoding="bytes", check_node=bool(NODE), minify_pg=True)
    assert "1 script(s) minified" in info["page"], info["page"]
    text, done, skipped = pack.minify_page(MIXED.decode("utf-8"))
    assert done == 1 and "const longName = 1" in text and '{ "a" :  1 }' in text and "src=other.js" in text and "onclick='hello()'" in text
    assert "// comment" not in text and "var message" not in text, "the classic script was not minified"


def t_minify_page_runner():
    global skipped
    if not pack.find_minifier("auto"):
        skipped += 1
        print("skip the page minifier keeps modules, data blocks, src scripts and top-level names (terser or esbuild not found)")
        return
    check("the page minifier keeps modules, data blocks, src scripts and top-level names", t_minify_page)


t_minify_page_runner()


def t_minify_page_needs_tool():
    if pack.find_minifier("auto"):
        return
    raises(lambda: pack.pack(MIXED, minify_pg=True, check_node=False), "needs terser or esbuild")


check("--minify-page without a minifier says what is missing", t_minify_page_needs_tool)


# ---- WebAssembly first: the WebAssembly decoder rides in the loader by default (--no-wasm leaves it out) ----------------------------
def t_wasm_on_by_default():
    for enc in ("bytes", "base64"):
        page, info = pack.pack(APP, encoding=enc, minifier="none", check_node=False)
        assert b"WebAssembly" in page and info["wasm"] == len(pack.WASM_DECODER.read_bytes()), "a default page does not carry the WebAssembly decoder"
        off, ioff = pack.pack(APP, encoding=enc, minifier="none", check_node=False, wasm=False)
        assert b"WebAssembly" not in off and ioff["wasm"] == 0, "wasm=False still mentions WebAssembly"


check("WebAssembly is on by default: the packed page carries the decoder; wasm=False (--no-wasm) leaves it out entirely", t_wasm_on_by_default)


def t_wasm_flag():
    import subprocess
    h = subprocess.run([sys.executable, str(HERE / "pack.py"), "--help"], capture_output=True, text=True).stdout
    assert "--wasm" in h and "--no-wasm" in h and "wasm-unsafe-eval" in h and "default" in h, "the help does not explain --wasm and --no-wasm"


check("the usage text explains --wasm, --no-wasm and the wasm-unsafe-eval policy word", t_wasm_flag)


def t_wasm_sizes():
    for enc, extra in (("bytes", 6000), ("base64", 7600)):
        a, ia = pack.pack(APP, encoding=enc, minifier="none", check_node=False, wasm=False)
        b, ib = pack.pack(APP, encoding=enc, minifier="none", check_node=False, wasm=True)
        grew = len(b) - len(a)
        assert ib["wasm"] == len(pack.WASM_DECODER.read_bytes()) and ib["wasm"] < 5120, "the wasm size is not reported or grew past 5,120 bytes"
        assert ib["wasm"] <= grew <= extra, "%s: the page grew by %d bytes (wasm %d), expected the wasm size plus a few hundred bytes of loader" % (enc, grew, ib["wasm"])
        assert page_scripts(b) == 2, "a --wasm page must still have exactly two scripts"


def page_scripts(page):
    return len(re.findall(rb"<script>", page))


check("--wasm adds the wasm size plus a few hundred bytes of loader (both encodings) and keeps two scripts", t_wasm_sizes)


def t_wasm_roundtrip():
    for enc in ("bytes", "base64"):
        for tune in (False, True):
            page, info = pack.pack(APP, encoding=enc, tune=tune, wasm=True, check_node=True)
            assert info["node"] == "ok" and info["wasm"] > 0
    page, info = pack.pack(page_text(40000), wasm=True, check_node=True)   # a larger page: the wasm side has to grow its memory
    assert info["node"] == "ok"


needs_node("a --wasm page unpacks with the wasm decoder, and with WebAssembly absent, refused, or returning a wrong length (Node, 4 modes)", t_wasm_roundtrip)


def t_wasm_bad_module_is_refused():
    import tempfile
    real = pack.WASM_DECODER
    with tempfile.TemporaryDirectory() as d:
        fake = pathlib.Path(d) / "x.wasm"
        fake.write_bytes(real.read_bytes()[:-40] + b"\x00" * 40)   # a damaged copy of the decoder
        pack.WASM_DECODER = fake
        try:
            try:
                pack.pack(APP, wasm=True, check_node=True)
            except SystemExit as e:
                assert "WebAssembly decoder" in str(e) or "self-check failed" in str(e), str(e)
                return
            raise AssertionError("a damaged wasm decoder was shipped without a complaint")
        finally:
            pack.WASM_DECODER = real


needs_node("a damaged wasm decoder is caught at pack time (the page would only have fallen back, silently slow)", t_wasm_bad_module_is_refused)


def t_wasm_missing():
    real = pack.WASM_DECODER
    pack.WASM_DECODER = real.with_name("nope.wasm")
    try:
        raises(lambda: pack.pack(APP, wasm=True, check_node=False), "build.sh")
    finally:
        pack.WASM_DECODER = real


check("--wasm without the built decoder file says how to build it", t_wasm_missing)

def t_csp_token():
    a = pack.allow_wasm
    tok = "'wasm-unsafe-eval'"
    got = a('<meta http-equiv="Content-Security-Policy" content="script-src \'unsafe-inline\'; img-src data:">')
    assert got == '<meta http-equiv="Content-Security-Policy" content="script-src \'unsafe-inline\' ' + tok + '; img-src data:">', got   # added, everything else untouched
    assert a(got) == got, "adding twice changed the policy"
    assert a("<meta http-equiv='content-security-policy' content=\"script-src 'self'\">").count(tok) == 1, "case or quote style missed"
    d = a('<meta http-equiv="Content-Security-Policy" content="default-src \'self\' data:">')
    assert "default-src 'self' data:; script-src 'self' data: " + tok in d, d   # no script-src: one made from default-src, so nothing else gets looser
    n = a('<meta http-equiv="Content-Security-Policy" content="script-src \'none\'">')
    assert "script-src " + tok in n and "'none'" not in n, n
    plain = '<base href="x/"><meta name="viewport" content="script-src"><meta http-equiv="Content-Security-Policy" content="img-src data:">'
    assert a(plain) == plain, "a policy with nothing about scripts, or other tags, must not change"
    page, info = pack.pack(b"<!doctype html><title>t</title><p>hi</p>", head='<meta http-equiv="Content-Security-Policy" content="script-src \'unsafe-inline\'">', check_node=False)
    assert tok.encode() in page, "the packed page does not carry the token"


check("a --head page policy gets 'wasm-unsafe-eval' in script-src, and nothing else changes", t_csp_token)


def t_policy_blocks():
    m = lambda p: '<meta http-equiv="Content-Security-Policy" content="%s">' % p
    for bad in ("default-src 'self'", "script-src 'self'", "script-src 'none'", "script-src 'unsafe-inline' 'sha256-AAAA'", "script-src 'unsafe-inline' 'nonce-x'", "default-src 'unsafe-inline'; script-src-elem 'self'",
                "script-src 'unsafe-inline'; require-trusted-types-for 'script'", "script-src &#39;self&#39;"):
        try:
            pack.pack(b"<!doctype html><title>t</title><p>hi</p>", head=m(bad), check_node=False)
        except SystemExit as e:
            assert "policy" in str(e), e
        else:
            raise AssertionError("a policy that blocks the wrapper was accepted: " + bad)
    for good in ("default-src 'none'; script-src 'unsafe-inline'", "img-src data:", "default-src 'unsafe-inline' data:"):
        pack.pack(b"<!doctype html><title>t</title><p>hi</p>", head=m(good), check_node=False)


check("a --head policy that would leave the page on Opening... stops the build and says why", t_policy_blocks)

def t_best_key():
    import random
    for seed, size, bias in ((1, 1200, None), (2, 1500, 60), (3, 400, 0), (4, 1200, 92), (5, 1200, 47), (6, 800, 33)):   # each is tried against all 256 keys the slow way, so keep them small
        rnd = random.Random(seed)
        data = bytes(rnd.randrange(256) if bias is None or rnd.random() < 0.8 else bias for _ in range(size))
        if seed >= 5:   # lots of '<' next to the byte that makes it an escape
            data = bytes(60 if i % 2 == 0 and rnd.random() < 0.5 else b for i, b in enumerate(data)) + b"<"
        slow = min(range(256), key=lambda k: len(pack.js_escape(bytes(b ^ k for b in data))))
        assert pack.best_key(data) == slow, "fast key search disagrees with trying every key (seed %d)" % seed
    assert pack.best_key(b"") in range(256)


check("bytes mode: the fast key search picks the same XOR key as trying all 256 with js_escape", t_best_key)

print("lzma-pack: %d passed, %d failed, %d skipped" % (passed, failed, skipped))
sys.exit(1 if failed else 0)
