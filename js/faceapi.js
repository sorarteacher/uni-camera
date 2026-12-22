// 얼굴 인식(face-api, MIT) 불러오기 — 처음 한 번 모델 약 13MB
let api = null;
export async function loadApi(onMsg) {
  if (api) return api;
  onMsg?.('얼굴 인식 준비 중 (처음 한 번은 약 13MB 받아요)');
  const fa = await import('../vendor/face-api.esm.js');
  try { await fa.tf.setBackend('webgl'); } catch { await fa.tf.setBackend('cpu'); }
  await fa.tf.ready();
  await Promise.all([
    fa.nets.ssdMobilenetv1.loadFromUri('models'),
    fa.nets.faceLandmark68Net.loadFromUri('models'),
    fa.nets.faceRecognitionNet.loadFromUri('models'),
    fa.nets.ageGenderNet.loadFromUri('models'),
  ]);
  api = fa;
  return api;
}

