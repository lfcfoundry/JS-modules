# Copyright (c) 2026 LFC Foundry. MIT License
import json, os, pyarrow as pa, pyarrow.csv as pc, pyarrow.parquet as pq
D='work/data'; OUT='work/out'
res=json.load(open(f'{OUT}/rivals.json'))
def go(name,t):
    cols={fl.name:(t.column(i).cast(pa.float64()) if (pa.types.is_integer(fl.type) or pa.types.is_floating(fl.type)) else t.column(i).cast(pa.string())) for i,fl in enumerate(t.schema)}
    p=f'{OUT}/{name}.native.parquet'; pq.write_table(t,p,compression='zstd',compression_level=3)
    res[name]={'rows':t.num_rows,'cols':t.num_columns,'pqn':os.path.getsize(p)}
    json.dump({k:{'num':pa.types.is_floating(v.type),'v':v.to_pylist()} for k,v in cols.items()},open(f'{OUT}/{name}.cols.json','w'))
    print(name,t.num_rows,t.num_columns,'pq3',res[name]['pqn'],flush=True)
def csv(f,delim=',',comment=False):
    return pc.read_csv(f'{D}/{f}',parse_options=pc.ParseOptions(delimiter=delim,newlines_in_values=True,quote_char='"' if delim!=' ' else False),convert_options=pc.ConvertOptions(strings_can_be_null=True))
go('ipl',csv('ipl.csv')); go('landreg',csv('landreg_h.csv')); go('exo',csv('exo.csv')); go('pv',csv('pv.txt',' '))
w=pq.ParquetFile('work/data/wikipedia-simple-20231101-train.parquet')
go('wiki',pa.Table.from_batches([next(w.iter_batches(batch_size=5000))]))
json.dump(res,open(f'{OUT}/rivals.json','w'),indent=1)
