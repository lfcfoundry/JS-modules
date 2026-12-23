/* Copyright (c) 2026 LFC Foundry. MIT License.
   sq.c: SQLite table pages -> typed columns, for sqlite-open.js. scan() reads the rows of leaf pages already in memory and notes, for every cell, its kind and its number or where its
   bytes are; gather() then lays one column's texts (or blobs) end to end, with where each one ends in UTF-16 units, so the page can decode them in one go and cut strings.
   Kinds: 0 NULL, 1 number, 2 text, 3 blob, 4 the row is older than the column (the column's default applies). */
typedef unsigned char u8; typedef unsigned int u32; typedef long long i64; typedef unsigned long long u64;
#define X(n) __attribute__((export_name(n)))
static u32 PS, U, NC, ALIAS, CAP, N, RP, RC, RPL, ROFF; static i64 RID;
static u8 *KIND; static double *NUM; static u32 *PTR, *LEN, *FLAG, *TB, *BB;
/* memory from base: NUM[nc][cap], PTR[nc][cap], LEN[nc][cap], FLAG[nc], TB[nc] text bytes, BB[nc] blob bytes, KIND[nc][cap]; returns the first free byte */
X("reset") void reset(void) { N = 0; for (u32 c = 0; c < NC; c++) FLAG[c] = TB[c] = BB[c] = 0; }
X("setup") u32 setup(u32 ps, u32 usable, u32 nc, u32 alias, u32 cap, u32 base) {
  PS = ps; U = usable; NC = nc; ALIAS = alias; CAP = cap; u32 p = (base + 15) & ~15u, k = nc * cap;
  NUM = (double*)p; p += k * 8; PTR = (u32*)p; p += k * 4; LEN = (u32*)p; p += k * 4; FLAG = (u32*)p; p += nc * 4; TB = (u32*)p; p += nc * 4; BB = (u32*)p; p += nc * 4; KIND = (u8*)p; p += k;
  reset(); return (p + 15) & ~15u;
}
X("rows") u32 rows(void) { return N; }
X("num_ptr") u32 num_ptr(u32 c) { return (u32)(NUM + c * CAP); }
X("kind_ptr") u32 kind_ptr(u32 c) { return (u32)(KIND + c * CAP); }
X("flags") u32 flags(u32 c) { return FLAG[c]; }        /* bit k: the column holds kind k; bit 5: a whole number beyond 2^53 */
X("text_bytes") u32 text_bytes(u32 c) { return TB[c]; }
X("blob_bytes") u32 blob_bytes(u32 c) { return BB[c]; }
X("at_page") u32 at_page(void) { return RP; }
X("at_cell") u32 at_cell(void) { return RC; }
X("ov_len") u32 ov_len(void) { return RPL; }
X("ov_off") u32 ov_off(void) { return ROFF; }
X("ov_lo") u32 ov_lo(void) { return (u32)RID; }
X("ov_hi") u32 ov_hi(void) { return (u32)((u64)RID >> 32); }
static inline u32 varint(const u8* p, u64* v) {
  if (p[0] < 128) { *v = p[0]; return 1; }
  if (p[1] < 128) { *v = ((u32)(p[0] & 127) << 7) | p[1]; return 2; }
  u64 x = 0; for (int i = 0; i < 8; i++) { x = (x << 7) | (p[i] & 127); if (p[i] < 128) { *v = x; return i + 1; } } *v = (x << 8) | p[8]; return 9;
}
static int rec(const u8* b, u32 len, i64 rowid) {   /* 0 ok, 2 damaged */
  const double nan = __builtin_nan(""); u64 hl, t; u32 o = varint(b, &hl), c = 0; if (hl > len || hl < o) return 2; u32 he = (u32)hl, d = he; const u32 r = N;
  double* num = NUM + r; u32 *ptr = PTR + r, *ln = LEN + r; u8* kd = KIND + r;
  for (; o < he && c < NC; c++, num += CAP, ptr += CAP, ln += CAP, kd += CAP) {
    o += varint(b + o, &t); u32 k = 0; double v = nan;
    if (t >= 12) {
      u64 l64 = (t - 12) >> 1; if (l64 > len - d) return 2; u32 l = (u32)l64; k = t & 1 ? 2 : 3; *ptr = (u32)(b + d); *ln = l; if (k == 2) TB[c] += l; else BB[c] += l; d += l;
    } else if (t == 0) { if (c == ALIAS) { k = 1; v = (double)rowid; if (rowid > 9007199254740992LL || rowid < -9007199254740992LL) FLAG[c] |= 32; } }
    else {
      k = 1;
      if (t <= 6) { u32 l = t == 5 ? 6 : t == 6 ? 8 : (u32)t; if (l > len - d) return 2; i64 x = (signed char)b[d]; for (u32 j = 1; j < l; j++) x = (i64)((u64)x << 8) | b[d + j]; d += l; v = (double)x; if (l == 8 && (x > 9007199254740992LL || x < -9007199254740992LL)) FLAG[c] |= 32; }
      else if (t == 7) { if (8 > len - d) return 2; u64 x = 0; for (int j = 0; j < 8; j++) x = (x << 8) | b[d + j]; __builtin_memcpy(&v, &x, 8); d += 8; }
      else if (t == 8) v = 0; else if (t == 9) v = 1; else return 2;
    }
    *num = v; *kd = k; FLAG[c] |= 1u << k;
  }
  for (; c < NC; c++, num += CAP, kd += CAP) { *num = nan; *kd = 4; FLAG[c] |= 16; }
  N++; return 0;
}
/* Rows of n leaf pages at pg, from page p0, cell c0. first: which of them is page 1 of the file (its header sits 100 bytes in), or n.
   0 done, 1 full (gather, reset, go on from at_page/at_cell), 2 damaged, 3 the cell at at_page/at_cell spills onto other pages (JS puts it together and calls record) */
X("scan") u32 scan(u32 pg, u32 n, u32 p0, u32 c0, u32 first) {
  for (u32 pi = p0; pi < n; pi++, c0 = 0) {
    const u8 *p = (const u8*)(pg + pi * PS), *h = p + (pi == first ? 100 : 0); RP = pi; if (h[0] != 13) return 2;
    u32 nc = (h[3] << 8) | h[4]; if ((u32)(h - p) + 8 + nc * 2 > PS) return 2;
    for (u32 ci = c0; ci < nc; ci++) {
      RC = ci; if (N >= CAP) return 1;
      u32 o = (h[8 + 2 * ci] << 8) | h[9 + 2 * ci]; if (o + 4 > PS) return 2; u64 pl, id; o += varint(p + o, &pl); o += varint(p + o, &id);
      if (pl > U - 35) { if (pl > 0x7fffffff) return 2; RPL = (u32)pl; ROFF = o; RID = (i64)id; return 3; }
      if (o + pl > PS) return 2;
      if (rec(p + o, (u32)pl, (i64)id)) return 2;
    }
  }
  return 0;
}
X("record") u32 record(u32 ptr, u32 len, u32 lo, u32 hi) { if (N >= CAP) return 1; return rec((const u8*)ptr, len, (i64)(((u64)hi << 32) | lo)); }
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
/* column c's texts (kind 2) or blobs (kind 3) end to end at out; ends[r] = where row r's ends: UTF-16 units for UTF-8 text (utf8 = 1), bytes otherwise. Returns the last end.
   Sets bit 6 of the column's flags when a text is not valid (UTF-8: a wrong byte; UTF-16, utf8 = 2: an odd length): the ends are then not to be used, and gather is asked again with utf8 = 0. */
X("gather") u32 gather(u32 c, u32 kind, u32 out, u32 ends, u32 utf8) {
  const u8* kd = KIND + c * CAP; const u32 *ptr = PTR + c * CAP, *ln = LEN + c * CAP; u8* o = (u8*)out; u32* e = (u32*)ends; u32 at = 0;
  for (u32 r = 0; r < N; r++) {
    if (kd[r] == kind) {
      const u8* s = (const u8*)ptr[r]; u32 l = ln[r], u = l;
      if (utf8 != 1) { __builtin_memcpy(o, s, l); if (utf8 == 2 && (l & 1)) FLAG[c] |= 64; }
      else { u32 hi = 0; for (u32 i = 0; i < l; i++) { o[i] = s[i]; hi |= s[i]; } if (hi & 128) { u = units(s, l); if (u == ~0u) { u = 0; FLAG[c] |= 64; } } }
      o += l; at += u;
    }
    e[r] = at;
  }
  return at;
}
