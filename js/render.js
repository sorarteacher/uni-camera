// 한 장면 그리기: 미리보기와 내보내기가 똑같이 씀
import { fmtDate, dayKey } from './util.js';
import { hideRect } from './blur.js';

export const RATIOS = {
  '9:16': { w: 9, h: 16, label: '세로 9:16' },
  '4:5': { w: 4, h: 5, label: '세로 4:5' },
  '1:1': { w: 1, h: 1, label: '정사각 1:1' },
  '16:9': { w: 16, h: 9, label: '가로 16:9' },
};
export function sizeFor(ratio, short) {
  const r = RATIOS[ratio] || RATIOS['9:16'];
  const even = n => Math.round(n / 2) * 2;
  return r.w <= r.h ? { W: short, H: even(short * r.h / r.w) } : { W: even(short * r.w / r.h), H: short };
}

export const XFADE = 450;
export const itemLen = it => it.kind === 'video' ? Math.max(100, it.end - it.start) : it.show;

/** 각 조각이 시작하는 때(ms)와 전체 길이. 장면 바뀜이 '부드럽게'면 조금씩 겹침 */
export function timeline(p) {
  const fade = p.settings.transition === 'fade';
  const out = [];
  let t = 0;
  p.items.forEach((it, i) => {
    const len = itemLen(it);
    const next = p.items[i + 1];
    const ov = fade && next ? Math.min(XFADE, len / 2, itemLen(next) / 2) : 0;
    out.push({ it, i, t0: t, len, ov, inOv: i > 0 ? out[i - 1].ov : 0 });
    t += len - ov;
  });
  const total = out.length ? out[out.length - 1].t0 + out[out.length - 1].len : 0;
  return { segs: out, total };
}
export const activeAt = (tl, t) => tl.segs.filter(s => t >= s.t0 && t < s.t0 + s.len);

/** Day 1, Day 2 … 를 위한 날짜 순번 */
export function dayNumbers(items) {
  const days = [...new Set(items.map(i => i.date).sort((a, b) => a - b).map(dayKey))];
  return it => days.indexOf(dayKey(it.date)) + 1;
}

const tiny = document.createElement('canvas');
tiny.width = 24; tiny.height = 24;
const tctx = tiny.getContext('2d', { willReadFrequently: false });

function srcSize(src) {
  return src.videoWidth ? [src.videoWidth, src.videoHeight] : [src.width || src.naturalWidth, src.height || src.naturalHeight];
}

/** 사진·영상 한 장을 화면에 놓기. fit: cover(꽉 채우기) / contain(전부 보이기 + 흐린 배경) */
export function drawMedia(ctx, src, W, H, fit, zoom = 1, pan = [0, 0]) {
  const [sw, sh] = srcSize(src);
  if (!sw || !sh) return;
  if (fit === 'contain') {
    const k = Math.max(W / sw, H / sh);
    tctx.drawImage(src, 0, 0, 24, 24);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(tiny, 0, 0, 24, 24, (W - sw * k) / 2 - 20, (H - sh * k) / 2 - 20, sw * k + 40, sh * k + 40);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  const k = (fit === 'contain' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh)) * zoom;
  const dw = sw * k, dh = sh * k;
  const extraX = Math.max(0, dw - W) / 2, extraY = Math.max(0, dh - H) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const x = (W - dw) / 2 + pan[0] * extraX, y = (H - dh) / 2 + pan[1] * extraY;
  ctx.drawImage(src, x, y, dw, dh);
  return { x, y, w: dw, h: dh };
}

const FONT = '-apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

function wrap(ctx, text, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch.trimStart(); }
      else line += ch;
    }
    lines.push(line);
  }
  return lines;
}

/** 글자 (테두리 있는 흰 글씨). pos: top / middle / bottom */
export function drawText(ctx, W, H, text, pos = 'bottom', size = 1, alpha = 1) {
  if (!text) return;
  const S = Math.min(W, H);
  const fs = Math.round(S * 0.068 * size);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `800 ${fs}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrap(ctx, text, W * 0.86);
  const lh = fs * 1.25;
  const block = lh * lines.length;
  const cy = pos === 'top' ? H * 0.12 + block / 2 : pos === 'middle' ? H / 2 : H * 0.84 - block / 2;
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, fs * 0.16);
  ctx.strokeStyle = 'rgba(0,0,0,.75)';
  ctx.fillStyle = '#fff';
  lines.forEach((l, n) => {
    const y = cy - block / 2 + lh * (n + 0.5);
    ctx.strokeText(l, W / 2, y);
    ctx.fillText(l, W / 2, y);
  });
  ctx.restore();
}

/** 날짜 글자. corner: br(오른쪽 아래) bl tr tl */
export function drawDate(ctx, W, H, text, corner = 'br', alpha = 1) {
  const S = Math.min(W, H);
  const fs = Math.round(S * 0.048);
  const m = S * 0.05;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${fs}px ${FONT}`;
  ctx.textAlign = corner.endsWith('r') ? 'right' : 'left';
  ctx.textBaseline = corner.startsWith('t') ? 'top' : 'bottom';
  const x = corner.endsWith('r') ? W - m : m;
  const y = corner.startsWith('t') ? m : H - m * 1.4;
  ctx.shadowColor = 'rgba(0,0,0,.7)';
  ctx.shadowBlur = fs * 0.35;
  ctx.shadowOffsetY = fs * 0.06;
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * 시각 t(ms)의 장면 그리기.
 * get(seg) → 그릴 그림(캔버스·영상) 또는 null(아직 준비 안 됨)
 * 준비 안 된 조각이 있으면 false (이전 장면을 그대로 둠)
 */
export function drawFrame(ctx, W, H, p, tl, t, get, dayOf, blur = null) {
  const act = activeAt(tl, Math.min(t, tl.total - 1));
  const srcs = act.map(get);
  if (srcs.some(s => !s)) return false;
  const st = p.settings;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  act.forEach((s, n) => {
    const local = t - s.t0;
    const a = n > 0 && s.inOv ? Math.min(1, local / s.inOv) : 1;
    ctx.save();
    ctx.globalAlpha = a;
    let zoom = 1, pan = [0, 0];
    if (s.it.kind === 'image' && st.motion) {
      const q = Math.min(1, Math.max(0, local / s.len));
      zoom = s.i % 2 ? 1.1 - 0.1 * q : 1 + 0.1 * q;
      pan = s.i % 4 < 2 ? [0.6 * (q - 0.5), 0] : [0, 0.6 * (0.5 - q)];
    }
    const r = drawMedia(ctx, srcs[n], W, H, s.it.fit || st.fit, zoom, pan);
    ctx.restore();
    if (blur && r) {
      for (const b of blur.at(s.it, s.it.kind === 'video' ? s.it.start + local : 0)) {
        hideRect(ctx, r.x + b[0] * r.w, r.y + b[1] * r.h, b[2] * r.w, b[3] * r.h, blur.cells, blur.style, 1);
      }
    }
    if (s.it.text) drawText(ctx, W, H, s.it.text, s.it.textPos, s.it.textSize || 1, a);
    if (st.date?.on) drawDate(ctx, W, H, fmtDate(s.it.date, st.date.fmt, dayOf(s.it)), st.date.pos, a);
  });
  if (st.title && t < 3000) {
    const a = t < 300 ? t / 300 : t > 2400 ? Math.max(0, (3000 - t) / 600) : 1;
    ctx.save();
    ctx.globalAlpha = a * 0.35;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    drawText(ctx, W, H, st.title, 'middle', 1.25, a);
  }
  return true;
}
