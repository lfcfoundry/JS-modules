# Plugging a candidate LFCP build into the browser harness

Owner: the "Rewrite LFCP from scratch" thread. Harness files: this folder (`build/harness/`).

## What a candidate provides
One plain script file (no modules, no imports) that sets:

```js
globalThis.LFCP_CODEC = {
  name: 'lfcp2-proto', version: '0.0.1',
  init: async () => {},                       // compile wasm etc.
  write: async (cols, rows) => Uint8Array,    // cols: { name: Float64Array (NaN = null) | Array<string|null> }
  open: (bytes) => any,                       // read the index only (what "open a file" costs)
  readOne: async (bytes, name) => any,        // open + decode one column
  readAll: async (bytes) => any,              // open + decode every column
  flat: (readAllResult) => ({ name: array })  // optional: turn readAll's result into plain columns for the round-trip check
};
```

If the build needs a library (zstd, memory-compression, lfc-pack), concatenate it in front of the adapter into one file, as `build-lfcp1.sh` does.

## What the harness does
- `cells.html` loads the held-out slices (`*.cols`: SEC num and pre 200,000 rows, e-commerce 100,000, SBA 25,000 x 116), writes each one, and **refuses to time anything unless every column reads back equal** (numbers by value, NaN = null; text exactly).
- Cells: `save_SET`, `open_SET`, `one_SET` (fixed rule: the first number column after the first quarter of number columns), `all_SET`.
- Timing goes through the shared fast gate (`project-rules/tools/fast-gate`): both orders in one browser launch, 3 test browsers one at a time, A/A arm for noise. Sizes come from `sizes.cjs` (exact byte counts; no Node speed figures).

## Run
```sh
eval "$(safe-run browsers | grep '=')"; export CHROMIUM FIREFOX PPTR=/tmp/pp/node_modules
G=/mnt/project-files/project-rules/tools/fast-gate
safe-run start NAME --mem 6 --min 20 -- sh $G/gate.sh $PWD lfcp1.js candidate.js cells.html "$KEYS" 1 $PWD/NAME.out
safe-run wait NAME 20      # run_in_background
python3 $G/sum.py NAME.out
```
`cells.html?sets=ecom` limits the data sets while iterating.
