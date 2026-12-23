// Copyright (c) 2026 LFC Foundry. MIT License.
// Numbers of quickOpen files (format 3, column feature 23): one page packed exactly as fixPage() in src/v2/core.js packs it (that
// function has the layout), plus the page facts of the numbers, in one pass over blocks of 128 rows. Built by build-fix.sh; paste
// its base64 into src/v2/core.js FIX_WASM.
#include <wasm_simd128.h>
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64;
#define X __attribute__((visibility("default")))
extern u8 __heap_base;
X u32 heap(void) { return ((u32)&__heap_base + 15) & ~15u; }
X int ensure(u32 need) { u32 have = __builtin_wasm_memory_size(0) << 16; if (need <= have) return 1; return __builtin_wasm_memory_grow(0, (need - have + 65535) >> 16) != (u32)-1; }
#define B 128
static const double P10[10] = { 1, 10, 100, 1000, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9 };
static const double LIM = 4503599627370495.0;
// a pair of values as whole numbers at scale m; bad: lanes the scale cannot hold (an empty row is never bad)
static inline v128_t whole(v128_t x, v128_t m, int one, v128_t *bad) {
  v128_t v = one ? wasm_f64x2_floor(wasm_f64x2_add(x, wasm_f64x2_splat(0.5))) : wasm_f64x2_floor(wasm_f64x2_add(wasm_f64x2_mul(x, m), wasm_f64x2_splat(0.5)));
  v128_t back = one ? v : wasm_f64x2_div(v, m), no = wasm_f64x2_ne(x, x);
  v128_t ok = wasm_v128_and(wasm_f64x2_eq(back, x), wasm_f64x2_le(wasm_f64x2_abs(v), wasm_f64x2_splat(LIM)));
  ok = wasm_v128_andnot(ok, wasm_i64x2_eq(x, wasm_i64x2_const(0x8000000000000000ull, 0x8000000000000000ull)));   // minus zero
  *bad = wasm_v128_not(wasm_v128_or(ok, no)); return v;
}
static int odd1(double x, double m) { v128_t b; whole(wasm_f64x2_splat(x), wasm_f64x2_splat(m), m == 1, &b); return wasm_v128_any_true(b); }
static inline u64 bits(double x) { u64 v; __builtin_memcpy(&v, &x, 8); return v; }
static inline int same(double a, double b) { return bits(a) == bits(b); }
static inline void st64(u8 *p, u64 v) { __builtin_memcpy(p, &v, 8); }
static inline void st32(u8 *p, u32 v) { __builtin_memcpy(p, &v, 4); }
static u8 *codes(u8 *q, const double *y, u32 k, double lo, u32 c) {   // k codes of c bits, lowest bit first
  u64 a = 0; u32 s = 0, i; v128_t L = wasm_f64x2_splat(lo);
  if (c <= 32) {
    u32 top = c == 32 ? 0xffffffffu : (1u << c) - 1; v128_t T = wasm_i32x4_splat((int)top);
    for (i = 0; i < k; i += 4) {
      v128_t v0 = wasm_v128_load(y + i), v1 = wasm_v128_load(y + i + 2);
      v128_t w = wasm_i64x2_shuffle(wasm_u32x4_trunc_sat_f64x2_zero(wasm_f64x2_sub(v0, L)), wasm_u32x4_trunc_sat_f64x2_zero(wasm_f64x2_sub(v1, L)), 0, 2);
      v128_t no = wasm_i32x4_shuffle(wasm_f64x2_ne(v0, v0), wasm_f64x2_ne(v1, v1), 0, 2, 4, 6);
      w = wasm_v128_or(w, wasm_v128_and(no, T));
      if (c <= 16 && i + 4 <= k) {   // two codes, then four, side by side
        w = wasm_v128_or(wasm_v128_and(w, wasm_i64x2_const(0xffffffff, 0xffffffff)), wasm_u64x2_shr(w, 32 - c));
        u64 g0 = wasm_u64x2_extract_lane(w, 0), g1 = wasm_u64x2_extract_lane(w, 1);
        a |= g0 << s; s += 2 * c; if (s >= 32) { st32(q, (u32)a); q += 4; a >>= 32; s -= 32; }
        a |= g1 << s; s += 2 * c; if (s >= 32) { st32(q, (u32)a); q += 4; a >>= 32; s -= 32; }
      } else {
        u32 t[4]; wasm_v128_store(t, w); u32 e = k - i < 4 ? k - i : 4;
        for (u32 j = 0; j < e; j++) { a |= (u64)t[j] << s; s += c; if (s >= 32) { st32(q, (u32)a); q += 4; a >>= 32; s -= 32; } }
      }
    }
  } else {
    u64 top = (1ull << c) - 1;
    for (i = 0; i < k; i++) { double v = y[i]; u64 g = v != v ? top : (u64)(v - lo); a |= g << s; s += c; while (s >= 8) { *q++ = (u8)a; a >>= 8; s -= 8; } }
  }
  while (s > 0) { *q++ = (u8)a; a >>= 8; s = s > 8 ? s - 8 : 0; }
  return q;
}
// n doubles at f (room for one more after them); the page goes to o, the rows of odd values to xr. st: empty rows, smallest, largest
// and sum as whole numbers at the scale, scale, odd values, rising or level all through, falling or level, first and last value.
// Answers the page's length, 0 when the layout does not fit.
X u32 fix(double *f, u32 n, u8 *o, u32 *xr, double *st) {
  u32 nb = (n + B - 1) / B, H = 8 + nb * 13, e, b, i, xk = 0, pn; double y[B + 2], mn, mx, m; v128_t sum; u8 *q; int odd = 0, asc, desc; double prev, first;
  f[n] = f[n - 1];
  double *los = (double *)(o + 8); u8 *ats = o + 8 + nb * 8, *ws = o + 8 + nb * 12;
  for (e = 0;; e++) {
    if (e == 10) {   // a few odd values: the scale that costs least, priced on every 7th row, those values kept apart
      double bs = __builtin_inf(), c; u32 be = 0, step = n > 8192 ? 7 : 1, seen = (n + step - 1) / step, k;
      for (e = 0; e < 10; e++) { k = 0; double w = (double)seen * e * 3.33; for (i = 0; i < n; i += step) if (f[i] == f[i] && odd1(f[i], P10[e])) { k++; if ((double)k * 96 + w >= bs) break; } c = (double)k * 96 + w; if (c < bs) { bs = c; be = e; } }
      e = be; odd = 1;
    }
    m = P10[e]; v128_t mm = wasm_f64x2_splat(m); mn = __builtin_inf(); mx = -mn; pn = 0; q = o + H; sum = wasm_f64x2_splat(0); asc = desc = 1; prev = first = __builtin_nan("");
    for (b = 0; b < nb; b++) {
      u32 a = b * B, k = n - a < B ? n - a : B, od = 0; const double *g = f + a; v128_t lo = wasm_f64x2_splat(__builtin_inf()), hi = wasm_f64x2_splat(-__builtin_inf()), bad = wasm_i64x2_splat(0), bd, nn = wasm_i64x2_splat(0), v, no;
      if (k == B && same(g[0], g[1]) && same(g[0], g[B - 1])) {   // a block of one value, or all empty
        v128_t g0 = wasm_i64x2_splat(bits(g[0])), df = wasm_i64x2_splat(0); for (i = 0; i < B && !wasm_v128_any_true(df); i += 16) for (u32 j = 0; j < 16; j += 2) df = wasm_v128_or(df, wasm_v128_xor(g0, wasm_v128_load(g + i + j)));
        if (!wasm_v128_any_true(df)) {
          v = whole(wasm_v128_load(g), mm, e == 0, &bd);
          if (!wasm_v128_any_true(bd)) {
            st32(ats + b * 4, (u32)(q - o - H)); if (g[0] != g[0]) { pn += B; ws[b] = 128; st64((u8 *)&los[b], 0); continue; }
            double z = wasm_f64x2_extract_lane(v, 0); los[b] = z; ws[b] = 0; sum = wasm_f64x2_add(sum, wasm_f64x2_make(z * B, 0)); if (z < mn) mn = z; if (z > mx) mx = z;
            if (z < prev) asc = 0; if (z > prev) desc = 0; if (first != first) first = z; prev = z; continue;
          }
          if (!odd) break;
        }
      }
      for (i = 0; i < k; i += 2) {
        v = whole(wasm_v128_load(g + i), mm, e == 0, &bd); bad = wasm_v128_or(bad, bd);
        if (odd) v = wasm_v128_or(v, bd);   // all bits set: not a number
        no = wasm_f64x2_ne(v, v); nn = wasm_i64x2_add(nn, no);
        lo = wasm_f64x2_pmin(lo, v); hi = wasm_f64x2_pmax(hi, v); sum = wasm_f64x2_add(sum, wasm_v128_andnot(v, no));
        wasm_v128_store(y + i, v);
      }
      if (wasm_v128_any_true(bad)) {
        if (!odd) break;
        od = 64; for (i = 0; i < k; i++) if (g[i] == g[i] && y[i] != y[i]) { if (xk >= 65535) return 0; xr[xk++] = a + i; }
      }
      double l = wasm_f64x2_extract_lane(lo, 0), l1 = wasm_f64x2_extract_lane(lo, 1), h = wasm_f64x2_extract_lane(hi, 0), h1 = wasm_f64x2_extract_lane(hi, 1); if (l1 < l) l = l1; if (h1 > h) h = h1;
      u32 nul = (u32)-(int)(wasm_i64x2_extract_lane(nn, 0) + wasm_i64x2_extract_lane(nn, 1));
      if (k & 1) { if (y[k] != y[k]) nul--; else sum = wasm_f64x2_sub(sum, wasm_f64x2_make(y[k], 0)); }
      pn += nul; st32(ats + b * 4, (u32)(q - o - H));
      if (h < l) { ws[b] = (u8)(128 | od); st64((u8 *)&los[b], 0); continue; }
      if (l < mn) mn = l; if (h > mx) mx = h;
      if ((asc || desc) && !odd) for (i = 0; i < k; i++) { double z = y[i]; if (z != z) continue; if (z < prev) asc = 0; if (z > prev) desc = 0; if (first != first) first = z; prev = z; }
      u64 r = (u64)(h - l + (nul ? 1.0 : 0.0)); u32 c = r ? 64 - (u32)__builtin_clzll(r) : 0;
      los[b] = l; ws[b] = (u8)(c | (nul ? 128 : 0) | od);
      if (c) q = codes(q, y, k, l, c);
    }
    if (b == nb) break;
  }
  if (xk * 12 >= n * 6 && xk) return 0;
  u32 t = (u32)(q - o); if (t + 8 + xk * 12 >= n * 8 + 64) return 0;
  st64(q, 0); q += 8;
  for (i = 0; i < xk; i++) st32(q + i * 4, xr[i]); q += xk * 4;
  for (i = 0; i < xk; i++) { u64 v; __builtin_memcpy(&v, f + xr[i], 8); st64(q + i * 8, v); } q += xk * 8;
  o[0] = (u8)e; o[1] = 7; o[2] = (u8)xk; o[3] = (u8)(xk >> 8); st32(o + 4, nb);
  st[0] = pn; st[1] = mn; st[2] = mx; st[3] = wasm_f64x2_extract_lane(sum, 0) + wasm_f64x2_extract_lane(sum, 1); st[4] = e; st[5] = xk; st[6] = asc; st[7] = desc; st[8] = first; st[9] = prev;
  return (u32)(q - o);
}
