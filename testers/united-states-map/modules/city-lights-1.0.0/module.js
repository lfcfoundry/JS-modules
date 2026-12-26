/* City lights. The country from above at night: one glowing point for every neighborhood.
   Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'city-lights', version: '1.0.0', name: 'City lights',
  needs: ['lights'],
  get jobs() { return [window.lightPlug].join(';\n'); },
  style: { lightStrength: 1, background: '#02040a', land: '#070b14', noData: '#0a0f1a', palette: ['#070b14', '#0a101d', '#0d1627', '#111d33', '#152540', '#1a2e4f', '#20385f', '#274370'], border: '#16213a', borderWidth: 0.25, parent: '#4b6a94', parentWidth: 0.7, coast: '#3d6fa3', coastWidth: 0.6, halo: '#0f4a86', haloStrength: 0.75, haloSize: 34, waterLines: false, around: '#05080f', aroundStrength: 1, relief: 0.55, reliefLow: '#000000', reliefHigh: '#5f7fb5', band: '#000000', bandWidth: 0, bandStrength: 0, nameColor: '#e6edf8', nameEdge: '#02040a', nameFont: 'Inter', nameWeight: 600, ink: '#cfe0f5' },
  ui: ['#0b111d', '#e8eef7', 'Inter,system-ui,sans-serif'],
  dark: true,
  picture: { when: { figure: 'people', kind: 'places' }, otherwise: { palette: ['#141d30', '#1d2a4a', '#34336b', '#66397d', '#a5407a', '#e05a5c', '#fb9b4b', '#ffe58f'], lightStrength: 0 }, says: 'Every light is a neighborhood. Brighter means more people',
    async open(ctx) { const tools = Object.create(ctx.tools, { run: { value: ctx.run } }); const layer = await mapLights(ctx.map, { tools, url: ctx.shared('us-lights.bin') }); ctx.map.add(layer); return { close() { layer.close(); } }; } },
  credit: 'Points: 2020 Census centers of population, US Census Bureau' });
