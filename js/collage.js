// 콜라주: 모양 6가지(네 칸), 칸 안에서 끌기·확대, 테두리·둥글기·색, 사진 앱에 저장 (Android Collage.kt와 같은 계산)
import { h, toast, pickFiles, clamp, saveOut } from './util.js';
import { readFile } from './media.js';

const T1 = 1 / 3, T2 = 2 / 3;
const B = (l, t, r, b) => ({ l, t, r, b });
export const LAYOUTS = [
  { key: 'grid', label: '바둑판 4칸', cells: [B(0, 0, .5, .5), B(.5, 0, 1, .5), B(0, .5, .5, 1), B(.5, .5, 1, 1)] },
  { key: 'rows', label: '위에서 아래로 4칸', cells: [B(0, 0, 1, .25), B(0, .25, 1, .5), B(0, .5, 1, .75), B(0, .75, 1, 1)] },
  { key: 'cols', label: '왼쪽에서 오른쪽으로 4칸', cells: [B(0, 0, .25, 1), B(.25, 0, .5, 1), B(.5, 0, .75, 1), B(.75, 0, 1, 1)] },
  { key: 'left', label: '왼쪽 크게 + 3칸', cells: [B(0, 0, .5, 1), B(.5, 0, 1, T1), B(.5, T1, 1, T2), B(.5, T2, 1, 1)] },
  { key: 'right', label: '3칸 + 오른쪽 크게', cells: [B(0, 0, .5, T1), B(0, T1, .5, T2), B(0, T2, .5, 1), B(.5, 0, 1, 1)] },
  { key: 'mix', label: '엇갈린 4칸', cells: [B(0, 0, T1, .5), B(T1, 0, 1, .5), B(0, .5, T2, 1), B(T2, .5, 1, 1)] },
];
const RAT = { '9:16': [9, 16], '3:4': [3, 4], '4:5': [4, 5], '1:1': [1, 1] };
const COLORS = ['#ffffff', '#111111', '#f4ead9', '#f7c8d0', '#c9e4f5', '#c9a27a'];
const MAX_ZOOM = 6;

/** 칸이 차지하는 자리(px): 바깥 테두리와 칸 사이가 같은 두께 */
export function cellPx(c, w, hh, g) {
  const iw = w - g, ih = hh - g, o = g / 2;
  return B(o + c.l * iw + o, o + c.t * ih + o, o + c.r * iw - o, o + c.b * ih - o);
}
/** 사진(iw×ih)에서 칸에 보일 영역(0~1). 칸을 꽉 채우고 사진 밖으로 안 나감 */
export function visible(iw, ih, cellAspect, zoom, cx, cy) {
  const a = iw / ih, z = clamp(zoom, 1, MAX_ZOOM);
  const fw = (a > cellAspect ? cellAspect / a : 1) / z;
  const fh = (a > cellAspect ? 1 : a / cellAspect) / z;
  const l = clamp(cx - fw / 2, 0, 1 - fw), t = clamp(cy - fh / 2, 0, 1 - fh);
  return B(l, t, l + fw, t + fh);
}
function rr(ctx, x, y, w, hh, r) {
  r = Math.min(r, w / 2, hh / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hh, r); ctx.arcTo(x + w, y + hh, x, y + hh, r);
  ctx.arcTo(x, y + hh, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
/** 미리보기와 저장이 같이 쓰는 그리기 */
export function drawCollage(ctx, spec, w, hh, sel = -1) {
  ctx.fillStyle = spec.color; ctx.fillRect(0, 0, w, hh);
  const short = Math.min(w, hh), r = spec.corner * short;
  LAYOUTS[spec.layout].cells.forEach((box, i) => {
    const p = cellPx(box, w, hh, spec.gap * short);
    const pw = p.r - p.l, ph = p.b - p.t;
    ctx.save();
    rr(ctx, p.l, p.t, pw, ph, r);
    ctx.clip();
    const c = spec.cells[i];
    if (!c?.img) {
      ctx.fillStyle = '#b9b2aa'; ctx.fillRect(p.l, p.t, pw, ph);
      ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(short * 0.07)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('＋', p.l + pw / 2, p.t + ph / 2);
    } else {
      const iw = c.img.width, ih = c.img.height;
      const v = visible(iw, ih, pw / ph, c.zoom, c.cx, c.cy);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(c.img, v.l * iw, v.t * ih, (v.r - v.l) * iw, (v.b - v.t) * ih, p.l, p.t, pw, ph);
    }
    ctx.restore();
    if (i === sel) { ctx.save(); ctx.strokeStyle = '#c9a27a'; ctx.lineWidth = Math.max(3, short * 0.008); rr(ctx, p.l, p.t, pw, ph, r); ctx.stroke(); ctx.restore(); }
  });
}
async function loadImage(m, max = 2600) {
  const img = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => j(new Error('사진을 열 수 없어요')); i.src = m.url; });
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}
function icon(layout, on) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 90 140'); svg.style.width = '100%'; svg.style.height = '100%';
  layout.cells.forEach(c => {
    const p = cellPx(c, 90, 140, 8);
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    Object.entries({ x: p.l, y: p.t, width: p.r - p.l, height: p.b - p.t, rx: 3, fill: on ? '#c9a27a' : '#6b5f55' }).forEach(([k, v]) => r.setAttribute(k, v));
    svg.append(r);
  });
  return svg;
}

export async function screen(params, nav) {
  const spec = { layout: 0, ratio: '9:16', gap: 0.02, corner: 0, color: '#ffffff', cells: [null, null, null, null] };
  let sel = -1;
  const cv = h('canvas');
  const tools = h('div', { class: 'panel' });
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => nav.back() }, '‹'), h('h2', {}, '▦ 콜라주'),
      h('button', { class: 'btn primary small', onclick: save }, '📥 저장')),
    h('div', { class: 'collage-stage' }, cv), tools);

  function size() { const [a, b] = RAT[spec.ratio]; const short = 540; cv.width = a <= b ? short : short * a / b; cv.height = a <= b ? Math.round(short * b / a) : short; }
  function draw() { drawCollage(cv.getContext('2d'), spec, cv.width, cv.height, sel); }
  function cellAt(x, y) {
    const short = Math.min(cv.width, cv.height);
    return LAYOUTS[spec.layout].cells.findIndex(b => { const p = cellPx(b, cv.width, cv.height, spec.gap * short); return x >= p.l && x <= p.r && y >= p.t && y <= p.b; });
  }
  async function fill(i) {
    const [f] = await pickFiles('image/*', false);
    if (!f) return;
    const m = await readFile(f);
    if (m.error) return toast(m.error);
    spec.cells[i] = { img: await loadImage(m), zoom: 1, cx: 0.5, cy: 0.5 };
    sel = i; draw(); renderTools();
  }

  // 손가락: 짧게 누르면 고르기(빈 칸은 사진 넣기), 끌면 위치, 두 손가락 확대
  const pts = new Map(); let g = null, moved = false;
  const toCanvas = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, toCanvas(e));
    moved = false;
    const p = [...pts.values()];
    const i = cellAt(...p[0]);
    const c = spec.cells[i];
    g = c ? { i, c, cx: c.cx, cy: c.cy, zoom: c.zoom, p0: p[0], d0: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 } : { i, c: null };
  });
  cv.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !g?.c) return;
    pts.set(e.pointerId, toCanvas(e));
    const p = [...pts.values()];
    const short = Math.min(cv.width, cv.height);
    const box = cellPx(LAYOUTS[spec.layout].cells[g.i], cv.width, cv.height, spec.gap * short);
    const pw = box.r - box.l, ph = box.b - box.t;
    if (p.length >= 2) {
      const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
      if (!g.d0) { g.d0 = d; g.zoom = g.c.zoom; }
      g.c.zoom = clamp(g.zoom * d / g.d0, 1, MAX_ZOOM);
      moved = true;
    } else {
      const dx = p[0][0] - g.p0[0], dy = p[0][1] - g.p0[1];
      if (Math.hypot(dx, dy) > 6) moved = true;
      const v = visible(g.c.img.width, g.c.img.height, pw / ph, g.c.zoom, g.cx, g.cy);
      g.c.cx = clamp(g.cx - dx / pw * (v.r - v.l), 0, 1);
      g.c.cy = clamp(g.cy - dy / ph * (v.b - v.t), 0, 1);
      // 끝까지 간 값은 실제 보이는 자리로 맞춤
      const v2 = visible(g.c.img.width, g.c.img.height, pw / ph, g.c.zoom, g.c.cx, g.c.cy);
      g.c.cx = (v2.l + v2.r) / 2; g.c.cy = (v2.t + v2.b) / 2;
    }
    draw();
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (!pts.size && g && !moved && g.i >= 0) tap = { i: g.i, empty: !g.c, at: Date.now() };
    if (pts.size === 1 && g?.c) { const p = [...pts.values()][0]; Object.assign(g, { p0: p, cx: g.c.cx, cy: g.c.cy, d0: 0 }); }
    if (!pts.size) g = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  // 사진 고르기 창은 '누름(click)' 순간에만 열 수 있음 (아이폰)
  let tap = null;
  cv.addEventListener('click', () => {
    const t = tap; tap = null;
    if (!t || Date.now() - t.at > 800) return;
    if (t.empty) fill(t.i); else { sel = sel === t.i ? -1 : t.i; draw(); renderTools(); }
  });
  cv.style.touchAction = 'none';

  function renderTools() {
    const lab = t => h('label', {}, t);
    tools.replaceChildren(
      sel >= 0 && spec.cells[sel] ? h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, `${sel + 1}번 칸`),
        h('button', { class: 'btn small', onclick: () => fill(sel) }, '사진 바꾸기'),
        h('button', { class: 'btn small', onclick: () => { Object.assign(spec.cells[sel], { zoom: 1, cx: .5, cy: .5 }); draw(); } }, '처음 크기'),
        h('button', { class: 'btn small danger', onclick: () => { spec.cells[sel] = null; sel = -1; draw(); renderTools(); } }, '비우기')),
        h('p', { class: 'muted', style: { margin: '6px 0 0' } }, '칸 안에서 끌면 위치, 두 손가락으로 벌리면 확대')) :
        h('p', { class: 'muted', style: { margin: '4px 0' } }, '빈 칸을 누르면 사진을 넣어요. 넣은 칸을 누르면 고르기.'),
      lab('모양'), h('div', { class: 'layouts' }, LAYOUTS.map((l, i) => h('button', { class: spec.layout === i ? 'on' : '', title: l.label, onclick: () => { spec.layout = i; draw(); renderTools(); } }, icon(l, spec.layout === i)))),
      lab('비율'), h('div', { class: 'chips' }, Object.keys(RAT).map(k => h('button', { class: 'chip' + (spec.ratio === k ? ' on' : ''), onclick: () => { spec.ratio = k; size(); draw(); renderTools(); } }, k))),
      lab('테두리 두께'), h('input', { type: 'range', min: 0, max: 0.06, step: 0.002, value: spec.gap, oninput: e => { spec.gap = +e.target.value; draw(); } }),
      lab('모서리 둥글기'), h('input', { type: 'range', min: 0, max: 0.08, step: 0.002, value: spec.corner, oninput: e => { spec.corner = +e.target.value; draw(); } }),
      lab('테두리 색'), h('div', { class: 'row' }, COLORS.map(c => h('button', { class: 'swatch' + (spec.color === c ? ' on' : ''), style: { background: c }, onclick: () => { spec.color = c; draw(); renderTools(); } })),
        h('input', { type: 'color', value: spec.color, style: { width: '40px', height: '34px', border: 0, background: 'none' }, oninput: e => { spec.color = e.target.value; draw(); } })),
    );
  }

  async function save() {
    if (!spec.cells.some(Boolean)) return toast('사진을 먼저 넣어 주세요');
    const [a, b] = RAT[spec.ratio], short = 1440;
    const c = document.createElement('canvas');
    c.width = a <= b ? short : Math.round(short * a / b); c.height = a <= b ? Math.round(short * b / a) : short;
    drawCollage(c.getContext('2d'), spec, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93));
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    const r = await saveOut(blob, `콜라주_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.jpg`);
    if (r === 'download') toast('파일로 받았어요');
  }

  size();
  if (params.media?.length) {
    for (let i = 0; i < Math.min(4, params.media.length); i++) spec.cells[i] = { img: await loadImage(params.media[i]).catch(() => null), zoom: 1, cx: .5, cy: .5 };
    spec.cells = spec.cells.map(c => c?.img ? c : null);
  }
  draw(); renderTools();
  return { el };
}
