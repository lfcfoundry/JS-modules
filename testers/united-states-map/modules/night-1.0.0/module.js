/* Night. A dark map with warm colors and soft blue coasts.
   Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'night', version: '1.0.0', name: 'Night',
  style: { background: '#0a101b', land: '#141d2c', noData: '#535860', palette: ['#141d30', '#1d2a4a', '#34336b', '#66397d', '#a5407a', '#e05a5c', '#fb9b4b', '#ffe58f'], border: '#0a101b', borderWidth: 0.5, parent: '#8fa6c4', parentWidth: 0.7, coast: '#8cc4ee', coastWidth: 0.55, halo: '#2f8fd0', haloStrength: 0.6, haloSize: 30, waterLines: false, around: '#111927', aroundStrength: 1, relief: 0.9, reliefLow: '#000000', reliefHigh: '#a9c8ff', band: '#05080f', bandWidth: 8, bandStrength: 0.45, nameColor: '#f2f6fc', nameEdge: '#0a101b', nameFont: 'Inter', nameWeight: 600, ink: '#cfe0f5' },
  ui: ['#111a29', '#e8eef7', 'Inter,system-ui,sans-serif'],
  dark: true });
