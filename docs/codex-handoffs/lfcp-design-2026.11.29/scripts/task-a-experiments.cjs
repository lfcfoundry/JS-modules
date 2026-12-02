/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Task A size experiments; run from the LFCP design handoff folder.
 * Node zstd timings are deliberately not recorded.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('node:zlib');
const C = zlib.constants;
const ROOT = 'work';
const OUT = path.join(ROOT, 'task-a');
const ASSETS = path.join(OUT, 'assets');
const DICT = fs.readFileSync(path.join(OUT, 'wiki-64k.dict'));
fs.mkdirSync(ASSETS, { recursive: true });

function sha(b) { return crypto.createHash('sha256').update(b).digest('hex'); }
function splitRows(raw) {
  const rows = raw.toString('utf8').split('\0');
  const rebuilt = Buffer.from(rows.join('\0'), 'utf8');
  if (!rebuilt.equals(raw)) throw new Error('NUL split/rejoin changed source bytes');
  return rows;
}
function pages(rows, limit) {
  const out = [];
  let current = [];
  let n = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const b = Buffer.from(row + (i + 1 < rows.length ? '\0' : ''), 'utf8');
    if (current.length && n + b.length > limit) {
      out.push(Buffer.concat(current));
      current = [];
      n = 0;
    }
    current.push(b);
    n += b.length;
  }
  if (current.length) out.push(Buffer.concat(current));
  return out;
}
function rowGroups(rows, limit) {
  const out=[]; let current=[], size=0;
  for(let i=0;i<rows.length;i++) {
    const bytes=Buffer.byteLength(rows[i],'utf8')+(i+1<rows.length?1:0);
    if(current.length&&size+bytes>limit){out.push(current);current=[];size=0;}
    current.push({text:rows[i],original:i});size+=bytes;
  }
  if(current.length)out.push(current);
  return out;
}
function writeVariant(name, frames, rawBytes, options = {}) {
  const dir = path.join(ASSETS, options.dataset, name);
  fs.mkdirSync(dir, { recursive: true });
  let sum = 0, outBytes = 0;
  const manifestFrames = [];
  for (let i = 0; i < frames.length; i++) {
    const { packed, original, dictionary } = frames[i];
    const back = zlib.zstdDecompressSync(packed, dictionary ? { dictionary } : undefined);
    if (!back.equals(original)) throw new Error(name + ' round-trip mismatch at frame ' + i);
    const file = path.join(dir, 'frame-' + String(i).padStart(3, '0') + '.zst');
    fs.writeFileSync(file, packed);
    sum += original.length; outBytes += packed.length;
    manifestFrames.push({
      url: '/' + path.relative(OUT, file).split(path.sep).join('/'),
      rawBytes: original.length, compressedBytes: packed.length,
      sha256: sha(original), codec: 'zstd', dictionary: !!dictionary
    });
  }
  if (sum !== rawBytes) throw new Error(name + ' frame byte count mismatch ' + sum + ' != ' + rawBytes);
  return {
    name, dataset: options.dataset, codec: options.codec || 'zstd',
    rawBytes: sum, compressedBytes: outBytes,
    pages: frames.length, settings: options.settings || {},
    frames: manifestFrames, roundTrip: 'byte-identical'
  };
}
function zFrames(buffers, level, extra = {}, dictionary = null) {
  return buffers.map(original => ({
    original,
    packed: zlib.zstdCompressSync(original, {
      params: { [C.ZSTD_c_compressionLevel]: level, ...extra },
      ...(dictionary ? { dictionary } : {})
    }),
    dictionary
  }));
}
const all = [];
for (const dataset of ['wiki', 'off']) {
  const input = dataset === 'wiki' ? 'work/data/wikitext.bin' : 'work/data/openfoodfacts-ingredients.bin';
  const raw = fs.readFileSync(input);
  const rows = splitRows(raw);
  const variants = [];
  variants.push(writeVariant('whole-zstd3', zFrames([raw], 3), raw.length, { dataset, settings: { level: 3 } }));
  variants.push(writeVariant('whole-zstd19', zFrames([raw], 19), raw.length, { dataset, settings: { level: 19 } }));
  for (const mib of [1, 4, 16]) {
    const chunked = pages(rows, mib * 1024 * 1024);
    variants.push(writeVariant('pages-' + mib + 'm-zstd3', zFrames(chunked, 3), raw.length, {
      dataset, settings: { level: 3, targetPageMiB: mib, pagesAreRowAligned: true }
    }));
  }
  for (const mib of [4, 16]) {
    const chunked = pages(rows, mib * 1024 * 1024);
    const ldm = {
      [C.ZSTD_c_enableLongDistanceMatching]: 1,
      [C.ZSTD_c_windowLog]: 27
    };
    variants.push(writeVariant('pages-' + mib + 'm-zstd3-ldm', zFrames(chunked, 3, ldm), raw.length, {
      dataset, settings: { level: 3, targetPageMiB: mib, enableLongDistanceMatching: true, windowLog: 27, pagesAreRowAligned: true }
    }));
  }
  const hybridFirst = pages(rows, 1024 * 1024);
  const hybridFrames = [];
  if (hybridFirst.length) {
    hybridFrames.push(...zFrames([hybridFirst[0]], 3));
    const firstRows = hybridFirst[0].toString('utf8').split('\0').length - 1;
    const rest = pages(rows.slice(firstRows), 4 * 1024 * 1024);
    hybridFrames.push(...zFrames(rest, 19));
  }
  variants.push(writeVariant('hybrid-first1m-zstd3-rest4m-zstd19', hybridFrames, raw.length, {
    dataset, settings: { firstPageTargetMiB: 1, firstPageLevel: 3, restPageTargetMiB: 4, restLevel: 19, pagesAreRowAligned: true }
  }));
  if (dataset === 'wiki') {
    variants.push(writeVariant('whole-zstd3-wiki-trained-dict', zFrames([raw], 3, {}, DICT), raw.length, {
      dataset, settings: { level: 3, dictionaryBytes: DICT.length, dictionarySha256: sha(DICT), trainingRows: 500, browserDictionaryDecoder: 'unavailable in zstd-kit 1.1.0' }
    }));
    const restRows = rows.slice(500);
    const rest = Buffer.from(restRows.join('\0'), 'utf8');
    variants.push(writeVariant('heldout-rows500-4999-zstd3-vs-dict', zFrames([rest], 3), rest.length, {
      dataset, settings: { level: 3, trainingRows: 500, evaluationRows: 4500, pages: 'one frame' }
    }));
    variants.push(writeVariant('heldout-rows500-4999-zstd3-wiki-trained-dict', zFrames([rest], 3, {}, DICT), rest.length, {
      dataset, settings: { level: 3, dictionaryBytes: DICT.length, dictionarySha256: sha(DICT), trainingRows: 500, evaluationRows: 4500, browserDictionaryDecoder: 'unavailable in zstd-kit 1.1.0' }
    }));
    const groups=rowGroups(rows,4*1024*1024), textFrames=[], indexFrames=[], indexSizes=[];
    for(let gi=0;gi<groups.length;gi++) {
      const group=groups[gi], sorted=group.slice().sort((a,b)=>a.text<b.text?-1:a.text>b.text?1:0);
      const text=Buffer.from(sorted.map(x=>x.text).join('\0')+(gi+1<groups.length?'\0':''),'utf8');
      if(group.length>65535)throw new Error('within-page index exceeds uint16 row limit');
      const perm=Buffer.alloc(group.length*2);
      sorted.forEach((x,i)=>perm.writeUInt16LE(x.original-group[0].original,i*2));
      const packedText=zFrames([text],3)[0],packedIndex=zFrames([perm],3)[0];
      textFrames.push(packedText);indexFrames.push(packedIndex);indexSizes.push(perm.length);
      const sortedValues=text.toString('utf8').split('\0'); if(gi+1<groups.length)sortedValues.pop();
      const restored=new Array(group.length);
      for(let i=0;i<group.length;i++)restored[perm.readUInt16LE(i*2)]=sortedValues[i];
      if(restored.some((x,i)=>x!==group[i].text))throw new Error('within-page grouping index round-trip mismatch');
    }
    const groupedBytes=textFrames.reduce((n,x)=>n+x.original.length,0);
    const groupedV=writeVariant('grouped-within-4m-pages-lexical-zstd3',textFrames,groupedBytes,{
      dataset,settings:{level:3,targetPageMiB:4,rowOrder:'lexicographic within each page',index:'uint16 local row position per page'}
    });
    const totalIndexBytes=indexSizes.reduce((a,b)=>a+b,0);
    const idxV=writeVariant('grouped-within-4m-pages-index-zstd3',indexFrames,totalIndexBytes,{
      dataset,settings:{level:3,rawIndexBytes:totalIndexBytes,indexIncludedInTotal:true}
    });
    groupedV.indexCompressedBytes=idxV.compressedBytes;
    groupedV.totalWithCompressedIndexBytes=groupedV.compressedBytes+idxV.compressedBytes;
    groupedV.indexFrames=idxV.frames;
    groupedV.pageRows=groups.map(g=>g.length);
    variants.push(groupedV);
  }
  all.push({ dataset, rows: rows.length, rawBytes: raw.length, sourceSha256: sha(raw), variants });
}
const manifest = { node: process.version, zlib: process.versions.zlib, generatedAt: new Date().toISOString(), variants: all };
fs.writeFileSync(path.join(OUT, 'variants.json'), JSON.stringify(manifest, null, 2) + '\n');
for (const set of all) {
  console.log(set.dataset, 'rows', set.rows, 'raw', set.rawBytes, 'sha256', set.sourceSha256);
  for (const v of set.variants) console.log(v.name, v.compressedBytes, 'bytes; pages', v.pages, 'roundTrip', v.roundTrip);
}
