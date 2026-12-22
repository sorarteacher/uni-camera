// 크게 보기: 옆으로 넘기기, 사진 두 손가락 확대, 동영상 자르기(앞뒤 끌기·나누기·구간 빼기)
import { h, toast, fmtTime, clamp, fmtDate } from './util.js';
import * as C from './cuts.js';

/**
 * list: [{url, kind, dur, name, date, cuts?}]  (cuts는 이 화면에서 바뀜)
 * opt: { trim: true(동영상 자르기 보이기), onClose(list) , single }
 */
export function openViewer(list, index, opt = {}) {
  let i = index, zoom = 1, ox = 0, oy = 0;
  const stage = h('div', { class: 'stage' });
  const title = h('h2', {});
  const info = h('div', { class: 'info' });
  const trimBox = h('div');
  const close = () => { cleanup(); el.remove(); opt.onClose?.(list); };
  const el = h('div', { class: 'viewer' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: close }, '✕'), title,
      list.length > 1 && h('button', { class: 'btn small', onclick: () => go(-1) }, '‹'),
      list.length > 1 && h('button', { class: 'btn small', onclick: () => go(1) }, '›')),
    stage, info, trimBox);
  document.body.append(el);
  let media = null, raf = 0;
  const cleanup = () => { cancelAnimationFrame(raf); if (media?.tagName === 'VIDEO') { media.pause(); media.removeAttribute('src'); media.load(); } };

  function apply() { if (media) media.style.transform = `translate(${ox}px,${oy}px) scale(${zoom})`; }
  function go(d) { const n = i + d; if (n < 0 || n >= list.length) return; i = n; load(); }

  function load() {
    cleanup();
    zoom = 1; ox = 0; oy = 0;
    const m = list[i];
    title.textContent = list.length > 1 ? `${i + 1} / ${list.length}` : '';
    info.textContent = `${fmtDate(m.date, 'long')}${m.dateFrom ? ' · ' + m.dateFrom : ''}`;
    if (m.kind === 'video') {
      media = h('video', { src: m.url, playsinline: true, controls: !opt.trim, autoplay: true, muted: false });
      media.loop = false;
    } else media = h('img', { src: m.url, alt: '' });
    stage.replaceChildren(media);
    apply();
    trimBox.replaceChildren();
    if (m.kind === 'video' && opt.trim) trimUI(m);
  }

  // 옆으로 밀기 / 두 손가락 확대 / 확대한 뒤 끌기
  const pts = new Map();
  let start = null;
  stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); start = snap(); });
  stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    const p = [...pts.values()];
    if (p.length === 2 && list[i].kind === 'image') {
      const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
      const mx = (p[0][0] + p[1][0]) / 2, my = (p[0][1] + p[1][1]) / 2;
      if (start.d == null) Object.assign(start, { d, mx, my, z: zoom, ox, oy });
      const z = clamp(start.z * d / start.d, 1, 6);
      const r = stage.getBoundingClientRect();
      const ax = start.mx - r.left, ay = start.my - r.top;
      ox = ax - (ax - start.ox) * z / start.z + (mx - start.mx);
      oy = ay - (ay - start.oy) * z / start.z + (my - start.my);
      zoom = z;
      bound(); apply();
    } else if (p.length === 1 && zoom > 1) {
      ox = start.ox + p[0][0] - start.x; oy = start.oy + p[0][1] - start.y; bound(); apply();
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    const was = pts.size;
    pts.delete(e.pointerId);
    if (was === 1 && zoom <= 1.01 && start) {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
      else if (dy > 120) close();
    }
    if (zoom < 1.02) { zoom = 1; ox = 0; oy = 0; apply(); }
    start = pts.size ? snap() : null;
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('dblclick', () => { zoom = zoom > 1 ? 1 : 2.5; ox = zoom > 1 ? -stage.clientWidth * 0.75 : 0; oy = zoom > 1 ? -stage.clientHeight * 0.75 : 0; bound(); apply(); });
  function snap() { const p = [...pts.values()][0] || [0, 0]; return { x: p[0], y: p[1], ox, oy, z: zoom }; }
  function bound() {
    const w = stage.clientWidth, hh = stage.clientHeight;
    ox = clamp(ox, w - w * zoom, 0); oy = clamp(oy, hh - hh * zoom, 0);
  }

  // 동영상 자르기
  function trimUI(m) {
    const v = media;
    if (!m.cuts?.length) m.cuts = C.whole(m.dur);
    let sel = 0;
    const bar = h('div', { class: 'trimbar' });
    const lab = h('div', { class: 'muted', style: { textAlign: 'center' } });
    const pp = h('button', { class: 'btn small', onclick: () => { if (v.paused) { const p = C.playable(m.cuts, v.currentTime * 1000); v.currentTime = (p ?? m.cuts[0].s) / 1000; v.play(); } else v.pause(); } }, '▶');
    trimBox.append(h('div', { class: 'trim' },
      h('div', { class: 'row' }, pp, h('span', { class: 'grow muted', style: { fontSize: '13px' } }, '노란 끝을 끌어 자르고, 막대를 눌러 그 자리로 가요'),
        h('button', { class: 'btn small', onclick: () => { m.cuts = C.whole(m.dur); sel = 0; draw(); } }, '처음대로')),
      bar, lab,
      h('div', { class: 'row', style: { justifyContent: 'center' } },
        h('button', { class: 'btn small', onclick: () => { const n = C.split(m.cuts, v.currentTime * 1000); if (!n) return toast('남긴 구간 안, 끝에서 0.3초 넘게 떨어진 곳에서 나눌 수 있어요'); m.cuts = n; sel = C.indexAt(n, v.currentTime * 1000); draw(); } }, '✂ 여기서 나누기'),
        h('button', { class: 'btn small danger', onclick: () => { if (m.cuts.length <= 1) return toast('구간이 하나뿐이면 뺄 수 없어요. 먼저 나눠 주세요'); m.cuts = C.remove(m.cuts, sel); sel = Math.min(sel, m.cuts.length - 1); draw(); } }, '🗑 이 구간 빼기'))));
    const X = ms => (ms / m.dur) * 100 + '%';
    const ph = h('div', { class: 'ph' });
    function draw() {
      bar.replaceChildren(ph);
      m.cuts.forEach((c, n) => {
        const seg = h('div', { class: 'seg' + (n === sel ? ' sel' : ''), style: { left: X(c.s), width: `calc(${X(c.e - c.s)})` } });
        bar.append(seg);
        if (n === sel) {
          bar.append(handle(c.s, ms => { m.cuts = C.setStart(m.cuts, n, ms); v.currentTime = m.cuts[n].s / 1000; }),
            handle(c.e, ms => { m.cuts = C.setEnd(m.cuts, n, ms, m.dur); v.currentTime = m.cuts[n].e / 1000 - 0.05; }));
        }
      });
      lab.textContent = `남길 길이 ${fmtTime(C.sum(m.cuts))} / 전체 ${fmtTime(m.dur)} · 구간 ${m.cuts.length}개`;
    }
    function handle(at, onMove) {
      const hd = h('div', { class: 'hd', style: { left: X(at) } });
      hd.addEventListener('pointerdown', e => {
        e.stopPropagation(); hd.setPointerCapture(e.pointerId); v.pause();
        const mv = ev => { const r = bar.getBoundingClientRect(); onMove(clamp((ev.clientX - r.left) / r.width, 0, 1) * m.dur); draw(); };
        const end = () => { hd.removeEventListener('pointermove', mv); };
        hd.addEventListener('pointermove', mv);
        hd.addEventListener('pointerup', end, { once: true });
        hd.addEventListener('pointercancel', end, { once: true });
      });
      return hd;
    }
    bar.addEventListener('pointerdown', e => {
      const r = bar.getBoundingClientRect();
      const ms = clamp((e.clientX - r.left) / r.width, 0, 1) * m.dur;
      const n = C.indexAt(m.cuts, ms);
      if (n >= 0) sel = n;
      v.currentTime = ms / 1000;
      draw();
    });
    v.addEventListener('play', () => { pp.textContent = '❚❚'; });
    v.addEventListener('pause', () => { pp.textContent = '▶'; });
    const tick = () => {
      const t = v.currentTime * 1000;
      ph.style.left = X(t);
      if (!v.paused) {
        const p = C.playable(m.cuts, t);
        if (p == null) { v.pause(); v.currentTime = m.cuts[0].s / 1000; }
        else if (p - t > 30) v.currentTime = p / 1000;
      }
      raf = requestAnimationFrame(tick);
    };
    v.addEventListener('loadedmetadata', () => { v.currentTime = m.cuts[0].s / 1000; }, { once: true });
    v.autoplay = false;
    draw();
    raf = requestAnimationFrame(tick);
  }

  load();
  return { close };
}
