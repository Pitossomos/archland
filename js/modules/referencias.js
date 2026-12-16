// Tabelas de referência de preços (SINAPI ou outro banco) carregadas pelo usuário: detecção do
// cabeçalho e das colunas, leitura de preços e do analítico (composição → itens com coeficiente),
// busca por código ou palavras e "fotografia" das composições usadas (com as auxiliares).
// Nenhum código ou preço vem embutido: tudo sai do arquivo que o usuário carrega.
import { parseNum } from './xlsx.js';

/** Texto normalizado para comparação: sem acentos, minúsculo, espaços simples. */
export const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

/** Campos de cada tipo de tabela: [id, rótulo, obrigatório]. */
export const FIELDS = {
  precos: [
    ['code', 'Código', true],
    ['desc', 'Descrição', true],
    ['unit', 'Unidade', true],
    ['price', 'Preço / custo unitário', true],
  ],
  analitico: [
    ['compCode', 'Código da composição', true],
    ['type', 'Tipo do item (composição/insumo)', true],
    ['itemCode', 'Código do item', true],
    ['itemDesc', 'Descrição do item', false],
    ['itemUnit', 'Unidade do item', false],
    ['coef', 'Coeficiente', true],
    ['itemPrice', 'Preço unitário do item', false],
    ['compDesc', 'Descrição da composição', false],
    ['compUnit', 'Unidade da composição', false],
    ['compPrice', 'Custo da composição', false],
  ],
};

/** Código como texto ("87489", sem ".0"). */
export function codeOf(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}

function guess(h, kind, ufCols) {
  const used = new Set();
  const pick = (tests, { not = null, after = -1 } = {}) => {
    for (const t of tests) {
      const i = h.findIndex((x, j) => x && j > after && !used.has(j) && t.test(x) && !(not && not.test(x)));
      if (i >= 0) { used.add(i); return i; }
    }
    return -1;
  };
  const map = {};
  if (kind === 'precos') {
    map.code = pick([/^codigo da composicao$/, /^codigo do insumo$/, /^codigo$/, /^cod(igo|\.)?(\s|$)/, /codigo/], { not: /aglutin|classe|tipo|grupo/ });
    map.desc = pick([/^descricao da composicao$/, /^descricao do insumo$/, /^descricao$/, /descri/], { not: /classe|tipo|grupo|aglutin/ });
    map.unit = pick([/^unidade de medida$/, /^unidade$/, /^unid\.?$/, /^und\.?$/, /^un\.?$/, /unidade/]);
    map.price = ufCols.length ? -1 : pick([/^custo total$/, /preco mediano/, /^preco unit/, /^preco/, /^custo unit/, /^custo/, /^valor/, /preco|custo|valor/], { not: /%|perc|mao de obra|material|equip|origem|servicos terceir/ });
  } else {
    map.compCode = pick([/^codigo da composicao$/, /codigo da composicao/, /^cod.*compos/, /^codigo$/]);
    map.type = pick([/^tipo item$/, /^tipo do item$/, /^tipo$/, /tipo/], { not: /tipo 1|sigla/ });
    // colunas da própria composição: só as que vêm antes do tipo do item
    const before = (re) => { const i = map.type < 0 ? -1 : h.findIndex((x, j) => x && j < map.type && !used.has(j) && re.test(x)); if (i >= 0) used.add(i); return i; };
    map.compDesc = pick([/^descricao da composicao$/, /descricao da composicao/]);
    map.compUnit = before(/^unidade$/);
    map.compPrice = before(/^custo total$/);
    map.itemCode = pick([/^codigo item$/, /^codigo do item$/, /cod.*item/]);
    map.itemDesc = pick([/^descricao item$/, /^descricao do item$/, /descri.*item/]);
    if (map.itemDesc < 0) map.itemDesc = pick([/^descricao/], { after: map.type });
    map.itemUnit = pick([/^unidade item$/, /^unidade do item$/, /unid.*item/]);
    if (map.itemUnit < 0) map.itemUnit = pick([/^unidade/, /^und/], { after: map.type });
    map.coef = pick([/coef/]);
    map.itemPrice = pick([/^preco unitario$/, /preco unit/, /^custo unit/]);
  }
  return map;
}

/**
 * Cabeçalho de uma tabela: a primeira linha (até a 40ª) com uma coluna de código e uma de
 * descrição. Colunas por UF (planilhas com uma coluna de preço por estado) ficam em `ufCols`.
 * @returns {{headerRow: number, dataStart: number, kind: 'precos'|'analitico', headers: string[], map: object, ufCols: {col: number, uf: string}[]}|null}
 */
export function detectLayout(rows) {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const h = Array.from(rows[r] || [], norm);
    if (h.some((x) => /^cod/.test(x) || /\bcodigo\b/.test(x)) && h.some((x) => /descri/.test(x))) return layoutAt(rows, r);
  }
  return null;
}

/** Leiaute com o cabeçalho numa linha escolhida (0 = primeira); colunas sugeridas pelos nomes. */
export function layoutAt(rows, r, kind = null) {
  const raw = rows[r] || [];
  const h = Array.from(raw, norm);
  const ufIn = (row) => Array.from(row || [], (x, i) => ({ col: i, uf: String(x ?? '').trim().toUpperCase() })).filter((c) => UFS.includes(c.uf));
  let ufCols = ufIn(raw);
  let dataStart = r + 1;
  const sub = ufIn(rows[r + 1]);
  if (!ufCols.length && sub.length >= 2) { ufCols = sub; dataStart = r + 2; }
  if (ufCols.length < 2) ufCols = [];
  const k = kind || (h.some((x) => /coef/.test(x)) && h.some((x) => /tipo/.test(x)) ? 'analitico' : 'precos');
  const width = Math.max(raw.length, ...rows.slice(r, r + 30).map((x) => (x ? x.length : 0)));
  const headers = Array.from({ length: width }, (_, i) => {
    const a = String(raw[i] ?? '').trim();
    const b = dataStart === r + 2 ? String((rows[r + 1] || [])[i] ?? '').trim() : '';
    return [a, b].filter(Boolean).join(' / ');
  });
  return { headerRow: r, dataStart, kind: k, headers, map: guess(Array.from({ length: width }, (_, i) => h[i] || ''), k, ufCols), ufCols };
}

/** Campos obrigatórios ainda sem coluna. */
export function missingFields(kind, map, priceCol) {
  return FIELDS[kind].filter(([id, , req]) => req && !(id === 'price' ? (priceCol ?? map.price) >= 0 : map[id] >= 0)).map(([, label]) => label);
}

/**
 * Preços de uma tabela: código → {code, banco, desc, unit, price, tipo}.
 * `priceCol` escolhe a coluna de preço (ex.: a da UF) quando não é a do mapeamento.
 */
export function readPrices(rows, layout, { banco = 'SINAPI', tipo = '', priceCol = null } = {}) {
  const { map, dataStart } = layout;
  const pc = priceCol ?? map.price;
  const out = new Map();
  for (let r = dataStart; r < rows.length; r++) {
    const row = rows[r] || [];
    const code = codeOf(row[map.code]);
    if (!code || /^c[oó]d/i.test(code)) continue;
    const price = parseNum(row[pc]);
    const desc = row[map.desc] == null ? '' : String(row[map.desc]).trim();
    if (!desc && price == null) continue;
    out.set(code, { code, banco, desc, unit: row[map.unit] == null ? '' : String(row[map.unit]).trim(), price, tipo });
  }
  return out;
}

/** Tipo do item no analítico: composição auxiliar ou insumo. */
const itemTipo = (v) => (/compos/.test(norm(v)) ? 'COMPOSICAO' : 'INSUMO');

/** Analítico: código da composição → {desc, unit, price, items: [{tipo, code, desc, unit, coef, price}]}. */
export function readAnalytic(rows, layout) {
  const { map, dataStart } = layout;
  const out = new Map();
  const get = (code) => { let c = out.get(code); if (!c) { c = { desc: '', unit: '', price: null, items: [] }; out.set(code, c); } return c; };
  const txt = (row, i) => (i >= 0 && row[i] != null ? String(row[i]).trim() : '');
  for (let r = dataStart; r < rows.length; r++) {
    const row = rows[r] || [];
    const comp = codeOf(row[map.compCode]);
    if (!comp || /^c[oó]d/i.test(comp)) continue;
    const c = get(comp);
    const type = txt(row, map.type);
    const item = codeOf(row[map.itemCode]);
    if (map.compDesc >= 0 && !c.desc) c.desc = txt(row, map.compDesc);
    if (map.compUnit >= 0 && !c.unit) c.unit = txt(row, map.compUnit);
    if (map.compPrice >= 0 && c.price == null && !type) c.price = parseNum(row[map.compPrice]);
    if (!type && !item) {
      // linha da própria composição (sem tipo de item): descrição, unidade e custo dela
      if (!c.desc) c.desc = txt(row, map.itemDesc);
      if (!c.unit) c.unit = txt(row, map.itemUnit);
      if (c.price == null && map.compPrice < 0) c.price = parseNum(row[map.itemPrice]);
      continue;
    }
    if (!item) continue;
    c.items.push({ tipo: itemTipo(type), code: item, desc: txt(row, map.itemDesc), unit: txt(row, map.itemUnit), coef: parseNum(row[map.coef]), price: parseNum(row[map.itemPrice]) });
  }
  return out;
}

/**
 * Base de referência em memória: preços por banco e código, analítico por banco e composição.
 * Serializável (toJSON/fromJSON) para guardar no navegador.
 */
export class RefBase {
  constructor() {
    this.prices = new Map(); // `${banco}:${code}` → registro
    this.analytic = new Map(); // `${banco}:${code}` → {desc, unit, price, items}
    this.sources = []; // {file, sheet, kind, banco, rows, label}
    this._index = null;
  }
  get size() { return this.prices.size; }
  addPrices(map, source) {
    for (const [code, rec] of map) {
      const key = `${rec.banco}:${code}`;
      const old = this.prices.get(key);
      // composições e insumos podem vir em tabelas separadas: mantém o primeiro com preço
      if (!old || (old.price == null && rec.price != null)) this.prices.set(key, rec);
    }
    this.sources.push({ ...source, count: map.size });
    this._index = null;
  }
  addAnalytic(map, banco, source) {
    for (const [code, c] of map) {
      this.analytic.set(`${banco}:${code}`, c);
      const key = `${banco}:${code}`;
      if (!this.prices.has(key) && (c.desc || c.price != null)) this.prices.set(key, { code, banco, desc: c.desc, unit: c.unit, price: c.price, tipo: 'COMPOSICAO' });
    }
    this.sources.push({ ...source, count: map.size, banco });
    this._index = null;
  }
  get(banco, code) { return this.prices.get(`${banco}:${code}`) || null; }
  /** Busca por código (início) ou por todas as palavras na descrição; composições com analítico primeiro. */
  search(query, limit = 60) {
    const q = norm(query);
    if (!q) return [];
    if (!this._index) this._index = [...this.prices.values()].map((r) => ({ r, d: norm(r.desc), c: norm(r.code) }));
    const words = q.split(' ').filter(Boolean);
    const exact = [], hits = [];
    for (const x of this._index) {
      if (x.c === q) exact.push(x.r);
      else if (x.c.startsWith(q) || words.every((w) => x.d.includes(w))) hits.push(x.r);
      if (hits.length > limit * 20) break;
    }
    const hasA = (r) => (this.analytic.has(`${r.banco}:${r.code}`) ? 0 : 1);
    hits.sort((a, b) => hasA(a) - hasA(b) || a.desc.length - b.desc.length);
    return [...exact, ...hits].slice(0, limit);
  }
  toJSON() {
    return { v: 1, prices: [...this.prices.values()], analytic: [...this.analytic].map(([k, c]) => [k, c]), sources: this.sources };
  }
  static fromJSON(j) {
    const b = new RefBase();
    if (!j || j.v !== 1) return b;
    for (const r of j.prices || []) b.prices.set(`${r.banco}:${r.code}`, r);
    for (const [k, c] of j.analytic || []) b.analytic.set(k, c);
    b.sources = j.sources || [];
    return b;
  }
}

/** Chave de uma referência ("SINAPI:87489"). */
export const refKey = (banco, code) => `${banco}:${code}`;

/**
 * Fotografia de uma composição (e, recursivamente, das auxiliares) para o orçamento:
 * acrescenta em `refs` (chave → {code, banco, desc, unit, price, tipo, items}) e devolve a chave.
 * O custo é o da tabela de preços; sem ele, a soma dos itens do analítico.
 */
export function snapshot(base, banco, code, refs = {}, depth = 0) {
  const key = refKey(banco, code);
  if (refs[key] || depth > 12) return key;
  const p = base.get(banco, code);
  const a = base.analytic.get(key);
  const items = a ? a.items.map((it) => {
    const ip = base.get(banco, it.code);
    return { tipo: it.tipo, code: it.code, banco, desc: it.desc || (ip && ip.desc) || '', unit: it.unit || (ip && ip.unit) || '', coef: it.coef, price: it.price ?? (ip ? ip.price : null) };
  }) : [];
  const sum = items.length && items.every((it) => it.coef != null && it.price != null) ? Math.round(items.reduce((s, it) => s + it.coef * it.price, 0) * 100) / 100 : null;
  refs[key] = {
    code, banco,
    desc: (p && p.desc) || (a && a.desc) || '',
    unit: (p && p.unit) || (a && a.unit) || '',
    price: (p && p.price != null ? p.price : a && a.price != null ? a.price : sum),
    tipo: (p && p.tipo) || (a ? 'COMPOSICAO' : ''),
    items,
  };
  for (const it of items) if (it.tipo === 'COMPOSICAO' && base.analytic.has(refKey(banco, it.code))) snapshot(base, banco, it.code, refs, depth + 1);
  return key;
}
