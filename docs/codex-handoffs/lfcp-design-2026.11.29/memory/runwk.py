#!/usr/bin/env python3
# Copyright (c) 2026 LFC Foundry. MIT License
# usage: python3 -I run-webkit.py page.html   (WebKitGTK via WebKitWebDriver; prints the JSON the page posts)
import json, os, shutil, subprocess, sys, threading, time, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, HTTPServer
page = os.path.abspath(sys.argv[1]); blob=os.path.join(os.path.dirname(page),'blob.bin')
if os.environ.get('_WK_INNER') != '1':
    env = dict(os.environ, _WK_INNER='1', GTK_A11Y='none', WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS='1')
    sys.exit(subprocess.run(['xvfb-run', '-a', '-s', '-screen 0 1280x1024x24', 'dbus-run-session', '--', sys.executable, '-I', os.path.abspath(__file__), page], env=env).returncode)
result = {}
def rss():
    t=0
    for p in os.listdir('/proc'):
        if not p.isdigit(): continue
        try:
            st=open('/proc/%s/status'%p).read()
            if 'WebKitWebProces' in st.split('\n')[0] or 'WebKitNetworkPr' in st.split('\n')[0] or 'MiniBrowser' in st.split('\n')[0] or 'WebKitWebDriver' in st.split('\n')[0]:
                t+=int([l for l in st.split('\n') if l.startswith('VmRSS')][0].split()[1])
        except Exception: pass
    return round(t/1024,1)
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        d = open(blob if self.path=='/blob.bin' else page, 'rb').read(); self.send_response(200); self.send_header('content-type', 'text/html'); self.send_header('content-length', str(len(d))); self.end_headers(); self.wfile.write(d)
    def do_POST(self):
        n = int(self.headers.get('content-length', 0)); time.sleep(2); result['rss']=rss(); result['body'] = self.rfile.read(n).decode(); self.send_response(200); self.send_header('content-length', '2'); self.end_headers(); self.wfile.write(b'ok')
srv = HTTPServer(('127.0.0.1', 8767), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
port = 4444 + os.getpid() % 500
drv = subprocess.Popen(['WebKitWebDriver', '--port=%d' % port], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def call(method, path, body=None, wait=20):
    req = urllib.request.Request('http://127.0.0.1:%d%s' % (port, path), method=method, headers={'Content-Type': 'application/json'}, data=json.dumps(body).encode() if body is not None else None)
    try: return json.load(urllib.request.urlopen(req, timeout=wait))['value']
    except Exception as e: return {'error': str(e)[:200]}
try:
    time.sleep(1)
    s = call('POST', '/session', {'capabilities': {'alwaysMatch': {}}})
    sid = s.get('sessionId'); 
    if not sid: sys.exit('FAIL no session %s' % s)
    print('browser:', s['capabilities']['browserName'], s['capabilities']['browserVersion'], file=sys.stderr)
    call('POST', '/session/%s/timeouts' % sid, {'pageLoad': 280000, 'script': 280000})
    threading.Thread(target=call, args=('POST', '/session/%s/url' % sid, {'url': 'http://127.0.0.1:8767/'}, 285), daemon=True).start()
    t0 = time.time()
    while 'body' not in result and time.time() - t0 < 270: time.sleep(0.5)
    print(result.get('body', 'TIMEOUT'), 'rssMB', result.get('rss'))
finally:
    drv.terminate()
