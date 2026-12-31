# Comparison charts for module pages. A README asks for one with a comment just above the table:
#   <!-- title: the result in one line -->
#   <!-- chart: libs=cols use=1,2,3 -->
# libs=cols: each row is a case, each used column is a library.
# libs=rows: each row is a library, each used column is a case (add browsers=1 when the columns are browsers).
# us=TEXT: start of our own name (default: the first library). better=low|high (default low).
# name=N: column holding the library name in libs=rows (default 0). case=N: column naming the case in libs=rows.
# A cell with "a / b / c" is three browsers: the solid bar is the middle one, the pale end the slowest.
import re, html

NUM = re.compile(r'^\s*(?:about |~)?(\d[\d,]*(?:\.\d+)?)(?:e\d+)?\s*(ms|s|B|KB|MB|GB|x|%)?')
CSS = """<style>.tri{margin:22px 0;max-width:640px}.tri .gt{margin:16px 0 4px}.tri .cr{grid-template-columns:minmax(120px,30%) 1fr;margin:3px 0}
.tri .ctk{height:20px}.tri .ctk i{position:absolute;left:0;top:0}.tri .ctk i.w{opacity:.35}.tri .ctk b{font-size:14px}
.tri .gt,.tri .cs,.tri .cl{overflow-wrap:anywhere;min-width:0}.tri .gt code,.tri .cs code,.tri .cl code{white-space:normal}
.tri .ctk i.ov{width:100%;background:repeating-linear-gradient(135deg,var(--cb) 0 6px,transparent 6px 11px)}
.tri .ctk b.ovt{left:auto;right:0;margin:0;padding:0 5px;background:var(--lfc-bg)}
@media(max-width:700px){.tri .cr{grid-template-columns:1fr}.tri .ctk{height:14px}}</style>"""


def clean(c):
    c = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', c)
    return c.replace('`', '').replace('**', '').strip()


WHY = {'n/a': 'no such chart or feature', '-': 'no result'}


def values(cell):
    """[(number, unit)] for each part of a cell; [] when the cell has no leading number."""
    out = []
    for part in clean(cell).split(' / '):
        o = re.match(r'^\s*over (\d+) s\b', part)
        if o:
            out.append((float(o.group(1)) * 1000, 'over'))
            continue
        m = NUM.match(part)
        if m:
            n, u = float(m.group(1).replace(',', '')), m.group(2) or ''
            out.append((n * 1000, 'ms') if u == 's' else (n, u))
    return out


def middle(vs, low):
    v = sorted(n for n, _ in vs)
    mid = v[len(v) // 2] if len(v) % 2 else (v[0] + v[-1]) / 2 if len(v) == 2 else (v[1] + v[2]) / 2
    return mid, v[-1]


def fmt(n, unit, digits=2):
    s = '{:,.0f}'.format(n) if n >= 100 else '{:g}'.format(round(n, digits))
    return s + ('' if unit in ('x', '%') else ' ') + unit if unit else s


def cases(hs, rows, spec):
    """[(case name, [(library, cell, header unit)])]"""
    use = [int(k) for k in spec['use'].split(',')] if spec.get('use') else list(range(1, len(hs)))
    if 'trans' in spec:
        hs, rows = [hs[0]] + [r[0] for r in rows], [[hs[k]] + [r[k] for r in rows] for k in range(1, len(hs))]
    if 'mid' in spec:
        half = lambda m: '%g' % round((float(m.group(1)) + float(m.group(2))) / 2, 3)
        rows = [[r[0]] + [re.sub(r'([\d.]+) to ([\d.]+)', half, clean(c)) for c in r[1:]] for r in rows]
    if 'first' in spec:
        rows = [[r[0]] + [' / '.join(clean(c).split(' / ')[:int(spec['first'])]) for c in r[1:]] for r in rows]
    if 'filldown' in spec:
        last, filled = '', []
        for r in rows:
            last = r[0] if clean(r[0]) else last
            filled.append([last] + r[1:])
        rows = filled
    if 'names' in spec:
        hs = list(hs)
        for k, n in zip(use, spec['names'].split(',')):
            hs[k] = n.replace('_', ' ')
    if 'rows' in spec:
        rows = [rows[int(k)] for k in spec['rows'].split(',')]
    if 'part' in spec and 'group' not in spec:
        i = int(spec['part'])
        rows = [[c if k not in use else re.split(r' / | and ', clean(c))[i] for k, c in enumerate(r)] for r in rows]
    hunit = lambda h: (re.search(r'\((ms|bytes|B|KB|MB)\)', h) or [None, ''])[1]
    if 'join' in spec:
        rows = [['%s, %s' % (r[0], r[int(spec['join'])])] + r[1:] for r in rows]
    if 'group' in spec:
        # one row per browser: join a library's cells across the rows of each case
        g, out = int(spec['group']), {}
        for r in rows:
            out.setdefault(r[g] if g >= 0 else '', []).append(r)
        return [(c or spec.get('label', '').replace('_', ' '), [(hs[k], ' / '.join((clean(r[k]).split(' / ') + [''])[int(spec['part'])] if 'part' in spec else clean(r[k]) for r in rs), '') for k in use]) for c, rs in out.items()]
    if 'ratio' in spec:
        # each row is a rival; the cell is our time divided by theirs
        k = int(spec['ratio'])
        return [(r[0], [(spec['us'], r[k], ''), (r[0], '1', '')]) for r in rows]
    if 'ref' in spec:
        return [(r[0], [(hs[k], r[k], '') for k in use] + [(spec['ref'].replace('_', ' '), '1', '')]) for r in rows]
    if 'named' in spec:
        # the last used column holds "Rival 0.123"
        k = int(spec['named'])
        out = []
        for r in rows:
            m = re.match(r'(\D*?[a-z0-9-]*[a-z])\s+([\d.].*)$', clean(r[k]))
            out.append((r[0], [(hs[j], r[j], '') for j in use if j != k] + [(m.group(1), m.group(2), '')]))
        return out
    if 'other' in spec:
        k = int(spec['other'])
        return [(r[0], [(clean(r[k]) if j == use[0] else hs[j], r[j], '') for j in use]) for r in rows]
    if 'split' in spec:
        out = {}
        for r in rows:
            case, lib = clean(r[0]).split(': ', 1)
            out.setdefault(case, []).append((lib, r[use[0]], ''))
        return list(out.items())
    if spec.get('cell'):
        # each cell holds one number per library, "a / b"; the columns are browsers
        libs = spec['cell'].replace('_', ' ').split(',')
        part = lambda c, i: (clean(c).split(' / ') + [''] * len(libs))[i]
        return [(spec['casenames'].split(',')[n] if 'casenames' in spec else spec.get('label', r[0]).replace('_', ' '), [(lib, ' / '.join(part(r[k], i) for k in use), '') for i, lib in enumerate(libs)]) for n, r in enumerate(rows)]
    if spec.get('libs') == 'cols' and spec.get('merge'):
        # one row per browser; a blank first cell continues the case above
        out, cur = [], []
        for r in rows:
            if clean(r[0]):
                cur = []
                out.append((r[0], cur))
            cur.append(r)
        return [(c, [(hs[k], ' / '.join(r[k] for r in g), hunit(hs[k])) for k in use]) for c, g in out]
    if spec.get('libs') == 'cols':
        return [(r[0], [(hs[k], r[k], hunit(hs[k])) for k in use]) for r in rows]
    name = int(spec.get('name', 0))
    if spec.get('case') is not None:
        c, out, cur = int(spec['case']), [], None
        for r in rows:
            if clean(r[c]):
                cur = r[c]
            if not out or out[-1][0] != cur:
                out.append((cur, []))
            out[-1][1].append((r[name], ' / '.join(r[k] for k in use), hunit(hs[use[0]])))
        return out
    if spec.get('browsers'):
        return [(spec.get('label', '').replace('_', ' '), [(r[name], ' / '.join(r[k] for k in use), hunit(hs[use[0]])) for r in rows])]
    return [(spec.get('label', hs[k]).replace('_', ' '), [(r[name], r[k], hunit(hs[k])) for r in rows]) for k in use]


def chart(hs, rows, spec, headline, inline, info=None):
    low = spec.get('better', 'low') == 'low'
    headline = headline or spec.get('title', '').replace('_', ' ')
    us = tuple(u for u in clean(spec.get('us', '')).lower().split(',') if u)
    panels, tops = [], {}
    prev = ''
    for case, bars in cases(hs, rows, spec):
        data = []
        # 4. every group has its own plain name, starting with a capital
        if clean(case).startswith('Same'):
            rest = clean(case)[4:].lstrip(', ')
            case = prev.replace(', sparse', ', dense') if rest.startswith('dense') else '%s, %s' % (prev, rest)
        else:
            prev = clean(case)
        case = case[:1].upper() + case[1:]
        if 'share' in spec:
            base = values(bars[int(spec['share'])][1])[0][0]
            bars = [(lib, '%.0f%%' % (values(cell)[0][0] / base * 100), hu) for lib, cell, hu in bars]
        for lib, cell, hu in bars:
            if 'skip' in spec and not values(cell):
                continue
            span = 'range' in spec and re.match(r'^\s*([\d.,]+) to ([\d.,]+)(.*)$', clean(cell))
            if span:
                cell = '%s%s / %s%s' % (span.group(1), span.group(3), span.group(2), span.group(3))
            vs = values(cell)
            limit = max([n for n, u in vs if u == 'over'] or [0])
            vs = [(n, 'ms' if u == 'over' else u) for n, u in vs]
            unit = (vs[0][1] if vs else '') or spec.get('unit', hu) or ('ms' if clean(case).endswith('(ms)') else '')
            ours = clean(lib).lower().startswith(us) if us else not data
            parts = clean(cell).split(' / ')
            done = [(i, values(x)) for i, x in enumerate(parts)]
            done = [(i, x[0][0]) for i, x in done if x and x[0][1] != 'over']
            tail = ''
            if limit and done and len(parts) == 3:
                i, n = done[0]
                vs = [(n, 'ms')]
                tail = '%s only; over %g s in the other browsers' % (('Chromium', 'Firefox', 'WebKitGTK')[i], limit / 1000)
                limit = 0
            v = middle(vs, low) if vs else None
            if span:
                v = (vs[0][0], vs[-1][0])
            data.append((lib, ours, v, unit, cell, bool(limit and v and v[0] >= limit), tail, span))
        have = [d for d in data if d[2]]
        if not have:
            raise ValueError('chart: no numbers in case %r' % case)
        units = {d[3] for d in have}
        if len(units) > 1:
            raise ValueError('chart: mixed units %s in case %r' % (units, case))
        unit = units.pop()
        tops[unit] = max([tops.get(unit, 0)] + [max(d[2]) for d in have if not d[5]])
        mine = [d[2][0] for d in have if d[1]]
        other = [d[2][0] for d in have if not d[1]]
        lead = 0
        if mine and other and min(mine + other) > 0:
            lead = min(other) / mine[0] if low else mine[0] / max(other)
        panels.append((lead, case, data, unit))
    panels.sort(key=lambda p: -p[0])
    if info is not None:
        info.extend((round(p[0], 2), clean(p[1])) for p in panels)
    three = any(' / ' in clean(d[4]) for p in panels for d in p[2])
    note = ('Shorter is better.' if low else 'Longer is better.')
    if three:
        note += ' Solid bar: middle of three browsers. Pale end: %s.' % (('the largest of the three' if all(p[3] in ('B', 'KB', 'MB') for p in panels) else 'slowest browser') if low else 'best browser')
    parts = []
    for _, case, data, unit in panels:
        h = '<div class="gt">%s%s</div>' % (inline(case), ' ' + spec['suffix'].replace('_', ' ') if 'suffix' in spec else '') if case else ''
        # one scale for each case; cases share it when their sizes are alike (rule: same scale where it can be read)
        top = max(max(d[2]) for d in data if d[2])
        over = any(d[5] for d in data)
        if not over and tops[unit] / top < 4:
            top = tops[unit]
        more = []
        if len(data) > 7:
            rivals = sorted((d for d in data if d[2] and not d[1]), key=lambda d: d[2][0], reverse=not low)[:3]
            more = [d for d in data if d[2] and not d[1] and d not in rivals]
            data = [d for d in data if d not in more]
        gone = {}
        for row in data + ([None] + more if more else []):
            if row is None:
                h += '<details class="more"><summary>Show %d more</summary>' % len(more)
                continue
            lib, ours, v, _u, cell, stopped, tail, span = row
            lib = spec['rename'].split(':')[1] + lib[len(spec['rename'].split(':')[0]):] if 'rename' in spec and lib.startswith(spec['rename'].split(':')[0]) else lib
            lib = lib.split(':')[0] if 'short' in spec else lib
            label = inline(re.sub(r' \d+\.\d+\.\d+(-\d+)?$', '', re.sub(r' \(Chromium[^)]*\)$', '', lib)))
            if not v:
                word = ' / '.join(dict.fromkeys(clean(cell).split(' / '))) or 'not run'
                gone.setdefault(WHY.get(word, word), []).append(label)
                continue
            if stopped:
                h += '<div class="cr"><span class="cl">%s</span><span class="ctk"><i class="ov"></i><b class="ovt">over %g s, stopped</b></span></div>' % (label, v[0] / 1000)
                continue
            m, w = v
            a, b = sorted([max(m / top * 70, 0.6), max(w / top * 70, 0.6)])
            hi = ' hi' if ours else ''
            end = max(a, b)
            pale = '<i class="w%s" style="width:%.1f%%"></i>' % (hi, b)
            solid = '<i class="%s" style="width:%.1f%%"></i>' % (hi.strip(), a)
            h += '<div class="cr"><span class="cl">%s</span><span class="ctk">%s%s<b style="left:%.1f%%">%s</b></span></div>' % (label, pale, solid, end, '%s to %s' % (fmt(m, '', int(spec.get('digits', 2))), fmt(w, unit, int(spec.get('digits', 2)))) if span else fmt(m, unit, int(spec.get('digits', 2))))
            if tail:
                h += '<div class="cs">%s: that time is from %s.</div>' % (label, tail)
        if more:
            h += '</details>'
        if gone:
            h += '<div class="cs">Not in this chart: %s.</div>' % '; '.join('%s (%s)' % (', '.join(v), html.escape(k, quote=False)) for k, v in gone.items())
        parts.append(h)
    if 'two' in spec:
        note = 'Shorter is better. Solid bar: middle of Chromium and Firefox. Pale end: the slower one.'
    if 'range' in spec:
        note = ('Shorter is better.' if low else 'Longer is better.') + ' Pale end: top of the measured range.'
    if 'note' in spec:
        note = spec['note'].replace('_', ' ') + ' ' + note
    out = CSS + '<div class="tri">' + ('<div class="et">%s</div>' % html.escape(headline, quote=False) if headline else '')
    out += '<div class="cs">%s</div>' % note + ''.join(parts[:2])
    if len(parts) > 2:
        out += '<details class="more"><summary>Show the other %d</summary>%s</details>' % (len(parts) - 2, ''.join(parts[2:]))
    if 'notes' in spec:
        k, n = int(spec['notes']), int(spec.get('name', 0))
        out += '<details class="more"><summary>%s</summary><ul>%s</ul></details>' % (inline(hs[k]), ''.join('<li>%s: %s</li>' % (inline(r[n]), inline(r[k])) for r in rows))
    return out + '</div>'


def spec_of(line):
    m = re.match(r'^<!-- chart: (.*) -->$', line)
    return dict(kv.split('=', 1) for kv in m.group(1).split()) if m else None
