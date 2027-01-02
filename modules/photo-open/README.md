# Photo Open

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Finds where and when a photo or video was taken, from the notes the camera left in the file.

- JPEG, HEIC, AVIF, PNG, WebP, TIFF, most camera raw files, MP4 and MOV. Map pictures (GeoTIFF) give the area they cover.
- It reads only the parts of the file it needs.
- It hands back the place and the time and nothing else: no camera name, no serial number.

## Why it exists

A folder of trip or field photos is already a map. This gets the map out without sending a photo anywhere.

## Use

```js
const p = await PhotoOpen.open(file);      // { kind, lat, lon, when, box, note }
if (p.lat != null) pin(p.lat, p.lon, p.when);
else say(p.note);                          // why there is no place
```

## How it compares

| | Place and time | Camera settings | Videos | License |
|---|---|---|---|---|
| photo-open | yes | no, on purpose | MP4, MOV | MIT |
| [exifr](https://mutiny.cz/exifr/) | yes | yes | no | MIT |

Use exifr when you want everything the camera wrote. Speed: not measured.

## Limits

- Many apps and websites remove the place when they save or send a photo. Then there is nothing to find, and `note` says so.
- The time is the camera's own clock, without a time zone.

## Prior art and credits

- Written from the public Exif, TIFF, ISO media and GeoTIFF descriptions.

## For AI agents

`PhotoOpen` is the browser global; `require` works too. It needs: none. Everything runs in the page or in a worker, and nothing is sent anywhere. Run `node modules/photo-open/test/run.js`.
