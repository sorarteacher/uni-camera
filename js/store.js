// 폰 안 저장소 (IndexedDB): 프로젝트와 사진·동영상 파일. 인터넷으로 보내지 않음
const DB = 'uni-web', VER = 1;
let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    let out;
    Promise.resolve(fn(t.objectStore(store))).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('저장 공간이 부족해요'));
  });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const listProjects = () => tx('projects', 'readonly', s => req(s.getAll())).then(l => l.sort((a, b) => b.updated - a.updated));
export const getProject = id => tx('projects', 'readonly', s => req(s.get(id)));
export const saveProject = p => { p.updated = Date.now(); return tx('projects', 'readwrite', s => req(s.put(structuredClone(p)))); };
export const putBlob = (id, blob) => tx('blobs', 'readwrite', s => req(s.put(blob, id)));
export const getBlob = id => tx('blobs', 'readonly', s => req(s.get(id)));
export const kvGet = k => tx('kv', 'readonly', s => req(s.get(k)));
export const kvSet = (k, v) => tx('kv', 'readwrite', s => req(s.put(v, k)));

/** 프로젝트 지우기: 다른 프로젝트가 안 쓰는 파일도 같이 */
export async function deleteProject(id) {
  const all = await listProjects();
  const p = all.find(x => x.id === id);
  if (!p) return;
  const used = new Set(all.filter(x => x.id !== id).flatMap(x => x.items.map(i => i.blob)));
  await tx('projects', 'readwrite', s => req(s.delete(id)));
  await tx('blobs', 'readwrite', s => { for (const i of p.items) if (!used.has(i.blob)) s.delete(i.blob); });
}

const urls = new Map();
/** 저장된 파일의 주소 (한 번 만들면 계속 씀) */
export async function blobUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const b = await getBlob(id);
  if (!b) throw new Error('파일을 찾을 수 없어요');
  const u = URL.createObjectURL(b);
  urls.set(id, u);
  return u;
}

/** 브라우저가 공간이 모자랄 때 지우지 않도록 부탁 + 남은 공간 */
export async function storageInfo() {
  try { await navigator.storage?.persist?.(); } catch {}
  try { const e = await navigator.storage.estimate(); return e; } catch { return null; }
}
export const deleteBlob = id => tx('blobs', 'readwrite', s => req(s.delete(id)));
