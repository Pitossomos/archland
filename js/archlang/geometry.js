// ArchLang — utilitários geométricos (coordenadas em mm, +y para baixo)

export const EPS = 0.5;

export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const mul = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len = (a) => Math.hypot(a[0], a[1]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
// normal à direita do sentido de percurso (na tela, y para baixo)
export const rightN = (d) => [-d[1], d[0]];
export const leftN = (d) => [d[1], -d[0]];
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const eqPt = (a, b, tol = EPS) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;
export const r6 = (v) => Math.round(v * 1e6) / 1e6;

export function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function polygonCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const f = p[0] * q[1] - q[0] * p[1];
    a += f;
    cx += (p[0] + q[0]) * f;
    cy += (p[1] + q[1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const b = bboxOf(pts);
    return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function polygonPerimeter(pts, closed = true) {
  let s = 0;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) s += dist(pts[i], pts[(i + 1) % pts.length]);
  return s;
}

export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function bboxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p[0] < x0) x0 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[0] > x1) x1 = p[0];
    if (p[1] > y1) y1 = p[1];
  }
  return { x0, y0, x1, y1 };
}

export function rectPts(x, y, w, h) {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

// projeção de p no segmento a-b → {t (0..1), pt, d}
export function projectOnSegment(p, a, b) {
  const ab = sub(b, a);
  const L2 = dot(ab, ab);
  let t = L2 ? dot(sub(p, a), ab) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const pt = add(a, mul(ab, t));
  return { t, pt, d: dist(p, pt) };
}

/**
 * Arco de p0 a p1 com raio r. Padrão (ccw): bojo à esquerda do percurso.
 * cw: bojo à direita. major: o caminho longo.
 * Retorna {center, r, a0, sweep, pts[]} (pts inclui p1, exclui p0).
 */
export function arcPoints(p0, p1, r, cw = false, major = false, segLen = null) {
  const chord = dist(p0, p1);
  if (chord < 1e-9) return null;
  if (r < chord / 2 - 1e-6) return { error: 'E_ARC_RADIUS' };
  const d = norm(sub(p1, p0));
  const m = lerp(p0, p1, 0.5);
  const h = Math.sqrt(Math.max(0, r * r - (chord / 2) * (chord / 2)));
  const bulge = cw ? rightN(d) : leftN(d);
  const center = major ? add(m, mul(bulge, h)) : sub(m, mul(bulge, h));
  const a0 = Math.atan2(p0[1] - center[1], p0[0] - center[0]);
  const a1 = Math.atan2(p1[1] - center[1], p1[0] - center[0]);
  const mid = add(center, mul(bulge, r));
  const am = Math.atan2(mid[1] - center[1], mid[0] - center[0]);
  // escolhe o sentido de varredura que passa por am
  const norm2pi = (a) => { while (a < 0) a += 2 * Math.PI; while (a >= 2 * Math.PI) a -= 2 * Math.PI; return a; };
  const pos = norm2pi(a1 - a0);
  const posMid = norm2pi(am - a0);
  let sweep = posMid <= pos + 1e-9 ? pos : pos - 2 * Math.PI;
  if (Math.abs(sweep) < 1e-9) sweep = 2 * Math.PI;
  const arcLen = Math.abs(sweep) * r;
  const n = Math.max(6, Math.ceil(arcLen / (segLen || Math.max(150, r / 12))), Math.ceil(Math.abs(sweep) / (Math.PI / 36)));
  const pts = [];
  for (let i = 1; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    pts.push(i === n ? [p1[0], p1[1]] : [center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)]);
  }
  return { center, r, a0, sweep, pts, length: arcLen };
}

export function circlePoints(c, r, n = 96) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return out;
}

// interseção de duas retas (p + t·d)
export function lineIntersect(p1, d1, p2, d2) {
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(p2, p1), d2) / den;
  return add(p1, mul(d1, t));
}

// comprimentos acumulados de uma polilinha
export function cumLengths(pts) {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + dist(pts[i - 1], pts[i]));
  return out;
}

// ponto e tangente na posição s de uma polilinha
export function pointAt(pts, cum, s) {
  const L = cum[cum.length - 1];
  s = Math.max(0, Math.min(L, s));
  for (let i = 1; i < pts.length; i++) {
    if (s <= cum[i] + 1e-9 || i === pts.length - 1) {
      const segL = cum[i] - cum[i - 1] || 1;
      const t = (s - cum[i - 1]) / segL;
      return { pt: lerp(pts[i - 1], pts[i], t), dir: norm(sub(pts[i], pts[i - 1])), seg: i - 1 };
    }
  }
  return { pt: pts[0], dir: [1, 0], seg: 0 };
}

// projeta p numa polilinha → {s, pt, d, seg, dir}
export function projectOnPolyline(p, pts, cum) {
  let best = null;
  for (let i = 1; i < pts.length; i++) {
    const pr = projectOnSegment(p, pts[i - 1], pts[i]);
    if (!best || pr.d < best.d - 1e-9) {
      best = { s: cum[i - 1] + pr.t * (cum[i] - cum[i - 1]), pt: pr.pt, d: pr.d, seg: i - 1, dir: norm(sub(pts[i], pts[i - 1])) };
    }
  }
  return best;
}

// offset de um anel fechado (ortogonal ou não) com esquadria
export function offsetRing(pts, delta) {
  const n = pts.length;
  const area = polygonArea(pts);
  const sign = area > 0 ? 1 : -1; // y para baixo: área positiva = horário na tela
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n];
    const d1 = norm(sub(cur, prev)), d2 = norm(sub(next, cur));
    // para anel horário na tela (área>0), o exterior fica à esquerda do percurso
    const n1 = sign > 0 ? leftN(d1) : rightN(d1);
    const n2 = sign > 0 ? leftN(d2) : rightN(d2);
    const p1 = add(prev, mul(n1, delta)), p2 = add(next, mul(n2, delta));
    const ip = lineIntersect(p1, d1, p2, d2);
    out.push(ip || add(cur, mul(n1, delta)));
  }
  return out;
}

export function segmentsIntersect(a, b, c, d) {
  const o = (p, q, r) => Math.sign(cross(sub(q, p), sub(r, p)));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

export function isSelfIntersecting(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsIntersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

// Agrupa segmentos colineares e devolve pedaços elementares com os donos que os cobrem.
// segs: [{a,b,owner}] → [{a,b,owners:Set}]
export function collinearPieces(segs) {
  const groups = new Map();
  for (const s of segs) {
    let d = norm(sub(s.b, s.a));
    // normaliza direção para [0, π)
    if (d[1] < -1e-9 || (Math.abs(d[1]) <= 1e-9 && d[0] < 0)) d = [-d[0], -d[1]];
    const off = cross(d, s.a);
    const ang = Math.atan2(d[1], d[0]);
    const key = `${Math.round(ang * 1e4)}|${Math.round(off)}`;
    if (!groups.has(key)) groups.set(key, { d, origin: s.a, items: [] });
    const g = groups.get(key);
    const t0 = dot(sub(s.a, g.origin), g.d), t1 = dot(sub(s.b, g.origin), g.d);
    g.items.push({ t0: Math.min(t0, t1), t1: Math.max(t0, t1), owner: s.owner });
  }
  const out = [];
  for (const g of groups.values()) {
    const cuts = [...new Set(g.items.flatMap((it) => [r6(it.t0), r6(it.t1)]))].sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const u = cuts[i], v = cuts[i + 1];
      if (v - u < 1) continue;
      const mid = (u + v) / 2;
      const owners = new Set();
      for (const it of g.items) if (it.t0 <= mid && it.t1 >= mid) owners.add(it.owner);
      if (!owners.size) continue;
      out.push({ a: add(g.origin, mul(g.d, u)), b: add(g.origin, mul(g.d, v)), owners, d: g.d });
    }
  }
  return out;
}

// funde pedaços consecutivos colineares com a mesma chave
export function mergePieces(pieces, keyFn) {
  const groups = new Map();
  for (const p of pieces) {
    const k = keyFn(p) + '|' + Math.round(Math.atan2(p.d[1], p.d[0]) * 1e4) + '|' + Math.round(cross(p.d, p.a));
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const out = [];
  for (const arr of groups.values()) {
    arr.sort((p, q) => dot(p.a, p.d) - dot(q.a, q.d));
    let cur = null;
    for (const p of arr) {
      if (cur && eqPt(cur.b, p.a, 1)) cur = { ...cur, b: p.b };
      else { if (cur) out.push(cur); cur = { ...p }; }
    }
    if (cur) out.push(cur);
  }
  return out;
}

// encadeia segmentos em polilinhas/anéis. Começa no vértice mais acima-à-esquerda, sentido horário.
export function chainSegments(segs) {
  const key = (p) => `${Math.round(p[0])},${Math.round(p[1])}`;
  const adj = new Map();
  segs.forEach((s, i) => {
    for (const [p, q] of [[s.a, s.b], [s.b, s.a]]) {
      const k = key(p);
      if (!adj.has(k)) adj.set(k, []);
      adj.get(k).push({ i, to: q, from: p });
    }
  });
  const used = new Set();
  const chains = [];
  const remaining = () => segs.map((s, i) => i).filter((i) => !used.has(i));
  while (used.size < segs.length) {
    const rem = remaining();
    // vértice de início: menor y, depois menor x
    let start = null;
    for (const i of rem) {
      for (const p of [segs[i].a, segs[i].b]) {
        if (!start || p[1] < start[1] - 0.5 || (Math.abs(p[1] - start[1]) <= 0.5 && p[0] < start[0])) start = p;
      }
    }
    // escolhe aresta saindo para a direita (+x) se houver; senão para baixo
    const opts = (adj.get(key(start)) || []).filter((e) => !used.has(e.i));
    opts.sort((e1, e2) => {
      const d1 = norm(sub(e1.to, start)), d2 = norm(sub(e2.to, start));
      return Math.atan2(d1[1], d1[0]) - Math.atan2(d2[1], d2[0]);
    });
    // menor ângulo a partir de +x no sentido horário da tela (atan2 com y para baixo)
    let first = opts.find((e) => { const d = norm(sub(e.to, start)); return d[0] > 0.5; }) || opts[0];
    if (!first) break;
    const pts = [start];
    let cur = first;
    let closed = false;
    for (;;) {
      used.add(cur.i);
      pts.push(cur.to);
      if (eqPt(cur.to, start, 1)) { closed = true; pts.pop(); break; }
      const prevDir = norm(sub(cur.to, cur.from));
      const cand = (adj.get(key(cur.to)) || []).filter((e) => !used.has(e.i));
      if (!cand.length) break;
      // em nós com várias saídas, vira o mínimo possível à direita (mantém o contorno)
      cand.sort((e1, e2) => turn(prevDir, e1) - turn(prevDir, e2));
      cur = cand[0];
    }
    chains.push({ pts: simplifyCollinear(pts, closed), closed });
  }
  return chains;
  function turn(prevDir, e) {
    const d = norm(sub(e.to, e.from));
    return -Math.atan2(cross(prevDir, d), dot(prevDir, d));
  }
}

export function simplifyCollinear(pts, closed) {
  if (pts.length < 3) return pts;
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) { out.push(pts[i]); continue; }
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
    const c1 = cross(norm(sub(b, a)), norm(sub(c, b)));
    const d1 = dot(norm(sub(b, a)), norm(sub(c, b)));
    if (Math.abs(c1) < 1e-6 && d1 > 0) continue;
    out.push(b);
  }
  return out;
}

export function fmtNum(v, decimals = 2, dec = '.') {
  const s = (Math.round(v * 10 ** decimals) / 10 ** decimals).toFixed(decimals);
  return dec === '.' ? s : s.replace('.', dec);
}
