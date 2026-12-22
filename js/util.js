// 공통 도구: 화면 만들기·알림·대화상자·시간 글자
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** 요소 만들기: h('div', {class:'a', onclick:f, style:{...}}, 자식...) */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

let toastTimer;
export function toast(msg, ms = 2200) {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

/** 대화상자. buttons: [{label, value, primary}] → 누른 value */
export function dialog(title, body, buttons = [{ label: '확인', value: true, primary: true }]) {
  return new Promise(res => {
    const close = v => { back.remove(); res(v); };
    const back = h('div', { class: 'modal', onclick: e => { if (e.target === back) close(null); } },
      h('div', { class: 'modal-box' },
        title && h('h3', {}, title),
        typeof body === 'string' ? h('p', {}, body) : body,
        h('div', { class: 'modal-btns' }, buttons.map(b => h('button', { class: b.primary ? 'btn primary' : 'btn', onclick: () => close(typeof b.value === 'function' ? b.value() : b.value) }, b.label)))));
    document.body.append(back);
    back.querySelector('input,textarea')?.focus();
  });
}

/** 글자 하나 묻기 */
export async function askText(title, value = '', placeholder = '') {
  const input = h('input', { class: 'field', value, placeholder, maxlength: 60 });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); });
  const box = h('div', {}, input);
  let ok;
  const p = dialog(title, box, [{ label: '취소', value: null }, { label: '확인', value: () => input.value.trim(), primary: true }]);
  ok = document.querySelector('.modal:last-child .btn.primary');
  return p;
}

export function fmtTime(ms) {
  const s = Math.max(0, ms) / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}
export function fmtLen(ms) {
  const s = Math.round(ms / 100) / 10;
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초`;
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
export const DATE_FORMATS = {
  dot: { label: '2026.9.1', f: d => `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}` },
  dot0: { label: '2026.09.01', f: d => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}` },
  long: { label: '2026년 9월 1일', f: d => `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일` },
  short: { label: '9월 1일 (월)', f: d => `${d.getMonth() + 1}월 ${d.getDate()}일 (${DAYS[d.getDay()]})` },
  day: { label: 'Day 1', f: (d, n) => `Day ${n}` },
};
export function fmtDate(ms, fmt = 'dot', dayN = 1) { return (DATE_FORMATS[fmt] || DATE_FORMATS.dot).f(new Date(ms), dayN); }
export function dayKey(ms) { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; }

/** 화면 꺼짐 막기 (영상 만들 때) */
export async function keepAwake() {
  try { return await navigator.wakeLock?.request('screen'); } catch { return null; }
}

/** 길게 누르기 (움직이면 취소). 반환값을 removeEventListener 대신 쓰지 않아도 됨 */
export function onLongPress(el, fn, ms = 480) {
  let t = 0, x = 0, y = 0, fired = false;
  el.addEventListener('pointerdown', e => { fired = false; x = e.clientX; y = e.clientY; clearTimeout(t); t = setTimeout(() => { fired = true; fn(e); }, ms); });
  el.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) clearTimeout(t); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => clearTimeout(t));
  el.addEventListener('click', e => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
  el.addEventListener('contextmenu', e => e.preventDefault());
}

/** 파일 고르기 창 열기 */
export function pickFiles(accept = 'image/*,video/*', multiple = true) {
  return new Promise(res => {
    const i = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    i.addEventListener('change', () => { res([...i.files]); i.remove(); });
    i.addEventListener('cancel', () => { res([]); i.remove(); });
    document.body.append(i);
    i.click();
  });
}

/** 사진 앱에 저장(공유 창) → 안 되면 파일로 받기 */
export async function saveOut(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'share'; } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  return 'download';
}
