// 유니 카메라 (아이폰용 웹앱) — 화면 이동, 홈, 만든 영상, 설정, 사용설명서
import { h, $, toast, dialog, askText, pickFiles, fmtLen, saveOut, onLongPress } from './util.js';
import * as store from './store.js';
import { readFiles, itemThumb } from './media.js';

export const VERSION = 1;               // 고칠 때마다 1씩 올림 → 화면에는 "웹 N버전"
export const VERSION_NAME = `웹 ${VERSION}버전`;

// ── 화면 이동 (뒤로 가기 손짓도 됨)
const stack = [];
let current = null;
const screens = {
  home: () => ({ screen: homeScreen }),
  pick: () => import('./picker.js'),
  edit: () => import('./editor.js'),
  outputs: () => ({ screen: outputsScreen }),
  camera: () => import('./camera.js'),
  faces: () => import('./faces.js'),
  collage: () => import('./collage.js'),
  settings: () => ({ screen: settingsScreen }),
  manual: () => ({ screen: manualScreen }),
};
export const nav = {
  go(name, params = {}) { stack.push({ name, params }); history.pushState({ n: stack.length }, ''); show(); },
  replace(name, params = {}) { stack[stack.length - 1] = { name, params }; show(); },
  back() { if (stack.length > 1) history.back(); },
  home() { const n = stack.length - 1; if (n > 0) history.go(-n); },
};
window.addEventListener('popstate', () => {
  if (stack.length > 1) stack.pop();
  show();
});
async function show() {
  const top = stack[stack.length - 1];
  try { current?.destroy?.(); } catch {}
  document.querySelectorAll('.viewer,.overlay,.modal,.cam').forEach(e => e.remove());
  const mod = await screens[top.name]();
  if (top !== stack[stack.length - 1]) return;
  const app = $('#app');
  app.replaceChildren();
  current = await mod.screen(top.params, nav);
  if (top !== stack[stack.length - 1]) { current?.destroy?.(); return; }
  app.append(current.el);
  current.shown?.();
}

/** 고르기 창 → 읽기 → 고른 것 확인 화면 */
export async function startPick(mode = 'new', extra = {}) {
  const files = await pickFiles();
  if (!files.length) return;
  const media = await withProgress('사진·동영상 읽는 중', (p) => readFiles(files, (a, b) => p(a / b, `${a} / ${b}`)));
  const bad = media.filter(m => m.error);
  if (bad.length) toast(`${bad.length}개는 열 수 없어서 뺐어요`);
  const ok = media.filter(m => !m.error);
  if (ok.length) nav.go('pick', { media: ok, mode, ...extra });
}

/** 진행 표시 겹화면. job(progress) 실행 */
export async function withProgress(title, job) {
  const bar = h('i'), sub = h('div', { class: 'muted' }, '');
  const ov = h('div', { class: 'overlay' }, h('span', { class: 'spin' }), h('b', {}, title), h('div', { class: 'progress' }, bar), sub);
  document.body.append(ov);
  try {
    return await job((f, s) => { bar.style.width = Math.round(f * 100) + '%'; if (s != null) sub.textContent = s; });
  } finally { ov.remove(); }
}

// ── 홈
async function homeScreen() {
  const list = h('div');
  const el = h('div', { class: 'screen' },
    h('div', { class: 'scroll' },
      h('div', { class: 'hero' }, h('img', { src: 'icons/icon-192.png', alt: '' }), h('h1', {}, '유니 카메라'), h('div', { class: 'muted' }, '사진·동영상으로 추억 영상 만들기')),
      h('div', { class: 'tiles' },
        tile('＋', '새 동영상', '사진·동영상을 골라 영상 만들기', () => startPick('new'), true),
        tile('🎞', '만든 영상', '다시 보기·사진 앱에 저장', () => nav.go('outputs')),
        tile('📷', '짧은 영상 찍기', '2·3·5·7초로 찍기', () => nav.go('camera')),
        tile('🙂', '얼굴로 사진 찾기', '아기·가족 얼굴 나온 사진만', () => nav.go('faces')),
        tile('▦', '콜라주', '네 칸 사진 꾸미기', () => nav.go('collage')),
        tile('⚙️', '설정·설명서', '사용법, 홈 화면에 추가', () => nav.go('settings')),
      ),
      h('div', { class: 'dayhead' }, '✂️ 편집 중인 영상'),
      list));
  const projects = await store.listProjects();
  if (!projects.length) list.append(h('p', { class: 'muted' }, '아직 없어요. ＋ 새 동영상을 눌러 시작해 보세요.'));
  for (const p of projects) {
    const img = h('div', { class: 'ph' });
    const len = p.items.reduce((a, i) => a + (i.kind === 'video' ? i.end - i.start : i.show), 0);
    const row = h('button', { class: 'proj', onclick: () => nav.go('edit', { id: p.id }) },
      img, h('div', { class: 'grow' }, h('b', {}, p.name), h('span', { class: 'muted' }, `${p.items.length}개 · 약 ${fmtLen(len)}`)),
      h('span', { class: 'btn small', onclick: e => { e.stopPropagation(); projectMenu(p); } }, '⋯'));
    onLongPress(row, () => projectMenu(p));
    list.append(row);
    if (p.items[0]) itemThumb(p.items[0], 160).then(u => { if (u) img.replaceWith(h('img', { src: u, alt: '' })); });
  }
  store.storageInfo();
  return { el };
}
function tile(ic, title, sub, onclick, big) {
  return h('button', { class: 'tile' + (big ? ' big' : ''), onclick }, h('span', { class: 'ic' }, ic), h('b', {}, title), h('span', {}, sub));
}
async function projectMenu(p) {
  const v = await dialog(p.name, '', [{ label: '이름 바꾸기', value: 'rename' }, { label: '복사', value: 'copy' }, { label: '지우기', value: 'del' }]);
  if (v === 'rename') { const n = await askText('새 이름', p.name); if (n) { p.name = n; await store.saveProject(p); nav.replace('home'); } }
  if (v === 'copy') { const c = structuredClone(p); c.id = Date.now().toString(36); c.name = p.name + ' 복사'; c.created = Date.now(); await store.saveProject(c); nav.replace('home'); }
  if (v === 'del' && await dialog('지울까요?', `"${p.name}" 편집을 지워요. 사진 앱의 원본은 그대로예요.`, [{ label: '취소', value: false }, { label: '지우기', value: true, primary: true }])) {
    await store.deleteProject(p.id); toast('지웠어요'); nav.replace('home');
  }
}

// ── 만든 영상 (폰 안에 보관한 것)
export async function addOutput(blob, name, meta = {}) {
  const id = 'out_' + Date.now().toString(36);
  await store.putBlob(id, blob);
  const list = (await store.kvGet('outputs')) || [];
  list.unshift({ id, name, created: Date.now(), size: blob.size, type: blob.type, ...meta });
  await store.kvSet('outputs', list);
  return id;
}
async function outputsScreen() {
  const body = h('div', { class: 'scroll' });
  const el = h('div', { class: 'screen' }, h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => nav.back() }, '‹'), h('h2', {}, '🎞 만든 영상')), body);
  const render = async () => {
    body.replaceChildren();
    const list = (await store.kvGet('outputs')) || [];
    if (!list.length) body.append(h('p', { class: 'muted' }, '아직 만든 영상이 없어요.'));
    body.append(h('p', { class: 'muted' }, '여기 있는 영상은 이 앱 안에만 있어요. "사진 앱에 저장"을 누르고 "비디오 저장"을 고르면 사진 앱에 들어가요.'));
    for (const o of list) {
      const v = h('video', { controls: true, playsinline: true, preload: 'metadata', style: { width: '100%', maxHeight: '50vh', borderRadius: '10px', background: '#000' } });
      store.blobUrl(o.id).then(u => { v.src = u + '#t=0.1'; }).catch(() => {});
      body.append(h('div', { class: 'card' },
        h('h3', {}, o.name), h('div', { class: 'muted' }, `${new Date(o.created).toLocaleString('ko-KR')} · ${(o.size / 1048576).toFixed(1)}MB`),
        h('div', { style: { margin: '10px 0' } }, v),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary grow', onclick: async () => { const b = await store.getBlob(o.id); const r = await saveOut(b, fileName(o.name, o.type)); if (r === 'download') toast('파일로 받았어요'); } }, '📥 사진 앱에 저장'),
          h('button', { class: 'btn danger', onclick: async () => {
            if (!await dialog('지울까요?', '이 앱 안의 영상을 지워요. 이미 사진 앱에 저장한 것은 그대로예요.', [{ label: '취소', value: false }, { label: '지우기', value: true, primary: true }])) return;
            const l = ((await store.kvGet('outputs')) || []).filter(x => x.id !== o.id);
            await store.kvSet('outputs', l);
            await store.deleteBlob(o.id);
            render();
          } }, '지우기'))));
    }
  };
  render();
  return { el };
}
export const fileName = (name, type) => `${name.replace(/[\\/:*?"<>|#&']/g, ' ').trim() || '유니카메라'}.${(type || '').includes('webm') ? 'webm' : 'mp4'}`;

// ── 설정
async function settingsScreen() {
  const st = await store.storageInfo();
  const used = st ? `${(st.usage / 1048576).toFixed(0)}MB 사용 중` : '';
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => nav.back() }, '‹'), h('h2', {}, '설정')),
    h('div', { class: 'scroll' },
      h('div', { class: 'card', style: { textAlign: 'center' } },
        h('img', { src: 'icons/icon-192.png', style: { width: '64px', borderRadius: '16px' } }),
        h('h2', { style: { margin: '8px 0 2px' } }, '유니 카메라'),
        h('div', { style: { color: 'var(--gold2)', fontWeight: 700 } }, 'made by 현호T'),
        h('p', { class: 'muted' }, '모든 기능 무료, 영상은 내 폰에만 저장, 안심하고 사용하세요.')),
      h('button', { class: 'btn primary', style: { width: '100%' }, onclick: () => nav.go('manual') }, '📖 유니카메라 사용설명서'),
      !standalone && h('div', { class: 'card' }, h('h3', {}, '📲 홈 화면에 추가하기'),
        h('p', { class: 'muted' }, 'Safari 아래쪽 공유 버튼(□↑) → "홈 화면에 추가"를 누르면 앱처럼 쓸 수 있어요. 홈 화면에서 열면 편집 중인 영상이 오래 보관돼요.')),
      h('div', { class: 'card' }, h('h3', {}, '저장 공간'), h('p', { class: 'muted' }, `고른 사진·동영상과 만든 영상은 이 폰 안(앱 저장 공간)에만 있어요. 인터넷으로 보내지 않아요. ${used}`)),
      h('div', { class: 'card' }, h('h3', {}, '정보'),
        h('div', { class: 'row' }, h('span', { class: 'grow' }, '버전'), h('b', {}, VERSION_NAME)),
        h('div', { style: { height: '10px' } }),
        h('button', { class: 'btn', style: { width: '100%' }, onclick: () => dialog('만든이', '사랑하는 딸의 영상 제작을 위해 만듬. 2026. 12.21.\n\n이 어플을 사용하는 그대들에게, 유용하게 사용해주세요 ^^') }, '만든이')),
    ));
  return { el };
}

// ── 사용설명서
const MANUAL = [
  ['📲 처음 한 번: 홈 화면에 추가', ['Safari로 이 주소를 열어요.', '아래쪽 공유 버튼(□↑) → "홈 화면에 추가" → 추가.', '이제 홈 화면의 유니 카메라 아이콘으로 열어요. 인터넷이 없어도 열려요(처음 한 번 열어 둔 뒤).']],
  ['＋ 새 동영상', ['"＋ 새 동영상"을 누르면 사진 보관함이 열려요. 여러 장을 골라 "추가"를 눌러요.', '고른 것이 날짜별로 보여요. 누르면 넣기 ✓ / 다시 누르면 빼기.', '□ 를 누르거나 꾹 누르면 크게 보여요. 동영상은 크게 보기에서 앞뒤를 자르고 가운데를 나눌 수 있어요.', '"편집 시작"을 누르면 편집 화면으로 가요.']],
  ['✂️ 편집', ['위: 미리보기. 누르면 재생/멈춤.', '가운데 줄: 조각(사진·동영상). 누르면 고르기, 꾹 눌러 끌면 순서 바꾸기. 맨 끝 ＋로 더 넣기.', '조각: 사진 길이, 동영상 자르기, 원래 소리 끄기, 앞뒤로 옮기기, 지우기.', '글자: 조각마다 글자 넣기, 영상 처음 3초 제목.', '날짜: 사진마다 찍은 날짜(카톡으로 받은 사진은 받은 날)를 오른쪽 아래에 넣어요.', '음악: 들어 있는 음악이나 내 음악 파일, 소리 크기.', '화면: 세로·가로·정사각, 꽉 채우기/전부 보이기, 장면 바뀜, 사진 천천히 움직이기, 화질.']],
  ['🙈 가리기 (다른 사람 얼굴 모자이크)', ['편집 화면 아래 "가리기"를 눌러요.', '"🔍 얼굴 찾기"를 누르면 모든 사진·동영상의 얼굴을 폰 안에서 찾아요(동영상은 0.25초마다 살펴봐서 시간이 걸려요. 한 번 찾은 것은 기억해요).', '찾은 얼굴 중 남길 얼굴(예: 우리 아이)을 누르면 금색 "✓ 남김"이 되고, 나머지 얼굴은 모두 모자이크로 가려져요. 여러 명 남길 수도 있어요.', '가리는 정도(약하게·보통·강하게)와 모양(모자이크·흐림)을 고를 수 있어요.', '옆모습·아주 작은 얼굴·빠르게 지나가는 얼굴은 못 찾을 수 있어요. 만들기 전에 미리보기로 꼭 확인해요.']],
  ['🎬 만들기와 저장', ['오른쪽 위 "만들기"를 누르면 영상 길이만큼 재생하면서 녹화해요(1분 영상은 약 1분).', '만드는 동안 화면을 끄거나 다른 앱으로 가지 마세요.', '다 되면 "📥 사진 앱에 저장" → "비디오 저장"을 누르면 사진 앱에 들어가요.', '만든 영상은 🎞 만든 영상에도 보관돼요.']],
  ['📷 짧은 영상 찍기', ['2·3·5·7초 중 길이를 고르고 빨간 버튼을 누르면 그만큼 찍고 멈춰요.', '찍은 영상은 아래에 모여요. "영상 만들기"로 바로 편집하거나 사진 앱에 저장해요.']],
  ['🙂 얼굴로 사진 찾기', ['사진을 많이(수십~수백 장) 고르면, 폰 안에서 얼굴을 찾아 같은 사람끼리 묶어요. 인터넷으로 보내지 않아요.', '자주 나온 얼굴부터 보여요. 얼굴을 누르면 그 사람이 나온 사진만 골라져요.', '더 정확하게: "기준 사진"에 그 사람 얼굴이 잘 나온 사진을 5~10장 넣으면 그 얼굴과 닮은 사진을 찾아요.', '"아이 얼굴만"은 나이를 짐작해서 고르는 거라 틀릴 수 있어요. 기준 사진이 더 정확해요.', '처음엔 얼굴 인식 파일(약 13MB)을 한 번 받아요.']],
  ['▦ 콜라주', ['모양 6가지 중 고르고, 칸을 눌러 사진을 넣어요.', '칸 안에서 끌면 위치, 두 손가락으로 벌리면 확대.', '테두리 두께·둥글기·색을 고르고 "저장"을 누르면 사진 앱에 저장할 수 있어요.']],
  ['❓ 안 될 때', ['소리가 안 나면: 아이폰 옆 무음 스위치와 볼륨을 확인해요.', '영상이 멈칫거리면: 화질을 720으로 낮춰 보세요.', '오래 안 쓰면 Safari가 편집 중인 것을 지울 수 있어요. 홈 화면에 추가해서 쓰면 안전해요.', '사진 보관함 전체를 앱이 스스로 훑어볼 수는 없어요(아이폰 웹앱 제한). 그래서 사진은 직접 골라서 넣어요.']],
];
async function manualScreen() {
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => nav.back() }, '‹'), h('h2', {}, '📖 사용설명서')),
    h('div', { class: 'scroll manual' }, MANUAL.map(([t, l]) => [h('h3', {}, t), h('ol', {}, l.map(x => h('li', {}, x)))])));
  return { el };
}

// ── 시작
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
stack.push({ name: 'home', params: {} });
history.replaceState({ n: 1 }, '');
show();
