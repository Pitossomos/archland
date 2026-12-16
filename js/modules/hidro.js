// Instalações hidrossanitárias — pré-lançamento a partir dos aparelhos desenhados na planta:
// pontos de água fria (e, se pedido, de água quente) por aparelho e, para o esgoto, as unidades de
// Hunter de contribuição (UHC) e o diâmetro nominal mínimo do ramal de descarga de cada aparelho
// (ABNT NBR 8160:1999, Tabela 3) e o DN mínimo do ramal de esgoto de cada ambiente pela soma das UHC
// (Tabela 5). Não dimensiona vazões de água (NBR 5626), tubos de queda, subcoletores nem ventilação.

import { inPoly } from './urbanismo.js';
import { ring as ringOf, pointAt, paramOf } from './eletrico.js';
import { esc } from './camada.js';

export const NORMA_ESGOTO = 'ABNT NBR 8160:1999';

/**
 * Aparelhos reconhecidos (categoria do mobiliário oficial → aparelho da Tabela 3 da NBR 8160).
 * aq: recebe água quente quando o projeto a prevê. Sem `uhc`: aparelho fora da Tabela 3 (estimar
 * as UHC e dimensionar pela Tabela 4).
 */
export const APARELHOS = {
  wc: { nome: 'bacia sanitária', uhc: 6, dn: 100, aq: false },
  basin: { nome: 'lavatório de residência', uhc: 1, dn: 40, aq: true },
  shower: { nome: 'chuveiro de residência', uhc: 2, dn: 40, aq: true },
  bathtub: { nome: 'banheira de residência', uhc: 2, dn: 40, aq: true },
  bidet: { nome: 'bidê', uhc: 1, dn: 40, aq: true },
  kitchen_sink: { nome: 'pia de cozinha residencial', uhc: 3, dn: 50, aq: true },
  laundry_sink: { nome: 'tanque de lavar roupas', uhc: 3, dn: 40, aq: false },
  washer: { nome: 'máquina de lavar roupas', uhc: 3, dn: 50, aq: false },
  dishwasher: { nome: 'máquina de lavar louças', uhc: null, dn: null, aq: false },
  urinal: { nome: 'mictório', uhc: null, dn: null, aq: false },
};

/** NBR 8160:1999, Tabela 5: DN mínimo do ramal de esgoto × número máximo de UHC. */
export const RAMAL_ESGOTO = [[40, 3], [50, 6], [75, 20], [100, 160]];

/** DN mínimo do ramal de esgoto para `uhc` (nunca menor que o maior ramal de descarga ligado). */
export function dnRamal(uhc, dnMin = 0) {
  const row = RAMAL_ESGOTO.find(([, max]) => uhc <= max);
  const dn = row ? row[0] : null;
  return dn == null ? null : Math.max(dn, dnMin);
}

const INSET = 180; // ponto na face da parede, para dentro do eixo

/** Pré-lançamento hidrossanitário. opts: { aq: prevê água quente }. */
export function hydraulic(result, opts = {}) {
  const m = result && result.model;
  if (!m) return null;
  const levels = Array.isArray(m.levels) ? m.levels : [m];
  const pages = result.pages || [];
  const pageOf = (L, i) => (L.level != null && pages.find((p) => p.level === L.level)) || (levels.length === 1 ? pages[0] : pages[i]) || { furniture: [] };
  const aq = !!opts.aq;
  const out = { levels: [], aq };
  for (let li = 0; li < levels.length; li++) {
    const L = levels[li], page = pageOf(L, li);
    const furnCat = new Map((L.furniture || []).map((f) => [f.id, f.category]));
    const furn = (page.furniture || []).map((b) => ({ ...b, category: furnCat.get(b.id) || '' })).filter((f) => APARELHOS[f.category]);
    const used = new Set();
    const rooms = [];
    for (const r of L.rooms || []) {
      const P = r.floor_polygon;
      if (!Array.isArray(P) || P.length < 3) continue;
      const inside = furn.filter((f) => !used.has(f.id) && inPoly(f, P));
      const wet = (r.uses || []).some((u) => ['bath', 'wc', 'kitchen', 'utility', 'laundry'].includes(u));
      if (!inside.length && !wet) continue;
      const R = ringOf(P);
      const fixtures = inside.map((f) => {
        used.add(f.id);
        const a = APARELHOS[f.category];
        const pr = paramOf(R, f);
        const at = pointAt(R, pr.s, INSET); // na parede mais próxima do aparelho
        return { id: f.id, category: f.category, nome: a.nome, uhc: a.uhc, dn: a.dn, af: true, aq: aq && a.aq, at, center: { x: f.x, y: f.y } };
      });
      const known = fixtures.filter((f) => f.uhc != null);
      const uhc = known.reduce((s, f) => s + f.uhc, 0);
      const dnMax = known.reduce((s, f) => Math.max(s, f.dn), 0);
      const notes = [];
      if (!fixtures.length) notes.push('ambiente molhado sem aparelhos desenhados');
      for (const f of fixtures) if (f.uhc == null) notes.push(`${f.nome}: fora da Tabela 3 — estimar as UHC (Tabela 4)`);
      if (fixtures.some((f) => f.category === 'shower' || f.category === 'bathtub')) notes.push('prever ralo/caixa sifonada (desconector) para o chuveiro/banheira');
      rooms.push({
        id: r.id, key: levels.length > 1 ? `${L.level ?? li}:${r.id}` : r.id, label: r.label || r.id, uses: r.uses || [], polygon: P,
        fixtures, uhc, dn: known.length ? dnRamal(uhc, dnMax) : null, notes,
        af: fixtures.filter((f) => f.af).length, aqn: fixtures.filter((f) => f.aq).length,
      });
    }
    // aparelhos fora de cômodos (ex.: tanque na área externa)
    const loose = furn.filter((f) => !used.has(f.id)).map((f) => {
      const a = APARELHOS[f.category];
      return { id: f.id, category: f.category, nome: a.nome, uhc: a.uhc, dn: a.dn, af: true, aq: aq && a.aq, at: { x: f.x, y: f.y }, center: { x: f.x, y: f.y } };
    });
    if (loose.length) {
      const known = loose.filter((f) => f.uhc != null);
      const uhc = known.reduce((s, f) => s + f.uhc, 0);
      rooms.push({ id: '', key: `${levels.length > 1 ? `${L.level ?? li}:` : ''}*externo`, label: 'Fora dos cômodos', uses: [], polygon: null, fixtures: loose, uhc, dn: known.length ? dnRamal(uhc, known.reduce((s, f) => Math.max(s, f.dn), 0)) : null,
        notes: ['aparelhos fora de cômodos: ponto no próprio aparelho', ...loose.filter((f) => f.uhc == null).map((f) => `${f.nome}: fora da Tabela 3 — estimar as UHC (Tabela 4)`)], af: loose.length, aqn: loose.filter((f) => f.aq).length });
    }
    const uhc = rooms.reduce((s, r) => s + r.uhc, 0);
    out.levels.push({ i: li, level: L.level ?? null, name: L.name || (levels.length > 1 ? `Pavimento ${li + 1}` : 'Térreo'), rooms, uhc });
  }
  const all = out.levels.flatMap((L) => L.rooms);
  out.totals = {
    aparelhos: all.reduce((s, r) => s + r.fixtures.length, 0),
    af: all.reduce((s, r) => s + r.af, 0),
    aq: all.reduce((s, r) => s + r.aqn, 0),
    uhc: all.reduce((s, r) => s + r.uhc, 0),
  };
  // áreas molhadas de pavimentos superiores sem área molhada abaixo (prumadas desalinhadas)
  out.avisos = [];
  const order = out.levels.map((L, i) => ({ L, n: L.level ?? i })).sort((a, b) => a.n - b.n);
  for (let k = 1; k < order.length; k++) {
    const below = order[k - 1].L.rooms.filter((r) => r.polygon); // molhados, com ou sem aparelhos desenhados
    for (const r of order[k].L.rooms) {
      if (!r.polygon || !r.fixtures.length) continue;
      const hit = r.fixtures.some((f) => below.some((b) => inPoly(f.center, b.polygon)));
      if (!hit) out.avisos.push(`${order[k].L.name} · ${r.label}: sem área molhada logo abaixo (${order[k - 1].L.name}) — prever shaft ou forro para as tubulações`);
    }
  }
  return out;
}

/** Grupo SVG com os pontos hidrossanitários de um pavimento. */
export function hidroLayerSvg(L, size = 120) {
  const r = size, f = (x) => x.toFixed(0);
  let g = '<g class="hidro-layer" data-layer="P-HIDR">';
  for (const R of L.rooms) for (const x of R.fixtures) {
    const p = x.at;
    if (!p) continue;
    const dx = x.aq ? r * 1.2 : 0;
    g += `<g class="hidro-af"><circle cx="${f(p.x - dx)}" cy="${f(p.y)}" r="${f(r * 0.7)}" fill="#d6ecff" stroke="#1d6fb8" stroke-width="${f(r / 6)}"/></g>`;
    if (x.aq) g += `<g class="hidro-aq"><circle cx="${f(p.x + dx)}" cy="${f(p.y)}" r="${f(r * 0.7)}" fill="#ffe0d6" stroke="#c0392b" stroke-width="${f(r / 6)}"/></g>`;
    if (x.uhc != null || x.dn != null) g += `<g class="hidro-esg"><rect x="${f(x.center.x - r * 0.6)}" y="${f(x.center.y - r * 0.6)}" width="${f(r * 1.2)}" height="${f(r * 1.2)}" fill="#efe3d3" stroke="#7a4b1e" stroke-width="${f(r / 6)}"/><text x="${f(x.center.x)}" y="${f(x.center.y + r * 2)}" font-size="${f(r * 1.1)}" text-anchor="middle" fill="#7a4b1e">DN ${esc(x.dn)}</text></g>`;
  }
  return g + '</g>';
}

/** Quadro hidrossanitário (linhas para CSV/XLSX). */
export function hidroTable(x) {
  const T = [[`Pontos hidrossanitários — esgoto pela ${NORMA_ESGOTO} (Tabelas 3 e 5)`], [`Água quente: ${x.aq ? 'prevista' : 'não prevista'}`], []];
  T.push(['Pavimento', 'Ambiente', 'Aparelho', 'Água fria', 'Água quente', 'UHC', 'DN ramal de descarga', 'UHC do ambiente', 'DN ramal de esgoto', 'Observações']);
  for (const L of x.levels) for (const r of L.rooms) {
    if (!r.fixtures.length) T.push([L.name, r.label, '', '', '', '', '', '', '', r.notes.join('; ')]);
    r.fixtures.forEach((f, i) => T.push([L.name, r.label, f.nome, f.af ? 1 : 0, f.aq ? 1 : 0, f.uhc ?? '', f.dn ?? '', i === 0 ? r.uhc : '', i === 0 ? (r.dn ?? '') : '', i === 0 ? r.notes.join('; ') : '']));
  }
  T.push(['Total', '', `${x.totals.aparelhos} aparelhos`, x.totals.af, x.totals.aq, x.totals.uhc, '', '', '', '']);
  if (x.avisos.length) { T.push([]); T.push(['Avisos']); for (const a of x.avisos) T.push([a]); }
  return T;
}
