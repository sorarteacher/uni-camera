// 짧은 영상 찍기: 2·3·5·7초로 찍고 멈춤. 찍은 것은 앱 안에 모아 두고 영상 만들기·사진 앱 저장
import { h, toast, dialog, uid, saveOut, onLongPress, fmtDate } from './util.js';
import * as store from './store.js';
import { thumb } from './media.js';
import { bestType } from './export.js';

export async function screen(params, nav) {
  let len = (await store.kvGet('shotLen')) || 3, facing = 'environment', stream = null, rec = null, busy = false;
  const video = h('video', { autoplay: true, muted: true, playsinline: true });
  const ring = h('circle', {});
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 84 84');
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  c.setAttribute('cx', 42); c.setAttribute('cy', 42); c.setAttribute('r', 39); c.setAttribute('fill', 'none'); c.setAttribute('stroke', '#c9a27a'); c.setAttribute('stroke-width', 5);
  c.setAttribute('stroke-dasharray', 245); c.setAttribute('stroke-dashoffset', 245);
  svg.append(c);
  const shutter = h('button', { class: 'shutter', 'aria-label': '찍기', onclick: shoot }, svg);
  const lens = h('div', { class: 'chips' });
  const shotsBox = h('div', { class: 'shots' });
  const recdot = h('div', { class: 'recdot' }, '● 찍는 중');
  const count = h('span', { class: 'muted' }, '');
  const el = h('div', { class: 'cam' },
    video, recdot,
    h('div', { class: 'top' }, h('button', { class: 'back', style: { fontSize: '24px', width: '44px', height: '44px' }, onclick: () => nav.back() }, '‹'),
      h('b', { class: 'grow' }, '📷 짧은 영상 찍기'), h('button', { class: 'btn small', onclick: flip }, '🔄 전환')),
    h('div', { class: 'ctrl' }, lens, shutter, h('div', { class: 'row', style: { width: '100%' } }, count, h('span', { class: 'grow' }),
      h('button', { class: 'btn small', onclick: makeVideo }, '🎬 영상 만들기'), h('button', { class: 'btn small', onclick: saveAll }, '📥 저장')), shotsBox));

  function renderLens() {
    lens.replaceChildren(...[2, 3, 5, 7].map(s => h('button', { class: 'chip' + (s === len ? ' on' : ''), onclick: () => { if (busy) return; len = s; store.kvSet('shotLen', s); renderLens(); } }, s + '초')));
  }
  async function startCam() {
    stopCam();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: true });
      video.srcObject = stream;
      video.style.transform = facing === 'user' ? 'scaleX(-1)' : '';
    } catch (e) {
      dialog('카메라를 열 수 없어요', '설정 → Safari(또는 유니 카메라) → 카메라·마이크를 "허용"으로 바꿔 주세요.\n\n' + (e.message || e.name));
    }
  }
  function stopCam() { stream?.getTracks().forEach(t => t.stop()); stream = null; }
  function flip() { if (busy) return; facing = facing === 'user' ? 'environment' : 'user'; startCam(); }

  async function shoot() {
    if (busy || !stream) return;
    busy = true;
    const type = bestType() || '';
    const vtype = type.includes('mp4') ? 'video/mp4' : type.includes('webm') ? 'video/webm' : '';
    rec = new MediaRecorder(stream, { mimeType: vtype || undefined, videoBitsPerSecond: 10e6 });
    const chunks = [];
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(r => { rec.onstop = r; });
    rec.start();
    el.classList.add('recording'); shutter.classList.add('rec');
    const t0 = performance.now();
    const tick = () => {
      const f = Math.min(1, (performance.now() - t0) / (len * 1000));
      c.setAttribute('stroke-dashoffset', 245 * (1 - f));
      if (f < 1 && busy) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    await new Promise(r => setTimeout(r, len * 1000));
    rec.stop();
    await done;
    el.classList.remove('recording'); shutter.classList.remove('rec');
    c.setAttribute('stroke-dashoffset', 245);
    const blob = new Blob(chunks, { type: (rec.mimeType || vtype || 'video/mp4').split(';')[0] });
    const id = 'shot_' + uid();
    await store.putBlob(id, blob);
    const list = (await store.kvGet('shots')) || [];
    list.push({ id, created: Date.now(), type: blob.type, size: blob.size, dur: len * 1000, facing });
    await store.kvSet('shots', list);
    busy = false;
    renderShots();
  }

  async function shots() { return (await store.kvGet('shots')) || []; }
  async function renderShots() {
    const list = await shots();
    count.textContent = list.length ? `${list.length}개` : '찍은 것 없음';
    shotsBox.replaceChildren();
    for (const s of list.slice().reverse()) {
      const img = h('img', { alt: '' });
      store.blobUrl(s.id).then(u => thumb(u, 'video', 300, 160)).then(u => { if (u) img.src = u; });
      img.addEventListener('click', () => preview(s));
      onLongPress(img, () => remove(s));
      shotsBox.append(img);
    }
  }
  async function preview(s) {
    const u = await store.blobUrl(s.id);
    const v = await dialog(fmtDate(s.created, 'long'), h('video', { src: u, controls: true, autoplay: true, playsinline: true, style: { width: '100%', maxHeight: '55vh', borderRadius: '10px', background: '#000' } }),
      [{ label: '지우기', value: 'del' }, { label: '📥 저장', value: 'save' }, { label: '닫기', value: null, primary: true }]);
    if (v === 'del') remove(s, true);
    if (v === 'save') saveOut(await store.getBlob(s.id), `유니카메라_${s.id.slice(5)}.${s.type.includes('webm') ? 'webm' : 'mp4'}`);
  }
  async function remove(s, sure) {
    if (!sure && !await dialog('지울까요?', '찍은 영상 하나를 지워요.', [{ label: '취소', value: false }, { label: '지우기', value: true, primary: true }])) return;
    await store.kvSet('shots', (await shots()).filter(x => x.id !== s.id));
    await store.deleteBlob(s.id);
    renderShots();
  }
  async function saveAll() {
    const list = await shots();
    if (!list.length) return toast('찍은 영상이 없어요');
    const files = [];
    for (const s of list) files.push(new File([await store.getBlob(s.id)], `유니카메라_${s.id.slice(5)}.${s.type.includes('webm') ? 'webm' : 'mp4'}`, { type: s.type }));
    if (navigator.canShare?.({ files })) {
      try { await navigator.share({ files }); } catch {}
    } else for (const f of files) await saveOut(f, f.name);
  }
  async function makeVideo() {
    const list = await shots();
    if (!list.length) return toast('먼저 찍어 주세요');
    const media = [];
    for (const s of list) {
      const blob = await store.getBlob(s.id);
      const url = await store.blobUrl(s.id);
      media.push({ id: s.id, blobId: s.id, file: blob, url, name: '찍은 영상', kind: 'video', dur: s.dur, w: 1080, h: 1920, date: s.created, dateFrom: '찍은 날' });
    }
    stopCam();
    nav.go('pick', { media, mode: 'new', name: `${fmtDate(Date.now(), 'dot')} 짧은 영상` });
  }

  renderLens();
  renderShots();
  return {
    el,
    shown: () => startCam(),
    destroy: () => { busy = false; try { rec?.state === 'recording' && rec.stop(); } catch {} stopCam(); },
  };
}
