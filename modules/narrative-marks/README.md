# Narrative Marks

**Version 0.2.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Draws the marks of an animated map story on a canvas, over any map: smooth arrows, crossed swords, battle notes, towns, names, rings, a small "You are here" map, headlines and a figures panel. One file, no dependencies.

- A whole story is one list: places, roads, scenes with times, battles and words. The module draws the picture for any second you ask for.
- Arrows follow one soft curve, smoothed on the map and again on the screen, so they bend but never kink, and do not swell while they grow.
- Each scene fades as one picture, and names melt away before they slide under a headline.
- Every picture depends only on its second, so a film can be drawn in parts and in any order.

## Why it exists

Each clip of our first long history film had its own copy of this drawing code. When its viewer called the arrows jerky, the repair had to be made again in each one. Now a new story needs a list, not new drawing code.

**Not for:** thousands of names on a map people drag (use [calm-labels](../calm-labels/README.md)).

## Use

```js
const show = await NarrativeMarks.story({
  places: { bay: [5, 52], fort: [9, 50] },
  roads: { march: { points: [[5, 52], [7, 51.4], [9, 50]], every: 20 } },
  scenes: [{ show: [0, 1, 9, 10], items: [
    { kind: 'town', at: 'bay', text: 'The Bay', sub: '1204', from: 1 },
    { kind: 'arrow', road: 'march', grow: [2, 6, 0.8], color: '#234a9c', thin: 5, thick: 14 },
    { kind: 'swords', at: 'fort', from: 6, size: 1.4, leave: [8.4, 9] }
  ] }],
  heads: [['1204: the march', 0, 9]]
}, { project, screen, camera });
show.draw(context, 4.5);
```

| You give | What it is |
|---|---|
| `project(list)` | turns `[[lon, lat], ...]` into flat numbers `[x, y, x, y, ...]`; may be a promise |
| `screen([x, y], on)` | turns one flat point into picture dots, for the camera of this moment |
| `camera(t)` | `{ lon, lat, km }`, only needed for the small map; `NarrativeCamera` fits |
| `scale` | picture width divided by 1920, with the context scaled the same way |

**Times.** `show: [in, full, leave, gone]` fades something in and out; two numbers only fade in. `hide` does the opposite. `grow: [start, end, gentle]` walks an arrow; `back` walks it home. `share: second => 0 to 1` sets the head yourself, for an arrow that follows a moving front (Moving Borders, `follow`); `grow` then only brings the arrow in.

**Items.** `at` is a place's key, or `['road key', 0.5]` for a spot along a road. Every kind also takes `show`, `hide` and `alpha`. An item with a place can take `on: 'id'`: it rides on a lifted place, and `screen([x, y], 'id')` is asked where that is.

| Kind | Needs | May have |
|---|---|---|
| `name` | `text`, `at`, `size` | `dx`, `dy`, `color`, `weight`, `align`, `space`, `note` (second font), `edge`, `free` (stays under headlines), `colors: [[second, color]]` |
| `sea` | `text`, `at`, `size` | `space`, `dx`, `dy` |
| `town` | `at`, `text`, `from` (second it pops up) | `sub`, `dx`, `dy`, `align`, `free` |
| `arrow` | `road`, and `grow` or `share` | `back`, `color`, `thin`, `thick`, `tip`, `edge`, `colors` |
| `swords` | `at`, `from` | `size`, `leave: [start, end]` |
| `ring` | `at` | `rx`, `ry`, `color`, `open: [start, end]` with `more: [rx, ry]` |
| `siege`, `dot`, `star`, `tag` | `at`; `tag` also `text` | `siege`: `color`; `star`: `r`; `tag`: `sub`, `dx`, `dy`, `color` |
| `popout` | `text`, `at`, `from` | a name that comes out of its place on a line, the date under it: `sub`, `dx`, `dy`, `size`, `color`, `keep` (seconds until the date goes and the name shrinks to `small`), `free` |
| `draw` | `draw(context, t, tools)` | your own drawing |

**Battles.** `{ at, x, y, from, to, title, sides: [{ name, force, losses, color }, ...two], result, color }`, and `extra`, `wide`, `words: { force, losses, foot }`. `x`, `y` is the card's top left corner; `from`, `to` are seconds.

**Around the map.** `battles`, `heads`, `lines`, `inset`, `panel(t)`, `fonts: { head, note }`, `clear(x, y)` (0 hides a name there; without it names keep clear of the headlines and the panel), `band: false`, `mask: false`. `demo-story.js` uses all of them.

For single marks without a story: `NarrativeMarks.pens(context, { screen }).arrow(NarrativeMarks.road(points), 0.5)`.

## Limits

- Sizes are made for a 1920 by 1080 picture. Tall phone pictures need their own places for the panel and notes.
- You place battle notes yourself; it does not look for free room.
- Load your fonts before the first picture.
- Small lines are about 5 dots tall on a 400-dot-wide phone screen; there is no larger-text setting yet.
- An arrow that should stay through several scenes belongs in one longer scene, because each scene fades on its own.
- It draws marks only. The map under them is yours.

## Try it and test it

`demo.html` plays a made-up story (it needs the `narrative-camera` folder beside it; the module itself does not). `node test/run.js` checks the rules, and `test/browser.html` checks the real dots in a browser.

## For AI agents

Put story facts in the list and nowhere else. Draw every picture with `draw(context, t)`; never add to an earlier one. A wrong place, road or kind fails at once and names the scene and item.

## Credits

All code is ours, cut from the [LFC Foundry](https://github.com/lfcfoundry) map films and the earlier film-marks.
