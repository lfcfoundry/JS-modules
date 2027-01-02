# narrative-marks developer changelog

## 0.2.0 · API 0 · 2027-01-02

### Quick
New item kind popout, on: 'id' for any item with a place, share for arrows. Old lists draw the same.

### Details
popout draws a line from the place to its name and stops before the words; keep drops the date after a while. on asks screen([x, y], id) for a lifted place. share: second => 0 to 1 sets an arrow's head; grow then only brings it in.

### Deep
Requested by the owner. Node 18 checks, page checks 8 of 8. Arrow against 0.1.0: 5 pictures, 0 bytes differ in Firefox 158 and Chromium 156.

## 0.1.0 · API 0 · 2027-01-01

### Quick
First version, cut from the clip scripts of our first long history film.

### Details
`story`, `pens`, `road`, `resample`. Alpha multiplies with the context (film-marks set it), so marks fade inside groups. Lists are checked at load; unknown settings are refused.

### Deep
Checked against the film's own untouched script on a stand-in map: 145 moments over 144 s; 127 dot for dot the same, worst 99.79% (Chromium 156) and 99.81% (Firefox 158); camera the same at all 1,401 positions. The differences are single edge dots, and swords fading out, where the film added 0.01 to their size.
