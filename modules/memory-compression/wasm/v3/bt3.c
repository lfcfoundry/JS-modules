/* Copyright (c) 2026 LFC Foundry. MIT License.
   V3 page reader (memory-compression 3.0.0): reads what encodePage() in src/v3.js writes. Every latent stream is bins + 4 interleaved tANS states;
   the step after it (plain, delta, delta 2, decimal scale, dictionary, lookback) runs inside the same loop as the offsets.
   Idea credit: Pcodec format (bins + 4-way interleaved tANS + batches of 256), https://github.com/pcodec/pcodec/blob/main/docs/format.md
   ALP: Afroozeh, Kuffo and Boncz, SIGMOD 2024, https://doi.org/10.1145/3626717 */
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64; typedef long long i64;
#define EXPORT __attribute__((visibility("default")))
#include <wasm_simd128.h>
void *memcpy(void *d, const void *s, unsigned long n) { u8 *o = (u8 *)d; const u8 *q = (const u8 *)s; while (n >= 8) { u64 w; __builtin_memcpy(&w, q, 8); __builtin_memcpy(o, &w, 8); o += 8; q += 8; n -= 8; } while (n--) *o++ = *q++; return d; }
static u32 tt[4096];      /* per state: symbol (12 bits) | bits to read << 12 | next state base << 16 */
 static double lod[4096]; static u64 lou[4096]; static u8 ob[4096]; static u64 om[4096]; static int wt[4096], nx[4096]; static u16 sy[4096];
static const double IF10[23] = { 1e0, 1e-1, 1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10, 1e-11, 1e-12, 1e-13, 1e-14, 1e-15, 1e-16, 1e-17, 1e-18, 1e-19, 1e-20, 1e-21, 1e-22 };
static const double F10[23] = { 1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22 };
typedef struct { const u8 *b; u32 len, p; int bad; } RD;
static u8 *SP, *SE;                       /* scratch: a bump allocator over memory the caller gave */
static void *al(u64 bytes) { u8 *o = SP; u64 k = (bytes + 15) & ~15ull; if (k > (u64)(SE - SP)) return 0; SP += k; return o; }
static u32 r8(RD *r) { if (r->p >= r->len) { r->bad = 1; return 0; } return r->b[r->p++]; }
static double rvd(RD *r) { double x = 0, m = 1; u32 c, k = 0; do { if (r->p >= r->len || k++ > 8) { r->bad = 1; return 0; } c = r->b[r->p++]; x += (double)(c & 127) * m; m *= 128; } while (c & 128); return x; }
static double rzi(RD *r) { double z = rvd(r); u64 q = (u64)z; return (q & 1) ? -(z + 1) / 2 : z / 2; }
static double rf64(RD *r) { double v; if (r->p + 8 > r->len) { r->bad = 1; return 0; } __builtin_memcpy(&v, r->b + r->p, 8); r->p += 8; return v; }
static inline u64 ld(const u8 *s, u64 pos) { u64 w; __builtin_memcpy(&w, s + (pos >> 3), 8); return w >> (pos & 7); }

/* actions of the offsets loop */
enum { A_PLAIN, A_DELTA, A_DELTA2, A_LAT, A_DICT, A_LOOK, A_U32, A_MK };
typedef struct { int act, scale; double base, g, dmin, d1, ff, fe, mb; const double *keys; u32 nkeys; const double *nv; u32 nnv, k; u32 *u; } ACT;

/* one bins stream of n latents (src: its bytes, with 16 readable bytes after len); writes out per the action. 0, or -1 when damaged. */
/* the batch loops of bins(), each its own small function (Firefox and WebKitGTK give a small function better registers); each returns the new bit
   position, or ~0 (past any stream end) when the data is damaged */
#define NOI __attribute__((noinline))
#define OFF (ld(s, pos) & om[kk])
static NOI u64 tansB(const u8 *s, u64 pos, u32 m, u32 *xs, u16 *bi) {
  u32 x0 = xs[0], x1 = xs[1], x2 = xs[2], x3 = xs[3], j;
#define ST(X, I) { u32 e_ = tt[X], nb_ = (e_ >> 12) & 15; bi[I] = (u16)(e_ & 4095); X = (e_ >> 16) + (u32)(ld(s, pos) & ((1u << nb_) - 1)); pos += nb_; }
  for (j = 0; j + 4 <= m; j += 4) {      /* one load for 4 states: at most 4 * 12 bits, and a load gives at least 57 */
    u64 w4 = ld(s, pos); u32 e0 = tt[x0], e1 = tt[x1], e2 = tt[x2], e3 = tt[x3], n0 = (e0 >> 12) & 15, n1 = (e1 >> 12) & 15, n2 = (e2 >> 12) & 15, n3 = (e3 >> 12) & 15;
    bi[j] = (u16)(e0 & 4095); bi[j + 1] = (u16)(e1 & 4095); bi[j + 2] = (u16)(e2 & 4095); bi[j + 3] = (u16)(e3 & 4095);
    { u32 c1 = n0, c2 = n0 + n1, c3 = c2 + n2;
    x0 = (e0 >> 16) + (u32)(w4 & ((1u << n0) - 1)); x1 = (e1 >> 16) + (u32)((w4 >> c1) & ((1u << n1) - 1));
    x2 = (e2 >> 16) + (u32)((w4 >> c2) & ((1u << n2) - 1)); x3 = (e3 >> 16) + (u32)((w4 >> c3) & ((1u << n3) - 1)); pos += c3 + n3; } }
  for (; j < m; j++) { u32 l = j & 3; if (l == 0) ST(x0, j) else if (l == 1) ST(x1, j) else if (l == 2) ST(x2, j) else ST(x3, j) }
#undef ST
  xs[0] = x0; xs[1] = x1; xs[2] = x2; xs[3] = x3; return pos;
}
static NOI u64 tans9B(const u8 *s, u64 pos, u32 m, u32 *xs, u16 *bi, const u32 *tq) {      /* tansB() for context tables: each state names its next table itself */
  u32 x0 = xs[0], x1 = xs[1], x2 = xs[2], x3 = xs[3], j;
#define ST(X, I) { u32 e_ = tq[X], nb_ = (e_ >> 12) & 15; bi[I] = (u16)(e_ & 4095); X = (e_ >> 16) + (u32)(ld(s, pos) & ((1u << nb_) - 1)); pos += nb_; }
  for (j = 0; j + 4 <= m; j += 4) {
    u64 w4 = ld(s, pos); u32 e0 = tq[x0], e1 = tq[x1], e2 = tq[x2], e3 = tq[x3], n0 = (e0 >> 12) & 15, n1 = (e1 >> 12) & 15, n2 = (e2 >> 12) & 15, n3 = (e3 >> 12) & 15;
    bi[j] = (u16)(e0 & 4095); bi[j + 1] = (u16)(e1 & 4095); bi[j + 2] = (u16)(e2 & 4095); bi[j + 3] = (u16)(e3 & 4095);
    { u32 c1 = n0, c2 = n0 + n1, c3 = c2 + n2;
    x0 = (e0 >> 16) + (u32)(w4 & ((1u << n0) - 1)); x1 = (e1 >> 16) + (u32)((w4 >> c1) & ((1u << n1) - 1));
    x2 = (e2 >> 16) + (u32)((w4 >> c2) & ((1u << n2) - 1)); x3 = (e3 >> 16) + (u32)((w4 >> c3) & ((1u << n3) - 1)); pos += c3 + n3; } }
  for (; j < m; j++) { u32 l = j & 3; if (l == 0) ST(x0, j) else if (l == 1) ST(x1, j) else if (l == 2) ST(x2, j) else ST(x3, j) }
#undef ST
  xs[0] = x0; xs[1] = x1; xs[2] = x2; xs[3] = x3; return pos;
}
static NOI u64 aPlain(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, u64 ib, u64 ig, int sc, double ff, double fe) {
  u32 j;
  if (sc == 2) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (double)(long long)(ib + ig * (lou[kk] + OFF)) * ff / fe; pos += w; }
  else if (sc) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (double)(long long)(ib + ig * (lou[kk] + OFF)) * ff * fe; pos += w; }
  else for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (double)(long long)(ib + ig * (lou[kk] + OFF)); pos += w; }
  return pos;
}
static NOI u64 aDelta(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, u64 *ivp, u64 ig, u64 idm, int sc, double ff, double fe) {
  u32 j; u64 iv = *ivp;
  if (sc == 2) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; iv += ig * (lou[kk] + OFF) + idm; o[j + 1] = (double)(long long)iv * ff / fe; pos += w; }
  else if (sc) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; iv += ig * (lou[kk] + OFF) + idm; o[j + 1] = (double)(long long)iv * ff * fe; pos += w; }
  else for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; iv += ig * (lou[kk] + OFF) + idm; o[j + 1] = (double)(long long)iv; pos += w; }
  *ivp = iv; return pos;
}
static NOI u64 aDelta2(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, u64 *ivp, u64 *idvp, u64 ig, u64 idm, int sc, double ff, double fe) {
  u32 j; u64 iv = *ivp, idv = *idvp;
  for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; double t; idv += ig * (lou[kk] + OFF) + idm; iv += idv; t = (double)(long long)iv; o[j + 2] = sc == 2 ? t * ff / fe : sc ? t * ff * fe : t; pos += w; }
  *ivp = iv; *idvp = idv; return pos;
}
static NOI u64 aLat(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o) {
  u32 j; for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = lod[kk] + (double)OFF; pos += w; } return pos;
}
static NOI u64 aMk(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, double mb, int sc, double ff, double fe) {
  u32 j;
  if (sc == 2) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (o[j] * mb + (lod[kk] + (double)OFF)) * ff / fe; pos += w; }
  else if (sc) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (o[j] * mb + (lod[kk] + (double)OFF)) * ff * fe; pos += w; }
  else for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = o[j] * mb + (lod[kk] + (double)OFF); pos += w; }
  return pos;
}
static NOI u64 aDict(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, const double *ks, u64 nk) {
  u32 j; for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; u64 ix = lou[kk] + OFF; pos += w; if (ix >= nk) return ~0ull; o[j] = ks[ix]; } return pos;
}
static NOI u64 aLook(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, u32 b0, const double *nv, u32 *kqp, u32 nn) {
  u32 j, kq = *kqp;
  for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; u64 dd = lou[kk] + OFF; pos += w;
    if (dd > b0 + j) return ~0ull; { double c = o[(long long)j - (long long)dd], q = nv[kq]; o[j] = dd ? c : q; kq += !dd; } }      /* no branch: both loads (nv has one spare slot) */
  if (kq > nn) return ~0ull;
  *kqp = kq; return pos;
}
static NOI u64 aU32(const u8 *s, u64 pos, const u16 *bi, u32 m, u32 *u) {
  u32 j; for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; u64 x = lou[kk] + OFF; pos += w; if (x > 0xFFFFFFFFull) return ~0ull; u[j] = (u32)x; } return pos;
}
static NOI u64 a9Plain(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, int sc, double ff, double fe) {
  u32 j;
  if (sc == 2) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (double)(long long)(lou[kk] + OFF) * ff / fe; pos += w; }
  else if (sc) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (double)(long long)(lou[kk] + OFF) * ff * fe; pos += w; }
  else for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; o[j] = (double)(long long)(lou[kk] + OFF); pos += w; }
  return pos;
}
static NOI u64 a9Delta(const u8 *s, u64 pos, const u16 *bi, u32 m, double *o, u64 *ivp, int sc, double ff, double fe) {
  u32 j; u64 iv = *ivp;
  if (sc == 2) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; iv += lou[kk] + OFF; o[j + 1] = (double)(long long)iv * ff / fe; pos += w; }
  else if (sc) for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; iv += lou[kk] + OFF; o[j + 1] = (double)(long long)iv * ff * fe; pos += w; }
  else for (j = 0; j < m; j++) { u32 kk = bi[j], w = ob[kk]; iv += lou[kk] + OFF; o[j + 1] = (double)(long long)iv; pos += w; }
  *ivp = iv; return pos;
}
#undef OFF
static int bins(const u8 *src, u32 len, u32 n, double *out, ACT *a) {
  RD r = { src, len, 0, 0 }; u32 K, L, T, k; double prev = 0;
  if ((u32)rvd(&r) != n || r.bad) return -1;
  if (!n) return 0;
  K = (u32)rvd(&r); L = r8(&r); if (r.bad || K < 1 || K > 4096 || L < 1 || L > 12) return -1;
  T = 1u << L;
  for (k = 0; k < K; k++) { prev += rvd(&r); lod[k] = prev; lou[k] = (u64)prev; ob[k] = (u8)r8(&r); if (r.bad || ob[k] > 53) return -1; om[k] = (1ull << ob[k]) - 1; prev += 1; }
  if (K > 1) {
    u32 tot = 0, step = (T >> 1) + (T >> 3) + 3, mask = T - 1, q = 0, s, j; int c;
    for (k = 0; k < K; k++) { wt[k] = (int)rvd(&r) + 1; tot += (u32)wt[k]; if (r.bad || tot > T) return -1; }
    if (tot != T) return -1;
    for (s = 0; s < K; s++) for (c = 0; c < wt[s]; c++) { sy[q] = (u16)s; q = (q + step) & mask; }
    for (s = 0; s < K; s++) nx[s] = wt[s];
    for (j = 0; j < T; j++) { u32 sym = sy[j], x = (u32)nx[sym]++, nb = L - (31 - (u32)__builtin_clz(x)); tt[j] = sym | nb << 12 | ((x << nb) - T) << 16; }
  }
  {
    const u8 *s = src + r.p; u64 pos = 0, maxbits = (u64)(len - r.p) * 8; u32 xs[4] = { 0, 0, 0, 0 }, b0, b1; u16 bi[256];
    double ff = a->ff, fe = a->fe; int sc = a->scale;      /* latent math in 64-bit whole numbers: exact, like the doubles, as every value is below 2^53 */
    u64 ig = (u64)(long long)a->g, idm = (u64)(long long)a->dmin, ib = (u64)(long long)a->base, iv = ib, idv = (u64)(long long)a->d1;
    if (K > 1) { u32 k4; for (k4 = 0; k4 < 4; k4++) { xs[k4] = (u32)(ld(s, pos) & (T - 1)); pos += L; } }
    for (b0 = 0; b0 < n; b0 = b1) {
      u32 m = n - b0 < 256 ? n - b0 : 256, j; double *o = out + b0; b1 = b0 + m;
      if (K > 1) pos = tansB(s, pos, m, xs, bi); else for (j = 0; j < m; j++) bi[j] = 0;
      if (pos > maxbits) return -1;
      switch (a->act) {
        case A_PLAIN: pos = aPlain(s, pos, bi, m, o, ib, ig, sc, ff, fe); break;
        case A_DELTA: pos = aDelta(s, pos, bi, m, o, &iv, ig, idm, sc, ff, fe); break;      /* out[0] (= base) is written by the caller; this writes out[1..n] */
        case A_DELTA2: pos = aDelta2(s, pos, bi, m, o, &iv, &idv, ig, idm, sc, ff, fe); break;      /* out[0], out[1] by the caller */
        case A_LAT: pos = aLat(s, pos, bi, m, o); break;
        case A_MK: pos = aMk(s, pos, bi, m, o, a->mb, sc, ff, fe); break;      /* out already holds the multiples; add each remainder in the same pass */
        case A_DICT: pos = aDict(s, pos, bi, m, o, a->keys, a->nkeys); break;
        case A_LOOK: pos = aLook(s, pos, bi, m, o, b0, a->nv, &a->k, a->nnv); break;
        case A_U32: pos = aU32(s, pos, bi, m, a->u + b0); break;
      }
      if (pos > maxbits) return -1;
    }
    a->base = (double)(long long)iv; a->d1 = (double)(long long)idv;
  }
  return 0;
}
static int sub(RD *r, const u8 **p, u32 *l) { double k = rvd(r); if (r->bad || k > (double)(r->len - r->p)) return -1; *p = r->b + r->p; *l = (u32)k; r->p += (u32)k; return 0; }
/* the bytes of a sub stream copied to scratch with 16 zero bytes after (the loops read 8 bytes past a position) */
static const u8 *pad(const u8 *p, u32 l) { u8 *o = (u8 *)al((u64)l + 16); u32 i; if (!o) return 0; __builtin_memcpy(o, p, l); __builtin_memset(o + l, 0, 16); (void)i; return o; }
static int page(const u8 *src, u32 len, u32 n, double *out, int depth);
static int run_latents(const u8 *p, u32 l, u32 n, double *out, int mode, double base, double g, double dmin, double d1, int scale, double ff, double fe) {
  ACT a; const u8 *q = pad(p, l); if (!q) return -1;
  a.base = base; a.g = g; a.dmin = dmin; a.d1 = d1; a.scale = scale; a.ff = ff; a.fe = fe;
  if (!n) return 0;
  if (mode == 0) { a.act = A_PLAIN; return bins(q, l, n, out, &a); }
  if (mode == 1) { out[0] = scale == 2 ? base * ff / fe : scale ? base * ff * fe : base; a.act = A_DELTA; return bins(q, l, n - 1, out, &a); }
  out[0] = scale == 2 ? base * ff / fe : scale ? base * ff * fe : base; if (n < 2) return -1;
  { double v1 = base + d1; out[1] = scale == 2 ? v1 * ff / fe : scale ? v1 * ff * fe : v1; a.base = v1; }
  a.act = A_DELTA2; return bins(q, l, n - 2, out, &a);
}
/* one fastRead block; MODE (steps), BIG (over 32 bits) and SC (0 none, 1 multiply, 2 divide) are constants in each copy, so each copy keeps only the values it needs */
static __attribute__((always_inline)) inline void blk10(const u8 *s, u32 m, u32 w, i64 base, i64 dm, double F, double I, double *o, const u32 MODE, const u32 BIG, const u32 SC) {
  u32 m4 = (m + 3) >> 2, j, wl = BIG ? w - 32 : w; const u8 *sb = BIG ? s + 16 * m4 : s; double tmp[4];
  v128_t bv = wasm_f64x2_splat((double)base), dmv = wasm_f64x2_splat((double)dm), Fv = wasm_f64x2_splat(F), Iv = wasm_f64x2_splat(I), P32 = wasm_f64x2_splat(4294967296.0), SGN = wasm_i32x4_splat((int)0x80000000), H31 = wasm_f64x2_splat(2147483648.0),
    mk = wasm_i32x4_splat(wl == 32 ? -1 : (int)((1u << wl) - 1)), pv = bv;
  for (j = 0; j < m4; j++) {
    u32 bp = j * wl, k = bp >> 5, sh = bp & 31; v128_t v = wasm_u32x4_shr(wasm_v128_load(sb + 16 * k), sh), a, c;
    if (sh + wl > 32) v = wasm_v128_or(v, wasm_i32x4_shl(wasm_v128_load(sb + 16 * k + 16), 32 - sh));
    v = wasm_v128_and(v, mk);
    if (wl < 32) { a = wasm_f64x2_convert_low_i32x4(v); c = wasm_f64x2_convert_low_i32x4(wasm_i32x4_shuffle(v, v, 2, 3, 0, 1)); }
    else { v128_t vs = wasm_v128_xor(v, SGN); a = wasm_f64x2_add(wasm_f64x2_convert_low_i32x4(vs), H31); c = wasm_f64x2_add(wasm_f64x2_convert_low_i32x4(wasm_i32x4_shuffle(vs, vs, 2, 3, 0, 1)), H31); }
    if (BIG) { v128_t lo = wasm_v128_xor(wasm_v128_load(s + 16 * j), SGN);
      a = wasm_f64x2_add(wasm_f64x2_mul(a, P32), wasm_f64x2_add(wasm_f64x2_convert_low_i32x4(lo), H31)); c = wasm_f64x2_add(wasm_f64x2_mul(c, P32), wasm_f64x2_add(wasm_f64x2_convert_low_i32x4(wasm_i32x4_shuffle(lo, lo, 2, 3, 0, 1)), H31)); }
    if (MODE) {
      a = wasm_f64x2_add(a, dmv); c = wasm_f64x2_add(c, dmv);
      a = wasm_f64x2_add(a, wasm_i64x2_shuffle(wasm_f64x2_splat(0), a, 0, 2)); c = wasm_f64x2_add(c, wasm_i64x2_shuffle(wasm_f64x2_splat(0), c, 0, 2));
      c = wasm_f64x2_add(c, wasm_i64x2_shuffle(a, a, 1, 1));
      a = wasm_f64x2_add(a, pv); c = wasm_f64x2_add(c, pv); pv = wasm_i64x2_shuffle(c, c, 1, 1);
    } else { a = wasm_f64x2_add(a, bv); c = wasm_f64x2_add(c, bv); }
    if (SC == 2) { a = wasm_f64x2_div(a, Fv); c = wasm_f64x2_div(c, Fv); } else if (SC == 1) { a = wasm_f64x2_mul(a, Iv); c = wasm_f64x2_mul(c, Iv); }
    if (4 * j + 4 <= m) { wasm_v128_store(o + 4 * j, a); wasm_v128_store(o + 4 * j + 2, c); }
    else { u32 q; wasm_v128_store(tmp, a); wasm_v128_store(tmp + 2, c); for (q = 0; 4 * j + q < m; q++) o[4 * j + q] = tmp[q]; }
  }
}
#define B10(M, G, S) case M * 6 + G * 3 + S: blk10(s, m, w, base, dm, F, I, o, M, G, S); break;
static int page(const u8 *src, u32 len, u32 n, double *out, int depth) {
  RD r = { src, len, 0, 0 }; u32 kind, i;
  if (depth > 4) return -1;
  kind = r8(&r); if (r.bad) return -1;
  if (kind == 2) { if ((u64)n * 8 > len - r.p) return -1; __builtin_memcpy(out, src + r.p, (u64)n * 8); return 0; }
  if (kind == 0 || kind == 1) {
    u32 e = 0, f = 0, ne, mk, dv = 0; int mode; double base, g, dmin, d1, ff = 1, fe = 1, pp = -1; u32 *pos; double *raw; const u8 *p; u32 l;
    if (kind == 1) { e = r8(&r); f = r8(&r); dv = e >> 7; e &= 127; if (e > 22 || f > e) return -1; ff = F10[f]; fe = dv ? F10[e] : IF10[e]; }
    mode = (int)r8(&r); base = rzi(&r); g = rvd(&r); dmin = rzi(&r); d1 = mode == 2 ? rzi(&r) : 0; ne = (u32)rvd(&r);
    if (r.bad || mode > 2 || ne > n) return -1;
    pos = (u32 *)al((u64)ne * 4 + 4); raw = (double *)al((u64)ne * 8 + 8); if (!pos || !raw) return -1;
    for (i = 0; i < ne; i++) { pp += rvd(&r) + 1; if (r.bad || pp >= n) return -1; pos[i] = (u32)pp; raw[i] = rf64(&r); }
    if (sub(&r, &p, &l)) return -1;
    mk = r8(&r); if (r.bad || mk > 22) return -1;
    if (!mk) { if (run_latents(p, l, n, out, mode, base, g, dmin, d1, kind == 1 && (e | f) ? 1 + dv : 0, ff, fe)) return -1; }
    else {
      double mb = F10[mk]; const u8 *p2; u32 l2; ACT a;
      if (run_latents(p, l, n, out, mode, base, g, dmin, d1, 0, 1, 1)) return -1;
      if (sub(&r, &p2, &l2)) return -1;
      p2 = pad(p2, l2); if (!p2) return -1;
      a.act = A_MK; a.mb = mb; a.base = 0; a.d1 = 0; a.g = 1; a.dmin = 0; a.scale = kind == 1 && (e | f) ? 1 + dv : 0; a.ff = ff; a.fe = fe; if (bins(p2, l2, n, out, &a)) return -1;
    }
    for (i = 0; i < ne; i++) out[pos[i]] = raw[i];
    return 0;
  }
  if (kind == 7) {       /* the multiples as a page of their own, then each remainder added in the bins pass */
    u32 isAlp, e = 0, f = 0, ne, mk, dv = 0; double ff = 1, fe = 1, pp = -1; u32 *pos; double *raw; const u8 *p, *p2; u32 l, l2; ACT a;
    isAlp = r8(&r); if (isAlp) { e = r8(&r); f = r8(&r); dv = e >> 7; e &= 127; if (e > 22 || f > e) return -1; ff = F10[f]; fe = dv ? F10[e] : IF10[e]; }
    ne = (u32)rvd(&r); if (r.bad || ne > n) return -1;
    pos = (u32 *)al((u64)ne * 4 + 4); raw = (double *)al((u64)ne * 8 + 8); if (!pos || !raw) return -1;
    for (i = 0; i < ne; i++) { pp += rvd(&r) + 1; if (r.bad || pp >= n) return -1; pos[i] = (u32)pp; raw[i] = rf64(&r); }
    mk = r8(&r); if (r.bad || mk < 1 || mk > 22) return -1;
    if (sub(&r, &p, &l)) return -1;
    if (page(p, l, n, out, depth + 1)) return -1;
    if (sub(&r, &p2, &l2)) return -1;
    p2 = pad(p2, l2); if (!p2) return -1;
    a.act = A_MK; a.mb = F10[mk]; a.base = 0; a.d1 = 0; a.g = 1; a.dmin = 0; a.scale = isAlp && (e | f) ? 1 + dv : 0; a.ff = ff; a.fe = fe;
    if (bins(p2, l2, n, out, &a)) return -1;
    for (i = 0; i < ne; i++) out[pos[i]] = raw[i];
    return 0;
  }
  if (kind == 5) {
    u32 isAlp, e = 0, f = 0, ne, nn, dv = 0; int mode; double base, g, dmin, d1, ff = 1, fe = 1, pp = -1, *nv; u32 *pos; double *raw; const u8 *p, *pd; u32 l, ld2; ACT a;
    isAlp = r8(&r); if (isAlp) { e = r8(&r); f = r8(&r); dv = e >> 7; e &= 127; if (e > 22 || f > e) return -1; ff = F10[f]; fe = dv ? F10[e] : IF10[e]; }
    ne = (u32)rvd(&r); if (r.bad || ne > n) return -1;
    pos = (u32 *)al((u64)ne * 4 + 4); raw = (double *)al((u64)ne * 8 + 8); if (!pos || !raw) return -1;
    for (i = 0; i < ne; i++) { pp += rvd(&r) + 1; if (r.bad || pp >= n) return -1; pos[i] = (u32)pp; raw[i] = rf64(&r); }
    nn = (u32)rvd(&r); mode = (int)r8(&r); base = rzi(&r); g = rvd(&r); dmin = rzi(&r); d1 = mode == 2 ? rzi(&r) : 0;
    if (r.bad || mode > 2 || nn > n || nn < 1) return -1;
    nv = (double *)al((u64)nn * 8 + 8); if (!nv) return -1; nv[nn] = 0;
    if (sub(&r, &p, &l) || run_latents(p, l, nn, nv, mode, base, g, dmin, d1, isAlp && (e | f) ? 1 + dv : 0, ff, fe)) return -1;
    if (sub(&r, &pd, &ld2)) return -1; pd = pad(pd, ld2); if (!pd) return -1;
    a.act = A_LOOK; a.nv = nv; a.nnv = nn; a.k = 0; if (bins(pd, ld2, n, out, &a)) return -1;
    if (a.k != nn) return -1;
    for (i = 0; i < ne; i++) out[pos[i]] = raw[i];
    return 0;
  }
  if (kind == 9) {      /* context tables: one set of bins, a tANS table per size group; each value's table is the one the bin of the value before names */
    u32 ord = r8(&r), isA = r8(&r), e = 0, f = 0, dv = 0, K, L, T, k, t, b0; i64 mn; u64 prev = 0; const u8 *th, *s; u32 *tt9; u8 *cm9; u32 bl2;
    if (isA) { e = r8(&r); f = r8(&r); dv = e >> 7; e &= 127; if (e > 22 || f > e) return -1; }
    { double mz = rzi(&r); if (!(mz >= -4503599627370496.0 && mz <= 4503599627370496.0)) return -1; mn = (i64)mz; }
    K = (u32)rvd(&r); L = r8(&r);
    if (r.bad || K < 2 || K > 4096 || L < 4 || L > 12) return -1;
    T = 1u << L;
    for (k = 0; k < K; k++) { double st = rvd(&r); if (r.bad || st > 4503599627370496.0) return -1; prev += (u64)st; lou[k] = prev; ob[k] = (u8)r8(&r); if (r.bad || ob[k] > 53 || prev > 4503599627370496ull) return -1; om[k] = (1ull << ob[k]) - 1; prev += 1; }
    if (r.p + 15 > r.len) return -1; th = src + r.p; r.p += 15;
    tt9 = (u32 *)al((u64)16 * T * 4); cm9 = (u8 *)al(K); if (!tt9 || !cm9) return -1;
    for (k = 0; k < K; k++) { i64 c0 = mn + (i64)lou[k] + (ob[k] ? (i64)1 << (ob[k] - 1) : 0); u64 a0 = c0 < 0 ? (u64)0 - (u64)c0 : (u64)c0; u32 ky = a0 ? 64 - (u32)__builtin_clzll(a0) : 0, q = 0, g;
      for (g = 0; g < 15; g++) q += ky >= th[g]; cm9[k] = (u8)q; lou[k] += (u64)mn; }
    for (t = 0; t < 16; t++) {
      u32 *tq = tt9 + t * T; u32 tot = 0, step = (T >> 1) + (T >> 3) + 3, mask = T - 1, q = 0, sy2, j; int c;
      if (!r8(&r)) { for (j = 0; j < T; j++) tq[j] = 0; if (r.bad) return -1; continue; }
      for (k = 0; k < K; k++) { wt[k] = (int)rvd(&r); tot += (u32)wt[k]; if (r.bad || tot > T) return -1; }
      if (tot != T) return -1;
      for (sy2 = 0; sy2 < K; sy2++) for (c = 0; c < wt[sy2]; c++) { sy[q] = (u16)sy2; q = (q + step) & mask; }
      for (sy2 = 0; sy2 < K; sy2++) nx[sy2] = wt[sy2];
      for (j = 0; j < T; j++) { u32 sym = sy[j], x = (u32)nx[sym]++, nb = L - (31 - (u32)__builtin_clz(x)); tq[j] = sym | nb << 12 | (((x << nb) - T) + cm9[sym] * T) << 16; }      /* the next state of this lane, in the table its bin names (contexts 4 values back: each lane keeps its own chain) */
    }
    bl2 = (u32)rvd(&r); if (r.bad || bl2 > r.len - r.p) return -1;
    s = pad(src + r.p, bl2); if (!s) return -1;
    { u64 pos = 0, maxbits = (u64)bl2 * 8, iv = 0; u32 xs[4], k4; u16 bi[256]; double a1 = F10[f], b1 = F10[e], c1 = IF10[e]; int sc = isA ? (dv ? 2 : 1) : 0; double fe = sc == 2 ? b1 : c1;
      for (k4 = 0; k4 < 4; k4++) { xs[k4] = (u32)(ld(s, pos) & (T - 1)); pos += L; }
      for (b0 = 0; b0 < n; b0 += 256) {      /* the batch loops of bins(): bins first, then the offsets (lou already holds the page minimum) */
        u32 m = n - b0 < 256 ? n - b0 : 256; double *op = out + b0;
        pos = tans9B(s, pos, m, xs, bi, tt9);
        if (pos > maxbits) return -1;      /* no check of the bins: every table place holds a bin under K (or 0 in an empty table) */
        pos = ord ? a9Delta(s, pos, bi, m, op - 1, &iv, sc, a1, fe) : a9Plain(s, pos, bi, m, op, sc, a1, fe);      /* no base or step math: kind 9 has none */
        if (pos > maxbits) return -1;
      } }
    return 0;
  }
#define PB10 256u      /* values a fastRead block */
  if (kind == 10) {      /* fast-read pages: blocks of 1,024 whole numbers at one width, from a base (mode 0) or as steps (mode 1); 4 lanes side by side, 4 numbers a step */
    u32 e7 = r8(&r), e = e7 & 63, dv = e7 >> 7, up = e7 >> 6 & 1, b0, i, ne; double F, I; u32 *xp; double *xr;
    if (r.bad || e > 15 || (up && dv)) return -1;
    ne = (u32)rvd(&r); if (r.bad || ne > n) return -1;
    xp = (u32 *)al((u64)ne * 4 + 4); xr = (double *)al((u64)ne * 8 + 8); if (!xp || !xr) return -1;
    { u32 q = r.p, at = (u32)-1; for (i = 0; i < ne; i++) {      /* gaps as 32-bit varints, then the value: a tight loop (3,000 a page on SEC) */
        u32 g = 0, sh = 0, c; do { if (q >= r.len || sh > 28) return -1; c = src[q++]; g |= (c & 127) << sh; sh += 7; } while (c & 128);
        at += g + 1; if (at >= n || q + 8 > r.len) return -1; xp[i] = at; __builtin_memcpy(xr + i, src + q, 8); q += 8; }
      r.p = q; }
    F = F10[e]; I = up ? F10[e] : IF10[e];      /* up: whole numbers kept divided by 10^e */
    for (b0 = 0; b0 < n; b0 += PB10) {
      u32 m = n - b0 < PB10 ? n - b0 : PB10, mode = r8(&r), w = r8(&r), m4 = (m + 3) >> 2, nw; i64 base, dm = 0; const u8 *s; double *o = out + b0;
      if (r.bad || mode > 1 || w > 53 || r.p + 8 > r.len) return -1;
      __builtin_memcpy(&base, src + r.p, 8); r.p += 8;
      if (mode) { if (r.p + 8 > r.len) return -1; __builtin_memcpy(&dm, src + r.p, 8); r.p += 8; }
      nw = w <= 32 ? (m4 * w + 31) >> 5 : m4 + ((m4 * (w - 32) + 31) >> 5); if ((u64)nw * 16 > r.len - r.p) return -1;
      s = src + r.p; r.p += nw * 16;      /* the page has 16 readable bytes after it (pad()); over 32 bits: the low 32 bits of every number, then the rest */
      { u32 sc = !e ? 0 : dv ? 2 : 1, big = w > 32;
        switch (mode * 6 + big * 3 + sc) { B10(0,0,0) B10(0,0,1) B10(0,0,2) B10(0,1,0) B10(0,1,1) B10(0,1,2) B10(1,0,0) B10(1,0,1) B10(1,0,2) B10(1,1,0) B10(1,1,1) B10(1,1,2) }
      }
    }
    if (r.bad) return -1;
    for (i = 0; i < ne; i++) out[xp[i]] = xr[i];
    return 0;
  }
  if (kind == 3) {
    u32 D = (u32)rvd(&r), kl, il; const u8 *kp, *ip; double *keys; ACT a;
    if (r.bad || D < 1 || D > n) return -1;
    keys = (double *)al((u64)D * 8); if (!keys) return -1;
    if (sub(&r, &kp, &kl) || page(kp, kl, D, keys, depth + 1)) return -1;
    if (sub(&r, &ip, &il)) return -1; ip = pad(ip, il); if (!ip) return -1;
    a.act = A_DICT; a.keys = keys; a.nkeys = D; return bins(ip, il, n, out, &a);
  }
  if (kind == 6) {
    u32 R = (u32)rvd(&r), vl, ll, k, o = 0; const u8 *vp, *lp; double *vals; u32 *lens; ACT a;
    if (r.bad || R < 1 || R > n) return -1;
    vals = (double *)al((u64)R * 8); lens = (u32 *)al((u64)R * 4); if (!vals || !lens) return -1;
    if (sub(&r, &vp, &vl) || page(vp, vl, R, vals, depth + 1)) return -1;
    if (sub(&r, &lp, &ll)) return -1; lp = pad(lp, ll); if (!lp) return -1;
    a.act = A_U32; a.u = lens; if (bins(lp, ll, R, vals, &a)) return -1;
    for (k = 0; k < R; k++) { u32 e2 = o + lens[k] + 1; double v = vals[k]; if (e2 > n || e2 < o) return -1;
      if (e2 - o <= 4 && o + 4 <= n) { out[o] = v; out[o + 1] = v; out[o + 2] = v; out[o + 3] = v; o = e2; }      /* a short run: 4 stores without a loop; the next runs write over the extra ones */
      else for (; o < e2; o++) out[o] = v; }
    return o == n ? 0 : -1;
  }
  return -1;
}
/* decodes one page of n values into out. scratch: scap bytes of working memory. 0, or -1 when the data is damaged or the scratch is too small. */
EXPORT int v3_page(const u8 *src, u32 len, u32 n, double *out, u8 *scratch, u32 scap) {
  int rc; SP = scratch; SE = scratch + scap;
  if (len && src[0] == 10) return page(src, len, n, out, 0);      /* fast-read pages need no zero padding: they only read bytes inside wasm memory and mask what lies past the page */
  { const u8 *q = pad(src, len); if (!q) return -1; rc = page(q, len, n, out, 0); }
  return rc;
}
