# Copyright (c) 2026 LFC Foundry. MIT License
import gzip
import json
from pathlib import Path

from fontTools.ttLib import TTFont

ROOT = Path('../../../../typeface-studio')
OUT = Path('work/out')
DATA = Path('work/data')
OUT.mkdir(parents=True, exist_ok=True)
DATA.mkdir(parents=True, exist_ok=True)

inputs = []
for path in sorted((ROOT / 'src/fonts').glob('*.ttf.gz')):
    inputs.append((path.name[:-7], path, 'gzip'))
artifact_dir = ROOT / 'prototype/artifacts'
if artifact_dir.exists():
    for path in sorted(artifact_dir.glob('*.ttf')):
        inputs.append((path.stem, path, 'raw'))

if not inputs:
    raise SystemExit(f'No Typeface Studio font inputs found under {ROOT}')

for name, source, kind in inputs:
    raw = gzip.open(source, 'rb').read() if kind == 'gzip' else source.read_bytes()
    ttf_path = DATA / f'{name}.ttf'
    ttf_path.write_bytes(raw)
    font = TTFont(str(ttf_path))
    glyph_order = font.getGlyphOrder()
    glyf = font['glyf']
    hmtx = font['hmtx']
    glyphs = []
    glyph_cols = {'name': [], 'adv': [], 'ncont': []}
    contour_cols = {'glyph': [], 'npts': []}
    point_cols = {'x': [], 'y': [], 'on': [], 'dx': [], 'dy': []}

    for glyph_index, glyph_name in enumerate(glyph_order):
        glyph = glyf[glyph_name]
        contours = []
        if not glyph.isComposite() and glyph.numberOfContours > 0:
            coords, ends, flags = glyph.getCoordinates(glyf)
            start = 0
            for end in ends:
                contour = [[int(coords[i][0]), int(coords[i][1]), int(flags[i] & 1)] for i in range(start, end + 1)]
                contours.append(contour)
                start = end + 1
        glyphs.append({'name': glyph_name, 'advance': hmtx[glyph_name][0], 'contours': contours})
        glyph_cols['name'].append(glyph_name)
        glyph_cols['adv'].append(hmtx[glyph_name][0])
        glyph_cols['ncont'].append(len(contours))
        for contour in contours:
            contour_cols['glyph'].append(glyph_index)
            contour_cols['npts'].append(len(contour))
            previous_x = previous_y = 0
            for x, y, on in contour:
                point_cols['x'].append(x)
                point_cols['y'].append(y)
                point_cols['on'].append(on)
                point_cols['dx'].append(x - previous_x)
                point_cols['dy'].append(y - previous_y)
                previous_x, previous_y = x, y

    glyph_json = json.dumps(glyphs, separators=(',', ':'))
    (OUT / f'{name}.glyphs.json').write_text(glyph_json, encoding='utf-8')

    def write_columns(suffix, cols, numeric):
        payload = {key: {'num': key in numeric, 'v': values} for key, values in cols.items()}
        (OUT / f'tf_{name}_{suffix}.cols.json').write_text(json.dumps(payload, separators=(',', ':')), encoding='utf-8')

    write_columns('glyphs', glyph_cols, {'adv', 'ncont'})
    write_columns('contours', contour_cols, {'glyph', 'npts'})
    write_columns('points', point_cols, {'x', 'y', 'on', 'dx', 'dy'})
    glyf_bytes = sum(len(glyf[glyph_name].compile(glyf)) for glyph_name in glyph_order)
    source_bytes = source.stat().st_size
    print(name, 'source', source_bytes, 'ttf', len(raw), 'glyphs', len(glyph_order),
          'contours', len(contour_cols['glyph']), 'points', len(point_cols['x']),
          'app-style JSON', len(glyph_json), 'glyf table', glyf_bytes, flush=True)
