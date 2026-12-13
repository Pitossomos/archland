// Painéis de Dados (describe) e Diagnósticos.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fmt = (v, d = 2) => (v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));

const USE_PT = {
  living: 'estar', kitchen: 'cozinha', dining: 'jantar', bedroom: 'dormitório', bath: 'banho', wc: 'lavabo', hall: 'hall',
  circulation: 'circulação', storage: 'depósito', utility: 'utilidades', office: 'escritório', entry: 'entrada', garage: 'garagem',
  laundry: 'serviço', balcony: 'varanda', terrace: 'terraço', technical: 'técnico', retail: 'comércio', classroom: 'sala de aula',
  meeting: 'reunião', reception: 'recepção', waiting: 'espera',
};
const OPEN_PT = { door: 'porta', window: 'janela', opening: 'vão' };
const KIND_PT = {
  hinged: 'giro', sliding: 'correr', barn: 'celeiro', bifold: 'camarão', pocket: 'embutir', garage: 'garagem', double: '2 folhas',
  glazed_sliding: 'correr (vidro)', fixed: 'fixa', casement: 'maxim-ar/giro', tilt: 'basculante', tilt_turn: 'oscilobatente',
};
const STATUS_PT = { existing: 'existente', demolish: 'a demolir', new: 'nova' };
const OUT_PT = { lawn: 'grama', planting: 'jardim', paving: 'piso', deck: 'deck', gravel: 'brita', water: 'água', driveway: 'garagem/acesso', patio: 'pátio', balcony: 'varanda', sand: 'areia', soil: 'terra' };

const table = (cols, rows, { total, lineKey = 'line' } = {}) => {
  let h = '<table class="data"><thead><tr>';
  for (const c of cols) h += `<th class="${c.num ? 'num' : ''}">${esc(c.t)}</th>`;
  h += '</tr></thead><tbody>';
  for (const r of rows) {
    h += `<tr${r[lineKey] ? ` data-line="${r[lineKey]}"` : ''}>`;
    for (const c of cols) h += `<td class="${c.num ? 'num' : ''}">${c.html ? c.f(r) : esc(c.f(r))}</td>`;
    h += '</tr>';
  }
  if (total) {
    h += '<tr class="total">';
    for (const c of cols) h += `<td class="${c.num ? 'num' : ''}">${esc(total[c.key] ?? '')}</td>`;
    h += '</tr>';
  }
  return h + '</tbody></table>';
};

export function renderData(el, result) {
  const m = result && result.model;
  if (!m) { el.innerHTML = '<div class="panel-inner muted">Compile uma planta para ver os dados.</div>'; return; }
  let h = '<div class="panel-inner">';
  const totWalls = m.levels.reduce((a, l) => a + l.walls.filter((w) => w.status !== 'demolish').reduce((b, w) => b + w.length_m, 0), 0);
  const nOpen = m.levels.reduce((a, l) => a + l.openings.length, 0);
  h += '<div class="cards">';
  h += card(fmt(m.totals.floor_area_m2) + ' m²', 'área construída (eixos)');
  h += card(fmt(m.totals.net_area_m2) + ' m²', 'área útil (descontadas paredes)');
  h += card(m.levels.reduce((a, l) => a + l.rooms.length, 0), 'cômodos');
  h += card(m.levels.length, m.levels.length === 1 ? 'pavimento' : 'pavimentos');
  h += card(fmt(totWalls) + ' m', 'paredes (eixo, sem demolir)');
  h += card(nOpen, 'portas, janelas e vãos');
  if (m.site && m.site.lot_area_m2) h += card(fmt(m.site.lot_area_m2) + ' m²', 'área do lote');
  if (m.site && m.site.indicators) {
    h += card(fmt(m.site.indicators.occupancy_ratio * 100, 1) + ' %', 'taxa de ocupação (prévia)');
    h += card(fmt(m.site.indicators.floor_area_ratio, 2), 'coef. de aproveitamento (prévia)');
  }
  h += '</div>';
  if (m.site && m.site.indicators) {
    h += `<p class="muted">Indicadores urbanísticos calculados com a área construída medida nos eixos das paredes do pavimento mais baixo (TO) e de todos os pavimentos (CA). São uma prévia: confira a definição de área computável da lei municipal antes de usar.</p>`;
  }

  for (const lvl of m.levels) {
    const title = m.levels.length > 1 ? `Pavimento ${lvl.level}${lvl.name ? ' — ' + esc(lvl.name) : ''}` : 'Cômodos';
    h += `<h2>${title}</h2>`;
    h += table([
      { t: 'Ambiente', f: (r) => r.name },
      { t: 'Id', f: (r) => r.id },
      { t: 'Usos', f: (r) => (r.uses || []).map((u) => USE_PT[u] || u).join(', ') },
      { t: 'Zona', f: (r) => r.zone || '' },
      { t: 'Piso', f: (r) => r.floor || '' },
      { t: 'Área (m²)', num: true, key: 'a', f: (r) => fmt(r.area_m2) },
      { t: 'Útil (m²)', num: true, key: 'n', f: (r) => fmt(r.net_area_m2) },
      { t: 'Perímetro (m)', num: true, key: 'p', f: (r) => fmt(r.perimeter_m) },
    ], lvl.rooms, { total: { a: fmt(lvl.totals.floor_area_m2), n: fmt(lvl.totals.net_area_m2) } });

    if (lvl.openings.length) {
      h += '<h3>Esquadrias e vãos</h3>';
      h += table([
        { t: 'Id', f: (r) => r.id },
        { t: 'Elemento', f: (r) => OPEN_PT[r.type] || r.type },
        { t: 'Tipo', f: (r) => KIND_PT[r.kind] || r.kind || '' },
        { t: 'Largura (mm)', num: true, f: (r) => fmt(r.width, 0) },
        { t: 'Peitoril (mm)', num: true, f: (r) => (r.type === 'window' ? fmt(r.sill, 0) : '') },
        { t: 'Altura útil (mm)', num: true, f: (r) => (r.head != null ? fmt(r.head - (r.sill || 0), 0) : '') },
        { t: 'Ambientes', f: (r) => r.rooms.join(' / ') + (r.exterior ? ' (externa)' : '') },
      ], lvl.openings);
    }

    if (lvl.walls.length) {
      h += '<h3>Paredes</h3>';
      const tw = lvl.walls.reduce((a, w) => ({ l: a.l + w.length_m, g: a.g + w.face_area_m2, n: a.n + w.net_face_area_m2 }), { l: 0, g: 0, n: 0 });
      h += table([
        { t: 'Id', f: (r) => r.id },
        { t: 'Categoria', f: (r) => r.category },
        { t: 'Esp. (mm)', num: true, f: (r) => fmt(r.thickness, 0) },
        { t: 'Material', f: (r) => r.material || '' },
        { t: 'Situação', f: (r) => STATUS_PT[r.status] || r.status || 'existente' },
        { t: 'Compr. (m)', num: true, key: 'l', f: (r) => fmt(r.length_m) },
        { t: 'Altura (mm)', num: true, f: (r) => fmt(r.height, 0) },
        { t: 'Face bruta (m²)', num: true, key: 'g', f: (r) => fmt(r.face_area_m2) },
        { t: 'Face líquida (m²)', num: true, key: 'n', f: (r) => fmt(r.net_face_area_m2) },
      ], lvl.walls, { total: { l: fmt(tw.l), g: fmt(tw.g), n: fmt(tw.n) } });
      h += '<p class="muted">Comprimentos medidos no eixo; face bruta = comprimento × altura (altura do pavimento quando a parede não declara <code>height</code>); face líquida desconta os vãos com verga padrão de 2100 mm e peitoril de 900 mm quando não informados.</p>';
    }

    if (lvl.outdoor && lvl.outdoor.length) {
      h += '<h3>Áreas externas</h3>';
      h += table([
        { t: 'Id', f: (r) => r.id },
        { t: 'Rótulo', f: (r) => r.label || '' },
        { t: 'Tipo', f: (r) => OUT_PT[r.kind] || r.kind },
        { t: 'Área (m²)', num: true, f: (r) => fmt(r.area_m2) },
      ], lvl.outdoor);
    }
    if (lvl.furniture && lvl.furniture.length) {
      const byCat = new Map();
      for (const f of lvl.furniture) byCat.set(f.category, (byCat.get(f.category) || 0) + 1);
      h += '<h3>Mobiliário e louças</h3>';
      h += table([{ t: 'Categoria', f: (r) => r[0] }, { t: 'Qtd.', num: true, f: (r) => r[1] }], [...byCat.entries()].sort());
    }
    if (lvl.keeps && lvl.keeps.length) {
      h += '<h3>Restrições (keep)</h3>';
      h += table([
        { t: 'Linha', f: (r) => r.line },
        { t: 'Forma', f: (r) => r.form },
        { t: 'Força', f: (r) => r.strength },
        { t: 'Situação', html: true, f: (r) => (r.ok ? '<span style="color:var(--ok)">atendida</span>' : '<span style="color:var(--err)">violada</span>') },
      ], lvl.keeps);
    }
  }
  h += `<details class="json"><summary>Modelo completo (JSON) — base para os módulos de quantitativos e verificações</summary><pre>${esc(JSON.stringify(stripModel(m), null, 2))}</pre></details>`;
  h += '</div>';
  el.innerHTML = h;
}

function card(v, k) { return `<div class="card"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`; }

/** Remove campos internos (Map) para serialização. */
export function stripModel(m) {
  return JSON.parse(JSON.stringify(m, (k, v) => (v instanceof Map ? undefined : k === 'roomInfo' ? undefined : v)));
}

export function roomsCsv(m) {
  const rows = [['pavimento', 'id', 'ambiente', 'usos', 'zona', 'piso', 'area_m2', 'area_util_m2', 'perimetro_m']];
  for (const l of m.levels) for (const r of l.rooms) rows.push([l.level, r.id, r.name, (r.uses || []).join(' '), r.zone || '', r.floor || '', r.area_m2, r.net_area_m2, r.perimeter_m]);
  return rows.map((r) => r.map((c) => {
    const s = typeof c === 'number' ? String(c).replace('.', ',') : String(c ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\n');
}

const SEV_PT = { error: 'erro', warning: 'aviso', info: 'info' };
export function renderDiagnostics(el, diags) {
  if (!diags.length) {
    el.innerHTML = '<div class="ok-box">✓ Nenhum erro ou aviso.</div>';
    return;
  }
  let h = '<ul class="diag-list">';
  for (const d of diags) {
    h += `<li data-line="${d.line || 0}" data-col="${d.col || 0}" title="${esc(SEV_PT[d.severity] || d.severity)}">`;
    h += `<span class="sev ${d.severity}">${d.severity === 'error' ? '!' : d.severity === 'warning' ? '▲' : 'i'}</span>`;
    h += `<span class="loc">${d.line ? `L${d.line}:${d.col || 1}` : '—'}</span>`;
    h += `<span><span class="code">${esc(d.code)}</span> — ${esc(d.message)}${d.hint ? `<br><span class="muted">${esc(d.hint)}</span>` : ''}</span>`;
    h += '</li>';
  }
  el.innerHTML = h + '</ul>';
}
