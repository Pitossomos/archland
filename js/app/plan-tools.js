// Interação com a planta (funções puras, testadas em Node):
// - knobs: controles deslizantes para os `let` numéricos do nível superior do plan;
// - medidas do cômodo sob o mouse (describe oficial);
// - marcas das verificações (lint oficial) nos elementos do desenho.

const NUM_LET = /^let\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)(mm|cm|m|in|ft)?(?=\s*(?:#|$))/;

/**
 * Knobs do arquivo: `let nome = <número>[unidade]` no corpo do plan (fora de níveis, laços e
 * componentes), só com literal numérico. Posições no código do resultado (`from`/`to` do literal).
 * @returns {Array<{name, text, num, unit, decimals, from, to, line}>}
 */
export function knobsOf(result) {
  const body = (result && result.ast && result.ast.body) || [];
  const out = [];
  for (const n of body) {
    if (!n || n.kind !== 'let' || n.params || !n.span || !n.value || n.value.t !== 'num') continue;
    const slice = result.src.slice(n.span.start, n.span.end);
    const m = NUM_LET.exec(slice);
    if (!m || m[1] !== n.name) continue;
    const lit = m[2] + (m[3] || '');
    const at = n.span.start + m[0].length - lit.length;
    out.push({
      name: n.name,
      text: lit,
      num: parseFloat(m[2]),
      unit: m[3] || '',
      decimals: (m[2].split('.')[1] || '').length,
      from: at,
      to: at + lit.length,
      line: n.line || 0,
    });
  }
  return out;
}

/**
 * Reencontra o literal de um knob no código atual (quando as posições ficaram para trás, por
 * exemplo depois de uma edição com o código ainda com erro). Só vale com uma única ocorrência.
 */
export function relocateKnob(src, k) {
  const esc = k.name.replace(/[$]/g, '\\$&');
  const re = new RegExp(`(^|\\n)([ \\t]*let[ \\t]+${esc}[ \\t]*=[ \\t]*)(-?\\d+(?:\\.\\d+)?)(mm|cm|m|in|ft)?(?=[ \\t]*(?:#|\\r?\\n|$))`, 'g');
  const all = [...src.matchAll(re)];
  if (all.length !== 1) return null;
  const m = all[0];
  if ((m[4] || '') !== k.unit) return null;
  const from = m.index + m[1].length + m[2].length;
  const text = m[3] + (m[4] || '');
  return { ...k, from, to: from + text.length, text, num: parseFloat(m[3]) };
}

/** Faixa do controle: de um passo (ou do dobro negativo) até o dobro do valor; passo pelas casas decimais. */
export function knobRange(k) {
  let step = 10 ** -k.decimals;
  if (!k.decimals && Math.abs(k.num) >= 100 && k.num % 10 === 0) step = 10;
  const span = Math.max(Math.abs(k.num) * 2, step * 20);
  const min = k.num < 0 ? -span : k.num > 0 ? step : 0; // zero costuma anular medidas
  const max = k.num < 0 ? 0 : span;
  return { min, max, step };
}

/** Texto do literal para um valor do controle (mesma unidade e casas do original). */
export function knobText(k, value) {
  return Number(value).toFixed(k.decimals) + k.unit;
}

const nf = (v, d = 2) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Cômodos (describe) da página exibida, por id. */
export function roomsOfPage(result, page) {
  const m = result && result.model;
  if (!m) return new Map();
  const L = result.levels ? result.levels[Math.min(page, result.levels.length - 1)] : m;
  return new Map(((L && L.rooms) || []).map((r) => [r.id, r]));
}

/** Uma linha com área e dimensões do cômodo: "20,00 m² · útil 18,52 m² · 4,00 × 5,00 m". */
export function roomInfo(room) {
  if (!room) return '';
  const parts = [];
  if (room.area_m2 != null) parts.push(`${nf(room.area_m2)} m²`);
  if (room.net_area_m2 != null && room.net_area_m2 !== room.area_m2) parts.push(`útil ${nf(room.net_area_m2)} m²`);
  if (room.bbox && room.bbox.w && room.bbox.h) {
    const rect = Array.isArray(room.floor_polygon) && room.floor_polygon.length === 4;
    parts.push(`${rect ? '' : 'envolvente '}${nf(room.bbox.w / 1000)} × ${nf(room.bbox.h / 1000)} m`);
  }
  return parts.join(' · ');
}

/** Início e fim (no código) de um `data-span="início:fim"`. */
export function parseSpan(attr) {
  const m = /^(\d+)(?::(\d+))?/.exec(attr || '');
  if (!m) return null;
  const start = +m[1];
  return { start, end: m[2] != null ? +m[2] : start };
}

/**
 * Liga os avisos do lint aos elementos do desenho. No arquivo principal, pelo trecho do código
 * (elementos cujo início cai no trecho do aviso); de módulo importado, pela linha do import/place.
 * @param {Array} diagnostics  saída de `lintOf(...).diagnostics`
 * @param {Array<{start:number, line:number}>} elements  elementos anotados do desenho
 * @returns {Map<number, Array<{severity, code, message}>>} índice do elemento → avisos
 */
export function checkMarks(diagnostics, elements) {
  const out = new Map();
  const add = (i, d) => {
    if (!out.has(i)) out.set(i, []);
    const list = out.get(i);
    if (!list.some((x) => x.code === d.code && x.message === d.message)) list.push({ severity: d.severity, code: d.code, message: d.message });
  };
  for (const d of diagnostics || []) {
    if (d.severity === 'error') continue; // erros já impedem o desenho
    const span = Array.isArray(d.span) ? { start: d.span[0], end: d.span[1] } : d.span;
    if (!d.file && span && typeof span.start === 'number') {
      elements.forEach((e, i) => { if (e.start >= span.start && e.start < Math.max(span.end, span.start + 1)) add(i, d); });
    } else if (d.mainLine) {
      elements.forEach((e, i) => { if (e.line === d.mainLine) add(i, d); });
    }
  }
  return out;
}
