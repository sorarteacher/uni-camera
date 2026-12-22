// 고른 사진·동영상 확인: 날짜별로 보기, 넣기/빼기, 크게 보기, 동영상 자르기, 칸 크기(두 손가락)
import { h, toast, fmtDate, dayKey, fmtLen, askText, onLongPress, clamp } from './util.js';
import { thumb, toItems } from './media.js';
import { openViewer } from './viewer.js';
import * as store from './store.js';
import * as C from './cuts.js';
import { newProject } from './project.js';

export async function screen(params, nav) {
  const media = params.media.slice().sort((a, b) => a.date - b.date);
  const on = new Set(params.selected || media.map(m => m.id));
  const body = h('div', { class: 'scroll' });
  const count = h('b', {});
  let cols = 3;
  const go = h('button', { class: 'btn primary grow', onclick: finish }, '');
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => nav.back() }, '‹'), h('h2', {}, params.title || '넣을 것 고르기'),
      h('button', { class: 'btn small', onclick: () => { const all = on.size === media.length; media.forEach(m => all ? on.delete(m.id) : on.add(m.id)); render(); } }, '전부/없음')),
    body,
    h('div', { class: 'bottombar' }, count, go));

  function render() {
    body.replaceChildren(h('p', { class: 'muted', style: { margin: '4px 2px' } }, '누르면 넣기 ✓ / 다시 누르면 빼기. □ 또는 꾹 누르면 크게 보기(동영상 자르기).'));
    let day = null, grid;
    media.forEach((m, n) => {
      const k = dayKey(m.date);
      if (k !== day) {
        day = k;
        const same = media.filter(x => dayKey(x.date) === k);
        body.append(h('div', { class: 'dayhead' }, h('span', {}, fmtDate(m.date, 'short') + ' ' + new Date(m.date).getFullYear()),
          h('button', { class: 'muted', onclick: () => { const all = same.every(x => on.has(x.id)); same.forEach(x => all ? on.delete(x.id) : on.add(x.id)); render(); } }, '이 날 전부')));
        grid = h('div', { class: 'grid', style: { '--cols': cols } });
        body.append(grid);
      }
      const img = h('img', { alt: '' });
      thumb(m.url, m.kind, 300, 300).then(u => { img.src = u; });
      const cut = m.cuts && !C.isWhole(m.cuts, m.dur);
      const cell = h('div', { class: 'cell ' + (on.has(m.id) ? 'on' : 'off'), onclick: () => { on.has(m.id) ? on.delete(m.id) : on.add(m.id); cell.className = 'cell ' + (on.has(m.id) ? 'on' : 'off'); upd(); } },
        img, h('span', { class: 'chk' }, on.has(m.id) ? '✓' : ''),
        m.kind === 'video' && h('span', { class: 'dur' }, '▶ ' + fmtLen(cut ? C.sum(m.cuts) : m.dur)),
        cut && h('span', { class: 'cut' }, '✂ 자름'),
        h('button', { class: 'full', onclick: e => { e.stopPropagation(); view(n); } }, '□'));
      cell.querySelector('.chk').textContent = on.has(m.id) ? '✓' : '';
      onLongPress(cell, () => view(n));
      grid.append(cell);
    });
    upd();
  }
  function upd() {
    count.textContent = `${on.size}개`;
    document.querySelectorAll('.cell .chk').forEach((c, n) => { c.textContent = on.has(media[n]?.id) ? '✓' : ''; });
    go.textContent = params.mode === 'add' ? `편집에 넣기 (${on.size})` : params.mode === 'pickOnly' ? `${params.doneLabel || '고르기'} (${on.size})` : `편집 시작 (${on.size})`;
    go.disabled = !on.size;
  }
  function view(n) {
    openViewer(media, n, { trim: true, onClose: () => render() });
  }
  // 두 손가락으로 칸 크기
  const pts = new Map(); let d0 = 0, c0 = 3;
  body.addEventListener('pointerdown', e => { pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const p = [...pts.values()]; d0 = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]); c0 = cols; } });
  body.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2 && d0) { const p = [...pts.values()]; const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]); const c = clamp(Math.round(c0 / Math.pow(d / d0, 1.25)), 2, 7); if (c !== cols) { cols = c; body.querySelectorAll('.grid').forEach(g => g.style.setProperty('--cols', cols)); } }
  });
  const upp = e => { pts.delete(e.pointerId); if (pts.size < 2) d0 = 0; };
  body.addEventListener('pointerup', upp); body.addEventListener('pointercancel', upp);
  body.style.touchAction = 'pan-y';

  async function finish() {
    const chosen = media.filter(m => on.has(m.id));
    if (params.mode === 'pickOnly') { params.onDone?.(chosen); return; }
    go.disabled = true;
    go.textContent = '저장하는 중…';
    try {
      const items = await toItems(chosen);
      if (params.mode === 'add') {
        const p = await store.getProject(params.projectId);
        const at = params.at ?? p.items.length;
        p.items.splice(at, 0, ...items);
        await store.saveProject(p);
        nav.back();
      } else {
        const first = chosen[0].date, last = chosen[chosen.length - 1].date;
        const def = fmtDate(first, 'dot') === fmtDate(last, 'dot') ? `${fmtDate(first, 'dot')} 추억` : `${fmtDate(first, 'dot')}~${fmtDate(last, 'dot')}`;
        const name = (await askText('영상 이름', params.name || def)) || def;
        const p = newProject(name, items);
        await store.saveProject(p);
        nav.replace('edit', { id: p.id });
      }
    } catch (e) {
      toast('저장하지 못했어요: ' + e.message, 4000);
      go.disabled = false; upd();
    }
  }
  render();
  return { el };
}
