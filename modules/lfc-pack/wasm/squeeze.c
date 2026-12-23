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
static u16 sc[65536];                                     // two bytes -> piece of 1 or 2 bytes, 511 none
static u16 hx[4096];                                      // hash of three bytes -> piece of 3 to 8 bytes, 511 none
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
static void table(void) {   // the best 255 candidates
  u32 n = nc, i; u16 one[256];
  for (i = 0; i < n; i++) heapq[i] = i;
  for (i = n / 2; i-- > 0;) sift(heapq, n, i);
  for (i = 0; i < 256; i++) one[i] = 511;
  for (i = 0; i < 4096; i++) hx[i] = 511;
  ns = 0;
  while (n && ns < 255) {
    Cand *c = &cand[heapq[0]]; heapq[0] = heapq[--n]; if (n) sift(heapq, n, 0);
    if (c->l > 2) { u32 h = H(c->v); if (hx[h] != 511) continue; hx[h] = (u16)ns; }
    sym[ns] = c->v; len[ns] = c->l; if (c->l == 1) one[c->v] = (u16)ns; ns++;
  }
  for (i = 0; i < 65536; i++) sc[i] = one[i & 255];
  for (i = 0; i < ns; i++) if (len[i] == 2) sc[sym[i]] = (u16)i;
}
static inline u32 find(u64 w, u32 rem) {   // w: the bytes left, zeros past the value's end
  u32 c = hx[H(w)]; if (c != 511 && len[c] <= rem && (w & M[len[c]]) == sym[c]) return c;
  c = sc[w & 0xffff]; return c != 511 && len[c] > rem ? 511 : c;
}
#define SMAX 32768
static u32 sa[2048], sl[2048]; static u16 cnt2[512 * 512]; static u32 touched[SMAX + 8]; static u32 cnt1[512];
// learns the table from about 32 KB of values spread over the piece; answers the coded size of the sample in 1/1024 of its raw size
static u32 train(const u8 *b, const u32 *of, u32 n) {
  u32 m = 0, tot = 0, i, st = n / 1024 + 1, g, coded = 0;
  for (i = 0; i < n && tot < SMAX && m < 2048; i += st) { u32 l = of[i + 1] - of[i]; if (l > 160) l = 160; if (tot + l > SMAX) l = SMAX - tot; if (!l) continue; sa[m] = of[i]; sl[m++] = l; tot += l; }
  if (!tot) return 1024;
  ns = 0; for (i = 0; i < 65536; i++) sc[i] = 511; for (i = 0; i < 4096; i++) hx[i] = 511;
  for (g = 0;; g++) {
    u32 nt = 0; coded = 0; for (i = 0; i < 512; i++) cnt1[i] = 0;
    for (i = 0; i < m; i++) {
      const u8 *p = b + sa[i], *e = p + sl[i]; u32 pv = 512;
      while (p < e) {
        u32 r = (u32)(e - p); u64 w = ld(p); if (r < 8) w &= M[r];
        u32 c = find(w, r), id = c == 511 ? 256 + *p : c; p += c == 511 ? 1 : len[c]; coded += c == 511 ? 2 : 1; cnt1[id]++;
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
// raw bytes b (8 spare bytes after them) of n values whose starts are of[0..n]; the piece goes to out: "SQT1", pieces in the table,
// shift, 1 when every length is one byte in the length list, a zero byte, values, bytes of codes; 256 lengths; 8 bytes a piece of text; the place in the codes of values 1<<shift,
// 2<<shift, ... (about every gap raw bytes); the codes. Answers its length, or 0 when it saves less than 15%.
X u32 squeeze(const u8 *b, const u32 *of, u32 n, u8 *out, u32 gap) {
  u32 raw = of[n], i, sh = 0, big = 0; if (train(b, of, n) > 870) return 0;
  while (sh < 6 && ((u64)raw << (sh + 1)) <= (u64)n * gap) sh++;
  u32 np = (n - 1) >> sh, *pt = (u32 *)(out + 272 + ns * 8), lim = (u32)((u64)raw * 85 / 100), mk = (1u << sh) - 1; u8 *c0 = (u8 *)(pt + np), *o = c0;
  if (272 + ns * 8 + np * 4 >= lim) return 0;
  u8 *stop = out + lim;
  for (i = 0; i < n; i++) {
    if (i && !(i & mk)) pt[(i >> sh) - 1] = (u32)(o - c0);
    const u8 *p = b + of[i], *e = b + of[i + 1]; if ((u32)(e - p) > big) big = (u32)(e - p);
    while (e - p >= 8) {
      if (o >= stop) return 0;
      u64 w = ld(p); u32 h = hx[H(w)];
      if (h != 511 && (w & M[len[h]]) == sym[h]) { *o++ = (u8)h; p += len[h]; continue; }
      h = sc[w & 0xffff]; if (h == 511) { *o++ = 255; *o++ = *p++; } else { *o++ = (u8)h; p += len[h]; }
    }
    if (o >= stop) return 0;
    while (p < e) { u32 r = (u32)(e - p), c = find(ld(p) & M[r], r); if (c == 511) { *o++ = 255; *o++ = *p++; } else { *o++ = (u8)c; p += len[c]; } }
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
