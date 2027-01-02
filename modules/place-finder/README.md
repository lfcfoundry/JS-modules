# Place Finder

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Finds the places in a table or in plain text, picks the number worth showing, and says in plain words what it guessed.

- US states, counties, ZIP codes, 32,108 cities and towns, addresses that end in a city or ZIP, and latitude and longitude.
- It offers every way it found, best first, so a person can pick another.
- When it is not sure, it says so.

## Why it exists

Most tables name their places in their own way. Matching them by hand is the step where people who are not map experts give up.

## Use

```js
const get = f => fetch('data/' + f).then(r => r.json());
const lists = await get('us-lists.json'); lists.cities = await get('us-cities.json');
const finder = await PlaceFinder.make(lists);
const r = await finder.table(csvText, { title: 'visits.csv' });
r.says;            // what it guessed, in one or two sentences
r.ways;            // [{ label, matched, kind }], best first; r.use(1) picks the second
r.values();        // one value for each county or state; r.points() gives dots
finder.words(text);   // the places named in a letter or a report
```
Load `geo-join.js` and `own-data.js` first. Add `lists.outlines` from `us-outlines.json` to know what lies inside the United States.

## How it compares

We know of no small page library that does this whole step. Address services such as the [Census Geocoder](https://geocoding.geo.census.gov/) find exact street addresses, but every address has to be sent to them. This sends nothing. Speed: not measured.

## Limits

- The United States only.
- A street address lands on its city or ZIP, not on the house.
- A column of last names can look like cities. It then says "Not sure".
- On 26 tables it had never seen, with the right answers written down first, the first guess was right on 24.

## Prior art and credits

- Place lists: US Census Bureau, 2024 Gazetteer files and county files (public domain).
- `geo-join.js` and `own-data.js` come from the LFC-Gatlas map (MIT).

## For AI agents

`PlaceFinder` is the browser global; `require` works too. It needs: geo-join.js, own-data.js and the place lists in data/, all in this folder. Everything runs in the page or in a worker, and nothing is sent anywhere. Run `node modules/place-finder/test/run.js`.
