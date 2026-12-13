// Painéis de Dados (describe oficial) e Diagnósticos.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fmt = (v, d = 2) => (v == null || v === '' || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const mm2m = (v) => (v == null ? null : v / 1000);

const USE_PT = {
  living: 'estar', kitchen: 'cozinha', dining: 'jantar', bedroom: 'dormitório', bath: 'banho', wc: 'lavabo', hall: 'hall',
  circulation: 'circulação', storage: 'depósito', utility: 'serviço', office: 'escritório', entry: 'entrada', garage: 'garagem',
};
const KIND_PT = {
  hinged: 'giro', sliding: 'correr', barn: 'celeiro', bifold: 'camarão', pocket: 'embutir', garage: 'garagem', double: '2 folhas',
  glazed_sliding: 'correr (vidro)', fixed: 'fixa', casement: 'maxim-ar/giro', tilt: 'basculante', tilt_turn: 'oscilobatente',
};
const OUT_PT = { lawn: 'grama', planting: 'jardim', paving: 'piso', deck: 'deck', gravel: 'brita', water: 'água', driveway: 'garagem/acesso', patio: 'pátio', balcony: 'varanda', sand: 'areia', soil: 'terra' };
const WALL_PT = { exterior: 'externa', partition: 'divisória' };
const COMPASS_PT = { N: 'N', S: 'S', E: 'L', W: 'O', NE: 'NE', NW: 'NO', SE: 'SE', SW: 'SO' };

const table = (cols, rows, { total, lineOf } = {}) => {
  let h = '<div class="table-wrap"><table class="data"><thead><tr>';
  for (const c of cols) h += `<th class="${c.num ? 'num' : ''}">${esc(c.t)}</th>`;
  h += '</tr></thead><tbody>';
  for (const r of rows) {
    const line = lineOf ? lineOf(r) : 0;
    h += `<tr${line ? ` data-line="${line}"` : ''}>`;
    for (const c of cols) h += `<td class="${c.num ? 'num' : ''}">${esc(c.f(r))}</td>`;
    h += '</tr>';
  }
  if (total) {
    h += '<tr class="total">';
    for (const c of cols) h += `<td class="${c.num ? 'num' : ''}">${esc(total[c.key] ?? '')}</td>`;
    h += '</tr>';
  }
  return h + '</tbody></table></div>';
};
const card = (v, k) => `<div class="card"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`;

/**
 * Aba Dados.
 * @param {HTMLElement} el
 * @param {object|null} result saída de compilePlan()
 * @param {{ page?: number, lineOfId?: (id: string) => number }} [ctx]
 */
export function renderData(el, result, { page = 0, lineOfId = () => 0 } = {}) {
  const m = result && result.model;
  if (result && result.ok && !m) {
    el.innerHTML = `<div class="panel-inner muted">A planta compilou, mas o compilador não conseguiu descrevê-la: ${esc(result.describeError || 'erro desconhecido')}</div>`;
    return;
  }
  if (!m || !result.ok) {
    el.innerHTML = '<div class="panel-inner muted">Compile uma planta sem erros para ver os dados.</div>';
    return;
  }
  const levels = result.levels;
  const L = levels ? levels[Math.min(page, levels.length - 1)] : m;
  const byId = (r) => lineOfId(r.id);
  let h = '<div class="panel-inner">';

  // ---- resumo (soma de todos os pavimentos)
  const sum = (key) => (levels ? levels.reduce((a, l) => a + ((l.totals || {})[key] || 0), 0) : (m.totals || {})[key]);
  h += '<div class="cards">';
  h += card(fmt(sum('floor_area_m2')) + ' m²', 'área dos cômodos (eixos das paredes)');
  if (sum('gross_internal_area_m2') != null) h += card(fmt(sum('gross_internal_area_m2')) + ' m²', 'área interna bruta');
  h += card(fmt(sum('net_floor_area_m2')) + ' m²', 'área útil (descontadas paredes)');
  h += card(sum('rooms') ?? 0, 'cômodos');
  if (levels) h += card(levels.length, 'pavimentos');
  h += card(sum('doors') ?? 0, 'portas');
  h += card(sum('windows') ?? 0, 'janelas');
  // em plantas com pavimentos, as áreas externas ficam em levels[i].outdoor
  const outdoorAll = levels ? levels.flatMap((l) => l.outdoor || []) : m.outdoor || [];
  const outdoorArea = outdoorAll.reduce((a, o) => a + (o.area_m2 || 0), 0);
  if (outdoorArea) h += card(fmt(outdoorArea) + ' m²', 'áreas externas');
  if (m.site && m.site.lot_area_m2) h += card(fmt(m.site.lot_area_m2) + ' m²', 'área do lote');
  h += '</div>';
  if (m.caption) h += `<p class="muted">${esc(m.caption)}</p>`;

  // ---- cômodos
  const qRooms = new Map(((L.quantities || {}).rooms || []).map((q) => [q.id, q]));
  const zoneOf = new Map((m.schedule || []).map((s) => [s.id, s.zone]));
  const rooms = L.rooms || [];
  h += `<h2>${levels ? `Pavimento ${esc(L.level)}${L.name ? ' — ' + esc(L.name) : ''}` : 'Cômodos'}</h2>`;
  if (rooms.length) {
    const tot = L.totals || {};
    h += table([
      { t: 'Ambiente', f: (r) => r.label || r.id },
      { t: 'Id', f: (r) => r.id },
      { t: 'Usos', f: (r) => (r.uses || []).map((u) => USE_PT[u] || u).join(', ') },
      { t: 'Zona', f: (r) => r.zone || zoneOf.get(r.id) || '' },
      { t: 'Área (m²)', num: true, key: 'a', f: (r) => fmt(r.area_m2) },
      { t: 'Útil (m²)', num: true, key: 'n', f: (r) => fmt(r.net_area_m2) },
      { t: 'Perímetro útil (m)', num: true, f: (r) => fmt(mm2m((qRooms.get(r.id) || {}).perimeter_net_mm)) },
    ], rooms, { lineOf: byId, total: { a: fmt(tot.floor_area_m2), n: fmt(tot.net_floor_area_m2) } });
  } else h += '<p class="muted">Nenhum cômodo neste pavimento.</p>';

  // ---- esquadrias
  const doors = L.doors || [];
  if (doors.length) {
    h += '<h3>Portas</h3>';
    h += table([
      { t: 'Id', f: (r) => r.id },
      { t: 'Tipo', f: (r) => KIND_PT[r.kind] || r.kind || 'giro' },
      { t: 'Entre', f: (r) => (r.between || []).join(' / ') },
      { t: 'Largura (mm)', num: true, f: (r) => fmt(r.width, 0) },
      { t: 'Altura (mm)', num: true, f: (r) => fmt(r.head, 0) },
    ], doors, { lineOf: byId });
  }
  const windows = L.windows || [];
  if (windows.length) {
    h += '<h3>Janelas</h3>';
    h += table([
      { t: 'Id', f: (r) => r.id },
      { t: 'Tipo', f: (r) => KIND_PT[r.kind] || r.kind || '' },
      { t: 'Cômodo', f: (r) => r.room || '' },
      { t: 'Largura (mm)', num: true, f: (r) => fmt(r.width, 0) },
      { t: 'Peitoril (mm)', num: true, f: (r) => fmt(r.sill, 0) },
      { t: 'Verga (mm)', num: true, f: (r) => fmt(r.head, 0) },
      { t: 'Orientação', f: (r) => COMPASS_PT[r.facing] || r.facing || '' },
    ], windows, { lineOf: byId });
  }
  const openings = L.openings || [];
  if (openings.length) {
    h += '<h3>Vãos sem esquadria</h3>';
    h += table([
      { t: 'Id', f: (r) => r.id },
      { t: 'Entre', f: (r) => (r.between || []).join(' / ') },
      { t: 'Largura (mm)', num: true, f: (r) => fmt(r.width, 0) },
      { t: 'Altura (mm)', num: true, f: (r) => fmt(r.head, 0) },
    ], openings, { lineOf: byId });
  }

  // ---- quantitativos oficiais (describe com facts: ['quantities'])
  const q = L.quantities;
  if (q) {
    h += '<h3>Quantitativos</h3>';
    if ((q.walls || []).length) {
      const s = (k) => q.walls.reduce((a, w) => a + (w[k] || 0), 0);
      h += table([
        { t: 'Paredes', f: (r) => WALL_PT[r.category] || r.category },
        { t: 'Qtd.', num: true, f: (r) => r.count },
        { t: 'Compr. eixo (m)', num: true, key: 'l', f: (r) => fmt(mm2m(r.length_centreline_mm)) },
        { t: 'Compr. faces (m)', num: true, key: 'f', f: (r) => fmt(mm2m(r.length_face_mm)) },
        { t: 'Faces sem descontar vãos (m²)', num: true, key: 'a', f: (r) => fmt(r.face_area_before_openings_m2) },
      ], q.walls, { total: { l: fmt(mm2m(s('length_centreline_mm'))), f: fmt(mm2m(s('length_face_mm'))), a: fmt(s('face_area_before_openings_m2')) } });
    }
    const qd = (q.doors || []).map((d) => ({ ...d, el: 'porta' })).concat((q.windows || []).map((w) => ({ ...w, el: 'janela' })));
    if (qd.length) {
      h += table([
        { t: 'Esquadria', f: (r) => r.el },
        { t: 'Tipo', f: (r) => KIND_PT[r.kind] || r.kind || '' },
        { t: 'Largura (mm)', num: true, f: (r) => fmt(r.width_mm, 0) },
        { t: 'Qtd.', num: true, f: (r) => r.count },
      ], qd);
    }
    h += `<p class="muted">Quantitativos do compilador oficial. Faces de parede somam os dois lados, sem descontar vãos${q.floor_area_net_m2 != null ? `; piso (área útil somada): ${fmt(q.floor_area_net_m2)} m²` : ''}.</p>`;
  }

  // ---- externos, zonas, mobiliário, lote
  const outdoor = L.outdoor || [];
  if (outdoor.length) {
    h += '<h3>Áreas externas</h3>';
    h += table([
      { t: 'Id', f: (r) => r.id },
      { t: 'Rótulo', f: (r) => r.label || '' },
      { t: 'Tipo', f: (r) => OUT_PT[r.kind] || r.kind },
      { t: 'Área (m²)', num: true, f: (r) => fmt(r.area_m2) },
    ], outdoor, { lineOf: byId });
  }
  const zones = m.zones || [];
  if (zones.length) {
    h += '<h3>Zonas</h3>';
    h += table([
      { t: 'Zona', f: (r) => r.path || r.id },
      { t: 'Rótulo', f: (r) => r.label || '' },
      { t: 'Cômodos', f: (r) => (r.rooms || []).join(', ') },
      { t: 'Área (m²)', num: true, f: (r) => fmt(r.floor_area_m2) },
    ], zones);
  }
  const furniture = L.furniture || [];
  if (furniture.length) {
    const byKind = new Map();
    for (const f of furniture) { const k = f.kind || f.category || '?'; byKind.set(k, (byKind.get(k) || 0) + 1); }
    h += '<h3>Mobiliário e louças</h3>';
    h += table([{ t: 'Categoria', f: (r) => r[0] }, { t: 'Qtd.', num: true, f: (r) => r[1] }], [...byKind.entries()].sort());
  }
  if (m.site) {
    const s = m.site;
    const rows = [];
    if (s.lot_area_m2) rows.push(['Área do lote', `${fmt(s.lot_area_m2)} m²`]);
    if (s.street) rows.push(['Frente (rua)', COMPASS_PT[s.street] || s.street]);
    if (s.equator_side) rows.push(['Face voltada ao equador', COMPASS_PT[s.equator_side] || s.equator_side]);
    if (s.hemisphere) rows.push(['Hemisfério', s.hemisphere === 'south' ? 'sul' : 'norte']);
    if (rows.length) {
      h += '<h3>Lote</h3>';
      h += table([{ t: 'Dado', f: (r) => r[0] }, { t: 'Valor', f: (r) => r[1] }], rows);
    }
  }
  h += `<details class="json"><summary>Modelo completo (JSON do describe oficial): base para os módulos</summary><pre>${esc(JSON.stringify(m, null, 2))}</pre></details>`;
  h += '</div>';
  el.innerHTML = h;
}

/** Quadro de áreas em CSV (separador ";" e vírgula decimal, para planilhas em pt-BR). */
export function roomsCsv(result) {
  const m = result.model;
  const rows = [['pavimento', 'id', 'ambiente', 'usos', 'zona', 'area_m2', 'area_util_m2']];
  const zoneOf = new Map((m.schedule || []).map((s) => [s.id, s.zone]));
  const lv = result.levels || [{ level: '', rooms: m.rooms || [] }];
  for (const l of lv) for (const r of l.rooms || []) rows.push([l.level ?? '', r.id, r.label || r.id, (r.uses || []).join(' '), zoneOf.get(r.id) || '', r.area_m2, r.net_area_m2]);
  return rows.map((r) => r.map((c) => {
    const s = typeof c === 'number' ? String(c).replace('.', ',') : String(c ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\n');
}

const SEV_PT = { error: 'erro', warning: 'aviso' };
export function renderDiagnostics(el, diags) {
  if (!diags.length) {
    el.innerHTML = '<div class="ok-box">✓ Nenhum erro ou aviso.</div>';
    return;
  }
  let h = '<ul class="diag-list">';
  for (const d of diags) {
    const where = d.file ? `${d.file}:${d.fileLine}` : `L${d.line}:${d.col || 1}`;
    h += `<li data-line="${d.line || 0}" data-col="${d.col || 0}" title="${esc(SEV_PT[d.severity] || d.severity)}">`;
    h += `<span class="sev ${esc(d.severity)}">${d.severity === 'error' ? '!' : '▲'}</span>`;
    h += `<span class="loc">${esc(where)}${d.level != null ? `<br>pav. ${esc(d.level)}` : ''}</span>`;
    h += `<span><span class="code">${esc(d.code)}</span> — ${esc(d.message)}`;
    for (const hint of d.hints || []) h += `<br><span class="hint">${esc(hint)}</span>`;
    if (d.fix) h += `<details class="fix"><summary>Como corrigir</summary>${esc(d.fix)}</details>`;
    h += '</span></li>';
  }
  el.innerHTML = h + '</ul>';
}
