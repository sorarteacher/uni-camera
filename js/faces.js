// 얼굴로 사진 찾기: 고른 사진들에서 얼굴을 찾아 같은 사람끼리 묶기 (모두 폰 안에서 계산)
import { h, toast, dialog, pickFiles, fmtDate } from './util.js';
import * as store from './store.js';
import { readFiles } from './media.js';
import { group, matchRefs, LEVELS } from './facegroups.js';

import { loadApi } from './faceapi.js';

const sig = m => `${m.name}|${m.file?.size}|${m.file?.lastModified}`;

/** 사진(또는 동영상 한 장면)을 분석용 캔버스로 */
async function frameOf(m, max = 1024) {
  let src, w, hh;
  if (m.kind === 'video') {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = m.url;
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; setTimeout(r, 8000); });
    v.currentTime = Math.max(0.1, (m.dur / 1000) * 0.35);
    await new Promise(r => { v.onseeked = r; setTimeout(r, 5000); });
    src = v; w = v.videoWidth; hh = v.videoHeight;
  } else {
    src = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = m.url; });
    w = src.naturalWidth; hh = src.naturalHeight;
  }
  if (!w || !hh) return null;
  const k = Math.min(1, max / Math.max(w, hh));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(hh * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  if (src.tagName === 'VIDEO') { src.removeAttribute('src'); src.load(); }
  return c;
}
function crop(c, box) {
  const s = Math.max(box.width, box.height) * 1.5;
  const x = box.x + box.width / 2 - s / 2, y = box.y + box.height / 2 - s / 2;
  const o = document.createElement('canvas');
  o.width = o.height = 112;
  o.getContext('2d').drawImage(c, x, y, s, s, 0, 0, 112, 112);
  return o.toDataURL('image/jpeg', 0.8);
}

/** 사진 하나의 얼굴들 [{desc, age, score, area, thumb}] (전에 본 사진은 저장된 결과) */
async function analyze(fa, m, cache) {
  const key = sig(m);
  if (cache[key]) return cache[key];
  const c = await frameOf(m).catch(() => null);
  if (!c) return (cache[key] = []);
  const res = await fa.detectAllFaces(c, new fa.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 12 }))
    .withFaceLandmarks().withFaceDescriptors().withAgeAndGender();
  const out = res.filter(r => r.detection.box.width >= 28).map(r => ({
    desc: Array.from(r.descriptor, x => Math.round(x * 1e4) / 1e4),
    age: Math.round(r.age * 10) / 10,
    score: r.detection.score,
    area: (r.detection.box.width * r.detection.box.height) / (c.width * c.height),
    thumb: crop(c, r.detection.box),
  }));
  cache[key] = out;
  return out;
}

export async function screen(params, nav) {
  let media = [], faces = [], groups = [], picked = new Set(), refs = [], refThumbs = [];
  let level = 1, ageFilter = 'all';
  const body = h('div', { class: 'scroll' });
  const bottom = h('div', { class: 'bottombar', style: { display: 'none' } });
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => nav.back() }, '‹'), h('h2', {}, '🙂 얼굴로 사진 찾기')), body, bottom);

  const cacheP = store.kvGet('faceCache').then(c => c || {});

  async function choose() {
    const files = await pickFiles('image/*,video/*', true);
    if (!files.length) return;
    const status = h('div', { class: 'muted' }, '사진 읽는 중…');
    const bar = h('i');
    body.replaceChildren(h('div', { class: 'card' }, h('span', { class: 'spin' }), ' ', status, h('div', { class: 'progress', style: { width: '100%', marginTop: '10px' } }, bar)));
    try {
      media = (await readFiles(files, (a, b) => { status.textContent = `사진 읽는 중 ${a}/${b}`; bar.style.width = (a / b * 30) + '%'; })).filter(m => !m.error);
      const fa = await loadApi(msg => { status.textContent = msg; });
      const cache = await cacheP;
      faces = [];
      for (let i = 0; i < media.length; i++) {
        status.textContent = `얼굴 찾는 중 ${i + 1}/${media.length}`;
        bar.style.width = (30 + (i + 1) / media.length * 70) + '%';
        const fs = await analyze(fa, media[i], cache);
        fs.forEach((f, n) => faces.push({ ...f, mid: media[i].id, fid: media[i].id + ':' + n }));
        if (i % 20 === 19) await store.kvSet('faceCache', trimCache(cache));
      }
      await store.kvSet('faceCache', trimCache(cache));
      regroup();
    } catch (e) {
      body.replaceChildren(h('div', { class: 'card' }, h('h3', {}, '얼굴 찾기를 하지 못했어요'), h('p', { class: 'muted' }, e.message || String(e)), h('button', { class: 'btn', onclick: () => intro() }, '처음으로')));
    }
  }
  function trimCache(c) {
    const keys = Object.keys(c);
    if (keys.length > 3000) for (const k of keys.slice(0, keys.length - 3000)) delete c[k];
    return c;
  }
  function regroup() {
    groups = group(faces, LEVELS[level].t);
    picked = new Set([...picked].filter(i => i < groups.length));
    render();
  }

  function intro() {
    bottom.style.display = 'none';
    body.replaceChildren(
      h('div', { class: 'card' }, h('h3', {}, '어떻게 찾나요?'),
        h('p', { class: 'muted' }, '사진을 많이(수십~수백 장) 고르면, 폰 안에서 얼굴을 찾아 같은 사람끼리 묶어요. 자주 나온 얼굴부터 보여 줘요. 사진은 인터넷으로 보내지 않아요.'),
        h('p', { class: 'muted' }, '아이폰 웹앱은 사진 보관함 전체를 스스로 훑을 수 없어서, 찾을 범위의 사진을 직접 골라야 해요. (사진 앱에서 "최근 항목"을 열고 여러 장을 손가락으로 쓸어서 고르면 빨라요)')),
      h('button', { class: 'btn primary', style: { width: '100%' }, onclick: choose }, '📷 찾을 사진 고르기'));
  }

  function render() {
    const total = media.length, withFace = new Set(faces.map(f => f.mid)).size;
    const shown = groups.filter(g => g.mids.size >= 2 || groups.length <= 8).filter(g => ageFilter === 'all' || (g.age != null && g.age < (ageFilter === 'baby' ? 4 : 12)));
    const grid = h('div', { class: 'faces' });
    shown.slice(0, 40).forEach(g => {
      const gi = groups.indexOf(g);
      grid.append(h('button', { class: 'face' + (picked.has(gi) ? ' on' : ''), onclick: () => { picked.has(gi) ? picked.delete(gi) : picked.add(gi); render(); } },
        h('img', { src: g.rep.thumb, alt: '' }), `${g.mids.size}장${g.age != null && g.age < 12 ? ' · 아이' : ''}`));
    });
    body.replaceChildren(
      h('div', { class: 'muted', style: { margin: '6px 2px' } }, `사진 ${total}장 중 얼굴 나온 사진 ${withFace}장 · 사람 ${groups.length}명 찾음`),
      h('div', { class: 'card' }, h('h3', {}, '🎯 기준 사진으로 찾기 (더 정확)'),
        h('p', { class: 'muted' }, '찾고 싶은 사람(예: 우리 아기) 얼굴이 잘 나온 사진을 5~10장 고르면, 그 얼굴과 닮은 사진을 골라요.'),
        refThumbs.length ? h('div', { class: 'row' }, refThumbs.map(t => h('img', { src: t, style: { width: '40px', height: '40px', borderRadius: '50%' } })), h('button', { class: 'btn small', onclick: () => { refs = []; refThumbs = []; render(); } }, '지우기')) : null,
        h('button', { class: 'btn small', onclick: pickRefs }, refs.length ? `기준 사진 다시 고르기 (${refs.length}얼굴)` : '기준 사진 고르기 (최대 10장)')),
      h('label', { class: 'muted', style: { display: 'block', margin: '12px 0 6px' } }, '자주 나온 얼굴 (누르면 고르기, 여러 명 가능)'),
      h('div', { class: 'chips', style: { marginBottom: '10px' } },
        [['all', '모두'], ['child', '아이 얼굴만 (나이 짐작)'], ['baby', '아기 얼굴만 (나이 짐작)']].map(([k, l]) => h('button', { class: 'chip' + (ageFilter === k ? ' on' : ''), onclick: () => { ageFilter = k; render(); } }, l))),
      shown.length ? grid : h('p', { class: 'muted' }, ageFilter === 'all' ? '두 번 넘게 나온 얼굴이 없어요.' : '이 나이로 짐작되는 얼굴이 없어요. 나이 짐작은 틀릴 수 있으니 "모두"에서 골라 보세요.'),
      h('label', { class: 'muted', style: { display: 'block', margin: '16px 0 6px' } }, '같은 사람으로 묶는 정도'),
      h('div', { class: 'chips' }, LEVELS.map((l, i) => h('button', { class: 'chip' + (level === i ? ' on' : ''), onclick: () => { level = i; regroup(); } }, l.label))),
      h('div', { style: { height: '14px' } }),
      h('button', { class: 'btn small', onclick: choose }, '다른 사진들로 다시 찾기'),
    );
    updateBottom();
  }

  function result() {
    const ids = new Set();
    for (const gi of picked) groups[gi]?.mids.forEach(m => ids.add(m));
    if (refs.length) matchRefs(faces, refs, LEVELS[level].t).forEach(m => ids.add(m));
    return media.filter(m => ids.has(m.id));
  }
  function updateBottom() {
    const r = result();
    bottom.style.display = r.length ? 'flex' : 'none';
    bottom.replaceChildren(h('b', {}, `${r.length}장`),
      h('button', { class: 'btn', onclick: () => nav.go('collage', { media: result().filter(m => m.kind === 'image').slice(0, 4) }) }, '▦ 콜라주'),
      h('button', { class: 'btn primary grow', onclick: () => nav.go('pick', { media: result(), mode: 'new', title: '찾은 사진 확인' }) }, '🎬 영상 만들기'));
  }

  async function pickRefs() {
    const files = (await pickFiles('image/*', true)).slice(0, 10);
    if (!files.length) return;
    try {
      const fa = await loadApi();
      const ms = (await readFiles(files)).filter(m => !m.error);
      const cache = await cacheP;
      refs = []; refThumbs = [];
      for (const m of ms) {
        const fs = await analyze(fa, m, cache);
        const big = fs.sort((a, b) => b.area - a.area)[0];   // 가장 크게 나온 얼굴
        if (big) { refs.push(big.desc); refThumbs.push(big.thumb); }
      }
      if (!refs.length) toast('기준 사진에서 얼굴을 찾지 못했어요');
      else toast(`기준 얼굴 ${refs.length}개 · ${matchRefs(faces, refs, LEVELS[level].t).size}장 찾음`);
      render();
    } catch (e) { toast('기준 사진을 읽지 못했어요: ' + e.message, 4000); }
  }

  if (params.media?.length) { media = params.media; }
  intro();
  return { el };
}
