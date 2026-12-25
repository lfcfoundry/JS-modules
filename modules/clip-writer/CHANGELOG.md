# clip-writer changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.5.1 · API 1 · 2026-12-25
- Fixed: sizes read correctly, a refused try keeps the earlier good video, and big targets finish sooner.

## 1.5.0 · API 1 · 2026-12-25
- New: ask for a file size and the video is made to fit it. MP4 or WebM as the browser offers.

## 1.4.1 · API 1 · 2026-12-24
- MP4 files made with Firefox now open at the right size with pictures in order; 30 FPS clips keep their full length.

## 1.4.0 · API 1 · 2026-11-22
- Blob output builds WebM from parts without one big copy.

## 1.3.0 · API 1 · 2026-10-30
- New saving options: fastStart (MP4 index first), sidx (seek index for fragmented MP4) and output 'blob'. All off by default; existing files are unchanged.

## 1.2.0 · API 1 · 2026-10-30
- New: one sound track (Opus or AAC) in MP4 and fragmented MP4, with addAudio; fragmented pieces can be streamed into a MediaSource. Output without sound is unchanged.

## 1.1.0 · API 1 · 2026-10-30
- New: fragmented MP4 output (writeFmp4, writeFmp4Segments, format 'fmp4' with live onSegment) for streaming and MediaSource. Normal MP4 and WebM files are unchanged.

## 1.0.1 · API 1 · 2026-10-27
- Frame times that are not real numbers (infinite, NaN, negative, or too long for MP4) are refused with a clear error instead of producing broken video timing.

## 1.0.0 · API 1 · 2026-10-25
- New module: pictures into a short MP4 or WebM video, cut from Netflow Map.
