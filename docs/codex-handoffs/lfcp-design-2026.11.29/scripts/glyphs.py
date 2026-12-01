# Copyright (c) 2026 LFC Foundry. MIT License
import json, gzip, os, sys
from fontTools.ttLib import TTFont
OUT='work/out'
for fn in ['Nunito','Fraunces']:
    raw=gzip.open(f'../../../../typeface-studio/src/fonts/{fn}.ttf.gz').read(); open(f'work/data/{fn}.ttf','wb').write(raw)
    f=TTFont(f'work/data/{fn}.ttf'); gs=f.getGlyphSet(); glyf=f['glyf']; hm=f['hmtx']
    glyphs=[];G={'name':[],'adv':[],'ncont':[]};C={'glyph':[],'npts':[]};P={'x':[],'y':[],'on':[],'dx':[],'dy':[]}
    for gi,name in enumerate(f.getGlyphOrder()):
        g=glyf[name]
        if g.isComposite(): conts=[]
        else:
            coords,ends,flags=g.getCoordinates(glyf) if g.numberOfContours>0 else ([],[],[])
            conts=[];s=0
            for e in ends: conts.append([[int(coords[i][0]),int(coords[i][1]),int(flags[i]&1)] for i in range(s,e+1)]); s=e+1
        glyphs.append({'name':name,'advance':hm[name][0],'contours':conts})
        G['name'].append(name);G['adv'].append(hm[name][0]);G['ncont'].append(len(conts))
        for c in conts:
            C['glyph'].append(gi);C['npts'].append(len(c));px=py=0
            for x,y,on in c: P['x'].append(x);P['y'].append(y);P['on'].append(on);P['dx'].append(x-px);P['dy'].append(y-py);px,py=x,y
    j=json.dumps(glyphs,separators=(',',':'));open(f'{OUT}/{fn}.glyphs.json','w').write(j)
    json.dump({'name':{'num':False,'v':G['name']},'adv':{'num':True,'v':G['adv']},'ncont':{'num':True,'v':G['ncont']}},open(f'{OUT}/tf_{fn}_glyphs.cols.json','w'))
    json.dump({'glyph':{'num':True,'v':C['glyph']},'npts':{'num':True,'v':C['npts']}},open(f'{OUT}/tf_{fn}_contours.cols.json','w'))
    json.dump({'dx':{'num':True,'v':P['dx']},'dy':{'num':True,'v':P['dy']},'on':{'num':True,'v':P['on']}},open(f'{OUT}/tf_{fn}_points.cols.json','w'))
    glyfbytes=sum(len(glyf[n].compile(glyf)) for n in f.getGlyphOrder())
    print(fn,'glyphs',len(G['name']),'contours',len(C['npts']),'points',len(P['x']),'app-style JSON',len(j),'TTF file',len(raw),'glyf table',glyfbytes,flush=True)
