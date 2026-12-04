// Copyright (c) 2026 LFC Foundry. MIT License
const fs = require('fs');
const zlib = require('zlib');

const OUT = 'work/out/';

function graph(name, sourceName, leftKey, rightKey, weightKey, leftGroup, rightGroup) {
  const table = JSON.parse(fs.readFileSync(OUT + sourceName + '.cols.json', 'utf8'));
  const leftValues = table[leftKey].v;
  const rightValues = table[rightKey].v;
  const weights = weightKey ? table[weightKey].v : null;
  const nodes = [];
  const nodeIndex = new Map();
  const edges = new Map();
  const asLabel = (value) => value == null ? '' : String(value).trim();
  const numeric = (value) => value == null || value === '' ? 0 : Number(value);

  for (let i = 0; i < leftValues.length; i++) {
    const left = asLabel(leftValues[i]);
    const right = asLabel(rightValues[i]);
    if (!left || !right) continue;
    const addNode = (group, label) => {
      const id = group + ':' + label;
      if (!nodeIndex.has(id)) {
        nodeIndex.set(id, nodes.length);
        nodes.push({ id, label, group });
      }
      return id;
    };
    const source = addNode(leftGroup, left);
    const target = addNode(rightGroup, right);
    const key = source + '\0' + target;
    let edge = edges.get(key);
    if (!edge) {
      edge = { source, target, count: 0, amount: 0 };
      edges.set(key, edge);
    }
    edge.count++;
    if (weights) {
      const value = numeric(weights[i]);
      if (Number.isFinite(value)) edge.amount += value;
    }
  }

  const links = [...edges.values()];
  const nodeCols = {};
  for (const key of Object.keys(nodes[0] || { id: '', label: '', group: '' })) {
    const values = nodes.map((node) => node[key]);
    nodeCols[key] = { num: false, v: values };
  }
  const linkCols = {
    src: { num: true, v: links.map((link) => nodeIndex.get(link.source)) },
    dst: { num: true, v: links.map((link) => nodeIndex.get(link.target)) },
    count: { num: true, v: links.map((link) => link.count) }
  };
  if (weights) linkCols.amount = { num: true, v: links.map((link) => link.amount) };
  fs.writeFileSync(OUT + name + '_nodes.cols.json', JSON.stringify(nodeCols));
  fs.writeFileSync(OUT + name + '_links.cols.json', JSON.stringify(linkCols));

  const json = JSON.stringify({ nodes, links });
  const zstd3 = zlib.zstdCompressSync(Buffer.from(json), { params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 } });
  console.log(name, 'source', sourceName + '.cols.json', 'rows', leftValues.length,
    'nodes', nodes.length, 'links', links.length, 'graph-json', Buffer.byteLength(json),
    'graph-json-zstd3', zstd3.length);
}

graph('nf_ipl_batter_bowler', 'ipl', 'striker', 'bowler', 'runs_off_bat', 'batter', 'bowler');
graph('nf_landreg_town_district', 'landreg', 'town', 'district', 'price', 'town', 'district');
graph('nf_sba_agency_recipient', 'sba', 'awarding_agency_name', 'recipient_name', 'federal_action_obligation', 'agency', 'recipient');
