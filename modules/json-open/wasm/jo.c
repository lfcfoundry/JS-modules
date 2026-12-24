/* Copyright (c) 2026 LFC Foundry. MIT License.
   jo.c: rows of JSON objects -> typed columns, for json-open.js. scan() reads whole rows from bytes already in memory and notes, for every cell, its kind and its number or where its
   text is; nums() and gather() then lay one column out. A key inside an inner object is its own column (a node: the key and the node it sits in), at any depth.
   Kinds: 0 nothing or null, 1 number, 2 text, 3 true, 4 false, 5 a list (or an empty object) as it is written, 6 a number whose exact value JavaScript works out. */
#include <wasm_simd128.h>
typedef unsigned char u8; typedef unsigned int u32; typedef int i32; typedef long long i64; typedef unsigned long long u64;
#define X(n) __attribute__((export_name(n)))
#define MAXN 16384
#define HB 65536
#define KEYS (2u << 20)
enum { DONE = 0, FULL = 1, BAD = 2, COLS = 3, ROW = 4, END = 5, KEYSFULL = 6, DEEP = 7, MORE = 8 };
static u8 keyb[KEYS]; static u32 kn, nn, nc, NCAP, CAP, N, POS, SC, SCB, NH, HCAP;
static u32 par[MAXN], kat[MAXN], klen[MAXN], nxt[MAXN], colof[MAXN], nodeof[MAXN]; static i32 hb[HB];
static double *NUM; static u32 *PTR, *LEN, *HARD; static u8* KIND; static u32 big[MAXN];
static const double P10[23] = { 1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22 };
static const u64 I10[20] = { 1ull, 10ull, 100ull, 1000ull, 10000ull, 100000ull, 1000000ull, 10000000ull, 100000000ull, 1000000000ull, 10000000000ull, 100000000000ull, 1000000000000ull, 10000000000000ull, 100000000000000ull, 1000000000000000ull, 10000000000000000ull, 100000000000000000ull, 1000000000000000000ull, 10000000000000000000ull };
X("forget") void forget(void) { nn = 1; nc = 0; kn = 0; nxt[0] = 0; par[0] = ~0u; for (u32 i = 0; i < HB; i++) hb[i] = -1; }   /* node 0: the row itself */
/* memory from base: NUM[ncap][cap], PTR, LEN, KIND, HARD[hcap] (col, row pairs); returns the first free byte */
X("setup") u32 setup(u32 ncap, u32 cap, u32 base) {
  NCAP = ncap; CAP = cap; u32 p = (base + 15) & ~15u, k = ncap * cap; NUM = (double*)p; p += k * 8; PTR = (u32*)p; p += k * 4; LEN = (u32*)p; p += k * 4; HARD = (u32*)p; HCAP = 65536; p += HCAP * 8; KIND = (u8*)p; p += k;
  __builtin_memset(KIND, 0, k); N = NH = 0; return (p + 15) & ~15u;
}
X("reset") void reset(void) { for (u32 c = 0; c < nc; c++) { __builtin_memset(KIND + c * CAP, 0, N); big[c] = 0; } N = NH = 0; }
X("rows") u32 rows(void) { return N; }
X("cols") u32 cols(void) { return nc; }
X("nodes") u32 nodes(void) { return nn; }
X("node_par") u32 node_par(u32 i) { return par[i]; }
X("node_key") u32 node_key(u32 i) { return (u32)(keyb + kat[i]); }
X("node_len") u32 node_len(u32 i) { return klen[i]; }
X("node_col") u32 node_col(u32 i) { return colof[i]; }      /* ~0: only null so far, or only inner keys */
X("pos") u32 pos(void) { return POS; }
X("hard") u32 hard(void) { return NH; }
X("hard_ptr") u32 hard_ptr(void) { return (u32)HARD; }
X("cell_ptr") u32 cell_ptr(u32 c, u32 r) { return PTR[c * CAP + r]; }
X("cell_len") u32 cell_len(u32 c, u32 r) { return LEN[c * CAP + r]; }
X("set_num") void set_num(u32 c, u32 r, double v) { NUM[c * CAP + r] = v; KIND[c * CAP + r] = 1; }
X("kind_ptr") u32 kind_ptr(u32 c) { return (u32)(KIND + c * CAP); }
X("flags") u32 flags(u32 c) { const u8* k = KIND + c * CAP; u32 f = 0; for (u32 r = 0; r < N; r++) f |= 1u << k[r]; return f | (big[c] ? 128 : 0); }

static inline int same(const u8* a, const u8* b, u32 n) { while (n >= 8) { u64 x, y; __builtin_memcpy(&x, a, 8); __builtin_memcpy(&y, b, 8); if (x != y) return 0; a += 8; b += 8; n -= 8; } while (n--) if (*a++ != *b++) return 0; return 1; }
static i32 node(u32 parent, const u8* k, u32 l) {
  u32 h = 2166136261u ^ parent * 40503u; for (u32 i = 0; i < l; i++) h = (h ^ k[i]) * 16777619u; h ^= h >> 15; h &= HB - 1;
  for (i32 x; (x = hb[h]) >= 0; h = (h + 1) & (HB - 1)) if (par[x] == parent && klen[x] == l && same(keyb + kat[x], k, l)) return x;
  if (nn >= MAXN || l > KEYS - kn) return -1;
  __builtin_memcpy(keyb + kn, k, l); par[nn] = parent; kat[nn] = kn; klen[nn] = l; nxt[nn] = 0; colof[nn] = ~0u; kn += l; hb[h] = nn; return nn++;
}
static inline int ws(u8 c) { return c == 32 || c == 10 || c == 13 || c == 9; }
#define SKIP do { while (p < e && ws(*p)) p++; if (p >= e) return MORE; } while (0)
static int hex4(const u8* p, u32* v) { u32 x = 0; for (int i = 0; i < 4; i++) { u8 c = p[i], d = c | 32; x <<= 4; if (c >= '0' && c <= '9') x |= c - '0'; else if (d >= 'a' && d <= 'f') x |= d - 'a' + 10; else return 0; } *v = x; return 1; }
/* a string whose opening quote is at *pp: where its text is (in the bytes, or put together in the scratch space when it has escapes) */
static int str(const u8** pp, const u8* e, const u8** at, u32* len) {
  const u8 *p = *pp + 1, *s = p; const v128_t Q = wasm_i8x16_splat('"'), B = wasm_i8x16_splat('\\'), C = wasm_u8x16_splat(32); u8* o = 0;
  for (;;) {
    const u8* s0 = p;
    for (;;) {   /* the caller leaves 64 bytes after the end that may be read */
      v128_t v = wasm_v128_load(p); u32 m = wasm_i8x16_bitmask(wasm_v128_or(wasm_v128_or(wasm_i8x16_eq(v, Q), wasm_i8x16_eq(v, B)), wasm_u8x16_lt(v, C)));
      if (m) { p += __builtin_ctz(m); break; } p += 16; if (p >= e) return MORE;
    }
    if (p >= e) return MORE; u8 c = *p; if (c < 32) return BAD;
    if (c == '"') { if (o) { __builtin_memcpy(o, s0, p - s0); o += p - s0; *at = (u8*)SC; *len = (u32)o - SC; SC = (u32)o; } else { *at = s; *len = p - s; } *pp = p + 1; return 0; }
    if (!o) o = (u8*)SC; __builtin_memcpy(o, s0, p - s0); o += p - s0;
    if (p + 2 > e) return MORE; c = p[1];
    if (c == 'u') {
      if (p + 6 > e) return MORE; u32 v, w; if (!hex4(p + 2, &v)) return BAD; p += 6;
      if (v >= 0xD800 && v < 0xE000) { if (v < 0xDC00) { if (p + 2 > e || (p[0] == '\\' && p[1] == 'u' && p + 6 > e)) return MORE; if (p[0] == '\\' && p[1] == 'u' && hex4(p + 2, &w) && w >= 0xDC00 && w < 0xE000) { p += 6; v = 0x10000 + ((v - 0xD800) << 10) + (w - 0xDC00); } else v = 0xFFFD; } else v = 0xFFFD; }
      if (v < 0x80) *o++ = v; else if (v < 0x800) { *o++ = 0xC0 | v >> 6; *o++ = 0x80 | (v & 63); } else if (v < 0x10000) { *o++ = 0xE0 | v >> 12; *o++ = 0x80 | (v >> 6 & 63); *o++ = 0x80 | (v & 63); } else { *o++ = 0xF0 | v >> 18; *o++ = 0x80 | (v >> 12 & 63); *o++ = 0x80 | (v >> 6 & 63); *o++ = 0x80 | (v & 63); }
      continue;
    }
    c = c == 'n' ? 10 : c == 't' ? 9 : c == 'r' ? 13 : c == 'b' ? 8 : c == 'f' ? 12 : c == '"' || c == '\\' || c == '/' ? c : 0; if (!c) return BAD; *o++ = c; p += 2;
  }
}
static inline void mul(u64 a, u64 b, u64* hi, u64* lo) { u64 a0 = (u32)a, a1 = a >> 32, b0 = (u32)b, b1 = b >> 32, x = a0 * b0, y = a1 * b0 + (x >> 32), z = a0 * b1 + (u32)y; *lo = z << 32 | (u32)x; *hi = a1 * b1 + (y >> 32) + (z >> 32); }
/* m / 10^k (m up to 2^64, k 1 to 19) rounded to the nearest double: a quick quotient, then checked against its neighbors in whole numbers. Returns 0 when it is not sure. */
static int quot(u64 m, u32 k, double* out) {
  double x = (double)m / P10[k]; const u64 t = I10[k];
  for (int turn = 0; turn < 4; turn++) {
    u64 b; __builtin_memcpy(&b, &x, 8); i32 ex = (i32)(b >> 52) - 1075; u64 f = (b & 0xFFFFFFFFFFFFFull) | 0x10000000000000ull; if (ex >= 0 || ex < -120 || f == 0x10000000000000ull) return 0;
    u32 sh = 1 - ex; u64 mh = sh >= 64 ? (sh >= 128 ? 0 : m << (sh - 64)) : m >> (64 - sh), ml = sh >= 64 ? 0 : m << sh, uh, ul, dh, dl; if (sh > 64 && sh - 64 && m >> (128 - sh)) return 0;
    mul(2 * f + 1, t, &uh, &ul); mul(2 * f - 1, t, &dh, &dl);   /* the points half way to the next and to the previous double, times 2 * 10^k */
    int up = mh > uh || (mh == uh && (ml > ul || (ml == ul && (f & 1)))), down = mh < dh || (mh == dh && (ml < dl || (ml == dl && (f & 1))));
    if (!up && !down) { *out = x; return 1; } b += up ? 1 : -1; __builtin_memcpy(&x, &b, 8);
  }
  return 0;
}
static int number(const u8** pp, const u8* e, u32 c, u32 r) {
  const u8 *p = *pp, *s = p; int neg = 0; if (*p == '-') { neg = 1; p++; } if (p >= e) return MORE;
  u64 m = 0; u32 dg = 0, fr = 0; i32 ex = 0; int hardn = 0; const u8* d = p; if (*p == '0') { p++; if (p < e && *p >= '0' && *p <= '9') return BAD; }
  while (p < e && *p >= '0' && *p <= '9') { m = m * 10 + (*p++ - '0'); dg++; } if (p == d) return BAD; const int whole = !(p < e && (*p == '.' || (*p | 32) == 'e'));
  if (p < e && *p == '.') { p++; d = p; while (p < e && *p >= '0' && *p <= '9') { m = m * 10 + (*p++ - '0'); dg += m != 0; } fr = p - d; if (!fr) return p >= e ? MORE : BAD; }
  if (p < e && (*p | 32) == 'e') { p++; int en = 0; if (p < e && (*p == '+' || *p == '-')) en = *p++ == '-'; d = p; while (p < e && *p >= '0' && *p <= '9') { if (ex < 100000) ex = ex * 10 + (*p - '0'); p++; } if (p == d) return p >= e ? MORE : BAD; if (en) ex = -ex; }
  if (p >= e) return MORE; const u32 i = c * CAP + r; ex -= (i32)fr; double v = 0;
  if (dg > 19) hardn = 1; else if (m == 0) v = 0; else if (ex == 0) v = (double)m; else if (m <= 9007199254740992ull && ex >= -22 && ex <= 22) v = ex < 0 ? (double)m / P10[-ex] : (double)m * P10[ex]; else if (ex < 0 && ex >= -19) hardn = !quot(m, -ex, &v); else hardn = 1;
  if (whole && (dg > 19 || m > 9007199254740992ull)) big[c] = 1;
  if (hardn) { PTR[i] = (u32)s; LEN[i] = p - s; KIND[i] = 6; HARD[NH * 2] = c; HARD[NH * 2 + 1] = r; NH++; } else { NUM[i] = neg ? -v : v; KIND[i] = 1; }
  *pp = p; return 0;
}
/* past a list (or an object inside one), checked like everything else but not taken apart */
static int pass(const u8** pp, const u8* e, u32 depth) {
  const u8 *p = *pp, *a; u32 l; int st; if (depth > 100) return DEEP; u8 q = *p;
  if (q == '"') { const u32 keep = SC; st = str(&p, e, &a, &l); SC = keep; if (st) return st; }
  else if (q == '[' || q == '{') {
    const u8 z = q + 2; p++; SKIP; if (*p == z) { *pp = p + 1; return 0; }
    for (;;) {
      if (q == '{') { if (*p != '"') return BAD; const u32 keep = SC; st = str(&p, e, &a, &l); SC = keep; if (st) return st; SKIP; if (*p != ':') return BAD; p++; SKIP; }
      if ((st = pass(&p, e, depth + 1))) return st; SKIP; if (*p == ',') { p++; SKIP; continue; } if (*p == z) { p++; break; } return BAD;
    }
  }
  else if (q == 't' || q == 'n') { if (p + 4 > e) return MORE; if (q == 't' ? p[1] != 'r' || p[2] != 'u' || p[3] != 'e' : p[1] != 'u' || p[2] != 'l' || p[3] != 'l') return BAD; p += 4; }
  else if (q == 'f') { if (p + 5 > e) return MORE; if (p[1] != 'a' || p[2] != 'l' || p[3] != 's' || p[4] != 'e') return BAD; p += 5; }
  else {
    if (*p == '-') p++; a = p; while (p < e && *p >= '0' && *p <= '9') p++; if (p >= e) return MORE; if (p == a || (*a == '0' && p > a + 1)) return BAD;
    if (*p == '.') { a = ++p; while (p < e && *p >= '0' && *p <= '9') p++; if (p >= e) return MORE; if (p == a) return BAD; }
    if ((*p | 32) == 'e') { p++; if (p < e && (*p == '+' || *p == '-')) p++; a = p; while (p < e && *p >= '0' && *p <= '9') p++; if (p >= e) return MORE; if (p == a) return BAD; }
  }
  *pp = p; return 0;
}
static int col(u32 nd, u32* c) { if (colof[nd] == ~0u) { if (nc >= NCAP) return COLS; nodeof[nc] = nd; big[nc] = 0; colof[nd] = nc++; } *c = colof[nd]; return 0; }
/* the members of an object whose opening brace is behind p */
static int object(const u8** pp, const u8* e, u32 parent, u32 r, u32 depth) {
  const u8* p = *pp; u32 last = parent, c, l; const u8* a; int st, first = 1; if (depth > 100) return DEEP;
  for (;;) {
    SKIP; if (*p == '}') { if (!first) return BAD; p++; break; } if (*p != '"') return BAD; first = 0;
    if ((st = str(&p, e, &a, &l))) return st;
    i32 x = nxt[last]; if (!(x && par[x] == parent && klen[x] == l && same(keyb + kat[x], a, l))) { x = node(parent, a, l); if (x < 0) return KEYSFULL; nxt[last] = x; } last = x;   /* rows mostly repeat the same keys in the same order */
    SKIP; if (*p != ':') return BAD; p++; SKIP;
    u8 q = *p;
    if (q == '"') { if ((st = col(x, &c)) || (st = str(&p, e, &a, &l))) return st; u32 i = c * CAP + r; PTR[i] = (u32)a; LEN[i] = l; KIND[i] = 2; }
    else if (q == '-' || (q >= '0' && q <= '9')) { if ((st = col(x, &c))) return st; if (NH >= HCAP) return FULL; if ((st = number(&p, e, c, r))) return st; }
    else if (q == 'n') { if (p + 4 > e) return MORE; if (p[1] != 'u' || p[2] != 'l' || p[3] != 'l') return BAD; p += 4; if (colof[x] != ~0u) KIND[colof[x] * CAP + r] = 0; }
    else if (q == 't') { if (p + 4 > e) return MORE; if (p[1] != 'r' || p[2] != 'u' || p[3] != 'e') return BAD; if ((st = col(x, &c))) return st; p += 4; KIND[c * CAP + r] = 3; }
    else if (q == 'f') { if (p + 5 > e) return MORE; if (p[1] != 'a' || p[2] != 'l' || p[3] != 's' || p[4] != 'e') return BAD; if ((st = col(x, &c))) return st; p += 5; KIND[c * CAP + r] = 4; }
    else if (q == '[') { if ((st = col(x, &c))) return st; const u8* s = p; if ((st = pass(&p, e, 0))) return st; u32 i = c * CAP + r; PTR[i] = (u32)s; LEN[i] = p - s; KIND[i] = 5; }
    else if (q == '{') {
      const u8* s = p++; SKIP;
      if (*p == '}') { if ((st = col(x, &c))) return st; p++; u32 i = c * CAP + r; PTR[i] = (u32)s; LEN[i] = p - s; KIND[i] = 5; }
      else if ((st = object(&p, e, x, r, depth + 1))) return st;
    }
    else return BAD;
    SKIP; if (*p == ',') { p++; SKIP; if (*p != '"') return BAD; continue; } if (*p == '}') { p++; break; } return BAD;
  }
  *pp = p; return 0;
}
/* Rows from at to end. sep: 0 a row comes next, 1 a comma or the end of the list comes next (arr = 1), 2 rows with only white space between them. scratch: free space as long as the bytes.
   Answers with pos() = the start of the first row not taken. DONE all rows read, END the list has ended, FULL / COLS flush (and set up more columns) and go on, MORE a row goes on past the end. */
static u32 SEP; X("sep") u32 sep(void) { return SEP; }
X("scan") u32 scan(u32 at, u32 end, u32 s, u32 scratch) {
  const u8 *p = (const u8*)at, *e = (const u8*)end; SC = scratch; SEP = s; int st;
  for (;;) {
    while (p < e && ws(*p)) p++; POS = (u32)p; if (p >= e) return DONE;
    if (SEP == 1) { if (*p == ']') { POS = (u32)p + 1; return END; } if (*p != ',') return BAD; p++; SEP = 0; continue; }
    if (*p == ']' && SEP == 3) { POS = (u32)p + 1; return END; }   /* 3: the list has just begun, so it may be empty */
    if (*p != '{') return ROW; if (N >= CAP) return FULL; p++; const u32 nh = NH;
    if ((st = object(&p, e, 0, N, 0))) { for (u32 c = 0; c < nc; c++) KIND[c * CAP + N] = 0; NH = nh; if (st == BAD) POS = (u32)p; return st; }
    N++; if (SEP != 2) SEP = 1;
  }
}
/* column c's numbers, NaN where there is none */
X("nums") void nums(u32 c, u32 out) { const u8* k = KIND + c * CAP; const double* v = NUM + c * CAP; double* o = (double*)out; const double nan = __builtin_nan(""); for (u32 r = 0; r < N; r++) o[r] = k[r] == 1 ? v[r] : nan; }
/* the UTF-16 length of l bytes of UTF-8, or ~0 when they are not valid UTF-8 (the same rules as a browser's TextDecoder) */
static u32 units(const u8* s, u32 l) {
  u32 u = 0, i = 0;
  while (i < l) {
    u32 c = s[i], n, lo = 0x80, hi = 0xBF;
    if (c < 128) { i++; u++; continue; }
    if (c < 0xC2 || c > 0xF4) return ~0u;
    if (c < 0xE0) n = 1; else if (c < 0xF0) { n = 2; if (c == 0xE0) lo = 0xA0; else if (c == 0xED) hi = 0x9F; } else { n = 3; if (c == 0xF0) lo = 0x90; else if (c == 0xF4) hi = 0x8F; }
    if (n >= l - i || s[i + 1] < lo || s[i + 1] > hi) return ~0u;
    for (u32 j = 2; j <= n; j++) if ((s[i + j] & 0xC0) != 0x80) return ~0u;
    i += n + 1; u += n == 3 ? 2 : 1;
  }
  return u;
}
static u32 WRONG; X("wrong") u32 wrong(void) { return WRONG; }
/* column c's texts (kinds 2 and 5) end to end at out; ends[r] = where row r's ends, in UTF-16 units (utf8 = 1) or bytes. Returns the bytes written; wrong() = 1 when a text is not valid UTF-8, then ask again with utf8 = 0. */
X("gather") u32 gather(u32 c, u32 out, u32 ends, u32 utf8) {
  const u8* kd = KIND + c * CAP; const u32 *ptr = PTR + c * CAP, *ln = LEN + c * CAP; u8* o = (u8*)out; u32 *e = (u32*)ends, at = 0; WRONG = 0;
  for (u32 r = 0; r < N; r++) {
    if (kd[r] == 2 || kd[r] == 5) {
      const u8* s = (const u8*)ptr[r]; u32 l = ln[r], u = l, i = 0; v128_t h = wasm_i32x4_const(0, 0, 0, 0); u32 hi = 0;
      for (; i + 16 <= l; i += 16) { v128_t v = wasm_v128_load(s + i); wasm_v128_store(o + i, v); h = wasm_v128_or(h, v); }
      for (; i < l; i++) { o[i] = s[i]; hi |= s[i]; }
      if (utf8 && ((hi & 128) || wasm_i8x16_bitmask(h))) { u = units(s, l); if (u == ~0u) { u = 0; WRONG = 1; } }
      o += l; at += u;
    }
    e[r] = at;
  }
  return (u32)o - out;
}
