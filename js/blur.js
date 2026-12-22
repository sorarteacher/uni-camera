// 얼굴 가리기: "고른 사람만 남기고 나머지 얼굴은 모두 모자이크/흐림"
// 1) 조각마다 얼굴 찾기(동영상은 0.25초마다) → 폰 안 저장소에 보관 (원본 파일 기준이라 자르기를 바꿔도 다시 안 찾음)
// 2) 같은 사람끼리 묶어 보여 주고, 남길 사람을 고르면 나머지를 가림
import * as store from './store.js';
import { blobUrl } from './store.js';
import { loadApi } from './faceapi.js';
import { group, dist } from './facegroups.js';

export const STEP = 250;          // 동영상 얼굴 찾기 간격(ms)
const KEEP_T = 0.52;              // 남길 사람과 이 거리보다 가까우면 같은 사람
const HOLD = 420;                 // 앞뒤 이 시간 안의 얼굴 자리도 같이 가림 (움직임·놓친 장면 대비)
export const STRENGTH = { light: { label: '약하게', cells: 13 }, normal: { label: '보통', cells: 9 }, strong: { label: '강하게', cells: 6 } };

const key = blob => 'fa_' + blob;
const mem = new Map();
async function getData(blob) {
  if (!mem.has(blob)) mem.set(blob, (await store.kvGet(key(blob))) || { step: STEP, s: {} });
  return mem.get(blob);
}

/** 아직 얼굴을 안 찾은 시점들 */
async function missing(it) {
  const d = await getData(it.blob);
  if (it.kind !== 'video') return d.s[0] ? [] : [0];
  const out = [];
  for (let t = Math.floor(it.start / STEP) * STEP; t <= it.end; t += STEP) if (!d.s[t]) out.push(t);
  return out;
}
export async function countMissing(items) {
  let n = 0, parts = 0;
  for (const it of items) { const m = (await missing(it)).length; n += m; if (m) parts++; }
  return { frames: n, parts };
}

/** 얼굴 찾기. onProgress(0~1, 글), signal로 그만두기 */
export async function analyze(items, onProgress, signal) {
  const fa = await loadApi(msg => onProgress?.(0, msg));
  const jobs = [];
  for (const it of items) { const m = await missing(it); if (m.length) jobs.push([it, m]); }
  const total = jobs.reduce((a, [, m]) => a + m.length, 0) || 1;
  let done = 0;
  const opts = new fa.SsdMobilenetv1Options({ minConfidence: 0.35, maxResults: 20 });
  const cv = document.createElement('canvas');
  const cx = cv.getContext('2d', { willReadFrequently: true });
  for (const [it, times] of jobs) {
    if (signal?.aborted) break;
    const d = await getData(it.blob);
    const url = await blobUrl(it.blob);
    let src, w, h, v = null;
    if (it.kind === 'video') {
      v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
      await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 10000); });
      src = v; w = v.videoWidth; h = v.videoHeight;
    } else {
      src = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = url; }).catch(() => null);
      w = src?.naturalWidth; h = src?.naturalHeight;
    }
    if (!w || !h) { done += times.length; continue; }
    const k = Math.min(1, (it.kind === 'video' ? 640 : 1024) / Math.max(w, h));
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    for (const t of times) {
      if (signal?.aborted) break;
      if (v) {
        v.currentTime = Math.min(t / 1000, Math.max(0, v.duration - 0.05));
        await new Promise(r => { const f = () => { v.removeEventListener('seeked', f); r(); }; v.addEventListener('seeked', f); setTimeout(f, 3000); });
      }
      cx.drawImage(src, 0, 0, cv.width, cv.height);
      const res = await fa.detectAllFaces(cv, opts).withFaceLandmarks().withFaceDescriptors();
      d.s[t] = res.map(r => {
        const b = r.detection.box;
        return { b: [b.x / cv.width, b.y / cv.height, b.width / cv.width, b.height / cv.height], d: Float32Array.from(r.descriptor) };
      });
      done++;
      onProgress?.(done / total, `얼굴 찾는 중 ${Math.round(done / total * 100)}%`);
      if (done % 40 === 0) await store.kvSet(key(it.blob), d);
    }
    await store.kvSet(key(it.blob), d);
    if (v) { v.removeAttribute('src'); v.load(); }
  }
  return !signal?.aborted;
}

/** 이 편집에 나온 모든 얼굴을 사람별로 묶기 → [{id, n(나온 장면 수), rep:{blob,kind,t,b}, descs}] */
export async function people(items) {
  const faces = [];
  for (const it of items) {
    const d = await getData(it.blob);
    const lo = it.kind === 'video' ? it.start - STEP : 0, hi = it.kind === 'video' ? it.end + STEP : 0;
    for (const [t, fs] of Object.entries(d.s)) {
      if (+t < lo || +t > hi) continue;
      fs.forEach(f => faces.push({ desc: f.d, mid: it.blob + ':' + t, score: 1, area: f.b[2] * f.b[3], src: { blob: it.blob, kind: it.kind, t: +t, b: f.b } }));
    }
  }
  const seen = new Set();
  return group(faces, 0.5).map(g => {
    // 대표 몇 개 (남길 사람으로 고르면 이것들과 비교)
    const descs = g.faces.slice().sort((a, b) => dist(a.desc, g.c) - dist(b.desc, g.c)).filter((f, i) => i % Math.max(1, Math.floor(g.faces.length / 8)) === 0).slice(0, 8).map(f => Float32Array.from(f.desc));
    const big = g.faces.slice().sort((a, b) => b.area - a.area)[Math.min(1, g.faces.length - 1)];
    return { n: g.mids.size, rep: big.src, c: Float32Array.from(g.c), descs };
  }).filter(g => { const k = g.rep.blob + g.rep.t + g.rep.b.join(); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** 대표 얼굴 작은 그림 */
export async function faceThumb(rep, size = 112) {
  const url = await blobUrl(rep.blob);
  let src;
  if (rep.kind === 'video') {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 8000); });
    v.currentTime = rep.t / 1000;
    await new Promise(r => { v.onseeked = r; setTimeout(r, 3000); });
    src = v;
  } else src = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = url; });
  const W = src.videoWidth || src.naturalWidth, H = src.videoHeight || src.naturalHeight;
  const [x, y, w, h] = rep.b;
  const s = Math.max(w * W, h * H) * 1.5;
  const c = document.createElement('canvas'); c.width = c.height = size;
  c.getContext('2d').drawImage(src, (x + w / 2) * W - s / 2, (y + h / 2) * H - s / 2, s, s, 0, 0, size, size);
  if (src.tagName === 'VIDEO') { src.removeAttribute('src'); src.load(); }
  return c.toDataURL('image/jpeg', 0.85);
}

const iou = (a, b) => {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return i / (a[2] * a[3] + b[2] * b[3] - i || 1);
};

/**
 * 그릴 때 쓰는 색인. keep: 남길 사람들의 특징값 목록
 * at(item, 원본 시각ms) → 가릴 자리들 [[x,y,w,h], ...] (0~1)
 */
export async function buildIndex(project) {
  const st = project.settings.blur;
  if (!st?.on) return null;
  const keep = (st.keep || []).flat();
  const per = new Map();
  for (const it of project.items) {
    if (per.has(it.blob)) continue;
    const d = await getData(it.blob);
    const ts = Object.keys(d.s).map(Number).sort((a, b) => a - b);
    // 1) 남길 사람인지
    const frames = ts.map(t => ({ t, f: d.s[t].map(f => {
      const dm = keep.length ? Math.min(...keep.map(k => dist(f.d, k))) : 9;
      return { b: f.b, dm, keep: dm < KEEP_T };
    }) }));
    // 2) 앞뒤 장면에서 남긴 얼굴과 같은 자리이고 꽤 닮았으면 남김 (잠깐 옆모습 등)
    frames.forEach((fr, n) => fr.f.forEach(f => {
      if (f.keep || f.dm > KEEP_T + 0.1) return;
      for (const m of [n - 2, n - 1, n + 1, n + 2]) if (frames[m]?.f.some(o => o.keep && iou(o.b, f.b) > 0.3)) { f.keep2 = true; break; }
    }));
    per.set(it.blob, frames.map(fr => ({ t: fr.t, hide: fr.f.filter(f => !f.keep && !f.keep2).map(f => f.b) })));
  }
  const strength = STRENGTH[st.strength] ? st.strength : 'normal';
  return {
    style: st.style || 'mosaic',
    cells: STRENGTH[strength].cells,
    at(it, t) {
      const fr = per.get(it.blob);
      if (!fr?.length) return [];
      if (it.kind !== 'video') return fr[0].hide;
      const out = [];
      // 가까운 장면들(앞뒤 HOLD 안)의 가릴 자리를 모두 (사이 시간은 두 장면 사이로 옮겨 그림)
      let lo = 0, hi = fr.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (fr[m].t < t - HOLD) lo = m + 1; else hi = m; }
      for (let i = lo; i < fr.length && fr[i].t <= t + HOLD; i++) for (const b of fr[i].hide) out.push(b);
      return out;
    },
  };
}

const tmp = document.createElement('canvas');
const tctx = tmp.getContext('2d');
/** 화면의 (x,y,w,h) 자리를 타원 모양으로 모자이크/흐림 */
export function hideRect(ctx, x, y, w, h, cells, style, alpha = 1) {
  const g = 0.28;                          // 얼굴 테두리보다 조금 넓게
  x -= w * g; y -= h * g * 1.2; w *= 1 + 2 * g; h *= 1 + 2.2 * g;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const sx = Math.max(0, Math.floor(x)), sy = Math.max(0, Math.floor(y));
  const sw = Math.min(W, Math.ceil(x + w)) - sx, sh = Math.min(H, Math.ceil(y + h)) - sy;
  if (sw < 2 || sh < 2) return;
  const n = Math.max(3, cells), m = Math.max(3, Math.round(cells * sh / sw));
  tmp.width = style === 'blur' ? Math.max(3, Math.round(n / 1.6)) : n;
  tmp.height = style === 'blur' ? Math.max(3, Math.round(m / 1.6)) : m;
  tctx.imageSmoothingEnabled = true;
  tctx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, tmp.width, tmp.height);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.imageSmoothingEnabled = style === 'blur';
  ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, sx, sy, sw, sh);
  ctx.restore();
}
