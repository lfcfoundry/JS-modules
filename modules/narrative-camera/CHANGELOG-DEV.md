# narrative-camera developer changelog

## 0.2.0 · API 0 · 2027-01-02

### Quick
New: members(list, looks) and spring(x). Nothing else changed.

### Details
members(...).at(t) gives the settings for 3D Land's lift, and .names gives items for Narrative Marks. It only does timing and draws nothing.

### Deep
Requested by the owner. Node 21 checks. Page use checked in the pop-outs sample in Firefox 158 and Chromium 156.

## 0.1.0 · API 0 · 2027-01-01

### Quick
First version, cut from the clip scripts of our first long history film.

### Details
`create`, `clock`, `track`, `changes`, `show`, `ease`, `glide`, `part`. Creep follows the film exactly up to 18 s of holding, then levels off at 3 x push. Longitude is unwrapped stop to stop.

### Deep
Checked against the film's own untouched script on a stand-in map: 145 moments over 144 s; 127 dot for dot the same, worst 99.79% (Chromium 156) and 99.81% (Firefox 158); camera the same at all 1,401 positions. The differences are single edge dots, and swords fading out, where the film added 0.01 to their size.
