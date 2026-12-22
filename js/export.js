// 영상 파일로 만들기: 화면을 실제 시간대로 재생하면서 녹화 (아이폰 Safari는 mp4로 나옴)
import { Player, unlockAudio, audioCtx, masterNode, setSpeaker } from './player.js';
import { sizeFor } from './render.js';

const TYPES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.4d002a,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];
export function bestType() {
  if (!window.MediaRecorder) return null;
  return TYPES.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || '';
}
export const canExport = () => !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);

/**
 * 만들기. 꼭 버튼을 누른 순간에 부를 것 (소리 잠금 풀기).
 * opt: { short: 1080|720, fps, canvas(보여줄 캔버스), onProgress(0~1), signal }
 * → { blob, type, ms }
 */
export async function exportVideo(project, opt = {}) {
  unlockAudio();
  if (!canExport()) throw new Error('이 브라우저는 영상 만들기를 지원하지 않아요. iOS 15 이상 Safari에서 해 주세요.');
  const { W, H } = sizeFor(project.settings.ratio, opt.short || 1080);
  const cv = opt.canvas || document.createElement('canvas');
  cv.width = W; cv.height = H;
  const fps = opt.fps || 30;
  const type = bestType();
  const ac = audioCtx();
  const dest = ac.createMediaStreamDestination();
  masterNode().connect(dest);
  setSpeaker(opt.sound !== false);
  const vstream = cv.captureStream(fps);
  const stream = new MediaStream([...vstream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const bits = Math.round(W * H * fps * 0.14);
  const rec = new MediaRecorder(stream, { mimeType: type || undefined, videoBitsPerSecond: Math.min(16e6, bits), audioBitsPerSecond: 160000 });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise(r => { rec.onstop = r; });
  const canPause = typeof rec.pause === 'function';

  const player = new Player(cv, project, {
    maxSide: Math.max(W, H) * 1.15,
    blur: opt.blur || null,
    onTime: t => opt.onProgress?.(t / player.total),
    onHold: h => {
      if (!canPause || rec.state === 'inactive') return;
      try { if (h && rec.state === 'recording') rec.pause(); else if (!h && rec.state === 'paused') rec.resume(); } catch {}
    },
  });
  const started = performance.now();
  // 첫 장면을 미리 그려 둠
  await player.seek(0);
  const ended = new Promise(r => { player.opt.onEnd = r; });
  rec.start(1000);
  if (canPause) try { rec.pause(); } catch {}
  player.play();
  const abort = new Promise(r => opt.signal?.addEventListener('abort', r));
  await Promise.race([ended, abort]);
  player.destroy();
  // 마지막 장면이 녹화되도록 잠깐 기다림
  await new Promise(r => setTimeout(r, 250));
  if (rec.state === 'paused') try { rec.resume(); } catch {}
  rec.stop();
  await stopped;
  vstream.getTracks().forEach(t => t.stop());
  try { masterNode().disconnect(dest); } catch {}
  setSpeaker(true);
  if (opt.signal?.aborted) return null;
  const blobType = (rec.mimeType || type || 'video/mp4').split(';')[0];
  return { blob: new Blob(chunks, { type: blobType }), type: blobType, ms: performance.now() - started, W, H };
}

export const extFor = type => type.includes('mp4') ? 'mp4' : 'webm';
