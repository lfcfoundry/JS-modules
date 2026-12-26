/*!
 * clip-writer.js: turn pictures into a short MP4 or WebM video in the browser, with the browser's own video encoder (WebCodecs) and two small file writers. No libraries, works offline.
 * The writers hold the whole file in memory, which is fine for a slide-sized clip. About 8 times smaller than a GIF of the same pictures.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules. Cut from Netflow Map.
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 1.5.0 (API 1)
 *
 *   ClipWriter.support(w, h, fps).then(function (s) { ... s.mp4, s.webm ... });       // which formats this browser can make
 *   var wr = ClipWriter.createWriter({ w: 640, h: 360, fps: 25, format: 'mp4', bitsPerPixel: 0.1 });
 *   wr.add(rgbaArrayBuffer, 40);   // a picture (RGBA bytes) and how long it stays, in milliseconds; returns a promise to wait on
 *   wr.finish().then(function (bytes) { ... });                                       // Uint8Array: save as .mp4 or .webm
 *   Options: output: 'blob' (finish() gives a Blob, no big copy), fastStart: true (MP4 index first), sidx: true (fragmented: seek index).
 *   Fragmented MP4: format 'fmp4' (with onSegment(bytes, isInit) to stream the pieces); sound: audio: { sampleRate: 48000, channels: 2, codec: 'opus' } and wr.addAudio([left, right]).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClipWriter = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX_MP4_DURATION = 0xffffffff, MAX_WEBM_INTEGER = 9007199254740991;
  function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
  function u16(n) { return [(n >>> 8) & 255, n & 255]; }
  function str(s) { var a = [], i; for (i = 0; i < s.length; i++) a.push(s.charCodeAt(i) & 255); return a; }
  function durationTotal(samples, limit, format) {
    var total = 0, i, ms;
    for (i = 0; i < samples.length; i++) {
      ms = samples[i] && samples[i].ms;
      if (typeof ms !== 'number' || !isFinite(ms) || ms < 0) throw new RangeError('clip-writer: frame duration must be a finite non-negative number');
      total += ms;
      if (!isFinite(total) || total > limit) throw new RangeError('clip-writer: ' + format + ' duration exceeds its supported range');
    }
    return total;
  }
  /* MP4 holds whole milliseconds: fractions (30 pictures a second is 33.33 ms each) are rounded on the running total, so the clip stays as long as it was asked to be and in step with the sound */
  function whole(samples) {
    var t = 0, prev = 0, i;
    for (i = 0; i < samples.length && samples[i].ms === Math.floor(samples[i].ms); i++) ;
    if (i === samples.length) return samples;
    return samples.map(function (s) { t += s.ms; var end = Math.round(t), o = { data: s.data, key: s.key, ms: end - prev, cts: s.cts }; prev = end; return o; });
  }
  function reordered(samples, a, b) { for (var i = a; i < b; i++) if (samples[i].cts) return true; return false; }
  function cat(parts) {   /* byte arrays (plain arrays or Uint8Arrays) into one Uint8Array */
    var n = 0, i, o, p = 0; for (i = 0; i < parts.length; i++) n += parts[i].length;
    o = new Uint8Array(n); for (i = 0; i < parts.length; i++) { o.set(parts[i], p); p += parts[i].length; } return o;
  }

  /* ---- MP4 ---- */
  function box(type, parts) { var body = cat(parts); return cat([u32(body.length + 8), str(type), body]); }
  function full(type, flags, parts) { return box(type, [[0, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255]].concat(parts)); }   /* version 0, then the 24-bit flags */
  var MATRIX = [].concat(u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000));
  /* Firefox 158's H.264 encoder gives settings in which the first byte of each picture and stream set-up unit is written twice (67 67 64 ..); players then read a wrong picture size. A good set-up unit never repeats it (0x67 is not a profile), so only that fault is touched. */
  function fixAvcC(c) {
    if (!c || c.length < 10 || c[0] !== 1 || c[8] !== c[9] || (c[8] & 31) !== 7) return c;
    var out = Array.prototype.slice.call(c, 0, 6), p = 6, set, i, len, nal, count = c[5] & 31;
    for (set = 0; set < 2; set++) {
      if (set === 1) { count = c[p]; out.push(c[p++]); }
      for (i = 0; i < count; i++) {
        len = (c[p] << 8) | c[p + 1]; p += 2;
        if (p + len > c.length) return c;
        nal = Array.prototype.slice.call(c, p, p + len); p += len;
        if (nal[0] === nal[1]) nal.shift();
        out.push(nal.length >> 8, nal.length & 255); out = out.concat(nal);
      }
    }
    return new Uint8Array(out.concat(Array.prototype.slice.call(c, p)));
  }
  function avc1Box(w, h, avcC) { avcC = fixAvcC(avcC); return box('avc1', [[0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0], u32(0), u32(0), u32(0), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), new Array(32).fill(0), u16(0x18), u16(0xffff), box('avcC', [avcC])]); }
  function trakBox(w, h, dur, stbl) {   /* the video track around a sample table (dur in milliseconds) */
    var minf = box('minf', [full('vmhd', 1, [u16(0), u16(0), u16(0), u16(0)]), box('dinf', [full('dref', 0, [u32(1), full('url ', 1, [])])]), stbl]);
    var mdia = box('mdia', [full('mdhd', 0, [u32(0), u32(0), u32(1000), u32(dur), u16(0x55c4), u16(0)]), full('hdlr', 0, [u32(0), str('vide'), u32(0), u32(0), u32(0), str('Video'), [0]]), minf]);
    return box('trak', [full('tkhd', 3, [u32(0), u32(0), u32(1), u32(0), u32(dur), u32(0), u32(0), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(w * 65536), u32(h * 65536)]), mdia]);
  }
  function mvhdBox(dur, nextTrack) { return full('mvhd', 0, [u32(0), u32(0), u32(1000), u32(dur), u32(0x10000), u16(0x100), u16(0), u32(0), u32(0), MATRIX, new Array(24).fill(0), u32(nextTrack || 2)]); }
  /* ---- one AAC audio track: audio = { samples: [{ data, ticks }] (ticks in 1 / sampleRate s, usually 1024), sampleRate, channels, config: the AudioSpecificConfig bytes } ---- */
  function checkAudio(a) {
    var i, t;
    if (!a || !a.samples || !a.config || !(a.sampleRate > 0 && a.sampleRate < 65536) || !(a.channels > 0) || (a.codec !== 'opus' && a.config.length > 100)) throw new RangeError('clip-writer: audio needs samples, config, sampleRate (under 65536) and channels');
    if (a.codec === 'opus' && a.sampleRate !== 48000) throw new RangeError('clip-writer: opus in MP4 uses a sample rate of 48000');
    for (i = 0; i < a.samples.length; i++) { t = a.samples[i].ticks; if (typeof t !== 'number' || !isFinite(t) || t < 0 || t > 0xffffffff) throw new RangeError('clip-writer: audio sample length must be a finite non-negative number of ticks'); }
  }
  function audioTicks(a) { var t = 0, i; for (i = 0; i < a.samples.length; i++) t += a.samples[i].ticks >>> 0; return t; }
  function opusBox(a) {   /* config is the encoder's OpusHead; MP4 wants it as a dOps box (big-endian, no 'OpusHead' text) */
    var c = a.config, le16 = function (p) { return c[p] | (c[p + 1] << 8); }, le32 = function (p) { return (c[p] | (c[p + 1] << 8) | (c[p + 2] << 16) | (c[p + 3] << 24)) >>> 0; };
    if (c.length < 19 || String.fromCharCode.apply(null, Array.prototype.slice.call(c, 0, 8)) !== 'OpusHead') throw new RangeError('clip-writer: opus config must be the 19+ byte OpusHead record');
    var gain = le16(16);
    return box('Opus', [[0, 0, 0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0], u16(a.channels), u16(16), u16(0), u16(0), u32(48000 * 65536),
      box('dOps', [[0, c[9]], u16(le16(10)), u32(le32(12)), u16(gain), [c[18]], Array.prototype.slice.call(c, 19)])]);
  }
  function mp4aBox(a) {
    if (a.codec === 'opus') return opusBox(a);
    var cfg = Array.prototype.slice.call(a.config), L = cfg.length;
    var esds = full('esds', 0, [[3, 23 + L, 0, 2, 0, 4, 15 + L, 0x40, 0x15, 0, 0, 0], u32(0), u32(0), [5, L], cfg, [6, 1, 2]]);
    return box('mp4a', [[0, 0, 0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0], u16(a.channels), u16(16), u16(0), u16(0), u32(a.sampleRate * 65536), esds]);
  }
  function audioTrakBox(a, ticks, stbl) {
    var movieMs = Math.round(ticks * 1000 / a.sampleRate);
    var minf = box('minf', [full('smhd', 0, [u16(0), u16(0)]), box('dinf', [full('dref', 0, [u32(1), full('url ', 1, [])])]), stbl]);
    var mdia = box('mdia', [full('mdhd', 0, [u32(0), u32(0), u32(a.sampleRate), u32(ticks), u16(0x55c4), u16(0)]), full('hdlr', 0, [u32(0), str('soun'), u32(0), u32(0), u32(0), str('Sound'), [0]]), minf]);
    return box('trak', [full('tkhd', 3, [u32(0), u32(0), u32(2), u32(0), u32(movieMs), u32(0), u32(0), u16(0), u16(0), u16(0x100), u16(0), MATRIX, u32(0), u32(0)]), mdia]);
  }
  /** samples: [{ data: Uint8Array (length-prefixed H.264), ms: how long it shows, key: bool }]; avcC: the decoder configuration record. audio: optional sound track (see checkAudio). opts: { fastStart: true } puts the index before the pictures so a player can start early; { blob: true } returns a Blob without copying the picture bytes. */
  function writeMp4(samples, w, h, avcC, audio, opts) {
    durationTotal(samples, MAX_MP4_DURATION, 'MP4'); samples = whole(samples);
    var n = samples.length, total = 0, i, dur = durationTotal(samples, MAX_MP4_DURATION, 'MP4'), atotal = 0, aticks = 0, atrak = null, movieDur = dur;
    for (i = 0; i < n; i++) total += samples[i].data.length;
    if (audio) { checkAudio(audio); for (i = 0; i < audio.samples.length; i++) atotal += audio.samples[i].data.length; aticks = audioTicks(audio); movieDur = Math.max(dur, Math.round(aticks * 1000 / audio.sampleRate)); if (movieDur > MAX_MP4_DURATION) throw new RangeError('clip-writer: MP4 duration exceeds its supported range'); }
    var ftyp = box('ftyp', [str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41')]), fast = !!(opts && opts.fastStart);
    var mdatHead = cat([u32(total + atotal + 8), str('mdat')]), dataStart = ftyp.length + 8;
    var stts = [], run = 0, last = -1, runs = [];
    for (i = 0; i < n; i++) { if (samples[i].ms === last) run++; else { if (run) runs.push([run, last]); run = 1; last = samples[i].ms; } } if (run) runs.push([run, last]);
    runs.forEach(function (r) { stts.push(u32(r[0]), u32(r[1])); });
    var ctts = null;   /* only when the encoder handed pictures over in another order than they are shown */
    if (reordered(samples, 0, n)) { var offs = [u32(n)]; for (i = 0; i < n; i++) offs.push(u32(1), u32((samples[i].cts || 0) >>> 0)); ctts = box('ctts', [[1, 0, 0, 0]].concat(offs)); }
    var stss = [], szs = []; for (i = 0; i < n; i++) { if (samples[i].key) stss.push(u32(i + 1)); szs.push(u32(samples[i].data.length)); }
    var m = audio ? audio.samples.length : 0, astts = [], aszs = [];
    if (audio) {
      var arun = 0, alast = -1, aruns = [];
      for (i = 0; i < m; i++) { var tk = audio.samples[i].ticks >>> 0; if (tk === alast) arun++; else { if (arun) aruns.push([arun, alast]); arun = 1; alast = tk; } aszs.push(u32(audio.samples[i].data.length)); } if (arun) aruns.push([arun, alast]);
      aruns.forEach(function (r) { astts.push(u32(r[0]), u32(r[1])); });
      var aruns_n = aruns.length;
    }
    var buildMoov = function (start) {   /* start: where the first picture lies in the file */
      var stbl = box('stbl', [full('stsd', 0, [u32(1), avc1Box(w, h, avcC)]), full('stts', 0, [u32(runs.length)].concat(stts))].concat(ctts ? [ctts] : [], [full('stss', 0, [u32(stss.length)].concat(stss)), full('stsc', 0, [u32(1), u32(1), u32(n), u32(1)]), full('stsz', 0, [u32(0), u32(n)].concat(szs)), full('stco', 0, [u32(1), u32(start)])]));
      var trak = trakBox(w, h, dur, stbl), at = null;
      if (audio) at = audioTrakBox(audio, aticks, box('stbl', [full('stsd', 0, [u32(1), mp4aBox(audio)]), full('stts', 0, [u32(aruns_n)].concat(astts)), full('stsc', 0, [u32(1), u32(1), u32(m), u32(1)]), full('stsz', 0, [u32(0), u32(m)].concat(aszs)), full('stco', 0, [u32(1), u32(start + total)])]));
      var mv = at ? mvhdBox(movieDur, 3) : mvhdBox(dur), mo = box('moov', at ? [mv, trak, at] : [mv, trak]);
      mo.videoEnd = 8 + mv.length + trak.length;   /* each track ends with its chunk offset, so that is where a later patch goes */
      return mo;
    };
    var moov, parts;
    if (fast) {   /* the index sits before the pictures; its size does not depend on the offsets it holds, so build it once and write them in afterward */
      moov = buildMoov(0); var first = ftyp.length + moov.length + 8; w32(moov, moov.videoEnd - 4, first); if (audio) w32(moov, moov.length - 4, first + total);
      parts = [ftyp, moov, mdatHead];
    }
    else { moov = buildMoov(dataStart); parts = [ftyp, mdatHead]; }
    for (i = 0; i < n; i++) parts.push(samples[i].data);
    if (audio) for (i = 0; i < audio.samples.length; i++) parts.push(audio.samples[i].data);
    if (!fast) parts.push(moov);
    return opts && opts.blob ? new Blob(parts, { type: 'video/mp4' }) : cat(parts);   /* a Blob keeps the pieces where they are: no copy into one array */
  }

  /* ---- fragmented MP4: a start-up header (ftyp + moov with no pictures in it), then one moof + mdat pair for every run of pictures that starts at a key picture.
     Each pair can be played alone, appended to a MediaSource, or sent over a connection. Pairs are written straight into one buffer (no box tree). ---- */
  var FKEY = 0x02000000, FDELTA = 0x01010000;   /* sample flags: a key picture; a picture that needs the ones before it */
  function fmp4Init(w, h, avcC, audio) {
    var stbl = box('stbl', [full('stsd', 0, [u32(1), avc1Box(w, h, avcC)]), full('stts', 0, [u32(0)]), full('stsc', 0, [u32(0)]), full('stsz', 0, [u32(0), u32(0)]), full('stco', 0, [u32(0)])]);
    var trex = [full('trex', 0, [u32(1), u32(1), u32(0), u32(0), u32(FDELTA)])], traks = [trakBox(w, h, 0, stbl)];
    if (audio) {
      checkAudio(audio); trex.push(full('trex', 0, [u32(2), u32(1), u32(0), u32(0), u32(FKEY)]));
      traks.push(audioTrakBox(audio, 0, box('stbl', [full('stsd', 0, [u32(1), mp4aBox(audio)]), full('stts', 0, [u32(0)]), full('stsc', 0, [u32(0)]), full('stsz', 0, [u32(0), u32(0)]), full('stco', 0, [u32(0)])])));
    }
    return cat([box('ftyp', [str('iso5'), u32(512), str('iso5'), str('iso6'), str('avc1'), str('mp41')]), box('moov', [mvhdBox(0, audio ? 3 : 2)].concat(traks, [box('mvex', trex)]))]);
  }
  function uniform(samples, a, b) { var ms = samples[a].ms >>> 0, i; for (i = a + 1; i < b; i++) if ((samples[i].ms >>> 0) !== ms) return false; return true; }
  function dataSize(samples, a, b) { var data = 0, i; for (i = a; i < b; i++) data += samples[i].data.length; return data; }
  /** the audio part of one fragment: { s: audio samples, a, b: which ones, t: ticks before the first, data: their bytes } or null */
  function audioPart(s, a, b, t) { return b > a ? { s: s, a: a, b: b, t: t, data: dataSize(s, a, b) } : null; }
  function fragSize(n, u, data, au, co) { return 24 + (n ? 8 + (u ? 24 : 20) + 20 + 24 + n * ((u ? 4 : 8) + (co ? 4 : 0)) : 0) + (au ? 64 + (au.b - au.a) * 8 : 0) + 8 + data + (au ? au.data : 0); }   /* moof header + mfhd, video traf (header, tfhd, tfdt, trun), audio traf (header 8, tfhd 16, tfdt 20, trun 20 + 8 per sample), mdat header, bytes */
  function w32(o, p, v) { o[p] = v >>> 24; o[p + 1] = (v >>> 16) & 255; o[p + 2] = (v >>> 8) & 255; o[p + 3] = v & 255; }
  /** writes pictures a..b-1 (none when a = b) and the audio part as one moof + mdat pair at out[pos]; t = the first picture's start in ms; u = every time the same (see uniform); data = total picture bytes; returns the end position */
  function putFragment(samples, a, b, seq, t, out, pos, u, data, au, noData) {
    var co = reordered(samples, a, b), n = b - a, tfhd = u ? 24 : 20, trunV = n ? 24 + n * ((u ? 4 : 8) + (co ? 4 : 0)) : 0, trafV = n ? 8 + tfhd + 20 + trunV : 0, m = au ? au.b - au.a : 0, trafA = au ? 64 + m * 8 : 0, moof = 24 + trafV + trafA, p = pos, i, s;
    w32(out, p, moof); w32(out, p + 4, 0x6d6f6f66);                 /* moof */
    w32(out, p + 8, 16); w32(out, p + 12, 0x6d666864); w32(out, p + 16, 0); w32(out, p + 20, seq);   /* mfhd */
    p += 24;
    if (n) {
      w32(out, p, trafV); w32(out, p + 4, 0x74726166); p += 8;   /* traf */
      w32(out, p, tfhd); w32(out, p + 4, 0x74666864); w32(out, p + 8, u ? 0x020028 : 0x020020); w32(out, p + 12, 1); p += 16;   /* tfhd: offsets count from the moof */
      if (u) { w32(out, p, samples[a].ms >>> 0); p += 4; }
      w32(out, p, FDELTA); p += 4;
      w32(out, p, 20); w32(out, p + 4, 0x74666474); w32(out, p + 8, 0x01000000); w32(out, p + 12, Math.floor(t / 4294967296)); w32(out, p + 16, t >>> 0); p += 20;   /* tfdt */
      w32(out, p, trunV); w32(out, p + 4, 0x7472756e); w32(out, p + 8, (u ? 0x205 : 0x305) + (co ? 0x01000800 : 0)); w32(out, p + 12, n); w32(out, p + 16, moof + 8); w32(out, p + 20, samples[a].key ? FKEY : FDELTA); p += 24;
      for (i = a; i < b; i++) { if (!u) { w32(out, p, samples[i].ms >>> 0); p += 4; } w32(out, p, samples[i].data.length); p += 4; if (co) { w32(out, p, (samples[i].cts || 0) >>> 0); p += 4; } }
    }
    if (au) {
      w32(out, p, trafA); w32(out, p + 4, 0x74726166); p += 8;   /* traf of track 2 */
      w32(out, p, 16); w32(out, p + 4, 0x74666864); w32(out, p + 8, 0x020000); w32(out, p + 12, 2); p += 16;
      w32(out, p, 20); w32(out, p + 4, 0x74666474); w32(out, p + 8, 0x01000000); w32(out, p + 12, Math.floor(au.t / 4294967296)); w32(out, p + 16, au.t >>> 0); p += 20;
      w32(out, p, 20 + m * 8); w32(out, p + 4, 0x7472756e); w32(out, p + 8, 0x301); w32(out, p + 12, m); w32(out, p + 16, moof + 8 + data); p += 20;
      for (i = au.a; i < au.b; i++) { w32(out, p, au.s[i].ticks >>> 0); w32(out, p + 4, au.s[i].data.length); p += 8; }
    }
    w32(out, p, 8 + data + (au ? au.data : 0)); w32(out, p + 4, 0x6d646174); p += 8;   /* mdat */
    if (noData) return p;   /* the caller adds the picture and sound bytes after this header */
    for (i = a; i < b; i++) { s = samples[i].data; out.set(s, p); p += s.length; }
    if (au) for (i = au.a; i < au.b; i++) { s = au.s[i].data; out.set(s, p); p += s.length; }
    return p;
  }
  function fmp4Build(samples, w, h, avcC, audio, opts) {   /* one buffer: init, then every fragment; returns it with where each part starts */
    durationTotal(samples, MAX_WEBM_INTEGER, 'MP4'); samples = whole(samples);
    var n = samples.length, init = fmp4Init(w, h, avcC, audio), cuts = [init.length], starts = [], us = [], datas = [], times = [], total = init.length, i, a = 0, ms, first = 0, u = true, data = 0, out, p, t = 0, ta = 0, aus = [], ai = 0, at = 0, as = audio ? audio.samples : null, end;
    for (i = 0; i <= n; i++) {   /* one pass: a run ends at every key picture, and at the end */
      if (i === n || (i > a && samples[i].key)) {
        if (i > a) { starts.push(a); us.push(u); datas.push(data); times.push(ta); }
        a = i; ta = t; u = true; data = 0; if (i === n) break;
      }
      ms = samples[i].ms >>> 0; if (i === a) first = ms; else if (ms !== first) u = false;
      data += samples[i].data.length; t += ms;
    }
    for (i = 0; i < starts.length; i++) {   /* each run takes the sound that begins before the next run does; the last run takes what is left */
      var au = null;
      if (as) {
        var a0 = ai, t0 = at; end = i + 1 < starts.length ? times[i + 1] : Infinity;
        while (ai < as.length && (at * 1000 / audio.sampleRate < end)) { at += as[ai].ticks >>> 0; ai++; }
        au = audioPart(as, a0, ai, t0);
      }
      aus.push(au); end = i + 1 < starts.length ? starts[i + 1] : n; total += fragSize(end - starts[i], us[i], datas[i], au, reordered(samples, starts[i], end)); cuts.push(total);
    }
    var blob = !!(opts && opts.blob), sidx = null, k;
    if (opts && opts.sidx && starts.length) {   /* a segment index after the header: where each piece is and how long it lasts, so a player can jump around */
      sidx = new Uint8Array(32 + 12 * starts.length); w32(sidx, 0, sidx.length); w32(sidx, 4, 0x73696478); w32(sidx, 12, 1); w32(sidx, 16, 1000); sidx[30] = starts.length >>> 8; sidx[31] = starts.length & 255;
      for (i = 0; i < starts.length; i++) { w32(sidx, 32 + i * 12, cuts[i + 1] - cuts[i]); w32(sidx, 36 + i * 12, (i + 1 < starts.length ? times[i + 1] : t) - times[i]); w32(sidx, 40 + i * 12, 0x90000000); }
    }
    if (blob) {   /* headers in small buffers, the picture and sound bytes are referenced, not copied */
      var parts = [init]; if (sidx) parts.push(sidx);
      for (i = 0; i < starts.length; i++) {
        end = i + 1 < starts.length ? starts[i + 1] : n; var au2 = aus[i], hb = new Uint8Array(fragSize(end - starts[i], us[i], 0, au2 && { a: au2.a, b: au2.b, data: 0 }, reordered(samples, starts[i], end)));
        putFragment(samples, starts[i], end, i + 1, times[i], hb, 0, us[i], datas[i], au2, true); parts.push(hb);
        for (k = starts[i]; k < end; k++) parts.push(samples[k].data);
        if (au2) for (k = au2.a; k < au2.b; k++) parts.push(au2.s[k].data);
      }
      return { parts: parts, cuts: cuts };
    }
    out = new Uint8Array(total + (sidx ? sidx.length : 0)); out.set(init, 0); p = init.length;
    if (sidx) { out.set(sidx, p); p += sidx.length; }
    for (i = 0; i < starts.length; i++) p = putFragment(samples, starts[i], i + 1 < starts.length ? starts[i + 1] : n, i + 1, times[i], out, p, us[i], datas[i], aus[i]);
    return { bytes: out, cuts: cuts };
  }
  /** the whole fragmented file in one Uint8Array: init, then every fragment. Takes the same samples as writeMp4 (and the same optional audio). opts: { sidx: true } adds a segment index after the header; { blob: true } returns a Blob without copying the picture bytes. */
  function writeFmp4(samples, w, h, avcC, audio, opts) { var r = fmp4Build(samples, w, h, avcC, audio, opts); return r.parts ? new Blob(r.parts, { type: 'video/mp4' }) : r.bytes; }
  /** { init, fragments: [Uint8Array, ...] } as views into one buffer: append init, then each fragment, to a MediaSource or send them one at a time. */
  function writeFmp4Segments(samples, w, h, avcC, audio) {
    var r = fmp4Build(samples, w, h, avcC, audio), i, frags = [];
    for (i = 1; i < r.cuts.length; i++) frags.push(r.bytes.subarray(r.cuts[i - 1], r.cuts[i]));
    return { init: r.bytes.subarray(0, r.cuts[0]), fragments: frags };
  }

  /* ---- WebM ---- */
  function vsize(n) { return [1, 0, 0, (n / 0x100000000) & 255, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }   /* an 8-byte size */
  function el(id, parts) { var body = cat(parts); return cat([id, vsize(body.length), body]); }
  function uint(n) { if (!(n >= 0) || !isFinite(n) || n > MAX_WEBM_INTEGER) throw new RangeError('clip-writer: WebM integer is out of range'); var a = [], v = n; do { a.unshift(v & 255); v = Math.floor(v / 256); } while (v); return a; }
  function f64(x) { var b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, x); return b; }
  /** samples: [{ data, ms, key }] of VP9. */
  function writeWebm(samples, w, h) {
    var n = samples.length, i, dur = durationTotal(samples, MAX_WEBM_INTEGER, 'WebM'), t = 0, clusters = [], cues = [], cur = null, pos = 0;
    var head = el([0x1a, 0x45, 0xdf, 0xa3], [el([0x42, 0x86], [[1]]), el([0x42, 0xf7], [[1]]), el([0x42, 0xf2], [[4]]), el([0x42, 0xf3], [[8]]), el([0x42, 0x82], [str('webm')]), el([0x42, 0x87], [[4]]), el([0x42, 0x85], [[2]])]);
    var info = el([0x15, 0x49, 0xa9, 0x66], [el([0x2a, 0xd7, 0xb1], [uint(1000000)]), el([0x4d, 0x80], [str('LFC Foundry')]), el([0x57, 0x41], [str('clip-writer')]), el([0x44, 0x89], [f64(dur)])]);
    var tracks = el([0x16, 0x54, 0xae, 0x6b], [el([0xae], [el([0xd7], [[1]]), el([0x73, 0xc5], [[1]]), el([0x83], [[1]]), el([0x86], [str('V_VP9')]), el([0xe0], [el([0xb0], [uint(w)]), el([0xba], [uint(h)])])])]);
    var flush = function () { if (cur) { var c = el([0x1f, 0x43, 0xb6, 0x75], [el([0xe7], [uint(cur.t)])].concat(cur.blocks)); clusters.push(c); pos += c.length; cur = null; } };
    for (i = 0; i < n; i++) {
      var s = samples[i];
      if (!cur || (s.key && cur.blocks.length > 0) || t - cur.t > 30000) { flush(); cur = { t: t, blocks: [], at: pos }; if (s.key) cues.push([t, pos]); }
      cur.blocks.push(el([0xa3], [[0x81], u16(t - cur.t), [s.key ? 0x80 : 0], s.data]));
      t += s.ms;
    }
    flush();
    /* cue positions count from the start of the segment's content: the info, the tracks (and, before the clusters, the cues themselves) come first.
       The cues' own length depends on how many bytes the positions need, so build them again until the length stops changing. */
    var makeCues = function (before) { return el([0x1c, 0x53, 0xbb, 0x6b], cues.map(function (c) { return el([0xbb], [el([0xb3], [uint(c[0])]), el([0xb7], [el([0xf7], [[1]]), el([0xf1], [uint(c[1] + before)])])]); })); };
    var cuesEl = makeCues(0), tries;
    for (tries = 0; tries < 8; tries++) { var again = makeCues(info.length + tracks.length + cuesEl.length); if (again.length === cuesEl.length) { cuesEl = again; break; } cuesEl = again; }
    return cat([head, el([0x18, 0x53, 0x80, 0x67], [info, tracks, cuesEl].concat(clusters))]);
  }
  /* writeWebmBlob (since 1.4.0): the same file as writeWebm, as a Blob made from a list of pieces (headers made here, frames passed as they came), so the frames are not copied into one big array first (2 to 6 times quicker) */
  function P(id, items) {
    var len = 0, parts = [], i, it, hd;
    for (i = 0; i < items.length; i++) { it = items[i]; if (it && it.parts) len += it.len; else len += it.length; }
    hd = cat([id, vsize(len)]); parts.push(hd);
    for (i = 0; i < items.length; i++) { it = items[i]; if (it && it.parts) { for (var k = 0; k < it.parts.length; k++) parts.push(it.parts[k]); } else parts.push(it instanceof Uint8Array ? it : new Uint8Array(it)); }
    return { len: hd.length + len, parts: parts };
  }
  function writeWebmBlob(samples, w, h) {
    var n = samples.length, i, dur = durationTotal(samples, MAX_WEBM_INTEGER, 'WebM'), t = 0, clusters = [], cues = [], cur = null, pos = 0;
    var head = el([0x1a, 0x45, 0xdf, 0xa3], [el([0x42, 0x86], [[1]]), el([0x42, 0xf7], [[1]]), el([0x42, 0xf2], [[4]]), el([0x42, 0xf3], [[8]]), el([0x42, 0x82], [str('webm')]), el([0x42, 0x87], [[4]]), el([0x42, 0x85], [[2]])]);
    var info = el([0x15, 0x49, 0xa9, 0x66], [el([0x2a, 0xd7, 0xb1], [uint(1000000)]), el([0x4d, 0x80], [str('LFC Foundry')]), el([0x57, 0x41], [str('clip-writer')]), el([0x44, 0x89], [f64(dur)])]);
    var tracks = el([0x16, 0x54, 0xae, 0x6b], [el([0xae], [el([0xd7], [[1]]), el([0x73, 0xc5], [[1]]), el([0x83], [[1]]), el([0x86], [str('V_VP9')]), el([0xe0], [el([0xb0], [uint(w)]), el([0xba], [uint(h)])])])]);
    var flush = function () { if (cur) { var c = P([0x1f, 0x43, 0xb6, 0x75], [el([0xe7], [uint(cur.t)])].concat(cur.blocks)); clusters.push(c); pos += c.len; cur = null; } };
    for (i = 0; i < n; i++) {
      var s = samples[i];
      if (!cur || (s.key && cur.blocks.length > 0) || t - cur.t > 30000) { flush(); cur = { t: t, blocks: [], at: pos }; if (s.key) cues.push([t, pos]); }
      cur.blocks.push(P([0xa3], [new Uint8Array([0x81].concat(u16(t - cur.t), [s.key ? 0x80 : 0])), s.data]));
      t += s.ms;
    }
    flush();
    var makeCues = function (before) { return el([0x1c, 0x53, 0xbb, 0x6b], cues.map(function (c) { return el([0xbb], [el([0xb3], [uint(c[0])]), el([0xb7], [el([0xf7], [[1]]), el([0xf1], [uint(c[1] + before)])])]); })); };
    var cuesEl = makeCues(0), tries;
    for (tries = 0; tries < 8; tries++) { var again = makeCues(info.length + tracks.length + cuesEl.length); if (again.length === cuesEl.length) { cuesEl = again; break; } cuesEl = again; }
    var seg = P([0x18, 0x53, 0x80, 0x67], [info, tracks, cuesEl].concat(clusters));
    return new Blob([head].concat(seg.parts), { type: 'video/webm' });
  }
  /* ---- the browser's encoders ---- */
  function codecFor(format, w, h) {
    if (format === 'mp4' || format === 'fmp4') return (w * h > 2088960) ? 'avc1.640033' : 'avc1.640028';
    return 'vp09.00.10.08';
  }
  function support(w, h, fps) {
    var out = { mp4: false, webm: false, fmp4: false, audio: false, aac: false, opus: false };
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return Promise.resolve(out);
    var test = function (format) {
      var cfg = { codec: codecFor(format, w, h), width: w, height: h, framerate: fps, bitrate: 1e6 }; if (format === 'mp4') cfg.avc = { format: 'avc' };
      return VideoEncoder.isConfigSupported(cfg).then(function (r) { out[format] = !!(r && r.supported); }, function () { /* no */ });
    };
    var audio = function () {
      if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return Promise.resolve();
      var one = function (key, cfg) { return AudioEncoder.isConfigSupported(cfg).then(function (r) { out[key] = !!(r && r.supported); out.audio = out.audio || out[key]; }, function () { /* no */ }); };
      return one('aac', { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 96000 }).then(function () { return one('opus', { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 96000 }); });
    };
    return test('mp4').then(function () { return test('webm'); }).then(audio).then(function () { out.fmp4 = out.mp4; return out; });
  }
  function createWriter(o) {
    var w = o.w & ~1, h = o.h & ~1, format = o.format, samples = [], desc = null, err = null, pending = [], count = 0, t = 0, decodeT = 0, decodeMs = 0;
    var mp4ish = format === 'mp4' || format === 'fmp4', ao = o.audio, aenc = null, asamples = [], adesc = null, aPos = 0;
    if (ao && !mp4ish) throw new Error('clip-writer: sound goes into MP4 only (format mp4 or fmp4)');
    var opus = !!(ao && ao.codec === 'opus'), wopts = { fastStart: !!o.fastStart, sidx: !!o.sidx, blob: o.output === 'blob' };
    var audioObj = function (list) { return adesc ? { samples: list, sampleRate: ao.sampleRate, channels: ao.channels, config: adesc, codec: opus ? 'opus' : 'aac' } : null; };
    /* fragmented MP4 with onSegment: each run of pictures is handed over as soon as the next key picture shows it is complete, and nothing is kept */
    var live = format === 'fmp4' && typeof o.onSegment === 'function', run = [], runT = 0, seq = 1, got = 0, sentInit = false, aq = [], aSent = 0;
    var sendRun = function (last) {
      var u = run.length ? uniform(run, 0, run.length) : true, data = dataSize(run, 0, run.length), i, au = null, buf;
      if (!run.length && !(last && aq.length)) return;
      if (!sentInit) { sentInit = true; o.onSegment(fmp4Init(w, h, desc, audioObj([])), true); }
      if (aq.length) { if (!adesc) throw new Error('the audio encoder gave no settings'); au = audioPart(aq, 0, aq.length, aSent); for (i = 0; i < aq.length; i++) aSent += aq[i].ticks >>> 0; }
      buf = new Uint8Array(fragSize(run.length, u, data, au, reordered(run, 0, run.length)));
      putFragment(run, 0, run.length, seq++, runT, buf, 0, u, data, au); for (i = 0; i < run.length; i++) runT += run[i].ms >>> 0; run = []; aq = []; o.onSegment(buf, false);
    };
    var cfg = { codec: codecFor(format, w, h), width: w, height: h, framerate: o.fps, bitrate: o.bitrate > 0 ? Math.max(1000, Math.round(o.bitrate)) : Math.max(100000, Math.round(w * h * o.fps * (o.bitsPerPixel || 0.1))), latencyMode: o.latencyMode || 'quality' };
    if (mp4ish) cfg.avc = { format: 'avc' };
    var enc = new VideoEncoder({
      output: function (chunk, meta) {
        var d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
        if (meta && meta.decoderConfig && meta.decoderConfig.description) desc = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer.slice(meta.decoderConfig.description.byteOffset, meta.decoderConfig.description.byteOffset + meta.decoderConfig.description.byteLength));
        /* MP4 lists pictures in the order they are decoded; cts is how much later (or earlier) than that each one is shown */
        var cts = mp4ish ? Math.round(chunk.timestamp / 1000) - Math.round(decodeT) : 0, ms = pending[got++];
        decodeT += ms;
        if (live) {
          if (chunk.type === 'key') { try { sendRun(); } catch (e) { err = e; } }
          var end = Math.round(decodeT);
          run.push({ data: d, key: chunk.type === 'key', ms: end - decodeMs, cts: cts }); decodeMs = end;
        } else samples.push({ data: d, key: chunk.type === 'key', ms: ms, cts: cts });
      },
      error: function (e) { err = e; }
    });
    enc.configure(cfg);
    if (ao) {
      aenc = new AudioEncoder({
        output: function (chunk, meta) {
          var d = new Uint8Array(chunk.byteLength), s; chunk.copyTo(d);
          if (meta && meta.decoderConfig && meta.decoderConfig.description) { var ds = meta.decoderConfig.description; adesc = new Uint8Array(ds instanceof ArrayBuffer ? ds.slice(0) : ds.buffer.slice(ds.byteOffset, ds.byteOffset + ds.byteLength)); }
          s = { data: d, ticks: chunk.duration ? Math.round(chunk.duration * ao.sampleRate / 1e6) : (opus ? 960 : 1024) };
          if (live) { if (sentInit && !adesc) err = new Error('the sound started after the first piece was sent'); aq.push(s); } else asamples.push(s);
        },
        error: function (e) { err = e; }
      });
      var ac = { codec: opus ? 'opus' : 'mp4a.40.2', sampleRate: ao.sampleRate, numberOfChannels: ao.channels, bitrate: ao.bitrate || 96000 }; if (!opus) ac.aac = { format: 'aac' }; aenc.configure(ac);
    }
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h; var cx = cv.getContext('2d');
    return {
      w: w, h: h, codec: cfg.codec,
      /** rgba: an ArrayBuffer of w0 × h0 RGBA pixels (the picture size, which is the video size or one or two pixels more). */
      add: function (rgba, ms, w0) {
        if (err) throw err;
        /* through a canvas: some browsers (WebKitGTK) turn a VideoFrame made straight from RGBA bytes into a nearly empty picture */
        cx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w0 || w, Math.round(rgba.byteLength / 4 / (w0 || w))), 0, 0, 0, 0, w, h);
        var f = new VideoFrame(cv, { timestamp: t * 1000, duration: ms * 1000 });
        enc.encode(f, { keyFrame: count % 50 === 0 }); f.close(); count++; t += ms;
        pending.push(ms);
        /* hold back when the encoder is far behind, so pictures do not pile up in memory */
        return enc.encodeQueueSize > 8 ? new Promise(function (r) { var iv = setInterval(function () { if (enc.encodeQueueSize <= 2 || err) { clearInterval(iv); r(); } }, 4); }) : Promise.resolve();
      },
      /** channels: one Float32Array of samples in -1..1 per channel (a mono clip may pass one Float32Array); they follow the sound added before, in order. Needs the audio option. */
      addAudio: function (channels) {
        if (!aenc) throw new Error('clip-writer: pass the audio option to createWriter first');
        if (err) throw err;
        var list = channels instanceof Float32Array ? [channels] : channels, n = list[0].length, buf = new Float32Array(n * list.length), k;
        if (list.length !== ao.channels) throw new RangeError('clip-writer: expected ' + ao.channels + ' channels of sound');
        for (k = 0; k < list.length; k++) buf.set(list[k], k * n);
        var ad = new AudioData({ format: 'f32-planar', sampleRate: ao.sampleRate, numberOfFrames: n, numberOfChannels: list.length, timestamp: Math.round(aPos * 1e6 / ao.sampleRate), data: buf });
        aenc.encode(ad); ad.close(); aPos += n;
        return aenc.encodeQueueSize > 8 ? new Promise(function (r) { var iv = setInterval(function () { if (aenc.encodeQueueSize <= 2 || err) { clearInterval(iv); r(); } }, 4); }) : Promise.resolve();
      },
      finish: function () {
        return (aenc ? aenc.flush() : Promise.resolve()).then(function () { return enc.flush(); }).then(function () {
          if (err) throw err; enc.close(); if (aenc) aenc.close();
          if (live) { if (got !== pending.length) throw new Error('the video encoder gave ' + got + ' pictures for ' + pending.length); sendRun(true); return null; }
          if (samples.length !== pending.length) throw new Error('the video encoder gave ' + samples.length + ' pictures for ' + pending.length);
          if (mp4ish) { if (!desc) throw new Error('the encoder gave no H.264 settings'); return (format === 'mp4' ? writeMp4 : writeFmp4)(samples, w, h, desc, asamples.length ? audioObj(asamples) : null, wopts); }
          return wopts.blob ? writeWebmBlob(samples, w, h) : writeWebm(samples, w, h);
        });
      },
      cancel: function () { try { enc.close(); } catch (e) { /* closed */ } try { if (aenc) aenc.close(); } catch (e) { /* closed */ } }
    };
  }
  // ---- Target file size (advanced) -------------------------------------------------------------------------------------------
  /** "6 MB", "6 kb", "1.5M", "1,500 KB", "900 bytes" -> bytes (1 KB = 1000 bytes, so the file fits either way of counting); 0 if it is not a size.
   * The unit is needed: "6" alone could mean anything. A comma before groups of three digits is a thousands mark, otherwise it is the decimal point. */
  function parseSize(text) {
    var m = /^\s*([1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?|\d*[.,]?\d+)\s*(?:([kmg])(?:i?b|bytes?)?|b|bytes?)\s*$/i.exec(String(text));
    if (!m) return 0;
    var n = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(m[1]) ? m[1].replace(/,/g, '') : m[1].replace(',', '.');
    return Math.floor(parseFloat(n) * ({ k: 1e3, m: 1e6, g: 1e9 }[(m[2] || '').toLowerCase()] || 1));
  }
  /**
   * Makes a video at or under a chosen number of bytes: sets picture size and data rate from the target, encodes, measures and corrects.
   * o: { target, format ('mp4' | 'webm'), width, height (the normal picture), fps, frames, delay(i) -> ms, draw(i, w, h) -> RGBA of w x h (may be a promise),
   *      maxScale (default 3, up to 3840 wide), minWidth (default 96), onProgress(text), cancelled() -> true to stop }
   * Gives { bytes, width, height, bitrate, every, frames, met, note }.
   */
  async function fit(o) {
    var target = typeof o.target === 'number' ? o.target : parseSize(o.target);
    if (!(target > 0) || !(o.frames > 0)) throw new RangeError('clip-writer: fit needs a size like "6 MB" and at least one picture');
    var i, total = 0; for (i = 0; i < o.frames; i++) total += o.delay ? o.delay(i) : 100;
    var maxS = o.maxScale || Math.min(3, Math.max(1, 3840 / o.width)), minS = Math.min(1, (o.minWidth || 96) / o.width), fps = o.fps || 12, rate = target * 8 / (total / 1000);
    var clamp = function (s) { return Math.min(maxS, Math.max(minS, s)); };
    var scale = clamp(Math.sqrt(rate / (fps * 0.12) / (o.width * o.height))), bitrate = rate * 0.9, every = 1;
    var best = null, smallest = null, tries = 0;
    // Firefox's VP9 encoder takes about 5 times longer in quality mode, and every try costs that; realtime mode also follows the data rate more closely.
    var quick = o.format === 'webm' && typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent) ? 'realtime' : 'quality';
    var refusal = function (e) { var x = new Error((e && e.message) || String(e)); x.refused = e || x; return x; };   // the encoder said no, as opposed to draw() failing or a cancel
    async function attempt() {
      var w = Math.max(2, Math.round(o.width * scale / 2) * 2), h = Math.max(2, Math.round(o.height * scale / 2) * 2), j, k, n = 0;
      var step = Math.min(every, Math.max(1, Math.ceil(o.frames / 2)));
      var wr;
      tries++;
      try { wr = createWriter({ w: w, h: h, fps: Math.max(1, fps / step), format: o.format, bitrate: bitrate, latencyMode: quick }); } catch (e) { throw refusal(e); }
      try {
        for (j = 0; j < o.frames; j += step, n++) {
          var ms = 0; for (k = j; k < Math.min(o.frames, j + step); k++) ms += o.delay ? o.delay(k) : 100;
          var rgba = await o.draw(j, w, h);
          try { await wr.add(rgba.buffer, ms); } catch (e) { throw refusal(e); }
          if (n % 4 === 0) {
            if (o.cancelled && o.cancelled()) throw new Error('cancelled');
            if (o.onProgress) o.onProgress('try ' + tries + ': ' + Math.round(j / o.frames * 100) + '%');
            await new Promise(function (ok) { setTimeout(ok, 0); });
          }
        }
        var out;
        try { out = await wr.finish(); } catch (e) { throw refusal(e); }
        return { bytes: out, width: w, height: h, bitrate: Math.round(bitrate), every: step, frames: n };
      } catch (e) { wr.cancel(); throw e; }
    }
    var last = null, why = null;
    while (tries < 8) {
      var res;
      try { res = await attempt(); } catch (e) {
        if (!e.refused) throw e;
        why = e.refused;
        if (best) break;   // an earlier try fits: keep it
        bitrate = Math.max(1000, bitrate * 0.4); scale = clamp(scale * 0.7); last = null;   // ask for less
        continue;
      }
      var size = res.bytes.length, ratio = target * 0.94 / size, had = best ? best.bytes.length : 0;
      if (!smallest || size < smallest.bytes.length) smallest = res;
      if (size <= target && (!best || size > best.bytes.length)) best = res;
      if (size <= target && (size >= target * 0.85 || (scale >= maxS && size < target * 0.5 && tries > 2))) break;
      // Nothing more worth waiting for: a try that fits added under 10% to one that already used half the target, or four tries are in.
      if (best && best.bytes.length >= target * 0.5 && (tries >= 4 || size <= target && had >= target * 0.5 && size < had * 1.1)) break;
      // Some encoders ignore or only half obey the data rate: when the file barely moved, change the picture size instead.
      var deaf = last && Math.abs(Math.log(size / last.size)) < 0.4 * Math.abs(Math.log(bitrate / last.bitrate)) || last && bitrate === last.bitrate;
      if (deaf && size <= target && scale >= maxS) break;   // the largest picture, and another data rate barely changes the file
      last = { size: size, bitrate: bitrate };
      bitrate = Math.max(1000, bitrate * Math.min(4, Math.max(0.2, ratio)));
      var perPixel = bitrate / (fps * o.width * o.height * scale * scale);
      if (deaf || perPixel < 0.04 || perPixel > 0.3) {
        var was = scale; scale = clamp(scale * Math.pow(Math.min(4, Math.max(0.2, ratio)), deaf ? 0.6 : 0.35));
        if (scale === was && ratio < 1 && (deaf || scale === minS)) every = Math.min(every * 2, o.frames);
      }
    }
    var got = best || smallest;
    if (!got) throw why;
    var note = '';
    if (!best) note = 'Too small a target for a video of this length. This is the smallest made; a GIF with fewer pictures may fit.';
    else if (got.bytes.length < target * 0.6) note = 'The browser would not make a bigger file from these pictures; more size would add little.';
    else if (got.width < o.width * 0.4 || got.every > 1) note = 'Made small to fit: ' + got.width + ' x ' + got.height + (got.every > 1 ? ', ' + got.frames + ' of ' + o.frames + ' pictures' : '') + '.';
    return { bytes: got.bytes, width: got.width, height: got.height, bitrate: got.bitrate, every: got.every, frames: got.frames, met: !!best, tries: tries, note: note };
  }
  return { version: '1.5.0', api: 1, fit: fit, parseSize: parseSize, support: support, createWriter: createWriter, writeMp4: writeMp4, writeFmp4: writeFmp4, writeFmp4Segments: writeFmp4Segments, writeWebm: writeWebm, writeWebmBlob: writeWebmBlob };
}));
