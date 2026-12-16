// Instalações elétricas — previsão mínima de pontos e cargas em habitações pela ABNT NBR 5410:2004,
// item 9.5.2 (iluminação e pontos de tomada) e 9.5.3 (divisão da instalação), lida da planta compilada.
// Os pontos são posicionados automaticamente (luz no centro do cômodo, interruptor junto à porta,
// tomadas distribuídas pelo perímetro fora dos vãos de porta) e formam uma camada sobre o desenho.
// Potências de equipamentos (TUE) não vêm prontas: o usuário informa.

import { polyArea, inPoly } from './urbanismo.js';

export const NORMA = 'ABNT NBR 5410:2004';

/** Critério da 9.5.2.2.1 por uso do cômodo (o mais exigente quando o cômodo tem vários usos). */
export const CRITERIOS = {
  cozinha: { label: 'cozinha / área de serviço', ref: '9.5.2.2.1 b)', wet: true },
  banheiro: { label: 'banheiro', ref: '9.5.2.2.1 a)', wet: true },
  social: { label: 'sala / dormitório', ref: '9.5.2.2.1 d)', wet: false },
  demais: { label: 'demais cômodos', ref: '9.5.2.2.1 e)', wet: false },
  varanda: { label: 'varanda', ref: '9.5.2.2.1 c)', wet: false },
};
const USE_CRIT = { kitchen: 'cozinha', utility: 'cozinha', laundry: 'cozinha', bath: 'banheiro', wc: 'banheiro', living: 'social', dining: 'social', bedroom: 'social' };
const ORDER = ['cozinha', 'banheiro', 'social', 'demais'];

export function criterio(uses) {
  const cs = (uses || []).map((u) => USE_CRIT[u] || 'demais');
  if (!cs.length) return 'demais';
  return ORDER.find((c) => cs.includes(c));
}

/** 9.5.2.1.2: 100 VA até 6 m²; acima, +60 VA por 4 m² inteiros. */
export function iluminacaoVA(areaM2) {
  if (!(areaM2 > 0)) return 100;
  return areaM2 <= 6 ? 100 : 100 + 60 * Math.floor((areaM2 - 6) / 4 + 1e-9);
}

/** 9.5.2.2.1: número mínimo de pontos de tomada (TUG). */
export function tugMinimo(crit, areaM2, perimetroM) {
  const per = (step) => Math.max(1, Math.ceil(perimetroM / step - 1e-9));
  if (crit === 'banheiro' || crit === 'varanda') return 1;
  if (crit === 'cozinha') return per(3.5);
  if (crit === 'social') return per(5);
  return areaM2 > 6 ? per(5) : 1;
}

/** 9.5.2.2.2: potência das TUG de um cômodo (600 VA até `k` pontos nos molhados, 100 VA nos demais). */
export function tugVA(crit, n, k = 3) {
  if (!CRITERIOS[crit] || !CRITERIOS[crit].wet) return 100 * n;
  return 600 * Math.min(n, k) + 100 * Math.max(0, n - k);
}

// ---------------------------------------------------------------- perímetro parametrizado

function ring(P) {
  const edges = [];
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b.x - a.x, b.y - a.y);
    if (!L) continue;
    edges.push({ a, b, L, s0: s, ux: (b.x - a.x) / L, uy: (b.y - a.y) / L });
    s += L;
  }
  const sign = polyArea(P) > 0 ? 1 : -1; // y para baixo: área positiva = horário na tela
  return { edges, len: s, sign };
}
/** Ponto no parâmetro s do perímetro, recuado `inset` para dentro do cômodo. */
export function pointAt(R, s, inset = 0) {
  if (!R.edges.length) return null;
  s = ((s % R.len) + R.len) % R.len;
  const e = R.edges.find((x) => s >= x.s0 && s <= x.s0 + x.L + 1e-9) || R.edges[R.edges.length - 1];
  // longe dos cantos (o recuo para dentro no canto cairia sobre a outra parede)
  const m = Math.min(inset, e.L / 2);
  const t = Math.max(m, Math.min(e.L - m, s - e.s0));
  // normal interna: (-uy, ux) para polígono de área positiva
  const nx = -e.uy * R.sign, ny = e.ux * R.sign;
  return { x: e.a.x + e.ux * t + nx * inset, y: e.a.y + e.uy * t + ny * inset, edge: e };
}
/** Parâmetro do ponto do perímetro mais próximo de p, e a distância. */
export function paramOf(R, p) {
  let best = null;
  for (const e of R.edges) {
    let t = (p.x - e.a.x) * e.ux + (p.y - e.a.y) * e.uy;
    t = Math.max(0, Math.min(e.L, t));
    const d = Math.hypot(e.a.x + e.ux * t - p.x, e.a.y + e.uy * t - p.y);
    if (!best || d < best.d) best = { s: e.s0 + t, d };
  }
  return best;
}
const circDist = (a, b, len) => { const d = Math.abs(a - b) % len; return Math.min(d, len - d); };

/** Ponto interno para a luz: o centroide, ou o ponto interno mais próximo dele. */
export function interiorPoint(P) {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], c = p.x * q.y - q.x * p.y;
    A += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c;
  }
  const c = A ? { x: cx / (3 * A), y: cy / (3 * A) } : P[0];
  if (inPoly(c, P)) return c;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of P) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  let best = null;
  for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
    const q = { x: minX + ((maxX - minX) * i) / 24, y: minY + ((maxY - minY) * j) / 24 };
    if (!inPoly(q, P)) continue;
    const d = Math.hypot(q.x - c.x, q.y - c.y);
    if (!best || d < best.d) best = { ...q, d };
  }
  return best ? { x: best.x, y: best.y } : c;
}

/**
 * Distribui n pontos pelo perímetro, tão uniformes quanto possível (9.5.2.2.1 d/e), fora dos trechos
 * proibidos (vãos de porta) e começando pelos pontos fixos (lavatório, bancada).
 */
export function distribute(R, n, forbidden, fixed = []) {
  if (!R.len || !(n > 0)) return [];
  const wrap = (x) => ((x % R.len) + R.len) % R.len;
  const ok = (s) => !forbidden.some(([a, b]) => circDist(s, (a + b) / 2, R.len) <= (b - a) / 2);
  const out = fixed.slice(0, n).map(wrap);
  const step = R.len / n;
  const gap = Math.min(300, step / 2);
  const start = out.length ? out[0] : step / 2;
  for (let k = out.length ? 1 : 0; out.length < n && k < n; k++) {
    const target = wrap(start + k * step);
    let s = null;
    for (let d = 0; d <= R.len / 2 && s == null; d += 50) {
      for (const c of [wrap(target + d), wrap(target - d)]) {
        if (ok(c) && !out.some((o) => circDist(o, c, R.len) < gap)) { s = c; break; }
      }
    }
    out.push(s ?? target);
  }
  return out;
}

// ---------------------------------------------------------------- previsão por pavimento

const INSET = 250; // mm da linha de eixo da parede para dentro (meia parede + afastamento)
const FIX_TUG = { banheiro: ['basin'], cozinha: ['counter', 'kitchen_sink', 'laundry_sink'] };

/**
 * Previsão de pontos e cargas. opts: { tug: {chave: n adotado}, tue: [{room: chave, nome, va}], tensao: V,
 * (chave = id do cômodo; com vários pavimentos, "nível:id")
 * reducao: aplica 600 VA só aos 2 primeiros pontos quando os molhados somam mais de 6 (9.5.2.2.2 a) }.
 */
export function electrical(result, opts = {}) {
  const m = result && result.model;
  if (!m) return null;
  const levels = Array.isArray(m.levels) ? m.levels : [m];
  const pages = result.pages || [];
  const pageOf = (L, i) => (L.level != null && pages.find((p) => p.level === L.level)) || (levels.length === 1 ? pages[0] : pages[i]) || { walls: [], furniture: [], site: null };
  const tensao = Number(opts.tensao) > 0 ? Number(opts.tensao) : null;
  const userTug = opts.tug || {};
  const tue = Array.isArray(opts.tue) ? opts.tue : [];

  const out = { levels: [], tensao };
  for (let li = 0; li < levels.length; li++) {
    const L = levels[li], page = pageOf(L, li);
    // o mesmo id pode existir em vários pavimentos: a chave leva o nível quando há mais de um
    const keyOf = (id) => (levels.length > 1 ? `${L.level ?? li}:${id}` : id);
    const qty = new Map(((L.quantities && L.quantities.rooms) || []).map((q) => [q.id, q]));
    const furnCat = new Map((L.furniture || []).map((f) => [f.id, f.category]));
    const furn = (page.furniture || []).map((b) => ({ ...b, category: furnCat.get(b.id) || '' }));
    // vãos de porta e passagens (centro e largura) de cada cômodo
    const doorWidths = new Map();
    for (const d of [...(L.doors || []), ...(L.openings || [])]) for (const r of d.between || []) {
      if (!doorWidths.has(r)) doorWidths.set(r, []);
      doorWidths.get(r).push(d);
    }
    const sceneOpenings = (page.walls || []).flatMap((w) => (w.openings || []).filter((o) => o.x != null).map((o) => ({ ...o, t: Number(w.thickness) || 0 })));
    const rooms = [];
    for (const r of L.rooms || []) {
      const P = r.floor_polygon;
      if (!Array.isArray(P) || P.length < 3) continue;
      const R = ring(P);
      const q = qty.get(r.id) || {};
      const area = Number.isFinite(q.area_net_m2) ? q.area_net_m2 : Number.isFinite(r.net_area_m2) ? r.net_area_m2 : r.area_m2;
      const perM = (Number.isFinite(q.perimeter_net_mm) ? q.perimeter_net_mm : R.len) / 1000;
      const crit = criterio(r.uses);
      // portas: as do describe com centro e, para as demais, os vãos da cena com a mesma largura junto ao cômodo
      const doors = [];
      const mine = doorWidths.get(r.id) || [];
      for (const d of mine) if (d.centreline_at) { const pr = paramOf(R, d.centreline_at); if (pr.d < 400) doors.push({ s: pr.s, w: d.width, id: d.id }); }
      const widths = new Set(mine.filter((d) => !d.centreline_at).map((d) => d.width));
      for (const o of sceneOpenings) {
        if (!widths.has(o.width)) continue;
        const pr = paramOf(R, o);
        if (pr.d <= o.t / 2 + 60 && !doors.some((d) => circDist(d.s, pr.s, R.len) < 50)) doors.push({ s: pr.s, w: o.width });
      }
      const forbidden = doors.map((d) => [d.s - d.w / 2 - 200, d.s + d.w / 2 + 200]);
      for (const e of R.edges) forbidden.push([e.s0 - 300, e.s0 + 300]); // cantos
      // aparelhos dentro do cômodo
      const inside = furn.filter((f) => inPoly(f, P));
      const fixedS = [];
      const notes = [];
      for (const cat of FIX_TUG[crit] || []) {
        const f = inside.find((x) => x.category === cat);
        if (f) { fixedS.push(paramOf(R, f).s); break; }
      }
      const min = tugMinimo(crit, area, perM);
      const key = keyOf(r.id);
      const adopted = Number.isInteger(userTug[key]) && userTug[key] >= 0 ? userTug[key] : min;
      const sPts = distribute(R, adopted, forbidden, fixedS.slice(0, adopted));
      const tugPts = sPts.map((s, k) => ({ ...pointAt(R, s, INSET), label: k === 0 && fixedS.length && crit === 'cozinha' ? '2' : '' }));
      // interruptor: junto à primeira porta, do lado com parede livre
      let sw = null;
      if (doors.length) {
        const d = doors[0];
        for (const s of [d.s + d.w / 2 + 150, d.s - d.w / 2 - 150]) {
          if (!doors.some((o) => o !== d && circDist(o.s, s, R.len) < o.w / 2 + 100)) { sw = pointAt(R, s, INSET); break; }
        }
      }
      if (!sw) notes.push('porta não identificada: posicione o interruptor');
      if (crit === 'banheiro') notes.push('tomada próxima ao lavatório, fora dos volumes de 9.1');
      if (crit === 'cozinha') notes.push('acima da bancada da pia, no mínimo duas tomadas (no mesmo ponto ou em pontos distintos)');
      if (crit === 'demais' && area <= 2.25) notes.push('admite-se o ponto fora do cômodo, a até 0,80 m da porta');
      if ((r.uses || []).length > 1 && new Set((r.uses || []).map((u) => USE_CRIT[u] || 'demais')).size > 1) notes.push(`uso misto: critério de ${CRITERIOS[crit].label}`);
      if (adopted < min) notes.push(`abaixo do mínimo de ${min}`);
      const roomTue = tue.filter((t) => t.room === key).map((t) => ({ ...t, va: Number(t.va) || 0 }));
      rooms.push({
        id: r.id, key, label: r.label || r.id, uses: r.uses || [], crit, area, perimeter: perM, polygon: P,
        light: { n: 1, va: iluminacaoVA(area), at: interiorPoint(P), ref: '9.5.2.1' }, switch: sw,
        tug: { min, n: adopted, pts: tugPts, va: 0 }, tue: roomTue, notes,
        fixtures: inside.map((f) => f.category).filter(Boolean),
      });
    }
    // varandas: pelo menos um ponto de tomada (9.5.2.2.1 c)
    const outdoorPts = new Map(((page.site && page.site.outdoor) || []).map((o) => [o.id, o.pts]));
    const balconies = (L.outdoor || []).filter((o) => o.kind === 'balcony').map((o) => {
      const P = outdoorPts.get(o.id);
      const key = keyOf(o.id);
      const n = Number.isInteger(userTug[key]) && userTug[key] >= 0 ? userTug[key] : 1;
      const pts = P && P.length >= 3 && n ? distribute(ring(P), n, []).map((s) => pointAt(ring(P), s, 150)) : [];
      return { id: o.id, key, label: o.label || 'Varanda', area: o.area_m2, crit: 'varanda', tug: { min: 1, n, pts, va: 100 * n }, notes: ['admite-se o ponto junto ao acesso quando a varanda não o comporta (área < 2 m² ou profundidade < 0,80 m)'], tue: tue.filter((t) => t.room === key).map((t) => ({ ...t, va: Number(t.va) || 0 })) };
    });
    out.levels.push({ i: li, level: L.level ?? null, name: L.name || (levels.length > 1 ? `Pavimento ${li + 1}` : 'Térreo'), rooms, balconies });
  }
  // potências das TUG (9.5.2.2.2 a): 600 VA até 3 pontos (ou 2, se os molhados somam mais de 6 pontos)
  const all = out.levels.flatMap((L) => L.rooms);
  const wetPts = all.filter((r) => CRITERIOS[r.crit].wet).reduce((s, r) => s + r.tug.n, 0);
  out.wetPoints = wetPts;
  out.k = opts.reducao && wetPts > 6 ? 2 : 3;
  for (const r of all) r.tug.va = tugVA(r.crit, r.tug.n, out.k);
  const items = [...all, ...out.levels.flatMap((L) => L.balconies)];
  out.totals = {
    luzPontos: all.length,
    luzVA: all.reduce((s, r) => s + r.light.va, 0),
    tugPontos: items.reduce((s, r) => s + r.tug.n, 0),
    tugVA: items.reduce((s, r) => s + r.tug.va, 0),
    tueVA: items.reduce((s, r) => s + r.tue.reduce((a, t) => a + t.va, 0), 0),
  };
  out.totals.total = out.totals.luzVA + out.totals.tugVA + out.totals.tueVA;
  // divisão mínima da instalação (9.5.3)
  out.circuitos = [];
  const wetRooms = all.filter((r) => r.crit === 'cozinha' && r.tug.n);
  if (wetRooms.length) out.circuitos.push({ ref: '9.5.3.2', text: `TUG de ${wetRooms.map((r) => r.label).join(', ')} em circuito(s) exclusivo(s) dessas tomadas` });
  for (const r of items) for (const t of r.tue) {
    const I = tensao && t.va ? t.va / tensao : null;
    t.corrente = I;
    if (I != null && I > 10) out.circuitos.push({ ref: '9.5.3.1', text: `${t.nome || 'equipamento'} (${r.label}): ${t.va} VA, ${I.toFixed(1).replace('.', ',')} A > 10 A — circuito independente` });
  }
  if (tue.some((t) => Number(t.va) > 0) && !tensao) out.circuitos.push({ ref: '9.5.3.1', text: 'informe a tensão para verificar os equipamentos acima de 10 A (circuito independente)' });
  out.circuitos.push({ ref: '4.2.5.5 / 9.5.3.3', text: 'circuitos distintos de iluminação e de tomadas; circuito comum só com corrente de projeto ≤ 16 A, sem concentrar toda a iluminação nem todas as tomadas (exceto as de 9.5.3.2) num só circuito' });
  return out;
}

// ---------------------------------------------------------------- camada sobre o desenho

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Grupo SVG com os pontos de um pavimento, em mm da planta (mesmo sistema do desenho oficial). */
export function layerSvg(L, size = 120) {
  const r = size, f = (x) => x.toFixed(0);
  let g = `<g class="elec-layer" data-layer="E-ELET">`;
  for (const R of L.rooms) {
    const c = R.light.at;
    g += `<g class="elec-luz"><circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(r)}" fill="#fff8d6" stroke="#b26a00" stroke-width="${f(r / 5)}"/><path d="M${f(c.x - r * 0.7)} ${f(c.y - r * 0.7)}L${f(c.x + r * 0.7)} ${f(c.y + r * 0.7)}M${f(c.x - r * 0.7)} ${f(c.y + r * 0.7)}L${f(c.x + r * 0.7)} ${f(c.y - r * 0.7)}" stroke="#b26a00" stroke-width="${f(r / 6)}"/><text x="${f(c.x)}" y="${f(c.y + r * 2.3)}" font-size="${f(r * 1.3)}" text-anchor="middle" fill="#b26a00">${R.light.va} VA</text></g>`;
    if (R.switch) g += `<g class="elec-int"><circle cx="${f(R.switch.x)}" cy="${f(R.switch.y)}" r="${f(r * 0.55)}" fill="#b26a00"/><text x="${f(R.switch.x)}" y="${f(R.switch.y - r * 0.9)}" font-size="${f(r * 1.1)}" text-anchor="middle" fill="#b26a00">S</text></g>`;
  }
  for (const R of [...L.rooms, ...L.balconies]) for (const p of R.tug.pts) {
    if (!p) continue;
    g += `<g class="elec-tug"><path d="M${f(p.x)} ${f(p.y - r)}L${f(p.x + r)} ${f(p.y + r * 0.8)}L${f(p.x - r)} ${f(p.y + r * 0.8)}Z" fill="#dbe8f6" stroke="#2f6fb0" stroke-width="${f(r / 6)}"/>${p.label ? `<text x="${f(p.x + r * 1.3)}" y="${f(p.y + r * 0.5)}" font-size="${f(r * 1.2)}" fill="#2f6fb0">${esc(p.label)}</text>` : ''}</g>`;
  }
  return g + '</g>';
}

/**
 * Desenho oficial do pavimento com a camada elétrica inserida antes do fechamento do SVG; com `crop`,
 * a vista fica nos cômodos (folhas com carimbo e implantação ocupam o desenho todo).
 */
export function overlaySvg(svg, L, { crop = true } = {}) {
  if (!svg || !/<\/svg>\s*$/.test(svg)) return svg || '';
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of [...L.rooms, ...L.balconies]) for (const p of [r.light && r.light.at, ...r.tug.pts, r.switch].filter(Boolean)) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  for (const r of L.rooms) for (const p of r.polygon || []) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const vb = /viewBox="([-\d.\s]+)"/.exec(svg);
  let w = vb ? Number(vb[1].trim().split(/\s+/)[2]) : 10000;
  let out = svg;
  if (crop && Number.isFinite(minX)) {
    const pad = Math.max(800, (maxX - minX) * 0.06);
    const box = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad].map((v) => v.toFixed(0));
    w = Number(box[2]);
    out = out.replace(/<svg\b[^>]*>/, (tag) => tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/viewBox="[^"]*"/, `viewBox="${box.join(' ')}"`));
  }
  const size = Math.max(60, Math.min(220, w / 110));
  return out.replace(/<\/svg>\s*$/, `${layerSvg(L, size)}</svg>`);
}

/** Quadro de previsão de cargas (linhas para CSV/XLSX). */
export function loadTable(x) {
  const T = [['Previsão de cargas — ' + NORMA + ', 9.5.2'], [`Tensão: ${x.tensao ? `${x.tensao} V` : '—'}`], []];
  T.push(['Pavimento', 'Ambiente', 'Critério', 'Área (m²)', 'Perímetro (m)', 'Pontos de luz', 'Iluminação (VA)', 'TUG mínimo', 'TUG adotado', 'TUG (VA)', 'TUE', 'TUE (VA)', 'Observações']);
  for (const L of x.levels) for (const r of [...L.rooms, ...L.balconies]) {
    T.push([L.name, r.label, `${CRITERIOS[r.crit].label} (${CRITERIOS[r.crit].ref})`, r.area == null ? '' : Math.round(r.area * 100) / 100, r.perimeter == null ? '' : Math.round(r.perimeter * 100) / 100,
      r.light ? r.light.n : 0, r.light ? r.light.va : 0, r.tug.min, r.tug.n, r.tug.va, r.tue.map((t) => t.nome).join(', '), r.tue.reduce((s, t) => s + t.va, 0), r.notes.join('; ')]);
  }
  T.push(['Total', '', '', '', '', x.totals.luzPontos, x.totals.luzVA, '', x.totals.tugPontos, x.totals.tugVA, '', x.totals.tueVA, `Total: ${x.totals.total} VA`]);
  T.push([]);
  T.push(['Divisão mínima da instalação']);
  for (const c of x.circuitos) T.push([c.ref, c.text]);
  return T;
}
