/* Copyright (c) 2026 LFC Foundry. MIT License.
   jump.c (lfc-pack 2.0, format 3): reads a few rows of a memory-compression V3 number page without unpacking the whole page.
   jw_vprep() walks a page once and records, every J values of each coded stream, the bit position and the 4 tANS states
   (runs streams also the row where the run starts); jw_vread() starts from the nearest such point. Dictionary (3), runs (6)
   and plain/ALP (0/1, no multiples) pages use jumps; plain/ALP pages of running differences (modes 1, 2; not inside runs) also
   keep the running value at each jump point (lfc-pack 2.0 part 6); other kinds are read whole.
   The page decoder (tables, batch loops) is memory-compression's own bt3.c, included unchanged. Build: build-jump.sh. */
#include "../../memory-compression/wasm/v3/bt3.c"
static u32 gK, gL, gT;
/* stream header: fills ob/om/lou/tt like bins(); returns byte offset of the bit data, or -1 */
static int shead(const u8 *src, u32 len, u32 *np) {
  RD r = { src, len, 0, 0 }; u32 K, L, T, k; double prev = 0;
  *np = (u32)rvd(&r); if (r.bad) return -1; if (!*np) return (int)r.p;
  K = (u32)rvd(&r); L = r8(&r); if (r.bad || K < 1 || K > 4096 || L < 1 || L > 12) return -1;
  T = 1u << L;
  for (k = 0; k < K; k++) { prev += rvd(&r); lou[k] = (u64)prev; ob[k] = (u8)r8(&r); if (r.bad || ob[k] > 53) return -1; om[k] = (1ull << ob[k]) - 1; prev += 1; }
  if (K > 1) {
    u32 tot = 0, step = (T >> 1) + (T >> 3) + 3, mask = T - 1, q = 0, s, j; int c;
    for (k = 0; k < K; k++) { wt[k] = (int)rvd(&r) + 1; tot += (u32)wt[k]; if (r.bad || tot > T) return -1; }
    if (tot != T) return -1;
    for (s = 0; s < K; s++) for (c = 0; c < wt[s]; c++) { sy[q] = (u16)s; q = (q + step) & mask; }
    for (s = 0; s < K; s++) nx[s] = wt[s];
    for (j = 0; j < T; j++) { u32 sym = sy[j], x = (u32)nx[sym]++, nb = L - (31 - (u32)__builtin_clz(x)); tt[j] = sym | nb << 12 | ((x << nb) - T) << 16; }
  }
  gK = K; gL = L; gT = T; return (int)r.p;
}
static NOI u64 skipB(const u16 *bi, u32 m, u64 pos) { u32 j; for (j = 0; j < m; j++) pos += ob[bi[j]]; return pos; }
/* kind 3 page: where its keys page and index stream start (byte offsets in the page) */
static int dparts(const u8 *pg, u32 len, u32 *D, u32 *kp, u32 *kl, u32 *ip, u32 *il) {
  RD r = { pg, len, 0, 0 }; if (r8(&r) != 3) return -1; *D = (u32)rvd(&r); *kl = (u32)rvd(&r); *kp = r.p; r.p += *kl; *il = (u32)rvd(&r); *ip = r.p;
  return r.bad || *ip + *il > len ? -1 : 0;
}
/* ---- generic jump reads: kinds 3 (dictionary), 6 (runs), 0/1 plain (no multiples); other kinds read whole ----
   jump blob per page, in walk order: per stream [count, then count x 6 u32: bit position, 4 states, runs: row start] */
static int sprepG(const u8 *src, u32 len, u32 J, u32 *jt, int runs) {
  u32 n, b0, c = 0, xs[4] = { 0, 0, 0, 0 }, o = 0; u16 bi[256]; int d = shead(src, len, &n); const u8 *s; u64 pos = 0;
  if (d < 0) return -1; s = src + d;
  if (gK < 2 || !n) { if (!runs || !n) return 0;
    for (b0 = 0; b0 < n; b0++) { if (b0 % J == 0) { u32 *e = jt + 6 * c++; e[0] = (u32)(b0 * ob[0]); e[1] = e[2] = e[3] = e[4] = 0; e[5] = o; } o += (u32)(lou[0] + (ob[0] ? (ld(s, (u64)b0 * ob[0]) & om[0]) : 0)) + 1; }
    return (int)c; }
  { u32 k4; for (k4 = 0; k4 < 4; k4++) { xs[k4] = (u32)(ld(s, pos) & (gT - 1)); pos += gL; } }
  for (b0 = 0; b0 < n; b0 += 256) { u32 m = n - b0 < 256 ? n - b0 : 256, j;
    if (b0 % J == 0) { u32 *e = jt + 6 * c++; e[0] = (u32)pos; e[1] = xs[0]; e[2] = xs[1]; e[3] = xs[2]; e[4] = xs[3]; e[5] = o; }
    pos = tansB(s, pos, m, xs, bi);
    if (runs) for (j = 0; j < m; j++) { u32 kk = bi[j]; o += (u32)(lou[kk] + (ld(s, pos) & om[kk])) + 1; pos += ob[kk]; }
    else pos = skipB(bi, m, pos); }
  return (int)c;
}
/* latents at rising places idx from a 6-wide table */
static int satG(const u8 *src, u32 len, u32 J, const u32 *jt, const u32 *idx, u32 m, u64 *lat) {
  u32 n, q, cur = ~0u, xs[4]; u16 bi[256]; int d = shead(src, len, &n); const u8 *s; u64 pos = 0;
  if (d < 0) return -1; s = src + d;
  if (gK == 1) { for (q = 0; q < m; q++) { u64 p = (u64)idx[q] * ob[0]; lat[q] = lou[0] + (ob[0] ? (ld(s, p) & om[0]) : 0); } return 0; }
  for (q = 0; q < m; ) {
    u32 t = idx[q], tb = t & ~255u, b1, j;
    if (t >= n) return -1;
    if (cur == ~0u || tb < cur || tb - cur >= J) { u32 jb = t / J; const u32 *e = jt + 6 * jb; pos = e[0]; xs[0] = e[1]; xs[1] = e[2]; xs[2] = e[3]; xs[3] = e[4]; cur = jb * J; }
    for (; cur < tb; cur += 256) { pos = tansB(s, pos, 256, xs, bi); pos = skipB(bi, 256, pos); }
    b1 = n - cur < 256 ? n - cur : 256;
    pos = tansB(s, pos, b1, xs, bi);
    for (j = 0; j < b1; j++) { u32 kk = bi[j]; u64 v = lou[kk] + (ld(s, pos) & om[kk]); pos += ob[kk]; while (q < m && idx[q] == cur + j) lat[q++] = v; }
    cur += 256;
  }
  return 0;
}
/* runs: the run holding each rising row idx (rows of a page of runs) */
static int ratG(const u32 *src0, const u8 *src, u32 len, u32 J, const u32 *jt, u32 cnt, const u32 *idx, u32 m, u32 *rk) {
  u32 n, q, b0 = ~0u, bm = 0, j = 0, o = 0, xs[4] = { 0, 0, 0, 0 }, lb[256]; u16 bi[256]; int d = shead(src, len, &n); const u8 *s; u64 pos = 0; (void)src0;
  if (d < 0) return -1; s = src + d;
  for (q = 0; q < m; q++) {
    u32 t = idx[q], lo = 0, hi = cnt, e;
    while (hi - lo > 1) { u32 md = (lo + hi) >> 1; if (jt[6 * md + 5] <= t) lo = md; else hi = md; }
    e = lo;
    if (b0 == ~0u || e * J > b0 + j) {      /* the jump point is past where we are: jump */
      const u32 *x = jt + 6 * e; pos = x[0]; xs[0] = x[1]; xs[1] = x[2]; xs[2] = x[3]; xs[3] = x[4]; o = x[5]; b0 = e * J; bm = 0; j = 0; }
    for (;;) {
      if (j == bm) {      /* next batch of run lengths */
        if (bm) b0 += bm; if (b0 >= n) return -1;
        bm = n - b0 < 256 ? n - b0 : 256; j = 0;
        if (gK > 1) { pos = tansB(s, pos, bm, xs, bi); { u32 i; for (i = 0; i < bm; i++) { u32 kk = bi[i]; lb[i] = (u32)(lou[kk] + (ld(s, pos) & om[kk])); pos += ob[kk]; } } }
        else { u32 i; for (i = 0; i < bm; i++) { lb[i] = (u32)(lou[0] + (ob[0] ? (ld(s, (u64)(b0 + i) * ob[0]) & om[0]) : 0)); } }
      }
      if (o + lb[j] + 1 > t) break;
      o += lb[j] + 1; j++;
    }
    rk[q] = b0 + j;
  }
  return 0;
}
/* running differences (page modes 1 and 2, lfc-pack 2.0 part 6): every J latents also the running value (and, mode 2, the running
   step) as two 32-bit halves each; entries are 6 + 2 x mode wide */
static NOI u64 accB(const u8 *s, u64 pos, const u16 *bi, u32 m, int acc, u64 *ivp, u64 *idvp, u64 ig, u64 idm, u64 *val) {
  u32 j; u64 iv = *ivp, idv = *idvp;
  for (j = 0; j < m; j++) { u32 kk = bi[j]; u64 l = lou[kk] + (ob[kk] ? (ld(s, pos) & om[kk]) : 0); pos += ob[kk]; if (acc == 1) iv += ig * l + idm; else { idv += ig * l + idm; iv += idv; } if (val) val[j] = iv; }
  *ivp = iv; *idvp = idv; return pos;
}
static int sprepD(const u8 *src, u32 len, u32 J, u32 *jt, int acc, u64 iv, u64 idv, u64 ig, u64 idm) {
  u32 n, b0, c = 0, xs[4] = { 0, 0, 0, 0 }, W = 6 + 2 * (u32)acc; u16 bi[256]; int d = shead(src, len, &n); const u8 *s; u64 pos = 0;
  if (d < 0) return -1; s = src + d; if (!n) return 0;
  if (gK > 1) { u32 k4; for (k4 = 0; k4 < 4; k4++) { xs[k4] = (u32)(ld(s, pos) & (gT - 1)); pos += gL; } }
  for (b0 = 0; b0 < n; b0 += 256) { u32 m = n - b0 < 256 ? n - b0 : 256, j;
    if (b0 % J == 0) { u32 *e = jt + W * c++; e[0] = (u32)pos; e[1] = xs[0]; e[2] = xs[1]; e[3] = xs[2]; e[4] = xs[3]; e[5] = 0; e[6] = (u32)iv; e[7] = (u32)(iv >> 32); if (acc == 2) { e[8] = (u32)idv; e[9] = (u32)(idv >> 32); } }
    if (gK > 1) pos = tansB(s, pos, m, xs, bi); else for (j = 0; j < m; j++) bi[j] = 0;
    pos = accB(s, pos, bi, m, acc, &iv, &idv, ig, idm, 0); }
  return (int)c;
}
/* running values after rising latents idx */
static int satD(const u8 *src, u32 len, u32 J, const u32 *jt, int acc, const u32 *idx, u32 m, u64 *val, u64 ig, u64 idm) {
  u32 n, q, cur = ~0u, xs[4] = { 0, 0, 0, 0 }, W = 6 + 2 * (u32)acc; u16 bi[256]; u64 vb[256], iv = 0, idv = 0; int d = shead(src, len, &n); const u8 *s; u64 pos = 0;
  if (d < 0) return -1; s = src + d;
  for (q = 0; q < m; ) {
    u32 t = idx[q], tb = t & ~255u, b1, j;
    if (t >= n) return -1;
    if (cur == ~0u || tb < cur || tb - cur >= J) { u32 jb = t / J; const u32 *e = jt + W * jb; pos = e[0]; xs[0] = e[1]; xs[1] = e[2]; xs[2] = e[3]; xs[3] = e[4]; iv = (u64)e[6] | (u64)e[7] << 32; idv = acc == 2 ? ((u64)e[8] | (u64)e[9] << 32) : 0; cur = jb * J; }
    for (; cur < tb; cur += 256) { if (gK > 1) pos = tansB(s, pos, 256, xs, bi); else for (j = 0; j < 256; j++) bi[j] = 0; pos = accB(s, pos, bi, 256, acc, &iv, &idv, ig, idm, 0); }
    b1 = n - cur < 256 ? n - cur : 256;
    if (gK > 1) pos = tansB(s, pos, b1, xs, bi); else for (j = 0; j < b1; j++) bi[j] = 0;
    pos = accB(s, pos, bi, b1, acc, &iv, &idv, ig, idm, vb);
    while (q < m && idx[q] < cur + b1) { val[q] = vb[idx[q] - cur]; q++; }
    cur += 256;
  }
  return 0;
}
static int vprep(const u8 *pg, u32 len, u32 n, u32 J, u32 **w, int top);
static int vread(const u8 *pg, u32 len, u32 n, u32 J, const u32 *idx, u32 m, double *out, const u32 **rp, int top);
/* plain / ALP page head: fills the fields; returns 0 when jump reads apply (mode 0, no multiples) */
typedef struct { u32 kind, e, f, dv, mode, ne, ok, acc; double base, g, dmin, d1; const u8 *p; u32 l; u32 pp; } PH;
static void phead(const u8 *pg, u32 len, PH *h) {
  RD r = { pg, len, 0, 0 }; u32 i; double pp = -1, dmin, d1; h->ok = 0; h->acc = 0; h->kind = r8(&r); h->e = h->f = h->dv = 0;
  if (h->kind == 1) { h->e = r8(&r); h->f = r8(&r); h->dv = h->e >> 7; h->e &= 127; }
  h->mode = r8(&r); h->base = rzi(&r); h->g = rvd(&r); dmin = rzi(&r); d1 = h->mode == 2 ? rzi(&r) : 0; h->dmin = dmin; h->d1 = d1; h->ne = (u32)rvd(&r); h->pp = r.p;
  for (i = 0; i < h->ne; i++) { pp += rvd(&r) + 1; rf64(&r); }
  if (sub(&r, &h->p, &h->l)) return; if (r.bad || r.p >= len) return;
  h->ok = h->mode == 0 && pg[r.p] == 0 && h->e <= 22;
  if ((h->mode == 1 || h->mode == 2) && pg[r.p] == 0 && h->e <= 22) h->acc = h->mode;
}
static int vprep(const u8 *pg, u32 len, u32 n, u32 J, u32 **w, int top) {
  u32 k = pg[0];
  if (k == 3) { u32 D, kp, kl, ip, il; int c; if (dparts(pg, len, &D, &kp, &kl, &ip, &il)) return -1; c = sprepG(pg + ip, il, J, *w + 1, 0); if (c < 0) return -1; **w = (u32)c; *w += 1 + 6 * c; return 0; }
  if (k == 6) { RD r = { pg, len, 1, 0 }; u32 R = (u32)rvd(&r), vl, ll; const u8 *vp, *lp; int c;
    if (sub(&r, &vp, &vl) || sub(&r, &lp, &ll)) return -1;
    c = sprepG(lp, ll, J, *w + 1, 1); if (c < 0) return -1; **w = (u32)c; *w += 1 + 6 * c;
    return vprep(vp, vl, R, J, w, 0); }
  if (k == 0 || k == 1) { PH h; int c; phead(pg, len, &h);
    if (!h.ok && top && h.acc) { double v1 = h.base + h.d1; u64 iv = (u64)(long long)(h.acc == 2 ? v1 : h.base), idv = (u64)(long long)h.d1;
      c = sprepD(h.p, h.l, J, *w + 1, (int)h.acc, iv, idv, (u64)(long long)h.g, (u64)(long long)h.dmin); if (c < 0) return -1; **w = (u32)c | h.acc << 30; *w += 1 + (6 + 2 * h.acc) * (u32)c; return 0; }   /* the mode rides in the count's top 2 bits */
    if (!h.ok) return 0; c = sprepG(h.p, h.l, J, *w + 1, 0); if (c < 0) return -1; **w = (u32)c; *w += 1 + 6 * c; return 0; }
  return 0;
}
static int vread(const u8 *pg, u32 len, u32 n, u32 J, const u32 *idx, u32 m, double *out, const u32 **rp, int top) {
  u32 k = pg[0], q;
  if (k == 3) { u32 D, kp, kl, ip, il, c = **rp; const u32 *jt = *rp + 1; double *keys; u64 *lat;
    if (dparts(pg, len, &D, &kp, &kl, &ip, &il)) return -1; *rp += 1 + 6 * c;
    keys = (double *)al((u64)D * 8); lat = (u64 *)al((u64)m * 8); if (!keys || !lat) return -1;
    if (page(pg + kp, kl, D, keys, 1)) return -1;
    if (satG(pg + ip, il, J, jt, idx, m, lat)) return -1;
    for (q = 0; q < m; q++) { if (lat[q] >= D) return -1; out[q] = keys[lat[q]]; } return 0; }
  if (k == 6) { RD r = { pg, len, 1, 0 }; u32 R = (u32)rvd(&r), vl, ll, c = **rp, *rk, *uk, nu = 0; const u32 *jt = *rp + 1; const u8 *vp, *lp; double *uv;
    if (sub(&r, &vp, &vl) || sub(&r, &lp, &ll)) return -1; *rp += 1 + 6 * c;
    rk = (u32 *)al((u64)m * 4); uk = (u32 *)al((u64)m * 4); uv = (double *)al((u64)m * 8); if (!rk || !uk || !uv) return -1;
    if (ratG(0, lp, ll, J, jt, c, idx, m, rk)) return -1;
    for (q = 0; q < m; q++) if (!nu || uk[nu - 1] != rk[q]) uk[nu++] = rk[q];
    if (vread(vp, vl, R, J, uk, nu, uv, rp, 0)) return -1;
    { u32 a = 0; for (q = 0; q < m; q++) { while (uk[a] != rk[q]) a++; out[q] = uv[a]; } } return 0; }
  if (k == 0 || k == 1) { PH h; phead(pg, len, &h);
    if (!h.ok && top && h.acc) { u32 c = **rp & 0x3fffffffu, W = 6 + 2 * h.acc, sh = h.acc, nl = 0, a2 = 0; const u32 *jt = *rp + 1; u32 *li = (u32 *)al((u64)m * 4 + 4); u64 *lv = (u64 *)al((u64)m * 8 + 8);
      int sc = h.kind == 1 && (h.e | h.f) ? 1 + (int)h.dv : 0; double ff = F10[h.f], fe = h.dv ? F10[h.e] : IF10[h.e], v1 = h.base + h.d1;
      *rp += 1 + W * c; if (!li || !lv) return -1;
      for (q = 0; q < m; q++) if (idx[q] >= sh) li[nl++] = idx[q] - sh;
      if (nl && satD(h.p, h.l, J, jt, (int)h.acc, li, nl, lv, (u64)(long long)h.g, (u64)(long long)h.dmin)) return -1;
      for (q = 0; q < m; q++) { double v = idx[q] == 0 ? h.base : (sh == 2 && idx[q] == 1) ? v1 : (double)(long long)lv[a2++]; out[q] = sc == 2 ? v * ff / fe : sc ? v * ff * fe : v; }
      if (h.ne) { RD r = { pg, len, h.pp, 0 }; double pp = -1; u32 i, a = 0; for (i = 0; i < h.ne; i++) { double rw; pp += rvd(&r) + 1; rw = rf64(&r); while (a < m && idx[a] < (u32)pp) a++; { u32 b; for (b = a; b < m && idx[b] == (u32)pp; b++) out[b] = rw; } } }
      return 0; }
    if (h.ok) { u32 c = **rp; const u32 *jt = *rp + 1; u64 *lat = (u64 *)al((u64)m * 8); u64 ib = (u64)(long long)h.base, ig = (u64)(long long)h.g; int sc = h.kind == 1 && (h.e | h.f) ? 1 + (int)h.dv : 0; double ff = F10[h.f], fe = h.dv ? F10[h.e] : IF10[h.e];
      *rp += 1 + 6 * c; if (!lat) return -1;
      if (satG(h.p, h.l, J, jt, idx, m, lat)) return -1;
      for (q = 0; q < m; q++) { double v = (double)(long long)(ib + ig * lat[q]); out[q] = sc == 2 ? v * ff / fe : sc ? v * ff * fe : v; }
      if (h.ne) { RD r = { pg, len, h.pp, 0 }; double pp = -1; u32 i, a = 0; for (i = 0; i < h.ne; i++) { double rw; pp += rvd(&r) + 1; rw = rf64(&r); while (a < m && idx[a] < (u32)pp) a++; { u32 b; for (b = a; b < m && idx[b] == (u32)pp; b++) out[b] = rw; } } }
      return 0; } }
  { double *all = (double *)al((u64)n * 8); if (!all) return -1; if (page(pg, len, n, all, 1)) return -1; for (q = 0; q < m; q++) out[q] = all[idx[q]]; return 0; }
}
EXPORT int jw_vprep(const u8 *pg, u32 len, u32 n, u32 J, u32 *jt) { u32 *w = jt; if (vprep(pg, len, n, J, &w, 1)) return -1; return (int)(w - jt); }
EXPORT int jw_vread(const u8 *pg, u32 len, u32 n, u32 J, const u32 *jt, const u32 *idx, u32 m, double *out, u8 *scratch, u32 scap) { const u32 *r = jt; SP = scratch; SE = scratch + scap; return vread(pg, len, n, J, idx, m, out, &r, 1); }
