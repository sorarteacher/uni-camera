// 동영상 자르기: 남길 구간 목록 (Android editor/ClipCuts.kt와 같은 계산)
export const MIN = 300;
export const whole = total => [{ s: 0, e: total }];
export const isWhole = (l, total) => !l.length || (l.length === 1 && l[0].s <= 0 && l[0].e >= total);
export const sum = l => l.reduce((a, c) => a + c.e - c.s, 0);
export function split(l, at) {
  const i = l.findIndex(c => at > c.s && at < c.e);
  if (i < 0) return null;
  const c = l[i];
  if (at - c.s < MIN || c.e - at < MIN) return null;
  return [...l.slice(0, i), { s: c.s, e: at }, { s: at, e: c.e }, ...l.slice(i + 1)];
}
export const remove = (l, i) => (l.length <= 1 || i < 0 || i >= l.length) ? l : l.filter((_, n) => n !== i);
export function setStart(l, i, ms) {
  const c = l[i]; if (!c) return l;
  const lo = i > 0 ? l[i - 1].e : 0, hi = Math.max(lo, c.e - MIN);
  return l.map((x, n) => n === i ? { ...x, s: Math.min(hi, Math.max(lo, ms)) } : x);
}
export function setEnd(l, i, ms, total) {
  const c = l[i]; if (!c) return l;
  const hi = i < l.length - 1 ? l[i + 1].s : total, lo = Math.min(hi, c.s + MIN);
  return l.map((x, n) => n === i ? { ...x, e: Math.min(hi, Math.max(lo, ms)) } : x);
}
export const indexAt = (l, p) => l.findIndex(c => p >= c.s && p < c.e);
export function playable(l, p) { if (indexAt(l, p) >= 0) return p; const n = l.find(c => c.s > p); return n ? n.s : null; }
