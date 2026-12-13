// ArchLang — renderizador SVG de um pavimento (folha, desenho, anotações e quadros)
import {
  add, sub, mul, dot, norm, dist, rightN, leftN, lerp, bboxOf, polygonCentroid, polygonArea, pointAt,
  lineIntersect, fmtNum, rectPts, pointInPolygon,
} from './geometry.js';
import { drawSymbol } from './symbols.js';
import { rotPt } from './resolver.js';
import { USE_COLORS, mix } from './themes.js';
import { SEAT_TABLES } from './catalog.js';

const PAPERS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] };
const AUTO_SCALES = [50, 100, 200, 500];

const DEFAULT_TEXT = {
  project: 'PROJECT', drawn_by: 'DRAWN BY', date: 'DATE', number: 'DRAWING NO.', revision: 'REVISION', scale: 'SCALE',
  level: 'LEVEL', room_schedule: 'ROOM SCHEDULE', no: 'NO.', name: 'NAME', area: 'AREA (m²)', net_area: 'NET AREA (m²)',
  subtotal: 'SUBTOTAL', total: 'TOTAL', no_zone: '(no zone)', opening_schedule: 'DOOR & WINDOW SCHEDULE', tag: 'TAG',
  rooms: 'ROOM(S)', width: 'WIDTH', type: 'TYPE', hand: 'HAND', left: 'left', right: 'right', exterior: 'exterior',
  window: 'window', legend: 'LEGEND', demolished: 'demolished', new: 'new', notes: 'NOTES', net: 'net', up: 'UP', down: 'DN',
  not_to_scale: 'NOT TO SCALE', outdoor_schedule: 'OUTDOOR SCHEDULE', kind: 'KIND', decimal: '.',
  poche: 'poché', concrete: 'concrete', brick: 'brick', insulation: 'insulation', tile: 'tile', none: 'no hatch',
  hinged: 'hinged', sliding: 'sliding', barn: 'barn', bifold: 'bifold', pocket: 'pocket', garage: 'garage', double: 'double',
  glazed_sliding: 'glazed sliding', fixed: 'fixed', casement: 'casement', tilt: 'tilt', tilt_turn: 'tilt & turn', cased: 'opening',
  paving: 'paving', deck: 'deck', timber: 'timber', carpeting: 'carpeting', stone: 'stone', lawn: 'lawn', planting: 'planting',
  gravel: 'gravel', water: 'water', driveway: 'driveway', patio: 'patio', balcony: 'balcony', sand: 'sand', soil: 'soil',
  north: 'N', lot: 'LOT',
};

const f = (n) => {
  if (!isFinite(n)) return '0';
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const P = (pts) => pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' ');
const pathD = (pts, closed) => 'M' + pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' L') + (closed ? ' Z' : '');

class Ext {
  constructor() { this.x0 = Infinity; this.y0 = Infinity; this.x1 = -Infinity; this.y1 = -Infinity; }
  add(p, pad = 0) {
    this.x0 = Math.min(this.x0, p[0] - pad); this.y0 = Math.min(this.y0, p[1] - pad);
    this.x1 = Math.max(this.x1, p[0] + pad); this.y1 = Math.max(this.y1, p[1] + pad);
  }
  addAll(pts, pad = 0) { for (const p of pts) this.add(p, pad); }
  empty() { return !isFinite(this.x0); }
  get w() { return this.x1 - this.x0; }
  get h() { return this.y1 - this.y0; }
  clone() { const e = new Ext(); Object.assign(e, this); return e; }
}

// ---------------------------------------------------------------------------
export function renderPage(res, settings, storey, model, theme, opts = {}) {
  const T = { ...DEFAULT_TEXT, ...settings.sheetText };
  const geom = geometryExt(res, settings);
  const refDim = geom.empty() ? 10000 : Math.max(geom.w, geom.h, 3000);
  let u;
  let denom = settings.scale || null;
  let paper = settings.paper ? PAPERS[settings.paper.size] : null;
  if (paper && settings.paper.orient === 'portrait') paper = [paper[1], paper[0]];
  const warnings = [];
  if (paper) {
    if (!denom) {
      denom = AUTO_SCALES[AUTO_SCALES.length - 1];
      for (const s of AUTO_SCALES) {
        const lay = layout(res, settings, storey, model, theme, T, s, paper, true);
        if (lay.fits) { denom = s; break; }
      }
    }
    const lay = layout(res, settings, storey, model, theme, T, denom, paper, false);
    if (!lay.fits) warnings.push({ severity: 'warning', code: 'W_SCALE_OVERFLOW', message: `O desenho não cabe em ${settings.paper.size} na escala 1:${denom}`, line: 0, col: 0 });
    return { svg: lay.svg, scale: denom, warnings, width: lay.W, height: lay.H };
  }
  u = Math.max(4, refDim / 260);
  const lay = layout(res, settings, storey, model, theme, T, u, null, false, denom);
  return { svg: lay.svg, scale: denom, warnings, width: lay.W, height: lay.H };
}

function geometryExt(res) {
  const e = new Ext();
  for (const r of res.rooms) e.addAll(r.pts);
  for (const w of res.walls) e.addAll(w.pts, w.t);
  for (const o of res.outdoors) e.addAll(o.pts);
  for (const r of res.roofs) e.addAll(r.pts);
  for (const f2 of res.fences) e.addAll(f2.pts);
  for (const s of res.stairs) e.addAll(rectPts(s.x, s.y, s.w, s.h));
  return e;
}

function layout(res, settings, storey, model, theme, T, u, paper, probe, denomNoPaper = null) {
  const D = new Drawing(res, settings, storey, model, theme, T, u);
  D.drawAll();
  const drawingExt = D.ext.clone();
  if (drawingExt.empty()) drawingExt.add([0, 0]), drawingExt.add([5000, 5000]);
  const tables = D.buildTables(denomNoPaper || (paper ? u : null), !!paper);
  const gap = 8 * u;
  const margin = (paper ? 12 : 8) * u;
  let W, H, tx, ty, fits = true;
  const bandH = tables.height;
  const bandW = tables.width;
  if (paper) {
    W = paper[0] * u; H = paper[1] * u;
    const inner = { x: margin, y: margin, w: W - 2 * margin, h: H - 2 * margin };
    const packed = tables.pack(inner.w);
    const availH = inner.h - (packed.height ? packed.height + gap : 0);
    fits = drawingExt.w <= inner.w + 1 && drawingExt.h <= availH + 1 && packed.width <= inner.w + 1;
    if (probe) return { fits };
    tx = inner.x + (inner.w - drawingExt.w) / 2 - drawingExt.x0;
    ty = inner.y + Math.max(0, (availH - drawingExt.h) / 2) - drawingExt.y0;
    const bandY = inner.y + inner.h - packed.height;
    const body = D.svgBody(tx, ty);
    const frame = `<rect x="${f(margin * 0.6)}" y="${f(margin * 0.6)}" width="${f(W - margin * 1.2)}" height="${f(H - margin * 1.2)}" fill="none" stroke="${theme.frame}" stroke-width="${f(0.5 * u * theme.lineWeight)}"/>`;
    const band = tables.render(inner.x + inner.w - bandW, bandY, inner.x, inner.w);
    return { fits, W, H, svg: wrapSvg(D, W, H, frame + body + band, settings, theme, 0, 0) };
  }
  const P = tables.pack(Math.max(drawingExt.w, 1));
  const contentW = Math.max(drawingExt.w, P.width);
  W = contentW + 2 * margin;
  H = drawingExt.h + (P.height ? gap + P.height : 0) + 2 * margin;
  tx = margin - drawingExt.x0 + (contentW - drawingExt.w) / 2;
  ty = margin - drawingExt.y0;
  const body = D.svgBody(tx, ty);
  const band = P.height ? tables.render(margin + contentW - P.width, margin + drawingExt.h + gap, margin, contentW) : '';
  return { fits, W, H, svg: wrapSvg(D, W, H, body + band, settings, theme, 0, 0) };
}

function wrapSvg(D, W, H, inner, settings, theme) {
  const title = settings.accTitle || D.title;
  const desc = settings.accDescr || `Planta ${D.title}${D.storey.name ? ' — ' + D.storey.name : ''}: ${D.res.rooms.length} cômodos.`;
  const pxW = Math.min(2400, Math.max(600, W / 10));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} ${f(H)}" width="${f(pxW)}" height="${f((pxW * H) / W)}" role="img" font-family='${esc(theme.font)}'>`
    + `<title>${esc(title)}</title><desc>${esc(desc)}</desc>`
    + `<defs>${[...D.defs.values()].join('')}</defs>`
    + `<rect x="0" y="0" width="${f(W)}" height="${f(H)}" fill="${theme.sheet || theme.background}"/>`
    + inner + '</svg>';
}

// ---------------------------------------------------------------------------
class Drawing {
  constructor(res, settings, storey, model, theme, T, u) {
    this.res = res; this.settings = settings; this.storey = storey; this.model = model; this.theme = theme; this.T = T; this.u = u;
    this.title = model.title || 'Plano';
    this.layers = { site: [], floors: [], voids: [], furniture: [], stairs: [], columns: [], demo: [], wallsOutline: [], wallsFill: [], openings: [], fences: [], roof: [], labels: [], dims: [], marks: [], tags: [] };
    this.defs = new Map();
    this.ext = new Ext();
    this.lw = theme.lineWeight || 1;
    this.pen = { heavy: 0.5 * u * this.lw, med: 0.3 * u * this.lw, thin: 0.18 * u * this.lw, xthin: 0.12 * u * this.lw };
    this.dec = T.decimal || '.';
    this.wallById = new Map(res.walls.map((w) => [w.id, w]));
    this.usedLegend = { materials: new Set(), floors: new Set(), outdoor: new Set(), status: new Set(), windows: new Set(), furniture: new Set() };
    this.openingTags = new Map();
  }
  push(layer, s, line, kind, id) {
    if (line) s = `<g data-line="${line}"${kind ? ` data-kind="${kind}"` : ''}${id ? ` data-id="${esc(id)}"` : ''}>${s}</g>`;
    this.layers[layer].push(s);
  }
  svgBody(tx, ty) {
    const order = ['site', 'floors', 'voids', 'furniture', 'stairs', 'columns', 'demo', 'wallsOutline', 'wallsFill', 'openings', 'fences', 'roof', 'labels', 'tags', 'dims', 'marks'];
    return `<g transform="translate(${f(tx)} ${f(ty)})">` + order.map((k) => `<g class="layer-${k}">${this.layers[k].join('')}</g>`).join('') + '</g>';
  }
  text(x, y, s, size, opts = {}) {
    const anchor = opts.anchor || 'middle';
    const fill = opts.fill || this.theme.annotation;
    const weight = opts.weight ? ` font-weight="${opts.weight}"` : '';
    const rot = opts.rot ? ` transform="rotate(${f(opts.rot)} ${f(x)} ${f(y)})"` : '';
    const w = String(s).length * size * 0.56;
    const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    if (!opts.noExt) { this.ext.add([x0, y - size]); this.ext.add([x0 + w, y + size * 0.3]); }
    return `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" text-anchor="${anchor}" fill="${fill}"${weight}${rot}>${esc(s)}</text>`;
  }

  drawAll() {
    const r = this.res;
    this.drawSite();
    for (const o of r.outdoors) this.drawOutdoor(o);
    for (const room of r.rooms) this.drawRoomFloor(room);
    for (const v of r.voids) this.drawVoid(v);
    const flat = (fu) => (fu.family === 'rug' ? 0 : fu.family === 'planting' || fu.family === 'hedge' ? 1 : 2);
    for (const fu of r.furniture.slice().sort((a, b) => flat(a) - flat(b))) this.drawFurniture(fu);
    for (const s of r.stairs) this.drawStair(s);
    for (const e of r.elevators) this.drawElevator(e);
    for (const e of r.escalators) this.drawEscalator(e);
    for (const c of r.columns) this.drawColumn(c);
    this.drawWalls();
    for (const o of r.openings) this.drawOpening(o);
    for (const fe of r.fences) this.drawFence(fe);
    for (const ro of r.routes) if (this.settings.show.routes.has(ro.kind)) this.drawRoute(ro);
    for (const rf of r.roofs) this.drawRoof(rf);
    for (const room of r.rooms) this.drawRoomLabel(room);
    if (this.settings.schedules.openings) this.drawOpeningTags();
    for (const d of r.dims) this.drawDim(d);
    if (this.settings.dimsAuto) this.drawAutoDims(this.settings.dimsAuto);
    if (this.settings.axes) this.drawAxes(this.settings.axes);
    if (this.storey.isLowest) for (const s of r.sections) this.drawSection(s);
    this.drawNorth();
    this.drawScaleBar();
  }

  // ---------- patterns ----------
  pattern(id, w, h, body, angle = 0, bg = null) {
    if (!this.defs.has(id)) {
      this.defs.set(id, `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${f(w)}" height="${f(h)}"${angle ? ` patternTransform="rotate(${f(angle)})"` : ''}>${bg ? `<rect width="${f(w)}" height="${f(h)}" fill="${bg}"/>` : ''}${body}</pattern>`);
    }
    return `url(#${id})`;
  }
  hatch(material, scale = 1, angle = 0) {
    const th = this.theme, u = this.u;
    const s = 1.2 * u * scale;
    const sw = f(0.08 * u * this.lw);
    const key = `h-${material}-${f(scale)}-${f(angle)}`.replace(/\./g, '_');
    const ink = th.wallHatch;
    switch (material) {
      case 'none': return null;
      case 'concrete': {
        const t = 5 * u * scale;
        const dots = [[0.2, 0.3], [0.7, 0.15], [0.55, 0.65], [0.15, 0.8], [0.85, 0.55], [0.4, 0.42]];
        const body = dots.map(([x, y], i) => i % 3 === 0
          ? `<path d="M${f(x * t)},${f(y * t)} l${f(0.12 * u)},${f(-0.22 * u)} l${f(0.12 * u)},${f(0.22 * u)} z" fill="none" stroke="${ink}" stroke-width="${sw}"/>`
          : `<circle cx="${f(x * t)}" cy="${f(y * t)}" r="${f(0.09 * u)}" fill="${ink}"/>`).join('');
        return this.pattern(key, t, t, body, angle);
      }
      case 'brick': {
        const t = 1.6 * u * scale;
        return this.pattern(key, t, t, `<line x1="0" y1="0" x2="0" y2="${f(t)}" stroke="${ink}" stroke-width="${sw}"/><line x1="${f(t * 0.25)}" y1="0" x2="${f(t * 0.25)}" y2="${f(t)}" stroke="${ink}" stroke-width="${sw}"/>`, 45 + angle);
      }
      case 'insulation': {
        const t = 2.4 * u * scale;
        return this.pattern(key, t, t, `<path d="M0,${f(t / 2)} Q${f(t / 4)},0 ${f(t / 2)},${f(t / 2)} T${f(t)},${f(t / 2)}" fill="none" stroke="${ink}" stroke-width="${sw}"/>`, angle);
      }
      case 'tile': {
        const t = 1.5 * u * scale;
        return this.pattern(key, t, t, `<path d="M0,0 H${f(t)} M0,0 V${f(t)}" fill="none" stroke="${ink}" stroke-width="${sw}"/>`, angle);
      }
      default:
        return this.pattern(key, s, s, `<line x1="0" y1="0" x2="0" y2="${f(s)}" stroke="${ink}" stroke-width="${sw}"/>`, 45 + angle);
    }
  }
  floorPattern(kind) {
    const ink = this.theme.floorInk, sw = f(Math.max(4, 0.06 * this.u));
    const k = 'fl-' + kind;
    switch (kind) {
      case 'tile': return this.pattern(k, 400, 400, `<path d="M0,0 H400 M0,0 V400" fill="none" stroke="${ink}" stroke-width="${sw}"/>`);
      case 'paving': return this.pattern(k, 600, 600, `<path d="M0,0 H600 M0,0 V600" fill="none" stroke="${ink}" stroke-width="${sw}"/>`);
      case 'deck': return this.pattern(k, 1200, 300, `<path d="M0,0 H1200 M0,150 H1200 M0,0 V150 M600,150 V300" fill="none" stroke="${ink}" stroke-width="${sw}"/>`);
      case 'concrete': return this.pattern(k, 300, 300, `<circle cx="40" cy="60" r="10" fill="${ink}"/><circle cx="190" cy="120" r="8" fill="${ink}"/><circle cx="110" cy="230" r="9" fill="${ink}"/><circle cx="260" cy="260" r="7" fill="${ink}"/>`);
      case 'timber': return this.pattern(k, 300, 300, `<path d="M0,0 H300 V150 H150 V300 M0,150 V300 M150,0 V150" fill="none" stroke="${ink}" stroke-width="${sw}"/>`, 45);
      case 'carpeting': return this.pattern(k, 100, 100, `<circle cx="50" cy="50" r="7" fill="${ink}"/>`);
      case 'stone': return this.pattern(k, 900, 900, `<path d="M0,0 H900 M0,250 H900 M0,550 H900 M300,0 V250 M700,0 V250 M150,250 V550 M550,250 V550 M400,550 V900 M800,550 V900" fill="none" stroke="${ink}" stroke-width="${sw}"/>`);
    }
    return null;
  }
  outdoorFill(kind) {
    const th = this.theme;
    const sw = f(Math.max(5, 0.07 * this.u));
    const k = 'od-' + kind;
    switch (kind) {
      case 'lawn': return this.pattern(k, 400, 400, `<path d="M80,120 l20,-40 l20,40 M280,320 l20,-40 l20,40 M300,90 l15,-30 l15,30" fill="none" stroke="${th.outdoorLawnInk}" stroke-width="${sw}"/>`, 0, th.outdoorLawn);
      case 'planting': return this.pattern(k, 800, 800, `<circle cx="200" cy="200" r="160" fill="none" stroke="${th.outdoorLawnInk}" stroke-width="${sw}"/><circle cx="600" cy="560" r="200" fill="none" stroke="${th.outdoorLawnInk}" stroke-width="${sw}"/>`, 0, th.outdoorLawn);
      case 'paving': return this.pattern(k, 600, 600, `<path d="M0,0 H600 M0,0 V600" fill="none" stroke="${th.outdoorPavingInk}" stroke-width="${sw}"/>`, 0, th.outdoorPaving);
      case 'patio': return this.pattern(k, 400, 400, `<path d="M0,0 H400 M0,0 V400" fill="none" stroke="${th.outdoorPavingInk}" stroke-width="${sw}"/>`, 0, th.outdoorPaving);
      case 'deck': case 'balcony': return this.pattern(k, 1200, 300, `<path d="M0,0 H1200 M0,150 H1200 M0,0 V150 M600,150 V300" fill="none" stroke="${th.outdoorDeckInk}" stroke-width="${sw}"/>`, 0, th.outdoorDeck);
      case 'gravel': return this.pattern(k, 240, 240, `<circle cx="40" cy="50" r="14" fill="${th.outdoorGravelInk}"/><circle cx="160" cy="110" r="10" fill="${th.outdoorGravelInk}"/><circle cx="90" cy="190" r="12" fill="${th.outdoorGravelInk}"/>`, 0, th.outdoorGravel);
      case 'water': return this.pattern(k, 900, 400, `<path d="M0,200 Q225,100 450,200 T900,200" fill="none" stroke="${th.outdoorWaterInk}" stroke-width="${sw}"/>`, 0, th.outdoorWater);
      case 'driveway': return this.pattern(k, 1200, 1200, `<path d="M0,0 H1200 M0,0 V1200" fill="none" stroke="${th.outdoorDriveInk}" stroke-width="${sw}"/>`, 0, th.outdoorDrive);
      case 'sand': return this.pattern(k, 200, 200, `<circle cx="50" cy="50" r="8" fill="${th.outdoorSandInk}"/><circle cx="150" cy="130" r="6" fill="${th.outdoorSandInk}"/>`, 0, th.outdoorSand);
      case 'soil': return this.pattern(k, 260, 260, `<circle cx="60" cy="70" r="12" fill="${th.outdoorSoilInk}"/><circle cx="190" cy="180" r="9" fill="${th.outdoorSoilInk}"/><path d="M150,40 l30,10" stroke="${th.outdoorSoilInk}" stroke-width="${sw}"/>`, 0, th.outdoorSoil);
    }
    return th.outdoorPaving;
  }

  // ---------- site & outdoor ----------
  drawSite() {
    const site = this.settings.site;
    if (!site || !site.boundary) return;
    const th = this.theme, u = this.u;
    const b = site.boundary;
    this.ext.addAll(b);
    const dash = `${f(6 * u)} ${f(1.5 * u)} ${f(0.8 * u)} ${f(1.5 * u)} ${f(0.8 * u)} ${f(1.5 * u)}`;
    let s = `<polygon points="${P(b)}" fill="none" stroke="${th.boundary}" stroke-width="${f(this.pen.heavy)}" stroke-dasharray="${dash}"/>`;
    const area = Math.abs(polygonArea(b)) / 1e6;
    const bb = bboxOf(b);
    s += this.text(bb.x0 + 3 * u, bb.y0 + 5 * u, `${this.T.lot} ${fmtNum(area, 2, this.dec)} m²`, 2.5 * u, { anchor: 'start', fill: th.boundary });
    this.push('site', s, site.line, 'site');
  }
  drawOutdoor(o) {
    const th = this.theme, u = this.u;
    this.ext.addAll(o.pts);
    this.usedLegend.outdoor.add(o.kind);
    let s = `<polygon points="${P(o.pts)}" fill="${this.outdoorFill(o.kind)}" stroke="${mix(th.annotation, th.background, 0.4)}" stroke-width="${f(this.pen.xthin)}"/>`;
    for (const [a, b] of o.railSegs || []) s += `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" stroke="${th.wallStroke}" stroke-width="${f(this.pen.med * 1.6)}"/>`;
    const c = polygonCentroid(o.pts);
    const name = o.label || null;
    const area = `${fmtNum(o.area / 1e6, 2, this.dec)} m²`;
    if (name) s += this.text(c[0], c[1], name, 3 * u, { fill: th.annotation });
    s += this.text(c[0], c[1] + (name ? 3.2 * u : 0), area, 2.2 * u, { fill: th.annotation });
    this.push('site', s, o.line, 'outdoor', o.id);
  }

  // ---------- rooms ----------
  roomColor(room) {
    const th = this.theme;
    if (th.useColors) for (const us of room.uses) if (USE_COLORS[us]) return USE_COLORS[us];
    return th.roomFill;
  }
  drawRoomFloor(room) {
    const th = this.theme;
    this.ext.addAll(room.pts);
    let s = `<polygon points="${P(room.pts)}" fill="${this.roomColor(room)}" stroke="${th.roomStroke}" stroke-width="${f(this.pen.xthin)}"/>`;
    if (room.floor) {
      const fp = this.floorPattern(room.floor);
      if (fp) {
        this.usedLegend.floors.add(room.floor);
        if (th.washFloors && ['timber', 'carpeting', 'stone'].includes(room.floor)) {
          const tint = { timber: '#e9d3b0', carpeting: '#dfe3ea', stone: '#e3e0d8' }[room.floor];
          s += `<polygon points="${P(room.pts)}" fill="${mix(this.roomColor(room), tint, 0.33)}" stroke="none"/>`;
        }
        s += `<polygon points="${P(room.pts)}" fill="${fp}" stroke="none"/>`;
      }
    }
    this.push('floors', s, room.line, 'room', room.id);
  }
  drawRoomLabel(room) {
    const th = this.theme, u = this.u;
    const info = this.model.roomInfo.get(room.id) || {};
    const name = room.label || (room.explicitId ? room.id.split('.').pop() : null);
    let c = room.labelAt || (room.shape === 'circle' ? room.circle.c : polygonCentroid(room.pts));
    const net = !!this.settings.schedules.roomsNet;
    const areaV = net && info.net_area_m2 != null ? info.net_area_m2 : info.area_m2;
    const areaTxt = areaV != null ? `${fmtNum(areaV, 2, this.dec)} m²` : '';
    // tamanho do rótulo: encolhe para caber
    const maxW = Math.max(room.w, 1) * 0.86;
    let size = 3.5 * u;
    let lines = name ? [name] : [];
    const width = (t, sz) => t.length * sz * 0.58;
    if (name && width(name, size) > maxW) {
      const words = name.split(' ');
      if (words.length > 1) {
        const mid = Math.ceil(words.length / 2);
        lines = [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
      }
      while (size > 2 * u && Math.max(...lines.map((l) => width(l, size))) > maxW) size *= 0.9;
    }
    const aSize = Math.min(2.5 * u, size * 0.75);
    const totalH = lines.length * size * 1.15 + (areaTxt ? aSize * 1.2 : 0);
    if (!room.labelAt) c = this.nudgeLabel(room, c, Math.max(...lines.map((l) => width(l, size)), width(areaTxt, aSize)), totalH);
    let y = c[1] - totalH / 2 + size * 0.85;
    let s = '';
    for (const l of lines) { s += this.text(c[0], y, l, size, { fill: th.roomLabel, weight: 600 }); y += size * 1.15; }
    if (areaTxt) s += this.text(c[0], y - size * 0.15 + aSize * 0.2, areaTxt + (net ? ` (${this.T.net})` : ''), aSize, { fill: th.roomArea });
    this.push('labels', s, room.line, 'room', room.id);
  }

  nudgeLabel(room, c, w, h) {
    const obst = [];
    for (const fu of this.res.furniture) {
      if (!(fu.room === room.id || pointInPolygon(fu.center, room.pts))) continue;
      const m = SEAT_TABLES.includes(fu.category) ? 650 : 80;
      obst.push({ x: fu.rect.x - m, y: fu.rect.y - m, w: fu.rect.w + 2 * m, h: fu.rect.h + 2 * m });
    }
    for (const st of this.res.stairs) obst.push({ x: st.x, y: st.y, w: st.w, h: st.h });
    for (const o of this.res.openings) {
      if (o.type !== 'door' || !(o.rooms || []).includes(room.id)) continue;
      const g = this.openingGeom(o);
      if (!g) continue;
      const pts = [g.jA, g.jB, add(g.jA, mul(g.n, o.width + g.t / 2)), add(g.jB, mul(g.n, o.width + g.t / 2))];
      const b = bboxOf(pts);
      obst.push({ x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });
    }
    if (!obst.length) return c;
    const hits = (p) => {
      const bx = { x: p[0] - w / 2, y: p[1] - h / 2, w, h };
      if (!pointInPolygon([bx.x, bx.y], room.pts) || !pointInPolygon([bx.x + w, bx.y + h], room.pts) || !pointInPolygon([bx.x + w, bx.y], room.pts) || !pointInPolygon([bx.x, bx.y + h], room.pts)) return 1e9;
      let a = 0;
      for (const o of obst) {
        const ox = Math.min(bx.x + bx.w, o.x + o.w) - Math.max(bx.x, o.x);
        const oy = Math.min(bx.y + bx.h, o.y + o.h) - Math.max(bx.y, o.y);
        if (ox > 0 && oy > 0) a += ox * oy;
      }
      return a;
    };
    let best = c, bestA = hits(c);
    if (bestA === 0) return c;
    const step = Math.max(h * 0.6, Math.min(room.w, room.h) * 0.06);
    for (let k = 1; k <= 14 && bestA > 0; k++) {
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const p = [c[0] + Math.cos(ang) * step * k, c[1] + Math.sin(ang) * step * k];
        const a = hits(p) + k * 1e-3;
        if (a < bestA) { best = p; bestA = a; }
      }
    }
    return best;
  }

  // ---------- walls ----------
  wallPieces(w) {
    const t = w.t, run = w.run, cum = w.cum, n = run.length;
    const segs = [];
    for (let i = 1; i < n; i++) {
      const a = run[i - 1], b = run[i];
      const L = dist(a, b);
      if (L < 1e-6) continue;
      segs.push({ a, b, d: norm(sub(b, a)), s0: cum[i - 1], s1: cum[i] });
    }
    if (!segs.length) return [];
    const half = t / 2;
    const off = (p, d, side) => add(p, mul(side > 0 ? leftN(d) : rightN(d), half));
    // pontos de esquadria em cada vértice
    const miter = (prev, next, p, side) => {
      const p1 = off(p, prev.d, side), p2 = off(p, next.d, side);
      const ip = lineIntersect(p1, prev.d, p2, next.d);
      if (!ip || dist(ip, p) > 4 * t) return null;
      return ip;
    };
    const m = segs.length;
    const startL = [], startR = [], endL = [], endR = [];
    for (let i = 0; i < m; i++) {
      const sg = segs[i];
      const prev = i > 0 ? segs[i - 1] : w.closed ? segs[m - 1] : null;
      const next = i < m - 1 ? segs[i + 1] : w.closed ? segs[0] : null;
      let pa = sg.a, pb = sg.b;
      const trim = this.pen.heavy * 1.2;
      if (!prev && w.extStart) pa = sub(pa, mul(sg.d, Math.max(0, w.extStart - trim)));
      if (!next && w.extEnd) pb = add(pb, mul(sg.d, Math.max(0, w.extEnd - trim)));
      startL[i] = (prev && miter(prev, sg, sg.a, 1)) || off(pa, sg.d, 1);
      startR[i] = (prev && miter(prev, sg, sg.a, -1)) || off(pa, sg.d, -1);
      endL[i] = (next && miter(sg, next, sg.b, 1)) || off(pb, sg.d, 1);
      endR[i] = (next && miter(sg, next, sg.b, -1)) || off(pb, sg.d, -1);
    }
    const cuts = (w.cuts || []).slice().sort((p, q) => p[0] - q[0]);
    const polys = [];
    for (let i = 0; i < m; i++) {
      const sg = segs[i];
      // intervalos mantidos dentro do segmento
      let keep = [[sg.s0, sg.s1]];
      for (const [c0, c1] of cuts) {
        const next = [];
        for (const [k0, k1] of keep) {
          if (c1 <= k0 || c0 >= k1) { next.push([k0, k1]); continue; }
          if (c0 > k0) next.push([k0, c0]);
          if (c1 < k1) next.push([c1, k1]);
        }
        keep = next;
      }
      for (const [k0, k1] of keep) {
        if (k1 - k0 < 0.5) continue;
        const atS = (s) => add(sg.a, mul(sg.d, s - sg.s0));
        const L0 = Math.abs(k0 - sg.s0) < 1e-6 ? startL[i] : off(atS(k0), sg.d, 1);
        const R0 = Math.abs(k0 - sg.s0) < 1e-6 ? startR[i] : off(atS(k0), sg.d, -1);
        const L1 = Math.abs(k1 - sg.s1) < 1e-6 ? endL[i] : off(atS(k1), sg.d, 1);
        const R1 = Math.abs(k1 - sg.s1) < 1e-6 ? endR[i] : off(atS(k1), sg.d, -1);
        polys.push([L0, L1, R1, R0]);
      }
    }
    return polys;
  }
  drawWalls() {
    const th = this.theme;
    const walls = this.res.walls.slice().sort((a, b) => a.t - b.t);
    const outlineW = this.pen.heavy * 2.4;
    for (const w of walls) {
      const polys = this.wallPieces(w);
      w._polys = polys;
      for (const p of polys) this.ext.addAll(p);
      const st = w.status;
      if (st === 'demolish') {
        this.usedLegend.status.add('demolish');
        const dash = `${f(2 * this.u)} ${f(1.2 * this.u)}`;
        const s = polys.map((p) => `<polygon points="${P(p)}" fill="none" stroke="${th.wallStroke}" stroke-width="${f(this.pen.thin)}" stroke-dasharray="${dash}"/>`).join('');
        this.push('demo', s, w.line, 'wall', w.id);
        continue;
      }
      if (st === 'new') this.usedLegend.status.add('new');
      else this.usedLegend.materials.add(w.material);
      const outline = polys.map((p) => `<polygon points="${P(p)}" fill="${th.wallStroke}" stroke="${th.wallStroke}" stroke-width="${f(outlineW)}" stroke-linejoin="miter"/>`).join('');
      this.push('wallsOutline', outline, w.line, 'wall', w.id);
      let fill;
      const baseFill = st === 'new' ? th.wallNew : w.material === 'none' ? th.background : th.wallFill;
      fill = polys.map((p) => `<polygon points="${P(p)}" fill="${baseFill}" stroke="${baseFill}" stroke-width="${f(this.pen.heavy * 0.35)}"/>`).join('');
      if (st !== 'new') {
        const h = this.hatch(w.material, w.matScale || 1, w.matAngle || 0);
        if (h) fill += polys.map((p) => `<polygon points="${P(p)}" fill="${h}" stroke="none"/>`).join('');
      }
      if (w.retaining) fill += this.retainingBand(w);
      this.push('wallsFill', fill, w.line, 'wall', w.id);
    }
  }
  retainingBand(w) {
    const th = this.theme, u = this.u;
    const side = w.retaining === 'right' ? 1 : -1;
    let s = '';
    for (let i = 1; i < w.run.length; i++) {
      const a = w.run[i - 1], b = w.run[i];
      const d = norm(sub(b, a));
      const n = mul(rightN(d), side);
      const L = dist(a, b);
      const o1 = add(a, mul(n, w.t / 2)), o2 = add(b, mul(n, w.t / 2));
      const step = 2.2 * u;
      for (let k = step / 2; k < L; k += step) {
        const p = add(o1, mul(d, k));
        const q = add(p, add(mul(n, 3 * u), mul(d, -1.5 * u)));
        s += `<line x1="${f(p[0])}" y1="${f(p[1])}" x2="${f(q[0])}" y2="${f(q[1])}" stroke="${th.outdoorSoilInk}" stroke-width="${f(this.pen.xthin)}"/>`;
      }
      s += `<line x1="${f(o1[0])}" y1="${f(o1[1])}" x2="${f(o2[0])}" y2="${f(o2[1])}" stroke="${th.outdoorSoilInk}" stroke-width="${f(this.pen.thin)}"/>`;
    }
    return s;
  }

  // ---------- openings ----------
  openingGeom(o) {
    const w = this.wallById.get(o.wallId);
    if (!w) return null;
    const at = pointAt(w.run, w.cum, o.s);
    const d = at.dir;
    const nR = rightN(d);
    const n = mul(nR, o.side || 1);
    const hw = o.width / 2;
    const jA = sub(at.pt, mul(d, hw)), jB = add(at.pt, mul(d, hw));
    return { w, c: at.pt, d, n, t: w.t, jA, jB, hw };
  }
  drawOpening(o) {
    const g = this.openingGeom(o);
    if (!g) return;
    const th = this.theme;
    const S = `stroke="${o.type === 'window' ? th.windowStroke : th.doorStroke}" stroke-width="${f(this.pen.thin)}"`;
    let s = '';
    const { c, d, n, t, jA, jB, hw } = g;
    const half = t / 2;
    const face = (p, k) => add(p, mul(n, half * k));
    const L = (a, b, extra = '') => `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" ${S} ${extra}/>`;
    const poly = (pts, extra = '') => `<polygon points="${P(pts)}" ${extra}/>`;
    // fundo do vão (cobre marcas de outras paredes)
    s += poly([face(jA, 1), face(jB, 1), face(jB, -1), face(jA, -1)], `fill="${th.doorOpening === '#ffffff' ? th.background : th.doorOpening}" stroke="none"`);
    const leafT = Math.min(40, o.width * 0.06);
    const leaf = (hinge, dirLeaf, length) => {
      const p2 = add(hinge, mul(dirLeaf, length));
      const side = mul(rightN(dirLeaf), leafT / 2);
      return poly([add(hinge, side), add(p2, side), sub(p2, side), sub(hinge, side)], `fill="${th.background}" ${S}`);
    };
    const arc = (center, from, to, r, extra = '') => {
      const v1 = sub(from, center), v2 = sub(to, center);
      const sweep = (v1[0] * v2[1] - v1[1] * v2[0]) > 0 ? 1 : 0;
      return `<path d="M${f(from[0])},${f(from[1])} A${f(r)},${f(r)} 0 0 ${sweep} ${f(to[0])},${f(to[1])}" fill="none" ${S} ${extra}/>`;
    };
    const rotateToward = (base, toward, deg) => {
      const a = (deg * Math.PI) / 180;
      return norm(add(mul(base, Math.cos(a)), mul(toward, Math.sin(a))));
    };
    const kind = o.kind;
    if (o.type === 'door') {
      const openF = o.open != null ? o.open : 1;
      if (kind === 'hinged' || kind === 'double') {
        const leaves = kind === 'double' ? [[jA, jB, hw], [jB, jA, hw]] : [[o.hingeStart ? jA : jB, o.hingeStart ? jB : jA, o.width]];
        for (const [h, l, len] of leaves) {
          const hf = face(h, 1);
          const closedDir = norm(sub(l, h));
          const ang = 90 * openF;
          const ld = rotateToward(closedDir, n, ang);
          const tip = add(hf, mul(ld, len));
          const closedTip = add(hf, mul(closedDir, len));
          s += leaf(hf, ld, len);
          s += arc(hf, closedTip, tip, len);
        }
      } else if (kind === 'sliding' || kind === 'glazed_sliding' || kind === 'pocket') {
        const openF2 = o.open != null ? o.open : 0.35;
        const sdir = o.slide === 'right' ? d : mul(d, -1);
        const pT = Math.max(25, t * 0.18);
        const panel = (a, b, offN, fill) => {
          const q = mul(n, offN);
          const side = mul(n, pT / 2);
          return poly([add(add(a, q), side), add(add(b, q), side), sub(add(b, q), side), sub(add(a, q), side)], `fill="${fill}" ${S}`);
        };
        if (kind === 'pocket') {
          const shift = mul(sdir, o.width * openF2);
          const a = add(jA, shift), b = add(jB, shift);
          s += panel(a, b, 0, th.background);
          const pocketEnd = add(o.slide === 'right' ? jB : jA, mul(sdir, o.width));
          const pocketStart = o.slide === 'right' ? jB : jA;
          s += L(face(pocketStart, 0.45), face(pocketEnd, 0.45), `stroke-dasharray="${f(this.u)} ${f(this.u * 0.6)}"`);
          s += L(face(pocketStart, -0.45), face(pocketEnd, -0.45), `stroke-dasharray="${f(this.u)} ${f(this.u * 0.6)}"`);
        } else {
          const ov = Math.min(80, o.width * 0.05);
          const fillP = kind === 'glazed_sliding' ? mix(th.windowPane, th.background, 0.65) : th.background;
          const mid = c;
          const fixedHalf = o.slide === 'right' ? [jA, add(mid, mul(d, ov))] : [sub(mid, mul(d, ov)), jB];
          let moving = o.slide === 'right' ? [sub(mid, mul(d, ov)), jB] : [jA, add(mid, mul(d, ov))];
          const shift = mul(mul(sdir, -1), o.width * 0.5 * openF2);
          moving = [add(moving[0], shift), add(moving[1], shift)];
          s += panel(fixedHalf[0], fixedHalf[1], -t * 0.18, fillP);
          s += panel(moving[0], moving[1], t * 0.18, fillP);
          if (kind === 'glazed_sliding') { s += L(face(jA, 1), face(jB, 1)); s += L(face(jA, -1), face(jB, -1)); }
        }
        s += this.arrow(add(c, mul(n, -half - 2 * this.u)), sdir, Math.min(o.width * 0.4, 6 * this.u), th.doorStroke);
      } else if (kind === 'barn') {
        const openF2 = o.open != null ? o.open : 0.3;
        const sdir = o.slide === 'right' ? d : mul(d, -1);
        const shift = mul(sdir, o.width * openF2);
        const off = half + 30;
        const pa = add(add(jA, shift), mul(n, off)), pb = add(add(jB, shift), mul(n, off));
        s += poly([sub(pa, mul(d, 50)), add(pb, mul(d, 50)), add(add(pb, mul(d, 50)), mul(n, 50)), add(sub(pa, mul(d, 50)), mul(n, 50))], `fill="${th.background}" ${S}`);
        s += L(add(face(jA, 1), mul(n, 20)), add(add(face(jB, 1), mul(sdir, o.width)), mul(n, 20)), `stroke-dasharray="${f(this.u)} ${f(this.u * 0.6)}"`);
      } else if (kind === 'bifold') {
        const openF2 = o.open != null ? o.open : 0.7;
        const leaves = 4;
        const fromLeft = o.slide !== 'right';
        const start = face(fromLeft ? jA : jB, 1);
        const dirAlong = fromLeft ? d : mul(d, -1);
        const span = o.width * (1 - 0.55 * openF2);
        const depthF = Math.sqrt(Math.max(0, (o.width / leaves) ** 2 - (span / leaves) ** 2));
        const pts = [start];
        for (let i = 1; i <= leaves; i++) pts.push(add(add(start, mul(dirAlong, (span * i) / leaves)), mul(n, i % 2 ? depthF : 0)));
        s += `<polyline points="${P(pts)}" fill="none" stroke="${th.doorStroke}" stroke-width="${f(this.pen.med)}"/>`;
      } else if (kind === 'garage') {
        s += L(jA, jB, `stroke-width="${f(this.pen.med)}"`);
        const depth = Math.min(2600, o.width);
        const q = [face(jA, 1), face(jB, 1), add(face(jB, 1), mul(n, depth)), add(face(jA, 1), mul(n, depth))];
        s += `<polygon points="${P(q)}" fill="none" ${S} stroke-dasharray="${f(1.6 * this.u)} ${f(this.u)}"/>`;
      }
      if (o.type === 'door') this.ext.add(add(c, mul(n, o.width + half)));
    } else if (o.type === 'window') {
      this.usedLegend.windows.add(kind);
      const paneS = `stroke="${th.windowPane}" stroke-width="${f(this.pen.thin)}"`;
      s += L(face(jA, 1), face(jB, 1));
      s += L(face(jA, -1), face(jB, -1));
      s += L(face(jA, 1), face(jA, -1));
      s += L(face(jB, 1), face(jB, -1));
      const g1 = 0.12 * t;
      if (kind === 'fixed') {
        s += `<line x1="${f(add(jA, mul(n, g1))[0])}" y1="${f(add(jA, mul(n, g1))[1])}" x2="${f(add(jB, mul(n, g1))[0])}" y2="${f(add(jB, mul(n, g1))[1])}" ${paneS}/>`;
        s += `<line x1="${f(sub(jA, mul(n, g1))[0])}" y1="${f(sub(jA, mul(n, g1))[1])}" x2="${f(sub(jB, mul(n, g1))[0])}" y2="${f(sub(jB, mul(n, g1))[1])}" ${paneS}/>`;
      } else if (kind === 'sliding') {
        const ov = o.width * 0.05;
        const m1 = add(c, mul(d, ov)), m2 = sub(c, mul(d, ov));
        s += `<line x1="${f(add(jA, mul(n, g1))[0])}" y1="${f(add(jA, mul(n, g1))[1])}" x2="${f(add(m1, mul(n, g1))[0])}" y2="${f(add(m1, mul(n, g1))[1])}" ${paneS}/>`;
        s += `<line x1="${f(sub(m2, mul(n, g1))[0])}" y1="${f(sub(m2, mul(n, g1))[1])}" x2="${f(sub(jB, mul(n, g1))[0])}" y2="${f(sub(jB, mul(n, g1))[1])}" ${paneS}/>`;
      } else {
        s += `<line x1="${f(jA[0])}" y1="${f(jA[1])}" x2="${f(jB[0])}" y2="${f(jB[1])}" ${paneS}/>`;
        const dash = `stroke-dasharray="${f(this.u * 0.8)} ${f(this.u * 0.6)}"`;
        if ((kind === 'casement' || kind === 'tilt_turn') && o.hinge) {
          // folha(s) abrindo para fora (casement) / para dentro (tilt_turn)
          const nn = kind === 'casement' ? n : mul(n, -1);
          const legs = [[o.hinge === 'right' ? jB : jA, o.hinge === 'right' ? jA : jB]];
          for (const [h, l] of legs) {
            const hf = add(h, mul(nn, half)), len = dist(h, l);
            const cd = norm(sub(l, h));
            const tip = add(hf, mul(rotateToward(cd, nn, 90), len));
            s += `<line x1="${f(hf[0])}" y1="${f(hf[1])}" x2="${f(tip[0])}" y2="${f(tip[1])}" ${S} ${dash}/>`;
            s += arc(hf, add(hf, mul(cd, len)), tip, len, dash);
          }
        } else if (kind === 'tilt' || kind === 'tilt_turn') {
          const inner = mul(n, -(half + Math.min(400, o.width * 0.25)));
          s += `<polyline points="${P([face(jA, -1), add(c, inner), face(jB, -1)])}" fill="none" ${S} ${dash}/>`;
        }
      }
    } else {
      // vão sem folha (cased opening): verga tracejada
      const dash = `stroke-dasharray="${f(this.u * 1.2)} ${f(this.u * 0.8)}"`;
      s += L(face(jA, 1), face(jB, 1), dash);
      s += L(face(jA, -1), face(jB, -1), dash);
    }
    this.push('openings', s, o.line, o.type, o.id);
  }
  arrow(at, dir, len, color) {
    const a = sub(at, mul(dir, len / 2)), b = add(at, mul(dir, len / 2));
    const hs = Math.min(len * 0.35, 1.4 * this.u);
    const p1 = add(sub(b, mul(dir, hs)), mul(rightN(dir), hs * 0.5)), p2 = add(sub(b, mul(dir, hs)), mul(leftN(dir), hs * 0.5));
    return `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" stroke="${color}" stroke-width="${f(this.pen.thin)}"/><polygon points="${P([b, p1, p2])}" fill="${color}"/>`;
  }
  drawOpeningTags() {
    const u = this.u, th = this.theme;
    let nd = 0, nw = 0;
    for (const o of this.res.openings) {
      if (o.type === 'opening') continue;
      const g = this.openingGeom(o);
      if (!g) continue;
      const tag = o.type === 'door' ? `D${String(++nd).padStart(2, '0')}` : `W${String(++nw).padStart(2, '0')}`;
      this.openingTags.set(o.id, tag);
      const label = this.settings.schedules.openingsSizes ? `${tag} ${Math.round(o.width / 10)}` : tag;
      // etiqueta do lado sem folha (ou exterior)
      const side = o.type === 'door' ? -1 : 1;
      const p = add(g.c, mul(g.n, side * (g.t / 2 + 3.2 * u)));
      const size = 2 * u;
      const w = label.length * size * 0.62 + 1.2 * u;
      const s = `<rect x="${f(p[0] - w / 2)}" y="${f(p[1] - size * 0.85)}" width="${f(w)}" height="${f(size * 1.5)}" rx="${f(size * 0.3)}" fill="${th.background}" stroke="${th.annotation}" stroke-width="${f(this.pen.xthin)}"/>` + this.text(p[0], p[1] + size * 0.3, label, size, { fill: th.annotation });
      this.ext.add([p[0] - w / 2, p[1] - size]);
      this.push('tags', s, o.line, 'tag', o.id);
    }
  }

  // ---------- furniture ----------
  drawFurniture(fu) {
    const th = this.theme, u = this.u;
    this.ext.addAll(fu.corners);
    if (fu.catalogued) this.usedLegend.furniture.add(fu.category);
    const tf = `translate(${f(fu.center[0])} ${f(fu.center[1])}) rotate(${f(fu.rot)})${fu.mirror ? ' scale(-1 1)' : ''}`;
    let fill = th.furnitureFill;
    if (th.washFloors) fill = mix(th.furnitureFill, '#e9d3b0', 0.18);
    const sym = drawSymbol(fu.family, fu.along, fu.depth, {
      stroke: th.furnitureStroke, fill, thin: this.pen.xthin, green: th.outdoorLawn, seats: SEAT_TABLES.includes(fu.category), category: fu.category,
    });
    let s = `<g transform="${tf}">${sym}</g>`;
    if (!fu.catalogued && fu.label !== '') {
      const label = fu.label || fu.category.replace(/_/g, ' ');
      const size = 2 * u;
      const fitsH = label.length * size * 0.56 <= fu.rect.w * 0.92 && size < fu.rect.h * 0.9;
      const fitsV = label.length * size * 0.56 <= fu.rect.h * 0.92 && size < fu.rect.w * 0.9;
      if (fitsH) s += this.text(fu.center[0], fu.center[1] + size * 0.35, label, size, { fill: th.furnitureLabel, noExt: true });
      else if (fitsV) s += this.text(fu.center[0], fu.center[1] + size * 0.35, label, size, { fill: th.furnitureLabel, rot: -90, noExt: true });
    }
    this.push('furniture', s, fu.line, 'furniture', fu.id);
  }

  // ---------- vertical circulation ----------
  treads(x, y, w, h, runDir, going = 280) {
    const th = this.theme;
    const vertical = Math.abs(runDir[1]) > 0.5;
    const run = vertical ? h : w;
    const n = Math.max(2, Math.round(run / going));
    let s = '';
    for (let i = 1; i < n; i++) {
      const k = (run * i) / n;
      if (vertical) s += `<line x1="${f(x)}" y1="${f(y + k)}" x2="${f(x + w)}" y2="${f(y + k)}" stroke="${th.stair}" stroke-width="${f(this.pen.xthin)}"/>`;
      else s += `<line x1="${f(x + k)}" y1="${f(y)}" x2="${f(x + k)}" y2="${f(y + h)}" stroke="${th.stair}" stroke-width="${f(this.pen.xthin)}"/>`;
    }
    return { s, n };
  }
  drawStair(st) {
    const th = this.theme, u = this.u;
    const S = `stroke="${th.stair}" stroke-width="${f(this.pen.thin)}"`;
    let s = '';
    this.ext.addAll(rectPts(st.x, st.y, st.w, st.h));
    const label = st.dir === 'up' ? this.T.up : this.T.down;
    if (st.pieces) {
      for (const p of st.pieces) {
        s += `<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" fill="${th.background}" ${S}/>`;
        if (p.kind === 'flight') s += this.treads(p.x, p.y, p.w, p.h, p.runDir).s;
        else if (p.winders) {
          // degraus em leque a partir do canto interno do patamar
          const corners = rectPts(p.x, p.y, p.w, p.h);
          const i = st.pieces.indexOf(p);
          const prev = st.pieces[i - 1], next = st.pieces[i + 1];
          const ref = prev && next ? lerp([prev.x + prev.w / 2, prev.y + prev.h / 2], [next.x + next.w / 2, next.y + next.h / 2], 0.5) : [p.x, p.y];
          corners.sort((a, b) => dist(a, ref) - dist(b, ref));
          const inner = corners[0];
          const far = corners[3];
          const N = Math.max(2, p.winders);
          for (let k = 1; k < N; k++) {
            const ang = (Math.PI / 2) * (k / N);
            const dx = Math.sign(far[0] - inner[0]), dy = Math.sign(far[1] - inner[1]);
            const v = [Math.cos(ang) * dx, Math.sin(ang) * dy];
            const sc = Math.min(Math.abs(p.w / (v[0] || 1e-9)), Math.abs(p.h / (v[1] || 1e-9)));
            const e = add(inner, mul(v, sc));
            s += `<line x1="${f(inner[0])}" y1="${f(inner[1])}" x2="${f(e[0])}" y2="${f(e[1])}" stroke="${th.stair}" stroke-width="${f(this.pen.xthin)}"/>`;
          }
        }
      }
      const path = st.path;
      s += `<polyline points="${P(path)}" fill="none" ${S}/>`;
      const last = path[path.length - 1], prevPt = path[path.length - 2] || path[0];
      s += this.arrowHead(last, norm(sub(last, prevPt)), th.stair);
      s += this.text(path[0][0], path[0][1] + 1 * u, label, 2 * u, { fill: th.stair, noExt: true });
    } else {
      s += `<rect x="${f(st.x)}" y="${f(st.y)}" width="${f(st.w)}" height="${f(st.h)}" fill="${th.background}" ${S}/>`;
      s += this.treads(st.x, st.y, st.w, st.h, st.runDir).s;
      const c = [st.x + st.w / 2, st.y + st.h / 2];
      const vertical = Math.abs(st.runDir[1]) > 0.5;
      const half = (vertical ? st.h : st.w) / 2 - 150;
      const a = sub(c, mul(st.runDir, half)), b = add(c, mul(st.runDir, half));
      s += `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" ${S}/>`;
      s += `<circle cx="${f(a[0])}" cy="${f(a[1])}" r="${f(0.6 * u)}" fill="${th.stair}"/>`;
      s += this.arrowHead(b, st.runDir, th.stair);
      // linha de corte
      if (st.dir === 'up') {
        const m1 = vertical ? [st.x, c[1] + st.h * 0.1] : [c[0] + st.w * 0.1, st.y];
        const m2 = vertical ? [st.x + st.w, c[1] - st.h * 0.05] : [c[0] - st.w * 0.05, st.y + st.h];
        s += `<line x1="${f(m1[0])}" y1="${f(m1[1])}" x2="${f(m2[0])}" y2="${f(m2[1])}" stroke="${th.stair}" stroke-width="${f(this.pen.med)}"/>`;
      }
      const lp = sub(a, mul(st.runDir, -1.2 * u));
      s += this.text(lp[0] + (vertical ? 0 : 0), lp[1] + (vertical ? 3 * u : 0.7 * u), label, 2 * u, { fill: th.stair, noExt: true });
    }
    this.push('stairs', s, st.line, 'stair', st.id);
  }
  arrowHead(p, dir, color) {
    const hs = 1.6 * this.u;
    const b = sub(p, mul(dir, hs));
    return `<polygon points="${P([p, add(b, mul(rightN(dir), hs * 0.45)), add(b, mul(leftN(dir), hs * 0.45))])}" fill="${color}"/>`;
  }
  drawElevator(e) {
    const th = this.theme;
    this.ext.addAll(rectPts(e.x, e.y, e.w, e.h));
    const S = `stroke="${th.stair}" stroke-width="${f(this.pen.thin)}"`;
    const inset = Math.min(e.w, e.h) * 0.12;
    const s = `<rect x="${f(e.x)}" y="${f(e.y)}" width="${f(e.w)}" height="${f(e.h)}" fill="${th.background}" ${S}/>`
      + `<rect x="${f(e.x + inset)}" y="${f(e.y + inset)}" width="${f(e.w - 2 * inset)}" height="${f(e.h - 2 * inset)}" fill="none" ${S}/>`
      + `<line x1="${f(e.x + inset)}" y1="${f(e.y + inset)}" x2="${f(e.x + e.w - inset)}" y2="${f(e.y + e.h - inset)}" ${S}/>`
      + `<line x1="${f(e.x + e.w - inset)}" y1="${f(e.y + inset)}" x2="${f(e.x + inset)}" y2="${f(e.y + e.h - inset)}" ${S}/>`;
    this.push('stairs', s, e.line, 'elevator', e.id);
  }
  drawEscalator(e) {
    const th = this.theme;
    this.ext.addAll(rectPts(e.x, e.y, e.w, e.h));
    const S = `stroke="${th.stair}" stroke-width="${f(this.pen.thin)}"`;
    let s = `<rect x="${f(e.x)}" y="${f(e.y)}" width="${f(e.w)}" height="${f(e.h)}" fill="${th.background}" ${S}/>`;
    s += this.treads(e.x, e.y, e.w, e.h, e.runDir, 400).s;
    const c = [e.x + e.w / 2, e.y + e.h / 2];
    const half = (Math.abs(e.runDir[1]) > 0.5 ? e.h : e.w) / 2 - 200;
    s += `<line x1="${f(sub(c, mul(e.runDir, half))[0])}" y1="${f(sub(c, mul(e.runDir, half))[1])}" x2="${f(add(c, mul(e.runDir, half))[0])}" y2="${f(add(c, mul(e.runDir, half))[1])}" ${S}/>`;
    s += this.arrowHead(add(c, mul(e.runDir, half)), e.runDir, th.stair);
    this.push('stairs', s, e.line, 'escalator', e.id);
  }
  drawColumn(c) {
    const th = this.theme;
    this.ext.addAll(rectPts(c.x, c.y, c.w, c.h));
    const s = `<rect x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${f(c.h)}" fill="${th.column}" stroke="${th.wallStroke}" stroke-width="${f(this.pen.thin)}"/>`;
    this.push('columns', s, c.line, 'column', c.id);
  }
  drawVoid(v) {
    const th = this.theme, u = this.u;
    this.ext.addAll(v.pts);
    const dash = `stroke-dasharray="${f(1.6 * u)} ${f(u)}"`;
    const b = bboxOf(v.pts);
    let s = `<polygon points="${P(v.pts)}" fill="${th.background}" stroke="${th.void}" stroke-width="${f(this.pen.thin)}" ${dash}/>`;
    s += `<line x1="${f(b.x0)}" y1="${f(b.y0)}" x2="${f(b.x1)}" y2="${f(b.y1)}" stroke="${th.void}" stroke-width="${f(this.pen.xthin)}" ${dash}/>`;
    s += `<line x1="${f(b.x1)}" y1="${f(b.y0)}" x2="${f(b.x0)}" y2="${f(b.y1)}" stroke="${th.void}" stroke-width="${f(this.pen.xthin)}" ${dash}/>`;
    for (const [a, c] of v.railSegs) s += `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(c[0])}" y2="${f(c[1])}" stroke="${th.wallStroke}" stroke-width="${f(this.pen.med * 1.6)}"/>`;
    this.push('voids', s, v.line, 'void', v.id);
  }

  // ---------- site lines ----------
  drawFence(fe) {
    const th = this.theme, u = this.u;
    const pts = fe.closed ? [...fe.pts, fe.pts[0]] : fe.pts;
    this.ext.addAll(pts);
    const S = `stroke="${th.fence}" stroke-width="${f(this.pen.thin)}"`;
    let s = `<polyline points="${P(pts)}" fill="none" ${S}/>`;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = dist(a, b), d = norm(sub(b, a)), n = leftN(d);
      if (fe.style === 'panel') {
        s += `<line x1="${f(add(a, mul(n, 0.6 * u))[0])}" y1="${f(add(a, mul(n, 0.6 * u))[1])}" x2="${f(add(b, mul(n, 0.6 * u))[0])}" y2="${f(add(b, mul(n, 0.6 * u))[1])}" ${S}/>`;
      }
      const stepPost = 2500;
      for (let k = 0; k <= L + 1; k += fe.style === 'picket' ? 2500 : stepPost) {
        const p = add(a, mul(d, Math.min(k, L)));
        s += `<rect x="${f(p[0] - 0.7 * u)}" y="${f(p[1] - 0.7 * u)}" width="${f(1.4 * u)}" height="${f(1.4 * u)}" fill="${th.fence}"/>`;
      }
      if (fe.style === 'picket') {
        for (let k = 300; k < L; k += 300) {
          const p = add(a, mul(d, k));
          s += `<line x1="${f(sub(p, mul(n, 0.6 * u))[0])}" y1="${f(sub(p, mul(n, 0.6 * u))[1])}" x2="${f(add(p, mul(n, 0.6 * u))[0])}" y2="${f(add(p, mul(n, 0.6 * u))[1])}" ${S}/>`;
        }
      }
    }
    this.push('fences', s, fe.line, 'fence', fe.id);
  }
  drawRoute(ro) {
    const u = this.u;
    const style = {
      ped: ['#2f7d32', `${f(1.2 * u)} ${f(0.8 * u)}`], veh: ['#555555', `${f(3 * u)} ${f(u)} ${f(0.6 * u)} ${f(u)}`],
      fire: ['#c62828', `${f(2 * u)} ${f(u)}`], service: ['#ef6c00', `${f(2.5 * u)} ${f(1.2 * u)}`],
    }[ro.kind];
    this.ext.addAll(ro.pts);
    let s = `<polyline points="${P(ro.pts)}" fill="none" stroke="${style[0]}" stroke-width="${f(this.pen.med)}" stroke-dasharray="${style[1]}"/>`;
    const n = ro.pts.length;
    if (n >= 2) s += this.arrowHead(ro.pts[n - 1], norm(sub(ro.pts[n - 1], ro.pts[n - 2])), style[0]);
    if (ro.label) s += this.text(ro.pts[0][0], ro.pts[0][1] - 1.5 * u, ro.label, 2.2 * u, { fill: style[0], anchor: 'start' });
    this.push('fences', s, ro.line, 'route', ro.id);
  }
  drawRoof(rf) {
    const th = this.theme, u = this.u;
    this.ext.addAll(rf.pts);
    const s = `<polygon points="${P(rf.pts)}" fill="none" stroke="${th.roof}" stroke-width="${f(this.pen.med)}" stroke-dasharray="${f(2.4 * u)} ${f(1.2 * u)}"/>`;
    this.push('roof', s, rf.line, 'roof');
  }

  // ---------- dims ----------
  dimLinear(a, b, offset, text, opts = {}) {
    const th = this.theme, u = this.u;
    const L = dist(a, b);
    if (L < 1) return '';
    const d = norm(sub(b, a));
    const n = leftN(d);
    const A = add(a, mul(n, offset)), B = add(b, mul(n, offset));
    const sg = Math.sign(offset) || 1;
    const S = `stroke="${th.dim}" stroke-width="${f(this.pen.xthin)}"`;
    let s = '';
    if (Math.abs(offset) > 0.5 && !opts.noExtLines) {
      const g = opts.extFrom != null ? opts.extFrom : Math.min(1.2 * u, Math.abs(offset) * 0.3);
      const a0 = add(a, mul(n, sg * g)), b0 = add(b, mul(n, sg * g));
      const a1 = add(A, mul(n, sg * 1.2 * u)), b1 = add(B, mul(n, sg * 1.2 * u));
      s += `<line x1="${f(a0[0])}" y1="${f(a0[1])}" x2="${f(a1[0])}" y2="${f(a1[1])}" ${S}/><line x1="${f(b0[0])}" y1="${f(b0[1])}" x2="${f(b1[0])}" y2="${f(b1[1])}" ${S}/>`;
    }
    const ext = 1.2 * u;
    const A2 = sub(A, mul(d, ext)), B2 = add(B, mul(d, ext));
    s += `<line x1="${f(A2[0])}" y1="${f(A2[1])}" x2="${f(B2[0])}" y2="${f(B2[1])}" ${S}/>`;
    const tick = (p) => { const v = mul(norm(add(d, n)), 1.1 * u); return `<line x1="${f(p[0] - v[0])}" y1="${f(p[1] - v[1])}" x2="${f(p[0] + v[0])}" y2="${f(p[1] + v[1])}" stroke="${th.dim}" stroke-width="${f(this.pen.thin * 1.3)}"/>`; };
    s += tick(A) + tick(B);
    const label = text != null ? text : String(Math.round(L));
    let ang = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
    if (ang > 90.01 || ang <= -90) ang += 180;
    const size = 2.5 * u * (opts.small ? 0.85 : 1);
    const tw = label.length * size * 0.56;
    const mid = lerp(A, B, 0.5);
    let tp = add(mid, mul(n, sg * 0.9 * u));
    if (tw > L * 0.95 && opts.stagger) tp = add(tp, mul(n, sg * size * 1.1));
    // texto: ajusta a linha de base para ficar sobre a linha de cota
    const off = mul(n, sg > 0 ? 0 : size * 0.8);
    const baseN = leftN([Math.cos((ang * Math.PI) / 180), Math.sin((ang * Math.PI) / 180)]);
    const flip = dot(baseN, n) * sg < 0;
    tp = add(tp, flip ? mul(baseN, -size * 0.8) : [0, 0]);
    void off;
    s += this.text(tp[0], tp[1], label, size, { fill: th.dim, rot: ang });
    this.ext.add(A2); this.ext.add(B2);
    return s;
  }
  drawDim(d) {
    const th = this.theme, u = this.u;
    let s = '';
    if (d.kind === 'linear') s = this.dimLinear(d.a, d.b, d.offset, d.text);
    else if (d.kind === 'radius') {
      const dir = norm(sub(d.to, d.center));
      s += `<line x1="${f(d.center[0])}" y1="${f(d.center[1])}" x2="${f(d.to[0])}" y2="${f(d.to[1])}" stroke="${th.dim}" stroke-width="${f(this.pen.xthin)}"/>`;
      s += this.arrowHead(d.to, dir, th.dim);
      s += `<circle cx="${f(d.center[0])}" cy="${f(d.center[1])}" r="${f(0.5 * u)}" fill="${th.dim}"/>`;
      const m = lerp(d.center, d.to, 0.55);
      s += this.text(m[0], m[1] - 0.8 * u, d.text || `R ${Math.round(d.r)}`, 2.5 * u, { fill: th.dim });
      this.ext.add(d.center); this.ext.add(d.to);
    } else if (d.kind === 'diameter') {
      const a = [d.center[0] - d.r, d.center[1]], b = [d.center[0] + d.r, d.center[1]];
      s += `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" stroke="${th.dim}" stroke-width="${f(this.pen.xthin)}"/>`;
      s += this.arrowHead(a, [-1, 0], th.dim) + this.arrowHead(b, [1, 0], th.dim);
      s += this.text(d.center[0] + d.r * 0.4, d.center[1] - 0.8 * u, d.text || `Ø ${Math.round(2 * d.r)}`, 2.5 * u, { fill: th.dim });
    }
    this.push('dims', s, d.line, 'dim');
  }
  drawAutoDims(scope) {
    const u = this.u;
    const walls = this.res.walls.filter((w) => w.status !== 'demolish');
    const ext = new Ext();
    if (walls.length) for (const w of walls) for (const p of w._polys || []) ext.addAll(p);
    else for (const r of this.res.rooms) ext.addAll(r.pts);
    if (ext.empty()) return;
    const B = ext;
    const sides = scope === 'all' ? ['top', 'bottom', 'left', 'right'] : ['top', 'left'];
    const chains = scope === 'all' ? ['openings', 'rooms', 'overall'] : [scope];
    const axisList = this.settings.axes;
    let s = '';
    for (const side of sides) {
      const horiz = side === 'top' || side === 'bottom';
      const lo = horiz ? B.x0 : B.y0, hi = horiz ? B.x1 : B.y1;
      const faceCoord = side === 'top' ? B.y0 : side === 'bottom' ? B.y1 : side === 'left' ? B.x0 : B.x1;
      const outward = side === 'top' || side === 'left' ? -1 : 1;
      let level = 0;
      for (const ch of chains) {
        let ticks = [];
        if (ch === 'overall') ticks = [lo, hi];
        else if (ch === 'rooms') {
          if (axisList && (horiz ? axisList.xList.length : axisList.yList.length)) {
            ticks = [lo, hi, ...(horiz ? axisList.xList : axisList.yList).map((a) => a.pos)];
          } else {
            ticks = [lo, hi];
            for (const r of this.res.rooms) {
              if (horiz) ticks.push(r.x, r.x + r.w); else ticks.push(r.y, r.y + r.h);
            }
          }
        } else if (ch === 'walls') {
          ticks = [lo, hi];
          for (const w of walls) {
            for (let i = 1; i < w.run.length; i++) {
              const a = w.run[i - 1], b = w.run[i];
              const perp = horiz ? Math.abs(a[0] - b[0]) < 0.5 : Math.abs(a[1] - b[1]) < 0.5;
              if (!perp) continue;
              const reach = horiz ? (outward < 0 ? Math.min(a[1], b[1]) : Math.max(a[1], b[1])) : (outward < 0 ? Math.min(a[0], b[0]) : Math.max(a[0], b[0]));
              if (Math.abs(reach - faceCoord) <= w.t + 1) {
                const c = horiz ? a[0] : a[1];
                ticks.push(c - w.t / 2, c + w.t / 2);
              }
            }
          }
        } else if (ch === 'openings') {
          let any = false;
          ticks = [lo, hi];
          for (const o of this.res.openings) {
            if (!o.exterior) continue;
            const g = this.openingGeom(o);
            if (!g) continue;
            const along = horiz ? Math.abs(g.d[0]) > 0.99 : Math.abs(g.d[1]) > 0.99;
            if (!along) continue;
            const coord = horiz ? g.c[1] : g.c[0];
            if (Math.abs(coord - faceCoord) > g.t + 1) continue;
            any = true;
            ticks.push(horiz ? g.jA[0] : g.jA[1], horiz ? g.jB[0] : g.jB[1]);
          }
          // cantos da fachada
          if (!any) continue;
        }
        ticks = [...new Set(ticks.map((v) => Math.round(v)))].filter((v) => v >= lo - 1 && v <= hi + 1).sort((a, b) => a - b);
        if (ticks.length < 2) continue;
        level++;
        const offDist = (6 + (level - 1) * 7) * u;
        const lineCoord = faceCoord + outward * offDist;
        for (let i = 1; i < ticks.length; i++) {
          let a, b;
          if (horiz) { a = [ticks[i - 1], faceCoord]; b = [ticks[i], faceCoord]; }
          else { a = [faceCoord, ticks[i - 1]]; b = [faceCoord, ticks[i]]; }
          // a normal à esquerda de a→b deve apontar para fora
          const d = norm(sub(b, a));
          const n = leftN(d);
          const want = horiz ? [0, outward] : [outward, 0];
          const sign = dot(n, want) > 0 ? 1 : -1;
          s += this.dimLinear(a, b, sign * offDist, null, { extFrom: (level - 1) * 7 * u + 1.5 * u, small: true, stagger: true });
        }
        void lineCoord;
      }
    }
    this.push('dims', s, null);
  }
  drawAxes(ax) {
    const th = this.theme, u = this.u;
    const e = this.ext.empty() ? { x0: 0, y0: 0, x1: 10000, y1: 10000 } : this.ext.clone();
    const pad = 4 * u, r = 3.2 * u;
    const S = `stroke="${th.axis}" stroke-width="${f(this.pen.xthin)}" stroke-dasharray="${f(4 * u)} ${f(u)} ${f(0.6 * u)} ${f(u)}"`;
    let s = '';
    const bubble = (x, y, label) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${th.background}" stroke="${th.axis}" stroke-width="${f(this.pen.thin)}"/>` + this.text(x, y + r * 0.38, label, r * 1.05, { fill: th.axis });
    for (const a of ax.xList) {
      const y0 = e.y0 - pad, y1 = e.y1 + pad;
      s += `<line x1="${f(a.pos)}" y1="${f(y0)}" x2="${f(a.pos)}" y2="${f(y1)}" ${S}/>`;
      s += bubble(a.pos, y0 - r, a.label) + bubble(a.pos, y1 + r, a.label);
      this.ext.add([a.pos, y0 - 2 * r]); this.ext.add([a.pos, y1 + 2 * r]);
    }
    for (const a of ax.yList) {
      const x0 = e.x0 - pad, x1 = e.x1 + pad;
      s += `<line x1="${f(x0)}" y1="${f(a.pos)}" x2="${f(x1)}" y2="${f(a.pos)}" ${S}/>`;
      s += bubble(x0 - r, a.pos, a.label) + bubble(x1 + r, a.pos, a.label);
      this.ext.add([x0 - 2 * r, a.pos]); this.ext.add([x1 + 2 * r, a.pos]);
    }
    this.push('marks', s, null);
  }
  drawSection(sc) {
    const th = this.theme, u = this.u;
    const d = norm(sub(sc.b, sc.a));
    const look = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[sc.look];
    const a = sc.a, b = sc.b;
    let s = `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" stroke="${th.section}" stroke-width="${f(this.pen.xthin)}" stroke-dasharray="${f(5 * u)} ${f(u)} ${f(u)} ${f(u)}"/>`;
    const r = 3 * u;
    for (const [p, k] of [[a, -1], [b, 1]]) {
      const q = add(p, mul(d, k * 2 * u));
      s += `<line x1="${f(p[0])}" y1="${f(p[1])}" x2="${f(q[0])}" y2="${f(q[1])}" stroke="${th.section}" stroke-width="${f(this.pen.heavy)}"/>`;
      const c = add(q, mul(d, k * r));
      s += `<circle cx="${f(c[0])}" cy="${f(c[1])}" r="${f(r)}" fill="${th.background}" stroke="${th.section}" stroke-width="${f(this.pen.thin)}"/>`;
      const tip = add(c, mul(look, r * 1.9));
      s += `<polygon points="${P([tip, add(c, mul(rightN(look), r)), add(c, mul(leftN(look), r))])}" fill="${th.section}"/>`;
      s += `<circle cx="${f(c[0])}" cy="${f(c[1])}" r="${f(r)}" fill="${th.background}" stroke="${th.section}" stroke-width="${f(this.pen.thin)}"/>`;
      s += this.text(c[0], c[1] + r * 0.4, sc.name, r * 1.05, { fill: th.section, weight: 700 });
      this.ext.add(c, r * 2);
    }
    this.push('marks', s, sc.line, 'section');
  }
  drawNorth() {
    const nt = this.settings.north;
    if (nt.hidden || (!nt.set && !this.settings.site)) return;
    const th = this.theme, u = this.u;
    const e = this.ext.empty() ? { x1: 0, y0: 0 } : this.ext;
    const r = 6 * u;
    const c = [e.x1 + r + 2 * u, e.y0 + r];
    const ang = nt.deg;
    const tipV = rotPt([0, -r], ang);
    const tip = add(c, tipV), tail = sub(c, mul(tipV, 0.75));
    const side = rotPt([r * 0.38, r * 0.25], ang);
    const side2 = rotPt([-r * 0.38, r * 0.25], ang);
    let s = `<circle cx="${f(c[0])}" cy="${f(c[1])}" r="${f(r)}" fill="none" stroke="${th.annotation}" stroke-width="${f(this.pen.xthin)}"/>`;
    s += `<polygon points="${P([tip, add(c, side), tail])}" fill="${th.annotation}"/>`;
    s += `<polygon points="${P([tip, add(c, side2), tail])}" fill="${th.background}" stroke="${th.annotation}" stroke-width="${f(this.pen.xthin)}"/>`;
    const lp = add(c, mul(norm(tipV), r + 2.4 * u));
    s += this.text(lp[0], lp[1] + 1.2 * u, this.T.north, 3 * u, { fill: th.annotation, weight: 700 });
    this.ext.add(c, r + 4 * u);
    this.push('marks', s, null);
  }
  drawScaleBar() {
    if (!this.settings.scale || this.settings.scaleHidden) return;
    const th = this.theme, u = this.u;
    if (this.ext.empty()) return;
    const target = 45 * u;
    const nice = [500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000];
    const total = nice.reduce((best, v) => (Math.abs(v - target) < Math.abs(best - target) ? v : best), nice[0]);
    const segs = 4;
    const x0 = this.ext.x0, y0 = this.ext.y1 + 4 * u;
    const h = 1.2 * u;
    let s = '';
    for (let i = 0; i < segs; i++) {
      s += `<rect x="${f(x0 + (total * i) / segs)}" y="${f(y0)}" width="${f(total / segs)}" height="${f(h)}" fill="${i % 2 ? th.background : th.annotation}" stroke="${th.annotation}" stroke-width="${f(this.pen.xthin)}"/>`;
    }
    const lbl = (v) => (v >= 1000 ? fmtNum(v / 1000, v % 1000 ? 1 : 0, this.dec) + ' m' : v + ' mm');
    s += this.text(x0, y0 + h + 3 * u, '0', 2 * u, { fill: th.annotation });
    s += this.text(x0 + total, y0 + h + 3 * u, lbl(total), 2 * u, { fill: th.annotation });
    s += this.text(x0 + total + 2 * u, y0 + h * 0.9, `1:${this.settings.scale}`, 2.2 * u, { fill: th.annotation, anchor: 'start' });
    this.push('marks', s, null);
  }

  // ---------- tables (sheet band) ----------
  buildTables(scaleDenom, onPaper) {
    const u = this.u, T = this.T, st = this.settings;
    const tables = [];
    const dec = this.dec;
    const rooms = this.res.rooms;
    if (st.schedules.rooms) {
      const net = !!st.schedules.roomsNet;
      const cols = [T.no, T.name, T.area, ...(net ? [T.net_area] : [])];
      const rows = [];
      const groups = new Map();
      for (const r of rooms) {
        const z = r.zone || '';
        if (!groups.has(z)) groups.set(z, []);
        groups.get(z).push(r);
      }
      let i = 0, total = 0, totalNet = 0;
      const zoned = groups.size > 1 || (groups.size === 1 && !groups.has(''));
      for (const [z, rs] of groups) {
        if (zoned) rows.push({ cells: [this.res.zones?.[z] ? `${this.res.zones[z]}` : z || T.no_zone, '', '', ...(net ? [''] : [])], bold: true });
        let sub = 0, subN = 0;
        for (const r of rs) {
          const info = this.model.roomInfo.get(r.id) || {};
          i++;
          sub += info.area_m2 || 0; subN += info.net_area_m2 || 0;
          rows.push({ cells: [String(i), r.label || r.id, fmtNum(info.area_m2 || 0, 2, dec), ...(net ? [fmtNum(info.net_area_m2 || 0, 2, dec)] : [])] });
        }
        if (zoned) rows.push({ cells: ['', T.subtotal, fmtNum(sub, 2, dec), ...(net ? [fmtNum(subN, 2, dec)] : [])], italic: true });
        total += sub; totalNet += subN;
      }
      rows.push({ cells: ['', T.total, fmtNum(total, 2, dec), ...(net ? [fmtNum(totalNet, 2, dec)] : [])], bold: true });
      tables.push({ title: T.room_schedule, cols, rows, widths: [8, 34, 18, ...(net ? [20] : [])] });
    }
    if (st.schedules.openings) {
      if (!this.openingTags.size) this.drawOpeningTagsSilently();
      const rows = [];
      for (const o of this.res.openings) {
        const tag = this.openingTags.get(o.id);
        if (!tag) continue;
        const roomsTxt = (o.rooms && o.rooms.length ? o.rooms.map((id) => { const r = this.res.rooms.find((x) => x.id === id); return r ? r.label || r.id : id; }).join(' / ') : '') + (o.exterior ? ` (${T.exterior})` : '');
        const hand = o.type === 'door' && (o.kind === 'hinged') ? (o.hingeStart ? T.left : T.right) : '';
        rows.push({ cells: [tag, roomsTxt, String(Math.round(o.width)), T[o.kind] || o.kind, hand] });
      }
      tables.push({ title: T.opening_schedule, cols: [T.tag, T.rooms, T.width, T.type, T.hand], rows, widths: [9, 40, 12, 22, 12] });
    }
    if (st.schedules.outdoor) {
      const rows = [];
      let total = 0;
      for (const o of this.res.outdoors) {
        if (!o.explicitId && !o.label) continue;
        total += o.area / 1e6;
        rows.push({ cells: [o.label || o.id, T[o.kind] || o.kind, fmtNum(o.area / 1e6, 2, dec)] });
      }
      rows.push({ cells: [T.total, '', fmtNum(total, 2, dec)], bold: true });
      tables.push({ title: T.outdoor_schedule, cols: [T.name, T.kind, T.area], rows, widths: [30, 20, 18] });
    }
    if (st.legend) {
      const rows = [];
      for (const m of this.usedLegend.materials) rows.push({ swatch: { type: 'hatch', v: m }, cells: ['', T[m] || m] });
      for (const s2 of this.usedLegend.status) rows.push({ swatch: { type: 'status', v: s2 }, cells: ['', s2 === 'demolish' ? T.demolished : T.new] });
      for (const fl of this.usedLegend.floors) rows.push({ swatch: { type: 'floor', v: fl }, cells: ['', (T[fl] || fl) + (fl === 'tile' || fl === 'concrete' ? ' floor' : '')] });
      for (const od of this.usedLegend.outdoor) rows.push({ swatch: { type: 'outdoor', v: od }, cells: ['', T[od] || od] });
      for (const wk of this.usedLegend.windows) rows.push({ swatch: { type: 'window', v: wk }, cells: ['', `${T.window}: ${T[wk] || wk}`] });
      if (st.legend === 'all') for (const fc of this.usedLegend.furniture) rows.push({ cells: ['•', fc.replace(/_/g, ' ')] });
      if (rows.length) tables.push({ title: T.legend, cols: ['', ''], rows, widths: [12, 30], legend: true });
    }
    if (st.notes.length) {
      const rows = st.notes.map((n, i) => ({ cells: [String(i + 1), n] }));
      tables.push({ title: T.notes, cols: ['', ''], rows, widths: [6, Math.min(90, Math.max(30, Math.max(...st.notes.map((n) => n.length)) * 1.3))], noHeader: true });
    }
    // carimbo
    const titleRows = [];
    if (!st.titleHidden) {
      const tt = st.title;
      titleRows.push([this.title, '', true]);
      if (tt.project) titleRows.push([T.project, tt.project]);
      if (tt.drawn_by) titleRows.push([T.drawn_by, tt.drawn_by]);
      if (tt.date) titleRows.push([T.date, tt.date]);
      if (tt.number) titleRows.push([T.number, tt.number]);
      if (tt.revision) titleRows.push([T.revision, tt.revision]);
      if (this.storey.name || !this.storey.implicit) titleRows.push([T.level, this.storey.name ? `${this.storey.n} — ${this.storey.name}` : String(this.storey.n)]);
      titleRows.push([T.scale, scaleDenom && onPaper ? `1:${scaleDenom}` : scaleDenom && !onPaper ? `1:${scaleDenom} (${T.not_to_scale})` : T.not_to_scale]);
    }
    const rowH = 4.2 * u, titleH = 5 * u, padX = 1.5 * u, gapT = 6 * u;
    const measured = tables.map((t) => {
      const widths = t.widths.map((w, ci) => Math.max(w * u, ...[t.cols[ci] || '', ...t.rows.map((r) => r.cells[ci] || '')].map((c) => String(c).length * 2.2 * u * 0.58 + 2 * padX)));
      const w = widths.reduce((a, b) => a + b, 0);
      const h = titleH + (t.noHeader ? 0 : rowH) + t.rows.length * rowH;
      return { ...t, widthsMm: widths, w, h };
    });
    const tbW = titleRows.length ? Math.max(70 * u, ...titleRows.map((r) => (String(r[0]).length + String(r[1] || '').length) * 2.4 * u * 0.6 + 16 * u)) : 0;
    const tbH = titleRows.length ? titleRows.length * 5 * u + 2 * u : 0;
    const items = measured.map((t) => ({ t, w: t.w, h: t.h }));
    if (titleRows.length) items.push({ tb: true, w: tbW, h: tbH });
    // empacotamento em prateleiras: quebra linha quando não cabe na largura disponível
    const pack = (availW) => {
      const rows = [];
      let cur = null;
      for (const it of items) {
        if (!cur || (cur.items.length && cur.w + gapT + it.w > availW)) { cur = { items: [], w: 0, h: 0 }; rows.push(cur); }
        cur.w += (cur.items.length ? gapT : 0) + it.w;
        cur.h = Math.max(cur.h, it.h);
        cur.items.push(it);
      }
      const width = Math.max(0, ...rows.map((r) => r.w));
      const height = rows.reduce((a, r) => a + r.h, 0) + Math.max(0, rows.length - 1) * gapT;
      return { rows, width, height };
    };
    const one = pack(Infinity);
    const self = this;
    return {
      width: one.width, height: one.height, pack,
      render(xRight, y, xLeft, availW) {
        const th = self.theme;
        const S = `stroke="${th.table}" stroke-width="${f(self.pen.xthin)}"`;
        const P = pack(availW === undefined ? Infinity : availW);
        let s = '';
        let ry = y;
        for (const row of P.rows) {
          let x = xLeft;
          for (const it of row.items) {
            if (it.tb) {
              const bx = availW === undefined ? x : Math.max(x, xLeft + availW - tbW);
              s += titleBlock(bx, ry + row.h - tbH);
              x = bx + tbW + gapT;
              continue;
            }
            s += table(it.t, x, ry);
            x += it.w + gapT;
          }
          ry += row.h + gapT;
        }
        return s;
        function table(t, x, y) {
          let s = `<rect x="${f(x)}" y="${f(y)}" width="${f(t.w)}" height="${f(t.h)}" fill="${th.tableFill}" stroke="${th.table}" stroke-width="${f(self.pen.thin)}"/>`;
          s += txt(x + padX, y + titleH * 0.68, t.title, 2.6 * u, { weight: 700, anchor: 'start' });
          let yy = y + titleH;
          s += `<line x1="${f(x)}" y1="${f(yy)}" x2="${f(x + t.w)}" y2="${f(yy)}" ${S}/>`;
          if (!t.noHeader && !t.legend) {
            let cx = x;
            t.cols.forEach((c, ci) => { s += txt(cx + padX, yy + rowH * 0.68, c, 2 * u, { weight: 700, anchor: 'start' }); cx += t.widthsMm[ci]; });
            yy += rowH;
            s += `<line x1="${f(x)}" y1="${f(yy)}" x2="${f(x + t.w)}" y2="${f(yy)}" ${S}/>`;
          }
          for (const r of t.rows) {
            let cx = x;
            if (r.swatch) s += self.swatch(r.swatch, cx + padX, yy + rowH * 0.15, t.widthsMm[0] - 2 * padX, rowH * 0.7);
            r.cells.forEach((c, ci) => {
              const numeric = /^[\d.,]+$/.test(c) && ci > 0;
              s += txt(numeric ? cx + t.widthsMm[ci] - padX : cx + padX, yy + rowH * 0.68, c, 2.2 * u, { weight: r.bold ? 700 : null, anchor: numeric ? 'end' : 'start' });
              cx += t.widthsMm[ci];
            });
            yy += rowH;
            s += `<line x1="${f(x)}" y1="${f(yy)}" x2="${f(x + t.w)}" y2="${f(yy)}" ${S} stroke-opacity="0.35"/>`;
          }
          let cx = x;
          if (!t.legend) for (let ci = 0; ci < t.widthsMm.length - 1; ci++) { cx += t.widthsMm[ci]; s += `<line x1="${f(cx)}" y1="${f(y + titleH)}" x2="${f(cx)}" y2="${f(y + t.h)}" ${S} stroke-opacity="0.5"/>`; }
          return s;
        }
        function titleBlock(bx, by) {
          let s = `<rect x="${f(bx)}" y="${f(by)}" width="${f(tbW)}" height="${f(tbH)}" fill="${th.tableFill}" stroke="${th.table}" stroke-width="${f(self.pen.med)}"/>`;
          let yy = by + 1 * u;
          titleRows.forEach((r, i) => {
            if (r[2]) s += txt(bx + 2 * u, yy + 4 * u * 0.85, r[0], 3.4 * u, { weight: 700, anchor: 'start' });
            else {
              s += txt(bx + 2 * u, yy + 4 * u * 0.8, r[0], 1.9 * u, { anchor: 'start' });
              s += txt(bx + tbW - 2 * u, yy + 4 * u * 0.8, r[1], 2.4 * u, { anchor: 'end', weight: 600 });
            }
            yy += 5 * u;
            if (i < titleRows.length - 1) s += `<line x1="${f(bx)}" y1="${f(yy)}" x2="${f(bx + tbW)}" y2="${f(yy)}" ${S}/>`;
          });
          return s;
        }
        function txt(x0, y0, t2, size, o2) { return self.text(x0, y0, t2, size, { fill: self.theme.table, noExt: true, ...o2 }); }
      },
    };
  }
  drawOpeningTagsSilently() {
    let nd = 0, nw = 0;
    for (const o of this.res.openings) {
      if (o.type === 'opening') continue;
      this.openingTags.set(o.id, o.type === 'door' ? `D${String(++nd).padStart(2, '0')}` : `W${String(++nw).padStart(2, '0')}`);
    }
  }
  swatch(sw, x, y, w, h) {
    const th = this.theme;
    const box = (fill, extra = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}" stroke="${th.table}" stroke-width="${f(this.pen.xthin)}" ${extra}/>`;
    if (sw.type === 'hatch') {
      const hh = this.hatch(sw.v);
      return box(sw.v === 'none' ? th.background : th.wallFill) + (hh ? box(hh) : '');
    }
    if (sw.type === 'status') return sw.v === 'demolish' ? box('none', `stroke-dasharray="${f(this.u)} ${f(this.u * 0.6)}"`) : box(th.wallNew);
    if (sw.type === 'floor') return box(th.roomFill) + box(this.floorPattern(sw.v) || th.roomFill);
    if (sw.type === 'outdoor') return box(this.outdoorFill(sw.v));
    if (sw.type === 'window') return box(th.background) + `<line x1="${f(x)}" y1="${f(y + h / 2)}" x2="${f(x + w)}" y2="${f(y + h / 2)}" stroke="${th.windowPane}" stroke-width="${f(this.pen.thin)}"/>`;
    return '';
  }
}

export { DEFAULT_TEXT };
