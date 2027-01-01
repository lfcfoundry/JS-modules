# Draw Film

**Version 0.1.0 · API 0**

**Tested in:** Node 22 and ffmpeg 6.1 on Linux (20 checks), with Chromium drawing a real 5-second map film; not run: Windows, Mac, phones

## What it is and how it works

Turns a web page that can draw any second of a story into a finished video. One file for Node; it runs on a computer, not inside a page.

- It draws the film in parts, several at once, in a real browser.
- After a stop or a restart it goes on with the pictures that are missing.
- Neighboring parts share 12 pictures, which are blended, so joins don't show.
- It looks for sudden jumps, then saves a full-size video and a small copy for phones.
- A changed stretch can be drawn again and laid in, without redrawing the rest.

## Why it exists

Our first long history film was drawn, joined, checked and saved by nine small scripts that were copied and edited for every clip. This is that work, once.

## Use

You need Node 18 or newer, [ffmpeg](https://ffmpeg.org), and [Playwright](https://playwright.dev) with its Chromium (`npm install playwright`, then `npx playwright install chromium`).

The page sets one object:

```js
window.film = {
  seconds: 12, size: [1920, 1080], fps: 60,
  ready: loadEverything(),                       // a promise
  draw(t, { i, first }) { paint(t); return canvas; }   // or a promise of a canvas
};
```

Then:

```
node draw-film.js stills --page story.html --out my-film --at 2,7.5
node draw-film.js all    --page story.html --out my-film
node draw-film.js redo   --page story.html --out my-film --at 3.5-5
```

You get `my-film.mp4` and `my-film-phone.mp4`. The pictures stay in `my-film-work`; delete that folder when the film is done.

| Option | Meaning |
|---|---|
| `--root folder` | the folder the page may load files from (the page's own folder if left out) |
| `--fps 60` | pictures per second (the page's own `fps` if left out) |
| `--each 6` | seconds in one part. A part that is too long can run out of memory |
| `--at-once 2` | how many browsers draw at the same time |
| `--wait 90` | seconds before a picture that hangs is given up and the browser replaced |
| `--quality 0.94` | quality of the single pictures, 0 to 1 |
| `--crf 20`, `--phone-mb 8` | quality of the full-size file (lower is better), size to aim for in the phone copy; films over about 6 minutes get larger |
| `--browser path`, `--browser-args "..."` | another Chromium, or extra start options |

The steps also run alone: `draw`, `join`, `check`, `save`. From code: `require('./draw-film.js').film({ page, out })` has the same steps; call `close()` on it at the end.

## Limits

- Saving replaces files of the same name without asking.
- A stopped `redo` starts that stretch over, because the page may have changed. Until it is finished, joining stops and says so.
- `draw(t)` must depend only on `t`. A page that adds to its last picture shows a seam at every join.
- When `first` is true the browser has just started this part: give names and colors that fade in the time they need before handing over the canvas.
- No sound.
- Changing the length, FPS, size or `--each` needs a new name in `--out`; it refuses to mix two films. It remembers `--each` and `--fps` from the first drawing.
- It does not notice that the page changed. Use `redo` for changed stretches, or a new name for a new film.
- Sizes must be even numbers.

## Try it and test it

`demo.html` is a page it can film. `node test/run.js` checks every step with a stand-in for the browser (it needs ffmpeg). `node test/run.js browser` also films the demo in a real one.

## For AI agents

Settle pace and words with `stills` before `all`. Read the `sudden changes` line and look at those pictures. To fix a stretch, change the page and use `redo`.

## Credits

All code is ours. It drives [Playwright](https://playwright.dev) and [ffmpeg](https://ffmpeg.org), which are installed separately.
