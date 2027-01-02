# moving-borders developer changelog

## 0.2.0 · API 0 · 2027-01-02

### Quick
New: { together: true }, front(), calendar(), stripes in paint(), lit in draw(), swap(). Old code draws the same dots.

### Details
Each date gets a signed distance grid; a spot changes hands at Fa / (Fa - Fb), so every stretch arrives on the date. front(plan, who) gives at() and follow() from the same grids, and hands them out as fields and land. draw({ lit, thick, lightOnly }) adds the line as light; painter options glow and core color it. paint({ stripes }) takes color, line, thick, every, slant, strength and border. front.html styles it by hand.

### Deep
Requested by the owner. Node 29 checks. Page checks 16 of 16. Old settings against 0.1.0: 24 views, 0 bytes differ in Firefox 158 and Chromium 156. Speed not measured. Handoff: moving-front-2027.01.01/HANDOFF-moving-front.md

## 0.1.0 · API 0 · 2027-01-01

### Quick
First version, cut from the scene layer and the Python timing helper of our first long history film.

### Details
`plan`, `owners`, `paint`, `painter`; `gatlas-layer.js` plugs the painter into LFC-Gatlas's map engine. New against the film: each new owner advances from its own land (the film measured every change from one owner's land), distances count kilometers instead of degrees, and a zone that is misspelled or does not change hands is refused.

### Deep
Drawing: five moments of the film (6.5, 15, 20.2, 24.2 and 42 s) at 1920 by 1080 on the real 3D land, film layer against this painter in the same Chromium: every dot the same. Timing, against the film's own functions on its own grids (1120 by 600): spreading from a place and along a road, 100% of the changed cells within 0.01; zones one after the other, 98.38% within 0.01 when all land goes to one owner. The rest lies on borders between zones, where the two fill an outline's edge differently. With several new owners in one step the answers differ on purpose (see Details).
