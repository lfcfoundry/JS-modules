// Copyright (c) 2026 LFC Foundry. MIT License.
// Text squeezed value by value for quickOpen files (format 3, column feature 24): a table of up to 255 pieces of text of 1 to 8
// bytes, and one byte per piece used; byte 255 means the next byte stands as it is. No piece runs over the end of a value, so any
// value is read on its own. The method is FSST (Boncz, Neumann, Leis, "FSST: Fast Random Access String Compression", VLDB 2020),
// written new here. Built by build-squeeze.sh; paste its base64 into src/v2/core.js SQ_WASM.
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64;
#define X __attribute__((visibility("default")))
extern u8 __heap_base;
X u32 heap(void) { return ((u32)&__heap_base + 15) & ~15u; }
X int ensure(u32 need) { u32 have = __builtin_wasm_memory_size(0) << 16; if (need <= have) return 1; return __builtin_wasm_memory_grow(0, (need - have + 65535) >> 16) != (u32)-1; }

static u64 sym[256]; static u8 len[256]; static u32 ns;   // the table
static u8 sc[65536];                                      // two bytes -> piece of 1 or 2 bytes, 255 none
typedef struct { u64 v, m; u32 c, l; u64 pad; } Slot; static Slot hx[4096];   // hash of three bytes -> piece of 3 to 8 bytes: its bytes, mask, number, length; none: v 1 and m 0, which no text meets
static const u64 M[9] = { 0, 0xffull, 0xffffull, 0xffffffull, 0xffffffffull, 0xffffffffffull, 0xffffffffffffull, 0xffffffffffffffull, ~0ull };
static inline u64 ld(const u8 *p) { u64 v; __builtin_memcpy(&v, p, 8); return v; }
static inline u32 H(u64 w) { return ((u32)(w & 0xffffff) * 0x9E3779B1u) >> 20; }

typedef struct { u64 v; u32 g; u8 l; } Cand;
#define CH 16384
static Cand cand[CH * 4]; static u32 chead[CH]; static u32 cnext[CH * 4]; static u32 nc;
static void addc(u64 v, u32 l, u32 g) {
  u32 h = (u32)((v * 0x9E3779B97F4A7C15ull + l * 0x2545F491ull) >> 50);
  for (u32 i = chead[h]; i; i = cnext[i - 1]) if (cand[i - 1].v == v && cand[i - 1].l == l) { cand[i - 1].g += g; return; }
  if (nc >= CH * 4) return;
  cand[nc].v = v; cand[nc].l = (u8)l; cand[nc].g = g; cnext[nc] = chead[h]; chead[h] = ++nc;
}
static int better(const Cand *a, const Cand *b) { return a->g != b->g ? a->g > b->g : a->l != b->l ? a->l > b->l : a->v < b->v; }   // a fixed order, so every helper makes the same table
static void sift(u32 *q, u32 n, u32 i) { u32 x = q[i]; for (;;) { u32 k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && better(&cand[q[k + 1]], &cand[q[k]])) k++; if (!better(&cand[q[k]], &cand[x])) break; q[i] = q[k]; i = k; } q[i] = x; }
static u32 heapq[CH * 4];
static void noslots(void) { for (u32 i = 0; i < 4096; i++) { hx[i].v = 1; hx[i].m = 0; hx[i].c = 255; hx[i].l = 1; } }
static void table(void) {   // the best 255 candidates
  u32 n = nc, i; u8 one[256];
  for (i = 0; i < n; i++) heapq[i] = i;
  for (i = n / 2; i-- > 0;) sift(heapq, n, i);
  for (i = 0; i < 256; i++) one[i] = 255;
  noslots(); ns = 0;
  while (n && ns < 255) {
    Cand *c = &cand[heapq[0]]; heapq[0] = heapq[--n]; if (n) sift(heapq, n, 0);
    if (c->l > 2) { u32 h = H(c->v); if (hx[h].m) continue; hx[h].v = c->v; hx[h].m = M[c->l]; hx[h].c = ns; hx[h].l = c->l; }
    sym[ns] = c->v; len[ns] = c->l; if (c->l == 1) one[c->v] = (u8)ns; ns++;
  }
  for (i = 0; i < 65536; i++) sc[i] = one[i & 255];
  for (i = 0; i < ns; i++) if (len[i] == 2) sc[sym[i]] = (u8)i;
}
static inline u32 find(u64 w, u32 rem) {   // w: the bytes left, zeros past the value's end
  const Slot *h = &hx[H(w)]; if ((w & h->m) == h->v && h->l <= rem) return h->c;
  u32 c = sc[w & 0xffff]; return c != 255 && len[c] > rem ? 255 : c;
}
#define SMAX 32768
static u32 sa[2048], sl[2048]; static u16 cnt2[512 * 512]; static u32 touched[SMAX + 8]; static u32 cnt1[512];
// learns the table from about 32 KB of values spread over the piece; answers the coded size of the sample in 1/1024 of its raw size
static u32 train(const u8 *b, const u32 *of, u32 n) {
  u32 m = 0, tot = 0, i, st = n / 1024 + 1, g, coded = 0;
  for (i = 0; i < n && tot < SMAX && m < 2048; i += st) { u32 l = of[i + 1] - of[i]; if (l > 160) l = 160; if (tot + l > SMAX) l = SMAX - tot; if (!l) continue; sa[m] = of[i]; sl[m++] = l; tot += l; }
  if (!tot) return 1024;
  ns = 0; for (i = 0; i < 65536; i++) sc[i] = 255; noslots();
  for (g = 0;; g++) {
    u32 nt = 0; coded = 0; for (i = 0; i < 512; i++) cnt1[i] = 0;
    for (i = 0; i < m; i++) {
      const u8 *p = b + sa[i], *e = p + sl[i]; u32 pv = 512;
      while (p < e) {
        u32 r = (u32)(e - p); u64 w = ld(p); if (r < 8) w &= M[r];
        u32 c = find(w, r), id = c == 255 ? 256 + *p : c; p += c == 255 ? 1 : len[c]; coded += c == 255 ? 2 : 1; cnt1[id]++;
        if (pv < 512) { u32 k = pv * 512 + id; if (!cnt2[k]++) touched[nt++] = k; }
        pv = id;
      }
    }
    if (g == 5) { for (i = 0; i < nt; i++) cnt2[touched[i]] = 0; break; }
    nc = 0; for (i = 0; i < CH; i++) chead[i] = 0;
#define SV(i) ((i) > 255 ? (u64)((i) - 256) : sym[i])
#define SL(i) ((i) > 255 ? 1u : (u32)len[i])
    for (i = 0; i < 512; i++) if (cnt1[i]) addc(SV(i), SL(i), cnt1[i] * SL(i) * (SL(i) == 1 ? 8 : 1));
    for (i = 0; i < nt; i++) {
      u32 k = touched[i], c = cnt2[k], x = k >> 9, y = k & 511, lx = SL(x), l = lx + SL(y); cnt2[k] = 0;
      if (c < 2 || lx == 8) continue; if (l > 8) l = 8;
      addc((SV(x) | SV(y) << (lx * 8)) & M[l], l, c * l);
    }
    table();
  }
  return (u32)((u64)coded * 1024 / tot);
}
// The codes of one stretch of values, three parts of it side by side: each step waits on the one before it (how far did that piece
// reach?), so one part at a time leaves most of the processor idle. The codes are the same as one value after another gives.
#define STRETCH 131072
static u8 lanes[2 * STRETCH + 128]; static u8 l1[256];
typedef struct { const u8 *p, *e; u8 *o; u32 i, z; } Lane;
#define STEP(P, E, O) { \
  u32 r = (u32)(E - P); u64 w = ld(P) & M[r > 8 ? 8 : r]; const Slot *h = &hx[H(w)]; \
  u32 y = sc[w & 0xffff], ly = l1[y], hit = ((w & h->m) == h->v) & (h->l <= r); y = ly > r ? 255 : y; ly = ly > r ? 1 : ly; \
  u32 c = hit ? h->c : y, l = hit ? h->l : ly; /* no branches: which piece fits is a coin toss */ \
  (O)[0] = (u8)c; (O)[1] = (u8)w; O += 1 + (c == 255); P += l; }
// the next value that holds text: its bytes in p to e, starting points noted on the way; 0 at the end of the part
static inline int step(Lane *L, const u8 *b, const u32 *of, u32 *pt, u32 sh, const u8 *c0) {
  u32 i = L->i, mk = (1u << sh) - 1;
  do { if (i == L->z) { L->i = i; return 0; } if (i && !(i & mk)) pt[(i >> sh) - 1] = (u32)(L->o - c0); L->p = b + of[i]; L->e = b + of[i + 1]; i++; } while (L->p == L->e);
  L->i = i; return 1;
}
static void lane(Lane *L, const u8 *b, const u32 *of, u32 *pt, u32 sh, const u8 *c0) {   // one part to its end
  const u8 *p = L->p, *e = L->e; u8 *o = L->o;
  for (;;) { while (p < e) STEP(p, e, o); L->o = o; if (!step(L, b, of, pt, sh, c0)) return; p = L->p; e = L->e; }
}
// raw bytes b (8 spare bytes after them) of n values whose starts are of[0..n]; the piece goes to out: "SQT1", pieces in the table,
// shift, 1 when every length is one byte in the length list, a zero byte, values, bytes of codes; 256 lengths; 8 bytes a piece of text; the place in the codes of values 1<<shift,
// 2<<shift, ... (about every gap raw bytes); the codes. Answers its length, or 0 when it saves less than 15%.
X u32 squeeze(const u8 *b, const u32 *of, u32 n, u8 *out, u32 gap) {
  u32 raw = of[n], i, k, sh = 0, big = 0; if (train(b, of, n) > 870) return 0;
  while (sh < 6 && ((u64)raw << (sh + 1)) <= (u64)n * gap) sh++;
  u32 np = (n - 1) >> sh, *pt = (u32 *)(out + 272 + ns * 8), lim = (u32)((u64)raw * 85 / 100), mk = (1u << sh) - 1; u8 *c0 = (u8 *)(pt + np), *o = c0;
  if (272 + ns * 8 + np * 4 >= lim) return 0;
  u8 *stop = out + lim; for (i = 0; i < 256; i++) l1[i] = i < ns ? len[i] : 1;
  for (i = 0; i < n; i++) if (of[i + 1] - of[i] > big) big = of[i + 1] - of[i];
  for (i = 0; i < n;) {
    u32 z = i + 1, a = of[i]; while (z < n && of[z + 1] - a <= STRETCH) z++;
    u32 t = of[z] - a; if (t > STRETCH || t < 1024 || z - i < 8) {   // one very long value, or little left: no parts
      if (i && !(i & mk)) pt[(i >> sh) - 1] = (u32)(o - c0);
      const u8 *p = b + a, *e = b + of[i + 1]; while (p < e) { if (o >= stop) return 0; STEP(p, e, o); } i++; continue;
    }
    Lane L[3]; u32 s[4]; s[0] = i; s[3] = z; for (k = 1; k < 3; k++) { u32 lo = s[k - 1], hi = z, at = a + t / 3 * k; while (lo < hi) { u32 m = (lo + hi) >> 1; if (of[m] < at) lo = m + 1; else hi = m; } s[k] = lo; }
    int go = 1; for (k = 0; k < 3; k++) { L[k].o = lanes + 2 * (of[s[k]] - a) + 16 * k; L[k].i = s[k]; L[k].z = s[k + 1]; L[k].p = L[k].e = b; go &= step(&L[k], b, of, pt, sh, lanes + 2 * (of[s[k]] - a) + 16 * k); }
#define ST(k) (lanes + 2 * (of[s[k]] - a) + 16 * k)
#define FAST(P, O) { u64 w = ld(P); const Slot *h = &hx[H(w)]; u32 y = sc[w & 0xffff], hit = (w & h->m) == h->v, c = hit ? h->c : y; (O)[0] = (u8)c; (O)[1] = (u8)w; O += 1 + (c == 255); P += l1[c]; }
    if (go) {
      const u8 *p0 = L[0].p, *q0 = L[0].e - 8; u8 *o0 = L[0].o;
      const u8 *p1 = L[1].p, *q1 = L[1].e - 8; u8 *o1 = L[1].o;
      const u8 *p2 = L[2].p, *q2 = L[2].e - 8; u8 *o2 = L[2].o;
      for (;;) {
        while ((p0 <= q0) & (p1 <= q1) & (p2 <= q2)) { FAST(p0, o0) FAST(p1, o1) FAST(p2, o2) }
        if (p0 > q0) { const u8 *e = q0 + 8; while (p0 < e) STEP(p0, e, o0) L[0].o = o0; if (!step(&L[0], b, of, pt, sh, ST(0))) { q0 = p0 - 8; break; } p0 = L[0].p; q0 = L[0].e - 8; }
        if (p1 > q1) { const u8 *e = q1 + 8; while (p1 < e) STEP(p1, e, o1) L[1].o = o1; if (!step(&L[1], b, of, pt, sh, ST(1))) { q1 = p1 - 8; break; } p1 = L[1].p; q1 = L[1].e - 8; }
        if (p2 > q2) { const u8 *e = q2 + 8; while (p2 < e) STEP(p2, e, o2) L[2].o = o2; if (!step(&L[2], b, of, pt, sh, ST(2))) { q2 = p2 - 8; break; } p2 = L[2].p; q2 = L[2].e - 8; }
      }
      L[0].p = p0; L[0].e = q0 + 8; L[0].o = o0;
      L[1].p = p1; L[1].e = q1 + 8; L[1].o = o1;
      L[2].p = p2; L[2].e = q2 + 8; L[2].o = o2;
    }
    for (k = 0; k < 3; k++) {
      lane(&L[k], b, of, pt, sh, ST(k)); u32 l = (u32)(L[k].o - ST(k)), d = (u32)(o - c0), q; if (l > (u32)(stop - o)) return 0;
      for (q = (s[k] + mk) >> sh; (q << sh) < s[k + 1]; q++) if (q) pt[q - 1] += d;
      __builtin_memcpy(o, ST(k), l); o += l;
    }
    i = z;
  }
  if (o > stop) return 0;
  out[0] = 'S'; out[1] = 'Q'; out[2] = 'T'; out[3] = '1'; out[4] = (u8)ns; out[5] = (u8)sh; out[6] = big < 128; out[7] = 0; ((u32 *)out)[2] = n; ((u32 *)out)[3] = (u32)(o - c0);
  for (i = 0; i < 256; i++) out[16 + i] = i < ns ? len[i] : 0;
  for (i = 0; i < ns; i++) ((u64 *)(out + 272))[i] = sym[i];
  return (u32)(o - out);
}
// codes s to e back into raw bytes at o (room for 8 more after cap); answers the length, or -1 when the codes are damaged
X int unsqueeze(const u8 *s, const u8 *e, const u8 *ln, const u64 *sy, u8 *o, u32 cap) {
  u8 *o0 = o, *z = o + cap;
  while (s < e) {
    u32 c = *s++; if (o >= z) return -1;
    if (c == 255) { if (s >= e) return -1; *o++ = *s++; continue; }
    u32 l = ln[c]; if (!l || l > 8) return -1;
    __builtin_memcpy(o, sy + c, 8); o += l;
  }
  return o > z ? -1 : (int)(o - o0);
}
// where the lengths of values 64, 128, ... start in a length list l to e of n values: o gets two numbers for each, the second unused
// (the layout of the starting points kept in files). Answers 1, or 0 when the list is too short
X int marks(const u8 *l, const u8 *e, u32 n, u32 *o) {
  const u8 *l0 = l; u32 r; for (r = 0; r < n; r++) { if (r && !(r & 63)) { *o = (u32)(l - l0); o += 2; } while (l < e && *l & 128) l++; if (l++ >= e) return 0; } return 1;
}
// chosen values: d holds four numbers for each of m values: where its lengths are read from, how many values come before it there (low
// 16 bits) and how many of those are before its group (high bits), where the group's codes start and end. Their text goes to o, one after
// another, and each value's start and end in o go to its first two numbers. Answers the length of the text, -1 when the codes are
// damaged, -2 when there is no room
static inline u32 vu(const u8 **p) { u32 v = 0, s = 0, c; do { c = *(*p)++; v |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return v; }
X int some(u32 *d, u32 m, const u8 *ln, const u64 *sy, u8 *o, const u8 *cap) {
  u8 *o0 = o;
  for (u32 i = 0; i < m; i++, d += 4) {
    const u8 *l = (const u8 *)d[0], *u = (const u8 *)d[2], *e = (const u8 *)d[3]; int x = 0; u32 c, k, n = d[1] & 65535, f = d[1] >> 16;
    for (k = 0; k < f; k++) while (*l++ & 128);
    for (; k < n; k++) x += (int)vu(&l);
    k = vu(&l); if (k > (u32)(cap - o)) return -2;
    while (x > 0) { if (u >= e) return -1; c = *u++; if (c == 255) { u++; x--; } else x -= ln[c]; }
    u8 *z = o + k; if (x) return -1; d[0] = (u32)(o - o0);
    while (o < z) { if (u >= e) return -1; c = *u++; if (c == 255) { *o++ = *u++; continue; } k = ln[c]; if (!k || k > 8) return -1; __builtin_memcpy(o, sy + c, 8); o += k; }
    if (o != z) return -1; d[1] = (u32)(o - o0);
  }
  return (int)(o - o0);
}
// word codes packed to the bits they need (n codes of w bytes at p, bits each) and back; 4 spare zero bytes follow the packed codes
X u32 pack(const u8 *p, u32 w, u32 n, u32 bits, u8 *o) {
  u64 a = 0; u32 f = 0, i; u8 *o0 = o;
  for (i = 0; i < n; i++) { u32 c = w == 1 ? p[i] : w == 2 ? ((const u16 *)p)[i] : ((const u32 *)p)[i]; a |= (u64)c << f; f += bits; if (f >= 32) { *(u32 *)o = (u32)a; o += 4; a >>= 32; f -= 32; } }
  while (f) { *o++ = (u8)a; a >>= 8; f = f > 8 ? f - 8 : 0; }
  for (i = 0; i < 4; i++) *o++ = 0;
  return (u32)(o - o0);
}
X void unpack(const u8 *p, u32 w, u32 n, u32 bits, u8 *o) {
  u64 at = 0; u32 i, m = (1u << bits) - 1, v;
#define UP(T) for (i = 0; i < n; i++, at += bits) { __builtin_memcpy(&v, p + (at >> 3), 4); ((T *)o)[i] = (T)((v >> (at & 7)) & m); }
  if (w == 1) UP(u8) else if (w == 2) UP(u16) else UP(u32)
}
