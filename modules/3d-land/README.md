# 3D Land

**Version 0.2.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Shows a flat map or picture as tilted 3D land, with mountains, shade and a moving camera. One file, no dependencies. It needs WebGL2.

- You give a flat picture (a map, a colored drawing, a photo from above) and say where it lies.
- You give a grid of heights in meters.
- You say where to look, how far in, how far to turn and tilt. It draws on your canvas.
- It works out the light on the land once for the stretch in view, and again when you leave it or zoom a lot.

## Why it exists

The 3D land in our animated history films was tied to our map engine. This is the same drawing, usable with any picture and any height grid.

## Use

```js
const land = Land3D.create(canvas, { light: 'Late sun' });   // give the canvas a CSS size
land.picture(image, { box: [0, 0, 1000, 600] });   // your own map units, y grows down
land.heights({ data, width, height, box: [0, 0, 1000, 600], metersPerUnit: 4000 });
land.draw({ x: 500, y: 300, zoom: 2, turn: 0, tilt: 45 });
const [X, Y] = land.spot(510, 290);                 // where a place stands, for your own names
```

Lift a country off the map, and set it back down:

```js
land.lift('north', { shape: [[420, 180], [560, 170], [540, 300], [430, 290]] });   // once
land.lift('north', { height: .05, move: [-30, -20], color: '#e6b93c', tint: .8 });  // then draw() again
land.spot(490, 230, 'north');                       // its name rides along
land.lift('north', { height: 0 });                  // back down
```

| Call | What it does |
|---|---|
| `create(canvas, o)` | `o.light` ('Clear day', 'Late sun', 'Early sun', 'Moonlight'), `o.tall` (mountain height, 1 is usual), `o.snow`, `o.background` [r, g, b] 0 to 1, `o.sharp` (dots per CSS dot), `o.fadeEdges` |
| `picture(image, place)` | `{ box }` for an upright picture, or `{ x, y, at: [px, py], perUnit, turn }` for a turned one |
| `shine(image, { box }, bright)` | light on the land: a picture on black, added after sun and shade, so a front line or a city glows in a dark valley too. `shine(null)` ends it |
| `heights({ data, width, height, box, metersPerUnit })` | north row first. For a bent map (a projection) give `mesh: { xy, uv, index }` instead of `box` |
| `draw({ x, y, zoom, turn, tilt })` | also takes `light`, `tall`, `snow`, `time` (a film's own clock), `base` (meters the camera flies over). Returns `true` while new light is still blending in: draw again |
| `spot(x, y)`, `meters(x, y)` | screen place in CSS dots, and height, as last drawn |
| `lift(id, q)` | lifts a place off the map. `q.shape`: its outline `[[x, y], ...]`, or a list of outlines, needed once. Then, whenever you like: `height` (share of the screen height; 0 is down, 0.05 is high), `move` `[right, down]` in map units, `color` and `tint` (0 to 1), `gap` (how dark the ground it left is), `grow`, `shade`, `sides`, `edge`. It shows at the next `draw`. `lift(id, null)` forgets it |
| `spot(x, y, id)` | the same place riding on a lifted one, so its name goes along |
| `free()` | gives the memory back |

## Limits

- Tilt stops at 62 degrees. The picture used is 1.5 screens wide and 1.95 high around the place looked at.
- New light is made in one go, so a live page can pause when the view leaves the baked stretch or zooms 1.6 times. Films are not affected.
- `spot` and `meters` ask the graphics chip. Use them for a still view or a film, not for hundreds of names while the map moves.
- Heights are whole meters, from -500 to 9,000. Heights under -500 mean the file has a sea floor, and everything under 0 is then drawn flat as sea.
- Use an opaque picture: see-through parts come out black.
- Your picture gets the light. A picture that already has painted hill shade will look doubly shaded.
- A lifted place keeps the picture that was under it. Its name and its timing are yours: Narrative Marks draws names, and `members` in Narrative Camera says when.

## Try it and test it

`demo.html` shows a made-up country. `node test/run.js` checks the camera math. `test/browser.html`, opened from a local server, checks the drawing.

## For AI agents

In films give `time` and `base`, and draw the pictures in the same order each time: the light depends on the views drawn before, so one picture drawn alone can differ slightly. Set the canvas size with CSS; the module sets its dots. The camera numbers can come straight from Narrative Camera (`tilt`, `turn`), after you turn longitude, latitude and width in km into your map units and zoom.

## Credits

All code is ours, taken from the 3D land of our map engine. The film's heights came from the U.S. Geological Survey and AWS terrain tiles; no heights are included here.
