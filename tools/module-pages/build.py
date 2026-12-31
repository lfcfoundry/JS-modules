#!/usr/bin/env python3
# Copyright (c) 2026 LFC Foundry. MIT License.
# Builds a themed web page for a module (or a group of small modules) from its README.md and its modules.json entry.
#   python3 tools/module-pages/build.py pcodec-js save-kit    write modules/<id>/index.html for each id
#   python3 tools/module-pages/build.py --all                 every module in modules.json
#   python3 tools/module-pages/build.py --all --check         list pages older than their README or numbers file (exit 1 if any)
import sys as _sys, os as _os
import charts
_sys.path.insert(0, _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'single-file-tools'))
import latin1  # noqa: E402
import html, json, os, re, sys
root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GH = 'https://github.com/lfcfoundry/JS-modules/blob/main/'
css = open(os.path.join(root, 'tools/theme/theme.css'), encoding='utf-8').read()
band_css = css   # the whole shared look: band and page typography (module pages used to get the band only and looked unstyled below it)
EXTRA = """
body{margin:0}.lfc-band{margin:0}.wrap{max-width:820px;margin:0 auto;padding:0 16px 48px;box-sizing:border-box}
.hero{background:var(--lfc-hero);color:var(--lfc-hero-fg);padding:28px 0 26px;margin-bottom:8px}.hero .wrap{padding-bottom:0}
.hero h1{margin:0 0 6px;font-size:clamp(30px,7vw,44px);color:var(--lfc-hero-fg)}.hero p{margin:6px 0;color:var(--lfc-hero-muted);font-size:18px}
.hero .v{display:inline-block;font:600 13px var(--lfc-mono);letter-spacing:.04em;color:var(--lfc-hero-muted);border:1px solid var(--lfc-hero-muted);border-radius:99px;padding:2px 10px}
.btns{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}.btns a{font-family:var(--lfc-font);background:var(--lfc-accent);color:var(--lfc-accent-fg);padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700}
.btns a.alt{background:transparent;border:1px solid var(--lfc-hero-muted);color:var(--lfc-hero-fg)}
nav.jump{display:flex;flex-wrap:wrap;gap:6px 14px;margin:18px 0;font-size:15px}
h2{margin:34px 0 8px;font-size:26px}h3{margin:20px 0 6px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;max-width:100%}p code,li code,td code{overflow-wrap:anywhere}.wrap{overflow-wrap:break-word}table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%}th,td{border:1px solid var(--lfc-line);padding:6px 10px;text-align:left;vertical-align:top;font-size:15px}th{background:var(--lfc-soft)}
.wrap{line-height:1.6}p,li{margin:.7em 0}td{line-height:1.5}
@media(max-width:700px){table,tbody{display:block}thead{display:none}tr{display:block;border:1px solid var(--lfc-line);border-radius:10px;margin:0 0 16px;padding:6px 14px;background:var(--lfc-soft)}
td{display:block;border:0;border-bottom:1px solid var(--lfc-line);padding:10px 0;font-size:16px}td:last-child{border-bottom:0}
td::before{content:attr(data-l);display:block;font:700 12px var(--lfc-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--lfc-muted,#6b7a8c);margin-bottom:3px}td:first-child{font-weight:700}td:first-child::before{display:none}}
.wrap td:first-child{min-width:9.5em}.opts{display:grid;gap:10px;margin:1em 0}.opt{display:grid;grid-template-columns:minmax(9em,14em) 1fr;gap:4px 18px;border:1px solid var(--lfc-line);border-radius:10px;padding:10px 16px;background:var(--lfc-soft)}.opt .k{font-family:var(--lfc-mono);font-weight:700;overflow-wrap:anywhere}.opt .v p{margin:.2em 0}
details.fold,details.more{border:1px solid var(--lfc-line);border-radius:10px;margin:12px 0;background:var(--lfc-soft)}details.fold>summary{padding:12px 16px}details.fold>*:not(summary){margin-left:16px;margin-right:16px}details.fold>table,details.fold>pre{max-width:calc(100% - 32px)}details.fold[open]{padding-bottom:6px}details.fold table{margin:14px 16px}details.more{border:0;background:none;margin:2px 0}details.more>summary{padding:2px 0;font-size:.92em}summary{cursor:pointer;font-weight:700;list-style-position:inside}
@media(max-width:700px){.opt{grid-template-columns:1fr}}
.gt{font:700 16px var(--lfc-font);margin:18px 0 0}.et{font:800 20px/1.3 var(--lfc-font);margin:14px 0 0}.chart{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:22px 34px;margin:16px 0}.cg{min-width:0}.ct{font:800 17px/1.25 var(--lfc-font);margin:0 0 2px}.cs{color:var(--lfc-muted);font-size:14px;margin:0 0 10px}.cr{display:grid;grid-template-columns:minmax(110px,40%) 1fr;gap:10px;align-items:center;margin:4px 0;font-size:15px}.cl{overflow-wrap:anywhere}
:root{--cb:#9aa7bb}@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){--cb:#5d6c85}}:root[data-theme="dark"]{--cb:#5d6c85}
.ctk{display:block;position:relative;height:24px;border-left:2px solid var(--lfc-fg)}.ctk i{display:block;height:100%;background:var(--cb)}.ctk i.hi{background:var(--lfc-accent)}.ctk b{position:absolute;top:50%;transform:translateY(-50%);margin-left:8px;font:700 15px var(--lfc-font);color:var(--lfc-fg);white-space:nowrap}
.src{font-size:14px;color:var(--lfc-muted);border-top:1px solid var(--lfc-line);padding-top:8px;margin-top:12px}
@media(max-width:700px){.chart{grid-template-columns:1fr;gap:14px}.cr{grid-template-columns:1fr;gap:1px;margin:6px 0;font-size:13px;line-height:1.2}.ctk{height:16px}.ctk b{font-size:13px;margin-left:6px}.ct{font-size:16px}.cs{margin:0 0 4px}.ctabs{display:flex;gap:6px;margin:12px 0 4px}.ctabs button{flex:1;font:700 13px/1.2 var(--lfc-font);padding:9px 4px;border:1px solid var(--lfc-line);border-radius:8px;background:var(--lfc-soft);color:var(--lfc-fg);cursor:pointer}.ctabs button[aria-pressed=true]{background:var(--lfc-accent);border-color:var(--lfc-accent);color:#fff}.chart.tabbed .cg.off{display:none}.chart.tabbed .cg>.ct{display:none}}.ctabs{display:none}@media(max-width:700px){.ctabs{display:flex}}
.ph{border:2px dashed var(--lfc-line);border-radius:10px;padding:10px 14px;background:var(--lfc-soft)}.mod{border-top:2px solid var(--lfc-line);margin-top:40px}
"""
def esc(s): return html.escape(s, quote=False)
def inline(s, base):
    codes = []
    s = re.sub(r'`([^`]+)`', lambda m: (codes.append(m.group(1)) or '\0%d\0' % (len(codes) - 1)), s)
    s = esc(s)
    def link(m):
        u = m.group(2).replace('&amp;', '&')
        if not re.match(r'^(https?:|#|mailto:)', u):
            u = u[:-len('demo.html')] + 'demo.html' if u.endswith('demo.html') else GH + os.path.normpath(os.path.join(base, u)).replace('\\', '/')
        return '<a href="%s">%s</a>' % (html.escape(u, quote=True), m.group(1))
    s = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', link, s)
    s = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', s)
    s = re.sub(r'(?<![\w*])\*([^*\n]+)\*(?![\w*])', r'<em>\1</em>', s)
    return re.sub('\0(\\d+)\0', lambda m: '<code>%s</code>' % esc(codes[int(m.group(1))]), s)
NUM = re.compile(r'^~?(-?[\d,]*\.?\d+)\s*(%|x|ms|s|KB|MB|GB|B|bytes|pt)?$')
def numval(c):
    c = c.replace('`', '').replace('**', '').strip()
    m = NUM.match(c)
    if not m: return None
    try: return float(m.group(1).replace(',', ''))
    except ValueError: return None
HI = ''
TRI = re.compile(r'^([\d,.]+) / ([\d,.]+) / ([\d,.]+|not run)$')
TRI_CSS = """<style>.tri{margin:22px 0;max-width:640px}.tri .gt{margin:16px 0 4px}.tri .cr{grid-template-columns:minmax(120px,30%) 1fr;margin:3px 0}
.tri .ctk{height:20px}.tri .ctk i{position:absolute;left:0;top:0}.tri .ctk i.w{opacity:.35}.tri .ctk b{font-size:14px}
@media(max-width:700px){.tri .cr{grid-template-columns:1fr}.tri .ctk{height:14px}}</style>"""
def chart3(hs, rows, base, headline=''):
    # parquet-open: cells are "Chromium / Firefox / WebKitGTK" times. One panel per file, one scale; solid = middle browser, pale = slowest browser.
    if HI != 'parquetopen' or not rows or len(hs) < 3 or any(len(r) != len(hs) or not all(TRI.match(c) for c in r[1:]) for r in rows): return ''
    def mid(c):
        v = sorted(float(x.replace(',', '')) for x in c.split(' / ') if x != 'not run')
        return (v[1] if len(v) == 3 else sum(v) / len(v)), v[-1]
    data = [[mid(c) for c in r[1:]] for r in rows]
    top = max(m[1] for d in data for m in d)
    out = TRI_CSS + '<div class="tri">' + ('<div class="et">%s</div>' % esc(headline) if headline else '')
    out += '<div class="cs">Shorter is faster. Solid bar: middle of three browsers. Pale end: slowest browser.</div>'
    panels = []
    for r, d in zip(rows, data):
        h = '<div class="gt">%s</div>' % inline(r[0], base)
        for k, (m, w) in enumerate(d):
            name = re.sub(r' \d+\.\d+\.\d+$', '', hs[k + 1])
            a, b, hi = max(m / top * 80, 0.6), max(w / top * 80, 0.6), ' hi' if k == 0 else ''
            h += '<div class="cr"><span class="cl">%s</span><span class="ctk"><i class="w%s" style="width:%.1f%%"></i><i class="%s" style="width:%.1f%%"></i><b style="left:%.1f%%">%s ms</b></span></div>' % (inline(name, base), hi, b, hi.strip(), a, b, '{:,.0f}'.format(m))
        panels.append((min(m for m, w in d[1:]) / d[0][0], h))
    # the two biggest leads over the next best show first; the rest open on a tap
    panels.sort(key=lambda x: -x[0])
    out += ''.join(h for _, h in panels[:2])
    if len(panels) > 2:
        out += '<details class="more"><summary>Show the other %d files</summary>%s</details>' % (len(panels) - 2, ''.join(h for _, h in panels[2:]))
    return out + '</div>'
def chart(hs, rows, base, headline=''):
    ch = chart3(hs, rows, base, headline) or chart1(hs, rows, base, headline)
    return ch or chart2(hs, rows, base, headline)
def chart2(hs, rows, base, headline=''):
    # Tables with a group column and a name column before the numbers (format, writer, ms, bytes): one small chart per group.
    if not rows or len(rows) > 16 or len(hs) < 3 or len(hs) > 8: return ''
    if any(len(r) != len(hs) for r in rows): return ''
    f = None
    for k in range(2, min(4, len(hs))):
        if all(numval(r[j]) is not None and numval(r[j]) >= 0 for r in rows for j in range(k, len(hs))): f = k; break
    if f is None: return ''
    groups, cur = [], ''
    for r in rows:
        if r[0].strip(): cur = r[0].strip()
        label = ' \u00b7 '.join(c for c in r[1:f] if c.strip())
        if not groups or groups[-1][0] != cur: groups.append((cur, []))
        groups[-1][1].append([label] + r[f:])
    if len(groups) > 6: return ''
    hs2 = [hs[1]] + hs[f:]
    parts = []
    for g, rs in groups:
        c = chart1(hs2, rs, base, '')
        if not c: return ''
        parts.append('<div class="gt">%s</div>%s' % (inline(g, base), c))
    out = ''.join(parts)
    return ('<div class="et">%s</div>' % esc(headline) + out) if headline else out
def chart1(hs, rows, base, headline=''):
    # Turn a small all-number table into labeled bars, one bar group per number column.
    if not rows or len(rows) > 12 or len(hs) < 2 or len(hs) > 8: return ''
    cols = list(range(1, len(hs)))
    vals = []
    keep = []
    for r in rows:
        if len(r) != len(hs): return ''
        vs = [numval(r[k]) for k in cols]
        if all(v is None for v in vs): continue
        if any(v is None or v < 0 for v in vs): return ''
        vals.append(vs); keep.append(r)
    rows = keep
    if not rows: return ''
    groups = []
    for n, k in enumerate(cols):
        first = re.sub(r'[`*]', '', hs[k]).split()[0].lower() if hs[k].split() else ''
        if groups and groups[-1][0] == first: groups[-1][1].append(n)
        else: groups.append((first, [n]))
    if any(len(rows) * len(g[1]) > 24 for g in groups): return ''
    out = '<div class="chart">'
    for first, ns in groups:
        mx = max(vals[r][n] for r in range(len(rows)) for n in ns) or 1
        sc = max(0.5, 0.9 - 0.035 * max(len(rows[r][cols[n]]) for r in range(len(rows)) for n in ns))
        title = re.sub(r'[`*]', '', hs[cols[ns[0]]]) if len(ns) == 1 else re.sub(r'[`*]', '', hs[cols[ns[0]]]).split()[0]
        low = bool(re.search(r'\b(ms|bytes?|size|time|pack|unpack|read|write|open|ratio|against|kb|mb|memory|heap)\b', ' '.join(re.sub(r'[`*]', '', hs[cols[n]]).lower() for n in ns)))
        title = {'ms': 'Time, milliseconds', 'bytes': 'Size, bytes', 'file bytes': 'File size, bytes', 'build': 'Build, milliseconds', 'bfs': 'Breadth-first search, milliseconds', 'save': 'Save, microseconds', 'load': 'Load, microseconds'}.get(title.lower(), title)
        out += '<div class="cg"><div class="ct">%s</div>%s' % (esc(title), '<div class="cs">Lower is better.</div>' if low else '')
        for r, v in zip(rows, vals):
            for n in ns:
                k = cols[n]
                tag = ' \u00b7 ' + re.sub(r'[`*]', '', hs[k]).split(None, 1)[1] if len(ns) > 1 and len(hs[k].split()) > 1 else ''
                w = max(v[n] / mx * sc * 100, 0.8)
                hi = ' hi' if HI and (HI in re.sub(r'[\W_]+', '', re.sub(r'[`*]', '', r[0]).lower()) or HI in re.sub(r'[\W_]+', '', re.sub(r'[`*]', '', hs[k]).lower())) else ''
                out += '<div class="cr"><span class="cl">%s%s</span><span class="ctk"><i class="%s" style="width:%.1f%%"></i><b style="left:%.1f%%">%s</b></span></div>' % (inline(r[0], base), esc(tag), hi.strip(), w, w, esc(r[k].replace('`', '').replace('**', '')))
        out += '</div>'
    out += '</div>'
    return ('<div class="et">%s</div>' % esc(headline) + out) if headline else out
def md(text, base):
    out, lines, i, pend, want = [], text.split('\n'), 0, '', None
    while i < len(lines):
        l = lines[i]
        if l == '<!-- readme-only -->':   # our own before-and-after tables stay in the README, off the page
            i = lines.index('<!-- /readme-only -->', i) + 1; continue
        mt = re.match(r'^<!-- title: (.*) -->$', l)
        if mt: pend = mt.group(1); i += 1; continue
        sp = charts.spec_of(l)
        if sp is not None: want = (want or []) + [sp]; i += 1; continue
        if l.startswith('```'):
            j = i + 1; code = []
            while j < len(lines) and not lines[j].startswith('```'): code.append(lines[j]); j += 1
            out.append('<pre><code>%s</code></pre>' % esc('\n'.join(code))); i = j + 1; continue
        if l.startswith('|') and i + 1 < len(lines) and re.match(r'^\|[\s:|-]+\|?$', lines[i + 1]):
            rows = []
            j = i
            while j < len(lines) and lines[j].startswith('|'): rows.append(lines[j]); j += 1
            cells = lambda r: [c.strip().replace('\\|', '|') for c in re.split(r'(?<!\\)\|', r.strip().strip('|'))]
            hs = cells(rows[0])
            body_rows = [cells(r) for r in rows[2:]]
            ch = ''.join(charts.chart(hs, body_rows, w, '' if n else pend, lambda c: inline(c, base)) for n, w in enumerate(want)) if want else chart(hs, body_rows, base, pend)
            pend, want = '', None
            if ch: out.append(ch); i = j; continue
            if any(len(c) > 200 for r in body_rows for c in r) and len(hs) == 2:
                o = '<div class="opts">'
                for r in body_rows:
                    txt = r[1] if len(r) > 1 else ''
                    m1 = re.match(r'(.+?(?<![0-9])\.)(\s+[A-Z(`].*)$', txt)
                    short, more = (m1.group(1), m1.group(2)) if m1 and len(txt) > 200 else (txt, '')
                    o += '<div class="opt"><div class="k">%s</div><div class="v"><p>%s</p>%s</div></div>' % (inline(r[0], base), inline(short, base), ('<details class="more"><summary>Details</summary><p>%s</p></details>' % inline(more.strip(), base)) if more else '')
                out.append(o + '</div>'); i = j; continue
            t = '<table><thead><tr>%s</tr></thead><tbody>' % ''.join('<th>%s</th>' % inline(c, base) for c in hs)
            for r in rows[2:]: t += '<tr>%s</tr>' % ''.join('<td data-l="%s">%s</td>' % (html.escape(hs[k] if k < len(hs) else '', quote=True), inline(c, base)) for k, c in enumerate(cells(r)))
            out.append(t + '</tbody></table>'); i = j; continue
        m = re.match(r'^(#{3,4}) (.*)', l)
        if m: out.append('<h3>%s</h3>' % inline(m.group(2), base)); i += 1; continue
        if re.match(r'^\s*[-*] ', l):
            items = []
            while i < len(lines) and (re.match(r'^\s*[-*] ', lines[i]) or (lines[i].startswith('  ') and items)):
                if re.match(r'^\s*[-*] ', lines[i]): items.append(re.sub(r'^\s*[-*] ', '', lines[i]))
                else: items[-1] += ' ' + lines[i].strip()
                i += 1
            out.append('<ul>%s</ul>' % ''.join('<li>%s</li>' % inline(x, base) for x in items)); continue
        if re.match(r'^\d+\. ', l):
            items = []
            while i < len(lines) and re.match(r'^\d+\. ', lines[i]): items.append(re.sub(r'^\d+\. ', '', lines[i])); i += 1
            out.append('<ol>%s</ol>' % ''.join('<li>%s</li>' % inline(x, base) for x in items)); continue
        if l.strip():
            para = [l]; i += 1
            while i < len(lines) and lines[i].strip() and not re.match(r'^(#|```|\||\s*[-*] |\d+\. )', lines[i]): para.append(lines[i]); i += 1
            out.append('<p>%s</p>' % inline(' '.join(para), base)); continue
        i += 1
    return '\n'.join(out)
def fold(h, first_open=True):
    parts = re.split(r'(?=<p><strong>)', h)
    out = [parts[0]]
    for n, c in enumerate(p_ for p_ in parts[1:]):
        m = re.match(r'<p><strong>(.*?)</strong>(.*?)</p>(.*)$', c, re.S)
        if not m: out.append(c); continue
        t = re.sub(r'<[^>]+>', '', m.group(1)).rstrip('.:')
        if re.match(r'(New in|Since|What is new|Version against version|Same tests in|zip-open 1\.9\.0 against)', t): continue   # version-to-version notes belong in the changelog, not on the page (owner, 2026.11.07)
        rest = ('<p>%s</p>' % m.group(2).strip()) if m.group(2).strip() else ''
        inner = rest + m.group(3)
        if '<div class="chart">' in inner: inner += '<p class="src">Source: %s.</p>' % t
        out.append('<details class="fold"%s><summary>%s</summary>%s</details>' % (' open' if n == 0 and first_open else '', t, inner))
    return '\n'.join(out)
def sections(readme):
    parts = re.split(r'^## ', readme, flags=re.M)
    head, secs = parts[0], {}
    order = []
    for p in parts[1:]:
        t, _, b = p.partition('\n'); secs[t.strip()] = b.strip('\n'); order.append(t.strip())
    return head, secs, order
GROUPS = [('Why it exists', ['Why it exists']),
          ('Highlights', ['Looks, timing and a worker', 'What it does that plain JSON saves do not', 'What is different', 'What it does differently', 'What it protects you from', 'Pick a file']),
          ('How it compares', ['How it compares', 'How it differs', 'Numbers', 'Measured', 'Compared']),
          ('How to use it', ['Use', 'Quick start', 'API', 'Options', 'Try it and test it', 'Lean builds', 'Lean build']),
          ('Who uses it', ['See it in action']),
          ('Good to know', ['Limits', 'What it is not', 'Good to know', 'Rules'])]
NUMKEYS = ['Speed', 'Size', 'Cost when idle', 'What each step saves', 'Compile early']
def pick(secs, order, keys):
    got = []
    for t in order:
        if any(t.startswith(k) or k in t for k in keys): got.append(t)
    return got
def module_html(m, base_mods):
    global HI
    mid = m['id']; HI = re.sub(r'[\W_]+', '', mid.lower()); folder = m.get('folder') or os.path.dirname(m['readme'])
    readme = open(os.path.join(root, m['readme']), encoding='utf-8').read()
    head, secs, order = sections(readme)
    intro = [p for p in head.split('\n\n') if p.strip() and not p.startswith('#') and not p.startswith('**Version') and not p.startswith('**Tested') and not p.startswith('Part of')]
    used, body = set(), []
    W = 'What it is and how it works'
    if W in secs: used.add(W); body.append('<h2 id="what">%s</h2>' % W + md(secs[W], folder))
    else: body.append('<h2 id="what">%s</h2>' % W + md('\n\n'.join(intro[:3]), folder))
    for title, keys in GROUPS:
        ts = [t for t in pick(secs, order, keys) if t not in used]
        if not ts: continue
        body.append('<h2 id="%s">%s</h2>' % (re.sub(r'\W+', '-', title.lower()), title))
        for t in ts:
            used.add(t)
            if t != title and len(ts) > 1 or t not in (title, 'Why it exists', 'Use', 'Quick start', 'How it compares', 'See it in action'): body.append('<h3>%s</h3>' % esc(t))
            body.append(md(secs[t], folder))
    nf = os.path.join(root, 'tools/module-pages/numbers', mid + '.md')
    nts = [t for t in order if t not in used and any(t.startswith(k) for k in NUMKEYS)]
    nb = '<h2 id="numbers">Speed and efficiency numbers</h2>'
    if os.path.exists(nf): nb += fold(md(open(nf, encoding='utf-8').read(), folder))
    elif not nts: nb += '<div class="ph"><p><strong>Not measured yet.</strong> No speed, size or memory measurements are published for this piece yet. They will appear here when a measured run includes it, each naming the browser and device it ran on. Any numbers already in the comparison above still apply.</p></div>'
    for t in nts: used.add(t); nb += '<h3>%s</h3>' % esc(t) + md(secs[t], folder)
    body.append(nb)
    rest = [t for t in order if t not in used and t not in ('For AI agents', 'Prior art and credits', 'Full research notes')]
    if rest:
        body.append('<h2 id="more">More</h2>')
        for t in rest: body.append('<details class="fold"><summary>%s</summary>%s</details>' % (esc(t), md(secs[t], folder)))
    if 'Prior art and credits' in secs:
        body.append('<h2 id="credits">Credits</h2>' + md(secs['Prior art and credits'], folder))
    ver = re.search(r'\*\*Version ([^*]+)\*\*', readme); ver = ver.group(1) if ver else m.get('version', '')
    btn = ''
    if os.path.exists(os.path.join(root, folder, 'demo.html')): btn += '<a href="demo.html">Open the demo</a>'
    btn += '<a class="alt" href="%s%s">README</a>' % (GH, m['readme'])
    if os.path.exists(os.path.join(root, folder, 'CHANGELOG.md')): btn += '<a class="alt" href="%s%s/CHANGELOG.md">Changelog</a>' % (GH, folder)
    jump = ''.join('<a href="#%s">%s</a>' % (re.search(r'id="([^"]+)"', b).group(1), re.search(r'>([^<]+)</h2>', b).group(1)) for b in body if b.startswith('<h2'))
    band = '<header class="lfc-band"><div class="lfc-in"><a class="lfc-brand" href="../../index.html">JS-modules</a><span class="lfc-here">%s</span><nav aria-label="JS-modules"><a href="../../demos.html">All demos</a><a href="../../index.html">Overview</a></nav></div></header>' % esc(mid)
    return ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%s · JS-modules</title><meta name="description" content="%s"><style>%s%s</style></head><body>%s<div class="hero"><div class="wrap"><span class="v">%s</span><h1>%s</h1><p>%s</p><div class="btns">%s</div></div></div><main class="wrap"><nav class="jump" aria-label="On this page">%s</nav>%s</main>%s</body></html>\n'
            % (esc(mid), html.escape(m.get('short', ''), quote=True), band_css, EXTRA, band, esc(ver), esc(mid), esc(m.get('summary', '')), btn, jump, '\n'.join(body), TABS_JS))
TABS_JS = '<script>(function(){try{document.querySelectorAll(\'.chart\').forEach(function(ch){var gs=ch.querySelectorAll(\'.cg\');if(gs.length<2)return;var bar=document.createElement(\'div\');bar.className=\'ctabs\';bar.setAttribute(\'role\',\'group\');bar.setAttribute(\'aria-label\',\'Browser\');function pick(i){gs.forEach(function(g,j){g.classList.toggle(\'off\',j!==i)});[].forEach.call(bar.children,function(b,j){b.setAttribute(\'aria-pressed\',j===i?\'true\':\'false\')})}gs.forEach(function(g,i){var t=g.querySelector(\'.ct\');var b=document.createElement(\'button\');b.type=\'button\';b.textContent=t?t.textContent:String(i+1);b.onclick=function(){pick(i)};bar.appendChild(b)});ch.parentNode.insertBefore(bar,ch);ch.classList.add(\'tabbed\');pick(0)})}catch(e){}})();</script>'
def main(argv):
    data = json.load(open(os.path.join(root, 'modules.json'), encoding='utf-8'))
    mods = {m['id']: m for m in data['modules'] + data['tools']}
    ids = list(mods) if '--all' in argv else [a for a in argv if not a.startswith('--')]
    stale = []
    for i in ids:
        m = mods[i]; folder = m.get('folder') or os.path.dirname(m['readme'])
        if '--check' in argv:
            f = os.path.join(root, folder, 'index.html')
            if not os.path.exists(f) or open(f, encoding='utf-8').read() != latin1.escape_html(module_html(m, mods))[0]: stale.append(i)
            continue
        open(os.path.join(root, folder, 'index.html'), 'w', encoding='utf-8', newline='').write(latin1.escape_html(module_html(m, mods))[0])   # Latin-1 only (see AGENTS.md); print('wrote', folder + '/index.html')
    if '--check' in argv:
        print('stale pages: ' + (', '.join(stale) or 'none')); sys.exit(1 if stale else 0)
if __name__ == '__main__': main(sys.argv[1:])
