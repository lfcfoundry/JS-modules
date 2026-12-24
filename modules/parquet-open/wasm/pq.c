/* Copyright (c) 2026 LFC Foundry. MIT License.
 * The Parquet page decoder of parquet-open: unpacks a page and turns its values into plain columns. Every function checks its bounds: a damaged page gives -1, never a wrong read.
 * Own code from the public format documents: Parquet https://github.com/apache/parquet-format (Encodings.md, LogicalTypes.md), Snappy https://github.com/google/snappy/blob/main/format_description.txt,
 * LZ4 https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md. zstd and libdeflate (build.sh) are linked in for ZSTD and GZIP pages.
 * The caller leaves 64 spare bytes after every output and input, so short copies can move 16 bytes at a time. */
#include <wasm_simd128.h>
#include <stddef.h>
#define ZSTD_STATIC_LINKING_ONLY
#include "zstd.h"
#include "libdeflate.h"
typedef unsigned char u8; typedef signed char i8; typedef unsigned short u16; typedef unsigned int u32; typedef int i32; typedef unsigned long long u64; typedef long long i64;
#define EXPORT(n) __attribute__((export_name(#n))) n
#define IN static inline __attribute__((always_inline))
extern u8 __heap_base;
IN u32 l32(const void *p) { u32 v; __builtin_memcpy(&v, p, 4); return v; }
IN u64 l64(const void *p) { u64 v; __builtin_memcpy(&v, p, 8); return v; }
IN void c16(u8 *o, const u8 *p) { wasm_v128_store(o, wasm_v128_load(p)); }
/* short copies: 16 bytes at a time, long ones in one go */
IN void cp(u8 *o, const u8 *p, u32 n) { if (n <= 16) c16(o, p); else if (n <= 64) { for (u32 i = 0; i < n; i += 16) c16(o + i, p + i); } else __builtin_memcpy(o, p, n); }

/* ---- memory: zstd and libdeflate ask for their work areas once; everything above base() belongs to the caller ---- */
static u8 *top; static ZSTD_DCtx *zd; static struct libdeflate_decompressor *gd;
void *lfc_malloc(size_t n) {
  u8 *p; if (!top) top = (u8 *)(((size_t)&__heap_base + 63) & ~(size_t)63); p = top; top += (n + 63) & ~(size_t)63;
  size_t have = (size_t)__builtin_wasm_memory_size(0) << 16; if ((size_t)top > have && __builtin_wasm_memory_grow(0, ((size_t)top - have + 65535) >> 16) == (size_t)-1) return 0;
  return p;
}
void *lfc_calloc(size_t n, size_t m) { u8 *p = lfc_malloc(n * m); if (p) __builtin_memset(p, 0, n * m); return p; }
void lfc_free(void *p) { (void)p; }
void *malloc(size_t n) { return lfc_malloc(n); } void free(void *p) { (void)p; }
u8 *EXPORT(base)(void) { if (!zd) { libdeflate_set_memory_allocator(lfc_malloc, lfc_free); zd = ZSTD_createDCtx(); gd = libdeflate_alloc_decompressor(); } return top; }

/* ---- unpacking a page ---- */
static int unsnap(const u8 *s, u32 n, u8 *d, u32 cap) {
  const u8 *p = s, *e = s + n; u32 len = 0; int sh = 0; u8 c;
  do { if (p >= e || sh > 28) return -1; c = *p++; len |= (u32)(c & 127) << sh; sh += 7; } while (c & 128);
  if (len > cap) return -1;
  u8 *o = d, *oe = d + len;
  while (p < e) {
    u32 tag = *p++, l, off;
    switch (tag & 3) {
      case 0: l = tag >> 2;
        if (l < 16) { l++; if (l > (u32)(e - p) || l > (u32)(oe - o)) return -1; c16(o, p); p += l; o += l; continue; }
        if (l >= 60) { u32 nb = l - 59; if (nb > (u32)(e - p)) return -1; l = 0; for (u32 i = 0; i < nb; i++) l |= (u32)p[i] << (8 * i); p += nb; if (l == 0xFFFFFFFFu) return -1; } l++;
        if (l > (u32)(e - p) || l > (u32)(oe - o)) return -1; cp(o, p, l); p += l; o += l; continue;
      case 1: if (p >= e) return -1; l = ((tag >> 2) & 7) + 4; off = ((tag >> 5) << 8) | *p++; break;
      case 2: if (e - p < 2) return -1; l = (tag >> 2) + 1; off = p[0] | (p[1] << 8); p += 2; break;
      default: if (e - p < 4) return -1; l = (tag >> 2) + 1; off = l32(p); p += 4;
    }
    if (off == 0 || off > (u32)(o - d) || l > (u32)(oe - o)) return -1;
    const u8 *q = o - off;
    if (off >= 16) cp(o, q, l); else if (off >= 8) { for (u32 i = 0; i < l; i += 8) { u64 x = l64(q + i); __builtin_memcpy(o + i, &x, 8); } } else for (u32 i = 0; i < l; i++) o[i] = q[i];
    o += l;
  }
  return o == oe ? (int)len : -1;
}
static int unlz4(const u8 *s, u32 n, u8 *d, u32 cap) {   /* one raw block */
  const u8 *p = s, *e = s + n; u8 *o = d, *oe = d + cap; u32 t, l, m, off, c;
  while (p < e) {
    t = *p++; l = t >> 4; if (l == 15) do { if (p >= e) return -1; c = *p++; l += c; if (l > cap) return -1; } while (c == 255);
    if (l > (u32)(e - p) || l > (u32)(oe - o)) return -1; cp(o, p, l); p += l; o += l; if (p >= e) break;
    if (e - p < 2) return -1; off = p[0] | (p[1] << 8); p += 2; m = t & 15; if (m == 15) do { if (p >= e) return -1; c = *p++; m += c; if (m > cap) return -1; } while (c == 255); m += 4;
    if (off == 0 || off > (u32)(o - d) || m > (u32)(oe - o)) return -1;
    const u8 *q = o - off; if (off >= 16) { for (u32 i = 0; i < m; i += 16) c16(o + i, q + i); } else for (u32 i = 0; i < m; i++) o[i] = q[i]; o += m;
  }
  return (int)(o - d);
}
IN u32 be32(const u8 *p) { return (u32)p[0] << 24 | p[1] << 16 | p[2] << 8 | p[3]; }
/* codec = Parquet's number: 1 SNAPPY, 2 GZIP, 5 LZ4 (older, Hadoop's framing or a plain block), 6 ZSTD, 7 LZ4_RAW. Returns the unpacked length or -1. */
/* The checksum a page may carry (CRC-32): four places 8 bytes apart are worked on side by side, 32 bytes a step, and joined at the end. */
static u32 T0[8][256], T3[8][256]; static int crcMade;
static void crcMake(void) {
  for (u32 n = 0; n < 256; n++) { u32 c = n; for (int k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320u ^ (c >> 1) : c >> 1; T0[0][n] = c; }
  for (u32 n = 0; n < 256; n++) { u32 c = T0[0][n]; for (int t = 1; t < 32; t++) { c = T0[0][c & 255] ^ (c >> 8); if (t < 8) T0[t][n] = c; else if (t > 23) T3[t - 24][n] = c; } } crcMade = 1;
}
#define STEP(T, x) (T[7][(x) & 255] ^ T[6][(x) >> 8 & 255] ^ T[5][(x) >> 16 & 255] ^ T[4][(x) >> 24 & 255] ^ T[3][(x) >> 32 & 255] ^ T[2][(x) >> 40 & 255] ^ T[1][(x) >> 48 & 255] ^ T[0][(x) >> 56])
u32 EXPORT(crc)(u32 c, const u8 *p, u32 n) {
  if (!crcMade) crcMake(); c = ~c;
  if (n >= 64) {
    u32 c1 = 0, c2 = 0, c3 = 0; u64 a, b, d, e;
    for (; n >= 64; n -= 32, p += 32) { a = l64(p) ^ c; b = l64(p + 8) ^ c1; d = l64(p + 16) ^ c2; e = l64(p + 24) ^ c3; c = STEP(T3, a); c1 = STEP(T3, b); c2 = STEP(T3, d); c3 = STEP(T3, e); }
    a = l64(p) ^ c; c = STEP(T0, a); a = l64(p + 8) ^ c1 ^ c; c = STEP(T0, a); a = l64(p + 16) ^ c2 ^ c; c = STEP(T0, a); a = l64(p + 24) ^ c3 ^ c; c = STEP(T0, a); p += 32; n -= 32;
  }
  for (; n >= 8; n -= 8, p += 8) { u64 a = l64(p) ^ c; c = STEP(T0, a); }
  while (n--) c = T0[0][(c ^ *p++) & 255] ^ (c >> 8);
  return ~c;
}
int EXPORT(unzip)(int codec, const u8 *s, u32 n, u8 *d, u32 cap) {
  if (codec == 1) return unsnap(s, n, d, cap);
  if (codec == 6) { size_t r = ZSTD_decompressDCtx(zd, d, cap, s, n); return ZSTD_isError(r) ? -1 : (int)r; }
  if (codec == 2) {   /* one or more gzip members, or a zlib stream from some old writers */
    u32 at = 0, o = 0; size_t in, out;
    if (n > 6 && (s[0] & 15) == 8 && ((s[0] << 8) | s[1]) % 31 == 0) return libdeflate_zlib_decompress(gd, s, n, d, cap, &out) ? -1 : (int)out;
    while (at < n && o <= cap) { if (libdeflate_gzip_decompress_ex(gd, s + at, n - at, d + o, cap - o, &in, &out)) return -1; at += in; o += out; if (o == cap) break; }
    return (int)o;
  }
  if (codec == 5) { u32 p = 0, o = 0; while (n - p >= 8) { u32 us = be32(s + p), cs = be32(s + p + 4); p += 8; if (cs > n - p || us > cap - o || unlz4(s + p, cs, d + o, us) != (int)us) { o = 0; p = 1; break; } p += cs; o += us; if (p == n) return (int)o; } }
  return unlz4(s, n, d, cap);
}

/* ---- run lengths and packed bits ---- */
#define UNPACK(w) static void up##w(const u8 *p, u32 *o, u32 g) { for (; g; g--, p += w, o += 8) { u32 m = (1u << w) - 1; \
  for (int k = 0; k < 8; k++) o[k] = (l32(p + (k * w >> 3)) >> ((k * w) & 7)) & m; } }
UNPACK(1) UNPACK(2) UNPACK(3) UNPACK(4) UNPACK(5) UNPACK(6) UNPACK(7) UNPACK(8) UNPACK(9) UNPACK(10) UNPACK(11) UNPACK(12) UNPACK(13) UNPACK(14) UNPACK(15) UNPACK(16) UNPACK(17) UNPACK(18) UNPACK(19) UNPACK(20)
static void unpack(const u8 *p, u32 *o, u32 g, int w) {   /* g groups of 8 values */
  switch (w) {
#define C(w) case w: up##w(p, o, g); return;
    C(1) C(2) C(3) C(4) C(5) C(6) C(7) C(8) C(9) C(10) C(11) C(12) C(13) C(14) C(15) C(16) C(17) C(18) C(19) C(20)
  }
  u32 m = w == 32 ? 0xFFFFFFFFu : (1u << w) - 1; for (u64 i = 0; i < (u64)g * 8; i++) o[i] = (u32)(l64(p + (i * w >> 3)) >> ((i * w) & 7)) & m;
}
/* one run header; returns 0 at the end or on damage */
IN int runhead(const u8 **pp, const u8 *e, u32 *h) { const u8 *p = *pp; u32 v = 0; int s = 0; u8 c; do { if (p >= e || s > 28) return 0; c = *p++; v |= (u32)(c & 127) << s; s += 7; } while (c & 128); *h = v; *pp = p; return 1; }
/* Dictionary places: n of them into o (room for 8 more), all below nd. */
int EXPORT(places)(const u8 *p, const u8 *e, int w, u32 n, u32 *o, u32 nd) {
  u32 i = 0, h, m = 0; if (w > 32) return -1; if (w == 0) { __builtin_memset(o, 0, (size_t)n * 4); return n && !nd ? -1 : 0; }
  while (i < n) {
    if (!runhead(&p, e, &h)) return -1;
    if (h & 1) { u32 g = h >> 1, need = (n - i + 7) >> 3; if (!g) continue; u32 t = g < need ? g : need; u32 left = n - i, vals = t * 8 < left ? t * 8 : left; if (((u64)vals * w + 7) >> 3 > (u64)(e - p)) return -1; unpack(p, o + i, t, w); i += vals; if ((u64)g * w >= (u64)(e - p)) p = e; else p += g * w; }
    else { u32 c = h >> 1, v = 0, b = (w + 7) >> 3; if ((u32)(e - p) < b) return -1; for (u32 k = 0; k < b; k++) v |= (u32)p[k] << (8 * k); p += b; if (c > n - i) c = n - i; for (u32 k = 0; k < c; k++) o[i + k] = v; i += c; }
  }
  for (i = 0; i < n; i++) m = m > o[i] ? m : o[i];
  return n && m >= nd ? -1 : 0;
}
/* n single bits to bytes 0 / 1 */
static void bits(const u8 *p, u32 n, u8 *o) {
  v128_t idx = wasm_i8x16_const(0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1), mk = wasm_i64x2_const_splat(0x8040201008040201ull), one = wasm_i8x16_const_splat(1); u32 i = 0;
  for (; i + 16 <= n; i += 16, p += 2) { u16 x; __builtin_memcpy(&x, p, 2); v128_t v = wasm_i8x16_swizzle(wasm_i16x8_splat(x), idx); wasm_v128_store(o + i, wasm_v128_and(wasm_i8x16_eq(wasm_v128_and(v, mk), mk), one)); }
  for (u32 k = 0; i < n; i++, k++) o[i] = (p[k >> 3] >> (k & 7)) & 1;
}
void EXPORT(yesno)(const u8 *p, u32 n, u8 *o) { bits(p, n, o); }
/* Levels (how deep each value is defined or repeated), or yes/no values: n of them as bytes. Returns how many equal max, or -1. */
int EXPORT(levels)(const u8 *p, const u8 *e, int w, u32 n, u8 *o, int max) {
  u32 i = 0, h, c = 0; static u32 tmp[1032]; if (w > 8) return -1; if (w == 0) { __builtin_memset(o, 0, n); return max == 0 ? (int)n : 0; }
  while (i < n) {
    if (!runhead(&p, e, &h)) return -1;
    if (h & 1) {
      u32 g = h >> 1, need = (n - i + 7) >> 3; if (!g) continue; u32 t = g < need ? g : need, vals = t * 8 < n - i ? t * 8 : n - i; if (((u64)vals * w + 7) >> 3 > (u64)(e - p)) return -1;
      if (w == 1) bits(p, vals, o + i); else for (u32 k = 0; k < vals; k += 1024) { u32 q = vals - k < 1024 ? vals - k : 1024; unpack(p + (k >> 3) * w, tmp, (q + 7) >> 3, w); for (u32 j = 0; j < q; j++) o[i + k + j] = (u8)tmp[j]; }
      i += vals; if ((u64)g * w >= (u64)(e - p)) p = e; else p += g * w;
    } else { u32 k = h >> 1; if (p >= e) return -1; u8 v = *p++; if (k > n - i) k = n - i; __builtin_memset(o + i, v, k); i += k; }
  }
  for (i = 0; i < n; i++) { c += o[i] == max; } for (i = 0, h = 0; i < n; i++) h |= o[i] > max; return h ? -1 : (int)c;
}

/* ---- numbers ---- */
#define BIG 9007199254740992ll
IN int far(i64 v) { return v > BIG || v < -BIG; }
/* n raw values to doubles, times mul, divided by div. how: 0 double, 1 float, 2 int32, 3 uint32, 4 int64, 5 uint64, 6 big-endian whole number of w bytes, 7 INT96 time, 8 half float, 9 int64 nanoseconds (to milliseconds).
 * Returns 1 when some value does not fit a double exactly. */
int EXPORT(num)(const u8 *s, u32 n, int how, int w, double mul, double div, double *o) {
  int f = 0; u32 i;
  switch (how) {
    case 0: if ((const u8 *)o != s) __builtin_memmove(o, s, (size_t)n * 8); break;
    case 1: for (i = 0; i < n; i++) { float x; __builtin_memcpy(&x, s + i * 4, 4); o[i] = x; } break;
    case 2: for (i = 0; i < n; i++) o[i] = (i32)l32(s + i * 4); break;
    case 3: for (i = 0; i < n; i++) o[i] = l32(s + i * 4); break;
    case 4: for (i = 0; i < n; i++) { i64 v = (i64)l64(s + (size_t)i * 8); f |= far(v); o[i] = (double)v; } break;
    case 5: for (i = 0; i < n; i++) { u64 v = l64(s + (size_t)i * 8); f |= v > (u64)BIG; o[i] = (double)v; } break;
    case 6: for (i = 0; i < n; i++, s += w) {
      u8 g = s[0] & 128 ? 255 : 0; int k = 0; while (k < w - 8) { f |= s[k] != g; k++; } u64 v = g ? ~0ull : 0; for (; k < w; k++) v = v << 8 | s[k]; if (w > 8) f |= ((i64)v < 0) != (g != 0); f |= far((i64)v); o[i] = (double)(i64)v; } break;
    case 7: for (i = 0; i < n; i++, s += 12) { i64 ns = (i64)l64(s), us = (i64)((u64)((i64)(i32)l32(s + 8) - 2440588) * 86400000000ull + (u64)(ns / 1000)); f |= ns % 1000 != 0; o[i] = (double)us; } div = 1000; break;
    case 8: for (i = 0; i < n; i++) { u32 h = s[i * 2] | s[i * 2 + 1] << 8, e = (h >> 10) & 31, m = h & 1023; double x = e == 31 ? (m ? __builtin_nan("") : __builtin_inf()) : e ? (double)(1024 + m) * (double)(1u << (e - 1)) / 16777216.0 : (double)m / 16777216.0; o[i] = h & 32768 ? -x : x; } break;
    case 9: for (i = 0; i < n; i++) { i64 v = (i64)l64(s + (size_t)i * 8), q = v / 1000; if (v % 1000) { f = 1; if (v < 0) q--; } o[i] = (double)q; } div = 1000; break;
    default: return 0;
  }
  if (mul != 1) for (i = 0; i < n; i++) o[i] *= mul;
  if (div != 1) for (i = 0; i < n; i++) o[i] /= div;
  return f;
}
/* the same values as whole 64-bit numbers, for columns a double cannot hold exactly (how 4, 5, 6 up to 8 bytes, 7, 9) */
void EXPORT(whole)(const u8 *s, u32 n, int how, int w, i64 *o) {
  if (how == 6) for (u32 i = 0; i < n; i++, s += w) { u64 v = s[0] & 128 ? ~0ull : 0; for (int k = w > 8 ? w - 8 : 0; k < w; k++) v = v << 8 | s[k]; o[i] = (i64)v; }
  else if (how == 7) for (u32 i = 0; i < n; i++, s += 12) o[i] = (i64)((u64)((i64)(i32)l32(s + 8) - 2440588) * 86400000000000ull + l64(s));
  else __builtin_memmove(o, s, (size_t)n * 8);
}
void EXPORT(pick8)(const u64 *d, const u32 *at, u32 n, u64 *o) { for (u32 i = 0; i < n; i++) o[i] = d[at[i]]; }
/* Makes room for empty cells, in place and from the back: k packed values become n, def says which are there. */
void EXPORT(spread8)(double *o, const u8 *def, u32 k, u32 n, double none) { for (u32 i = n; i--;) o[i] = def[i] ? o[--k] : none; }
void EXPORT(spread4)(u32 *o, const u8 *def, u32 k, u32 n, u32 none) { for (u32 i = n; i--;) o[i] = def[i] ? o[--k] : none; }
void EXPORT(spread1)(u8 *o, const u8 *def, u32 k, u32 n) { for (u32 i = n; i--;) o[i] = def[i] ? o[--k] : 0; }
/* the same for the ends of texts: an empty cell ends where the one before it does (from: where the first one starts) */
void EXPORT(spreadends)(u32 *o, const u8 *def, u32 k, u32 n, u32 from) { for (u32 i = n; i--;) if (def[i]) o[i] = o[--k]; else o[i] = k ? o[k - 1] : from; }
void EXPORT(flip)(u8 *o, u32 n, int max) { for (u32 i = 0; i < n; i++) o[i] = o[i] != max; }

/* ---- DELTA_BINARY_PACKED: n whole numbers of 4 or 8 bytes. Returns the length read, or -1. ---- */
IN int uv(const u8 **pp, const u8 *e, u64 *v) { const u8 *p = *pp; u64 r = 0; int s = 0; u8 c; do { if (p >= e || s > 63) return 0; c = *p++; r |= (u64)(c & 127) << s; s += 7; } while (c & 128); *v = r; *pp = p; return 1; }
IN i64 zz(u64 v) { return (i64)(v >> 1) ^ -(i64)(v & 1); }
int EXPORT(delta)(const u8 *s, const u8 *e, u32 n, int size, u8 *out) {
  const u8 *p = s; u64 bs, mb, tot, t; u64 cur; u32 o = 0; i32 *o4 = (i32 *)out; i64 *o8 = (i64 *)out;
  if (!n && p >= e) return 0;
  if (!uv(&p, e, &bs) || !uv(&p, e, &mb) || !uv(&p, e, &tot) || !uv(&p, e, &t)) return -1; cur = (u64)zz(t);
  if (tot != n || !mb || mb > 4096 || !bs || bs > (1 << 24) || bs % mb || (bs / mb) & 7) return -1; u32 per = (u32)(bs / mb);
#define PUT(v) do { if (size == 4) o4[o++] = (i32)(v); else o8[o++] = (i64)(v); } while (0)
  if (n) PUT(cur);
  while (o < n) {
    if (!uv(&p, e, &t) || (u64)(e - p) < mb) return -1; u64 md = (u64)zz(t); const u8 *ws = p; p += mb;
    for (u32 k = 0; k < mb && o < n; k++) {
      u32 w = ws[k], c = n - o < per ? n - o : per; if (w > 64) return -1; if ((((u64)c * w) + 7) >> 3 > (u64)(e - p)) return -1;
      if (w == 0) { if (size == 4) for (u32 i = 0; i < c; i++) { cur += md; o4[o++] = (i32)cur; } else for (u32 i = 0; i < c; i++) { cur += md; o8[o++] = (i64)cur; } }
      else if (w <= 57) { u64 m = (1ull << w) - 1, b = 0; if (size == 4) for (u32 i = 0; i < c; i++, b += w) { cur += md + ((l64(p + (b >> 3)) >> (b & 7)) & m); o4[o++] = (i32)cur; } else for (u32 i = 0; i < c; i++, b += w) { cur += md + ((l64(p + (b >> 3)) >> (b & 7)) & m); o8[o++] = (i64)cur; } }
      else { u64 m = w == 64 ? ~0ull : (1ull << w) - 1, b = 0; for (u32 i = 0; i < c; i++, b += w) { u32 h = b & 7; u64 x = l64(p + (b >> 3)) >> h; if (h) x |= (u64)p[(b >> 3) + 8] << (64 - h); cur += md + (x & m); PUT(cur); } }
      u64 len = (u64)per * w >> 3; if (len > (u64)(e - p)) p = e; else p += len;
    }
  }
  return (int)(p - s);
}
/* BYTE_STREAM_SPLIT: n values of w bytes put back together */
void EXPORT(unsplit)(const u8 *p, u32 n, u32 w, u8 *o) { for (u32 j = 0; j < w; j++) { const u8 *q = p + (size_t)j * n; u8 *d = o + j; for (u32 i = 0; i < n; i++, d += w) *d = q[i]; } }

/* ---- text and bytes: each value's end (counted from `from`) into ends, the bytes joined into o ---- */
int EXPORT(texts)(const u8 *p, const u8 *e, u32 n, u32 from, u32 *ends, u8 *o) {
  u8 *d = o; for (u32 i = 0; i < n; i++) { if (e - p < 4) return -1; u32 l = l32(p); p += 4; if (l > (u32)(e - p)) return -1; cp(d, p, l); p += l; d += l; ends[i] = from + (u32)(d - o); }
  return (int)(d - o);
}
void EXPORT(fixed)(u32 n, u32 w, u32 from, u32 *ends) { for (u32 i = 0; i < n; i++) ends[i] = from += w; }
/* DELTA_LENGTH_BYTE_ARRAY: the lengths go through ends */
int EXPORT(lentexts)(const u8 *p, const u8 *e, u32 n, u32 from, u32 *ends, u8 *o) {
  int r = delta(p, e, n, 4, (u8 *)ends); if (r < 0) return -1; p += r; u64 t = 0; for (u32 i = 0; i < n; i++) { if ((i32)ends[i] < 0) return -1; t += ends[i]; if (t > (u64)(e - p)) return -1; ends[i] = from + (u32)t; }
  __builtin_memcpy(o, p, (size_t)t); return (int)t;
}
/* DELTA_BYTE_ARRAY, first step: the shared starts into pre, the lengths of the rest into suf; returns the size of all values joined (or -1). *at gets the place of the bytes. */
double EXPORT(sharesize)(const u8 *p, const u8 *e, u32 n, i32 *pre, i32 *suf, u32 *at) {
  int r = delta(p, e, n, 4, (u8 *)pre), q; if (r < 0) return -1; q = delta(p + r, e, n, 4, (u8 *)suf); if (q < 0) return -1; *at = r + q; u64 t = 0, b = 0, last = 0;
  for (u32 i = 0; i < n; i++) { if (pre[i] < 0 || suf[i] < 0 || (u64)pre[i] > last) return -1; last = (u64)pre[i] + suf[i]; t += last; b += suf[i]; }
  return b > (u64)(e - p - r - q) ? -1 : (double)t;
}
void EXPORT(sharetexts)(const u8 *b, u32 n, const i32 *pre, const i32 *suf, u32 from, u32 *ends, u8 *o) {
  u8 *d = o, *last = o; for (u32 i = 0; i < n; i++) { u32 a = pre[i], c = suf[i]; u8 *s = d; if (a > 64) __builtin_memcpy(d, last, a); else for (u32 k = 0; k < a; k += 8) { u64 x = l64(last + k); __builtin_memcpy(d + k, &x, 8); } cp(d + a, b, c); b += c; d += a + c; last = s; ends[i] = from + (u32)(d - o); }
}
/* Where each text ends once the browser holds it as UTF-16: ends16. Returns the last end, or -1 when a text is not valid UTF-8 (then they are decoded one by one). */
static int okutf(const u8 *p, const u8 *e, u32 *units) {
  u32 c = 0; while (p < e) { u8 b = *p; if (b < 128) { p++; c++; continue; }
    if (b >= 0xC2 && b < 0xE0) { if (e - p < 2 || (p[1] & 0xC0) != 0x80) return 0; p += 2; c++; }
    else if ((b & 0xF0) == 0xE0) { if (e - p < 3 || (p[1] & 0xC0) != 0x80 || (p[2] & 0xC0) != 0x80 || (b == 0xE0 && p[1] < 0xA0) || (b == 0xED && p[1] > 0x9F)) return 0; p += 3; c++; }
    else if (b >= 0xF0 && b < 0xF5) { if (e - p < 4 || (p[1] & 0xC0) != 0x80 || (p[2] & 0xC0) != 0x80 || (p[3] & 0xC0) != 0x80 || (b == 0xF0 && p[1] < 0x90) || (b == 0xF4 && p[1] > 0x8F)) return 0; p += 4; c += 2; }
    else return 0; }
  *units = c; return 1;
}
int EXPORT(ascii)(const u8 *p, u32 n) { u32 i = 0; for (; i + 64 <= n; i += 64) if (wasm_i8x16_bitmask(wasm_v128_or(wasm_v128_or(wasm_v128_load(p + i), wasm_v128_load(p + i + 16)), wasm_v128_or(wasm_v128_load(p + i + 32), wasm_v128_load(p + i + 48))))) return 0; for (; i < n; i++) if (p[i] & 128) return 0; return 1; }
double EXPORT(utf16)(const u8 *o, const u32 *ends, u32 n, u32 from, u32 *e16, u32 at) {
  u32 a = from; for (u32 i = 0; i < n; i++) { u32 z = ends[i], l = z - a, u = l; const u8 *p = o + (a - from); if (!ascii(p, l) && !okutf(p, p + l, &u)) return -1; at += u; e16[i] = at; a = z; } return at;
}
