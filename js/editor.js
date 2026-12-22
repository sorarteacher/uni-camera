// 편집 화면: 미리보기 + 조각 줄 + 도구(조각·글자·날짜·음악·화면) + 만들기
import { h, toast, dialog, askText, pickFiles, fmtTime, fmtLen, fmtDate, DATE_FORMATS, keepAwake, saveOut, uid } from './util.js';
import * as store from './store.js';
import { itemThumb, bigImage } from './media.js';
import { Player, MUSIC, unlockAudio } from './player.js';
import { timeline, sizeFor, RATIOS, itemLen } from './render.js';
import { exportVideo, canExport } from './export.js';
import { openViewer } from './viewer.js';
import { defaultSettings } from './project.js';
import { startPick, addOutput, fileName } from './app.js';
import * as Blur from './blur.js';
import { dist } from './facegroups.js';

const TABS = [['item', '조각'], ['text', '글자'], ['date', '날짜'], ['music', '음악'], ['blur', '가리기'], ['screen', '화면']];

export async function screen(params, nav) {
  const p = await store.getProject(params.id);
  if (!p) { toast('편집을 찾을 수 없어요'); nav.back(); return { el: h('div') }; }
  p.settings = { ...defaultSettings(), ...p.settings, date: { ...defaultSettings().date, ...(p.settings?.date || {}) } };
  p.settings.blur ||= { on: false, keep: [], keepC: [], strength: 'normal', style: 'mosaic' };
  let people = null;        // 가리기: 사람별 묶음
  let sel = 0, tab = 'item';

  // ── 저장 (잠깐 쉬었다가)
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.saveProject(p).catch(e => toast('저장 실패: ' + e.message)), 400); };

  // ── 미리보기
  const cv = h('canvas');
  const wrap = h('div', { class: 'preview' }, cv, h('div', { class: 'wait' }, h('span', { class: 'spin' })));
  const ppBtn = h('button', { class: 'pp', onclick: () => toggle() }, '▶');
  const time = h('span', { class: 'time' }, '');
  const scrub = h('input', { type: 'range', min: 0, max: 1000, value: 0, class: 'grow' });
  const sizeCanvas = () => { const { W, H } = sizeFor(p.settings.ratio, 480); cv.width = W; cv.height = H; };
  sizeCanvas();
  const player = new Player(cv, p, {
    maxSide: 1280,
    onTime: t => showTime(t),
    onEnd: () => { ppBtn.textContent = '▶'; },
    onHold: hld => wrap.classList.toggle('hold', hld),
  });
  function showTime(t) {
    time.textContent = `${fmtTime(t)} / ${fmtTime(player.total)}`;
    if (!scrubbing) scrub.value = player.total ? Math.round(t / player.total * 1000) : 0;
    // 지금 나오는 조각 표시
    const seg = player.tl.segs.findLast?.(s => t >= s.t0) || player.tl.segs.filter(s => t >= s.t0).pop();
    if (seg && seg.i !== sel && player.playing) { sel = seg.i; markSel(true); }
  }
  let scrubbing = false;
  scrub.addEventListener('input', () => { scrubbing = true; if (player.playing) { player.stop(); ppBtn.textContent = '▶'; } const t = scrub.value / 1000 * player.total; player.seek(t); showTime(t); });
  scrub.addEventListener('change', () => { scrubbing = false; });
  cv.addEventListener('click', () => toggle());
  function toggle() {
    unlockAudio();
    if (player.playing) { player.stop(); ppBtn.textContent = '▶'; player.seek(player.t); }
    else if (p.items.length) { ppBtn.textContent = '❚❚'; player.play(); }
  }
  function changed(structure = true) {
    save();
    const wasPlaying = player.playing;
    if (wasPlaying) { player.stop(); ppBtn.textContent = '▶'; }
    player.refresh();
    if (structure) renderStrip();
    player.seek(player.t);
    showTime(player.t);
  }
  function goItem(i) {
    sel = i;
    const s = player.tl.segs[i];
    if (s) { if (player.playing) { player.stop(); ppBtn.textContent = '▶'; } player.seek(s.t0 + Math.min(200, s.len / 3)); showTime(s.t0); }
    markSel(); renderPanel();
  }

  // ── 조각 줄
  const strip = h('div', { class: 'strip' });
  function renderStrip() {
    strip.replaceChildren();
    p.items.forEach((it, i) => {
      const img = h('img', { alt: '' });
      itemThumb(it, 140).then(u => { if (u) img.src = u; });
      const el = h('div', { class: 'it' + (i === sel ? ' sel' : ''), 'data-i': i }, img, h('span', {}, (itemLen(it) / 1000).toFixed(1) + '초'), it.kind === 'video' && h('i', {}, it.mute ? '🔇' : '▶'));
      el.addEventListener('click', () => { if (!dragging) goItem(i); });
      dragable(el, i, img);
      strip.append(el);
    });
    strip.append(h('button', { class: 'add', onclick: addMore }, '＋'));
  }
  function markSel(scroll) {
    strip.querySelectorAll('.it').forEach((e, i) => e.classList.toggle('sel', i === sel));
    if (scroll) strip.children[sel]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }
  // 꾹 눌러 끌어서 순서 바꾸기
  let dragging = null;
  strip.addEventListener('touchmove', e => { if (dragging) e.preventDefault(); }, { passive: false });
  function dragable(el, i, img) {
    let timer = 0, sx = 0, sy = 0;
    el.addEventListener('pointerdown', e => {
      sx = e.clientX; sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        dragging = { from: i, to: i, ghost: h('div', { class: 'ghost' }, h('img', { src: img.src })) };
        try { el.setPointerCapture(e.pointerId); } catch {}
        document.body.append(dragging.ghost);
        moveGhost(sx, sy);
        el.classList.add('drag');
        navigator.vibrate?.(15);
      }, 380);
    });
    el.addEventListener('pointermove', e => {
      if (!dragging) { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) clearTimeout(timer); return; }
      moveGhost(e.clientX, e.clientY);
      const kids = [...strip.querySelectorAll('.it')];
      let to = kids.length - 1;
      for (let k = 0; k < kids.length; k++) { const r = kids[k].getBoundingClientRect(); if (e.clientX < r.left + r.width / 2) { to = k; break; } }
      dragging.to = to;
      kids.forEach((k, n) => { k.style.transform = ''; });
      const r = strip.getBoundingClientRect();
      if (e.clientX < r.left + 40) strip.scrollLeft -= 12; else if (e.clientX > r.right - 40) strip.scrollLeft += 12;
    });
    const end = () => {
      clearTimeout(timer);
      if (!dragging) return;
      const { from, to, ghost } = dragging;
      ghost.remove();
      setTimeout(() => { dragging = null; }, 50);
      el.classList.remove('drag');
      if (from !== to) {
        const [it] = p.items.splice(from, 1);
        const at = to > from ? to : to;
        p.items.splice(Math.min(at, p.items.length), 0, it);
        sel = p.items.indexOf(it);
        changed();
        renderPanel();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  function moveGhost(x, y) { if (dragging) { dragging.ghost.style.left = x + 'px'; dragging.ghost.style.top = y + 'px'; } }

  async function addMore() {
    if (player.playing) toggle();
    await startPick('add', { projectId: p.id, at: p.items.length });
  }

  // ── 도구 판
  const tabs = h('div', { class: 'tabs' });
  const panel = h('div', { class: 'panel' });
  function renderTabs() {
    tabs.replaceChildren(...TABS.map(([k, l]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; renderTabs(); renderPanel(); } }, l)));
  }
  const chips = (opts, cur, onPick) => h('div', { class: 'chips' }, opts.map(([v, l]) => h('button', { class: 'chip' + (v === cur ? ' on' : ''), onclick: () => { onPick(v); renderPanel(); } }, l)));
  const label = t => h('label', {}, t);
  const check = (txt, val, on) => h('label', { class: 'row', style: { color: 'var(--tx)' } }, h('input', { type: 'checkbox', checked: !!val, onchange: e => on(e.target.checked) }), txt);

  function renderPanel() {
    panel.replaceChildren(...(PANELS[tab]() || []).filter(Boolean));
  }
  const PANELS = {
    item() {
      const it = p.items[sel];
      if (!it) return [h('p', { class: 'muted' }, '조각이 없어요. ＋를 눌러 사진·동영상을 넣어 주세요.')];
      const out = [h('div', { class: 'muted', style: { marginTop: '6px' } }, `${sel + 1}번째 · ${it.kind === 'video' ? '동영상' : '사진'} · ${fmtDate(it.date, 'long')}`)];
      if (it.kind === 'image') {
        const val = h('b', {}, (it.show / 1000).toFixed(1) + '초');
        out.push(label('이 사진 보여 줄 시간'), h('div', { class: 'row' },
          h('input', { type: 'range', min: 500, max: 10000, step: 250, value: it.show, class: 'grow', oninput: e => { it.show = +e.target.value; val.textContent = (it.show / 1000).toFixed(1) + '초'; }, onchange: () => changed() }), val),
          h('button', { class: 'btn small', onclick: () => { p.items.forEach(x => { if (x.kind === 'image') x.show = it.show; }); changed(); toast('모든 사진을 ' + (it.show / 1000).toFixed(1) + '초로 맞췄어요'); } }, '모든 사진을 이 시간으로'));
      } else {
        out.push(label(`남긴 길이 ${fmtLen(it.end - it.start)} (원본 ${fmtLen(it.src)})`),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => trimItem(sel) }, '✂ 자르기·나누기'),
            check('원래 소리 끄기', it.mute, v => { it.mute = v; changed(); })));
      }
      out.push(label('순서·정리'), h('div', { class: 'row' },
        h('button', { class: 'btn small', disabled: sel === 0, onclick: () => move(-1) }, '◀ 앞으로'),
        h('button', { class: 'btn small', disabled: sel >= p.items.length - 1, onclick: () => move(1) }, '뒤로 ▶'),
        h('button', { class: 'btn small', onclick: () => { p.items.splice(sel + 1, 0, { ...structuredClone(it), id: uid() }); sel++; changed(); renderPanel(); } }, '복제'),
        h('button', { class: 'btn small danger', onclick: () => { p.items.splice(sel, 1); sel = Math.max(0, Math.min(sel, p.items.length - 1)); changed(); renderPanel(); } }, '🗑 빼기')));
      const d = new Date(it.date);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      out.push(label('날짜 고치기 (날짜 글자에 쓰임)'), h('input', { type: 'date', class: 'field', value: iso, onchange: e => { const [y, m, dd] = e.target.value.split('-').map(Number); if (y) { const n = new Date(it.date); n.setFullYear(y, m - 1, dd); it.date = n.getTime(); changed(false); renderPanel(); } } }));
      out.push(label('전체'), h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => { const cur = p.items[sel]; p.items.sort((a, b) => a.date - b.date); sel = p.items.indexOf(cur); changed(); toast('날짜순으로 정렬했어요'); } }, '날짜순 정렬'),
        h('button', { class: 'btn small', onclick: addMore }, '＋ 더 넣기')));
      return out;
    },
    text() {
      const it = p.items[sel];
      const out = [];
      if (it) {
        out.push(label(`${sel + 1}번째 조각에 넣을 글자`),
          h('textarea', { class: 'field', rows: 2, placeholder: '예) 첫 걸음마!', value: it.text || '', oninput: e => { it.text = e.target.value; changed(false); } }),
          label('위치'), chips([['top', '위'], ['middle', '가운데'], ['bottom', '아래']], it.textPos || 'bottom', v => { it.textPos = v; changed(false); }),
          label('크기'), chips([[0.75, '작게'], [1, '보통'], [1.35, '크게']], it.textSize || 1, v => { it.textSize = v; changed(false); }));
      }
      out.push(label('영상 제목 (처음 3초 가운데에 나와요)'),
        h('input', { class: 'field', placeholder: '예) 다은이의 2026년', value: p.settings.title || '', oninput: e => { p.settings.title = e.target.value; changed(false); } }));
      return out;
    },
    date() {
      const st = p.settings.date;
      const sample = p.items[sel]?.date || Date.now();
      return [
        h('div', { class: 'card' }, check('사진마다 날짜 넣기', st.on, v => { st.on = v; changed(false); renderPanel(); }),
          h('p', { class: 'muted' }, '찍은 날짜를 써요. 카카오톡으로 받은 사진·동영상은 파일 이름의 받은 날짜를 써요. 날짜가 틀리면 "조각"에서 고칠 수 있어요.')),
        label('모양'), chips(Object.entries(DATE_FORMATS).map(([k, v]) => [k, k === 'day' ? 'Day 1, 2…' : v.f(new Date(sample), 1)]), st.fmt, v => { st.fmt = v; st.on = true; changed(false); }),
        label('자리'), chips([['br', '오른쪽 아래'], ['bl', '왼쪽 아래'], ['tr', '오른쪽 위'], ['tl', '왼쪽 위']], st.pos, v => { st.pos = v; st.on = true; changed(false); }),
      ];
    },
    music() {
      const st = p.settings;
      const pick = id => { st.music = id; changed(false); renderPanel(); };
      const list = MUSIC.map(m => h('button', { class: 'music' + (st.music === m.id ? ' on' : ''), onclick: () => pick(m.id) }, h('span', {}, m.id === 'none' ? '🔇' : '🎵'), h('b', { class: 'grow' }, m.label), st.music === m.id && h('span', {}, '✓')));
      if (st.myMusic) list.push(h('button', { class: 'music' + (st.music === 'mine' ? ' on' : ''), onclick: () => pick('mine') }, h('span', {}, '🎧'), h('b', { class: 'grow' }, st.myMusicName || '내 음악'), st.music === 'mine' && h('span', {}, '✓')));
      const vol = (txt, key) => { const v = h('b', {}, Math.round(st[key] * 100) + '%'); return [label(txt), h('div', { class: 'row' }, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: st[key], class: 'grow', oninput: e => { st[key] = +e.target.value; v.textContent = Math.round(st[key] * 100) + '%'; save(); } }), v)]; };
      return [...list,
        h('button', { class: 'btn small', style: { marginTop: '6px' }, onclick: async () => {
          const [f] = await pickFiles('audio/*,.mp3,.m4a,.aac,.wav', false);
          if (!f) return;
          const id = 'music_' + uid();
          await store.putBlob(id, f);
          st.myMusic = id; st.myMusicName = f.name.replace(/\.[^.]+$/, ''); st.music = 'mine';
          changed(false); renderPanel();
        } }, '📂 내 음악 파일 고르기 (파일 앱)'),
        h('p', { class: 'muted' }, '음악은 영상 길이에 맞춰 반복되고 끝에서 작아져요. 재생 버튼으로 미리 들어 보세요.'),
        ...vol('음악 소리', 'musicVol'), ...vol('동영상 원래 소리', 'videoVol')];
    },
    screen() {
      const st = p.settings;
      return [
        label('화면 비율'), chips(Object.entries(RATIOS).map(([k, v]) => [k, v.label]), st.ratio, v => { st.ratio = v; sizeCanvas(); changed(false); }),
        label('사진 놓는 법'), chips([['cover', '꽉 채우기 (가장자리 잘림)'], ['contain', '전부 보이기 (흐린 배경)']], st.fit, v => { st.fit = v; changed(false); }),
        label('장면 바뀜'), chips([['fade', '부드럽게'], ['cut', '바로']], st.transition, v => { st.transition = v; changed(); }),
        label('사진 움직임'), chips([[true, '천천히 확대·이동'], [false, '멈춤']], st.motion, v => { st.motion = v; changed(false); }),
        label('만들 화질'), chips([[1080, '1080 (선명)'], [720, '720 (빠르고 가벼움)']], st.quality, v => { st.quality = v; save(); }),
      ];
    },
  };
  PANELS.blur = () => {
    const st = p.settings.blur;
    const status = h('div', { class: 'muted' }, '');
    Blur.countMissing(p.items).then(m => {
      status.textContent = m.frames ? `얼굴을 아직 안 찾은 조각 ${m.parts}개` : '모든 조각의 얼굴을 찾아 두었어요';
      if (!m.frames && !people) Blur.people(p.items).then(g => { people = g; if (tab === 'blur') renderPanel(); });
    });
    const out = [
      h('div', { class: 'card' }, h('h3', {}, '🙈 고른 사람만 남기고 다른 얼굴 가리기'),
        h('p', { class: 'muted', style: { margin: '0 0 8px' } }, '사진·동영상 속 얼굴을 폰 안에서 찾아요. 남길 얼굴(예: 우리 아이)을 누르면 나머지 얼굴은 모두 모자이크로 가려요.'),
        status,
        h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: findFaces }, '🔍 얼굴 찾기')),
    ];
    if (people) {
      const isKeep = g => st.keepC.some(c => dist(c, g.c) < 0.3);
      const grid = h('div', { class: 'faces' });
      people.slice(0, 24).forEach(g => {
        const img = h('img', { alt: '' });
        if (g.thumb) img.src = g.thumb; else Blur.faceThumb(g.rep).then(u => { g.thumb = u; img.src = u; }).catch(() => {});
        grid.append(h('button', { class: 'face' + (isKeep(g) ? ' on' : ''), onclick: () => {
          const i = st.keepC.findIndex(c => dist(c, g.c) < 0.3);
          if (i >= 0) { st.keepC.splice(i, 1); st.keep.splice(i, 1); } else { st.keepC.push(g.c); st.keep.push(g.descs); }
          st.on = true;
          blurChanged();
        } }, img, isKeep(g) ? '✓ 남김' : '가림'));
      });
      out.push(h('label', {}, `찾은 얼굴 ${people.length}명 — 남길 얼굴을 누르세요 (금색 = 남김)`), grid,
        h('div', { style: { height: '8px' } }),
        check('남길 얼굴 빼고 모두 가리기', st.on, v => { st.on = v; blurChanged(); }),
        h('label', {}, '가리는 정도'), chips(Object.entries(Blur.STRENGTH).map(([k, v]) => [k, v.label]), st.strength, v => { st.strength = v; blurChanged(); }),
        h('label', {}, '모양'), chips([['mosaic', '모자이크'], ['blur', '흐림']], st.style, v => { st.style = v; blurChanged(); }),
        h('p', { class: 'muted' }, '⚠️ 옆모습·아주 작은 얼굴·빠르게 지나가는 얼굴은 못 찾을 수 있어요. 만들기 전에 미리보기로 꼭 확인해 주세요.'));
    }
    return out;
  };
  async function blurChanged() {
    player.opt.blur = await Blur.buildIndex(p);
    changed(false);
    renderPanel();
  }
  async function findFaces() {
    if (player.playing) toggle();
    const bar = h('i'), msg = h('div', { class: 'muted' }, '준비 중…');
    const ctrl = new AbortController();
    const ov = h('div', { class: 'overlay' }, h('span', { class: 'spin' }), h('b', {}, '🔍 얼굴 찾는 중'), h('div', { class: 'progress' }, bar), msg,
      h('p', { class: 'muted', style: { textAlign: 'center', margin: 0 } }, '동영상은 0.25초마다 살펴봐서 시간이 걸려요. 한 번 찾은 것은 기억해 둬요.'),
      h('button', { class: 'btn', onclick: () => ctrl.abort() }, '그만두기'));
    document.body.append(ov);
    const lock = await keepAwake();
    try {
      await Blur.analyze(p.items, (f, m) => { bar.style.width = Math.round(f * 100) + '%'; if (m) msg.textContent = m; }, ctrl.signal);
      people = await Blur.people(p.items);
      if (!people.length) toast('얼굴을 찾지 못했어요');
      player.opt.blur = await Blur.buildIndex(p);
      changed(false);
    } catch (e) {
      dialog('얼굴을 찾지 못했어요', e.message || String(e));
    } finally { ov.remove(); lock?.release?.(); renderPanel(); }
  }
  function move(d) {
    const j = sel + d;
    if (j < 0 || j >= p.items.length) return;
    [p.items[sel], p.items[j]] = [p.items[j], p.items[sel]];
    sel = j; changed(); renderPanel(); markSel(true);
  }
  async function trimItem(i) {
    const it = p.items[i];
    if (player.playing) toggle();
    const url = await store.blobUrl(it.blob);
    const m = { url, kind: 'video', dur: it.src, date: it.date, cuts: [{ s: it.start, e: it.end }] };
    openViewer([m], 0, {
      trim: true, onClose: () => {
        const parts = m.cuts.map((c, n) => ({ ...it, id: n ? uid() : it.id, start: Math.round(c.s), end: Math.round(c.e) }));
        p.items.splice(i, 1, ...parts);
        changed(); renderPanel();
        if (parts.length > 1) toast(`${parts.length}조각으로 나눴어요`);
      },
    });
  }

  // ── 만들기
  async function make() {
    unlockAudio();                  // 누른 순간에 소리 잠금 풀기 (아이폰)
    if (!p.items.length) return toast('조각이 없어요');
    if (!canExport()) return dialog('만들 수 없어요', '이 브라우저는 영상 녹화를 지원하지 않아요. 아이폰 iOS 15 이상 Safari에서 해 주세요.');
    player.stop(); ppBtn.textContent = '▶';
    if (p.settings.blur.on) {
      const m = await Blur.countMissing(p.items);
      if (m.frames && !await dialog('얼굴을 안 찾은 조각이 있어요', `조각 ${m.parts}개는 아직 얼굴을 찾지 않아서 가려지지 않아요. "가리기"에서 🔍 얼굴 찾기를 먼저 하는 게 좋아요.`, [{ label: '먼저 찾기', value: false, primary: true }, { label: '그냥 만들기', value: true }])) { tab = 'blur'; renderTabs(); renderPanel(); return; }
      player.opt.blur = await Blur.buildIndex(p);
    }
    await store.saveProject(p);
    const ec = h('canvas');
    const bar = h('i'), pct = h('div', { class: 'muted' }, '준비 중…');
    const ctrl = new AbortController();
    const ov = h('div', { class: 'overlay' }, h('b', {}, '🎬 영상 만드는 중'), ec, h('div', { class: 'progress' }, bar), pct,
      h('p', { class: 'muted', style: { textAlign: 'center', margin: 0 } }, '영상 길이만큼 걸려요. 화면을 끄거나 다른 앱으로 가지 마세요.'),
      h('button', { class: 'btn', onclick: () => ctrl.abort() }, '그만두기'));
    document.body.append(ov);
    const lock = await keepAwake();
    try {
      const r = await exportVideo(p, { short: p.settings.quality, canvas: ec, signal: ctrl.signal, blur: p.settings.blur.on ? player.opt.blur : null,
        onProgress: f => { bar.style.width = Math.round(f * 100) + '%'; pct.textContent = `${Math.round(f * 100)}% · ${fmtTime(f * player.total)} / ${fmtTime(player.total)}`; } });
      if (!r) { ov.remove(); toast('그만뒀어요'); return; }
      if (!r.blob.size) throw new Error('녹화된 내용이 없어요');
      await addOutput(r.blob, p.name, { type: r.type, w: r.W, h: r.H });
      const url = URL.createObjectURL(r.blob);
      ov.replaceChildren(h('b', {}, '✅ 다 만들었어요'),
        h('video', { src: url, controls: true, playsinline: true, autoplay: true }),
        h('div', { class: 'muted' }, `${(r.blob.size / 1048576).toFixed(1)}MB · ${r.type.includes('mp4') ? 'MP4' : 'WebM'}`),
        h('button', { class: 'btn primary', style: { width: '80vw', maxWidth: '420px' }, onclick: async () => { const s = await saveOut(r.blob, fileName(p.name, r.type)); if (s === 'share') toast('저장했어요'); else if (s === 'download') toast('파일로 받았어요'); } }, '📥 사진 앱에 저장'),
        h('p', { class: 'muted', style: { margin: 0 } }, '공유 창에서 "비디오 저장"을 누르세요. 🎞 만든 영상에도 보관돼요.'),
        h('button', { class: 'btn', onclick: () => { ov.remove(); URL.revokeObjectURL(url); player.seek(0); } }, '닫기'));
    } catch (e) {
      ov.remove();
      dialog('만들지 못했어요', e.message || String(e));
    } finally { lock?.release?.(); }
  }

  const title = h('h2', { onclick: async () => { const n = await askText('영상 이름', p.name); if (n) { p.name = n; title.textContent = n; save(); } } }, p.name);
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => nav.back() }, '‹'), title,
      h('button', { class: 'btn primary small', onclick: make }, '🎬 만들기')),
    wrap, h('div', { class: 'playrow' }, ppBtn, scrub, time), strip, tabs, panel);
  renderStrip(); renderTabs(); renderPanel();
  if (p.settings.blur.on) Blur.buildIndex(p).then(b => { player.opt.blur = b; player.seek(player.t); });
  player.seek(0).then(() => showTime(0));
  // 첫 사진들 미리 읽기
  p.items.slice(0, 4).forEach(it => it.kind === 'image' && bigImage(it.blob, 1280).catch(() => {}));
  return {
    el,
    destroy() { player.destroy(); clearTimeout(saveT); store.saveProject(p); },
  };
}
