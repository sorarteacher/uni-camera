// 사진·동영상 날짜 읽기: 사진 속 촬영 정보(EXIF) → 동영상 안 만든 날짜 → 파일 이름(카카오톡) → 파일 날짜

/** JPEG 안의 찍은 날짜 (DateTimeOriginal). 없으면 null */
export function exifDate(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 4) return null;
  if (v.getUint16(0) !== 0xFFD8) {
    // HEIC 등: 파일 안의 "Exif\0\0" 다음 TIFF 머리를 찾음
    const b = new Uint8Array(buf);
    for (let i = 0; i + 14 < b.length; i++) {
      if (b[i] === 0x45 && b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66 && b[i + 4] === 0 && b[i + 5] === 0) {
        const t = i + 6, m = v.getUint16(t);
        if (m === 0x4949 || m === 0x4D4D) { try { return tiff(v, t); } catch { return null; } }
      }
    }
    return null;
  }
  let o = 2;
  while (o + 4 < v.byteLength) {
    const mark = v.getUint16(o);
    const len = v.getUint16(o + 2);
    if (mark === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiff(v, o + 10);
    if ((mark & 0xFF00) !== 0xFF00 || mark === 0xFFDA) break;
    o += 2 + len;
  }
  return null;
}
function tiff(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
  const read = (ifd, want) => {
    if (ifd + 2 > v.byteLength) return {};
    const n = u16(ifd), out = {};
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > v.byteLength) break;
      const tag = u16(e);
      if (want.includes(tag)) out[tag] = { type: u16(e + 2), count: u32(e + 4), val: e + 8 };
    }
    return out;
  };
  const str = ent => { const p = ent.count > 4 ? t + u32(ent.val) : ent.val; let s = ''; for (let i = 0; i < ent.count - 1 && p + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(p + i)); return s; };
  const ifd0 = read(t + u32(t + 4), [0x8769, 0x0132]);
  let s = null;
  if (ifd0[0x8769]) { const ex = read(t + u32(ifd0[0x8769].val), [0x9003, 0x9004]); s = ex[0x9003] ? str(ex[0x9003]) : ex[0x9004] ? str(ex[0x9004]) : null; }
  if (!s && ifd0[0x0132]) s = str(ifd0[0x0132]);
  const m = s && s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!m || m[1] === '0000') return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

/** MP4·MOV 안의 찍은 날짜. 아이폰 영상의 com.apple.quicktime.creationdate(현지 시각) 먼저, 없으면 mvhd(1904년부터 센 초) */
export function mp4Date(bufs) {
  for (const buf of bufs) {
    const b = new Uint8Array(buf);
    const key = 'com.apple.quicktime.creationdate';
    let at = -1;
    outer: for (let i = 0; i + key.length < b.length; i++) {
      for (let k = 0; k < key.length; k++) if (b[i + k] !== key.charCodeAt(k)) continue outer;
      at = i; break;
    }
    if (at >= 0) {
      // 뒤쪽 값 부분에서 2026-08-03T10:20:30+0900 꼴 찾기
      let s = '';
      for (let i = at; i < b.length && s.length < 4000; i++) s += b[i] >= 32 && b[i] < 127 ? String.fromCharCode(b[i]) : ' ';
      const m = s.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})([+-]\d{2}):?(\d{2})?/);
      if (m) { const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7]}:${m[8] || '00'}`); if (t > Date.UTC(2000, 0, 1)) return t; }
    }
  }
  for (const buf of bufs) {
    const b = new Uint8Array(buf), v = new DataView(buf);
    for (let i = 0; i + 24 < b.length; i++) {
      if (b[i] === 0x6d && b[i + 1] === 0x76 && b[i + 2] === 0x68 && b[i + 3] === 0x64) { // 'mvhd'
        const ver = b[i + 4];
        const secs = ver === 1 ? Number(v.getBigUint64(i + 8)) : v.getUint32(i + 8);
        const ms = (secs - 2082844800) * 1000;
        if (ms > Date.UTC(2000, 0, 1) && ms < Date.now() + 86400000) return ms;
      }
    }
  }
  return null;
}

const DATE_RE = /(?<!\d)(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[_-]?([01]\d|2[0-3])([0-5]\d)[_-]?([0-5]\d))?/;
/** 파일 이름 속 날짜 (KakaoTalk_20260901_143022123.jpg, 1693546222123.jpg …) */
export function nameDate(name, now = Date.now()) {
  const latest = now + 86400000;
  const ep = name.match(/(?<!\d)(1\d{12})(?!\d)/);
  if (ep) { const t = +ep[1]; if (t >= 1230768000000 && t <= latest) return t; }
  const m = name.match(DATE_RE);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
  if (d.getMonth() !== +m[2] - 1) return null;
  return d.getTime() <= latest ? d.getTime() : null;
}
export const isKakao = name => /kakaotalk|카카오톡/i.test(name);

/** 날짜 정하기. 카카오톡 파일은 이름의 받은 날짜가 먼저 */
export function pickDate({ name = '', exif = null, mp4 = null, modified = 0 }) {
  if (isKakao(name)) { const n = nameDate(name); if (n) return { ms: n, from: '카톡 받은 날' }; }
  if (exif) return { ms: exif, from: '찍은 날' };
  if (mp4) return { ms: mp4, from: '찍은 날' };
  const n = nameDate(name);
  if (n) return { ms: n, from: '파일 이름' };
  return { ms: modified || Date.now(), from: '파일 날짜' };
}
