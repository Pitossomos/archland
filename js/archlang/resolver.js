// ArchLang — resolução geométrica de um pavimento (mundo):
// paredes derivadas, vãos hospedados, mobiliário posicionado, cotas, instâncias transformadas.
import {
  add, sub, mul, dot, cross, norm, dist, rightN, leftN, lerp, eqPt, bboxOf, rectPts, polygonArea,
  projectOnPolyline, cumLengths, pointAt, collinearPieces, mergePieces, chainSegments, offsetRing,
  pointInPolygon, projectOnSegment,
} from './geometry.js';
import { furnitureInfo } from './catalog.js';
import { compassMap } from './evaluator.js';

export function resolveWorld(world, settings, diags, opts = {}) {
  const R = {
    rooms: [...world.rooms], walls: [], openings: [], furniture: [], dims: [], columns: [...world.columns],
    stairs: [], elevators: [...world.elevators], escalators: [], roofs: [], voids: [], outdoors: [],
    fences: [...world.fences], routes: [...world.routes], sections: [...world.sections], keeps: [...world.keeps],
    connections: [], zones: { ...(world.zones || {}) }, instances: [],
  };
  const warn = (code, message, node) => diags.push({ severity: 'warning', code, message, line: node?.line || 0, col: node?.col || 0 });
  const error = (code, message, node) => diags.push({ severity: 'error', code, message, line: node?.line || 0, col: node?.col || 0 });

  // 1) instâncias (mundos fechados resolvidos no próprio referencial)
  for (const inst of world.instances) {
    const sub = resolveWorld(inst.world, settings, diags, { nested: true });
    const tr = transformResolved(sub, inst);
    R.instances.push({ name: inst.name, component: inst.component, at: inst.at, rotate: inst.rotate, mirror: inst.mirror });
    R.zones[inst.name] = inst.name;
    for (const k of ['rooms', 'walls', 'openings', 'furniture', 'dims', 'columns', 'stairs', 'elevators', 'escalators', 'voids', 'outdoors', 'fences', 'routes', 'sections', 'connections']) {
      R[k].push(...tr[k]);
    }
    for (const [z, l] of Object.entries(tr.zones)) R.zones[z] = l;
  }
  const roomById = new Map(R.rooms.map((r) => [r.id, r]));

  // 2) paredes explícitas
  for (const w of world.walls) {
    const wall = { ...w };
    if (w.between) {
      const runs = sharedRuns(roomById, w.between[0], w.between[1], w, error);
      if (!runs.length) { error('E_OPENING_NO_SHARED_WALL', `Os cômodos ${w.between[0]} e ${w.between[1]} não compartilham borda`, w); continue; }
      runs.sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b));
      wall.pts = [runs[0].a, runs[0].b];
      wall.closed = false;
      wall.arcs = [];
      wall.pair = [w.between[0], w.between[1]];
    } else if (w.around) {
      const ids = w.around.length ? w.around : world.rooms.map((r) => r.id);
      const rooms = ids.map((id) => roomById.get(id)).filter(Boolean);
      if (rooms.length !== ids.length) { error('E_UNKNOWN_ROOM', `around: cômodo desconhecido em [${ids.join(' ')}]`, w); continue; }
      const rings = unionRings(rooms);
      if (!rings.length) { error('E_WALL_AROUND', 'around não produziu contorno', w); continue; }
      rings.sort((a, b) => Math.abs(polygonArea(b.pts)) - Math.abs(polygonArea(a.pts)));
      wall.pts = rings[0].pts;
      wall.closed = true;
      wall.arcs = [];
    }
    R.walls.push(wall);
  }

  // 3) walls from rooms
  for (const wf of world.wfr) deriveWalls(wf, world, roomById, R, warn, error);

  // 4) dados de percurso das paredes
  for (const w of R.walls) prepWall(w);
  // prolongamento de extremidades livres que encostam em outra parede (une cantos em L)
  for (const w of R.walls) {
    if (w.closed || w.prepped === 'ext') continue;
    w.extStart = touchExt(w, w.pts[0], R.walls);
    w.extEnd = touchExt(w, w.pts[w.pts.length - 1], R.walls);
  }
  const wallById = new Map(R.walls.map((w) => [w.id, w]));

  // 5) vãos
  for (const o of world.openings) {
    try {
      const r = resolveOpening(o, R, roomById, wallById, settings, warn);
      if (r) R.openings.push(r);
    } catch (e) { error(e.code || 'E_OPENING', e.message, o); }
  }
  // cortes nas paredes
  for (const o of R.openings) {
    const w = wallById.get(o.wallId);
    if (w && !o.fromInstance) w.cuts.push([o.s - o.width / 2, o.s + o.width / 2]);
  }

  // 6) mobiliário
  for (const f of world.furniture) {
    try {
      const r = resolveFurniture(f, R, roomById, wallById, settings, warn);
      if (r) R.furniture.push(r);
    } catch (e) { error(e.code || 'E_FURN', e.message, f); }
  }

  // 7) cotas
  for (const d of world.dims) {
    try {
      const r = resolveDim(d, R, roomById, wallById, warn);
      if (r) R.dims.push(r);
    } catch (e) { error(e.code || 'E_DIM', e.message, d); }
  }

  // 8) escadas, escadas rolantes
  for (const s of world.stairs) R.stairs.push(resolveStair(s));
  for (const s of world.escalators) {
    const vertical = s.h >= s.w;
    const runDir = vertical ? (s.dir === 'up' ? [0, -1] : [0, 1]) : (s.dir === 'up' ? [-1, 0] : [1, 0]);
    R.escalators.push({ ...s, runDir });
  }

  // 9) voids, outdoors (resolve guarda-corpos em segmentos)
  for (const v of world.voids) R.voids.push({ ...v, railSegs: railSegments(v.pts, v.rail, v.shape) });
  for (const o of world.outdoors) {
    const out = { ...o, area: Math.abs(polygonArea(o.pts)) };
    if (o.kind === 'balcony') {
      if (o.rail) out.railSegs = railSegments(o.pts, o.rail, o.shape);
      else {
        out.railSegs = [];
        for (let i = 0; i < o.pts.length; i++) {
          const a = o.pts[i], b = o.pts[(i + 1) % o.pts.length];
          const m = lerp(a, b, 0.5);
          const hasWall = R.walls.some((w) => w.status !== 'demolish' && projectOnPolyline(m, w.run, w.cum).d <= w.t + 50);
          if (!hasWall) out.railSegs.push([a, b]);
        }
        const nearOpening = R.openings.some((op) => {
          const w = wallById.get(op.wallId);
          if (!w) return false;
          const c = pointAt(w.run, w.cum, op.s).pt;
          return o.pts.some((p, i) => projectOnSegment(c, p, o.pts[(i + 1) % o.pts.length]).d <= w.t + 10);
        });
        if (!nearOpening) warn('W_BALCONY_NO_DOOR', `A varanda '${o.label || o.id}' não tem porta ou vão a menos de uma espessura de parede`, o);
      }
    }
    R.outdoors.push(out);
  }

  // 10) telhado
  for (const r of world.roofs) {
    if (r.pts) { R.roofs.push({ pts: r.pts, line: r.line }); continue; }
    let wall;
    if (r.wall) wall = wallById.get(r.wall);
    else {
      const cands = R.walls.filter((w) => w.category === 'exterior' && w.closed && w.status !== 'demolish');
      if (cands.length > 1) warn('E_ROOF_AMBIGUOUS', 'Mais de uma parede exterior fechada; usando a primeira (indique wall <id>)', r);
      wall = cands[0];
    }
    if (!wall || !wall.closed) { error('E_ROOF_WALL', 'roof overhang precisa de uma parede exterior fechada (ou wall <id>)', r); continue; }
    if (wall.arcs && wall.arcs.length) { error('E_ROOF_CURVED', 'A parede tem arcos: escreva roof polygon (x,y)…', r); continue; }
    R.roofs.push({ pts: offsetRing(wall.pts, wall.t / 2 + r.overhang), overhang: r.overhang, line: r.line });
  }

  // 11) verificação de keep
  for (const k of R.keeps) checkKeep(k, R, roomById, wallById, settings, warn);

  // avisos de análise rápida
  if (!opts.nested) lintWorld(R, warn, opts);
  return R;
}

// ---------------------------------------------------------------------------
function roomEdges(room) {
  const pts = room.pts;
  const out = [];
  for (let i = 0; i < pts.length; i++) out.push({ a: pts[i], b: pts[(i + 1) % pts.length], owner: room.id });
  return out;
}

export function sharedRuns(roomById, aId, bId, node, error) {
  const A = roomById.get(aId), B = roomById.get(bId);
  if (!A || !B) {
    const miss = !A ? aId : bId;
    if (error) error('E_UNKNOWN_ROOM', `Cômodo '${miss}' não encontrado`, node);
    return [];
  }
  const pieces = collinearPieces([...roomEdges(A), ...roomEdges(B)]).filter((p) => p.owners.has(aId) && p.owners.has(bId));
  const merged = mergePieces(pieces, () => 'x');
  return merged.map((p) => orderRun(p.a, p.b));
}

function orderRun(a, b) {
  // início = menor x (ou menor y se vertical)
  if (Math.abs(a[0] - b[0]) > 0.5 ? a[0] > b[0] : a[1] > b[1]) return { a: b, b: a };
  return { a, b };
}

function unionRings(rooms) {
  const pieces = collinearPieces(rooms.flatMap(roomEdges)).filter((p) => p.owners.size === 1);
  const merged = mergePieces(pieces, () => 'b');
  return chainSegments(merged.map((p) => ({ a: p.a, b: p.b })));
}

function deriveWalls(wf, world, roomById, R, warn, error) {
  const rooms = world.rooms.filter((r) => !wf.except.includes(r.id));
  for (const id of wf.except) if (!roomById.has(id)) error('E_UNKNOWN_ROOM', `except: cômodo '${id}' não encontrado`, wf);
  const pieces = collinearPieces(rooms.flatMap(roomEdges));
  const ext = mergePieces(pieces.filter((p) => p.owners.size === 1), () => 'e');
  const partPieces = pieces.filter((p) => p.owners.size >= 2).map((p) => ({ ...p, pair: [...p.owners].sort() }));
  const parts = mergePieces(partPieces, (p) => p.pair.join('|'));
  let n = 0;
  const nextId = () => {
    let id;
    do { n++; id = `wall_r${R.walls.length + n}`; } while (R.walls.some((w) => w.id === id));
    return id;
  };
  const base = { status: wf.status, material: wf.material || 'poche', matScale: 1, matAngle: 0, height: null, zone: wf.zone, line: wf.line, col: wf.col, derived: true, arcs: [] };
  for (const ring of chainSegments(ext.map((p) => ({ a: p.a, b: p.b })))) {
    R.walls.push({ ...base, id: nextId(), category: 'exterior', t: wf.exterior, pts: ring.pts, closed: ring.closed });
  }
  const used = new Set();
  for (const p of parts) {
    const [a, b] = p.pair;
    const key = p.pair.join('|');
    const open = wf.open.find((o) => [o.a, o.b].sort().join('|') === key);
    const ov = wf.overrides.find((o) => [o.a, o.b].sort().join('|') === key);
    if (open) used.add(open);
    if (open && !open.width) {
      R.connections.push({ a, b, kind: 'open', line: open.line });
      continue;
    }
    const run = orderRun(p.a, p.b);
    const wall = { ...base, id: nextId(), category: 'partition', t: ov ? ov.thickness : wf.partition, pts: [run.a, run.b], closed: false, pair: [a, b] };
    R.walls.push(wall);
    if (open && open.width) {
      prepWall(wall);
      R.openings.push({
        id: open.id || `opening_${a}_${b}`, type: 'opening', kind: 'cased', width: open.width, wallId: wall.id, s: wall.length / 2,
        side: 1, hingeStart: true, t: wall.t, line: open.line, zone: wf.zone, rooms: [a, b],
      });
    }
  }
  for (const o of wf.open) if (!used.has(o)) warn('W_OPEN_NO_EDGE', `open between ${o.a} and ${o.b}: os cômodos não compartilham borda`, o);
}

function prepWall(w) {
  if (w.prepped) return;
  w.run = w.closed ? [...w.pts, w.pts[0]] : w.pts;
  w.cum = cumLengths(w.run);
  w.length = w.cum[w.cum.length - 1];
  w.cuts = w.cuts || [];
  w.extStart = 0; w.extEnd = 0;
  w.prepped = true;
}

function touchExt(w, p, walls) {
  let best = 0;
  for (const o of walls) {
    if (o === w || o.status === 'demolish') continue;
    const pr = projectOnPolyline(p, o.run, o.cum);
    if (pr && pr.d <= 1) {
      // só prolonga se a outra parede não for colinear com o trecho final (evita sobras)
      best = Math.max(best, o.t / 2);
    }
  }
  return best;
}

// ---------- vãos ----------
function findWallsByRef(ref, R, wallById) {
  if (wallById.has(ref)) return [wallById.get(ref)];
  const byCat = R.walls.filter((w) => w.category === ref && w.status !== 'demolish');
  return byCat;
}

function roomEdge(room, edge, settings) {
  if (room.shape === 'circle') { const e = new Error(`O cômodo circular '${room.id}' não tem bordas`); e.code = 'E_ROOM_NOT_RECTANGLE'; throw e; }
  let key = edge;
  if (['north', 'south', 'east', 'west'].includes(edge)) {
    const m = compassMap(settings.north.deg);
    key = m[edge];
  }
  if (room.shape === 'rect') {
    const { x, y, w, h } = room;
    const map = {
      top: [[x, y], [x + w, y]], bottom: [[x, y + h], [x + w, y + h]],
      left: [[x, y], [x, y + h]], right: [[x + w, y], [x + w, y + h]],
    };
    if (!map[key]) { const e = new Error(`Borda desconhecida '.${edge}' (use top, bottom, left, right)`); e.code = 'E_DATUM'; throw e; }
    return { a: map[key][0], b: map[key][1], key };
  }
  // polígono: o trecho mais externo daquele lado
  const b = bboxOf(room.pts);
  const cands = [];
  for (let i = 0; i < room.pts.length; i++) {
    const p = room.pts[i], q = room.pts[(i + 1) % room.pts.length];
    const horiz = Math.abs(p[1] - q[1]) < 0.5, vert = Math.abs(p[0] - q[0]) < 0.5;
    if (key === 'top' && horiz && Math.abs(p[1] - b.y0) < 0.5) cands.push([p, q]);
    if (key === 'bottom' && horiz && Math.abs(p[1] - b.y1) < 0.5) cands.push([p, q]);
    if (key === 'left' && vert && Math.abs(p[0] - b.x0) < 0.5) cands.push([p, q]);
    if (key === 'right' && vert && Math.abs(p[0] - b.x1) < 0.5) cands.push([p, q]);
  }
  if (!cands.length) { const e = new Error(`O polígono '${room.id}' não tem um trecho reto em .${edge}`); e.code = 'E_PLACE_POLY'; throw e; }
  cands.sort((u, v) => dist(v[0], v[1]) - dist(u[0], u[1]));
  const r = orderRun(cands[0][0], cands[0][1]);
  return { a: r.a, b: r.b, key };
}

function edgeWallThickness(a, b, R) {
  let t = 0;
  const d = norm(sub(b, a));
  const L = dist(a, b);
  for (const w of R.walls) {
    if (w.status === 'demolish') continue;
    for (let i = 1; i < w.run.length; i++) {
      const p = w.run[i - 1], q = w.run[i];
      const dd = norm(sub(q, p));
      if (Math.abs(cross(d, dd)) > 1e-3) continue;
      if (Math.abs(cross(d, sub(p, a))) > 2) continue;
      const t0 = dot(sub(p, a), d), t1 = dot(sub(q, a), d);
      const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
      if (hi > 1 && lo < L - 1) t = Math.max(t, w.t);
    }
  }
  return t;
}

function wallOnEdge(a, b, center, R, preferExterior) {
  const d = norm(sub(b, a));
  let best = null;
  for (const w of R.walls) {
    if (w.status === 'demolish') continue;
    for (let i = 1; i < w.run.length; i++) {
      const p = w.run[i - 1], q = w.run[i];
      const dd = norm(sub(q, p));
      if (Math.abs(cross(d, dd)) > 1e-3) continue;
      const off = Math.abs(cross(d, sub(p, a)));
      if (off > Math.max(2, w.t / 2)) continue;
      const pr = projectOnSegment(center, p, q);
      if (pr.t <= 0 && dist(center, p) > 1 || pr.t >= 1 && dist(center, q) > 1) continue;
      const score = off + (preferExterior && w.category !== 'exterior' ? 1000 : 0);
      if (!best || score < best.score) best = { w, score };
    }
  }
  return best ? best.w : null;
}

function posAlong(pos, a, b, L, width, R, settings, axisOfEdge) {
  // devolve a distância do centro do vão a partir de 'a'
  switch (pos.k) {
    case 'center': return L / 2;
    case 'pct': return (pos.v / 100) * L;
    case 'abs': return pos.v;
    case 'from':
      if (pos.from === 'start') return pos.v;
      if (pos.from === 'end') return L - pos.v;
      if (pos.from === 'datum') {
        const ax = pos.datum.axis === 'x' ? 0 : 1;
        const d = norm(sub(b, a));
        if (Math.abs(d[ax]) < 0.5) {
          const e = new Error(`O datum ${pos.datum.ref} é paralelo a esta borda; use um datum que cruze a borda`); e.code = 'E_OPENING_HOST_AMBIGUOUS'; throw e;
        }
        const tDatum = (pos.datum.value - a[ax]) / d[ax];
        // mede para dentro do trecho
        return tDatum <= L / 2 ? tDatum + pos.v : tDatum - pos.v;
      }
      return pos.v;
    case 'axis': {
      const ax = pos.axis === 'x' ? 0 : 1;
      const d = norm(sub(b, a));
      if (Math.abs(d[ax]) < 0.5) { const e = new Error(`O eixo ${pos.label} é paralelo a esta borda`); e.code = 'E_AXIS'; throw e; }
      return (pos.value - a[ax]) / d[ax];
    }
    case 'corner': {
      const ax = pos.datum.axis === 'x' ? 0 : 1;
      const d = norm(sub(b, a));
      const tCorner = (pos.datum.value - a[ax]) / d[ax];
      // espessura da parede perpendicular naquele canto
      const roomEdgeKey = pos.datum.edge;
      const room = pos.room;
      let tp = 0;
      if (room) {
        const e = roomEdge(room, roomEdgeKey, settings);
        tp = edgeWallThickness(e.a, e.b, R);
      }
      return tCorner <= L / 2 ? tCorner - tp / 2 + width / 2 : tCorner + tp / 2 - width / 2;
    }
  }
  return L / 2;
}

function resolveOpening(o, R, roomById, wallById, settings, warn) {
  let wall = null, s = 0, center = null;
  const p = o.place;
  if (p.k === 'at') {
    let cands = o.wall ? findWallsByRef(o.wall, R, wallById) : R.walls.filter((w) => w.status !== 'demolish');
    if (o.wall && !cands.length) { const e = new Error(`Parede '${o.wall}' não encontrada`); e.code = 'E_UNKNOWN_WALL'; throw e; }
    let best = null;
    for (const w of cands) {
      const pr = projectOnPolyline(p.pt, w.run, w.cum);
      if (pr && (!best || pr.d < best.pr.d)) best = { w, pr };
    }
    if (!best) { const e = new Error('Nenhuma parede para hospedar o vão'); e.code = 'E_OPENING_NO_WALL'; throw e; }
    wall = best.w; s = best.pr.s;
    if (best.pr.d > wall.t / 2 + 1) warn(o.type === 'window' ? 'W_WINDOW_OFF_WALL' : 'W_DOOR_OFF_WALL', `${o.type} ${o.id} está a ${Math.round(best.pr.d)} mm do eixo da parede ${wall.id}`, o);
  } else if (p.k === 'on') {
    const ws = wallById.has(p.ref) ? [wallById.get(p.ref)] : null;
    if (ws) {
      wall = ws[0];
      if (wall.status === 'demolish') { const e = new Error(`A parede '${wall.id}' será demolida e não pode receber vãos`); e.code = 'E_OPENING_ON_DEMOLISHED_WALL'; throw e; }
      s = posOnWall(p.pos, wall, o, R, settings);
    } else {
      const parts = p.ref.split('.');
      const edge = parts[parts.length - 1];
      const roomId = parts.slice(0, -1).join('.');
      const room = roomById.get(roomId);
      if (room && ['top', 'bottom', 'left', 'right', 'north', 'south', 'east', 'west'].includes(edge)) {
        const e = roomEdge(room, edge, settings);
        const L = dist(e.a, e.b);
        const pos = { ...p.pos };
        if (pos.k === 'corner') pos.room = roomById.get(pos.datum.ref.split('.').slice(0, -1).join('.'));
        const t = posAlong(pos, e.a, e.b, L, o.width, R, settings);
        center = lerp(e.a, e.b, t / L);
        wall = wallOnEdge(e.a, e.b, center, R, true);
        if (!wall) { const er = new Error(`Não há parede sobre ${p.ref} para hospedar ${o.type} ${o.id}`); er.code = 'E_OPENING_NO_WALL'; throw er; }
        s = projectOnPolyline(center, wall.run, wall.cum).s;
      } else {
        const cands = findWallsByRef(p.ref, R, wallById);
        if (!cands.length) {
          const e = new Error(`'${p.ref}' não é parede, categoria de parede nem borda de cômodo`); e.code = 'E_UNKNOWN_WALL'; throw e;
        }
        if (cands.length > 1) {
          const closed = cands.filter((w) => w.closed);
          wall = closed.length === 1 ? closed[0] : cands[0];
          if (closed.length !== 1) warn('W_WALL_AMBIGUOUS', `'${p.ref}' casa com ${cands.length} paredes; usando ${wall.id}`, o);
        } else wall = cands[0];
        s = posOnWall(p.pos, wall, o, R, settings);
      }
    }
  } else if (p.k === 'between') {
    const runs = sharedRuns(roomById, p.a, p.b, o);
    if (!runs.length) {
      const miss = !roomById.has(p.a) ? p.a : !roomById.has(p.b) ? p.b : null;
      const e = new Error(miss ? `Cômodo '${miss}' não encontrado` : `${p.a} e ${p.b} não compartilham parede`); e.code = miss ? 'E_UNKNOWN_ROOM' : 'E_OPENING_NO_SHARED_WALL'; throw e;
    }
    let run = runs[0];
    const pos = p.pos || { k: 'center' };
    if (runs.length > 1) {
      if (pos.k === 'from' && pos.from === 'datum') {
        const ax = pos.datum.axis === 'x' ? 0 : 1;
        const hit = runs.find((r) => {
          const d = norm(sub(r.b, r.a));
          return Math.abs(d[ax]) > 0.5 && (Math.abs(r.a[ax] - pos.datum.value) < 1 || Math.abs(r.b[ax] - pos.datum.value) < 1);
        });
        if (hit) run = hit;
      } else {
        runs.sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b));
        run = runs[0];
        warn('E_OPENING_HOST_AMBIGUOUS', `${p.a} e ${p.b} compartilham ${runs.length} trechos; usando o mais longo (indique 'at <mm> from <cômodo>.<borda>')`, o);
      }
    }
    const L = dist(run.a, run.b);
    const t = posAlong(pos, run.a, run.b, L, o.width, R, settings);
    center = lerp(run.a, run.b, t / L);
    wall = wallOnEdge(run.a, run.b, center, R, false);
    if (!wall) { const e = new Error(`Não há parede entre ${p.a} e ${p.b} (talvez 'open between' a tenha removido)`); e.code = 'E_OPENING_NO_SHARED_WALL'; throw e; }
    s = projectOnPolyline(center, wall.run, wall.cum).s;
  }
  if (!wall) return null;
  if (s - o.width / 2 < -1 || s + o.width / 2 > wall.length + 1) {
    warn('W_OPENING_PAST_WALL', `${o.type} ${o.id} ultrapassa a extremidade da parede ${wall.id}`, o);
  }
  const at = pointAt(wall.run, wall.cum, s);
  const nR = rightN(at.dir);
  const probe = wall.t / 2 + 250;
  const pR = add(at.pt, mul(nR, probe)), pL = sub(at.pt, mul(nR, probe));
  const roomAt = (pt) => R.rooms.find((r) => pointInPolygon(pt, r.pts));
  const rR = roomAt(pR), rL = roomAt(pL);
  const rooms = [rL && rL.id, rR && rR.id].filter(Boolean);
  let side = 1;
  const sw = o.swing;
  if (o.type === 'door') {
    if (sw === 'in') side = 1;
    else if (sw === 'out') side = -1;
    else if (sw === 'inward' || sw === 'outward') {
      if (!!rR === !!rL) {
        warn('E_SWING_SIDE', `swing ${sw}: a parede ${wall.id} tem piso ${rR ? 'nos dois lados' : 'em nenhum lado'}; use swing into <cômodo>`, o);
        side = 1;
      } else side = (rR ? 1 : -1) * (sw === 'inward' ? 1 : -1);
    } else if (sw && sw.into) {
      if (rR && rR.id === sw.into) side = 1;
      else if (rL && rL.id === sw.into) side = -1;
      else {
        const tgt = roomById.get(sw.into);
        if (!tgt) { const e = new Error(`swing into: cômodo '${sw.into}' não encontrado`); e.code = 'E_UNKNOWN_ROOM'; throw e; }
        const c = [tgt.x + tgt.w / 2, tgt.y + tgt.h / 2];
        side = dot(sub(c, at.pt), nR) >= 0 ? 1 : -1;
      }
    }
  } else if (o.type === 'window') {
    // folhas abrem para o lado sem piso (exterior)
    side = rR && !rL ? -1 : 1;
  }
  if (o.type === 'door' && Math.min(s - o.width / 2, wall.length - (s + o.width / 2)) < wall.t && !wall.closed) {
    warn('W_DOOR_NEAR_CORNER', `A porta ${o.id} está a menos de uma espessura de parede da extremidade de ${wall.id}`, o);
  }
  return {
    ...o, wallId: wall.id, s, t: wall.t, side, hingeStart: o.hinge !== 'right', rooms,
    exterior: !(rR && rL), center: at.pt, dir: at.dir,
  };
}

function posOnWall(pos, wall, o, R, settings) {
  const L = wall.length;
  pos = pos || { k: 'center' };
  switch (pos.k) {
    case 'center': return L / 2;
    case 'pct': return (pos.v / 100) * L;
    case 'abs': return pos.v;
    case 'from':
      if (pos.from === 'start') return pos.v;
      if (pos.from === 'end') return L - pos.v;
      // datum: posição do cruzamento + v
      return crossingS(wall, pos.datum.axis, pos.datum.value) + pos.v;
    case 'axis': return crossingS(wall, pos.axis, pos.value);
    case 'corner': return crossingS(wall, pos.datum.axis, pos.datum.value) - o.width / 2;
  }
  return L / 2;
}

function crossingS(wall, axis, value) {
  const ax = axis === 'x' ? 0 : 1;
  for (let i = 1; i < wall.run.length; i++) {
    const p = wall.run[i - 1], q = wall.run[i];
    const lo = Math.min(p[ax], q[ax]), hi = Math.max(p[ax], q[ax]);
    if (value >= lo - 0.5 && value <= hi + 0.5 && Math.abs(q[ax] - p[ax]) > 0.5) {
      const t = (value - p[ax]) / (q[ax] - p[ax]);
      return wall.cum[i - 1] + t * (wall.cum[i] - wall.cum[i - 1]);
    }
  }
  const e = new Error(`A parede ${wall.id} não cruza a coordenada ${axis}=${value}`); e.code = 'E_AXIS'; throw e;
}

// ---------- mobiliário ----------
const BACK = (deg) => { const r = (deg * Math.PI) / 180; return [Math.sin(r), -Math.cos(r)]; };
const angleFromBack = (b) => ((Math.atan2(b[0], -b[1]) * 180) / Math.PI + 360) % 360;

function resolveFurniture(f, R, roomById, wallById, settings, warn) {
  const info = furnitureInfo(f.category);
  let along = info ? info.along : 0, depth = info ? info.depth : 0;
  let rot = f.rotate != null ? ((f.rotate % 360) + 360) % 360 : null;
  let center;
  const p = f.place;
  let room = f.inRoom ? roomById.get(f.inRoom) : null;
  const facingRot = () => {
    if (!f.facing) return null;
    const tgt = findTarget(f.facing, R, roomById);
    if (!tgt) { const e = new Error(`facing: '${f.facing}' não encontrado`); e.code = 'E_FACING_MISS'; throw e; }
    return tgt;
  };
  if (p.k === 'at') {
    if (rot == null) rot = 0;
    let W, H;
    if (f.size) {
      [W, H] = f.size;
      if (rot % 180 === 0) { along = W; depth = H; } else { along = H; depth = W; }
    } else {
      [W, H] = rot % 180 === 0 ? [along, depth] : [depth, along];
    }
    center = [p.pt[0] + W / 2, p.pt[1] + H / 2];
    const tgt = facingRot();
    if (tgt) rot = rotToward(center, tgt);
  } else if (p.k === 'in') {
    room = roomById.get(p.room);
    if (!room) { const e = new Error(`Cômodo '${p.room}' não encontrado`); e.code = 'E_UNKNOWN_ROOM'; throw e; }
    const a = p.anchor || 'center';
    if (f.flush && (p.centered || a === 'center')) { const e = new Error('flush exige uma borda ancorada (não vale com centered/anchor center)'); e.code = 'E_FURN_FLUSH'; throw e; }
    const derived = rot == null && !f.facing;
    if (derived) {
      rot = a.startsWith('top') ? 0 : a.startsWith('bottom') ? 180 : a === 'left' ? 270 : a === 'right' ? 90 : 0;
      if (info && info.free && !f.size) rot = 0;
    }
    if (f.size) {
      if (derived) [along, depth] = f.size;
      else if (rot % 180 === 0) [along, depth] = f.size;
      else [depth, along] = f.size;
    }
    let [W, H] = rot % 180 === 0 ? [along, depth] : [depth, along];
    const ins = (edge) => {
      let v = f.inset || 0;
      if (f.flush && room.shape !== 'circle') {
        const e = roomEdge(room, edge, settings);
        v += edgeWallThickness(e.a, e.b, R) / 2;
      }
      return v;
    };
    const x0 = room.x, y0 = room.y, x1 = room.x + room.w, y1 = room.y + room.h;
    let x = (x0 + x1) / 2 - W / 2, y = (y0 + y1) / 2 - H / 2;
    if (a.includes('left')) x = x0 + ins('left');
    if (a.includes('right')) x = x1 - ins('right') - W;
    if (a.startsWith('top')) y = y0 + ins('top');
    if (a.startsWith('bottom')) y = y1 - ins('bottom') - H;
    center = [x + W / 2, y + H / 2];
    const tgt = facingRot();
    if (tgt) {
      rot = rotToward(center, tgt);
      [W, H] = rot % 180 === 0 ? [along, depth] : [depth, along];
    }
  } else if (p.k === 'againstWall' || p.k === 'againstEdge') {
    if (f.rotate != null) { const e = new Error('rotate não vale com against (a rotação vem da parede)'); e.code = 'E_FURN_AGAINST'; throw e; }
    if (f.size) [along, depth] = f.size;
    let a, b, t, sideSign;
    if (p.k === 'againstWall') {
      let ws = findWallsByRef(p.ref, R, wallById);
      if (!ws.length) { const e = new Error(`Parede '${p.ref}' não encontrada`); e.code = 'E_FURN_AGAINST'; throw e; }
      if (ws.length > 1 && room) {
        const c = [room.x + room.w / 2, room.y + room.h / 2];
        ws = ws.slice().sort((u, v) => projectOnPolyline(c, u.run, u.cum).d - projectOnPolyline(c, v.run, v.cum).d);
      }
      const w = ws[0];
      if (w.arcs && w.arcs.length) { const e = new Error('against wall numa parede curva: use at + rotate'); e.code = 'E_FURN_AGAINST'; throw e; }
      t = w.t;
      const segs = [];
      for (let i = 1; i < w.run.length; i++) segs.push([w.run[i - 1], w.run[i]]);
      let si = 0;
      if (f.segment && f.segment.n != null) si = f.segment.n;
      else if (f.segment && f.segment.containing) {
        const parts = f.segment.containing.split('.');
        const rr = roomById.get(parts.slice(0, -1).join('.'));
        const e = rr && roomEdge(rr, parts[parts.length - 1], settings);
        si = e ? segs.findIndex(([u, v]) => Math.abs(cross(norm(sub(v, u)), sub(e.a, u))) < 2 && Math.abs(cross(norm(sub(v, u)), norm(sub(e.b, e.a)))) < 1e-3) : -1;
      } else if (f.segment && f.segment.dir) {
        const m = compassMap(settings.north.deg);
        const want = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }[m[f.segment.dir]];
        const area = polygonArea(w.pts);
        si = segs.findIndex(([u, v]) => { const d = norm(sub(v, u)); const out = area > 0 ? leftN(d) : rightN(d); return dot(out, want) > 0.9; });
      } else if (segs.length > 1) {
        if (room) {
          const c = [room.x + room.w / 2, room.y + room.h / 2];
          si = segs.map((s, i) => [projectOnSegment(c, s[0], s[1]).d, i]).sort((x, y) => x[0] - y[0])[0][1];
        } else si = segs.map((s, i) => [dist(s[0], s[1]), i]).sort((x, y) => y[0] - x[0])[0][1];
      }
      if (si < 0 || si >= segs.length) { const e = new Error('segment não seleciona exatamente um trecho da parede'); e.code = 'E_SEGMENT_SELECT'; throw e; }
      [a, b] = segs[si];
      const d = norm(sub(b, a));
      if (f.side) sideSign = f.side === 'right' ? 1 : -1;
      else if (room) sideSign = cross(d, sub([room.x + room.w / 2, room.y + room.h / 2], a)) >= 0 ? 1 : -1;
      else sideSign = 1;
    } else {
      const parts = p.ref.split('.');
      const rr = roomById.get(parts.slice(0, -1).join('.'));
      if (!rr) { const e = new Error(`Cômodo '${parts.slice(0, -1).join('.')}' não encontrado`); e.code = 'E_UNKNOWN_ROOM'; throw e; }
      room = room || rr;
      const e = roomEdge(rr, parts[parts.length - 1], settings);
      a = e.a; b = e.b;
      t = edgeWallThickness(a, b, R);
      const d = norm(sub(b, a));
      sideSign = cross(d, sub([rr.x + rr.w / 2, rr.y + rr.h / 2], a)) >= 0 ? 1 : -1;
    }
    const d = norm(sub(b, a));
    const n = sideSign > 0 ? rightN(d) : leftN(d);
    const off = f.offset != null ? f.offset : dist(a, b) / 2;
    const P = add(a, mul(d, off));
    center = add(P, mul(n, t / 2 + depth / 2));
    rot = angleFromBack(mul(n, -1));
    rot = Math.round(rot * 1e6) / 1e6;
  }
  if (rot == null) rot = 0;
  // retângulo em planta
  const corners = [[-along / 2, -depth / 2], [along / 2, -depth / 2], [along / 2, depth / 2], [-along / 2, depth / 2]].map((q) => add(center, rotPt(q, rot)));
  const bb = bboxOf(corners);
  if (!room) room = R.rooms.find((r) => pointInPolygon(center, r.pts)) || null;
  return {
    id: f.id, explicitId: f.explicitId, category: f.category, family: info ? info.family : 'generic', catalogued: !!info, label: f.label,
    center, along, depth, rot, mirror: f.mirror, rect: { x: bb.x0, y: bb.y0, w: bb.x1 - bb.x0, h: bb.y1 - bb.y0 }, corners,
    room: room ? room.id : null, zone: f.zone, line: f.line, col: f.col, clearFront: f.clearFront, clearSides: f.clearSides,
  };
}

export function rotPt(q, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return [q[0] * c - q[1] * s, q[0] * s + q[1] * c];
}

function rotToward(c, tgt) {
  const v = sub(tgt, c);
  // frente (oposta às costas): rot 0 → sul
  const opts = [[0, [0, 1]], [90, [-1, 0]], [180, [0, -1]], [270, [1, 0]]];
  opts.sort((a, b) => dot(b[1], v) - dot(a[1], v));
  return opts[0][0];
}

function findTarget(id, R, roomById) {
  const r = roomById.get(id);
  if (r) return [r.x + r.w / 2, r.y + r.h / 2];
  const f = R.furniture.find((x) => x.id === id);
  if (f) return f.center;
  const o = R.openings.find((x) => x.id === id);
  if (o) return o.center;
  return null;
}

// ---------- cotas ----------
function resolveDim(d, R, roomById, wallById, warn) {
  if (d.mode === 'radius') {
    const w = wallById.get(d.ref);
    if (!w || !w.arcs || !w.arcs.length) { const e = new Error(`dim radius: a parede '${d.ref}' não tem arco`); e.code = 'E_DIM_CURVE'; throw e; }
    const arc = w.arcs[d.segment || 0];
    if (!arc) { const e = new Error(`dim radius: segmento ${d.segment} inexistente`); e.code = 'E_DIM_CURVE'; throw e; }
    const mid = w.pts[Math.round((arc.startIdx + arc.endIdx) / 2)];
    return { kind: 'radius', center: arc.center, to: mid, r: arc.r, text: d.text, line: d.line };
  }
  if (d.mode === 'diameter') {
    const r = roomById.get(d.ref);
    if (!r || r.shape !== 'circle') { const e = new Error(`dim diameter: '${d.ref}' não é um cômodo circular`); e.code = 'E_DIM_CURVE'; throw e; }
    return { kind: 'diameter', center: r.circle.c, r: r.circle.r, text: d.text, line: d.line };
  }
  let a = d.a, b = d.b;
  if (d.mode === 'faces' || d.mode === 'clear') {
    const u = norm(sub(b, a));
    const tAt = (p) => {
      let t = 0;
      for (const w of R.walls) {
        if (w.status === 'demolish') continue;
        const pr = projectOnPolyline(p, w.run, w.cum);
        if (pr && pr.d <= 1) t = Math.max(t, w.t);
      }
      return t;
    };
    const ta = tAt(a), tb = tAt(b);
    const k = d.mode === 'faces' ? 1 : -1;
    a = sub(a, mul(u, (k * ta) / 2));
    b = add(b, mul(u, (k * tb) / 2));
  }
  return { kind: 'linear', a, b, offset: d.offset, text: d.text, line: d.line };
}

// ---------- escadas ----------
function resolveStair(s) {
  if (s.pieces) {
    const pieces = s.pieces.map((p) => ({ ...p }));
    const pts = pieces.map((p) => [p.x + p.w / 2, p.y + p.h / 2]);
    const b = bboxOf(pieces.flatMap((p) => rectPts(p.x, p.y, p.w, p.h)));
    // direção de cada lance: do centro anterior ao próximo
    pieces.forEach((p, i) => {
      const prev = pts[i - 1] || null, next = pts[i + 1] || null;
      let d;
      if (next && prev) d = norm(sub(next, prev));
      else if (next) d = norm(sub(next, pts[i]));
      else if (prev) d = norm(sub(pts[i], prev));
      else d = p.h >= p.w ? [0, -1] : [-1, 0];
      if (p.kind === 'flight') d = Math.abs(d[0]) > Math.abs(d[1]) ? [Math.sign(d[0]), 0] : [0, Math.sign(d[1])];
      p.runDir = d;
    });
    if (s.dir === 'down') { /* a seta indica o sentido de subida declarado; mantemos a ordem */ }
    return { ...s, pieces, path: pts, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, turning: true };
  }
  const vertical = s.h >= s.w;
  const runDir = vertical ? (s.dir === 'up' ? [0, -1] : [0, 1]) : (s.dir === 'up' ? [-1, 0] : [1, 0]);
  return { ...s, runDir, width: s.width || (vertical ? s.w : s.h) };
}

function railSegments(pts, rail, shape) {
  if (!rail || !rail.length) return [];
  const segs = [];
  const all = rail.includes('all');
  if (rail.includes('none')) return [];
  if (shape === 'rect') {
    const [p0, p1, p2, p3] = pts;
    const map = { top: [p0, p1], right: [p1, p2], bottom: [p2, p3], left: [p3, p0] };
    for (const k of all ? Object.keys(map) : rail) if (map[k]) segs.push(map[k]);
  } else {
    for (let i = 0; i < pts.length; i++) {
      if (all || rail.includes(String(i))) segs.push([pts[i], pts[(i + 1) % pts.length]]);
    }
  }
  return segs;
}

// ---------- keep ----------
function datumValue(term, R, roomById, wallById, settings) {
  if (term.axis) {
    const ax = settings.axes && settings.axes.labels[term.axis];
    if (!ax) return null;
    return { v: ax.pos, axis: ax.axis };
  }
  const parts = term.ref.split('.');
  if (parts.length >= 2) {
    const room = roomById.get(parts.slice(0, -1).join('.'));
    const key = parts[parts.length - 1];
    if (room) {
      const m = { top: [room.y, 'y'], bottom: [room.y + room.h, 'y'], left: [room.x, 'x'], right: [room.x + room.w, 'x'], cx: [room.x + room.w / 2, 'x'], cy: [room.y + room.h / 2, 'y'] }[key];
      if (m) return { v: m[0], axis: m[1] };
    }
  }
  const w = wallById.get(term.ref);
  if (w && w.pts.length === 2) {
    const [a, b] = w.pts;
    if (Math.abs(a[0] - b[0]) < 0.5) return { v: a[0], axis: 'x' };
    if (Math.abs(a[1] - b[1]) < 0.5) return { v: a[1], axis: 'y' };
  }
  const c = R.columns.find((x) => x.id === term.ref);
  if (c) return { v: c.x + c.w / 2, axis: 'x', vy: c.y + c.h / 2 };
  return null;
}

function checkKeep(k, R, roomById, wallById, settings, warn) {
  const fail = (msg) => {
    const code = k.strength === 'hard' ? 'W_KEEP_VIOLATED' : k.strength === 'soft' ? 'W_KEEP_SOFT' : 'I_KEEP_ADVISORY';
    warn(code, msg, k);
    k.ok = false;
  };
  k.ok = true;
  const dv = (t) => datumValue(t, R, roomById, wallById, settings);
  if (k.form === 'align') {
    const vals = k.terms.map(dv);
    if (vals.some((v) => !v)) return fail('keep align: datum desconhecido');
    const off = vals.map((v) => v.v - vals[0].v);
    if (off.some((o) => Math.abs(o) > 0.5)) fail(`keep align violado: desvios ${off.map((o) => Math.round(o)).join(', ')} mm`);
  } else if (k.form === 'equal') {
    const ms = k.ids.map((id) => { const r = roomById.get(id); return r ? (k.measure === 'width' ? r.w : r.h) : null; });
    if (ms.some((m) => m == null)) return fail('keep equal: cômodo desconhecido');
    if (ms.some((m) => Math.abs(m - ms[0]) > 0.5)) fail(`keep equal ${k.measure} violado: ${ms.join(' / ')} mm`);
  } else if (k.form === 'offset') {
    const x = dv(k.x), d = dv(k.d);
    if (!x || !d) return fail('keep offset: datum desconhecido');
    const r = x.v - d.v - k.mmv;
    if (Math.abs(r) > 0.5) fail(`keep offset violado em ${Math.round(r)} mm`);
  } else if (k.form === 'fixed') {
    const d = dv(k.d);
    if (!d) return fail('keep fixed: datum desconhecido');
    if (Math.abs(d.v - k.mmv) > 0.5) fail(`keep fixed violado: ${Math.round(d.v)} ≠ ${k.mmv}`);
  } else if (k.form === 'min') {
    const r = roomById.get(k.room);
    if (!r) return fail('keep min clear: cômodo desconhecido');
    const span = Math.min(r.w, r.h);
    if (span < k.mmv) fail(`keep min clear violado: vão livre ${Math.round(span)} < ${k.mmv} mm`);
  } else if (k.form === 'on') {
    const ax = settings.axes && settings.axes.labels[k.axis];
    if (!ax) return fail(`keep on axis: eixo ${k.axis} desconhecido`);
    const t = dv({ ref: k.target });
    if (!t) return fail(`keep on axis: '${k.target}' desconhecido`);
    const v = ax.axis === 'x' ? (t.axis === 'x' ? t.v : null) : (t.vy != null ? t.vy : t.axis === 'y' ? t.v : null);
    if (v == null || Math.abs(v - ax.pos) > 0.5) fail(`keep on axis ${k.axis} violado para ${k.target}`);
  }
}

// ---------- lint rápido ----------
function lintWorld(R, warn, opts = {}) {
  const rooms = R.rooms;
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i], b = rooms[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 10 && oy > 10 && a.shape === 'rect' && b.shape === 'rect') warn('W_ROOM_OVERLAP', `Os cômodos ${a.id} e ${b.id} se sobrepõem`, b);
    }
  }
  for (const r of rooms) {
    if (r.uses.includes('bedroom')) {
      const hasWin = R.openings.some((o) => o.type === 'window' && o.rooms && o.rooms.includes(r.id));
      if (!hasWin) warn('W_BEDROOM_NO_WINDOW', `O quarto '${r.label || r.id}' não tem janela`, r);
    }
  }
  const wallCat = new Map(R.walls.map((w) => [w.id, w.category]));
  const isEntrance = (o) => o.type !== 'window' && (o.exterior || wallCat.get(o.wallId) === 'exterior');
  if (opts.lowest !== false && rooms.length && R.walls.length && !R.openings.some(isEntrance)) {
    warn('W_NO_ENTRANCE', 'Nenhuma porta ou vão em parede externa (entrada)', rooms[0]);
  }
}

// ---------- transformação de instâncias ----------
function transformResolved(r, inst) {
  const mx = inst.mirror === 'x' ? -1 : 1, my = inst.mirror === 'y' ? -1 : 1;
  const mirrored = !!inst.mirror;
  const rot = inst.rotate || 0;
  const T = (p) => add(inst.at, rotPt([p[0] * mx, p[1] * my], rot));
  const V = (v) => rotPt([v[0] * mx, v[1] * my], rot);
  const P = (id) => (id ? `${inst.name}.${id}` : id);
  const Z = (z) => (z ? `${inst.name}.${z}` : inst.name);
  const rectT = (o) => { const c = rectPts(o.x, o.y, o.w, o.h).map(T); const b = bboxOf(c); return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; };
  const fixRing = (pts) => { const q = pts.map(T); return mirrored ? q.reverse() : q; };
  const out = { zones: {} };
  for (const [z, l] of Object.entries(r.zones)) out.zones[Z(z)] = l;
  out.rooms = r.rooms.map((x) => {
    const y = { ...x, id: P(x.id), zone: Z(x.zone), instance: inst.name, component: inst.component };
    if (x.labelAt) y.labelAt = T(x.labelAt);
    if (x.shape === 'circle') y.circle = { c: T(x.circle.c), r: x.circle.r };
    y.pts = fixRing(x.pts);
    const b = bboxOf(y.pts);
    Object.assign(y, { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });
    return y;
  });
  out.walls = r.walls.map((w) => {
    const y = { ...w, id: P(w.id), zone: Z(w.zone), pts: w.pts.map(T), arcs: (w.arcs || []).map((a) => ({ ...a, center: T(a.center) })), cuts: [...w.cuts] };
    y.run = w.run.map(T);
    y.cum = cumLengths(y.run);
    y.pair = w.pair ? w.pair.map(P) : null;
    y.mirrored = mirrored ? !w.mirrored : !!w.mirrored;
    return y;
  });
  out.openings = r.openings.map((o) => ({
    ...o, id: P(o.id), wallId: P(o.wallId), side: mirrored ? -o.side : o.side, rooms: (o.rooms || []).map(P), zone: Z(o.zone),
    center: o.center ? T(o.center) : null, dir: o.dir ? V(o.dir) : null, fromInstance: true,
  }));
  out.furniture = r.furniture.map((f) => {
    let ang = f.rot;
    if (inst.mirror === 'x') ang = (360 - ang) % 360;
    if (inst.mirror === 'y') ang = (540 - ang) % 360;
    ang = (ang + rot) % 360;
    const corners = f.corners.map(T);
    const b = bboxOf(corners);
    return { ...f, id: P(f.id), center: T(f.center), rot: ang, mirror: mirrored ? !f.mirror : f.mirror, corners, rect: { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }, room: P(f.room), zone: Z(f.zone) };
  });
  out.dims = r.dims.map((d) => {
    if (d.kind === 'linear') return { ...d, a: T(d.a), b: T(d.b), offset: mirrored ? -d.offset : d.offset };
    if (d.kind === 'radius') return { ...d, center: T(d.center), to: T(d.to) };
    return { ...d, center: T(d.center) };
  });
  out.columns = r.columns.map((c) => ({ ...c, id: P(c.id), ...rectT(c) }));
  out.elevators = r.elevators.map((c) => ({ ...c, id: P(c.id), ...rectT(c) }));
  out.escalators = r.escalators.map((c) => ({ ...c, id: P(c.id), ...rectT(c), runDir: V(c.runDir) }));
  out.stairs = r.stairs.map((s) => {
    if (s.pieces) {
      const pieces = s.pieces.map((p) => ({ ...p, ...rectT(p), runDir: V(p.runDir) }));
      return { ...s, id: P(s.id), pieces, path: s.path.map(T), ...rectT(s) };
    }
    return { ...s, id: P(s.id), ...rectT(s), runDir: V(s.runDir) };
  });
  out.voids = r.voids.map((v) => ({ ...v, id: P(v.id), pts: v.pts.map(T), railSegs: v.railSegs.map((sg) => sg.map(T)) }));
  out.outdoors = r.outdoors.map((o) => ({ ...o, id: P(o.id), pts: o.pts.map(T), railSegs: (o.railSegs || []).map((sg) => sg.map(T)), zone: Z(o.zone) }));
  out.fences = r.fences.map((f) => ({ ...f, id: P(f.id), pts: f.pts.map(T) }));
  out.routes = r.routes.map((f) => ({ ...f, id: P(f.id), pts: f.pts.map(T) }));
  out.sections = r.sections.map((s) => ({ ...s, a: T(s.a), b: T(s.b) }));
  out.connections = r.connections.map((c) => ({ ...c, a: P(c.a), b: P(c.b) }));
  return out;
}
