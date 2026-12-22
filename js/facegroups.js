// 얼굴 묶기 계산 (화면 없음 → 따로 시험 가능). 얼굴 특징값은 128개 숫자, 거리가 가까울수록 같은 사람
export const LEVELS = [
  { key: 'strict', label: '엄격 (확실한 것만)', t: 0.45 },
  { key: 'normal', label: '보통', t: 0.5 },
  { key: 'loose', label: '넉넉 (더 많이)', t: 0.56 },
];
export function dist(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s); }

/**
 * faces: [{mid, desc, age, score, area}] → 묶음 [{faces, mids:Set, rep(대표 얼굴), age(가운데 나이)}]
 * 자주 나온(사진 수 많은) 순서
 */
export function group(faces, t = 0.5) {
  const groups = [];
  // 크고 또렷한 얼굴부터 넣어야 대표가 좋아짐
  const order = faces.slice().sort((a, b) => (b.score * b.area) - (a.score * a.area));
  for (const f of order) {
    let best = null, bd = Infinity;
    for (const g of groups) {
      const d = dist(f.desc, g.c);
      if (d < bd) { bd = d; best = g; }
    }
    if (best && bd < t) {
      best.faces.push(f);
      const n = best.faces.length;
      for (let i = 0; i < 128; i++) best.c[i] += (f.desc[i] - best.c[i]) / n;
    } else groups.push({ faces: [f], c: Array.from(f.desc) });
  }
  // 가까운 묶음끼리 한 번 더 합치기
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      if (dist(groups[i].c, groups[j].c) < t * 0.85) {
        const a = groups[i], b = groups[j];
        const na = a.faces.length, nb = b.faces.length;
        for (let k = 0; k < 128; k++) a.c[k] = (a.c[k] * na + b.c[k] * nb) / (na + nb);
        a.faces.push(...b.faces);
        groups.splice(j, 1); j--;
      }
    }
  }
  for (const g of groups) {
    g.mids = new Set(g.faces.map(f => f.mid));
    g.rep = g.faces.slice().sort((a, b) => dist(a.desc, g.c) - dist(b.desc, g.c))[0];
    const ages = g.faces.map(f => f.age).filter(a => a != null).sort((a, b) => a - b);
    g.age = ages.length ? ages[Math.floor(ages.length / 2)] : null;
  }
  return groups.sort((a, b) => b.mids.size - a.mids.size || b.faces.length - a.faces.length);
}

/** 기준 얼굴들과 닮은 얼굴이 있는 사진 id 모음 */
export function matchRefs(faces, refs, t = 0.5) {
  const out = new Set();
  if (!refs.length) return out;
  for (const f of faces) {
    const ds = refs.map(r => dist(f.desc, r)).sort((a, b) => a - b);
    // 가장 가까운 것과, 여러 장이면 둘째로 가까운 것도 함께 봄 (한 장 우연히 닮은 것 줄이기)
    const d = refs.length >= 3 ? (ds[0] + ds[1]) / 2 : ds[0];
    if (d < t) out.add(f.mid);
  }
  return out;
}
