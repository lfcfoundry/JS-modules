/* Oslo: near-black land, flat gray water, white roads that get wider with their importance. Nothing else competes with the roads.
   After a road map of Oslo the owner sent; our own drawing. Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'oslo', version: '1.0.1', name: 'Oslo', key: false,
  // the figures stay just readable: eight close steps of black. Roads are always the brightest thing on the map
  style: { background: '#a9a9a9', land: '#202020', noData: '#1e1e1e', palette: ['#1e1e1e', '#202020', '#212121', '#232323', '#252525', '#272727', '#2a2a2a', '#2d2d2d'], border: '#3a3a3a', borderWidth: .3, parent: '#5a5a5a', parentWidth: .4, coast: '#a9a9a9', coastWidth: .3, halo: '#a9a9a9', haloStrength: 0, haloSize: 10, waterLines: false, around: '#2b2b2b', aroundStrength: 0, relief: 0, reliefLow: '#000000', reliefHigh: '#ffffff', band: '#000000', bandWidth: 0, bandStrength: 0, nameColor: '#ffffff', nameEdge: '#161616', nameFont: 'Inter', nameWeight: 600, ink: '#ffffff', numbers: false },
  zero: '#1e1e1e',
  ui: ['#1c1c1c', '#f5f5f5', 'Inter,system-ui,sans-serif'], dark: true,
  // wide: how much wider or thinner each tier is than usual. all: state highways come on too
  roads: { inner: ['#ffffff', '#ffffff', '#ffffff'], edge: '#202020', cased: [1, 0, 0], wide: [1.35, 1.25, 1.35], all: 1 } });
