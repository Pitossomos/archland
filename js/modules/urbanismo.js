// Parâmetros urbanísticos: índices da implantação (área do lote, projeção, área construída,
// permeabilidade, recuos, altura e pavimentos) lidos da planta compilada, e verificação contra
// um perfil preenchido pelo usuário a partir da lei do município (nenhum valor vem embutido).
//
// Geometria: tudo em mm no sistema da planta (x para a direita, y para baixo; `street south` é
// o lado de y máximo, como a orientação das janelas no describe). As áreas da união (projeção,
// permeável) saem de uma malha fina (≤ 0,1 % de erro nos exemplos); os recuos são exatos
// (distância entre segmentos).

export const OUTDOOR_KINDS = [
  ['lawn', 'gramado'], ['planting', 'vegetação / canteiro'], ['soil', 'solo natural / horta'],
  ['gravel', 'brita'], ['sand', 'areia'], ['paving', 'piso pavimentado'], ['patio', 'pátio pavimentado'],
  ['driveway', 'pavimento de veículos'], ['deck', 'deck'], ['water', 'piscina / espelho d’água'],
  ['balcony', 'varanda / sacada'],
];
export const ROOM_USES = [
  ['living', 'estar'], ['dining', 'jantar'], ['kitchen', 'cozinha'], ['bedroom', 'dormitório'], ['bath', 'banheiro'],
  ['wc', 'lavabo / WC'], ['hall', 'hall'], ['circulation', 'circulação'], ['storage', 'depósito'],
  ['utility', 'serviço'], ['office', 'escritório'], ['entry', 'entrada'], ['garage', 'garagem'],
];

/** Parâmetros de um perfil: valor numérico + referência (artigo/lei) digitada pelo usuário. */
export const LIMITS = [
  { id: 'loteMin', label: 'Área mínima do lote', unit: 'm²', kind: 'min' },
  { id: 'testadaMin', label: 'Testada mínima', unit: 'm', kind: 'min' },
  { id: 'toMax', label: 'Taxa de ocupação máxima', unit: '%', kind: 'max' },
  { id: 'caBasico', label: 'Coeficiente de aproveitamento básico', unit: '', kind: 'warn' },
  { id: 'caMax', label: 'Coeficiente de aproveitamento máximo', unit: '', kind: 'max' },
  { id: 'tpMin', label: 'Taxa de permeabilidade mínima', unit: '%', kind: 'min' },
  { id: 'recuoFrontal', label: 'Recuo frontal mínimo', unit: 'm', kind: 'min', h: true },
  { id: 'recuoLateral', label: 'Recuo lateral mínimo', unit: 'm', kind: 'min', h: true },
  { id: 'recuoFundos', label: 'Recuo de fundos mínimo', unit: 'm', kind: 'min', h: true },
  { id: 'alturaMax', label: 'Altura máxima da edificação', unit: 'm', kind: 'max' },
  { id: 'pavMax', label: 'Número máximo de pavimentos', unit: '', kind: 'max' },
];

export function emptyProfile(name = 'Novo perfil') {
  const limits = {};
  for (const l of LIMITS) limits[l.id] = { v: '', ref: '', ...(l.h ? { div: '' } : {}) };
  return {
    id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name, municipio: '', zona: '', lei: '', notas: '',
    limits,
    permeaveis: ['lawn', 'planting', 'soil'],
    livrePermeavel: false, // área do lote sem nada declarado conta como permeável
    varandaNaProjecao: true,
    beiralNaProjecao: false,
    varandaComputavel: true,
    naoComputaveis: [], // usos de cômodo fora do CA (ex.: garage), conforme a lei
  };
}

// ---------------------------------------------------------------- geometria
export function polyArea(P) {
  let a = 0;
  for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; a += p.x * q.y - q.x * p.y; }
  return a / 2;
}
function pointSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const q = { x: a.x + t * dx, y: a.y + t * dy };
  return { d: Math.hypot(p.x - q.x, p.y - q.y), q };
}
function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
function segsCross(a, b, c, d) {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
/** Menor distância entre os segmentos ab e cd, com o par de pontos. */
export function segSeg(a, b, c, d) {
  if (segsCross(a, b, c, d)) return { d: 0, p: a, q: a };
  let best = null;
  for (const [p, s, t, from] of [[a, c, d, 0], [b, c, d, 0], [c, a, b, 1], [d, a, b, 1]]) {
    const r = pointSeg(p, s, t);
    if (!best || r.d < best.d) best = from ? { d: r.d, p: r.q, q: p } : { d: r.d, p, q: r.q };
  }
  return best; // p no primeiro segmento, q no segundo
}
export function inPoly(p, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Preenchimento do canto entre dois trechos que se encontram em V (d1 chega, d2 sai): esquadria nos dois lados. */
function miter(V, d1, h1, d2, h2) {
  const out = [];
  const n1 = { x: -d1.y, y: d1.x }, n2 = { x: -d2.y, y: d2.x };
  const det = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(det) < 1e-6) return out; // colineares
  for (const s of [1, -1]) {
    const p1 = { x: V.x + s * n1.x * h1, y: V.y + s * n1.y * h1 }, p2 = { x: V.x + s * n2.x * h2, y: V.y + s * n2.y * h2 };
    // p1 + λ d1 = p2 + μ d2
    const lam = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / det;
    const M = { x: p1.x + lam * d1.x, y: p1.y + lam * d1.y };
    out.push(Math.hypot(M.x - V.x, M.y - V.y) > 3 * Math.max(h1, h2) ? [V, p1, p2] : [V, p1, M, p2]);
  }
  return out;
}
const unit = (a, b) => { const L = Math.hypot(b.x - a.x, b.y - a.y); return L ? { x: (b.x - a.x) / L, y: (b.y - a.y) / L } : null; };

/** Polígonos que formam a ocupação de uma parede: um quadrilátero por trecho e esquadrias nos cantos. */
export function wallPolys(w) {
  const t = Number(w.thickness) || 0;
  let P = w.path && w.path.length ? w.path : w.points || [];
  if (t <= 0 || P.length < 2) return [];
  P = P.filter((p, i) => i === 0 || Math.hypot(p.x - P[i - 1].x, p.y - P[i - 1].y) > 1e-6);
  const h = t / 2, out = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[i], b = P[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = (-(b.y - a.y) / L) * h, ny = ((b.x - a.x) / L) * h;
    out.push([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }]);
  }
  const closed = w.closed || (P.length > 2 && Math.hypot(P[0].x - P[P.length - 1].x, P[0].y - P[P.length - 1].y) < 1e-6);
  for (let i = 1; i + 1 < P.length; i++) { const d1 = unit(P[i - 1], P[i]), d2 = unit(P[i], P[i + 1]); if (d1 && d2) out.push(...miter(P[i], d1, h, d2, h)); }
  if (closed && P.length > 2) { const n = P.length; const d1 = unit(P[n - 2], P[n - 1]), d2 = unit(P[0], P[1]); if (d1 && d2) out.push(...miter(P[0], d1, h, d2, h)); }
  return out;
}

/** Esquadrias entre pontas de paredes diferentes que se encontram no mesmo ponto (canto em L). */
export function wallJoints(walls) {
  const ends = [];
  for (const w of walls) {
    const t = Number(w.thickness) || 0;
    const P = w.path && w.path.length ? w.path : w.points || [];
    if (t <= 0 || P.length < 2 || w.closed) continue;
    const n = P.length;
    // direção "chegando" ao ponto pela parede
    ends.push({ p: P[0], d: unit(P[1], P[0]), h: t / 2 }, { p: P[n - 1], d: unit(P[n - 2], P[n - 1]), h: t / 2 });
  }
  const out = [];
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const A = ends[i], B = ends[j];
    if (!A.d || !B.d || Math.hypot(A.p.x - B.p.x, A.p.y - B.p.y) > 1) continue;
    out.push(...miter(A.p, A.d, A.h, { x: -B.d.x, y: -B.d.y }, B.h));
  }
  return out;
}

/** Malha de ocupação: cada célula é marcada pelos polígonos que cobrem o seu centro. */
export class Grid {
  constructor(box, cell) {
    this.h = cell;
    this.x0 = box.minX; this.y0 = box.minY;
    this.nx = Math.max(1, Math.ceil((box.maxX - box.minX) / cell));
    this.ny = Math.max(1, Math.ceil((box.maxY - box.minY) / cell));
  }
  mask() { return new Uint8Array(this.nx * this.ny); }
  fill(m, P, v = 1) {
    if (!P || P.length < 3) return m;
    const { h, x0, y0, nx, ny } = this;
    let lo = Infinity, hi = -Infinity;
    for (const p of P) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
    const j0 = Math.max(0, Math.ceil((lo - y0) / h - 0.5)), j1 = Math.min(ny - 1, Math.ceil((hi - y0) / h - 0.5) - 1); // semiaberto: centro sobre a borda conta uma vez
    const xs = [];
    for (let j = j0; j <= j1; j++) {
      const y = y0 + (j + 0.5) * h;
      xs.length = 0;
      for (let i = 0, k = P.length - 1; i < P.length; k = i++) {
        const a = P[i], b = P[k];
        if ((a.y > y) !== (b.y > y)) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
      xs.sort((p, q) => p - q);
      for (let s = 0; s + 1 < xs.length; s += 2) {
        const i0 = Math.max(0, Math.ceil((xs[s] - x0) / h - 0.5)), i1 = Math.min(nx - 1, Math.ceil((xs[s + 1] - x0) / h - 0.5) - 1);
        const row = j * nx;
        for (let i = i0; i <= i1; i++) m[row + i] = v;
      }
    }
    return m;
  }
  area(m, f = (x) => x) { let n = 0; for (let i = 0; i < m.length; i++) if (f(m[i], i)) n++; return (n * this.h * this.h) / 1e6; }
}

const DIRS = { N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, E: { x: 1, y: 0 }, W: { x: -1, y: 0 } };
const SIDE_PT = { N: 'norte', S: 'sul', E: 'leste', W: 'oeste' };
export const DIR_LABEL = SIDE_PT;

/** Classifica as divisas: frente (normal externa a até 45° de uma rua), fundos (oposta à rua principal), laterais. */
export function lotEdges(lot, streets) {
  const ccw = polyArea(lot) > 0; // em y para baixo, área positiva = sentido horário na tela
  const main = streets[0] && DIRS[streets[0]];
  return lot.map((a, i) => {
    const b = lot[(i + 1) % lot.length], L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // normal externa
    let n = { x: (b.y - a.y) / L, y: -(b.x - a.x) / L };
    if (!ccw) n = { x: -n.x, y: -n.y };
    const cos = (d) => n.x * d.x + n.y * d.y;
    let kind = 'lateral', street = null;
    for (const s of streets) if (DIRS[s] && cos(DIRS[s]) > Math.SQRT1_2 + 1e-9) { kind = 'frontal'; street = s; break; }
    if (kind === 'lateral' && main && cos({ x: -main.x, y: -main.y }) > Math.SQRT1_2 + 1e-9) kind = 'fundos';
    return { i, a, b, length: L, normal: n, kind, street };
  });
}

// ---------------------------------------------------------------- leitura da planta
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * Índices da implantação. opts: { profile, streets: lados de rua extras ['E'], levelsOff: {nome: true},
 * alturaManual: m }.
 */
export function siteMetrics(result, opts = {}) {
  const prof = opts.profile || emptyProfile('');
  const m = result && result.model;
  if (!m) return null;
  const levels = Array.isArray(m.levels) ? m.levels : [m];
  const pages = result.pages || [];
  // página do pavimento pelo número do nível (pode começar em -1 com subsolo); planta de um pavimento: a única página
  const pageOf = (L, i) => (L.level != null && pages.find((p) => p.level === L.level)) || (levels.length === 1 ? pages[0] : pages[i]) || { walls: [], site: null };
  const site = m.site || null;
  const lotPts = (pages.map((p) => p.site && p.site.lot).find(Boolean)) || null;
  const lot = lotPts && lotPts.length >= 3 ? lotPts : null;
  const streets = [];
  if (site && site.street) streets.push(site.street);
  for (const s of opts.streets || []) if (DIRS[s] && !streets.includes(s)) streets.push(s);

  const nonComp = new Set(prof.naoComputaveis || []);
  const lv = levels.map((L, i) => {
    const page = pageOf(L, i);
    const rooms = (L.rooms || []).filter((r) => Array.isArray(r.floor_polygon) && r.floor_polygon.length >= 3);
    const walls = (page.walls || []).filter((w) => w.category !== 'garden' && w.status !== 'demolish');
    const outdoorPts = new Map(((page.site && page.site.outdoor) || []).map((o) => [o.id, o.pts]));
    const outdoor = (L.outdoor || []).map((o) => ({ ...o, pts: outdoorPts.get(o.id) || null }));
    const balconies = outdoor.filter((o) => o.kind === 'balcony' && o.pts);
    const roofs = (page.site && page.site.roofs) || [];
    const hgt = L.heights || (levels.length === 1 ? m.heights : null);
    return {
      i, name: L.name || (levels.length > 1 ? `Pavimento ${i + 1}` : 'Térreo'),
      elevation: hgt && Number.isFinite(hgt.elevation) ? hgt.elevation : null,
      storey: hgt && Number.isFinite(hgt.storey_height) ? hgt.storey_height : null,
      rooms, walls, outdoor, balconies, roofs,
      wallPolys: [...walls.flatMap(wallPolys), ...wallJoints(walls)],
      counts: !(opts.levelsOff && opts.levelsOff[L.name || `#${i}`]),
      key: L.name || `#${i}`,
    };
  });

  // caixa da malha: lote + tudo o que foi desenhado
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = (P) => { for (const p of P || []) { box.minX = Math.min(box.minX, p.x); box.maxX = Math.max(box.maxX, p.x); box.minY = Math.min(box.minY, p.y); box.maxY = Math.max(box.maxY, p.y); } };
  grow(lot);
  for (const L of lv) { for (const r of L.rooms) grow(r.floor_polygon); for (const P of L.wallPolys) grow(P); for (const o of L.outdoor) grow(o.pts); for (const r of L.roofs) grow(r.pts); }
  if (!Number.isFinite(box.minX)) return { empty: true, site, lot: null, levels: lv, streets };
  const span = (box.maxX - box.minX) * (box.maxY - box.minY);
  // célula submúltipla de 100 mm e malha alinhada à origem: lados em múltiplos de 100 mm caem nas bordas das células
  const c = Math.min(200, Math.max(10, Math.sqrt(span / 1.5e6)));
  const cell = c <= 100 ? 100 / Math.ceil(100 / c) : 200;
  box.minX = Math.floor(box.minX / cell) * cell - cell; box.minY = Math.floor(box.minY / cell) * cell - cell;
  box.maxX += cell; box.maxY += cell;
  const G = new Grid(box, cell);

  // ocupação por pavimento (fechada: cômodos + paredes) e projeção
  const proj = G.mask(), projNoBasement = G.mask(), extra = G.mask();
  for (const L of lv) {
    const fm = G.mask();
    for (const r of L.rooms) G.fill(fm, r.floor_polygon);
    for (const P of L.wallPolys) G.fill(fm, P);
    L.grossArea = r2(G.area(fm));
    const bm = G.mask();
    for (const b of L.balconies) G.fill(bm, b.pts);
    L.balconyArea = r2(G.area(bm, (v, i) => v && !fm[i]));
    L.nonComputable = r2(L.rooms.filter((r) => r.uses && r.uses.length && r.uses.every((u) => nonComp.has(u))).reduce((s, r) => s + Math.abs(polyArea(r.floor_polygon)) / 1e6, 0));
    L.computable = r2(L.grossArea - L.nonComputable + (prof.varandaComputavel ? L.balconyArea : 0));
    const under = L.elevation != null && L.elevation < 0;
    for (let i = 0; i < fm.length; i++) {
      const on = fm[i] || (prof.varandaNaProjecao && bm[i]);
      if (on) { proj[i] = 1; if (!under) projNoBasement[i] = 1; }
    }
    if (prof.beiralNaProjecao) for (const r of L.roofs) G.fill(extra, r.pts);
  }
  if (prof.beiralNaProjecao) for (let i = 0; i < proj.length; i++) if (extra[i]) { proj[i] = 1; projNoBasement[i] = 1; }

  const out = { site, streets, levels: lv, cell, grid: G };
  out.hasBasement = lv.some((L) => L.elevation != null && L.elevation < 0);
  out.projection = r2(G.area(proj));
  out.projectionNoBasement = r2(G.area(projNoBasement));
  out.builtArea = r2(lv.reduce((s, L) => s + L.grossArea + L.balconyArea, 0));
  out.computableArea = r2(lv.filter((L) => L.counts).reduce((s, L) => s + L.computable, 0));
  out.pavimentos = lv.filter((L) => L.counts && L.rooms.length).length;

  // altura: do piso mais baixo com cota ≥ 0 ao topo do pavimento mais alto que conta
  const tops = lv.filter((L) => L.counts && L.rooms.length && L.elevation != null && L.storey != null && L.elevation >= 0);
  out.height = opts.alturaManual != null && opts.alturaManual !== '' && Number.isFinite(+opts.alturaManual) ? +opts.alturaManual * 1000
    : tops.length === lv.filter((L) => L.counts && L.rooms.length && !(L.elevation < 0)).length && tops.length
      ? Math.max(...tops.map((L) => L.elevation + L.storey)) - Math.min(...tops.map((L) => L.elevation)) : null;
  out.heightManual = opts.alturaManual != null && opts.alturaManual !== '' && Number.isFinite(+opts.alturaManual);

  if (!lot) return { ...out, lot: null };
  const lm = G.fill(G.mask(), lot);
  out.lot = { pts: lot, area: r2(Math.abs(polyArea(lot)) / 1e6), edges: lotEdges(lot, streets) };
  out.outside = r2(G.area(proj, (v, i) => v && !lm[i]));
  out.frontage = r2(out.lot.edges.filter((e) => e.kind === 'frontal' && e.street === streets[0]).reduce((s, e) => s + e.length, 0) / 1000);

  // permeável: áreas externas dos tipos escolhidos, dentro do lote e fora da projeção
  const perm = new Set(prof.permeaveis || []);
  const pm = G.mask(), declared = G.mask();
  const ground = lv.filter((L) => L.elevation == null || L.elevation === 0);
  for (const L of ground.length ? ground : lv.slice(0, 1)) {
    // na ordem do código: o que vem depois cobre o anterior (piscina sobre gramado, canteiro dentro do piso)
    for (const o of L.outdoor) {
      if (!o.pts || o.kind === 'balcony') continue;
      G.fill(declared, o.pts);
      G.fill(pm, o.pts, perm.has(o.kind) ? 1 : 0);
    }
  }
  out.permeableDeclared = r2(G.area(pm, (v, i) => v && lm[i] && !proj[i]));
  out.free = r2(G.area(lm, (v, i) => v && !proj[i] && !declared[i]));
  out.permeable = r2(out.permeableDeclared + (prof.livrePermeavel ? out.free : 0));
  out.permeableByKind = {};
  for (const L of ground.length ? ground : lv.slice(0, 1)) for (const o of L.outdoor) if (o.pts && perm.has(o.kind)) out.permeableByKind[o.kind] = r2((out.permeableByKind[o.kind] || 0) + (o.area_m2 || 0));

  // recuos: menor distância de cada divisa à ocupação de cada pavimento
  const prims = (L) => {
    const P = [...L.rooms.map((r) => r.floor_polygon), ...L.wallPolys];
    if (prof.varandaNaProjecao) for (const b of L.balconies) P.push(b.pts);
    return P;
  };
  // distância com sinal: negativa quando o ponto mais próximo da edificação está fora do lote
  const outsideLot = (q) => {
    if (inPoly(q, lot)) return false;
    for (let i = 0; i < lot.length; i++) if (pointSeg(q, lot[i], lot[(i + 1) % lot.length]).d < 0.5) return false; // sobre a divisa
    return true;
  };
  const distTo = (e, polys) => {
    let best = null;
    for (const P of polys) for (let i = 0; i < P.length; i++) {
      const r = segSeg(e.a, e.b, P[i], P[(i + 1) % P.length]);
      if (!best || r.d < best.d) best = r;
    }
    // fora do lote e do lado de fora desta divisa
    if (best && best.d > 0 && outsideLot(best.q) && (best.q.x - e.a.x) * e.normal.x + (best.q.y - e.a.y) * e.normal.y > 0) best.d = -best.d;
    return best;
  };
  out.recuos = {};
  for (const kind of ['frontal', 'lateral', 'fundos']) {
    const edges = out.lot.edges.filter((e) => e.kind === kind);
    const perLevel = lv.map((L) => {
      const polys = prims(L);
      let best = null;
      for (const e of edges) { const r = polys.length ? distTo(e, polys) : null; if (r && (!best || r.d < best.d)) best = { ...r, edge: e.i }; }
      return best;
    });
    let all = null;
    perLevel.forEach((r, i) => { if (r && (!all || r.d < all.d)) all = { ...r, level: i }; });
    let roof = null;
    for (const L of lv) for (const rf of L.roofs) for (const e of edges) { const r = distTo(e, [rf.pts]); if (r && (!roof || r.d < roof.d)) roof = { ...r, edge: e.i }; }
    out.recuos[kind] = { edges: edges.length, min: all, perLevel, roof };
  }
  return out;
}

// ---------------------------------------------------------------- verificação
const num = (v) => (v === '' || v == null || !Number.isFinite(+String(v).replace(',', '.')) ? null : +String(v).replace(',', '.'));
export const fmt2 = (x, d = 2) => (x == null ? '—' : x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));

/**
 * Linhas do quadro de índices: { id, label, value, valueText, limitText, status, calc, ref }.
 * status: ok | falha | aviso | ni (parâmetro não informado) | nd (sem dados na planta)
 */
export function checkProfile(x, prof) {
  const rows = [];
  const lim = (id) => (prof && prof.limits && prof.limits[id]) || { v: '', ref: '' };
  const add = (id, value, valueText, calc, extra = {}) => {
    const def = LIMITS.find((l) => l.id === id);
    const L = lim(id);
    let req = num(L.v);
    const needH = def.h && num(L.div) && x.height == null;
    let limitText = req == null ? '' : `${def.kind === 'max' ? '≤' : def.kind === 'warn' ? 'básico' : '≥'} ${fmt2(req, def.unit === '' ? 2 : 2)}${def.unit ? ` ${def.unit}` : ''}`;
    if (def.h && num(L.div) && x.height != null) {
      const hreq = x.height / 1000 / num(L.div);
      if (req == null || hreq > req) { req = hreq; limitText = `≥ ${fmt2(hreq)} m (H ÷ ${fmt2(num(L.div), 1)}${num(L.v) != null ? `; mín. ${fmt2(num(L.v))} m` : ''})`; }
      else limitText += ` (H ÷ ${fmt2(num(L.div), 1)} = ${fmt2(hreq)} m)`;
    }
    if (needH) limitText = `≥ maior entre ${num(L.v) != null ? `${fmt2(num(L.v))} m e ` : ''}H ÷ ${fmt2(num(L.div), 1)}: informe a altura`;
    let status;
    if (value == null || needH) status = 'nd';
    else if (req == null) status = 'ni';
    else if (def.kind === 'max') status = value <= req + 1e-9 ? 'ok' : 'falha';
    else if (def.kind === 'min') status = value >= req - 1e-9 ? 'ok' : 'falha';
    else status = value <= req + 1e-9 ? 'ok' : 'aviso';
    rows.push({ id, label: def.label, value, valueText, limitText, status, calc, ref: L.ref || '', ...extra });
  };
  const lot = x.lot;
  add('loteMin', lot ? lot.area : null, lot ? `${fmt2(lot.area)} m²` : 'sem lote', lot ? 'polígono da divisa (site boundary)' : 'declare site { boundary … }');
  add('testadaMin', lot && x.streets.length ? x.frontage : null, lot ? `${fmt2(x.frontage)} m` : 'sem lote', lot ? `divisas voltadas para a rua (${x.streets.map((s) => DIR_LABEL[s]).join(', ') || '—'})` : '');
  const to = lot ? (x.projection / lot.area) * 100 : null;
  add('toMax', to == null ? null : r2(to), to == null ? 'sem lote' : `${fmt2(to)} %`, lot ? `projeção ${fmt2(x.projection)} m² ÷ lote ${fmt2(lot.area)} m²${x.hasBasement ? ` (sem subsolos: ${fmt2((x.projectionNoBasement / lot.area) * 100)} %)` : ''}` : '');
  const ca = lot ? x.computableArea / lot.area : null;
  add('caBasico', ca == null ? null : Math.round(ca * 1000) / 1000, ca == null ? 'sem lote' : fmt2(ca, 3), lot ? `área computável ${fmt2(x.computableArea)} m² ÷ lote ${fmt2(lot.area)} m²` : '');
  add('caMax', ca == null ? null : Math.round(ca * 1000) / 1000, ca == null ? 'sem lote' : fmt2(ca, 3), lot ? `área computável ${fmt2(x.computableArea)} m² ÷ lote ${fmt2(lot.area)} m²` : '');
  const tp = lot ? (x.permeable / lot.area) * 100 : null;
  add('tpMin', tp == null ? null : r2(tp), tp == null ? 'sem lote' : `${fmt2(tp)} %`, lot ? `permeável ${fmt2(x.permeable)} m² ÷ lote ${fmt2(lot.area)} m²${prof && prof.livrePermeavel ? ` (inclui ${fmt2(x.free)} m² sem revestimento declarado)` : x.free > 0.01 ? ` (há ${fmt2(x.free)} m² do lote sem nada declarado, não contados)` : ''}` : '');
  for (const [id, kind] of [['recuoFrontal', 'frontal'], ['recuoLateral', 'lateral'], ['recuoFundos', 'fundos']]) {
    const R = x.recuos && x.recuos[kind];
    const v = R && R.min ? Math.round(R.min.d) / 1000 : null;
    const lvName = R && R.min && x.levels.length > 1 ? ` (${x.levels[R.min.level].name})` : '';
    add(id, v, !lot ? 'sem lote' : !R.edges ? 'sem divisa' : v == null ? '—' : `${fmt2(v)} m${v < 0 ? ' (fora do lote)' : ''}${lvName}`,
      !lot ? '' : !R.edges ? `nenhuma divisa classificada como ${kind}` : `menor distância da divisa ${kind} à face da edificação${R.roof ? `; beiral a ${fmt2(R.roof.d / 1000)} m` : ''}`, { kind });
  }
  const H = x.height != null ? x.height / 1000 : null;
  add('alturaMax', H, H == null ? 'sem alturas' : `${fmt2(H)} m`, H == null ? 'declare height/storey ou informe a altura' : x.heightManual ? 'informada pelo usuário' : 'do piso do pavimento mais baixo (cota ≥ 0) ao topo do último pavimento que conta');
  add('pavMax', x.pavimentos, String(x.pavimentos), `${x.levels.filter((L) => L.counts && L.rooms.length).map((L) => L.name).join(', ') || '—'}`);
  return rows;
}

export const STATUS_LABEL = { ok: 'atende', falha: 'não atende', aviso: 'acima do básico', ni: 'não informado', nd: 'sem dados' };

/** Quadro de áreas e índices (linhas para CSV/XLSX). */
export function areaTable(x, rows, prof) {
  const T = [['Quadro de áreas e índices urbanísticos'], [`Perfil: ${prof ? [prof.name, prof.municipio, prof.zona].filter(Boolean).join(' — ') : '—'}`], [`Legislação: ${(prof && prof.lei) || '—'}`], []];
  T.push(['Pavimento', 'Cota (m)', 'Pé-direito (m)', 'Área fechada (m²)', 'Varandas (m²)', 'Não computável (m²)', 'Computável (m²)', 'Conta']);
  for (const L of x.levels) T.push([L.name, L.elevation == null ? '' : L.elevation / 1000, L.storey == null ? '' : L.storey / 1000, L.grossArea, L.balconyArea, L.nonComputable, L.computable, L.counts ? 'sim' : 'não']);
  T.push(['Total', '', '', r2(x.levels.reduce((s, L) => s + L.grossArea, 0)), r2(x.levels.reduce((s, L) => s + L.balconyArea, 0)), '', x.computableArea, '']);
  T.push([]);
  T.push(['Parâmetro', 'Projeto', 'Exigência', 'Situação', 'Cálculo', 'Fonte']);
  for (const r of rows) T.push([r.label, r.valueText, r.limitText, STATUS_LABEL[r.status], r.calc, r.ref]);
  return T;
}
