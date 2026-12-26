# story-glide

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (12 checks in Node, 23 in each browser); not run: phones

## What it is and how it works

Tells a story with data: the same dots glide from one view to the next (map, timeline, boxes, network) inside a timed tour with Back, Pause and Forward. One file, no dependencies.

- Every item is one dot for the whole story, so a reader can follow a place from the map to the timeline and back.
- The page returns the positions for each view; the module moves the dots, draws them (WebGL2, or a plain canvas where that is missing), writes the labels in, and runs the tour.
- A start screen comes first, one tap starts it, every scene is timed, and the buttons never move or change places.

## Why it exists

Charts that jump from one picture to the next lose the reader, and labels that pop in and out distract. This grew out of a story about 3,143 US counties whose first readers said "I have no idea what it is talking about"; what fixed it is built in here.

**Where it helps**

- Explaining a pattern in public data to people who don't read charts for a living.
- Any set of 2 to about 20,000 items that can be shown in more than one way.
- Phone and laptop pages: it lays itself out again for tall, wide and very short screens.

**Not for:** pointing at the parts of an app (use [spotlight-tour](../spotlight-tour/README.md)), or charts a reader explores freely with no story.

## Try it and test it

**Try it:** `demo.html`, "When did your country get online?" (209 countries and territories, World Bank data). A bigger one: [the county story](https://lfcfoundry.github.io/JS-modules/testers/county-story.html).
**Test it:** `node modules/story-glide/test/run.js` (12 checks on the mover and the layouts), and open `test/browser.html` in a browser (23 checks on the tour, buttons, keys, taps and drawing).

## Use

```html
<div id="app" style="position:fixed;inset:0"></div>
<script src="story-glide.js"></script>
<script>
var rows = [{ name: 'Oslo', x: 0.1, y: 0.2, year: 0 }, { name: 'Lima', x: 0.7, y: 0.6, year: 1 } /* .. */];
StoryGlide.create({
  root: '#app', count: rows.length, home: 'map',
  hello: { title: 'When did each city open its subway?', lines: ['Each dot is a city.'], note: 'Plays by itself in 20 seconds.' },
  layout: function (box) {                    // called again whenever the screen changes size
    return {
      map: { x: rows.map(function (r) { return box.left + r.x * box.inner; }), y: rows.map(function (r) { return box.top + r.y * (box.bottom - box.top); }), r: rows.map(function () { return 5; }) },
      years: StoryGlide.stacks(rows.map(function (r) { return r.year; }), 2, { left: box.left, width: box.inner, base: box.bottom - 30, height: 300, max: 20 })
    };
  },
  scenes: [
    { title: 'Each dot is a city', text: '{warm|Orange} has a subway.', view: 'map', ms: 8000, color: function (i) { return rows[i].year ? 'warm' : 'cold'; } },
    { title: 'Most opened late', text: 'Each dot drops into its decade.', view: 'years', ms: 8000 }
  ],
  pick: function (i) { return { title: rows[i].name, text: 'Tap another dot.' }; }
});
</script>
```

Give the page `html{overscroll-behavior:none}`, or a swipe to the right can leave the page in some browsers.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `root`, `count`, `scenes`, `layout` | needed | Where it goes, how many dots, the scenes, and the function that returns the views. |
| `layout(box)` | needed | Gets `width`, `height`, `top` and `bottom` (the free space between the words and the buttons), `left`, `inner` (the width inside the margins) and `side` (true on wide, short screens). Returns `{ name: view }`. A view has `x`, `y`, `r` (one number per dot), and may have `a` (0 hides a dot), `labels` and `home: true` (its dots sit where they do on the map). |
| `home` | none | The familiar view. Scenes with `home: true` go through it, so two unlike views never blend into a cloud of debris. |
| `hello` | title and a Start button | The start screen: `title`, `lines`, `start`, `skip` (a second button that goes to the last scene), `note`. `false` starts at once. |
| `about` | none | `title` and `lines` for the "i" button: sources and what is missing. |
| `follow` | none | `[{ item, name, place }]`: dots that keep a ring and a name in every scene. `place(view, x, y, r, width, k)` may return `[x, y]` for the name, or `false` for no name. |
| `links` | none | Pairs of dots, `[[from, to], ..]`. Shown in scenes with `links: true`; they grow out of `from`. |
| `pick(i)` | none | What a tapped dot says: `{ title, text }` or a page element. |
| `look`, `palette` | follows the device | `'night'` or `'paper'`, and your own colors: `bg`, `ink`, `dim`, `warm`, `cold`, `line`, `button`, `dot`, and any name you add. |
| `words` | English | `back`, `pause`, `play`, `forward`, `replay`, `close`, `about`, `start`, `part`. |
| `outline(ctx, g)`, `frame(g)`, `over(ctx, g)` | none | Draw the map's outline once; change `g.r`, `g.a`, `g.color` before each picture; draw on top of it. |
| `state` | none | Your own numbers, moved with `g.ease(name, to, ms, delay, even)` and read in `frame` and `over`. |
| `order`, `glow(i)`, `label`, `still`, `keys`, `webgl`, `nonce`, `onScene(k, g)`, `onEnd(g)`, `clock` | | Drawing order; a soft glow on dark (the `warm` dots by default); the picture's description; force or forbid the no-motion version; `false` turns arrow keys and the space bar off; `false` draws without WebGL; for a page with a strict style policy; callbacks; `'hand'` lets a test call `g.step(ms)` itself. |

**A scene:** `title`, `text`, `view`, `ms`, `move`, `home`, `color(i)` (`"#rrggbb"` or a palette name), `links`, `outline`, `enter(g)`. `move` is `{ ms, group, gap, carry, delay }`: `group` gives each dot a group number, `carry: true` gathers each group, moves it as a block and opens it again, and `gap` starts the groups one after another (only when their order means something, such as years).

**Words** are plain text and never read as HTML. `{warm|these words}` makes them bold in a palette color, `{https://example.com|this}` makes a link.

**Labels** are `{ text, x, y, size, color, align, bold }`. They are written in from left to right after the dots have landed, and folded away before they leave.

**`create` returns `g`:** `go(k)`, `play()`, `pause()`, `begin()`, `view(name, move)`, `home(then)`, `ease`, `stopEase`, `later(ms, f)`, `paintDots(color, ms)`, `tip(i)`, `resize()`, `info()`, `destroy()`, and `state`, `views`, `palette`, `mover`.

**Parts that work alone:** `StoryGlide.mover(n)` (`set`, `go`, `tick`; use it to move your own drawing), `StoryGlide.painter(canvas)`, `StoryGlide.stacks(column, count, box, order)`, `StoryGlide.boxes(group, groups, box, order)`.

## What it does for the reader

- **Buttons stay put.** Back, Pause and Forward never move, vanish or trade places. The bar above them shows the time left and jumps when tapped. Swipes, arrow keys and the space bar work too.
- **Pause stops everything**, also halfway through a move. Going back or forward while paused shows the new scene and waits there.
- **An interrupted move bends.** A dot that is sent somewhere new keeps its speed and turns, with no jump.
- **Less motion** is respected: with that setting on, dots and words are simply there.
- **It rests.** Paused or finished, it asks the browser for no more pictures.

## Writing a story people can follow

1. Say what is counted, in everyday words, before anything moves.
2. Open with two real examples that are very different, and `follow` them to the end.
3. Put the point in the headline. One change per scene.
4. Go through the `home` view between two views that look nothing alike.

## How it compares

Smaller and smoother than the general tools for this one job, and the only one here with the timed tour built in; they do far more than dots. FPS while every dot moves to a new place over 1.6 seconds, 1200 x 650, middle of 3 moves (Firefox 158 / Chromium 156 / WebKitGTK 2.54.5; higher is better):

<!-- title: With thousands of dots, story-glide keeps 1.7 to 2.1 times the FPS of the next best -->
<!-- chart: libs=rows use=2,3 us=story-glide better=high unit=FPS -->
<!-- chart: libs=rows use=1 us=story-glide unit=KB notes=4 note=Download_size,_gzipped. title=story-glide_is_2_to_40_times_smaller_to_download -->
| Alternative | Gzipped | 3,143 dots | 20,000 dots | Where it wins / loses |
| --- | ---: | ---: | ---: | --- |
| **story-glide 0.1.0** (this module, MIT) | 14.1 KB as shipped | 59 / 60 / 58 | 59 / 40 / 39 | Timed tour, start screen, groups that travel together, resting when paused. Loses: dots only |
| [deck.gl](https://deck.gl/docs/developer-guide/animations-and-transitions) 9.4.3 (MIT) | 567 KB | 57 / 14 / 35 | 24 / 3 / 19 | Wins: maps, 3D, many kinds of layers, and it moves the dots on the graphics chip. Loses: size, no tour |
| [GSAP](https://gsap.com/docs/v3/GSAP/) 3.15.1 (own no-charge license) | 27.7 KB | 31 / 17 / 20 | 5 / 4 / 4 | Wins: animates anything on a page, with timelines. Loses: one page element per dot, no layouts |
| [D3 transitions](https://d3js.org/d3-transition) 7.9.2 (ISC) | 89.9 KB, all of D3 | 37 / 17 / 19 | 5 / 3 / 3 | Wins: every chart type and scale. Loses: one page element per dot, no tour |

GSAP and D3 moved SVG circles, the usual way to use them; drawing on a canvas by hand would be faster. At 100,000 dots story-glide ran at 19 / 13 FPS and deck.gl at 7 / 1 (Firefox / Chromium), so neither is smooth there. These come from one test computer. On a device with a strong graphics chip deck.gl can be much closer, or ahead at very large counts; that was not measured.

Working out where 20,000 dots go takes 0.4 to 0.9 ms per picture in Chromium and Firefox, so WebAssembly would have nothing to win.

## Prior art and credits

- Animation that keeps items recognizable, with slow starts and stops and one change at a time: Jeffrey Heer and George Robertson, ["Animated Transitions in Statistical Data Graphics"](https://doi.org/10.1109/TVCG.2007.70539) (2007).
- Moving neighbors together: Fan Du and others, ["Trajectory Bundling for Animated Transitions"](https://doi.org/10.1145/2702123.2702476) (2015).
- Things that change together are read as one group: Amira Chalbi and others, ["Common Fate for Animated Transitions in Visualization"](https://arxiv.org/abs/1908.00661) (2019).
- Animation on a phone screen: Matthew Brehmer and others, ["A Comparative Evaluation of Animation and Small Multiples for Trend Visualization on Mobile Phones"](https://arxiv.org/abs/1907.03919) (2019).
- All code here is our own. Demo data: World Bank and the International Telecommunication Union (CC BY 4.0), coastlines from Natural Earth (public domain), [Equal Earth](https://doi.org/10.1080/13658816.2018.1504949) map shape by Bojan Savric, Tom Patterson and Bernhard Jenny (2018).

## Limits

- Dots only. Bars, areas and shapes that change into each other are not here; draw them in `over`.
- Names of followed dots do not avoid each other; use `place` when two sit close together.
- The page is responsible for a view's own labels fitting on a small screen.
- The keyboard shortcuts belong to the whole page: use `keys: false` when two stories share one.
- A screen reader hears the headline of each scene, not the positions of the dots.
- Not measured on phones; the frame rates above come from one test computer.

## For AI agents

- Every array in a view has one entry per dot in the same order as your rows. Never reorder rows between views; that breaks the identity of the dots.
- `layout` runs on every size change: keep it free of side effects, and don't hold on to an old view.
- `frame(g)` runs for each picture drawn. Write into `g.r`, `g.a`, `g.color`; don't create new arrays there.
- Use `g.later` and `g.ease`, not `setTimeout`: they stop when the reader pauses, and are dropped when a scene changes (`later`).
- Test with `clock: 'hand'` and `g.step(ms)`; see `test/browser.html`.
