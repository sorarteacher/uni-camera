// 사진·동영상 불러오기: 크기·길이·날짜 읽기, 작은 그림, 큰 그림 (기억해 두고 다시 씀)
import { exifDate, mp4Date, pickDate } from './dates.js';
import { uid } from './util.js';
import { putBlob, blobUrl } from './store.js';

export const isVideo = f => f.type.startsWith('video/') || /\.(mov|mp4|m4v|3gp|webm)$/i.test(f.name);

async function slice(f, a, b) { return f.slice(a, b).arrayBuffer(); }

function loadVideo(url) {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata';
    const t = setTimeout(() => rej(new Error('동영상을 읽지 못했어요')), 15000);
    v.onloadedmetadata = () => { clearTimeout(t); res(v); };
    v.onerror = () => { clearTimeout(t); rej(new Error('이 동영상은 열 수 없어요')); };
    v.src = url;
  });
}
function loadImg(url) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.decoding = 'async';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('이 사진은 열 수 없어요'));
    i.src = url;
  });
}

/** 고른 파일 하나의 정보 (아직 저장하지 않음) */
export async function readFile(file) {
  const url = URL.createObjectURL(file);
  const base = { id: uid(), file, url, name: file.name, kind: isVideo(file) ? 'video' : 'image' };
  try {
    if (base.kind === 'video') {
      const v = await loadVideo(url);
      const dur = Math.round((isFinite(v.duration) ? v.duration : 0) * 1000);
      const head = await slice(file, 0, 512 * 1024);
      const tail = file.size > 512 * 1024 ? await slice(file, Math.max(0, file.size - 512 * 1024), file.size) : new ArrayBuffer(0);
      const d = pickDate({ name: file.name, mp4: mp4Date([head, tail]), modified: file.lastModified });
      v.removeAttribute('src'); v.load();
      return { ...base, dur, w: v.videoWidth, h: v.videoHeight, date: d.ms, dateFrom: d.from };
    }
    const img = await loadImg(url);
    const exif = /jpe?g$/i.test(file.type) || /\.jpe?g$/i.test(file.name) ? exifDate(await slice(file, 0, 256 * 1024)) : null;
    const d = pickDate({ name: file.name, exif, modified: file.lastModified });
    return { ...base, dur: 0, w: img.naturalWidth, h: img.naturalHeight, date: d.ms, dateFrom: d.from };
  } catch (e) {
    URL.revokeObjectURL(url);
    return { ...base, error: e.message };
  }
}

/** 여러 파일 읽기 (진행 표시) */
export async function readFiles(files, onProgress) {
  const out = [];
  for (let i = 0; i < files.length; i++) {
    out.push(await readFile(files[i]));
    onProgress?.(i + 1, files.length);
  }
  return out;
}

/** 저장소에 넣고 편집 조각으로 (자른 동영상은 남긴 구간마다 하나씩) */
export async function toItems(list, showMs = 2000) {
  const items = [];
  for (const m of list) {
    const blob = m.blobId || uid();
    if (!m.blobId) { await putBlob(blob, m.file); m.blobId = blob; }
    const base = { blob, kind: m.kind, name: m.name, date: m.date, w: m.w, h: m.h, src: m.dur };
    if (m.kind === 'image') items.push({ ...base, id: uid(), show: showMs });
    else (m.cuts?.length ? m.cuts : [{ s: 0, e: m.dur }]).forEach(c => items.push({ ...base, id: uid(), start: c.s, end: c.e }));
  }
  return items;
}

// ── 작은 그림 (목록·타임라인)
const thumbs = new Map();
let queue = Promise.resolve();
const thumbVideo = document.createElement('video');
thumbVideo.muted = true; thumbVideo.playsInline = true; thumbVideo.preload = 'auto';

function seekTo(v, t) {
  return new Promise(res => {
    const done = () => { v.removeEventListener('seeked', done); clearTimeout(to); res(); };
    const to = setTimeout(done, 4000);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

/** url(파일 주소)의 작은 그림. 동영상은 atMs 장면 */
export function thumb(url, kind, atMs = 0, size = 240) {
  const key = `${url}|${atMs}|${size}`;
  if (thumbs.has(key)) return thumbs.get(key);
  const p = (queue = queue.then(async () => {
    const c = document.createElement('canvas');
    let src, w, h;
    if (kind === 'video') {
      if (thumbVideo.src !== url) { thumbVideo.src = url; await new Promise(r => { thumbVideo.onloadeddata = r; thumbVideo.onerror = r; setTimeout(r, 6000); }); }
      await seekTo(thumbVideo, Math.max(0.05, atMs / 1000));
      src = thumbVideo; w = thumbVideo.videoWidth; h = thumbVideo.videoHeight;
    } else {
      src = await loadImg(url); w = src.naturalWidth; h = src.naturalHeight;
    }
    if (!w || !h) return '';
    const k = size / Math.max(w, h);
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
    return b ? URL.createObjectURL(b) : '';
  }).catch(() => ''));
  thumbs.set(key, p);
  return p;
}
export async function itemThumb(it, size = 240) { return thumb(await blobUrl(it.blob), it.kind, it.kind === 'video' ? it.start + 100 : 0, size); }

// ── 큰 그림 (미리보기·내보내기): 긴 쪽 maxSide로 줄여 기억, 최근 8장만
const big = new Map();
export function bigImage(blobId, maxSide = 1920) {
  const key = blobId + '|' + maxSide;
  if (big.has(key)) { const v = big.get(key); big.delete(key); big.set(key, v); return v; }
  const p = blobUrl(blobId).then(loadImg).then(img => {
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  });
  big.set(key, p);
  while (big.size > 8) { const first = big.keys().next().value; big.delete(first); }
  return p;
}
export function bigReady(blobId, maxSide = 1920) {
  const p = big.get(blobId + '|' + maxSide);
  return p && p.done ? p.value : null;
}
// 끝난 것은 바로 꺼내 쓸 수 있게 표시
const _get = bigImage;
export function bigImageSync(blobId, maxSide = 1920) {
  const p = _get(blobId, maxSide);
  if (!p.mark) { p.mark = true; p.then(v => { p.done = true; p.value = v; }).catch(() => { p.done = true; p.value = null; }); }
  return p.done ? p.value : null;
}
