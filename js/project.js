// 새 프로젝트 기본값
import { uid } from './util.js';
export function defaultSettings() {
  return {
    ratio: '9:16', fit: 'cover', transition: 'fade', motion: true, quality: 1080,
    music: 'sunshine', musicVol: 0.8, videoVol: 1, myMusic: null, myMusicName: '',
    date: { on: true, fmt: 'dot', pos: 'br' }, title: '',
  };
}
export function newProject(name, items) {
  return { id: uid(), name, created: Date.now(), updated: Date.now(), items, settings: defaultSettings() };
}
