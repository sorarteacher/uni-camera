// 재생 엔진: 시계 + 동영상 두 개(번갈아) + 음악. 미리보기와 내보내기가 같이 씀
import { timeline, activeAt, drawFrame, dayNumbers } from './render.js';
import { blobUrl } from './store.js';
import { bigImageSync } from './media.js';

export const MUSIC = [
  { id: 'none', label: '없음' },
  { id: 'sunshine', label: '햇살 가득한 아침', file: 'music/sunshine_morning.m4a' },
  { id: 'wind', label: '바람을 따라', file: 'music/follow_the_wind.m4a' },
  { id: 'upbeat', label: '경쾌함', file: 'music/upbeat.m4a' },
  { id: 'calm', label: '잔잔함', file: 'music/calm.m4a' },
  { id: 'emotional', label: '감성', file: 'music/emotional.m4a' },
  { id: 'exciting', label: '신남', file: 'music/exciting.m4a' },
];

// ── 소리 준비 (아이폰은 손가락으로 누른 순간에만 소리를 켤 수 있음)
let ac = null;
const els = { v: [], music: null };
const nodes = new Map();
let master, speaker;

function silentWav() {
  const n = 800, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
let silent;

function makeEls() {
  if (els.music) return;
  const box = document.createElement('div');
  box.id = 'media-hold';
  box.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;overflow:hidden;z-index:-1';
  for (let i = 0; i < 2; i++) {
    const v = document.createElement('video');
    v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
    v.style.cssText = 'width:2px;height:2px';
    box.append(v);
    els.v.push(v);
  }
  els.music = document.createElement('audio');
  els.music.loop = true; els.music.preload = 'auto';
  box.append(els.music);
  document.body.append(box);
}

/** 버튼을 누른 그 순간에 불러야 함 (아이폰 소리 잠금 풀기) */
export function unlockAudio() {
  makeEls();
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ac = new AC();
    master = ac.createGain();
    speaker = ac.createGain();
    master.connect(speaker).connect(ac.destination);
    for (const el of [...els.v, els.music]) {
      const g = ac.createGain();
      ac.createMediaElementSource(el).connect(g).connect(master);
      nodes.set(el, g);
    }
  }
  if (ac.state !== 'running') ac.resume();
  silent ||= silentWav();
  for (const el of [...els.v, els.music]) {
    if (el.dataset.unlocked) continue;
    el.dataset.unlocked = '1';
    // 이미 동영상·음악이 들어 있으면 그대로 두고, 비어 있으면 조용한 소리로 한 번 재생
    const empty = !el.getAttribute('src');
    if (empty) { el.dataset.key = ''; el.src = silent; }
    const p = el.play();
    p?.then(() => { if (el.src === silent || (!empty && !el.dataset.wanted)) el.pause(); }).catch(() => {});
  }
}
export const audioCtx = () => ac;
export const masterNode = () => master;
export const setSpeaker = on => { if (speaker) speaker.gain.value = on ? 1 : 0; };

function setGain(el, v) { const g = nodes.get(el); if (g) g.gain.setTargetAtTime(v, ac.currentTime, 0.03); }

/** 재생기 */
export class Player {
  constructor(canvas, project, opt = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.p = project;
    this.opt = opt;          // { maxSide, onTime(t), onEnd(), onHold(bool) }
    this.t = 0;
    this.playing = false;
    makeEls();
    this.refresh();
  }
  refresh() {
    this.tl = timeline(this.p);
    this.dayOf = dayNumbers(this.p.items);
    this.t = Math.min(this.t, Math.max(0, this.tl.total - 1));
  }
  get total() { return this.tl.total; }

  // 동영상 조각이 쓸 동영상 칸 (번갈아)
  slot(seg) { return els.v[seg.i % 2]; }

  async loadInto(v, seg, at) {
    const key = seg.it.id + ':' + seg.i;
    if (v.dataset.key !== key) {
      v.dataset.key = key;
      v.dataset.ready = '';
      const url = await blobUrl(seg.it.blob);
      if (v.dataset.key !== key) return;
      v.src = url;
      v.dataset.seekTo = at;
      v.onloadedmetadata = () => { if (v.dataset.key === key) { v.currentTime = +v.dataset.seekTo / 1000; } };
      v.onseeked = () => { if (v.dataset.key === key) v.dataset.ready = '1'; };
    }
  }

  // 지금 필요한 동영상·사진 준비. 다 준비됐으면 true
  prepare(t, forPlay, need = 2) {
    const act = activeAt(this.tl, t);
    let ok = true;
    const used = new Set();
    for (const s of act) {
      if (s.it.kind !== 'video') { if (!bigImageSync(s.it.blob, this.opt.maxSide || 1920)) ok = false; continue; }
      const v = this.slot(s);
      used.add(v);
      let want = s.it.start + (t - s.t0);
      this.loadInto(v, s, want);
      if (!v.dataset.ready || v.readyState < 2) { ok = false; continue; }
      // 실제 파일이 적힌 길이보다 짧을 때: 마지막 장면에 머무름
      if (isFinite(v.duration) && v.duration > 0) want = Math.min(want, v.duration * 1000 - 40);
      if (v.ended || (forPlay && isFinite(v.duration) && v.currentTime >= v.duration - 0.06)) { used.add(v); continue; }
      const drift = Math.abs(v.currentTime * 1000 - want);
      if (!forPlay || v.paused) {
        if (drift > 60 && !v.seeking) v.currentTime = want / 1000;
        if (!v.paused) v.pause();
        if (v.seeking || v.readyState < need) ok = false;
      } else if (drift > 350 && !v.seeking) { v.currentTime = want / 1000; ok = false; }
      v.dataset.wanted = forPlay ? '1' : '';
      if (forPlay && v.paused && !v.seeking) v.play().catch(() => {});
      if (forPlay && v.seeking) ok = false;
    }
    // 다음 조각 미리 준비
    const nexts = this.tl.segs.filter(s => s.t0 > t && s.t0 - t < 2500);
    for (const s of nexts) {
      if (s.it.kind === 'image') bigImageSync(s.it.blob, this.opt.maxSide || 1920);
      else { const v = this.slot(s); if (!used.has(v)) { this.loadInto(v, s, s.it.start); if (!v.paused) v.pause(); } }
    }
    for (const v of els.v) if (!used.has(v) && !v.paused && !nexts.some(s => s.it.kind === 'video' && this.slot(s) === v)) v.pause();
    // 소리 크기
    if (ac) {
      const st = this.p.settings;
      for (const v of els.v) {
        const s = act.find(a => a.it.kind === 'video' && this.slot(a) === v);
        let g = 0;
        if (s && !s.it.mute) {
          const local = t - s.t0;
          g = st.videoVol;
          if (s.inOv && local < s.inOv) g *= local / s.inOv;
          if (s.ov && local > s.len - s.ov) g *= Math.max(0, (s.len - local) / s.ov);
        }
        setGain(v, forPlay ? g : 0);
      }
    }
    return ok;
  }

  draw(t = this.t) {
    const get = s => s.it.kind === 'video' ? (() => { const v = this.slot(s); return v.dataset.key === s.it.id + ':' + s.i && v.dataset.ready && v.readyState >= 2 ? v : null; })()
      : bigImageSync(s.it.blob, this.opt.maxSide || 1920);
    return drawFrame(this.ctx, this.cv.width, this.cv.height, this.p, this.tl, t, get, this.dayOf, this.opt.blur || null);
  }

  /** 멈춘 상태에서 t로 옮겨 그리기 */
  async seek(t) {
    this.t = Math.max(0, Math.min(t, Math.max(0, this.total - 1)));
    const my = this.seekId = (this.seekId || 0) + 1;
    for (let n = 0; n < 120; n++) {
      if (my !== this.seekId || this.playing) return;
      const ready = this.prepare(this.t, false);
      if (ready && this.draw()) return;
      await new Promise(r => setTimeout(r, 50));
    }
  }

  async musicStart(t) {
    const st = this.p.settings, m = els.music;
    if (!m) return;
    let src = null;
    if (st.music === 'mine' && st.myMusic) src = await blobUrl(st.myMusic);
    else src = MUSIC.find(x => x.id === st.music)?.file || null;
    if (!src) { m.pause(); setGain(m, 0); return; }
    const abs = new URL(src, location.href).href;
    if (m.src !== abs) { m.src = abs; await new Promise(r => { m.oncanplay = r; m.onerror = r; setTimeout(r, 8000); }); }
    const d = isFinite(m.duration) && m.duration > 0 ? m.duration : 0;
    m.currentTime = d ? ((st.musicStart || 0) + t / 1000) % d : 0;
    m.play().catch(() => {});
  }
  musicGain(t) {
    const m = els.music;
    if (!m || !ac) return;
    const st = this.p.settings;
    let g = st.music === 'none' ? 0 : st.musicVol;
    const end = this.total - t;
    if (t < 600) g *= t / 600;
    if (end < 2000) g *= Math.max(0, end / 2000);
    setGain(m, g);
  }

  async play() {
    if (this.playing || !this.total) return;
    if (this.t >= this.total - 50) this.t = 0;
    this.playing = true;
    this.seekId = (this.seekId || 0) + 1;
    let holding = true, last = performance.now();
    this.opt.onHold?.(true);
    const step = () => {
      if (!this.playing) return;
      const now = performance.now();
      if (holding) {
        if (this.prepare(this.t, false, 3) && this.draw()) {
          holding = false;
          this.prepare(this.t, true);
          if (this.p.settings.music !== 'none') this.musicStart(this.t);
          last = now;
          this.opt.onHold?.(false);
        }
      } else {
        this.t += Math.min(100, now - last);
        last = now;
        if (this.t >= this.total) { this.t = this.total; this.stop(); this.opt.onTime?.(this.t); this.opt.onEnd?.(); return; }
        if (this.prepare(this.t, true) && this.draw()) {
          this.musicGain(this.t);
          this.opt.onTime?.(this.t);
        } else {
          holding = true;
          this.opt.onHold?.(true);
          for (const v of els.v) if (!v.paused) v.pause();
          els.music?.pause();
        }
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  stop() {
    this.playing = false;
    this.seekId = (this.seekId || 0) + 1;
    cancelAnimationFrame(this.raf);
    for (const v of els.v) v.pause();
    els.music?.pause();
    if (ac) { for (const el of [...els.v, els.music]) setGain(el, 0); }
  }

  destroy() { this.stop(); this.seekId++; }
}
