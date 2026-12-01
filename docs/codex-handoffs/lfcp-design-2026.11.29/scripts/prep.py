# Copyright (c) 2026 LFC Foundry. MIT License
import sys, json, os, pyarrow as pa, pyarrow.csv as pc, pyarrow.parquet as pq
D='work/data'; OUT='work/out'; os.makedirs(OUT,exist_ok=True)
sets={'sec_num':('sec_num.tsv','\t','utf8'),'sec_pre':('sec_pre.tsv','\t','utf8'),'ecom':('ecom.csv',',','latin1'),'sba':('sba.csv',',','utf8')}
res={}
for name,(f,delim,enc) in sets.items():
    t=pc.read_csv(f'{D}/{f}',read_options=pc.ReadOptions(encoding=enc),parse_options=pc.ParseOptions(delimiter=delim,quote_char=False if delim=='\t' else '"',newlines_in_values=delim!='\t'),convert_options=pc.ConvertOptions(strings_can_be_null=True))
    # dates/timestamps -> keep as text like Workbench raw text; bools -> text
    cols={}
    for i,fld in enumerate(t.schema):
        c=t.column(i)
        if pa.types.is_integer(fld.type) or pa.types.is_floating(fld.type):
            c=c.cast(pa.float64())
        else:
            c=c.cast(pa.string())
        cols[fld.name]=c
    t=pa.table(cols)
    r={'rows':t.num_rows,'cols':t.num_columns,'csv':os.path.getsize(f'{D}/{f}')}
    pq.write_table(t,f'{OUT}/{name}.zstd3.parquet',compression='zstd',compression_level=3)
    r['parquet']=os.path.getsize(f'{OUT}/{name}.zstd3.parquet')
    md=pq.ParquetFile(f'{OUT}/{name}.zstd3.parquet').metadata
    per={}
    for g in range(md.num_row_groups):
        for j in range(md.num_columns):
            cc=md.row_group(g).column(j); per[cc.path_in_schema]=per.get(cc.path_in_schema,0)+cc.total_compressed_size
    r['pq_per']=per
    try:
        import vortex as vx
        vx.io.write(vx.array(t),f'{OUT}/{name}.vortex'); r['vortex']=os.path.getsize(f'{OUT}/{name}.vortex')
    except Exception as e: r['vortex_err']=repr(e)[:200]
    try:
        import lance, shutil
        p=f'{OUT}/{name}.lance'; shutil.rmtree(p,ignore_errors=True); lance.write_dataset(t,p)
        r['lance']=sum(os.path.getsize(os.path.join(a,b)) for a,_,bs in os.walk(p) for b in bs)
    except Exception as e: r['lance_err']=repr(e)[:200]
    # dump columns for node
    js={k:{'num':pa.types.is_floating(v.type),'v':v.to_pylist()} for k,v in cols.items()}
    json.dump(js,open(f'{OUT}/{name}.cols.json','w'))
    r['types']={k:('num' if pa.types.is_floating(v.type) else 'text') for k,v in cols.items()}
    res[name]=r; print(name,r['rows'],r['cols'],'csv',r['csv'],'pq',r['parquet'],'vx',r.get('vortex',r.get('vortex_err')),'lance',r.get('lance',r.get('lance_err')),flush=True)
json.dump(res,open(f'{OUT}/rivals.json','w'),indent=1)
