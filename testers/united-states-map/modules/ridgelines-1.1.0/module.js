/* Ridgelines. Rows of lines that rise where people live.
   Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'ridgelines', version: '1.1.0', name: 'Ridgelines',
  needs: ['lights', 'stacks'],
  get jobs() { return [window.lightPlug, window.stackPlug].join(';\n'); },
  style: { background: '#0b0c0f', land: '#101217', noData: '#3a3d45', palette: ['#101217', '#24272f', '#3d424d', '#5d6470', '#838b98', '#adb4be', '#d6dbe1', '#ffffff'], border: '#0b0c0f', borderWidth: 0.3, parent: '#3a4150', parentWidth: 0.7, coast: '#4a5262', coastWidth: 0.6, halo: '#0b0c0f', haloStrength: 0, haloSize: 12, waterLines: false, around: '#0b0c0f', aroundStrength: 0, relief: 0, reliefLow: '#000000', reliefHigh: '#ffffff', band: '#000000', bandWidth: 0, bandStrength: 0, nameColor: '#ffd84d', nameEdge: '#0b0c0f', nameFont: 'Inter', nameWeight: 700, ink: '#e8ebf0' },
  ui: ['#14161b', '#f1f3f6', 'Inter,system-ui,sans-serif'],
  dark: true,
  picture: { when: { figure: 'people', kind: 'places' }, says: 'The taller the peak, the more people live there',
    async open(ctx) { const tools = Object.create(ctx.tools, { run: { value: ctx.run } }); const s = mapStacks(ctx.map, { tools, url: ctx.shared('us-lights.bin') }), dress = () => { const S = ctx.map.style(); s.show('ridgelines', [S.land, S.ink].map(c => [...tools.hex(c)].slice(0, 3))); }; dress(); return { restyle: dress, close() { s.close(); } }; } },
  credit: 'Points: 2020 Census centers of population, US Census Bureau' });
