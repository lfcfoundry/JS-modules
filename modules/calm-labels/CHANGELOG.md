# calm-labels changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.6.0 · API 0 · 2027-01-02
- New: a map that draws its own letters can use this module too. It asks which names may show, on which side and in what look; names, looks, rules and changes by hand all work the same. LFC-Gatlas is built this way.
- New: on such a map, names it places by itself (states, counties) can be found, renamed, moved and restyled as well.
- Better: a renamed place is found by its old name too.
- Maps that let the module draw look exactly as before.

## 0.5.1 · API 0 · 2027-01-02
- Fixed: a name you add stays on the map. Before, it could disappear as soon as you finished, when a bigger place was near.
- New: the size of names can follow a number, such as people or income.
- Better: finding a place shows its state, takes "Plymouth, MI", forgives accents, hyphens and Saint or St., and goes close enough to see the name.
- Faster with many names: the demo now holds 31,017 places of the lower 48 states.

## 0.5.0 · API 0 · 2027-01-02
- Better: on a map, far fewer names come and go while you zoom, and the same view always shows the same names.
- New: choose the typeface, size, weight, colors, outline, capitals, spacing, shadow, a filled box and a second line for all names, one kind, a rule or a single name.
- New: change any name by hand: its words, its look, its place, always or never shown. Add your own, step back and forward, save it all in a small file. The ready-made panel `calm-labels-editor.js` does it by mouse or finger.

## 0.4.0 · API 0 · 2026-12-25
- New: `CalmLabels.film` keeps names and their lines calm in a film whose camera flies or tilts.
- New: `CalmLabels.along` writes names that bend along roads and stay put while you zoom.
- Fixed: names no longer shake by half a dot when a zoom starts or stops.
- New: `boxes()` tells other drawings which room the names take.

## 0.3.1 · API 0 · 2026-12-25
- New: tell `place` which area lies where, and lines go around other named areas instead of over them; a name that fits sits inside its own area. Nothing changes if you do not ask.

## 0.3.0 · API 0 · 2026-12-25
- New: rules for names. Leave some out, or change their color, size, weight, capitals or slant.
- New: names for whole areas, written only when they fit; a tall area moves its name a line to make room.
- New: names can cross each other softly, wait for their dot, or always stay in the picture.
- Calmer: while a map moves too fast to read, only the most important names come in.

## 0.2.0 · API 0 · 2026-12-25
- New: `CalmLabels.place` puts names beside a map with a line to each place, for pictures and movies. Lines keep off other names and each other.
- New: a setting for when there is no room: bend the line, move the name, leave a gap, or hide the less important name.

## 0.1.3 · API 0 · 2026-12-25
- Fixed: zooming the demo with two fingers did nothing. It works now.
- The guide shows how to use the names on an LFC-Gatlas map. The module itself is unchanged.

## 0.1.2 · API 0 · 2026-12-24
- The demo moves evenly now: its map is drawn by [LFC-Gatlas](https://github.com/lfcfoundry/LFC-Gatlas), and the names sit in the same picture.
- The module works as before; its example now moves the map by the browser's own frame time.

## 0.1.1 · API 0 · 2026-12-24
- Faster: choosing many new names at once takes about half as long at worst in Chromium.
- The demo now draws the nation and its states, and starts with a loading screen.

## 0.1.0 · API 0 · 2026-12-24
- New: writes names beside dots on a map or chart and keeps them calm while everything moves.
- Names write themselves in from left to right and leave before they bump into each other.
