# crow-flies developer changelog

## 0.1.0 · API 0 · 2027-01-02

### Quick
First version: `miles`, `km`, `meters`, `text`.

### Details
WGS 84, Vincenty inverse, 1e-12 stop. When it does not settle: shortest trip by way of a point a quarter turn away, 48 directions, then narrowed.

### Deep
Requested by the owner. Against GeographicLib 2.3.0: 100,000 pairs in the lower 48, worst 0.04 mm; 100,000 over the whole Earth, 0.08 mm; 50,000 within half a mile, 0.006 mm; 3,000 nearly opposite, 0.08 mm; exactly opposite, along the equator and pole to pole, 800 pairs, 0.08 mm. Speed not measured.
