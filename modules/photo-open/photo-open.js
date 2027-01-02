/* photo-open 0.1.0. MIT, Copyright (c) 2026 LFC Foundry.
   Version 0.1.0 (API 0)
   Finds where and when a photo or video was taken, from the notes the camera left inside the file. JPEG, HEIC, AVIF, PNG, WebP, TIFF and most camera raw files, MP4 and MOV. Map pictures (GeoTIFF) give the area they cover.
   PhotoOpen.open(blob) -> { kind, lat, lon, when, box, note }. It hands back the place and the time and nothing else: no camera name, no serial number. */
(function (G) { 'use strict';
const str = (u, a, n) => { let s = ''; for (let i = a; i < a + n && i < u.length; i++) s += String.fromCharCode(u[i]); return s; };
const read = async (b, a, n) => new Uint8Array(await b.slice(a, a + n).arrayBuffer());
async function kind(b) {
  const h = await read(b, 0, 32); if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return 'jpeg'; if (str(h, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png'; if (str(h, 0, 4) === 'RIFF' && str(h, 8, 4) === 'WEBP') return 'webp'; if (str(h, 0, 6) === 'GIF87a' || str(h, 0, 6) === 'GIF89a') return 'gif';
  const t = str(h, 0, 4); if (t === 'II*\0' || t === 'MM\0*' || t === 'II+\0' || t === 'MM\0+') return 'tiff'; if (str(h, 4, 4) === 'ftyp') { const br = str(h, 8, 4); return /^(heic|heix|hevc|heim|heis|mif1|msf1|avif|avis)$/.test(br) ? 'heic' : 'video'; } return null;
}
// One TIFF block (Exif is one): reader for its tags. get(off, len) gives bytes counted from the start of the block.
async function tiff(get) {
  const h = await get(0, 8); if (h.length < 8) return null; const le = h[0] === 0x49; if (!le && h[0] !== 0x4d) return null; const view = u => new DataView(u.buffer, u.byteOffset, u.byteLength), SZ = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]; if (view(h).getUint16(2, le) !== 42) return null;
  const ifd = async off => { const o = new Map(); if (!off) return o; const c = await get(off, 2); if (c.length < 2) return o; const n = view(c).getUint16(0, le); if (!n || n > 2000) return o; const d = await get(off + 2, n * 12), v = view(d); for (let i = 0; i * 12 + 12 <= d.length; i++) o.set(v.getUint16(i * 12, le), { t: v.getUint16(i * 12 + 2, le), n: v.getUint32(i * 12 + 4, le), at: v.getUint32(i * 12 + 8, le), raw: d.slice(i * 12 + 8, i * 12 + 12) }); return o; };
  const val = async e => { if (!e) return null; const s = (SZ[e.t] || 1) * e.n; if (s > 1e6) return null; const u = s <= 4 ? e.raw : await get(e.at, s), v = view(u); if (u.length < s) return null; if (e.t === 2) return str(u, 0, e.n).replace(/\0[\s\S]*$/, '').trim(); const o = []; for (let i = 0; i < e.n; i++) o.push(e.t === 3 ? v.getUint16(i * 2, le) : e.t === 4 ? v.getUint32(i * 4, le) : e.t === 5 ? v.getUint32(i * 8, le) / v.getUint32(i * 8 + 4, le) : e.t === 10 ? v.getInt32(i * 8, le) / v.getInt32(i * 8 + 4, le) : e.t === 12 ? v.getFloat64(i * 8, le) : u[i]); return o; };
  return { first: view(h).getUint32(4, le), ifd, val };
}
const when = s => { const m = /^(\d{4})[:\-](\d\d)[:\-](\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(s || ''); return m && m[1] > '1900' ? m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + ':' + (m[6] || '00') : ''; };
const ok = (a, o) => Number.isFinite(a) && Number.isFinite(o) && Math.abs(a) <= 90 && Math.abs(o) <= 180 && !(a === 0 && o === 0);
async function exif(get, geo) {
  const T = await tiff(get); if (!T) return null; const d = await T.ifd(T.first), r = {}, one = async (m, k) => { const v = await T.val(m.get(k)); return Array.isArray(v) ? v[0] : v; };
  const g = await T.ifd(await one(d, 0x8825)), x = await T.ifd(await one(d, 0x8769)), deg = async (k, ref, neg) => { const v = await T.val(g.get(k)); if (!Array.isArray(v) || !v.length || !Number.isFinite(v[0])) return NaN; const s = await T.val(g.get(ref)), q = v[0] + (v[1] || 0) / 60 + (v[2] || 0) / 3600; const h = String(s || '').replace(/[\0\s]/g, '').toUpperCase(); if (!h && q > 0) { r.side = true; return NaN; } return h.startsWith(neg) ? -Math.abs(q) : q; };
  const la = await deg(2, 1, 'S'), lo = await deg(4, 3, 'W'); if (ok(la, lo)) { r.lat = la; r.lon = lo; delete r.side; } r.when = when(await T.val(x.get(0x9003))) || when(await T.val(d.get(0x0132)));
  if (geo) { const sc = await T.val(d.get(33550)), tp = await T.val(d.get(33922)), ks = await T.val(d.get(34735)), w = await one(d, 256), h = await one(d, 257); if (sc && tp && w && h) { let model = 0, pix = 1; for (let i = 4; ks && i + 3 < ks.length; i += 4) { if (ks[i] === 1024) model = ks[i + 3]; if (ks[i] === 1025) pix = ks[i + 3]; } if (model === 2 || !model && Math.abs(tp[3]) <= 180 && Math.abs(tp[4]) <= 90) { const x0 = tp[3] - tp[0] * sc[0], y0 = tp[4] + tp[1] * sc[1]; r.box = [x0, y0 - h * sc[1], x0 + w * sc[0], y0]; } else r.grid = true; } }
  return r;
}
// Exif inside a bigger file: look for its opening mark. HEIC keeps it anywhere, so the whole file is searched in steps, up to a limit.
async function findExif(b, lim) { const step = 1 << 20; for (let a = 0; a < Math.min(b.size, lim); a += step) { const u = await read(b, a, step + 16); for (let i = 0; i + 14 < u.length; i++) if (u[i] === 0x45 && u[i + 1] === 0x78 && u[i + 2] === 0x69 && u[i + 3] === 0x66 && !u[i + 4] && !u[i + 5] && (u[i + 6] === 0x49 && u[i + 7] === 0x49 && u[i + 8] === 42 || u[i + 6] === 0x4d && u[i + 7] === 0x4d && u[i + 9] === 42)) return a + i + 6; } return -1; }
async function jpegExif(b) { let p = 2; for (let k = 0; k < 60; k++) { const h = await read(b, p, 10); if (h.length < 10 || h[0] !== 0xff) return -1; if (h[1] === 0xff) { p++; continue; } if (h[1] === 0xda || h[1] === 0xd9) return -1; const n = h[2] << 8 | h[3]; if (h[1] === 0xe1 && str(h, 4, 6) === 'Exif\0\0') return p + 10; p += 2 + n; } return -1; }
async function chunks(b, k) { let p = k === 'png' ? 8 : 12; for (let i = 0; i < 5000 && p + 8 <= b.size; i++) { const h = await read(b, p, 14), v = new DataView(h.buffer); if (k === 'png') { const n = v.getUint32(0); if (str(h, 4, 4) === 'eXIf') return p + 8; if (str(h, 4, 4) === 'IEND') return -1; p += 12 + n; } else { const n = v.getUint32(4, true); if (str(h, 0, 4) === 'EXIF') return p + 8 + (str(h, 8, 6) === 'Exif\0\0' ? 6 : 0); p += 8 + n + (n & 1); } } return -1; }
// Videos: the boxes of an MP4 or MOV are walked down to the "moov" box, which is small and holds the place and the time.
async function video(b) { let p = 0; const r = {}; for (let i = 0; i < 400 && p + 8 <= b.size; i++) { const h = await read(b, p, 16); if (h.length < 8) break; const v = new DataView(h.buffer); let n = v.getUint32(0); if (n === 1 && h.length === 16) n = Number(v.getBigUint64(8)); if (n === 0) n = b.size - p; if (n < 8) break;
    if (str(h, 4, 4) === 'moov') { const u = await read(b, p, Math.min(n, 32 << 20)); let s = ''; for (let a = 0; a < u.length; a += 8192) s += String.fromCharCode.apply(null, u.subarray(a, a + 8192)); const m = /(?:\xa9xyz|ISO6709)[\s\S]{0,400}?([+-]\d{2}(?:\.\d+)?)([+-]\d{3}(?:\.\d+)?)/.exec(s) || /data[\s\S]{8}([+-]\d{2}\.\d+)([+-]\d{3}\.\d+)/.exec(s); if (m && ok(+m[1], +m[2])) { r.lat = +m[1]; r.lon = +m[2]; }
      const q = s.indexOf('mvhd'); if (q > 0) { const w = new DataView(u.buffer, q + 4), t = w.getUint8(0) === 1 ? Number(w.getBigUint64(4)) : w.getUint32(4); if (t > 2082844800) r.when = new Date((t - 2082844800) * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'; } break; } p += n; } return r; }
async function open(b) {
  const k = await kind(b); if (!k) throw new Error('This is not a photo or video that photo-open knows.'); let at = -1, r = null;
  if (k === 'video') r = await video(b); else if (k === 'tiff') r = await exif((a, n) => read(b, a, n), true); else { at = k === 'jpeg' ? await jpegExif(b) : k === 'png' || k === 'webp' ? await chunks(b, k) : k === 'heic' ? await findExif(b, 64 << 20) : -1; if (at > 0) r = await exif((a, n) => read(b, at + a, n)); }
  r = r || {}; const out = { kind: k, lat: r.lat ?? null, lon: r.lon ?? null, when: r.when || '', box: r.box || null, note: '' };
  if (out.lat == null && !out.box) out.note = r.side ? 'This picture holds numbers for a place, but not whether they are north or south, east or west, so the place was not used.' : r.grid ? 'This map picture uses a map grid that photo-open cannot turn into longitude and latitude.' : 'This ' + (k === 'video' ? 'video' : 'picture') + ' does not say where it was taken. Many apps and websites remove that when they save or send one.'; return out;
}
const API = { version: '0.1.0', kind, open }; G.PhotoOpen = API; if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
