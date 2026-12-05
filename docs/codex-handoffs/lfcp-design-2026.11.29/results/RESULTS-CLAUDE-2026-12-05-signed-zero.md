<!-- Copyright (c) 2026 LFC Foundry. MIT License -->
# Signed-zero checks after the prototype fix (Claude, 2026.12.05)

Requested by the owner. This records checks Claude ran on 2026.12.05, about 9:14 to 9:16 AM Detroit, so that `DESIGN.md` section 1.11.9 has a dated source. Codex did not produce this file.

**What it is:** Node pass/fail checks and exact byte counts for the research prototypes only. There is no timing in this file and no change under `modules/`.

**Code checked:** PR 1019 head `07dcc4c2cc80a6566a03ca8a2f3ce476fb6ac173` (the fixed `scripts/proto8.cjs` and `scripts/task-f-probes.cjs`), against `scripts/proto8.cjs` from main at `eab67b644c9cc97cb1a8e8ea13a8ccd9fe8fd707` (before the fix). Inputs are the handoff data slices from `data/fetch.sh`.

## Commands

```sh
node scripts/task-f-probes.cjs
node --max-old-space-size=8000 --stack-size=65500 scripts/proto8.cjs ecom
node --max-old-space-size=8000 --stack-size=65500 scripts/proto8.cjs sec_num
```

The two proto8 commands were run once with the fixed proto8 and once with the earlier proto8.

## Output lines, exactly as printed

Probes (fixed prototype), the signed-zero lines and the summary:

```
PASS F1 signed-zero link round trip: key(-0)!==key(0) true; link exceptions 4; wrong signed-zero rows 0/8
PASS F1 NaN/null convention: NaN/null keys match; link exceptions 0; decoded [null,null] under the documented NaN-as-null convention
All 8 probe assertions passed (including the F1 signed-zero regression).
```

The other probe lines (F1 numeric-looking text, F2 twice, F3, F4, F6) also printed PASS.

proto8, fixed:

```
ecom total 332034 linked 5 pair links 1 pair candidates fully checked 46 round-trip bad columns 0
sec_num total 1256610 linked 4 pair links 2 pair candidates fully checked 110 round-trip bad columns 0
```

proto8, earlier (main `eab67b6`):

```
ecom total 332034 linked 5 pair links 1 round-trip bad columns 0
sec_num total 1256610 linked 4 pair links 2 round-trip bad columns 0
```

## What this shows and what it does not

- The fixed prototype keeps -0 apart from +0 in link keys and reads every signed-zero row back with the right sign.
- e-commerce (332,034 bytes) and SEC num (1,256,610 bytes) are the same size before and after the fix, and every column reads back exactly in both.
- It does not cover the shipped lfc-pack fix (1.7.0, PR 1021), other slices, or any speed or memory measure.
