// Estrutura — pré-lançamento de pilares a partir das paredes da planta compilada: um pilar em cada
// canto, encontro (L, T, X) e extremidade livre de parede e, ao longo das paredes, intermediários
// quando o trecho entre pilares excede o vão máximo informado pelo projetista (critério de
// pré-lançamento, não é limite normativo), afastados dos vãos de porta e janela. A seção informada é
// conferida com as dimensões-limite da ABNT NBR 6118:2014, 13.2.3. Não há cálculo estrutural.

import { esc } from './camada.js';

export const NORMA_CONCRETO = 'ABNT NBR 6118:2014';

/**
 * 13.2.3: a seção de pilares não pode ter dimensão menor que 19 cm; em casos especiais, de 14 a
 * 19 cm, com os esforços multiplicados por γn = 1,95 − 0,05·b (Tabela 13.1); área mínima 360 cm².
 */
export function checkSecao(bCm, hCm) {
  const b = Math.min(bCm, hCm), A = bCm * hCm, out = [];
  if (!(b > 0)) return [{ status: 'nd', ref: '13.2.3', text: 'informe a seção' }];
  if (b >= 19) out.push({ status: 'ok', ref: '13.2.3', text: `menor dimensão ${fmt(b)} cm ≥ 19 cm` });
  else if (b >= 14) out.push({ status: 'warn', ref: '13.2.3 / Tabela 13.1', text: `menor dimensão ${fmt(b)} cm: caso especial, esforços × γn = ${fmt(1.95 - 0.05 * b)}` });
  else out.push({ status: 'fail', ref: '13.2.3', text: `menor dimensão ${fmt(b)} cm < 14 cm` });
  out.push(A >= 360 ? { status: 'ok', ref: '13.2.3', text: `área ${fmt(A)} cm² ≥ 360 cm²` } : { status: 'fail', ref: '13.2.3', text: `área ${fmt(A)} cm² < 360 cm²` });
  return out;
}
const fmt = (x) => Number(x).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

// ---------------------------------------------------------------- geometria das paredes

function segIntersect(a, b, c, d) {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { x: a.x + r.x * t, y: a.y + r.y * t, t, u };
}
function project(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  return { t, q, d: Math.hypot(p.x - q.x, p.y - q.y) };
}

/** Eixos das paredes como polilinhas com comprimento acumulado (paredes a demolir ficam de fora). */
export function wallLines(walls) {
  const out = [];
  for (const w of walls || []) {
    if (/demol/i.test(w.status || '') || w.category === 'garden') continue; // a demolir; muro de jardim
    const P = (w.path && w.path.length >= 2 ? w.path : w.points) || [];
    if (P.length < 2) continue;
    const first = P[0], last = P[P.length - 1];
    const closed = !!w.closed || Math.hypot(first.x - last.x, first.y - last.y) < 1;
    const segs = [];
    let s = 0;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-6) continue;
      segs.push({ a, b, L, s0: s, ux: (b.x - a.x) / L, uy: (b.y - a.y) / L });
      s += L;
    }
    if (!segs.length) continue;
    out.push({ t: Number(w.thickness) || 0, closed, segs, len: s, openings: (w.openings || []).filter((o) => o.x != null && o.width > 0) });
  }
  return out;
}
function at(line, s) {
  const e = line.segs.find((x) => s <= x.s0 + x.L + 1e-6) || line.segs[line.segs.length - 1];
  const t = Math.max(0, Math.min(e.L, s - e.s0));
  return { x: e.a.x + e.ux * t, y: e.a.y + e.uy * t, ang: Math.atan2(e.uy, e.ux) };
}
function paramOn(line, p) {
  let best = null;
  for (const e of line.segs) {
    const r = project(p, e.a, e.b);
    if (!best || r.d < best.d) best = { s: e.s0 + r.t * e.L, d: r.d };
  }
  return best;
}

/** Nós estruturais: extremidades livres, mudanças de direção (> 30°) e cruzamentos entre paredes. */
export function wallNodes(lines) {
  const nodes = [];
  const add = (p, kind, t) => nodes.push({ x: p.x, y: p.y, kind, t });
  for (const l of lines) {
    if (!l.closed) { add(l.segs[0].a, 'extremidade', l.t); add(l.segs[l.segs.length - 1].b, 'extremidade', l.t); }
    const n = l.segs.length;
    let turns = 0;
    for (let i = 0; i < n; i++) {
      if (!l.closed && i === n - 1) break;
      const e = l.segs[i], f = l.segs[(i + 1) % n];
      const turn = Math.abs(Math.atan2(e.ux * f.uy - e.uy * f.ux, e.ux * f.ux + e.uy * f.uy));
      if (turn > Math.PI / 6) { add(e.b, 'canto', l.t); turns++; }
    }
    if (l.closed && !turns) add(l.segs[0].a, 'canto', l.t); // parede fechada sem cantos (círculo): ponto de partida

  }
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    for (const e of lines[i].segs) for (const f of lines[j].segs) {
      const p = segIntersect(e.a, e.b, f.a, f.b);
      if (p) add(p, 'encontro', Math.max(lines[i].t, lines[j].t));
    }
  }
  // extremidade que toca outra parede (encontro em T sem cruzamento exato)
  for (const nd of nodes) if (nd.kind === 'extremidade') {
    for (const l of lines) {
      const pr = paramOn(l, nd);
      if (pr.d > 1 && pr.d <= Math.max(nd.t, l.t) / 2 + 20 && pr.s > 1 && pr.s < l.len - 1) { nd.kind = 'encontro'; break; }
    }
  }
  // funde nós próximos (a menos de meia espessura + 100 mm): prevalece encontro > canto > extremidade
  const rank = { encontro: 3, canto: 2, extremidade: 1, intermediário: 0 };
  const merged = [];
  for (const nd of nodes.sort((a, b) => rank[b.kind] - rank[a.kind])) {
    const tol = Math.max(nd.t / 2 + 100, 150);
    const m = merged.find((q) => Math.hypot(q.x - nd.x, q.y - nd.y) <= Math.max(tol, q.t / 2 + 100));
    if (m) { if (nd.kind === 'encontro' && m.kind !== 'encontro') m.kind = 'encontro'; continue; }
    merged.push({ ...nd });
  }
  return merged;
}

/**
 * Pré-lançamento por pavimento. opts: { vao: vão máximo entre pilares ao longo da parede (mm),
 * b, h: seção do pilar (cm; b na espessura da parede, h ao longo dela) }.
 */
export function pillars(result, opts = {}) {
  const m = result && result.model;
  if (!m) return null;
  const levels = Array.isArray(m.levels) ? m.levels : [m];
  const pages = result.pages || [];
  const pageOf = (L, i) => (L.level != null && pages.find((p) => p.level === L.level)) || (levels.length === 1 ? pages[0] : pages[i]) || { walls: [] };
  const vao = Number(opts.vao) > 0 ? Number(opts.vao) : null;
  const b = Number(opts.b) > 0 ? Number(opts.b) : 19, h = Number(opts.h) > 0 ? Number(opts.h) : 19;
  const out = { levels: [], vao, b, h, secao: checkSecao(b, h) };
  for (let li = 0; li < levels.length; li++) {
    const L = levels[li], page = pageOf(L, li);
    const lines = wallLines(page.walls);
    const nodes = wallNodes(lines);
    const pts = nodes.map((n) => ({ ...n }));
    const notes = [];
    let vaoMax = 0;
    for (const l of lines) {
      // pilares sobre esta parede, por parâmetro
      const on = pts.map((p) => ({ p, pr: paramOn(l, p) })).filter((x) => x.pr.d <= Math.max(l.t, x.p.t) / 2 + 100).map((x) => ({ s: x.pr.s, p: x.p }));
      on.sort((a, c) => a.s - c.s);
      const stations = on.map((x) => x.s);
      if (l.closed && stations.length) stations.push(stations[0] + l.len);
      const blocked = l.openings.map((o) => { const pr = paramOn(l, o); return [pr.s - o.width / 2 - (h * 10) / 2, pr.s + o.width / 2 + (h * 10) / 2]; });
      // em parede fechada o último trecho passa pelo início: compara também uma volta antes e depois
      const shifts = l.closed ? [0, -l.len, l.len] : [0];
      const hit = (s) => { for (const d of shifts) for (const [a, c] of blocked) if (s + d > a && s + d < c) return [a - d, c - d]; return null; };
      const free = (s) => !hit(s);
      for (let k = 0; k + 1 < stations.length; k++) {
        const s0 = stations[k], s1 = stations[k + 1], gap = s1 - s0;
        const need = vao ? Math.ceil(gap / vao - 1e-9) - 1 : 0;
        const add = [];
        for (let q = 1; q <= need; q++) {
          let s = s0 + (gap * q) / (need + 1);
          let inOpening = false;
          if (!free(s)) {
            // desloca para a borda livre mais próxima do vão; sem borda possível, tenta o ponto livre mais próximo
            const blk = hit(s);
            const cands = [blk[0], blk[1]].filter((c) => c > s0 + 200 && c < s1 - 200 && free(c + (c === blk[0] ? -1 : 1)));
            if (cands.length) s = cands.sort((a, c) => Math.abs(a - s) - Math.abs(c - s))[0];
            else {
              let best = null;
              for (let d = 50; d < gap && best == null; d += 50) for (const c of [s + d, s - d]) if (c > s0 + 200 && c < s1 - 200 && free(c)) { best = c; break; }
              if (best != null) s = best; else inOpening = true;
            }
          }
          add.push({ s, inOpening });
        }
        add.sort((a, c) => a.s - c.s);
        const seq = [s0, ...add.map((a) => a.s), s1];
        for (let q = 0; q + 1 < seq.length; q++) vaoMax = Math.max(vaoMax, seq[q + 1] - seq[q]);
        for (const a of add) { const p = at(l, a.s % l.len); pts.push({ x: p.x, y: p.y, kind: 'intermediário', t: l.t, ang: p.ang, vao: a.inOpening }); }
      }
      // orientação dos nós: direção da parede mais longa que passa por ele
      for (const x of on) if (x.p.ang == null || l.len > (x.p.lenRef || 0)) { x.p.ang = at(l, x.s).ang; x.p.lenRef = l.len; x.p.wallT = l.t; }
    }
    for (const p of pts) { if (p.wallT == null) p.wallT = p.t; delete p.lenRef; }
    // numeração: de cima para baixo, da esquerda para a direita (y para baixo na planta)
    const rowTol = 300;
    pts.sort((a, c) => (Math.abs(a.y - c.y) > rowTol ? a.y - c.y : a.x - c.x));
    pts.forEach((p, i) => { p.id = `P${i + 1}`; p.ang = p.ang ?? 0; });
    const wide = pts.filter((p) => p.wallT && b * 10 > p.wallT + 1);
    if (wide.length) notes.push(`seção com ${fmt(b)} cm na espessura: maior que a parede em ${wide.length} pilar(es) — o pilar fica aparente`);
    const inOp = pts.filter((p) => p.vao);
    if (inOp.length) notes.push(`${inOp.map((p) => p.id).join(', ')} dentro de vão de porta ou janela: reposicione`);
    if (!lines.length) notes.push('sem paredes no pavimento');
    if ((page.walls || []).some((w) => w.category === 'garden')) notes.push('muros de jardim (garden) fora do lançamento');
    out.levels.push({ i: li, level: L.level ?? null, name: L.name || (levels.length > 1 ? `Pavimento ${li + 1}` : 'Térreo'), pillars: pts, vaoMax, notes });
  }
  // continuidade entre pavimentos: pilar sem pilar abaixo nasce em viga (transição)
  const order = out.levels.map((L, i) => ({ L, n: L.level ?? i })).sort((a, c) => a.n - c.n);
  out.avisos = [];
  for (let k = 1; k < order.length; k++) {
    const below = order[k - 1].L.pillars;
    const orphans = order[k].L.pillars.filter((p) => !below.some((q) => Math.hypot(q.x - p.x, q.y - p.y) <= 300));
    for (const p of orphans) p.transicao = true;
    if (orphans.length) out.avisos.push(`${order[k].L.name}: ${orphans.map((p) => p.id).join(', ')} sem pilar abaixo (${order[k - 1].L.name}) — transição ou ajuste do lançamento`);
  }
  out.totals = { pilares: out.levels.reduce((s, L) => s + L.pillars.length, 0) };
  return out;
}

/** Grupo SVG com os pilares de um pavimento (seção b × h em cm, desenhada em mm). */
export function pilarLayerSvg(L, x, size = 120) {
  const f = (v) => v.toFixed(0), B = x.b * 10, H = x.h * 10;
  let g = '<g class="pilar-layer" data-layer="S-COLS">';
  for (const p of L.pillars) {
    const deg = (p.ang * 180) / Math.PI;
    g += `<g class="pilar${p.transicao ? ' transicao' : ''}"><rect x="${f(-H / 2)}" y="${f(-B / 2)}" width="${f(H)}" height="${f(B)}" transform="translate(${f(p.x)} ${f(p.y)}) rotate(${deg.toFixed(1)})" fill="${p.transicao ? '#c0392b' : '#333'}" stroke="#000" stroke-width="${f(size / 8)}"/><text x="${f(p.x + Math.max(B, H) / 2 + size * 0.4)}" y="${f(p.y - Math.max(B, H) / 2 - size * 0.4)}" font-size="${f(size * 1.3)}" fill="#333">${esc(p.id)}</text></g>`;
  }
  return g + '</g>';
}

/** Quadro de pilares (linhas para CSV/XLSX), com coordenadas do eixo em metros. */
export function pilarTable(x) {
  const T = [[`Pré-lançamento de pilares — seção conferida pela ${NORMA_CONCRETO}, 13.2.3`], [`Seção ${fmt(x.b)} × ${fmt(x.h)} cm · vão máximo adotado ${x.vao ? `${fmt(x.vao / 1000)} m` : '—'} (critério do projetista)`], []];
  T.push(['Pavimento', 'Pilar', 'Tipo', 'X (m)', 'Y (m)', 'Ângulo (°)', 'Observações']);
  for (const L of x.levels) for (const p of L.pillars) T.push([L.name, p.id, p.kind, Math.round(p.x) / 1000, Math.round(p.y) / 1000, Math.round((p.ang * 180) / Math.PI), [p.transicao ? 'sem pilar abaixo' : '', p.vao ? 'dentro de vão' : ''].filter(Boolean).join('; ')]);
  T.push([]);
  T.push(['Seção']);
  for (const c of x.secao) T.push([c.ref, c.text]);
  for (const L of x.levels) for (const n of L.notes) T.push([L.name, n]);
  for (const a of x.avisos) T.push([a]);
  return T;
}
