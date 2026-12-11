/* Copyright (c) 2026 LFC Foundry. MIT License.
   V3 page packer (memory-compression 3.0.0): byte for byte the same output as encodePage() in src/v3.js.
   Ideas credited in src/v3.js: Pcodec format (bins + 4-way interleaved tANS + batches of 256; IntMult; Lookback),
   https://github.com/pcodec/pcodec/blob/main/docs/format.md ; ALP, https://doi.org/10.1145/3626717 */
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64; typedef long long i64;
#define EXPORT __attribute__((visibility("default")))
void *memcpy(void *d, const void *s, unsigned long n) { __builtin_memcpy(d, s, n); return d; }      /* memory.copy (bulk memory) */
void *memset(void *d, int c, unsigned long n) { __builtin_memset(d, c, n); return d; }      /* memory.fill (bulk memory) */
#ifdef V3PROF      /* step timers for testers/memory-compression-pack-profile.html only (built by testers/mc-profile/build.sh); the release build leaves them out, so its WebAssembly is unchanged */
extern double now(void) __attribute__((import_module("env"), import_name("now")));
static double PT[12], PL; static int PS[64], PD;      /* time per step, excluding the steps called inside it; the steps under way */
static void tpush(int k) { double t = now(); if (PD) PT[PS[PD - 1]] += t - PL; PS[PD++] = k; PL = t; }
static void tpop(void) { double t = now(); PT[PS[--PD]] += t - PL; PL = t; }
static void tswap(int k) { double t = now(); PT[PS[PD - 1]] += t - PL; PS[PD - 1] = k; PL = t; }
EXPORT double v3_prof(int k) { double r = PT[k]; PT[k] = 0; return r; }
#define TP(k) tpush(k);
#define TQ tpop();
#define TW(k) tswap(k);
#else
#define TP(k)
#define TQ
#define TW(k)
#endif
/* steps: 0 other, 1 run check, 2 dictionary, 3 whole and decimal checks, 4 latents, 5 multiples, 6 lookback, 7 size estimates, 8 bins, 9 tANS, 10 writing */

static const double F10[23] = { 1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22 };
static const double IF10[23] = { 1e0, 1e-1, 1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10, 1e-11, 1e-12, 1e-13, 1e-14, 1e-15, 1e-16, 1e-17, 1e-18, 1e-19, 1e-20, 1e-21, 1e-22 };
#define MAXI 2251799813685248.0
#define MAXL 9007199254740991ull
#define S_ 4096u
#define UE 32u
#define SE 2048u
#define LMAX 12u
static const u8 T8[256] = { 0,1,3,4,6,7,9,10,11,13,14,16,17,18,20,21,22,24,25,26,28,29,30,32,33,34,36,37,38,40,41,42,44,45,46,47,49,50,51,52,54,55,56,57,59,60,61,62,63,65,66,67,68,69,71,72,73,74,75,77,78,79,80,81,82,84,85,86,87,88,89,90,92,93,94,95,96,97,98,99,100,102,103,104,105,106,107,108,109,110,111,112,113,114,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,169,170,171,172,173,174,175,176,177,178,178,179,180,181,182,183,184,185,185,186,187,188,189,190,191,192,192,193,194,195,196,197,198,198,199,200,201,202,203,203,204,205,206,207,208,208,209,210,211,212,212,213,214,215,216,216,217,218,219,220,220,221,222,223,224,224,225,226,227,228,228,229,230,231,231,232,233,234,234,235,236,237,238,238,239,240,241,241,242,243,244,244,245,246,247,247,248,249,249,250,251,252,252,253,254,255,255 };

/* ------------------------------------------------ scratch: a bump allocator over memory the caller gave */
static u8 *AP, *AE; static int OOM;
static void *al(u64 bytes) { u8 *o = AP; u64 k = (bytes + 15) & ~15ull; if (k > (u64)(AE - AP)) { OOM = 1; return 0; } AP += k; return o; }
static inline u32 bl(u64 u) { return u ? 64u - (u32)__builtin_clzll(u) : 0u; }
static inline i64 lg(u64 x) { u32 b = bl(x) - 1; u32 m = b >= 8 ? (u32)(x >> (b - 8)) - 256u : (u32)(x << (8 - b)) - 256u; return (i64)b * 256 + T8[m]; }
static inline double fl(double v) { return __builtin_floor(v); }
static inline double fab(double v) { return __builtin_fabs(v); }
static inline double rnd(double v) { double r = fl(v); if (v - r >= 0.5) r += 1; return r; }      /* Math.round */
static inline u64 bits(double v) { u64 b; __builtin_memcpy(&b, &v, 8); return b; }
/* a whole number from a double, |v| <= 2^51: the nearest (exact for whole v). Adding 1.5 * 2^52 puts it in the low bits; a float-to-int64 conversion is slow in Chromium */
static inline i64 toi(double v) { return (i64)(bits(v + 6755399441055744.0) - 0x4338000000000000ull); }
static inline int negz(double v) { return v == 0 && (bits(v) >> 63); }

/* ------------------------------------------------ byte writer (fixed capacity from the caller) */
typedef struct { u8 *b; u32 n, cap; } WR;
static void wu8(WR *w, u32 v) { if (w->n < w->cap) w->b[w->n] = (u8)v; else OOM = 1; w->n++; }
static void wvi(WR *w, u64 x) { while (x >= 128) { wu8(w, (u32)(x & 127) | 128); x >>= 7; } wu8(w, (u32)x); }
static void wzi(WR *w, i64 x) { wvi(w, x < 0 ? (u64)(-2 * x - 1) : (u64)(2 * x)); }
static void wf64(WR *w, double v) { u64 b = bits(v); int i; for (i = 0; i < 8; i++) wu8(w, (u32)(b >> (8 * i)) & 255); }
static void wbytes(WR *w, const u8 *p, u32 l) { if (w->n + l <= w->cap) memcpy(w->b + w->n, p, l); else OOM = 1; w->n += l; }
static WR wnew(u32 cap) { WR w; w.b = (u8 *)al(cap); w.n = 0; w.cap = w.b ? cap : 0; return w; }

/* ------------------------------------------------ sort of whole numbers (radix, 8 bits a pass, skipping passes where all agree) */
static u32 SC[2048];
static void sortu(u64 *a0, u32 n) {      /* radix sort over only the bits that differ, in digits of at most 11 bits (fewest passes) */
  u64 *a = a0, *t, orr = 0, andd = ~0ull, df; u32 i, sh, bits, np, w, z; if (n < 2) return;
  if (n <= 32) { for (i = 1; i < n; i++) { u64 v = a[i]; u32 j = i; while (j && a[j - 1] > v) { a[j] = a[j - 1]; j--; } a[j] = v; } return; }
  for (i = 1; i < n && a[i - 1] <= a[i]; i++) { }
  if (i >= n) return;      /* already in order (the sampled values of an ordered page): nothing to do. Other inputs stop within a few values */
  for (i = 0; i < n; i++) { orr |= a[i]; andd &= a[i]; }
  df = orr ^ andd; if (!df) return;
  sh = (u32)__builtin_ctzll(df); bits = 64 - (u32)__builtin_clzll(df) - sh; np = (bits + 10) / 11; w = (bits + np - 1) / np;
  t = (u64 *)al((u64)n * 8); if (!t) return;
  for (z = 0; z < np; z++, sh += w) {
    u32 nb = 1u << w, mask = nb - 1, s = 0, k; u64 *x;
    for (k = 0; k < nb; k++) SC[k] = 0;
    for (i = 0; i < n; i++) SC[(a[i] >> sh) & mask]++;
    for (k = 0; k < nb; k++) { u32 v = SC[k]; SC[k] = s; s += v; }
    for (i = 0; i < n; i++) t[SC[(a[i] >> sh) & mask]++] = a[i];
    x = a; a = t; t = x;
  }
  if (a != a0) memcpy(a0, a, (u64)n * 8);
}

/* ------------------------------------------------ bins */
typedef struct { u64 lo, hi; u32 c; } UN;
typedef struct { u64 lo; u32 ob; } BIN;
typedef struct { int mode, sm; i64 base, dmin, d1; u64 g; u64 *lat; u32 n; double est; const i64 *src; i64 off; } LAT;      /* sm: spread of differences at most 2^50 (or n < 2) */      /* lat is made from src only when written */
static u32 mkunits(const u64 *s, u32 m, double heavy, double cap, UN *us, u32 nu) {      /* units from sorted values (as bt.js units, small inputs) */
  u32 i = 0; int cur = -1;
  while (i < m) {
    u32 j = i + 1; while (j < m && s[j] == s[i]) j++;
    if ((double)(j - i) >= heavy) { us[nu].lo = s[i]; us[nu].hi = s[i]; us[nu].c = j - i; nu++; cur = -1; }
    else if (cur >= 0 && (double)us[cur].c < cap) { us[cur].hi = s[i]; us[cur].c += j - i; }
    else { us[nu].lo = s[i]; us[nu].hi = s[i]; us[nu].c = j - i; cur = (int)nu; nu++; }
    i = j;
  }
  return nu;
}
/* the sampled places for (n, S): one from each block of st places, at a hashed place in the block (as bt.js sample); kept for the next call with the same n and S */
static u32 SXI[8][4096], SXN[8], SXS[8], SXM[8], SXR;
static const u32 *sidx(u32 n, u32 S, u32 *mo) {
  u32 j, k, st, m, *o;
  for (j = 0; j < 8; j++) if (SXN[j] == n && SXS[j] == S) { *mo = SXM[j]; return SXI[j]; }
  j = SXR++ & 7; o = SXI[j]; st = (n + S - 1) / S; m = (n + st - 1) / st;
  for (k = 0; k < m; k++) { u32 b0 = k * st, bs = n - b0 < st ? n - b0 : st; o[k] = b0 + (u32)((k + 1) * 0x9E3779B1u) % bs; }
  SXN[j] = n; SXS[j] = S; SXM[j] = m; *mo = m; return o;
}
static u64 *sample(const u64 *lat, u32 n, u32 S, u32 *mo) {
  u32 m, k; const u32 *ix = sidx(n, S, &m); u64 *s = (u64 *)al((u64)m * 8); if (!s) return 0;
  for (k = 0; k < m; k++) s[k] = lat[ix[k]];
  *mo = m; return s;
}
static UN *units(const u64 *lat, u32 n, u32 UU, u32 *K) {      /* units from the sorted values (small inputs only: larger pages take their bins from a sample, sampleBins) */
  u32 U = UU < n ? UU : n; u64 *s = (u64 *)al((u64)n * 8); UN *us; if (!s) return 0;
  memcpy(s, lat, (u64)n * 8); sortu(s, n);
  us = (UN *)al((u64)n * sizeof(UN)); if (!us) return 0;
  *K = mkunits(s, n, (double)n / (2.0 * U), (double)n / U, us, 0);
  return us;
}
static i64 dpBins(const UN *us, u32 K, u32 n, BIN *bins, u32 *Ko, u32 *Lo) {      /* the best bins over the units (bins when asked: their lower bounds, widths left to the caller) and the cost in 1/256 bit */
  u8 *mark = AP; u32 b, a, L; i64 *best, binCost, ln, res; u32 *from;
  best = (i64 *)al((u64)(K + 1) * 8); from = (u32 *)al((u64)(K + 1) * 4); if (!best || !from) return 0;
  L = bl(n) - 1; if (L < 4) L = 4; if (L > LMAX) L = LMAX;
  binCost = (i64)(24 + L) * 256; ln = lg(n);
  best[0] = 0;
  { u64 C = 0; i64 *nl = 0; for (b = 0; b < K; b++) C += us[b].c;
    if ((u64)K * K > 4 * C + 64 && C < 0x7fffffffu) nl = (i64 *)al((C + 1) * 8);      /* many units for their values: ln - lg(c) for every count c from a table (the same numbers, worked out once) */
    if (nl) { u32 q; nl[0] = 0; for (q = 1; q <= (u32)C; q++) nl[q] = ln - lg(q);
      for (b = 1; b <= K; b++) {
        i64 bb = 0x7fffffffffffffffll; u32 fb = 0, c = 0; u64 hb = us[b - 1].hi;
        for (a = b; a-- > 0;) { i64 cost; c += us[a].c; cost = best[a] + (i64)c * (nl[c] + (i64)bl(hb - us[a].lo) * 256) + binCost; if (cost < bb) { bb = cost; fb = a; } }
        best[b] = bb; from[b] = fb;
      } }
    else
  for (b = 1; b <= K; b++) {
    i64 bb = 0x7fffffffffffffffll; u32 fb = 0, c = 0; u64 hb = us[b - 1].hi;
    for (a = b; a-- > 0;) {      /* a unit with no values (only after a frequent value in sampleBins) adds no value cost */
      i64 cost; c += us[a].c;
      cost = best[a] + (c ? (i64)c * (ln - lg(c) + (i64)bl(hb - us[a].lo) * 256) : 0) + binCost;
      if (cost < bb) { bb = cost; fb = a; }
    }
    best[b] = bb; from[b] = fb;
  } }
  res = best[K];
  if (bins) {
    u32 nb = 0, i;
    for (b = K; b > 0; b = from[b]) { bins[nb].lo = us[from[b]].lo; bins[nb].ob = 0; nb++; }
    for (i = 0; i < nb / 2; i++) { BIN t = bins[i]; bins[i] = bins[nb - 1 - i]; bins[nb - 1 - i] = t; }
    *Ko = nb; *Lo = L;
  }
  AP = mark; return res;
}
static i64 chooseBins(const u64 *lat, u32 n, u32 UU, BIN *bins, u32 *Ko, u32 *Lo) {      /* small inputs: bins over units of the sorted values */
  u8 *mark = AP; u32 K; UN *us = units(lat, n, UU, &K); i64 res;
  if (!us) return 0;
  res = dpBins(us, K, n, bins, Ko, Lo); AP = mark; return res;
}
/* bins for a page over 2 * S_ values from its cut sample alone (no pass that counts every value): units of the sorted sample with counts scaled to n.
   A frequent value keeps a unit of zero width, followed by an empty unit when values may lie just above it; every other unit reaches up to the next
   unit's start (the values between sampled ones fall there); the first unit starts at the minimum and the last ends at the maximum */
static u64 SBMX;      /* the page maximum, from sampleBins */
static int sampleBins(const u64 *lat, u32 n, BIN *bins, u32 *Ko, u32 *Lo) {
  u8 *mark = AP; u32 m, q, nu, j = 0; u64 mn = lat[0], mx = lat[0], *sm = sample(lat, n, S_, &m); UN *us, *u2; double heavy = (double)m / 512.0;
  if (!sm) return 1;
  for (q = 1; q < n; q++) { u64 v = lat[q]; mn = v < mn ? v : mn; mx = v > mx ? v : mx; }
  sortu(sm, m); us = (UN *)al((u64)m * sizeof(UN)); u2 = (UN *)al((u64)m * 2 * sizeof(UN) + sizeof(UN)); if (!us || !u2) return 1;
  nu = mkunits(sm, m, heavy, (double)m / 128.0, us, 0);
  if (mn < us[0].lo) { u2[0].lo = mn; u2[0].hi = us[0].lo - 1; u2[0].c = 0; j = 1; }
  for (q = 0; q < nu; q++) { u2[j++] = us[q]; if (us[q].lo == us[q].hi && (double)us[q].c >= heavy && (q + 1 == nu ? us[q].hi < mx : us[q + 1].lo > us[q].hi + 1)) { u2[j].lo = u2[j].hi = us[q].hi + 1; u2[j].c = 0; j++; } }
  nu = j;
  for (q = 0; q + 1 < nu; q++) if (u2[q].c == 0 || u2[q].lo != u2[q].hi || (double)u2[q].c < heavy) u2[q].hi = u2[q + 1].lo - 1;
  if (mx > u2[nu - 1].hi) u2[nu - 1].hi = mx;
  for (q = 0; q < nu; q++) u2[q].c = (u32)(((u64)u2[q].c * n + m / 2) / m);
  SBMX = mx; dpBins(u2, nu, n, bins, Ko, Lo); AP = mark; return OOM;
}
static double est(const u64 *lat, u32 n) {
  u8 *mark = AP; double r; u32 m; u64 *s;
  if (n <= 1) return 4;
  if (n <= SE) { r = (double)chooseBins(lat, n, UE, 0, 0, 0) / 2048 + 4; AP = mark; return r; }
  s = sample(lat, n, SE, &m); if (!s) return 1e300;
  r = (double)chooseBins(s, m, UE, 0, 0, 0) * ((double)n / (double)m) / 2048 + 4;
  AP = mark; return r;
}
#ifdef V3PROF
static double estP(const u64 *lat, u32 n) { double r; TP(7) r = est(lat, n); TQ return r; }
#define est(a, b) estP(a, b)
#endif

/* ------------------------------------------------ bit writer, least significant bit first */
typedef struct { u8 *b; u32 n, cap, na; u64 acc; } BWR;      /* writes 32 bits at a time from a 64-bit accumulator */
static inline void bput32(BWR *b, u32 v, u32 nb) {        /* nb <= 32; no branch on the bit count: 8 bytes stored, whole bytes kept (fewer than 8 bits stay) */
  u64 acc = b->acc | (u64)v << b->na; u32 na = b->na + nb, adv = na >> 3;
  if (b->n + 8 <= b->cap) __builtin_memcpy(b->b + b->n, &acc, 8); else OOM = 1;
  b->n += adv; b->acc = adv ? acc >> (adv * 8) : acc; b->na = na & 7;
}
static inline void bput(BWR *b, u64 v, u32 nb) { if (nb > 32) { bput32(b, (u32)v, 32); bput32(b, (u32)(v >> 32), nb - 32); } else bput32(b, (u32)v, nb); }
static u32 bflush(BWR *b) { while (b->na > 0) { if (b->n < b->cap) b->b[b->n] = (u8)b->acc; else OOM = 1; b->n++; b->acc >>= 8; b->na = b->na > 8 ? b->na - 8 : 0; } return b->n; }

/* ------------------------------------------------ bt.js encode: one stream of latents */
/* the tANS pass, last value first: per value the bits that leave the state and their count; 4 interleaved states (xs: in T, out the final states) */
static void tans(u32 n, const u16 *idx, const u64 *E, const u16 *slm, u32 T, u16 *ebits, u8 *enb, u32 *xs) {
  u32 x0 = T, x1 = T, x2 = T, x3 = T, i = n;
#define TSTEP(I, X) { u64 e_ = E[idx[I]]; u32 nb_ = ((u32)(e_ >> 32) & 255) + ((X) >= (u32)e_); ebits[I] = (u16)((X) & ((1u << nb_) - 1)); enb[I] = (u8)nb_; X = slm[(u32)(e_ >> 40) + ((X) >> nb_)] + T; }
  while (i & 3) { i--; if ((i & 3) == 0) TSTEP(i, x0) else if ((i & 3) == 1) TSTEP(i, x1) else TSTEP(i, x2) }
  for (; i >= 4; i -= 4) { TSTEP(i - 1, x3) TSTEP(i - 2, x2) TSTEP(i - 3, x1) TSTEP(i - 4, x0) }
#undef TSTEP
  xs[0] = x0; xs[1] = x1; xs[2] = x2; xs[3] = x3;
}
/* weights adding to 2^L, every used bin at least 1 (bt.js quantize). 0, or -1 when they cannot */
static int quant(const u32 *cnt, u32 n, u32 K, u32 L, int *wt) {
  u32 T = 1u << L, tot = 0, big = 0, k;
  for (k = 0; k < K; k++) { wt[k] = 0; if (cnt[k]) { u32 q = cnt[k] * T / n;      /* 32-bit: cnt * T < 2^29 (a 64-bit division is slow in Chromium) */ wt[k] = q < 1 ? 1 : (int)q; tot += (u32)wt[k]; if (cnt[k] > cnt[big]) big = k; } }
  wt[big] += (int)T - (int)tot;
  if (wt[big] < 1) { int need = 1 - wt[big]; wt[big] = 1; while (need > 0) { u32 m = 0; for (k = 0; k < K; k++) if (wt[k] > wt[m]) m = k; if (wt[m] <= 1) return -1; wt[m]--; need--; } }
  return 0;
}
/* estimated bits of a table size in 1/256 bit: the 4 states, the symbols, the weights (bt.js pickL cost) */
static i64 wcost(const u32 *cnt, const int *wt, u32 K, u32 L) {
  i64 c = (i64)4 * L * 256; u32 k;
  for (k = 0; k < K; k++) { int v = wt[k] - 1; c += (cnt[k] ? (i64)cnt[k] * ((i64)L * 256 - lg((u64)wt[k])) : 0) + (v < 128 ? 1 : v < 16384 ? 2 : 3) * 2048; }
  return c;
}
/* each value's bin (the last bin lower bound c[a] at most v, c[0] at most every value) with the count and the largest value per bin (two sets, even and odd
   places, merged after, so repeated bins do not wait on each other). Short span: a table straight from v - c0. Otherwise a table per power of 2 of v - c0
   with about 2 to 4 steps per bound in that power of 2, a second level for buckets still holding many bounds, then up to 3 compares or a search */
static int binIdx(const u64 *lat, u32 n, const u64 *c, u32 K2, u16 *idx, u32 *cnt, u64 *mx) {
  u8 *mark = AP; u64 c0 = c[0], *m2 = (u64 *)al((u64)K2 * 16); u32 *c2 = (u32 *)al((u64)K2 * 8), a, q, k; if (!m2 || !c2) return 1;
  for (k = 0; k < 2 * K2; k++) { m2[k] = 0; c2[k] = 0; }
  if (K2 > 1 && c[K2 - 1] - c[1] < 4ull * n) {      /* from the second bound on (the first bin holds every value below it, often a far minimum) */
    u64 c1 = c[1]; u32 span = (u32)(c[K2 - 1] - c1) + 1, x; u16 *dt = (u16 *)al((u64)span * 2); if (!dt) return 1;
    for (a = 1; a < K2; a++) { u32 xs = (u32)(c[a] - c1), xe = a + 1 < K2 ? (u32)(c[a + 1] - c1) : span; for (x = xs; x < xe; x++) dt[x] = (u16)a; }
    if (mx) for (q = 0; q < n; q++) { u64 v = lat[q], xv = v - c1; u32 b = xv < span ? dt[xv] : v < c1 ? 0 : K2 - 1, z2 = 2 * b + (q & 1); u64 h2 = m2[z2]; idx[q] = (u16)b; m2[z2] = v > h2 ? v : h2; c2[z2]++; }
    else for (q = 0; q < n; q++) { u64 v = lat[q], xv = v - c1; u32 b = xv < span ? dt[xv] : v < c1 ? 0 : K2 - 1; idx[q] = (u16)b; c2[2 * b + (q & 1)]++; }
  }
  else if (K2 <= 64) {      /* few bounds: a table of 1,024 equal steps from the second bound to the last (the last bound at most each step's start), then up to 4 compares when no step holds more bounds; else a search with no branches over the bounds padded to 64 */
    u64 cp[72], c1 = c[1] - c0, sp1 = c[K2 - 1] - c[1]; u32 P = 1, sh = 0, mo = 0; u8 tb[1026]; while (P < K2) P <<= 1;
    for (k = 0; k < 72; k++) cp[k] = k < K2 ? c[k] - c0 : ~0ull;
    if (K2 < 2) mo = 5; else { while ((sp1 >> sh) >= 1024) sh++; }
    tb[0] = 0; if (K2 > 1) for (q = 0, a = 1; q < 1025; q++) { u64 s0 = c1 + ((u64)q << sh); u32 a0; while (a + 1 < K2 && cp[a + 1] <= s0) a++; tb[q + 1] = (u8)a; a0 = a; while (a0 + 1 < K2 && cp[a0 + 1] < s0 + (1ull << sh)) a0++; mo = a0 - a > mo ? a0 - a : mo; }
    if (mo <= 1 && !mx) for (q = 0; q < n; q++) { u64 x = lat[q] - c0, y = (x - c1) >> sh; const u64 *cq = cp + tb[x < c1 ? 0 : y < 1024 ? (u32)y + 1 : 1025]; a = (u32)(cq - cp) + (u32)(cq[1] <= x); idx[q] = (u16)a; c2[2 * a + (q & 1)]++; }      /* at most 1 more bound in a step */
    else if (mo <= 2 && !mx) for (q = 0; q < n; q++) { u64 x = lat[q] - c0, y = (x - c1) >> sh; const u64 *cq = cp + tb[x < c1 ? 0 : y < 1024 ? (u32)y + 1 : 1025]; a = (u32)(cq - cp) + (u32)(cq[1] <= x) + (u32)(cq[2] <= x);      /* at most 2 more bounds in a step, no widths kept (most pages of 16,384 or more) */
      idx[q] = (u16)a; c2[2 * a + (q & 1)]++; }
    else if (mo <= 4) for (q = 0; q < n; q++) { u64 v = lat[q], x = v - c0, y = (x - c1) >> sh, h2; u32 z2; const u64 *cq = cp + tb[x < c1 ? 0 : y < 1024 ? (u32)y + 1 : 1025]; a = (u32)(cq - cp) + (u32)(cq[1] <= x) + (u32)(cq[2] <= x) + (u32)(cq[3] <= x) + (u32)(cq[4] <= x);
      idx[q] = (u16)a; z2 = 2 * a + (q & 1); c2[z2]++; if (mx) { h2 = m2[z2]; m2[z2] = v > h2 ? v : h2; } }
    else for (q = 0; q < n; q++) { u64 v = lat[q], x = v - c0, h2; u32 z2, h; a = 0; for (h = P >> 1; h; h >>= 1) a += cp[a + h] <= x ? h : 0;
      idx[q] = (u16)a; z2 = 2 * a + (q & 1); c2[z2]++; if (mx) { h2 = m2[z2]; m2[z2] = v > h2 ? v : h2; } }
  }
  else {
    u32 oc[65], ob[65], base[66], o, nb = 0, b, *tab, *sof, *pool, wso[65], obm[65]; u8 *sbt;
    for (o = 0; o < 65; o++) oc[o] = 0;
    for (k = 0; k < K2; k++) oc[bl(c[k] - c0)]++;
    for (o = 0; o < 65; o++) { u32 w = oc[o] ? bl(oc[o]) + 4 : 0; if (w > 12) w = 12; if (o && w > o - 1) w = o - 1; if (!o) w = 0; ob[o] = w; base[o] = nb; nb += 1u << w; }
    base[65] = nb; tab = (u32 *)al((u64)(nb + 1) * 4); if (!tab) return 1;
    for (o = 0, b = 0, a = 0; o < 65; o++) for (k = 0; k < (1u << ob[o]); k++, b++) {
      u64 st0 = o ? (1ull << (o - 1)) + ((u64)k << (o - 1 - ob[o])) : 0;
      while (a + 1 < K2 && c[a + 1] - c0 <= st0) a++; tab[b] = a;
    }
    tab[nb] = K2 - 1;
    sof = (u32 *)al((u64)nb * 4); sbt = (u8 *)al(nb); if (!sof || !sbt) return 1;
    { u32 np = 1, cap2 = 16 * K2 + 64 + 2 * nb + 2 + 16 * 16385; pool = (u32 *)al((u64)cap2 * 4); if (!pool) return 1;
      for (o = 0, b = 0; o < 65; o++) for (k = 0; k < (1u << ob[o]); k++, b++) {
        u32 sp = tab[b + 1] - tab[b], ws = o ? o - 1 - ob[o] : 0, sbv, j; u64 st0;
        sof[b] = np; sbt[b] = 0; pool[np] = tab[b]; pool[np + 1] = tab[b + 1];
        if (sp <= 3 || !ws || np + 2 + 16384 + 1 > cap2) { np += 2; continue; }
        sbv = ws < 14 ? ws : 14;      /* fine enough that bins crowded around one center (money columns) rarely need the search */
        st0 = (1ull << (o - 1)) + ((u64)k << ws); a = tab[b];
        for (j = 0; j < (1u << sbv); j++) { u64 s0 = st0 + ((u64)j << (ws - sbv)); while (a + 1 < K2 && c[a + 1] - c0 <= s0) a++; pool[np + j] = a; }
        pool[np + (1u << sbv)] = tab[b + 1]; sof[b] = np; sbt[b] = (u8)sbv; np += (1u << sbv) + 1;
      } }
    for (o = 0; o < 65; o++) { wso[o] = o ? o - 1 - ob[o] : 0; obm[o] = (1u << ob[o]) - 1; }
    for (q = 0; q < n; q++) {
      u64 v = lat[q], x = v - c0, h2; u32 lo2, len, ws, z2; const u32 *pp; o = bl(x); ws = wso[o]; b = base[o] + ((u32)(x >> ws) & obm[o]);
      pp = pool + sof[b] + ((u32)(x >> (ws - sbt[b])) & ((1u << sbt[b]) - 1)); lo2 = pp[0]; len = pp[1] - lo2 + 1;
      if (len <= 4) a = lo2 + (u32)(c[lo2 + 1] <= v) + (u32)(c[lo2 + 2] <= v) + (u32)(c[lo2 + 3] <= v);
      else { a = lo2; while (len > 1) { u32 h = len >> 1; a += c[a + h] <= v ? h : 0; len -= h; } }
      idx[q] = (u16)a; z2 = 2 * a + (q & 1); c2[z2]++; if (mx) { h2 = m2[z2]; m2[z2] = v > h2 ? v : h2; }
    }
  }
  for (k = 0; k < K2; k++) { u64 h0 = m2[2 * k], h1 = m2[2 * k + 1]; if (mx) mx[k] = h0 > h1 ? h0 : h1; cnt[k] = c2[2 * k] + c2[2 * k + 1]; }
  AP = mark; return 0;
}
static void encode(WR *w, const u64 *lat, u32 n) {
  u8 *mark = AP; BIN *bins; u32 K, L, T, i, k, *cnt; int *wt = 0; u16 *idx; u64 prev = 0, *lo, *mx; BWR bw;
  wvi(w, n); if (!n) return;
  bins = (BIN *)al((u64)(n < 4096 ? n : 4096) * sizeof(BIN) + 4096 * sizeof(BIN)); if (!bins) return;
  TP(8) if (n > 2 * S_) sampleBins(lat, n, bins, &K, &L); else chooseBins(lat, n, 256, bins, &K, &L); TQ if (OOM) return;
  idx = (u16 *)al((u64)n * 2); cnt = (u32 *)al((u64)K * 4); mx = (u64 *)al((u64)K * 8); lo = (u64 *)al(((u64)K + 4) * 8); if (!idx || !cnt || !mx || !lo) return;
  for (k = 0; k < K; k++) lo[k] = bins[k].lo; for (; k < K + 4; k++) lo[k] = ~0ull;      /* padded for the compares past the last bin */
  if (binIdx(lat, n, lo, K, idx, cnt, n > 2 * S_ ? 0 : mx)) { OOM = 1; return; }      /* large pages: no largest value a bin (its width reaches the next bin's start) */
  { u32 j = 0; u16 *mp = (u16 *)al((u64)K * 2); if (!mp) return;      /* each bin's width from the values it really holds; empty bins (possible with sampleBins) dropped */
    for (k = 0; k < K; k++) { mp[k] = (u16)j; if (cnt[k]) { u64 hi = n <= 2 * S_ ? mx[k] : k + 1 < K && bins[k + 1].lo - 1 < SBMX ? bins[k + 1].lo - 1 : SBMX; bins[j].lo = bins[k].lo; bins[j].ob = (u8)bl(hi - bins[k].lo); cnt[j] = cnt[k]; j++; } }
    if (j < K) { K = j; for (i = 0; i < n; i++) idx[i] = mp[idx[i]]; } }
  T = 1u << L;
  if (K > 1) {      /* the table size: going down from L (to 16 entries) while the estimated bits do not grow, as in bt.js pickL */
    int *w2; u32 L2, Lm = bl(K - 1) > 4 ? bl(K - 1) : 4; i64 bc;
    wt = (int *)al((u64)K * 4); w2 = (int *)al((u64)K * 4); if (!wt || !w2) return;
    if (quant(cnt, n, K, L, wt)) { OOM = 1; return; }
    bc = wcost(cnt, wt, K, L);
    for (L2 = L - 1; L2 >= Lm; L2--) { i64 c; if (quant(cnt, n, K, L2, w2)) { OOM = 1; return; } c = wcost(cnt, w2, K, L2); if (c > bc) break; { int *t = wt; wt = w2; w2 = t; bc = c; L = L2; } }
    T = 1u << L;
  }
  wvi(w, K); wu8(w, L);
  for (k = 0; k < K; k++) { wvi(w, bins[k].lo - prev); prev = bins[k].lo + 1; wu8(w, bins[k].ob); }
  bw.cap = (u32)(((u64)n * 80 + 64 * 4) / 8 + 64);      /* room for the worst case: 13 + 64 bits a value */ bw.b = (u8 *)al(bw.cap); bw.n = 0; bw.na = 0; bw.acc = 0; if (!bw.b) return;
  if (K == 1) { for (i = 0; i < n; i++) bput(&bw, lat[i] - bins[0].lo, bins[0].ob); bflush(&bw); wbytes(w, bw.b, bw.n); AP = mark; return; }
  {
    int *start; u16 *sym, *slots; int *fill; u16 *ebits; u8 *enb; u32 xs[4];
    for (k = 0; k < K; k++) wvi(w, (u64)(wt[k] - 1));
    sym = (u16 *)al((u64)T * 2); slots = (u16 *)al((u64)T * 2); start = (int *)al((u64)(K + 1) * 4); fill = (int *)al((u64)K * 4);
    ebits = (u16 *)al((u64)n * 2); enb = (u8 *)al(n); if (!sym || !slots || !start || !fill || !ebits || !enb) return;
    { u32 step = (T >> 1) + (T >> 3) + 3, mask = T - 1, p = 0, s; int c; for (s = 0; s < K; s++) for (c = 0; c < wt[s]; c++) { sym[p] = (u16)s; p = (p + step) & mask; } }
    start[0] = 0; for (k = 0; k < K; k++) { start[k + 1] = start[k] + wt[k]; fill[k] = 0; }
    for (i = 0; i < T; i++) { u32 s = sym[i]; slots[start[s] + fill[s]++] = (u16)i; }
    xs[0] = xs[1] = xs[2] = xs[3] = T;
    { /* per bin in one 64-bit entry: the state from which one more bit is needed (low 32 bits), the base bit count, the slot offset + T; 4 states in registers */
      u64 *E = (u64 *)al((u64)K * 8);
      if (!E) return;
      for (k = 0; k < K; k++) { u32 ws = wt[k] > 0 ? (u32)wt[k] : 1, nb0 = L - bl(ws); E[k] = (u64)((2 * ws) << nb0) | (u64)nb0 << 32 | (u64)(u32)(start[k] - (int)ws + (int)T) << 40; }
      TP(9) tans(n, idx, E, slots - T, T, ebits, enb, xs); TQ
    }
    for (k = 0; k < 4; k++) bput(&bw, xs[k] - T, L);
    { /* the batches with the writer in locals (a store into the buffer cannot alias them); room checked once a batch */
      u64 acc = bw.acc; u32 na = bw.na; u8 *op = bw.b + bw.n, *oe = bw.b + bw.cap; u32 mob = 0;
      for (k = 0; k < K; k++) if (bins[k].ob > mob) mob = bins[k].ob;
#define PUT(V, NB) { u32 nb2_ = (NB), adv_; acc |= (u64)(V) << na; na += nb2_; __builtin_memcpy(op, &acc, 8); adv_ = na >> 3; op += adv_; acc >>= adv_ * 8; na &= 7; }
      for (i = 0; i < n; i += 256) {
        u32 e = n - i < 256 ? n : i + 256, q;
        if (op + (((u64)(e - i) * (L + 1 + mob) + 7) >> 3) + 8 > oe) { OOM = 1; break; }      /* at most L + 1 + the widest offset bits a value, and the 8-byte store */
        for (q = i; q + 4 <= e; q += 4) {      /* 4 state bit groups at once (at most 4 * 13 bits): the same bits, fewer steps */
          u32 n0 = enb[q], n1 = enb[q + 1], n2 = enb[q + 2], n3 = enb[q + 3];
          u64 v = (u64)ebits[q] | (u64)ebits[q + 1] << n0 | (u64)ebits[q + 2] << (n0 + n1) | (u64)ebits[q + 3] << (n0 + n1 + n2);
          PUT(v, n0 + n1 + n2 + n3)
        }
        for (; q < e; q++) PUT(ebits[q], enb[q])
        if (mob <= 14) for (q = i; q + 4 <= e; q += 4) {      /* narrow offsets: 4 at once */
          const BIN *b0 = &bins[idx[q]], *b1 = &bins[idx[q + 1]], *b2 = &bins[idx[q + 2]], *b3 = &bins[idx[q + 3]]; u32 o0 = b0->ob, o1 = b1->ob, o2 = b2->ob;
          u64 v = (lat[q] - b0->lo) | (lat[q + 1] - b1->lo) << o0 | (lat[q + 2] - b2->lo) << (o0 + o1) | (lat[q + 3] - b3->lo) << (o0 + o1 + o2);
          PUT(v, o0 + o1 + o2 + b3->ob)
        }
        else if (mob <= 28) for (q = i; q + 2 <= e; q += 2) {      /* 2 at once */
          const BIN *b0 = &bins[idx[q]], *b1 = &bins[idx[q + 1]]; u32 o0 = b0->ob;
          u64 v = (lat[q] - b0->lo) | (lat[q + 1] - b1->lo) << o0;
          PUT(v, o0 + b1->ob)
        }
        else q = i;
        for (; q < e; q++) { const BIN *bn = &bins[idx[q]]; u64 v = lat[q] - bn->lo; u32 ob = bn->ob; if (ob > 32) { PUT((u32)v, 32) PUT((u32)(v >> 32), ob - 32) } else PUT((u32)v, ob) }
      }
#undef PUT
      bw.acc = acc; bw.na = na; bw.n = (u32)(op - bw.b);
    }
    bflush(&bw); wbytes(w, bw.b, bw.n);
  }
  AP = mark;
}

/* ------------------------------------------------ v3.js: latents of a page of whole numbers */
static inline u64 gcd2(u64 a, u64 b) {      /* binary gcd: no division */
  u32 k; if (!a) return b; if (!b) return a;
  k = (u32)__builtin_ctzll(a | b); a >>= __builtin_ctzll(a);
  do { b >>= __builtin_ctzll(b); if (a > b) { u64 t = a; a = b; b = t; } b -= a; } while (b);
  return a << k;
}
/* latent i of a way (0 plain, 1 delta, 2 delta order 2) before dividing by g; the arrays are only made for the chosen way */
static inline u64 lv0(const i64 *d, int mode, i64 off, u32 i) {
  return mode == 0 ? (u64)(d[i] - off) : mode == 1 ? (u64)((d[i + 1] - d[i]) - off) : (u64)(((d[i + 2] - d[i + 1]) - (d[i + 1] - d[i])) - off);
}
/* exact division and divisibility by g without dividing: g = godd * 2^t, godd's inverse mod 2^64 (Granlund and Montgomery) */
typedef struct { u64 g, inv, lim; u32 t; } DIVR;
static DIVR divr(u64 g) { DIVR r; u64 o, x; int k; r.g = g; r.t = (u32)__builtin_ctzll(g); o = g >> r.t; x = o; for (k = 0; k < 5; k++) x *= 2 - o * x; r.inv = x; r.lim = ~0ull / o; return r; }
static inline int dvs(const DIVR *r, u64 x) { return (x & ((1ull << r->t) - 1)) == 0 && (x >> r->t) * r->inv <= r->lim; }
static inline u64 dvx(const DIVR *r, u64 x) { return (x >> r->t) * r->inv; }      /* x / g when g divides x */
static u64 *makeW(const i64 *d, int mode, i64 off, u64 g, u32 nl) {
  u64 *l = (u64 *)al((u64)nl * 8 + 8); u32 i; if (!l) return 0;
  if (g > 1) { DIVR r = divr(g); for (i = 0; i < nl; i++) l[i] = dvx(&r, lv0(d, mode, off, i)); } else for (i = 0; i < nl; i++) l[i] = lv0(d, mode, off, i);
  return l;
}
static inline void gstep(u64 *g, DIVR *r, u64 x) { if (*g == 1 || (*g && dvs(r, x))) return; *g = gcd2(x, *g); if (*g > 1) *r = divr(*g); }
static double estW(const i64 *d, int mode, i64 off, u32 nl) {      /* est() of the way's latents divided by the gcd of only the places it looks at (as bt.js estG) */
  u8 *mark = AP; double r; u32 st = 1, m, k; u64 *sm, g = 0;
  if (nl <= 1) return 4;
  if (nl <= SE) { m = nl; sm = makeW(d, mode, off, 1, nl); if (!sm) return 1e300; }
  else {
    st = (nl + SE - 1) / SE; m = (nl + st - 1) / st; sm = (u64 *)al((u64)m * 8); if (!sm) return 1e300;
    { const u32 *ix = sidx(nl, SE, &m); if (mode == 0) for (k = 0; k < m; k++) sm[k] = (u64)(d[ix[k]] - off); else for (k = 0; k < m; k++) sm[k] = lv0(d, mode, off, ix[k]); }
  }
  { DIVR q; q.g = 0; for (k = 0; k < m && g != 1; k++) gstep(&g, &q, sm[k]); }      /* a divisibility test first: no gcd while g divides */
  if (g > 1) { DIVR q = divr(g); for (k = 0; k < m; k++) sm[k] = dvx(&q, sm[k]); }
  r = nl <= SE ? (double)chooseBins(sm, m, UE, 0, 0, 0) / 2048 + 4 : (double)chooseBins(sm, m, UE, 0, 0, 0) * ((double)nl / (double)m) / 2048 + 4;
  AP = mark; return r;
}
#ifdef V3PROF
static double estWP(const i64 *d, int mode, i64 off, u32 nl) { double r; TP(7) r = estW(d, mode, off, nl); TQ return r; }
#define estW(a, b, c, d) estWP(a, b, c, d)
#endif
typedef struct { i64 mn, dm, dX, m2; } ST;      /* the smallest value, smallest and largest difference, smallest second difference */
#define ST_INIT { 0x7fffffffffffffffll, 0x7fffffffffffffffll, -0x7fffffffffffffffll - 1, 0x7fffffffffffffffll }
/* inside a loop that has just written a[i]: the part of the statistics from place i >= 2 (places 0 and 1 are added after, by ST_END) */
#define ST_ADD(S, a, i) { i64 w_ = (a)[i], f_ = w_ - st_p1, s_ = f_ - st_pf; if ((i) >= 2) { st_mn = w_ < st_mn ? w_ : st_mn; st_dm = f_ < st_dm ? f_ : st_dm; st_dX = f_ > st_dX ? f_ : st_dX; st_m2 = s_ < st_m2 ? s_ : st_m2; } st_pf = f_; st_p1 = w_; }
/* the loop keeps the statistics in locals (a struct whose address is taken lives in memory: a load and a store per value) */
#define ST_LOAD(S) { st_mn = S.mn; st_dm = S.dm; st_dX = S.dX; st_m2 = S.m2; st_p1 = 0; st_pf = 0; }
#define ST_SAVE(S) { S.mn = st_mn; S.dm = st_dm; S.dX = st_dX; S.m2 = st_m2; }
#define ST_END(S, a, n) { if ((n) >= 1 && (a)[0] < S.mn) S.mn = (a)[0]; if ((n) >= 2) { i64 f_ = (a)[1] - (a)[0]; if ((a)[1] < S.mn) S.mn = (a)[1]; if (f_ < S.dm) S.dm = f_; if (f_ > S.dX) S.dX = f_; } }
#define latc(d, n) latcS(d, n, 0)
static LAT latcS(const i64 *d, u32 n, const ST *st) {      /* st: the statistics, already found by the loop that made d */
  LAT best; i64 mn = 0x7fffffffffffffffll, dm = 0x7fffffffffffffffll, dX = -0x7fffffffffffffffll - 1, m2 = 0x7fffffffffffffffll; u32 i; int bm = 0; i64 boff;
  u64 g0 = 0, g1 = 0, g2 = 0; DIVR r0, r1, r2; i64 df0 = n > 1 ? d[1] - d[0] : 0, s20 = n > 2 ? (d[2] - d[1]) - df0 : 0;
  r0.g = r1.g = r2.g = 0;
  /* the smallest value, the smallest and largest difference, the smallest second difference (first two places peeled, so the loop has no branches) */
  if (st) { mn = st->mn; dm = st->dm; dX = st->dX; m2 = st->m2; }
  else {
  if (n >= 1) mn = d[0];
  if (n >= 2) { if (d[1] < mn) mn = d[1]; dm = dX = d[1] - d[0]; }
  for (i = 2; i < n; i++) {
    i64 v = d[i], df = v - d[i - 1], s2 = df - (d[i - 1] - d[i - 2]);
    mn = v < mn ? v : mn; dm = df < dm ? df : dm; dX = df > dX ? df : dX; m2 = s2 < m2 ? s2 : m2;
  } }
  /* each way's gcd (the gcd of v - min equals the gcd of v - first, so no min is needed), in blocks of 64 checked without branches;
     only a block holding a value g does not divide is walked one by one; stops at 1 */
#define GCDW(G, R, FROM, X) { u32 b0_; for (b0_ = FROM; b0_ < n && G != 1; b0_ += 64) { u32 e_ = b0_ + 64 < n ? b0_ + 64 : n, j_; u64 bad_ = 0; \
      if (G) { for (j_ = b0_; j_ < e_; j_++) { u64 x_; X(j_, x_); bad_ |= (x_ & ((1ull << R.t) - 1)) | (u64)((x_ >> R.t) * R.inv > R.lim); } if (!bad_) continue; } \
      for (j_ = b0_; j_ < e_ && G != 1; j_++) { u64 x_; X(j_, x_); gstep(&G, &R, x_); } } }
#define X0(j, x) { i64 v_ = d[j]; x = v_ >= d[0] ? (u64)(v_ - d[0]) : (u64)(d[0] - v_); }
#define X1(j, x) { i64 v_ = d[j] - d[j - 1]; x = v_ >= df0 ? (u64)(v_ - df0) : (u64)(df0 - v_); }
#define X2(j, x) { i64 v_ = (d[j] - d[j - 1]) - (d[j - 1] - d[j - 2]); x = v_ >= s20 ? (u64)(v_ - s20) : (u64)(s20 - v_); }
  best.sm = 1; best.n = n; best.mode = 0; best.base = mn; best.dmin = 0; best.d1 = 0; best.lat = 0;
  best.est = estW(d, 0, mn, n); boff = mn;
  if (n > 1) {
    u64 dx = (u64)(dX - dm);
    best.sm = dx <= (1ull << 50);
    if (dx <= MAXL) {
      double e1 = estW(d, 1, dm, n - 1);
      if (e1 < best.est) { best.mode = 1; best.base = d[0]; best.dmin = dm; best.n = n - 1; best.est = e1; bm = 1; boff = dm; }
      if (dx > (1ull << 50) || best.mode != 1) goto done;      /* second differences only when first differences already helped */
    } else goto done;
  }
  if (n > 2) {
    double e2 = estW(d, 2, m2, n - 2);
    if (e2 + 8 < best.est) { best.mode = 2; best.base = d[0]; best.dmin = m2; best.d1 = d[1] - d[0]; best.n = n - 2; best.est = e2; bm = 2; boff = m2; }
  }
done:      /* the exact gcd, for the chosen way only */
  if (bm == 0) { GCDW(g0, r0, 1, X0) best.g = g0 ? g0 : 1; }
  else if (bm == 1) { GCDW(g1, r1, 2, X1) best.g = g1 ? g1 : 1; }
  else { GCDW(g2, r2, 3, X2) best.g = g2 ? g2 : 1; }
#undef GCDW
#undef X0
#undef X1
#undef X2
  best.lat = 0; best.src = d; best.off = boff;
  return best;
}

#define LBP 8192u      /* lookback prefix (as v3.js) */
/* ------------------------------------------------ ALP */
static int alpTry(double x, u32 e, u32 f, int dv, double *out) {
  double d = rnd(x * F10[e] / F10[f]);
  if (fab(d) > MAXI) return 0;
  if ((dv ? d * F10[f] / F10[e] : d * F10[f] * IF10[e]) == x && !negz(x)) { *out = d; return 1; }
  return 0;
}
static void alpParams(const double *a, u32 n, u32 *eo, u32 *fo) {
  u32 step = n / 32 > 1 ? n / 32 : 1, ns = 0, i, e, f; double s[32], bc = 1e18; u32 be = 0, bf = 0;
  for (i = 0; i < n && ns < 32; i += step) s[ns++] = a[i];
  for (e = 0; e <= 18; e++) for (f = 0; f <= e; f++) {
    double c = 0, prev = 0, d; u32 ex = 0;
    for (i = 0; i < ns; i++) { if (!alpTry(s[i], e, f, 0, &d)) ex++; else { c += bl((u64)fab(d - prev)); prev = d; } if (c + ex * 80 >= bc) break; }      /* the cost only grows: stop once it cannot be the smallest */
    if (i < ns) continue;
    c += ex * 80; if (c < bc) { bc = c; be = e; bf = f; }
  }
  *eo = be; *fo = bf;
}


/* ------------------------------------------------ pages */
typedef struct { u8 *b; u32 n; } BUF;
static const double *AEX; static u32 AEN, AEE, AEF; static int ALPC;      /* the ALP exponents ipAlp() found for the page AEX (n AEN), for plan0() of the same page (ALPC set just before that call) */
static int HINT = -1, NOLB = 0, DSKIP = 0;      /* DSKIP: planRuns() of x just failed on a part of x that never falls (or never rises) with more than n/8 + 1 runs, so planDict() would fail too (n/8 different values) */
 static double PCAP = 1e300;
static struct { const double *x; u32 n, R, e, f, em; const u32 *st; const u8 *okm, *okd; const double *dm; } SH;      /* the decimals of the values of short runs (plan0 with NOLB), kept for plan0 of the whole page: the same e and f give the same answers value by value, so they are copied run by run, not worked out again */
      /* PCAP: the cap of plan0() in src/v3.js, for the next top call only */      /* HINT: the kind that won the page before (v3_enc), or -2 for the values of short runs, as hint in planPage() of src/v3.js */
struct PLAN_; static void planPage(const double *x, u32 n, struct PLAN_ *best, const LAT *known);
static BUF writePlan(const struct PLAN_ *p);
static BUF bufOf(WR *w) { BUF r; r.b = w->b; r.n = w->n; return r; }
static u32 capFor(u32 n) { return 16 * n + 65536; }

typedef struct PLAN_ {        /* a planned way of writing a page: its estimated size, and what writing it needs */
  int kind; double est;
  const double *x; const i64 *xi; u32 n;
  /* kind 0/1/5/7 */
  int ints; u32 e, f, dv, npos; u32 *pos; double *raw; LAT L; u64 mb; u64 *rr; i64 *qb; LAT Ln; u64 *dist; u32 nn;
  /* kind 3 / 6 */
  u32 D; struct PLAN_ *sub; u64 *ix;
  /* kind 9: the page written at planning time */
  u8 *wb; u32 wn;
} PLAN;

static int planDict(const double *x, u32 n, PLAN *p, const PLAN *rn) {      /* rn: the runs of x (planRuns), counted run by run: the same plan, fewer lookups */
  u32 i, D, *cnt, *id, *tb, mask, c = 16, size = 0; double *keys; u32 *ord; u64 *kb2;      /* the table holds 1 + the key's number: 4 bytes a slot */
  while (c < (n / 8 + 2) * 2) c <<= 1; mask = c - 1; tb = (u32 *)al((u64)c * 4); if (!tb) return 0; memset(tb, 0, (u64)c * 4);
  kb2 = (u64 *)al((u64)(n / 8 + 2) * 8); if (!kb2) return 0;
  cnt = (u32 *)al((u64)(n / 8 + 2) * 4); keys = (double *)al((u64)(n / 8 + 2) * 8); id = (u32 *)al((u64)n * 4 + 4); if (!cnt || !keys || !id) return 0;
  { u32 m = rn ? rn->D : n; const double *xs = rn ? rn->x : x;
  for (i = 0; i < m; i++) {
    double k = xs[i]; u32 s, w = rn ? (u32)rn->ix[i] + 1 : 1;
    if ((int)(k != k) | (int)(bits(k) == 0x8000000000000000ull)) return 0;
    { u64 kk = bits(k), z = kk * 0x9E3779B97F4A7C15ull; u32 e; s = (u32)(z >> 40) & mask;
      while ((e = tb[s]) != 0 && kb2[e - 1] != kk) s = (s + 1) & mask;
      if (!e) { if ((double)size >= (double)n / 8) return 0; tb[s] = size + 1; kb2[size] = kk; keys[size] = k; cnt[size] = w; id[i] = size; size++; }
      else { id[i] = e - 1; cnt[e - 1] += w; } }
  } }
  D = size; ord = (u32 *)al((u64)D * 4); if (!ord) return 0;
  for (i = 0; i < D; i++) ord[i] = i;
  { /* most used first, then the smaller value (merge sort, stable) */
    u32 *tmp = (u32 *)al((u64)D * 4), w2, a; if (!tmp) return 0;
    for (w2 = 1; w2 < D; w2 *= 2) {
      for (a = 0; a < D; a += 2 * w2) {
        u32 m = a + w2 < D ? a + w2 : D, e = a + 2 * w2 < D ? a + 2 * w2 : D, l = a, r = m, o = a;
        while (l < m && r < e) { u32 L2 = ord[l], R2 = ord[r]; int le = cnt[L2] > cnt[R2] || (cnt[L2] == cnt[R2] && keys[L2] <= keys[R2]); tmp[o++] = le ? ord[l++] : ord[r++]; }
        while (l < m) tmp[o++] = ord[l++]; while (r < e) tmp[o++] = ord[r++];
      }
      for (a = 0; a < D; a++) ord[a] = tmp[a];
    }
  }
  { double *sk = (double *)al((u64)D * 8); u32 *rank = (u32 *)al((u64)D * 4); u64 *ix = (u64 *)al((u64)n * 8); if (!sk || !rank || !ix) return 0;
    for (i = 0; i < D; i++) { sk[i] = keys[ord[i]]; rank[ord[i]] = i; }
    if (rn) { u32 r, o = 0, j, w, v; for (r = 0; r < rn->D; r++) { v = rank[id[r]]; w = (u32)rn->ix[r] + 1; for (j = 0; j < w; j++) ix[o++] = v; } }
    else for (i = 0; i < n; i++) ix[i] = rank[id[i]];
    p->sub = (PLAN *)al(sizeof(PLAN)); if (!p->sub) return 0; planPage(sk, D, p->sub, 0); if (OOM) return 0;
    p->kind = 3; p->D = D; p->ix = ix; p->n = n; p->est = p->sub->est + est(ix, n) + 8;
  }
  return 1;
}
#ifdef V3PROF
static int planDictP(const double *x, u32 n, PLAN *p, const PLAN *rn) { int r; TP(2) r = planDict(x, n, p, rn); TQ return r; }
#define planDict(a, b, c, d) planDictP(a, b, c, d)
#endif
static int planRuns(const double *x, const i64 *di, u32 n, PLAN *p, u32 q, double bound) {      /* di set (x not): the whole numbers of a multiples page; q: the shortest average run; bound >= 0: give up when the run lengths alone cost that much (as v3.js) */
  double el;
  double *vals = (double *)al((u64)(n / 2 + 2) * 8); u64 *lens = (u64 *)al((u64)(n / 2 + 2) * 8); u32 R = 0, i = 0;
  if (!vals || !lens) return 0;
  DSKIP = 0;
  { u32 c = 1, b, j; for (b = 1; b < n; b += 256) {      /* count the runs first without branches (too many runs: same answer, found sooner) */
      u32 e = b + 256 < n ? b + 256 : n;
      if (di) for (j = b; j < e; j++) c += di[j] != di[j - 1]; else for (j = b; j < e; j++) { double u = x[j], v = x[j - 1]; c += (bits(u) != bits(v)) & !((u != u) & (v != v)); }
      if ((u64)c * q > n) {
        if (!di && q == 4 && (double)c > (double)n / 8 + 1) { u32 a = 1, z = 1; for (j = 1; j < e && (a | z); j++) { a &= !(x[j] < x[j - 1]); z &= !(x[j] > x[j - 1]); } DSKIP = a | z; }      /* values 0 to e never fall (or never rise; NaN and -0 aside, which the dictionary refuses anyway): every run a new value. Other data stops within a few values */
        return 0; } } }
  u32 *st = (u32 *)al((u64)(n / 2 + 3) * 4); if (!st) return 0;
  { u32 j, k = 1;      /* where each run starts, without branches (the count above already checked the number of runs) */
    st[0] = 0;
    if (di) for (j = 1; j < n; j++) { st[k] = j; k += di[j] != di[j - 1]; }
    else for (j = 1; j < n; j++) { double u = x[j], v = x[j - 1]; st[k] = j; k += (bits(u) != bits(v)) & !((u != u) & (v != v)); }
    R = k; st[R] = n;
    if (di) for (i = 0; i < R; i++) { vals[i] = (double)di[st[i]]; lens[i] = st[i + 1] - st[i] - 1; }
    else for (i = 0; i < R; i++) { vals[i] = x[st[i]]; lens[i] = st[i + 1] - st[i] - 1; } }
  el = est(lens, R); if (bound >= 0 && el + 8 + bound * 1.5 * (double)R / (double)n >= bound) return 0;
  p->sub = (PLAN *)al(sizeof(PLAN)); if (!p->sub) return 0; HINT = (u64)R * 4 > n ? -2 : -1; SH.x = 0; SH.okm = 0; planPage(vals, R, p->sub, 0); if (OOM) return 0;
  if (SH.okm && !di) { SH.x = x; SH.n = n; SH.R = R; SH.st = st; }      /* short runs: the values the light way, as v3.js */
  p->kind = 6; p->D = R; p->ix = lens; p->n = n; p->x = vals; p->est = p->sub->est + el + 8;
  return 1;
}
#ifdef V3PROF
static int planRunsP(const double *x, const i64 *di, u32 n, PLAN *p, u32 q, double bound) { int r; TP(1) r = planRuns(x, di, n, p, q, bound); TQ return r; }
#define planRuns(a, b, c, d, e, f) planRunsP(a, b, c, d, e, f)
#endif
/* b divides v (|v| below 2^54): the remainder from a quotient guessed with one multiply, off by at most 1, without a 64-bit division */
static inline int divisible(i64 v, i64 b, double ib) { i64 t = toi((double)v * ib), r = v - t * b; r += r < 0 ? b : 0; r -= r >= b ? b : 0; return r == 0; }
static void plan0(const double *x, u32 n, PLAN *p, const LAT *known) {      /* known: the latents of these values, already chosen (the multiples of kind 7) */
  int usec = ALPC; u32 i, e0n = ~0u; i64 *d; double tot, xc; ST sd = ST_INIT; int sdok = 0; i64 st_mn, st_dm, st_dX, st_m2, st_p1, st_pf; double cap = PCAP, capT; int shr = SH.x == x && SH.n == n; PCAP = 1e300; SH.x = 0;
  ALPC = 0; p->x = x; p->xi = known ? known->src : 0; p->n = n; p->ints = 1; p->e = p->f = p->dv = 0; p->npos = 0; p->mb = 0; p->nn = 0; p->kind = 0;
  p->pos = (u32 *)al((u64)n * 4 + 4); p->raw = (double *)al((u64)n * 8 + 8); d = known ? (i64 *)known->src : (i64 *)al((u64)n * 8 + 8);      /* known: the whole numbers as they are, no copy */
  if (!p->pos || !p->raw || !d) { p->kind = 2; p->est = 1 + 8.0 * n; return; }
  /* whole values, with the others as exceptions (alpTry with 10^0): no exceptions means whole numbers. One pass; stopped once most values so far are exceptions */
  if (!known) { i64 lst = 0; u32 np = 0; ST_LOAD(sd)
    for (i = 0; i < n; i++) { double v = x[i]; if ((int)(fl(v) == v) & (int)(fab(v) <= MAXI) & (int)(bits(v) != 0x8000000000000000ull)) { lst = toi(v); d[i] = lst; } else { if (np * 2 > i + 32) break; p->pos[np] = i; p->raw[np] = v; np++; d[i] = lst; } ST_ADD(sd, d, i) }
    ST_SAVE(sd) p->ints = np == 0; e0n = i < n ? ~0u : np; if (i >= n) { ST_END(sd, d, n) sdok = 1; } }
  if (p->ints) { }
  else {
    double last = 0; u32 em = 0, ed = 0; u8 *okm = (u8 *)al(n); double *dm = (double *)al((u64)n * 8);
    if (!okm || !dm) { p->kind = 2; p->est = 1 + 8.0 * n; return; }
    if (usec) { p->e = AEE; p->f = AEF; } else alpParams(x, n, &p->e, &p->f);      /* the same answer ipAlp() found for this page */
    u8 *okd = (u8 *)al(n); if (!okd) { p->kind = 2; p->est = 1 + 8.0 * n; return; }
    if (p->e == 0 && e0n != ~0u) { p->npos = e0n; p->dv = 0; }      /* e = f = 0: the pass above, when it ran to the end */
    else if (p->e == 0) {      /* e = f = 0: whole values (alpTry with 10^0; dividing is the same, so no division): one pass */
      i64 lst = 0; u32 np = 0;
      for (i = 0; i < n; i++) { double v = x[i]; if ((int)(fl(v) == v) & (int)(fab(v) <= MAXI) & (int)(bits(v) != 0x8000000000000000ull)) { lst = toi(v); d[i] = lst; } else { p->pos[np] = i; p->raw[np] = v; np++; d[i] = lst; } }
      p->npos = np; p->dv = 0;
    }
    else { double fe = F10[p->e], ff = F10[p->f], ie = IF10[p->e];      /* both checks of alpTry from one rounding (the same d either way) */
      if (shr && SH.e == p->e && SH.f == p->f) { u32 r, j;      /* the values of short runs had the same e and f: their answers, copied run by run (a run is one value) */
        for (r = 0; r < SH.R; r++) { u8 a = SH.okm[r], b = SH.em ? SH.okd[r] : 1; double v = SH.dm[r]; u32 e2 = SH.st[r + 1]; for (j = SH.st[r]; j < e2; j++) { okm[j] = a; okd[j] = b; dm[j] = v; } em += (e2 - SH.st[r]) * !a; ed += (e2 - SH.st[r]) * !b; }
        if (!em) ed = 0; }
      else { shr = 0;
      if (p->f == 0) for (i = 0; i < n; i++) { double v = x[i], r = rnd(v * fe); int ok = (int)(fab(r) <= MAXI) & (int)(bits(v) != 0x8000000000000000ull); okm[i] = (u8)(ok & (int)(r * ie == v)); dm[i] = r; em += !okm[i]; }      /* f = 0: dividing by 1 and multiplying by 1 change nothing (the same bits), so both are left out */
      else for (i = 0; i < n; i++) { double v = x[i], r = rnd(v * fe / ff), t = r * ff; int ok = (int)(fab(r) <= MAXI) & (int)(bits(v) != 0x8000000000000000ull); okm[i] = (u8)(ok & (int)(t * ie == v)); dm[i] = r; em += !okm[i]; }
      if (em) for (i = 0; i < n; i++) { double v = x[i], r = dm[i], t = r * ff; int ok = (int)(fab(r) <= MAXI) & (int)(bits(v) != 0x8000000000000000ull); okd[i] = (u8)(ok & (int)(t / fe == v)); ed += !okd[i]; } }      /* the division check only when the multiply check missed some (no misses: division cannot have fewer) */
      if (NOLB) { SH.e = p->e; SH.f = p->f; SH.okm = okm; SH.okd = okd; SH.dm = dm; SH.em = em; } }      /* the values of short runs: their answers kept for the whole page (SH) */
    if (p->e != 0) { p->dv = ed < em ? 1 : 0;      /* division only when it saves exceptions */
    { ST s0 = ST_INIT; sd = s0; } ST_LOAD(sd)
    if (!p->dv) { for (i = 0; i < n; i++) { if (!okm[i]) { p->pos[p->npos] = i; p->raw[p->npos] = x[i]; p->npos++; d[i] = toi(last); } else { d[i] = toi(dm[i]); last = dm[i]; } ST_ADD(sd, d, i) } }
    else for (i = 0; i < n; i++) { if (!okd[i]) { p->pos[p->npos] = i; p->raw[p->npos] = x[i]; p->npos++; d[i] = toi(last); } else { d[i] = toi(dm[i]); last = dm[i]; } ST_ADD(sd, d, i) }
    ST_SAVE(sd) ST_END(sd, d, n) sdok = 1; }
    if (p->npos * 2 > n) { p->kind = 2; p->est = 1 + 8.0 * n; return; }
  }
  xc = 9.0 * p->npos + 8; capT = cap - xc; TW(4)
#define LIMT (tot < capT ? tot : capT)
  p->L = known && p->ints ? *known : latcS(d, n, sdok ? &sd : 0); tot = p->L.est;
  TW(5) { u32 bestK = 0, k;
    if (!known) for (k = 1; k <= 15; k++) { i64 b = (i64)F10[k];      /* no second level of multiples, as v3.js */ u32 c = 0; double ib = 1.0 / (double)b; for (i = 0; i < n; i += 16) c += (u32)divisible(d[i], b, ib); if ((double)c * 16 >= n * 0.6) bestK = k; else break; }
    if (bestK && p->L.sm) {      /* every d the same modulo 10^k: the multiples' latents equal d's (the same estimate), so kind 7 cannot win */
      i64 b = (i64)F10[bestK]; double ib = 1.0 / (double)b; for (i = 1; i < n; i++) if (!divisible(d[i] - d[0], b, ib)) break;
      if (i >= n) bestK = 0;
    }
    if (bestK) for (k = bestK; k == bestK; k--) {      /* only the best multiplier (training set: no size change; trying one less also cost a full pass) */
      i64 b = (i64)F10[k], *q = (i64 *)al((u64)n * 8); u64 *rr = (u64 *)al((u64)n * 8); LAT Lq; double re;
      if (!q || !rr) break;
      if (n > SE) { u8 *mk = AP; u32 m, j; const u32 *ix = sidx(n, SE, &m); u64 *sr = (u64 *)al((u64)m * 8); double ib = 1.0 / (double)b;      /* the remainders at est()'s sample places first: est(rr) is worked out from these alone, so a page where they already cost too much skips the full pass (the same choice) */
        if (!sr) break;
        for (j = 0; j < m; j++) { i64 v = d[ix[j]], t = toi((double)v * ib), r = v - t * b; r += r < 0 ? b : 0; r -= r >= b ? b : 0; sr[j] = (u64)r; }
        re = (double)chooseBins(sr, m, UE, 0, 0, 0) * ((double)n / (double)m) / 2048 + 4; AP = mk;
        if (!(re + 10 < LIMT)) break; }
      ST sq = ST_INIT; ST_LOAD(sq)
      { double ib = 1.0 / (double)b; for (i = 0; i < n; i++) { i64 v = d[i], t = toi((double)v * ib), r = v - t * b; t -= r < 0; r += r < 0 ? b : 0; t += r >= b; r -= r >= b ? b : 0; q[i] = t; rr[i] = (u64)r; ST_ADD(sq, q, i) } }      /* exact floor division: a guess from one multiply, off by at most 1, then fixed; with the statistics of q */
      ST_SAVE(sq) ST_END(sq, q, n)      /* exact floor division (as v3.js), by multiplying */
      if (n <= SE) re = est(rr, n);      /* larger pages: found above from the sample places */
      if (re + 10 < LIMT) { Lq = latcS(q, n, &sq);      /* the remainders alone cost more: the multiples cannot win (same choice, no latents work) */
        if (Lq.est + re + 10 < LIMT) { p->L = Lq; p->mb = (u64)b; p->rr = rr; p->qb = q; tot = Lq.est + re + 10; } }
    }
  }
  TW(6) if (!known && !NOLB) { u8 *mk3 = AP; u32 c = 16, mask, hits = 0, nn = 0, i0 = 0; u16 *le;      /* no lookback on the multiples page of kind 7 (as v3.js) */ u64 *dist = (u64 *)al((u64)n * 8); i64 *nv = (i64 *)al((u64)n * 8);
    int dir = 0; while (c < n * 2) c <<= 1; mask = c - 1;
    if (sdok && !(sd.dm >= 0 || sd.dX <= 0) && sd.dX < 4ll * n && -sd.dm < 4ll * n) { i64 mx = d[0]; for (i = 1; i < n; i++) mx = d[i] > mx ? d[i] : mx; if ((u64)(mx - sd.mn) < 4ull * n) { dir = 1; c = (u32)(mx - sd.mn) + 1; } }      /* a value span under 4n (a step that long rules it out without the pass) */
    le = (u16 *)al((u64)c * 2);      /* per slot, 2 bytes: last place (0xFFFF: empty); the key itself is d[place]; the last value is never stored */
#define LBSTEP for (; i < e3; i++) { u64 key = (u64)d[i], z = key * 0x9E3779B97F4A7C15ull; u32 p = (u32)(z >> 40) & mask, e; \
      while ((e = le[p]) != 0xFFFF && (u64)d[e] != key) p = (p + 1) & mask; \
      if (e != 0xFFFF && i - e <= 65535) { dist[i] = i - e; hits++; } else { dist[i] = 0; nv[nn++] = d[i]; } \
      if (i + 1 < n) le[p] = (u16)i; }
#define LBMONO for (; i < e3; i++) { if (i && d[i] == d[i - 1]) { dist[i] = 1; hits++; } else { dist[i] = 0; nv[nn++] = d[i]; } }      /* d never falls (or never rises): a value seen before is the one just before */
#define LBDIR for (; i < e3; i++) { u64 key = (u64)(d[i] - sd.mn); u32 e = le[key]; \
      if (e != 0xFFFF && i - e <= 65535) { dist[i] = i - e; hits++; } else { dist[i] = 0; nv[nn++] = d[i]; } \
      if (i + 1 < n) le[key] = (u16)i; }      /* short value span: the last place of each value straight from a table (the same answers as the hash) */
    if (dist && nv && le && n <= 65536) {
      int skip = 0, mono = sdok && (sd.dm >= 0 || sd.dX <= 0); u32 e3;
      if (!mono) memset(le, 0xFF, (u64)c * 2);
      if (n >= 2 * LBP) {      /* large page: the first LBP values first (as v3.js); the full pass then goes on from there */
        i = 0; e3 = LBP; if (mono) LBMONO else if (dir) LBDIR else LBSTEP
        if (hits * 8 < LBP) skip = 1;
        else { LAT Lp = latc(nv, nn); double sp = (Lp.est + est(dist, LBP) + 30) * n / LBP; skip = sp > LIMT * 1.05; }
        i0 = LBP;
      }
      if (!skip) {
        i = i0; e3 = n; if (mono) LBMONO else if (dir) LBDIR else LBSTEP
        if ((u64)hits * 8 >= n && nn) {
          LAT Ln = latc(nv, nn); double de = est(dist, n), sz = Ln.est + de + 30;
          if (sz < LIMT) { p->Ln = Ln; p->dist = dist; p->nn = nn; tot = sz; p->kind = 5; }
        }
      }
      if (p->kind != 5) AP = mk3;
    }
#undef LBSTEP
#undef LBMONO
#undef LBDIR
  }
  if (tot + xc >= 1 + 8.0 * n) { p->kind = 2; p->est = 1 + 8.0 * n; return; }
  p->est = tot + xc;
  if (p->kind != 5) p->kind = p->mb ? 7 : (p->ints ? 0 : 1);      /* 7 may still fall back to 0/1 when written */
}
#ifdef V3PROF
static void plan0P(const double *x, u32 n, PLAN *p, const LAT *known) { TP(3) plan0(x, n, p, known); TQ }
#define plan0(a, b, c, d) plan0P(a, b, c, d)
#endif
static void hdr(WR *w, const PLAN *p, u32 k) { wu8(w, k); if (k != 0 && k != 1) wu8(w, p->ints ? 0 : 1); if (!p->ints) { wu8(w, p->e | p->dv << 7); wu8(w, p->f); } }
static void exc(WR *w, const PLAN *p) { u32 k; i64 pq = -1; wvi(w, p->npos); for (k = 0; k < p->npos; k++) { wvi(w, (u64)((i64)p->pos[k] - pq - 1)); pq = p->pos[k]; wf64(w, p->raw[k]); } }
static void latHdr(WR *w, const LAT *L) { wu8(w, (u32)L->mode); wzi(w, L->base); wvi(w, L->g); wzi(w, L->dmin); if (L->mode == 2) wzi(w, L->d1); }
static u64 *latOf(const LAT *L) { return L->lat ? L->lat : makeW(L->src, L->mode, L->off, L->g, L->n); }
static BUF sublat(const u64 *lat, u32 n) { WR t = wnew(capFor(n)); if (t.b) encode(&t, lat, n); return bufOf(&t); }
static BUF writePlan(const PLAN *p) {
  u32 n = p->n, i; WR w;
  if (p->kind == 9) { BUF r; r.b = p->wb; r.n = p->wn; return r; }
  if (p->kind == 2) { w = wnew(1 + 8 * n + 16); if (!w.b) return bufOf(&w); wu8(&w, 2); if (p->x) for (i = 0; i < n; i++) wf64(&w, p->x[i]); else for (i = 0; i < n; i++) wf64(&w, (double)p->xi[i]); return bufOf(&w); }
  if (p->kind == 3 || p->kind == 6) {
    BUF sb = writePlan(p->sub), ib = sublat(p->ix, p->kind == 3 ? n : p->D);
    w = wnew(sb.n + ib.n + 32); if (!w.b) return bufOf(&w);
    wu8(&w, (u32)p->kind); wvi(&w, p->D); wvi(&w, sb.n); wbytes(&w, sb.b, sb.n); wvi(&w, ib.n); wbytes(&w, ib.b, ib.n);
    return bufOf(&w);
  }
  if (p->kind == 5) {
    BUF Lb = sublat(latOf(&p->Ln), p->Ln.n), db = sublat(p->dist, n);
    w = wnew(Lb.n + db.n + 12 * p->npos + 96); if (!w.b) return bufOf(&w);
    hdr(&w, p, 5); exc(&w, p); wvi(&w, p->nn); latHdr(&w, &p->Ln);
    wvi(&w, Lb.n); wbytes(&w, Lb.b, Lb.n); wvi(&w, db.n); wbytes(&w, db.b, db.n);
    return bufOf(&w);
  }
  {
    BUF rb = { 0, 0 }, Lb;
    if (p->mb) rb = sublat(p->rr, n);
    if (p->mb) {
      BUF qp; u32 mk = 0; PLAN *qq = (PLAN *)al(sizeof(PLAN));
      if (!qq) return rb;
      planPage(0, n, qq, &p->L);      /* the multiples straight from p->L.src (p->qb) */
      if (qq->est + 4 < p->L.est + 8) {
        qp = writePlan(qq);
        while (mk < 22 && F10[mk] != (double)p->mb) mk++;
        w = wnew(qp.n + rb.n + 12 * p->npos + 64); if (!w.b) return bufOf(&w);
        hdr(&w, p, 7); exc(&w, p); wu8(&w, mk); wvi(&w, qp.n); wbytes(&w, qp.b, qp.n); wvi(&w, rb.n); wbytes(&w, rb.b, rb.n);
        return bufOf(&w);
      }
    }
    Lb = sublat(latOf(&p->L), p->L.n);
    w = wnew(Lb.n + rb.n + 12 * p->npos + 96); if (!w.b) return bufOf(&w);
    hdr(&w, p, p->ints ? 0 : 1); latHdr(&w, &p->L); exc(&w, p);
    wvi(&w, Lb.n); wbytes(&w, Lb.b, Lb.n);
    if (p->mb) { u32 mk = 0; while (mk < 22 && F10[mk] != (double)p->mb) mk++; wu8(&w, mk); wvi(&w, rb.n); wbytes(&w, rb.b, rb.n); } else wu8(&w, 0);
    return bufOf(&w);
  }
}
#ifdef V3PROF
static BUF writePlanP(const PLAN *p) { BUF r; TP(10) r = writePlan(p); TQ return r; }
#define writePlan(a) writePlanP(a)
#endif
#define RUNQ 32u
#define DICTQ 32u

/* ------------------------------------------------ kind 9: context tables (planCtx, ctxCost, ipAlp and planIP of src/v3.js: the same choices and bytes).
   One set of bins for the page and IPC tANS tables; each value's bin is coded with the table that the bin of the value before names (its size group). */
#define CTXN 4096u
#define CTXC 4u
#define IPC 16u
#define IPL 8u      /* the largest table size: 2^8 places each (as src/v3.js) */
typedef struct { i64 a, b; } CC;
static inline u64 ab64(i64 v) { return v < 0 ? (u64)0 - (u64)v : (u64)v; }
static inline u32 vlen(u64 x) { return x < 128 ? 1 : x < 16384 ? 2 : x < 2097152 ? 3 : 4; }
static i64 NLG[2049]; static int NLGI;      /* c * lg(c) for the counts of a sample (at most 2,048 each), made once */
static i64 entS(const u32 *c, u32 kw) { u64 t = 0; i64 r = 0; u32 q; for (q = 0; q < kw; q++) { t += c[q]; r += NLG[c[q]]; } return t ? (i64)t * lg(t) - r : 0; }      /* the (sign, bit length) entropy in 1/256 bit of the first kw counts (each at most 2,048): the sum of c (lg t - lg c) is t lg t - the sum of c lg c, the same whole number */
/* the costs for a sample, in 1/256 bit: { (sign, bit length) entropy with CTXC size groups (of the value 1 or 4 back) + pen, without groups }, both plus the offset bits */
#define CJ (54u * 108u)
static u32 CJT[4 * CJ];      /* pair counts, kept all zero between calls (only the rows and columns used are cleared after each use) */
static void ctxFrom(u32 *Jw, u32 m, u32 mb, u64 off, i64 pen, CC *r) {      /* the costs from one table of pair counts (bit lengths up to mb), then its used part cleared */
  u32 G[CTXC * 132], T[132], h[54], g = 0, l, k, kw = 2 * mb + 2; u8 cut[54]; u64 acc = 0; i64 h1 = pen;
  for (g = 0; g < CTXC; g++) for (k = 0; k < kw; k++) G[g * 132 + k] = 0; for (k = 0; k < kw; k++) T[k] = 0; g = 0;
  for (l = 0; l <= mb; l++) { u32 t = 0; for (k = 0; k < kw; k++) t += Jw[l * 108 + k]; h[l] = t; }
  for (l = 0; l <= mb; l++) { cut[l] = (u8)g; acc += h[l]; if (acc * CTXC >= (u64)(g + 1) * m && g < CTXC - 1) g++; }
  for (l = 0; l <= mb; l++) { if (h[l]) for (k = 0; k < kw; k++) { u32 c = Jw[l * 108 + k]; G[cut[l] * 132 + k] += c; T[k] += c; Jw[l * 108 + k] = 0; } }
  if (off == ~0ull) { off = 0; for (k = 4; k < kw; k++) off += (u64)T[k] * ((k >> 1) - 1); }      /* the offset bits from the column counts (bit length b > 1: b - 1 bits each) */
  if (!NLGI) { u32 c; for (c = 1; c <= 2048; c++) NLG[c] = (i64)c * lg(c); NLGI = 1; }
  for (g = 0; g < CTXC; g++) h1 += entS(G + g * 132, kw);
  r->a = h1 + (i64)off * 256; r->b = entS(T, kw) + (i64)off * 256;
}
static void ctxClr(u32 *Jw, u32 mb) { u32 l, k; for (l = 0; l <= mb; l++) for (k = 0; k < 2 * mb + 2; k++) Jw[l * 108 + k] = 0; }      /* a table of pair counts not used, cleared */
/* the order from a sample of whole numbers (ctxPick in src/v3.js): of the orders passing the 97% bar 1 back and the 95% bar 4 back (as the pages code), the one with the lower cost 4 back; -1 when none.
   One pass counts the pairs 1 back and 4 back (the bit length 4 values back kept in the bytes of h0 and h1) for both orders */
typedef struct { u32 p0, p1, h0, h1, mb; u64 off0, off1; i64 prev; } CPS;
static inline void ctxAdd(CPS *z, i64 v) {      /* one value of the sample into the pair counts */
  u32 *J = CJT; i64 d = v - z->prev; u32 b0 = bl(ab64(v)), b1 = bl(ab64(d)), e0 = b0 * 2 + (v < 0), e1 = b1 * 2 + (d < 0); z->prev = v;
  J[z->p0 * 108 + e0]++; J[CJ + z->p1 * 108 + e1]++; J[2 * CJ + (z->h0 >> 24) * 108 + e0]++; J[3 * CJ + (z->h1 >> 24) * 108 + e1]++; z->h0 = z->h0 << 8 | b0; z->h1 = z->h1 << 8 | b1;
  z->mb = z->mb > b0 ? z->mb : b0; z->mb = z->mb > b1 ? z->mb : b1; z->p0 = b0; z->p1 = b1;
}
static int ctxEnd(const CPS *z, u32 m, i64 pen) {
  u32 *J = CJT, mb = z->mb; u64 off0 = z->off0, off1 = z->off1; CC c0, c1, a0, a1; int ok0, ok1;
  ctxFrom(J, m, mb, off0, pen, &c0); ctxFrom(J + CJ, m, mb, off1, pen, &c1);
  ok0 = (u64)c0.a * 100 <= (u64)c0.b * 97; ok1 = (u64)c1.a * 100 <= (u64)c1.b * 97;
  if (ok0) { ctxFrom(J + 2 * CJ, m, mb, off0, pen, &a0); ok0 = (u64)a0.a * 100 <= (u64)a0.b * 95; } else ctxClr(J + 2 * CJ, mb);
  if (ok1) { ctxFrom(J + 3 * CJ, m, mb, off1, pen, &a1); ok1 = (u64)a1.a * 100 <= (u64)a1.b * 95; } else ctxClr(J + 3 * CJ, mb);
  return ok1 && (!ok0 || a1.a <= a0.a) ? 1 : ok0 ? 0 : -1;
}
static int ctxPick(const i64 *x, u32 m, i64 pen) { CPS z = { 0, 0, 0, 0, 0, ~0ull, ~0ull, 0 }; u32 i; for (i = 0; i < m; i++) ctxAdd(&z, x[i]); return ctxEnd(&z, m, pen); }
/* decimals: whole numbers after ALP scaling, when 16 spread values have at most 2 decimals and 2,048 values in 16 spread runs show a clear win either way */
static int ipAlp(const double *x, u32 n, i64 *xi, u32 *eo, u32 *fo, u32 *dvo, int *soo) {
  u32 i, e, f, m0 = n < 1024 ? n : 1024; int dv; double q;      /* a 1,024-value sample (as src/v3.js) */
  for (i = 0; i < 16; i++) { double fr = x[i * (n >> 4)] * 100; if (fr != rnd(fr)) return 0; }
  alpParams(x, n, &e, &f); AEX = x; AEN = n; AEE = e; AEF = f;
  { u8 *mark = AP; i64 *s0 = (i64 *)al((u64)m0 * 8); if (!s0) return 0;
    u32 sst = n / 16, sr = m0 >> 4;
    for (i = 0; i < m0; i++) { double xv = x[(i / sr) * sst + i % sr]; if (!alpTry(xv, e, f, 1, &q) && !alpTry(xv, e, f, 0, &q)) { AP = mark; return 0; } s0[i] = toi(q); }
    *soo = ctxPick(s0, m0, (i64)((u64)CTXC * 51200 * m0 / n)); AP = mark;
    if (*soo < 0) return 0; }      /* the sample (16 runs spread over the page) shows no clear win either way, or the order from it */
  dv = 0; i = 0;
  if (!f) { double ie = IF10[e], pe = F10[e];      /* no second factor (x * 10^e / 1, d * 1 * 10^-e and d * 1 / 10^e as alpTry): the multiply check, then the division check only when it missed */
    for (; i < n; i++) { double xv = x[i], d = rnd(xv * pe); if (!(fab(d) <= MAXI / 2) || negz(xv)) return 0; if (d * ie != xv) break; xi[i] = toi(d); }
    if (i < n) { for (i = 0; i < n; i++) { double xv = x[i], d = rnd(xv * pe); if (!(fab(d) <= MAXI / 2) || negz(xv) || d / pe != xv) return 0; xi[i] = toi(d); } dv = 1; } }
  if (i < n) for (; dv <= 1; dv++) { for (i = 0; i < n; i++) { if (!alpTry(x[i], e, f, dv, &q) || fab(q) > MAXI / 2) break; xi[i] = toi(q); } if (i == n) break; }      /* converted on the way: multiplying first (it reads faster), as plan0 */
  if (dv > 1) return 0;
  *eo = e; *fo = f; *dvo = (u32)dv; return 1;
}
static int quant64(const u32 *cnt, u32 n, u32 K, u32 L, int *wt) {      /* quant() with 64-bit products (counts of pages up to 2^21 values) */
  u32 T = 1u << L, tot = 0, big = 0, k;
  for (k = 0; k < K; k++) { wt[k] = 0; if (cnt[k]) { u32 q = (u32)((u64)cnt[k] * T / n); wt[k] = q < 1 ? 1 : (int)q; tot += (u32)wt[k]; if (cnt[k] > cnt[big]) big = k; } }
  wt[big] += (int)T - (int)tot;
  if (wt[big] < 1) { int need = 1 - wt[big]; wt[big] = 1; while (need > 0) { u32 m = 0; for (k = 0; k < K; k++) if (wt[k] > wt[m]) m = k; if (wt[m] <= 1) return -1; wt[m]--; need--; } }
  return 0;
}
static int pickL9(const u32 *cnt, u32 n, u32 L0, u32 K, u32 *Lo) {      /* bt.js pickL: the table size */
  u8 *mark = AP; int *wt = (int *)al((u64)K * 4); u32 L, bL = L0, Lm = bl(K - 1) > 4 ? bl(K - 1) : 4; i64 bc;
  if (!wt || quant64(cnt, n, K, L0, wt)) return 1;
  bc = wcost(cnt, wt, K, L0);
  for (L = L0 - 1; L >= Lm; L--) { i64 c; if (quant64(cnt, n, K, L, wt)) return 1; c = wcost(cnt, wt, K, L); if (c > bc) break; bL = L; bc = c; }
  *Lo = bL; AP = mark; return 0;
}
static int planIP(const i64 *xs, u32 n, u32 ord, int isA, u32 e, u32 f, u32 dv, PLAN *p, i64 mn) {      /* xs: the whole numbers; ord 1 codes their differences (the first one as it is); mn: the smallest value coded */ u64 *lat, *lo, *mx, kh[64]; BIN *bins; u32 K, L, T, i, k, t, g, *cnt, *C2, nt[IPC], kmax = 0; u16 *idx; u8 *key, *CM, *ct, th[IPC - 1]; int *W; double bits; int big = n > 2 * S_;
  lat = (u64 *)al((u64)n * 8); bins = (BIN *)al((u64)(n < 4096 ? n : 4096) * sizeof(BIN) + 4096 * sizeof(BIN)); if (!lat || !bins) return 0;
  if (ord) { i64 pv = 0; for (i = 0; i < n; i++) { i64 a_ = xs[i]; lat[i] = (u64)(a_ - pv - mn); pv = a_; } } else for (i = 0; i < n; i++) lat[i] = (u64)(xs[i] - mn);      /* the differences made on the way (no copy of them) */
  if (big) sampleBins(lat, n, bins, &K, &L); else chooseBins(lat, n, 256, bins, &K, &L); if (OOM) return 0;
  idx = (u16 *)al((u64)n * 2); cnt = (u32 *)al((u64)K * 4); mx = (u64 *)al((u64)K * 8); lo = (u64 *)al(((u64)K + 4) * 8); if (!idx || !cnt || !mx || !lo) return 0;
  for (k = 0; k < K; k++) lo[k] = bins[k].lo; for (; k < K + 4; k++) lo[k] = ~0ull;
  if (binIdx(lat, n, lo, K, idx, cnt, big ? 0 : mx)) { OOM = 1; return 0; }
  { u32 j = 0; u16 *mp = (u16 *)al((u64)K * 2); if (!mp) return 0;      /* as encode(): widths from the values, empty bins dropped */
    for (k = 0; k < K; k++) { mp[k] = (u16)j; if (cnt[k]) { u64 hi = !big ? mx[k] : k + 1 < K && bins[k + 1].lo - 1 < SBMX ? bins[k + 1].lo - 1 : SBMX; bins[j].lo = bins[k].lo; bins[j].ob = (u8)bl(hi - bins[k].lo); cnt[j] = cnt[k]; j++; } }
    if (j < K) { K = j; for (i = 0; i < n; i++) idx[i] = mp[idx[i]]; } }
  if (K < 2) return 0;
  key = (u8 *)al(K); CM = (u8 *)al(K); ct = (u8 *)al(n); C2 = (u32 *)al((u64)IPC * K * 4); W = (int *)al((u64)IPC * K * 4); if (!key || !CM || !ct || !C2 || !W) return 0;
  for (k = 0; k < 64; k++) kh[k] = 0;
  for (k = 0; k < K; k++) { i64 c0 = mn + (i64)bins[k].lo + (bins[k].ob ? (i64)1 << (bins[k].ob - 1) : 0); key[k] = (u8)bl(ab64(c0)); kh[key[k]] += cnt[k]; }
  { u64 acc = 0; for (k = 0; k < IPC - 1; k++) th[k] = 255; g = 0;
    for (k = 0; k < 64; k++) { if (acc * IPC >= (u64)(g + 1) * n && g < IPC - 1) { th[g] = (u8)k; g++; } acc += kh[k]; } }
  for (k = 0; k < K; k++) { u32 q, c = 0; for (q = 0; q < IPC - 1; q++) c += key[k] >= th[q]; CM[k] = (u8)c; }
  for (i = 0; i < IPC * K; i++) C2[i] = 0;
  for (i = 0; i < n && i < 4; i++) { ct[i] = 0; C2[idx[i]]++; }
  for (; i < n; i++) { t = CM[idx[i - 4]]; ct[i] = (u8)t; C2[t * K + idx[i]]++; }
  for (t = 0; t < IPC; t++) { u32 s_ = 0; for (k = 0; k < K; k++) s_ += C2[t * K + k]; nt[t] = s_; }      /* the values in each context: its row of counts */
  for (t = 0; t < IPC; t++) { u32 kt = 0; for (k = 0; k < K; k++) kt += C2[t * K + k] != 0; if (kt > kmax) kmax = kt; }
  if (pickL9(cnt, n, L, K, &L)) return 0;
  if (L > IPL) L = IPL; if (L < bl(kmax - 1)) L = bl(kmax - 1); if (L < 4) L = 4; if (L > LMAX) return 0;
  bits = 4.0 * L + 64 + 8.0 * (IPC - 1);
  for (t = 0; t < IPC; t++) {
    int *w = W + t * K;
    if (!nt[t]) { bits += 8; continue; }
    if (quant64(C2 + t * K, nt[t], K, L, w)) return 0;
    for (k = 0; k < K; k++) { if (C2[t * K + k]) bits += (double)C2[t * K + k] * ((double)L - (double)lg((u64)w[k]) / 256); bits += 8.0 * vlen((u64)w[k]); }
  }
  { int *wg = (int *)al((u64)K * 4); double b0 = 0, b1 = 0; if (!wg || quant64(cnt, n, K, L, wg)) return 0;      /* the bits of the bins without and with the contexts */
    for (k = 0; k < K; k++) b0 += (double)cnt[k] * ((double)L - (double)lg((u64)wg[k]) / 256);
    for (t = 0; t < IPC; t++) if (nt[t]) for (k = 0; k < K; k++) if (C2[t * K + k]) b1 += (double)C2[t * K + k] * ((double)L - (double)lg((u64)W[t * K + k]) / 256);
    for (k = 0; k < K; k++) bits += (double)((u64)cnt[k] * bins[k].ob + 8 * (vlen(bins[k].lo) + 1));
    if ((b0 - b1) * 10 < bits) return 0; }      /* the contexts save under 10% of the page: not worth 16 tables (the other ways read faster) */
  p->est = bits / 8 + 16;
  /* writing */
  T = 1u << L;
  { u16 *SL = (u16 *)al((u64)IPC * T * 2), *sym = (u16 *)al((u64)T * 2); int *start = (int *)al((u64)(K + 1) * 4), *fill = (int *)al((u64)K * 4); u64 *E = (u64 *)al((u64)IPC * K * 8);
    u16 *eb = (u16 *)al((u64)n * 2); u8 *en = (u8 *)al(n); u32 xs[4]; BWR bw; WR w; u64 prev = 0;
    if (!SL || !sym || !start || !fill || !E || !eb || !en) return 0;
    for (t = 0; t < IPC; t++) {
      const int *wt = W + t * K; u32 step = (T >> 1) + (T >> 3) + 3, mask = T - 1, pp = 0, s; int c;
      if (!nt[t]) continue;
      for (s = 0; s < K; s++) for (c = 0; c < wt[s]; c++) { sym[pp] = (u16)s; pp = (pp + step) & mask; }
      start[0] = 0; for (k = 0; k < K; k++) { start[k + 1] = start[k] + wt[k]; fill[k] = 0; }
      for (i = 0; i < T; i++) { s = sym[i]; SL[t * T + start[s] + fill[s]++] = (u16)i; }
      for (k = 0; k < K; k++) {      /* a context with one bin holds all T places: no bits leave the state */
        u32 ws = wt[k] > 0 ? (u32)wt[k] : 1, nb0 = ws >= T ? 0 : L - bl(ws); E[t * K + k] = (u64)((2 * ws) << nb0) | (u64)nb0 << 32 | (u64)(u32)((int)(t * T) + start[k] - (int)ws + (int)T) << 40; }
    }
    xs[0] = xs[1] = xs[2] = xs[3] = T;
    for (i = n; i-- > 0;) { u64 e_ = E[ct[i] * K + idx[i]]; u32 X = xs[i & 3], nb_ = ((u32)(e_ >> 32) & 255) + (X >= (u32)e_); eb[i] = (u16)(X & ((1u << nb_) - 1)); en[i] = (u8)nb_; xs[i & 3] = (u32)SL[(u32)(e_ >> 40) + (X >> nb_) - T] + T; }
    bw.cap = (u32)(((u64)n * 80 + 64 * 4) / 8 + 64); bw.b = (u8 *)al(bw.cap); bw.n = 0; bw.na = 0; bw.acc = 0; if (!bw.b) return 0;
    for (k = 0; k < 4; k++) bput(&bw, xs[k] - T, L);
    { /* the batches as in encode(): the writer in locals, 4 state bit groups at once, narrow offsets 4 or 2 at once */
      u64 acc = bw.acc; u32 na = bw.na; u8 *op = bw.b + bw.n, *oe = bw.b + bw.cap; u32 mob = 0;
      for (k = 0; k < K; k++) if (bins[k].ob > mob) mob = bins[k].ob;
#define PUT(V, NB) { u32 nb2_ = (NB), adv_; acc |= (u64)(V) << na; na += nb2_; __builtin_memcpy(op, &acc, 8); adv_ = na >> 3; op += adv_; acc >>= adv_ * 8; na &= 7; }
      for (i = 0; i < n; i += 256) {
        u32 e2 = n - i < 256 ? n : i + 256, q;
        if (op + (((u64)(e2 - i) * (L + 1 + mob) + 7) >> 3) + 8 > oe) { OOM = 1; break; }
        for (q = i; q + 4 <= e2; q += 4) { u32 n0 = en[q], n1 = en[q + 1], n2 = en[q + 2], n3 = en[q + 3]; u64 v = (u64)eb[q] | (u64)eb[q + 1] << n0 | (u64)eb[q + 2] << (n0 + n1) | (u64)eb[q + 3] << (n0 + n1 + n2); PUT(v, n0 + n1 + n2 + n3) }
        for (; q < e2; q++) PUT(eb[q], en[q])
        if (mob <= 14) for (q = i; q + 4 <= e2; q += 4) {
          const BIN *b0 = &bins[idx[q]], *b1 = &bins[idx[q + 1]], *b2 = &bins[idx[q + 2]], *b3 = &bins[idx[q + 3]]; u32 o0 = b0->ob, o1 = b1->ob, o2 = b2->ob;
          u64 v = (lat[q] - b0->lo) | (lat[q + 1] - b1->lo) << o0 | (lat[q + 2] - b2->lo) << (o0 + o1) | (lat[q + 3] - b3->lo) << (o0 + o1 + o2);
          PUT(v, o0 + o1 + o2 + b3->ob)
        }
        else if (mob <= 28) for (q = i; q + 2 <= e2; q += 2) { const BIN *b0 = &bins[idx[q]], *b1 = &bins[idx[q + 1]]; u32 o0 = b0->ob; u64 v = (lat[q] - b0->lo) | (lat[q + 1] - b1->lo) << o0; PUT(v, o0 + b1->ob) }
        else q = i;
        for (; q < e2; q++) { const BIN *bn = &bins[idx[q]]; u64 v = lat[q] - bn->lo; u32 ob = bn->ob; if (ob > 32) { PUT((u32)v, 32) PUT((u32)(v >> 32), ob - 32) } else PUT((u32)v, ob) }
      }
#undef PUT
      bw.acc = acc; bw.na = na; bw.n = (u32)(op - bw.b);
    }
    bflush(&bw);
    w = wnew(bw.n + 64 + K * 12 + IPC * (1 + K * 3)); if (!w.b) return 0;
    wu8(&w, 9); wu8(&w, ord); wu8(&w, isA ? 1 : 0); if (isA) { wu8(&w, e | dv << 7); wu8(&w, f); } wzi(&w, mn); wvi(&w, K); wu8(&w, L);
    for (k = 0; k < K; k++) { wvi(&w, bins[k].lo - prev); prev = bins[k].lo + 1; wu8(&w, bins[k].ob); }
    for (k = 0; k < IPC - 1; k++) wu8(&w, th[k]);
    for (t = 0; t < IPC; t++) { wu8(&w, nt[t] ? 1 : 0); if (nt[t]) for (k = 0; k < K; k++) wvi(&w, (u64)W[t * K + k]); }
    wvi(&w, bw.n); wbytes(&w, bw.b, bw.n); if (OOM) return 0;
    p->kind = 9; p->n = n; p->wb = w.b; p->wn = w.n;
  }
  return 1;
}
/* a first look at 16 runs of 64 values spread over the page (ctxQuick in src/v3.js; 1,024 values gave the same choices as 2,048 on every test and held-out column): -1 when they show no clear win (no kind 9), else the order to use
   (the one of the two passing the 97% bar with the lower cost; the full screen is then skipped), or 2 when they are not all whole numbers (the full checks decide) */
static inline u32 keyD(double v) { u64 b = bits(v); u32 ex = (u32)(b >> 52) & 2047u; return (ex ? (ex - 1022u) * 2u : 0u) + (u32)(b >> 63); }      /* (sign, bit length) of a whole number held as a double, |v| < 2^52: bl(|v|) * 2 + (v < 0) from its bits (-0 is never passed) */
static int ctxQuick(const double *x, u32 n) {      /* the sample counted as it is read (as ctxAdd, with the keys taken from the doubles' bits: v - pv is exact, both whole and at most 2^50) */
  u32 st = n / 16, q, u, p0 = 0, p1 = 0, h0 = 0, h1 = 0, mb = 0, *J = CJT; double pv = 0; CPS z;
  for (q = 0; q < 16; q++) { const double *xr = x + q * st;
    for (u = 0; u < 64; u++) { double v = xr[u]; u32 e0, e1, b0, b1;
      if (!((int)(fl(v) == v) & (int)(fab(v) <= MAXI / 2) & !negz(v))) { u32 k; for (k = 0; k < 4; k++) ctxClr(CJT + k * CJ, mb); return 2; }      /* not all whole numbers: the counts so far cleared */
      e0 = keyD(v); e1 = keyD(v - pv); pv = v; b0 = e0 >> 1; b1 = e1 >> 1;
      J[p0 * 108 + e0]++; J[CJ + p1 * 108 + e1]++; J[2 * CJ + (h0 >> 24) * 108 + e0]++; J[3 * CJ + (h1 >> 24) * 108 + e1]++; h0 = h0 << 8 | b0; h1 = h1 << 8 | b1;
      mb = mb > b0 ? mb : b0; mb = mb > b1 ? mb : b1; p0 = b0; p1 = b1; } }
  z.p0 = p0; z.p1 = p1; z.h0 = h0; z.h1 = h1; z.mb = mb; z.off0 = ~0ull; z.off1 = ~0ull; z.prev = 0;
  return ctxEnd(&z, 1024, (i64)((u64)CTXC * 51200 * 1024 / n));
}
/* kind 9 when the screen shows a clear win (cost with groups at most 97% of the cost without), else 0 (p untouched, scratch given back) */
static int planCtx(const double *x, u32 n, PLAN *p) {
  int qo = ctxQuick(x, n), so; u8 *mark; i64 *xi, m0 = 0, m1 = 0, pv = 0; u32 i, e = 0, f = 0, dv = 0; PLAN q;
  if (qo < 0) return 0;
  mark = AP; xi = (i64 *)al((u64)n * 8); if (!xi) { AP = mark; return 0; }
  if (qo < 2) {      /* whole numbers in the first look, in the order it chose: whole numbers on the page go straight to planning (others take the decimal check) */
    for (i = 0; i < n; i++) { double v = x[i]; i64 a_, b_; if (!((int)(fl(v) == v) & (int)(fab(v) <= MAXI / 2) & !negz(v))) break; a_ = toi(v); b_ = a_ - pv; pv = a_; xi[i] = a_; if (!i) { m0 = a_; m1 = b_; } m0 = a_ < m0 ? a_ : m0; m1 = b_ < m1 ? b_ : m1; }      /* the smallest of each order on the way */
    if (i == n) { if (!planIP(xi, n, (u32)qo, 0, 0, 0, 0, &q, qo ? m1 : m0) || OOM) { AP = mark; return 0; } *p = q; return 1; }
  }
  if (!ipAlp(x, n, xi, &e, &f, &dv, &so) || so < 0) { AP = mark; return 0; }      /* decimals: whole numbers after ALP scaling, in the order from its sample */
  m0 = m1 = xi[0]; pv = xi[0]; for (i = 1; i < n; i++) { i64 a_ = xi[i], b_ = a_ - pv; pv = a_; m0 = a_ < m0 ? a_ : m0; m1 = b_ < m1 ? b_ : m1; }      /* the smallest of each order (the first difference is the first value) */
  if (!planIP(xi, n, (u32)so, 1, e, f, dv, &q, so ? m1 : m0) || OOM) { AP = mark; return 0; }
  *p = q; return 1;
}
static void planPage(const double *x, u32 n, PLAN *best, const LAT *known) {
  int hint = HINT; PLAN pr, pd; int hr, hd; const double *ax = 0; u32 ae = 0, af = 0;      /* read the hint before planRuns(), which plans its own sub-pages */
  AEX = 0; HINT = -1; if (hint == 5) { plan0(x, n, best, known); return; }      /* lookback won the page before: no runs, no dictionary */
  if (hint == -2) { NOLB = 1; plan0(x, n, best, known); NOLB = 0; return; }      /* the values of short runs: no recent values, no dictionary */
  hr = n >= 64 && planRuns(x, known ? known->src : 0, n, &pr, 4, -1);      /* known: x is not used (the whole numbers are known->src) */
  if (hr && (pr.D * RUNQ <= n || hint == 6)) { *best = pr; return; }      /* long runs win (or won the page before); skip the other ways */
  if (!known && hint != 6 && n >= CTXN) {      /* kind 9 on a clear win in the first look, when smaller than the runs above: the other ways are not tried */
    PLAN pc;
    int okc = planCtx(x, n, &pc); if (AEX == x && AEN == n) { ax = x; ae = AEE; af = AEF; }      /* the ALP exponents of this page, kept for plan0() below (sub-pages planned in between reset them) */
    if (OOM) return;
    if (okc && (!hr || pc.est < pr.est)) { *best = pc; return; }      /* smaller than the runs of 4 or more on average when those exist (as v3.js) */
  }
  hd = n >= 64 && !known && !(!hr && DSKIP) && planDict(x, n, &pd, hr ? &pr : 0);      /* the multiples page of kind 7 (known set): no dictionary, as v3.js */
  if (hd && n >= 16384 && pd.D * DICTQ <= n) { *best = hr && pr.est < pd.est ? pr : pd; return; }      /* few different values: skip the other ways */
  if (!hr && n >= 64 && !known && (hr = planRuns(x, 0, n, &pr, 2, -1))) PCAP = pr.est;      /* short runs first; their size caps the slower ways of plan0 (as v3.js) */
  if (hr && n >= 16384 && pr.D * 2u <= n) { *best = hd && pd.est < pr.est ? pd : pr; PCAP = 1e300; return; }      /* large page of runs: skip plan0 (as v3.js) */
  ALPC = ax == x && !known; AEE = ae; AEF = af; plan0(x, n, best, known);
  if (n >= 64 && best->est > 16) {
    if (hr && pr.est < best->est) *best = pr;
    if (hd && pd.est < best->est) *best = pd;
  }
}

/* the page split test of splitWorth() in src/v3.js, the same answer: 1 when the pieces of 16,384 values have value ranges on average 4 or more powers of two
   narrower than the whole page's (n <= 65,536). NaN is passed over by the comparisons as in JavaScript; an endless value means no. */
static int ex2(double r) { return (int)((bits(r) >> 52) & 2047) - 1023; }
EXPORT int v3_split(const double *x, u32 n) {
  const double INF = __builtin_inf(); double mn = INF, mx = -INF, rs[4]; u32 ns[4], q, qe, k = 0, i; i64 sum = 0; int ep, d;
  if (n > 65536) return 0;
  for (q = 0; q < n; q = qe) {
    double m1 = INF, m2 = -INF, a1 = INF, a2 = -INF, b1 = INF, b2 = -INF, c1 = INF, c2 = -INF; qe = q + 16384 < n ? q + 16384 : n;
    for (i = q; i + 4 <= qe; i += 4) {      /* 4 independent chains (the comparisons skip NaN in any order, so the answer is the same) */
      double v0 = x[i], v1 = x[i + 1], v2 = x[i + 2], v3 = x[i + 3];
      m1 = v0 < m1 ? v0 : m1; m2 = v0 > m2 ? v0 : m2; a1 = v1 < a1 ? v1 : a1; a2 = v1 > a2 ? v1 : a2;
      b1 = v2 < b1 ? v2 : b1; b2 = v2 > b2 ? v2 : b2; c1 = v3 < c1 ? v3 : c1; c2 = v3 > c2 ? v3 : c2;
    }
    for (; i < qe; i++) { double v = x[i]; m1 = v < m1 ? v : m1; m2 = v > m2 ? v : m2; }
    m1 = a1 < m1 ? a1 : m1; m1 = b1 < m1 ? b1 : m1; m1 = c1 < m1 ? c1 : m1; m2 = a2 > m2 ? a2 : m2; m2 = b2 > m2 ? b2 : m2; m2 = c2 > m2 ? c2 : m2;
    if (!(m1 > -INF && m2 < INF)) return 0;
    rs[k] = m2 - m1; ns[k++] = qe - q; if (m1 < mn) mn = m1; if (m2 > mx) mx = m2;
  }
  if (!(mx > mn)) return 0;
  ep = ex2(mx - mn);
  for (q = 0; q < k; q++) { d = rs[q] > 0 ? ep - ex2(rs[q]) : 16; sum += (i64)(d < 16 ? d : 16) * ns[q]; }
  return sum >= 4 * (i64)n;
}

/* x: n doubles; out: room for cap bytes. Returns the page length, or -1 when scratch or out is too small. */
EXPORT int v3_enc(const double *x, u32 n, u8 *out, u32 cap, u8 *scratch, u32 scap, int hint) {
  BUF b = { 0, 0 };
  AP = scratch; AE = scratch + scap; OOM = 0; HINT = hint; TP(0)
  { PLAN p; planPage(x, n, &p, 0); b = OOM ? b : writePlan(&p); }
  TQ if (OOM || !b.b || b.n > cap) return -1;
  memcpy(out, b.b, b.n);
  return (int)b.n;
}

/* fastRead pages (kind 10), byte for byte packedPage() in src/v3.js. x: n values; out: cap bytes; scr: scap bytes of working memory.
   Returns the page length, -1 when the page cannot be a fastRead page (the caller packs it the normal way), -2 when out or scr is too small. */
#define PB10 256u      /* values a fastRead block (PKB in src/v3.js) */
static double jround(double v) { double r = __builtin_floor(v); return v - r >= 0.5 ? r + 1 : r; }      /* Math.round */
static u32 pbl(double r) { u64 q; if (!(r >= 1)) return 0; if (r >= 18446744073709551616.0) return 65; q = (u64)r; return 64 - (u32)__builtin_clzll(q); }      /* bits to hold r (a whole number) */
static double pest(const double *Y, u32 n, u32 nx) {
  double c = nx * 9.0; u32 s, t, i;
  for (s = 0; s < n; s = t) { double a, b, d = 1.0 / 0.0, e = -1.0 / 0.0, p, bp, bd; t = n - s < PB10 ? n : s + PB10; a = b = Y[s];
    for (i = s; i < t; i++) { double v = Y[i]; if (v < a) a = v; if (v > b) b = v; if (i > s) { p = v - Y[i - 1]; if (p < d) d = p; if (p > e) e = p; } }
    bp = pbl(b - a); bd = t - s > 1 ? pbl(e - d) + 0.01 : 99; c += (t - s) * (bp < bd ? bp : bd) / 8; }
  return c;
}
static u8 *PO; static u32 PN, PC;
static void pb(u32 b) { if (PN < PC) PO[PN] = (u8)b; PN++; }
static void pvi(double v) { u64 q = (u64)v; while (q >= 128) { pb((u32)(q & 127) | 128); q >>= 7; } pb((u32)q); }
static void pi64(double v) { i64 q = (i64)v; u32 k; for (k = 0; k < 8; k++) pb((u32)((u64)q >> (8 * k)) & 255); }
EXPORT int v3_pk10(const double *x, u32 n, u8 *out, u32 cap, u8 *scr, u32 scap) {
  u32 lim = n / 16, i, k, e, dv = 0, up = 0, nx, nx1, tz; double acc0, hist[17], cnt[16], bc;
  u8 *mk, *tzv; double *Y0, *Y1, *Z, *X; u32 *x0, *x1, *xz, *xs; u8 *sp = scr;
  #define TAKE(p, T, cnt_) do { p = (T *)sp; sp += (((u64)(cnt_) * sizeof(T)) + 15) & ~15ull; } while (0)
  if ((u64)n * 46 + 256 > scap) return -2;
  TAKE(mk, u8, n); TAKE(tzv, u8, n); TAKE(Y0, double, n); TAKE(Y1, double, n); TAKE(Z, double, n); TAKE(x0, u32, lim + 1); TAKE(x1, u32, lim + 1); TAKE(xz, u32, lim + 1);
  for (k = 0; k < 17; k++) hist[k] = 0;
  for (i = 0; i < n; i++) { double v = x[i]; k = 16;
    if (v == v && __builtin_fabs(v) <= 4503599627370496.0 && !(v == 0 && __builtin_signbit(v))) for (k = 0; k <= 15; k++) { double d = jround(v * F10[k]); if (d / F10[k] == v || d * IF10[k] == v) break; }
    mk[i] = (u8)k; hist[k]++; }
  for (e = 0, acc0 = hist[0]; e < 15 && n - acc0 > n / 64.0; ) { e++; acc0 += hist[e]; }
  { int ok0 = 1, ok1 = 0; u32 j;      /* trial(0), then trial(1) when it may help */
    nx = 0; for (j = 0; j < n; j++) { double w2 = x[j], q2 = jround(w2 * F10[e]);
      if (mk[j] <= e && __builtin_fabs(q2) <= 4503599627370496.0 && (e ? q2 * IF10[e] : q2) == w2) Y0[j] = q2; else { if (nx >= lim) { ok0 = 0; break; } x0[nx++] = j; Y0[j] = j ? Y0[j - 1] : 0; } }
    if (e && (!ok0 || nx)) { ok1 = 1; nx1 = 0; for (j = 0; j < n; j++) { double w2 = x[j], q2 = jround(w2 * F10[e]);
        if (mk[j] <= e && __builtin_fabs(q2) <= 4503599627370496.0 && q2 / F10[e] == w2) Y1[j] = q2; else { if (nx1 >= lim) { ok1 = 0; break; } x1[nx1++] = j; Y1[j] = j ? Y1[j - 1] : 0; } } }
    if (ok1 && (!ok0 || nx1 < nx)) { X = Y1; xs = x1; nx = nx1; dv = 1; } else if (ok0) { X = Y0; xs = x0; } else return -1; }
  bc = pest(X, n, nx);
  for (k = 0; k < 16; k++) cnt[k] = 0;
  for (i = 0; i < n; i++) if (mk[i] == 0) { double v = x[i], d; if (v == 0) tz = 15; else for (tz = 0; tz < 15; tz++) { d = v / 10; if (d != __builtin_floor(d)) break; v = d; } tzv[i] = (u8)tz; for (k = 1; k <= tz; k++) cnt[k]++; }
  for (tz = 1; tz <= 15; tz++) if (n - cnt[tz] <= lim && cnt[tz] > n / 2.0) { u32 zn = 0, j; double zq;
    for (j = 0; j < n; j++) { double v = x[j]; if (mk[j] == 0 && tzv[j] >= tz) Z[j] = v / F10[tz]; else { xz[zn++] = j; Z[j] = j ? Z[j - 1] : 0; } }
    zq = pest(Z, n, zn);
    if (zq < bc) { double *t1 = X; u32 *t2 = xs; bc = zq; X = Z; xs = xz; nx = zn; up = tz; dv = 0; e = 0; Z = t1; xz = t2; } }      /* the old best's room holds the next try */
  PO = out; PN = 0; PC = cap;
  pb(10); pb(up ? up | 64 : e ? e | dv << 7 : 0);
  pvi(nx); { double d = -1; for (k = 0; k < nx; k++) { u64 b; double v = x[xs[k]]; pvi(xs[k] - d - 1); d = xs[k]; __builtin_memcpy(&b, &v, 8); for (i = 0; i < 8; i++) pb((u32)(b >> (8 * i)) & 255); } }
  { u32 s, t; u32 *W; TAKE(W, u32, 2 * PB10 + 16); double U[PB10];
    for (s = 0; s < n; s = t) { u32 m, m4, wl, off, nw, w, useD, wp, wd, j, L; double mn, mx, dn = 1.0 / 0.0, dx = -1.0 / 0.0, v, d;
      t = n - s < PB10 ? n : s + PB10; m = t - s; mn = mx = X[s];
      for (i = s; i < t; i++) { v = X[i]; if (v < mn) mn = v; if (v > mx) mx = v; if (i > s) { d = v - X[i - 1]; if (d < dn) dn = d; if (d > dx) dx = d; } }
      wp = pbl(mx - mn); wd = m > 1 ? pbl(dx - dn) : 99; useD = wd + 1 < wp; w = useD ? wd : wp; if (w > 53) return -1;
      pb(useD); pb(w); pi64(useD ? X[s] - dn : mn); if (useD) pi64(dn);
      for (i = 0; i < m; i++) U[i] = useD ? (i ? X[s + i] - X[s + i - 1] - dn : 0) : X[s + i] - mn;
      m4 = (m + 3) / 4; wl = w > 32 ? w - 32 : w; off = w > 32 ? m4 * 4 : 0;
      nw = (w > 32 ? m4 : 0) + (m4 * wl + 31) / 32; for (k = 0; k < nw * 4; k++) W[k] = 0;
      if (w > 32) for (i = 0; i < m; i++) { u64 q = (u64)U[i]; W[i] = (u32)q; U[i] = (double)(q >> 32); }
      if (wl) for (L = 0; L < 4; L++) { u32 bp = 0; for (j = 0; 4 * j + L < m; j++, bp += wl) { u32 part = (u32)(u64)U[4 * j + L], sh = bp & 31, wi = off + 4 * (bp >> 5) + L; W[wi] |= part << sh; if (sh + wl > 32) W[wi + 4] |= part >> (32 - sh); } }
      for (k = 0; k < nw * 4; k++) { pb(W[k] & 255); pb((W[k] >> 8) & 255); pb((W[k] >> 16) & 255); pb(W[k] >> 24); } } }
  return PN > PC ? -2 : (int)PN;
}
