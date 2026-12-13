// ArchLang — fatos semânticos do plano (equivalente ao `describe --json`):
// cômodos, áreas, paredes, vãos, adjacências, zonas, terreno, alturas. Base para quantitativos futuros.
import { polygonArea, polygonPerimeter, dist, norm, sub, cross, dot, collinearPieces, mergePieces, bboxOf } from './geometry.js';
import { compassMap } from './evaluator.js';

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

function edgeThickness(a, b, walls) {
  let t = 0;
  const d = norm(sub(b, a));
  const L = dist(a, b);
  for (const w of walls) {
    if (w.status === 'demolish') continue;
    for (let i = 1; i < w.run.length; i++) {
      const p = w.run[i - 1], q = w.run[i];
      const dd = norm(sub(q, p));
      if (Math.abs(cross(d, dd)) > 1e-3) continue;
      if (Math.abs(cross(d, sub(p, a))) > 2) continue;
      const t0 = dot(sub(p, a), d), t1 = dot(sub(q, a), d);
      if (Math.max(t0, t1) > 1 && Math.min(t0, t1) < L - 1) t = Math.max(t, w.t);
    }
  }
  return t;
}

export function roomMetrics(room, walls) {
  let area, perim, net;
  if (room.shape === 'circle') {
    area = Math.PI * room.circle.r ** 2;
    perim = 2 * Math.PI * room.circle.r;
    net = area;
  } else {
    area = Math.abs(polygonArea(room.pts));
    perim = polygonPerimeter(room.pts);
    if (room.shape === 'rect') {
      const { x, y, w, h } = room;
      const tT = edgeThickness([x, y], [x + w, y], walls), tB = edgeThickness([x, y + h], [x + w, y + h], walls);
      const tL = edgeThickness([x, y], [x, y + h], walls), tR = edgeThickness([x + w, y], [x + w, y + h], walls);
      net = Math.max(0, w - tL / 2 - tR / 2) * Math.max(0, h - tT / 2 - tB / 2);
    } else {
      net = area;
      for (let i = 0; i < room.pts.length; i++) {
        const a = room.pts[i], b = room.pts[(i + 1) % room.pts.length];
        net -= (dist(a, b) * edgeThickness(a, b, walls)) / 2;
      }
      net = Math.max(0, net);
    }
  }
  return { area_m2: r2(area / 1e6), net_area_m2: r2(net / 1e6), perimeter_m: r2(perim / 1000) };
}

export function describePlan(evalOut, storeyResults) {
  const settings = evalOut.settings;
  const defaultHeight = settings.height || 3000;
  const levels = [];
  // elevações acumuladas a partir do pavimento de referência
  const order = storeyResults.map((s) => s.storey);
  const datumN = settings.datumLevel != null ? settings.datumLevel : order[0]?.n;
  const heights = order.map((s) => s.height || defaultHeight);
  const idx0 = Math.max(0, order.findIndex((s) => s.n === datumN));
  const elev = order.map((_, i) => {
    let e = 0;
    if (i >= idx0) for (let k = idx0; k < i; k++) e += heights[k];
    else for (let k = i; k < idx0; k++) e -= heights[k];
    return e;
  });
  const anyHeight = settings.height != null || order.some((s) => s.height != null);

  storeyResults.forEach(({ storey, res }, li) => {
    const roomInfo = new Map();
    const storeyH = storey.height || defaultHeight;
    const rooms = res.rooms.map((r) => {
      const m = roomMetrics(r, res.walls);
      roomInfo.set(r.id, m);
      return {
        id: r.id, name: r.label || r.id, label: r.label, uses: r.uses, shape: r.shape, zone: r.zone || null, floor: r.floor || null,
        ...m, bbox: { x: r2(r.x), y: r2(r.y), w: r2(r.w), h: r2(r.h) }, instance: r.instance || null, line: r.line,
      };
    });
    // adjacências por bordas compartilhadas
    const adjacency = [];
    const pieces = collinearPieces(res.rooms.flatMap((r) => r.pts.map((p, i) => ({ a: p, b: r.pts[(i + 1) % r.pts.length], owner: r.id }))));
    const pairLen = new Map();
    for (const p of pieces) {
      if (p.owners.size < 2) continue;
      const ids = [...p.owners].sort();
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const k = ids[i] + '|' + ids[j];
        pairLen.set(k, (pairLen.get(k) || 0) + dist(p.a, p.b));
      }
    }
    for (const [k, L] of pairLen) { const [a, b] = k.split('|'); adjacency.push({ a, b, shared_m: r2(L / 1000) }); }

    const DOOR_HEAD = 2100, WIN_SILL = 900, WIN_HEAD = 2100;
    const openings = res.openings.map((o) => {
      const head = o.head != null ? o.head : o.type === 'window' ? WIN_HEAD : o.type === 'door' ? DOOR_HEAD : null;
      const sill = o.type === 'window' ? (o.sill != null ? o.sill : WIN_SILL) : o.type === 'door' ? 0 : 0;
      return {
        id: o.id, type: o.type, kind: o.kind, width: r2(o.width), wall: o.wallId, rooms: o.rooms || [], exterior: !!o.exterior,
        hinge: o.type === 'door' && o.kind === 'hinged' ? (o.hingeStart ? 'left' : 'right') : null,
        sill, head, area_m2: head != null ? r3((o.width * (head - sill)) / 1e6) : null, line: o.line,
      };
    });
    const walls = res.walls.map((w) => {
      const height = w.height || storeyH;
      const ops = openings.filter((o) => o.wall === w.id);
      const opArea = ops.reduce((a, o) => a + (o.type === 'opening' ? (o.width * ((o.head != null ? o.head : height))) / 1e6 : o.area_m2 || 0), 0);
      const gross = (w.length * height) / 1e6;
      return {
        id: w.id, category: w.category, thickness: w.t, material: w.material, status: w.status, closed: !!w.closed,
        length_m: r3(w.length / 1000), height, face_area_m2: r2(gross), openings_area_m2: r2(opArea), net_face_area_m2: r2(Math.max(0, gross - opArea)),
        derived: !!w.derived, rooms: w.pair || null, line: w.line,
      };
    });
    const furniture = res.furniture.map((fu) => ({ id: fu.id, category: fu.category, room: fu.room, size: [r2(fu.along), r2(fu.depth)], rotate: fu.rot, line: fu.line }));
    const outdoor = res.outdoors.map((o) => ({ id: o.id, kind: o.kind, label: o.label, area_m2: r2(o.area / 1e6), zone: o.zone || null }));
    const voids = res.voids.map((v) => ({ id: v.id, area_m2: r2(Math.abs(polygonArea(v.pts)) / 1e6), bbox: bboxOf(v.pts) }));
    // acesso: portas/vãos conectando cômodos
    const doorsLinks = [];
    for (const o of openings) if (o.type !== 'window' && o.rooms.length === 2) doorsLinks.push({ a: o.rooms[0], b: o.rooms[1], via: o.id });
    for (const c of res.connections) doorsLinks.push({ a: c.a, b: c.b, via: 'open' });
    const entrances = openings.filter((o) => o.type !== 'window' && o.exterior).map((o) => ({ id: o.id, room: o.rooms[0] || null }));
    // alcançabilidade a partir das entradas
    const reach = new Map();
    const queue = [];
    for (const e of entrances) if (e.room) { reach.set(e.room, 0); queue.push(e.room); }
    while (queue.length) {
      const cur = queue.shift();
      for (const l of doorsLinks) {
        const nxt = l.a === cur ? l.b : l.b === cur ? l.a : null;
        if (nxt && !reach.has(nxt)) { reach.set(nxt, reach.get(cur) + 1); queue.push(nxt); }
      }
    }
    for (const r of rooms) { r.reachable = reach.has(r.id); r.doors_from_entrance = reach.has(r.id) ? reach.get(r.id) : null; }
    // zonas
    const zoneMap = new Map();
    for (const r of rooms) {
      if (!r.zone) continue;
      const parts = r.zone.split('.');
      for (let i = 1; i <= parts.length; i++) {
        const p = parts.slice(0, i).join('.');
        if (!zoneMap.has(p)) zoneMap.set(p, { path: p, label: res.zones?.[p] || parts[i - 1], rooms: [], floor_area_m2: 0 });
        const z = zoneMap.get(p);
        z.rooms.push(r.id);
        z.floor_area_m2 = r2(z.floor_area_m2 + r.area_m2);
      }
    }
    const byCat = {};
    for (const w of walls) {
      if (w.status === 'demolish') continue;
      const k = `${w.category} ${w.thickness}`;
      byCat[k] = byCat[k] || { category: w.category, thickness: w.thickness, length_m: 0, net_face_area_m2: 0 };
      byCat[k].length_m = r3(byCat[k].length_m + w.length_m);
      byCat[k].net_face_area_m2 = r2(byCat[k].net_face_area_m2 + w.net_face_area_m2);
    }
    const totals = {
      rooms: rooms.length,
      floor_area_m2: r2(rooms.reduce((a, r) => a + r.area_m2, 0)),
      net_area_m2: r2(rooms.reduce((a, r) => a + r.net_area_m2, 0)),
      outdoor_area_m2: r2(outdoor.reduce((a, o) => a + o.area_m2, 0)),
      doors: openings.filter((o) => o.type === 'door').length,
      windows: openings.filter((o) => o.type === 'window').length,
      cased_openings: openings.filter((o) => o.type === 'opening').length,
      wall_length_m: r3(walls.filter((w) => w.status !== 'demolish').reduce((a, w) => a + w.length_m, 0)),
      walls_by_type: Object.values(byCat),
    };
    const lvl = {
      level: storey.n, name: storey.name, rooms, walls, openings, furniture, outdoor, voids, adjacency, access: { entrances, links: doorsLinks },
      zones: [...zoneMap.values()], totals, instances: res.instances, keeps: res.keeps.map((k) => ({ form: k.form, strength: k.strength, ok: k.ok !== false, line: k.line })),
      stairs: res.stairs.map((s) => ({ id: s.id, dir: s.dir, width: s.width })),
      elevators: res.elevators.map((e) => ({ id: e.id })),
      escalators: res.escalators.map((e) => ({ id: e.id, dir: e.dir })),
      roomInfo,
    };
    if (anyHeight) lvl.heights = { storey_height: storeyH, elevation: elev[li], slab: storey.slab || null, clear_height: storey.clear || (storey.slab ? storeyH - storey.slab : null) };
    levels.push(lvl);
  });

  // circulação vertical entre pavimentos
  const vertical = [];
  const seen = new Map();
  levels.forEach((l) => {
    for (const s of [...l.stairs.map((x) => ({ ...x, kind: 'stair' })), ...l.elevators.map((x) => ({ ...x, kind: 'elevator' })), ...l.escalators.map((x) => ({ ...x, kind: 'escalator' }))]) {
      if (!seen.has(s.id)) seen.set(s.id, { id: s.id, kind: s.kind, levels: [] });
      seen.get(s.id).levels.push(l.level);
    }
  });
  for (const v of seen.values()) vertical.push(v);

  const model = { title: evalOut.title, levels, vertical };
  const st = settings.site;
  if (st) {
    const site = {};
    if (st.boundary) {
      site.lot_area_m2 = r2(Math.abs(polygonArea(st.boundary)) / 1e6);
      const b = bboxOf(st.boundary);
      site.lot_bbox = { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 };
      site.lot_perimeter_m = r2(polygonPerimeter(st.boundary) / 1000);
    }
    if (st.street) {
      const opp = { north: 'south', south: 'north', east: 'west', west: 'east' };
      const hemi = st.hemisphere || 'north';
      Object.assign(site, { street: st.street, back: opp[st.street], equator_side: hemi === 'north' ? 'south' : 'north', sunrise_side: 'east', sunset_side: 'west', hemisphere: hemi });
    } else if (st.hemisphere) site.hemisphere = st.hemisphere;
    if (st.ground != null) site.ground = st.ground;
    if (st.datum != null) { site.datum_mm = st.datum; site.datum_system = st.datumSystem; }
    if (st.terrain) site.terrain_faces = st.terrain.length;
    model.site = site;
    // taxa de ocupação e coeficiente de aproveitamento (indicadores preliminares a partir do desenho)
    if (site.lot_area_m2) {
      const ground = levels[0];
      const footprint = ground ? ground.totals.floor_area_m2 : 0;
      const totalBuilt = levels.reduce((a, l) => a + l.totals.floor_area_m2, 0);
      model.site.indicators = {
        footprint_m2: r2(footprint), built_area_m2: r2(totalBuilt),
        occupancy_ratio: r3(footprint / site.lot_area_m2), floor_area_ratio: r3(totalBuilt / site.lot_area_m2),
        note: 'Indicadores preliminares calculados pelas áreas dos cômodos (eixo das paredes); conferir com a legislação municipal.',
      };
    }
  }
  model.north = { deg: settings.north.deg, facings: compassMap(settings.north.deg) };
  model.totals = {
    levels: levels.length,
    floor_area_m2: r2(levels.reduce((a, l) => a + l.totals.floor_area_m2, 0)),
    net_area_m2: r2(levels.reduce((a, l) => a + l.totals.net_area_m2, 0)),
  };
  return model;
}
