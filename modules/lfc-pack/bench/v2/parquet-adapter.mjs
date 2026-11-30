// Rival adapter: Parquet zstd-3 files written by pyarrow, read with hyparquet (pure JS) + hyparquet-compressors.
import { parquetMetadata, parquetRead } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
function ab(b){return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);}
async function read(b, columns){const file=b.__ab||(b.__ab=ab(b));const out={};
  await parquetRead({file,columns,compressors,onChunk:({columnName,columnData,rowStart})=>{(out[columnName]=out[columnName]||[]).push([rowStart,columnData]);}});
  const res={};for(const k in out){const parts=out[k].sort((x,y)=>x[0]-y[0]);let n=0;for(const p of parts)n+=p[1].length;const a=new Array(n);let o=0;for(const p of parts)for(let i=0;i<p[1].length;i++)a[o++]=p[1][i];res[k]=a;}
  return res;}
globalThis.LFCP_CODEC={name:'parquet-zstd3+hyparquet',version:'1.33.2',fixedFile:'zstd3.parquet',
 init:async()=>{}, write:async()=>{throw new Error('read-only rival')},
 open:(b)=>parquetMetadata(b.__ab||(b.__ab=ab(b))),
 readOne:(b,name)=>read(b,[name]), readAll:(b)=>read(b)};
