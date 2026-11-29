# Held-out slices -> Parquet zstd-3 sizes + column files for the browser harness.
import sys, json, os, struct
sys.path.insert(0,'/tmp/claude-0/l2/py')
import pyarrow as pa, pyarrow.csv as pc, pyarrow.parquet as pq
D='/tmp/claude-0/l2/data'; OUT='/tmp/claude-0/l2/out'
sets={'sec_num':('sec_num.tsv','\t','utf8'),'sec_pre':('sec_pre.tsv','\t','utf8'),'ecom':('ecom.csv',',','latin1'),'sba':('sba.csv',',','utf8')}
res={}
for name,(f,delim,enc) in sets.items():
    t=pc.read_csv(f'{D}/{f}',read_options=pc.ReadOptions(encoding=enc,block_size=1<<26),parse_options=pc.ParseOptions(delimiter=delim,quote_char=False if delim=='\t' else '"',newlines_in_values=delim!='\t'),convert_options=pc.ConvertOptions(strings_can_be_null=True))
    cols={}
    for i,fld in enumerate(t.schema):
        c=t.column(i)
        cols[fld.name]=c.cast(pa.float64()) if (pa.types.is_integer(fld.type) or pa.types.is_floating(fld.type)) else c.cast(pa.string())
    t=pa.table(cols)
    pq.write_table(t,f'{OUT}/{name}.zstd3.parquet',compression='zstd',compression_level=3)
    r={'rows':t.num_rows,'cols':t.num_columns,'parquet_zstd3':os.path.getsize(f'{OUT}/{name}.zstd3.parquet')}
    # column bundle: header JSON (names, kinds, byte ranges) + f64 arrays (NaN=null) + text as JSON arrays
    parts=[];meta=[];off=0
    for k,v in cols.items():
        if pa.types.is_floating(v.type):
            import array
            a=array.array('d',[float('nan') if x is None else x for x in v.to_pylist()]); b=a.tobytes(); kind='num'
        else:
            b=json.dumps(v.to_pylist(),ensure_ascii=False).encode(); kind='text'
        pad=(-off)%8; parts.append(b'\0'*pad); off+=pad
        meta.append({'name':k,'kind':kind,'off':off,'len':len(b)}); parts.append(b); off+=len(b)
    h=json.dumps({'rows':t.num_rows,'cols':meta}).encode()
    with open(f'{OUT}/{name}.cols','wb') as w: w.write(struct.pack('<I',len(h))+h+b'\0'*((-4-len(h))%8)); [w.write(p) for p in parts]
    res[name]=r; print(name,r,flush=True)
json.dump(res,open(f'{OUT}/baseline-parquet.json','w'),indent=1)
