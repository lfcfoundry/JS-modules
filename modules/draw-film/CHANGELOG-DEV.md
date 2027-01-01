# draw-film developer changelog

## 0.1.0 · API 0 · 2027-01-01

### Quick
First version, from the nine helper scripts of our first long history film.

### Details
`film({...})` with `draw`, `stills`, `redo`, `join`, `check`, `save`, `all`, `close`; `parts`, `weight`, `stretches`, `jumps`, `rate`. Joins share 12 pictures with the film's own soft blend. Needs no Python. Pictures are written beside their final name and renamed, so a stop never leaves half a picture. A lost graphics context is treated as a failure, because it draws black without an error.

### Deep
ffmpeg's `blend` filter: `st()` and `ld()` are shared between its threads and gave wrong colors, so the weight is written out in full; its `N` starts at 1 for the first picture. Both are covered by checks.
