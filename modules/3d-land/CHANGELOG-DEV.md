# 3d-land developer changelog

## 0.2.0 · API 0 · 2027-01-02

### Quick
New: lift(id, settings), shine(image, { box }), and spot(x, y, id). Nothing lifted and no light: the same dots as 0.1.1.

### Details
lift takes shape, height, move, grow, color, tint, gap, shade, sides and edge. shine adds a picture on black after sun, shade and night, before haze.

### Deep
Requested by the owner. Node 8 checks. Against 0.1.1: 18 views in Chromium 156, 2 in Firefox 158, 0 bytes differ.

## 0.1.1 · API 0 · 2027-01-01

### Quick
Moonlight now looks like night.

### Details
The land shader divides each light's color by its own middle tone, so a dim blue light came out as bright as day, and water got no light at all. Moonlight now also darkens, grays and blues the finished picture, water and far haze included. The other three lights draw the same dots as 0.1.0.

## 0.1.0 · API 0 · 2027-01-01

### Quick
First version: the 3D land of the map films, as one file that needs no map engine.

### Details
Camera and land renderer copied from the film's `tilt-view.js` (same shaders; one added switch, `ends`). New wrapper: `create`, `picture`, `heights`, `draw`, `spot`, `meters`, `free`, four lights and the mountain-height rule from the map's land layer.

### Deep
Checked against the film's own 3D land at 1920 by 1080, ungoogled Chromium 156, same flat picture, same raw height file and same camera numbers: moments 18, 30, 32, 36 and 43 s of the first three scenes 100.000% (no dot differs by more than 1 of 255). The film's camera height and mountain height were passed in (`base`, `tall`); left out, the module picks its own camera height, so a picture then sits slightly higher or lower than the film's.
