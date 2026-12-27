/* Wall Street Gray. Black, white and careful grays for print.
   Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'wall-street-gray', version: '1.4.0', name: 'Wall Street Gray',
  style: { background: '#dadada', land: '#ffffff', noData: '#ffffff', palette: ['#ffffff', '#ebebeb', '#d3d3d3', '#b7b7b7', '#979797', '#747474', '#4f4f4f', '#262626'], border: '#ffffff', borderWidth: 0.6, parent: '#ffffff', parentWidth: 1.4, coast: '#8c8c8c', coastWidth: 0.6, halo: '#8f8f8f', haloStrength: 0, haloSize: 9, waterLines: false, around: '#efefef', aroundStrength: 1, relief: 0, reliefLow: '#000000', reliefHigh: '#ffffff', band: '#000000', bandWidth: 0, bandStrength: 0, nameColor: '#111111', nameEdge: '#ffffff', nameFont: 'PT Sans Narrow', nameWeight: 400, nameSize: 11.5, ink: '#111111' },
  ui: ['#ffffff', '#111111', '"PT Sans Narrow","Arial Narrow",sans-serif'],
  fonts: [['PT Sans Narrow', 'pt-sans-narrow-400.woff2', 400], ['PT Sans Narrow', 'pt-sans-narrow-700.woff2', 700], ['Source Serif 4', 'source-serif-700.woff2', 700]],
  roads: { inner: ['#111111', '#4a4a4a', '#777777'], edge: '#ffffff', cased: [1, 1, 1], off: 1 },
  /* headline, source line and a miles and km bar, laid over the map. Nothing runs while the map is still. */
  picture: { async open(ctx) {
    const make = (css, text) => { const e = document.createElement('div'); e.style.cssText = css; if (text) e.textContent = text; return e; };
    const sans = 'font-family:"PT Sans Narrow","Arial Narrow",sans-serif;color:#111;position:fixed;pointer-events:none;z-index:3;background:#fff;padding:4px 10px;width:max-content;';
    const head = make(sans), title = make('font:700 24px/1.15 "Source Serif 4",Georgia,serif'), sub = make('font-size:15px;margin-top:2px'), foot = make(sans + 'font-size:12px');
    const bar = () => { const w = make('margin-bottom:6px'), mi = make('font-size:13px'), a = make('height:4px;background:#111'), b = make('height:4px;background:#111;margin-top:3px'), km = make('font-size:13px'); w.append(mi, a, b, km); return { w, mi, a, b, km }; };
    const scale = bar(), source = make('');
    head.append(title, sub); foot.append(scale.w, source); const shared = document.getElementById('scale'); /* the map's own scale bar, where it has one, stands in for this one */ if (shared) scale.w.style.display = 'none'; document.body.append(head, foot);
    const census = /^(people|hispanic|black|asian|income|rent|value|age|college|poverty|home|room)$/;
    let shown = 0, due = 0, until = 0, open = true;
    const measure = () => { if (shared) return false; const c = ctx.map.gl.canvas, per = ctx.map.km / 1.609344 / (c.clientWidth || innerWidth); if (!(per > 0) || Math.abs(per - shown) < per * .005) return false; shown = per;
      const most = per * Math.min(110, innerWidth * .25), ten = 10 ** Math.floor(Math.log10(most)), n = ten * (most >= 5 * ten ? 5 : most >= 2 * ten ? 2 : 1);
      scale.a.style.width = n / per + 'px'; scale.b.style.width = n / 1.609344 / per + 'px'; scale.mi.textContent = n.toLocaleString('en-US') + (n === 1 ? ' mile' : ' miles'); scale.km.textContent = n.toLocaleString('en-US') + ' km'; return true; };
    const tick = () => { due = 0; if (!open) return; if (measure()) until = performance.now() + 600; if (performance.now() < until) due = requestAnimationFrame(tick); };
    const moved = () => { until = performance.now() + 600; if (!due) due = requestAnimationFrame(tick); };
    const kinds = ['pointerup', 'pointermove', 'wheel', 'keydown', 'click'], heard = e => { if (e.type !== 'pointermove' || e.buttons) moved(); };
    for (const k of kinds) addEventListener(k, heard, { capture: true, passive: true });
    /* places checked against the full app: nothing may sit on its panel, buttons, badges or source line.
       Narrow screens have no room and already name the figure in the panel, so they get the bar alone. */
    const lay = () => { const small = innerWidth < 900, key = String(ctx.figure()), f = (ctx.figures || {})[key] || {};
      title.textContent = f.title || ''; const n = String(f.name || '').replace(/^of the people are /, 'percent of people who are '); sub.textContent = n.charAt(0).toUpperCase() + n.slice(1);
      source.textContent = census.test(key) ? 'Source: U.S. Census Bureau' : '';
      title.style.fontSize = '22px'; head.style.display = small ? 'none' : 'flex'; head.style.gap = '12px'; head.style.alignItems = 'baseline'; head.style.top = '6px'; head.style.right = '200px';
      source.style.display = small ? 'none' : 'block'; foot.style.display = 'flex'; foot.style.gap = '14px'; foot.style.alignItems = 'flex-end'; scale.w.style.marginBottom = '0';
      foot.style.padding = '2px 10px'; foot.style.left = small ? 'auto' : '12px'; foot.style.right = small ? '66px' : 'auto'; foot.style.bottom = small ? '100px' : '6px'; if (shared) { foot.style.display = small ? 'none' : 'flex'; foot.style.left = '232px'; } shown = 0; moved(); };
    lay();
    return { restyle: lay, close() { open = false; cancelAnimationFrame(due); for (const k of kinds) removeEventListener(k, heard, { capture: true }); head.remove(); foot.remove(); } };
  } } });
