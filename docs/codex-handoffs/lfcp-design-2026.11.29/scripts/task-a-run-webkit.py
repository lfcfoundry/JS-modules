# Copyright (c) 2026 LFC Foundry. MIT License.
"""Run the Task A decode page in source-built WebKitGTK through WebKitWebDriver."""
import json, os, subprocess, sys, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from task_a_paths import resolve_file_within

HERE = Path.cwd().resolve()
REPO = HERE.parents[2]
ROOT = Path.home() / ".local/opt/lfcfoundry-js-modules"
PREFIX = ROOT / "webkitgtk-2.52.6/prefix"

if os.environ.get("_TASK_A_WK_INNER") != "1":
    env = dict(os.environ)
    env["_TASK_A_WK_INNER"] = "1"
    env["PATH"] = f"{PREFIX}/bin:" + env.get("PATH", "")
    env["LD_LIBRARY_PATH"] = f"{PREFIX}/lib:" + env.get("LD_LIBRARY_PATH", "")
    env["GTK_A11Y"] = "none"
    env["WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS"] = "1"
    sys.exit(subprocess.run(["xvfb-run", "-a", "-s", "-screen 0 1280x1024x24",
                             "dbus-run-session", "--", sys.executable, "-I",
                             str(Path(__file__).resolve()), *sys.argv[1:]], env=env).returncode)

result = {}
def route(url):
    clean = urllib.parse.unquote(url.split("?", 1)[0])
    routes = {
        "/": (HERE, os.environ.get("TASK_A_PAGE", "scripts/task-a-browser.html")),
        "/data/variants.json": (HERE, "work/task-a/variants.json"),
        "/data/ppmd-variants.json": (HERE, "work/task-a/ppmd-variants.json"),
        "/raw/wiki": (HERE, "work/data/wikitext.bin"),
        "/raw/off": (HERE, "work/data/openfoodfacts-ingredients.bin"),
    }
    if clean in routes:
        root, relative = routes[clean]
        return resolve_file_within(root, relative)
    if clean.startswith("/assets/"):
        return resolve_file_within(HERE / "work/task-a", clean[len("/assets/"):])
    if clean.startswith("/modules/"):
        return resolve_file_within(REPO / "modules", clean[len("/modules/"):])
    return None

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        file = route(self.path)
        if not file:
            self.send_error(404); return
        data = file.read_bytes()
        typ = "application/octet-stream"
        if str(file).endswith(".html"): typ = "text/html"
        elif str(file).endswith(".js"): typ = "text/javascript"
        elif str(file).endswith(".json"): typ = "application/json"
        self.send_response(200); self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(data))); self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        if self.path != "/result":
            self.send_error(404); return
        n = int(self.headers.get("content-length", "0"))
        result["body"] = self.rfile.read(n).decode()
        self.send_response(200); self.send_header("Content-Length", "2")
        self.end_headers(); self.wfile.write(b"ok")

server = ThreadingHTTPServer(("127.0.0.1", 8765), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
port = 4444 + os.getpid() % 400
driver = subprocess.Popen(["WebKitWebDriver", f"--port={port}"],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def call(method, path, body=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method,
                                 headers={"Content-Type": "application/json"}, data=data)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        obj = json.load(res)
    return obj.get("value", obj)
sid = None
try:
    time.sleep(1)
    session = call("POST", "/session", {"capabilities": {"alwaysMatch": {}}})
    sid = session.get("sessionId")
    if not sid:
        raise RuntimeError(f"WebKitWebDriver session failed: {session}")
    caps = session.get("capabilities", {})
    print("browser:", caps.get("browserName"), caps.get("browserVersion"), flush=True)
    call("POST", f"/session/{sid}/timeouts", {"pageLoad": 120000, "script": 120000})
    dataset = sys.argv[1] if len(sys.argv) > 1 else "wiki"
    call("POST", f"/session/{sid}/url", {"url": f"http://127.0.0.1:8765/?dataset={dataset}"}, timeout=130)
    deadline = time.time() + 900
    while "body" not in result and time.time() < deadline:
        time.sleep(0.25)
    if "body" not in result:
        raise TimeoutError("Task A page did not post results within 15 minutes")
    print(result["body"], flush=True)
finally:
    if sid:
        try: call("DELETE", f"/session/{sid}", timeout=5)
        except Exception: pass
    server.shutdown()
    driver.terminate()
    try: driver.wait(timeout=5)
    except subprocess.TimeoutExpired: driver.kill()
