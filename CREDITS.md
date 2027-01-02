# Credits

The fastest parts of these modules stand on published ideas and, in two places, on outside code. This page lists them in one place. Each module's README has the same credits in its "Prior art and credits" section, which is shown as "Credits" on its web page.

Every credit links to the original paper, repository or page; where no online copy exists, the entry says so and points to a work that cites it. Links were checked on 2026-11-14 (titles and authors of paper links confirmed through Crossref or arXiv).

## Outside code shipped inside a module

| Module | Code | Authors | License |
|---|---|---|---|
| [zstd-kit](modules/zstd-kit/README.md), embedded by [lfc-pack](modules/lfc-pack/README.md) | [Zstandard](https://facebook.github.io/zstd/) 1.6.0 with its XXH64, compiled unchanged to WebAssembly | Yann Collet and Meta Platforms | BSD-3-Clause ([NOTICE-zstd.txt](modules/zstd-kit/NOTICE-zstd.txt)) |
| [lz4-kit](modules/lz4-kit/README.md) | [LZ4](https://lz4.org/) 1.11.1, compiled unchanged to WebAssembly | Yann Collet and contributors ([github.com/lz4/lz4](https://github.com/lz4/lz4)) | BSD-2-Clause ([NOTICE-lz4.txt](modules/lz4-kit/NOTICE-lz4.txt)) |
| [pcodec-js](modules/pcodec-js/README.md) | Pcodec 1.0.4, compiled to WebAssembly, plus one small patch | Martin Loncaric and contributors ([github.com/pcodec/pcodec](https://github.com/pcodec/pcodec)) | Apache-2.0 ([NOTICE-pcodec.txt](modules/pcodec-js/NOTICE-pcodec.txt)) |
| [ppmd-decode](modules/ppmd-decode/README.md) | PPMd variant H, ported to JavaScript | Dmitry Shkarin; cleaned up by Igor Pavlov in the [LZMA SDK](https://www.7-zip.org/sdk.html) | Public domain |
| [calm-labels](modules/calm-labels/README.md) demo | [earcut](https://github.com/mapbox/earcut), unchanged, inside [LFC-Gatlas](https://github.com/lfcfoundry/LFC-Gatlas) | Mapbox | ISC |

## Libraries we measured against (nothing copied or shipped)

| Library | Authors | License | Measured in |
|---|---|---|---|
| [lz4js](https://github.com/Benzinga/lz4js) 0.2.0 | John Chadwick and contributors (Benzinga) | ISC | lz4-kit |
| [lz4-wasm](https://github.com/PSeitz/lz4-wasm) 0.9.2 | Pascal Seitz | MIT (per npm) | lz4-kit |
| [gorhill/lz4-wasm](https://github.com/gorhill/lz4-wasm) | Raymond Hill | BSD-2-Clause | lz4-kit |
| [wasm-lz4](https://github.com/cruise-automation/wasm-lz4) 2.0.0 | Cruise | Apache-2.0 | lz4-kit |
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 6.23.1 | MapLibre contributors | BSD-3-Clause | calm-labels |
| [deck.gl](https://deck.gl/docs/developer-guide/animations-and-transitions) 9.4.3 | vis.gl contributors, OpenJS Foundation | MIT | story-glide |
| [GSAP](https://gsap.com/docs/v3/GSAP/) 3.15.1 | GreenSock | GSAP standard no-charge license | story-glide |
| [D3](https://d3js.org/d3-transition) 7.9.2 | Mike Bostock and contributors | ISC | story-glide |

Licenses and links checked on 2026-11-20 (npm registry, the repositories' license files, GitHub search).

## Published ideas, written from scratch here

| Idea | Original authors and source | Used in |
|---|---|---|
| Zstandard format | Collet and Kucherawy, [RFC 8878](https://www.rfc-editor.org/rfc/rfc8878) | zstd-kit, lfc-pack |
| XXH64 hash | Yann Collet, [xxhash.com](https://xxhash.com/) (the copy inside Zstandard) | zstd-kit, lfc-pack |
| FNV-1a hash | Fowler, Noll and Vo, [FNV page](http://www.isthe.com/chongo/tech/comp/fnv/index.html) | lfc-pack, save-kit |
| CRC-32 with slicing tables | Peterson and Brown, [1961](https://doi.org/10.1109/JRPROC.1961.287814); Kounavis and Berry (Intel), [2005](https://doi.org/10.1109/ISCC.2005.18) | zstd-kit, lfc-pack, zip-open, memory-compression |
| LEB128 varints, ZigZag | [Protocol Buffers encoding](https://protobuf.dev/programming-guides/encoding/) (Google) | lfc-pack, memory-compression |
| Frame of reference + bit packing | Goldstein, Ramakrishnan and Shaft, [ICDE 1998](https://doi.org/10.1109/ICDE.1998.655800); Lemire and Boytsov, [2015](https://arxiv.org/abs/1209.2137) | lfc-pack |
| Columns with per-block min/max | [Apache Parquet](https://parquet.apache.org/), [Apache ORC](https://orc.apache.org/), DuckDB [zone maps](https://duckdb.org/2022/10/28/lightweight-compression) | lfc-pack |
| Branchless select (empty-value skip in aggregate kernels) | Daniel Lemire, [blog, 2019](https://lemire.me/blog/2019/10/15/mispredicted-branches-can-multiply-your-running-times/) | lfc-pack |
| Warming wasm kernels before the first long call | V8 team, [WebAssembly Dynamic Tiering](https://v8.dev/blog/wasm-dynamic-tiering) | lfc-pack |
| Nested-data shredding | Melnik et al., [Dremel](https://research.google/pubs/dremel-interactive-analysis-of-web-scale-datasets-2/), Google 2010 | lfc-pack |
| Log templates | He et al., [Drain](https://doi.org/10.1109/ICWS.2017.13), ICWS 2017; test logs from [LogHub](https://github.com/logpai/loghub) | lfc-pack |
| ALP decimals | Afroozeh, Kuffo and Boncz, [SIGMOD 2024](https://doi.org/10.1145/3626717) ([code](https://github.com/cwida/ALP)) | memory-compression |
| Text patterns plus number columns | CLP, [OSDI 2021](https://www.usenix.org/conference/osdi21/presentation/rodrigues); Denum, [ASE 2024](https://arxiv.org/abs/2408.05760); LogPrism, [2026](https://arxiv.org/abs/2601.17482) | memory-compression |
| Encoding per column from a sample | BtrBlocks, [SIGMOD 2023](https://doi.org/10.1145/3589263); [Vortex](https://github.com/vortex-data/vortex) | memory-compression |
| FSST text codes | Boncz, Neumann and Leis, [VLDB 2020](https://doi.org/10.14778/3407790.3407851) ([code](https://github.com/cwida/fsst)) | memory-compression, lfc-pack |
| Byte shuffle | [Blosc](https://www.blosc.org/) | memory-compression |
| LZ4 block format | Yann Collet, [lz4.org](https://lz4.org/) | memory-compression |
| Deflate | [RFC 1951](https://www.rfc-editor.org/rfc/rfc1951) | memory-compression, zip-open, save-kit |
| LZMA | Igor Pavlov, [LZMA SDK](https://www.7-zip.org/sdk.html) | lzma-decode |
| Elias-Fano lists | Elias, [JACM 1974](https://doi.org/10.1145/321812.321820); Fano 1971 (no online copy found; cited by Vigna); Vigna, [WSDM 2013](https://doi.org/10.1145/2433396.2433409) | elias-fano |
| Layered drawing | Sugiyama, Tagawa and Toda, [IEEE SMC 1981](https://doi.org/10.1109/TSMC.1981.4308636) | netflow-layers, netflow-engine |
| Cycle breaking | Eades, Lin and Smyth, [IPL 1993](https://doi.org/10.1016/0020-0190(93)90079-O) | netflow-layers |
| Barycenter, median and transpose ordering | Gansner, Koutsofios, North and Vo, [IEEE TSE 1993](https://graphviz.org/documentation/TSE93.pdf) ([Graphviz](https://graphviz.org/) dot) | netflow-layers |
| Sifting | Matuszewski, Schonfeld and Molitor, [GD 1999](https://doi.org/10.1007/3-540-46648-7_22) | netflow-layers (`sift`) |
| Crossing counting | Barth, Junger and Mutzel, [JGAA 2004](https://doi.org/10.7155/jgaa.00088); Fenwick, [1994](https://doi.org/10.1002/spe.4380240306) | netflow-layers, netflow-sankey, netflow-circular |
| Weighted Sankey crossings and ordering | Zarate, Le Bodic, Dwyer, Gange and Stuckey, [PacificVis 2018](https://doi.org/10.1109/PacificVis.2018.00025); Li, Li, Tan and Li, [2019](https://arxiv.org/abs/1912.05339) | netflow-sankey |
| Stress by gradient descent | Zheng, Pawar and Goodman, [2018](https://arxiv.org/abs/1710.04626) | netflow-engine |
| Barnes-Hut | Barnes and Hut, [Nature 1986](https://doi.org/10.1038/324446a0) | netflow-engine |
| Dominator tree | Cooper, Harvey and Kennedy, [2001](https://www.cs.tufts.edu/comp/150FP/archive/keith-cooper/dom14.pdf) ([formal version](https://isa-afp.org/entries/Dominance_CHK.html)) | netflow-engine |
| Edge bundles | Holten, [IEEE TVCG 2006](https://doi.org/10.1109/TVCG.2006.147) | netflow-circular |
| Squarified treemaps | Bruls, Huizing and van Wijk, [2000](https://doi.org/10.1007/978-3-7091-6783-0_4) | netflow-hierarchy |
| Tidy trees | Reingold and Tilford, [1981](https://doi.org/10.1109/TSE.1981.234519); Buchheim, Junger and Leipert, [2002](https://doi.org/10.1007/3-540-36151-0_32) | netflow-hierarchy |
| Circle packing | Wang et al., [CHI 2006](https://doi.org/10.1145/1124772.1124851); Welzl, [1991](https://doi.org/10.1007/BFb0038202) | netflow-hierarchy |
| Betweenness | Brandes, [2001](https://doi.org/10.1080/0022250X.2001.9990249) | graph-walk |
| Louvain communities | Blondel et al., [2008](https://doi.org/10.1088/1742-5468/2008/10/P10008) | graph-walk |
| k-core | Batagelj and Zaversnik, [2003](https://arxiv.org/abs/cs/0310049) | graph-walk |
| SCC, topological order, shortest paths, spanning tree, max flow, PageRank | Tarjan [1972](https://doi.org/10.1137/0201010); Kahn [1962](https://doi.org/10.1145/368996.369025); Dijkstra [1959](https://doi.org/10.1007/BF01386390); Kruskal [1956](https://doi.org/10.1090/S0002-9939-1956-0078686-7); Dinic 1970 (no online copy found; see [Cormen et al.](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/)); Brin and Page, [1998](https://doi.org/10.1016/S0169-7552(98)00110-X) | graph-walk |
| LZW and median cut | Welch, [1984](https://doi.org/10.1109/MC.1984.1659158); Heckbert, [1982](https://doi.org/10.1145/800064.801294); [GIF89a](https://www.w3.org/Graphics/GIF/spec-gif89a.txt) | gif-writer |
| SQLite file format | SQLite authors, [Database File Format](https://www.sqlite.org/fileformat2.html) (public domain) | sqlite-open |
| JSON format, JSON lines | IETF, [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259); [jsonlines.org](https://jsonlines.org/) | json-open |
| Parquet format and its test files | Apache Parquet, [parquet-format](https://github.com/apache/parquet-format), [parquet-testing](https://github.com/apache/parquet-testing) (Apache 2.0) | parquet-open |
| Snappy and LZ4 block formats (notes only, own code) | Google, [Snappy](https://github.com/google/snappy/blob/main/format_description.txt); Yann Collet, [LZ4](https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md) | parquet-open |
| zstd 1.6.0 and libdeflate 1.25 (unpacking parts compiled in) | Meta, [zstd](https://github.com/facebook/zstd) (BSD); Eric Biggers, [libdeflate](https://github.com/ebiggers/libdeflate) (MIT) | parquet-open |
| Animated moves between charts: slow start and stop, one change at a time | Heer and Robertson, [Animated Transitions in Statistical Data Graphics](https://doi.org/10.1109/TVCG.2007.70539), 2007 | story-glide, calm-labels |
| Names that never blink while a map zooms | Been, Daiches and Yap, [Dynamic Map Labeling](https://doi.org/10.1109/TVCG.2006.136), 2006 | calm-labels |
| Choosing names along a path known ahead | Gemsa, Niedermann and Noellenburg, [Trajectory-Based Dynamic Map Labeling](https://arxiv.org/abs/1309.3963), 2013 | calm-labels |
| Distance over the Earth's true shape | T. Vincenty, Direct and inverse solutions of geodesics on the ellipsoid, Survey Review, 1975 | crow-flies |
| City, town and county names and places | US Census Bureau, [Gazetteer Files](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html), 2024 (public domain) | place-finder |
| Moving neighbors together | Du, Cao, Zhao and Lin, [Trajectory Bundling for Animated Transitions](https://doi.org/10.1145/2702123.2702476), 2015 | story-glide |
| Things that change together are read as one group | Chalbi and others, [Common Fate for Animated Transitions in Visualization](https://arxiv.org/abs/1908.00661), 2019 | story-glide |
| zstd unpacking in Go, and the Go runtime in the page copy | [klauspost/compress](https://github.com/klauspost/compress) (BSD, MIT and Apache 2.0 parts); [Go](https://go.dev/) (BSD) | lfcp-readers |
| Zip format | PKWARE [APPNOTE](https://pkwaredownloads.blob.core.windows.net/pkware-general/Documentation/APPNOTE-6.3.9.TXT) | zip-open |
| English nickname list | Carlton Northern and others, [nicknames](https://github.com/carltonnorthern/nicknames) (Apache 2.0) | lfc-similar |
| Counting edits with bit operations | G. Myers, [1999](https://doi.org/10.1145/316542.316550); H. Hyyrö, 2002 | lfc-similar |
| Rare words count more | K. Spärck Jones, 1972 | lfc-similar |
| Odds that two records are the same, learned without examples | I. Fellegi and A. Sunter, 1969 | lfc-similar |
| Move-split-merge distance between series | A. Stefan, V. Athitsos and G. Das, 2013; picked after [Holder, Middlehurst and Bagnall](https://arxiv.org/abs/2205.15181) | lfc-similar |
| Three box blurs as a Gaussian | Kutskir, [2013](http://blog.ivank.net/fastest-gaussian-blur.html); Jarosz (no online copy found) | gpu-blur |

## Rivals we measure against

Rivals run only as comparisons. None of their code ships in a module. They are named, with versions, in each module's "Numbers" and credits sections. For example, lfc-pack is compared against Parquet readers and Arrow, memory-compression against msgpackr, cbor-x, FlatBuffers and bson, and netflow-layers against Graphviz and ELK. The Elias-Fano tester (`testers/elias-fano-vs-rivals-tester.html`) runs [roaring-wasm 1.1.0](https://github.com/SalvatorePreviti/roaring-wasm) and [FastIntegerCompression.js 0.1.0](https://github.com/lemire/FastIntegerCompression.js) (both Apache-2.0, kept in `testers/ef-rivals/` for the tester only), plus our own measure-only versions of SIMD-BP128 (Lemire and Boytsov, [2015](https://arxiv.org/abs/1209.2137)), Stream VByte (Lemire, Kurz and Rupp, [2018](https://arxiv.org/abs/1709.08990)) and binary interpolative coding (Moffat and Stuiver, 2000; no online copy found).

---
Part of [JS-modules](README.md) · MIT License · Copyright (c) 2026 LFC Foundry
