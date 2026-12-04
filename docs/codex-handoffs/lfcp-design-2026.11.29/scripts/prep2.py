# Copyright (c) 2026 LFC Foundry. MIT License
import json, os, sys, pyarrow as pa, pyarrow.csv as pc, pyarrow.parquet as pq
D='work/data'; OUT='work/out'
sets={'sec_tag':('sec_tag.tsv','\t','utf8'),'sba_late':('sba_late.csv',',','utf8')}
res=json.load(open(f'{OUT}/rivals.json'))
for name,(f,delim,enc) in sets.items():
    t=pc.read_csv(f'{D}/{f}',read_options=pc.ReadOptions(encoding=enc),parse_options=pc.ParseOptions(delimiter=delim,quote_char=False if delim=='\t' else '"',newlines_in_values=delim!='\t'),convert_options=pc.ConvertOptions(strings_can_be_null=True))
    cols={fl.name:(t.column(i).cast(pa.float64()) if (pa.types.is_integer(fl.type) or pa.types.is_floating(fl.type)) else t.column(i).cast(pa.string())) for i,fl in enumerate(t.schema)}
    p=f'{OUT}/{name}.native.parquet'; pq.write_table(t,p,compression='zstd',compression_level=3)
    res[name]={'rows':t.num_rows,'cols':t.num_columns,'pqn':os.path.getsize(p),'types':{k:('num' if pa.types.is_floating(v.type) else 'text') for k,v in cols.items()}}
    json.dump({k:{'num':pa.types.is_floating(v.type),'v':v.to_pylist()} for k,v in cols.items()},open(f'{OUT}/{name}.cols.json','w'))
for name in ['ecom','sec_num','sec_pre','sba','sec_tag','sba_late']:
    native=f'{OUT}/{name}.native.parquet'
    if not os.path.exists(native): native=f'{OUT}/{name}.zstd3.parquet'
    t=pq.read_table(native); p=f'{OUT}/{name}.z19.parquet'; pq.write_table(t,p,compression='zstd',compression_level=19); res[name]['pq19']=os.path.getsize(p)
    pq3=res[name].get('pqn',res[name].get('parquet',os.path.getsize(native)))
    res[name]['pqn']=pq3
    print(name,res[name]['rows'],'pq3',pq3,'pq19',res[name]['pq19'],flush=True)
json.dump(res,open(f'{OUT}/rivals.json','w'),indent=1)
