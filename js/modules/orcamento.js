// Orçamento a partir dos quantitativos: cada serviço ligado a uma composição de referência
// (fotografada da tabela que o usuário carregou), BDI informado pelo usuário e exportação no
// layout de planilha sintética com abas "Sintético" e "CPUs" (o mesmo que a skill de analítico
// de insumos lê) mais a aba "Memória". Puro: sem DOM.
import { ETAPAS, normUnit, qtyIn } from './takeoff.js';
import { writeXlsx } from './xlsx.js';

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

/**
 * Itens do orçamento por etapa.
 * @param {object} t      saída de takeoff()
 * @param {object} state  {bdi: número em %, links: {chave da linha → chave da referência}, refs, exclude: {chave → true}}
 * @param {object} [opts] {semComposicao: inclui serviços ainda sem composição (sem preço)}
 */
export function budget(t, state, { semComposicao = true } = {}) {
  const bdi = Number.isFinite(+state.bdi) && state.bdi !== '' && state.bdi != null ? +state.bdi : null;
  const etapas = [];
  const problems = [];
  let total = 0, totalSem = 0;
  for (const [id, desc] of ETAPAS) {
    const itens = [];
    for (const line of t.lines.filter((l) => l.etapa === id)) {
      if (state.exclude && state.exclude[line.key]) continue;
      const rk = state.links && state.links[line.key];
      const ref = rk && state.refs ? state.refs[rk] : null;
      const it = { line, ref, refKey: rk || '', qty: line.qty, unit: line.unit, vu: null, vuBdi: null, total: null, issue: '' };
      if (line.qty == null) it.issue = `quantidade pendente (${line.pending.join(', ')})`;
      if (ref) {
        const q = qtyIn(line, normUnit(ref.unit));
        if (q === undefined) it.issue = `unidade da composição (${ref.unit}) não corresponde à do serviço (${[line.unit, ...Object.keys(line.alt || {})].join(' ou ')})`;
        else if (q == null) it.issue = it.issue || 'quantidade pendente nessa unidade';
        else { it.qty = r2(q); it.unit = ref.unit; }
        if (ref.price == null) it.issue = it.issue || 'composição sem preço na tabela';
        if (!it.issue) {
          it.vu = ref.price;
          if (bdi == null) it.issue = 'informe o BDI';
          else {
            it.vuBdi = r2(ref.price * (1 + bdi / 100));
            it.total = r2(it.qty * it.vuBdi);
            total += it.total;
            totalSem += r2(it.qty * ref.price);
          }
        }
      } else if (!semComposicao) continue;
      if (it.issue) problems.push({ key: line.key, desc: line.desc, issue: it.issue });
      itens.push(it);
    }
    if (itens.length) etapas.push({ id, desc, itens });
  }
  etapas.forEach((e, i) => { e.num = String(i + 1); e.itens.forEach((it, j) => { it.item = `${i + 1}.${j + 1}`; }); });
  return { etapas, bdi, total: r2(total), totalSemBdi: r2(totalSem), problems };
}

/** Referências usadas pelo orçamento, na ordem: principais (ordem dos itens) e depois auxiliares. */
export function usedRefs(b, refs) {
  const out = [];
  const seen = new Set();
  const visit = (key, item) => {
    if (!key || seen.has(key) || !refs[key]) return;
    seen.add(key);
    out.push({ key, item, ref: refs[key] });
  };
  for (const e of b.etapas) for (const it of e.itens) if (it.ref) visit(it.refKey, it.item);
  for (let i = 0; i < out.length; i++) {
    for (const x of out[i].ref.items || []) if (x.tipo === 'COMPOSICAO') visit(`${x.banco}:${x.code}`, '');
  }
  return out;
}

/**
 * Abas do orçamento para writeXlsx: Sintético, CPUs e Memória.
 * Sintético: colunas A..I = Item | Código | Banco | Descrição | Und | Quant. | Valor Unit | Valor Unit com BDI | Total;
 * etapas sem código e sem unidade. CPUs: blocos com cabeçalho ("Código" em B), linha "Composição",
 * itens ("Composição Auxiliar"/"Insumo") e a linha "Valor do BDI =>" (valor com BDI em J).
 */
export function budgetSheets(t, b, refs, { title = '', base = '', date = '' } = {}) {
  const bdiFrac = b.bdi == null ? null : b.bdi / 100;
  const S = [];
  S.push([{ v: `Orçamento sintético${title ? ` — ${title}` : ''}`, s: 'bold' }]);
  S.push([`Referência: ${base || '—'}`, '', '', date ? `Data: ${date}` : '', '', '', { v: 'BDI', s: 'bold' }, bdiFrac == null ? '' : { v: bdiFrac, s: 'pct' }]);
  S.push([]);
  S.push(['Item', 'Código', 'Banco', 'Descrição', 'Und', 'Quant.', 'Valor Unit', 'Valor Unit com BDI', 'Total'].map((v) => ({ v, s: 'head' })));
  const BDI = '$H$2';
  const etapaRows = [];
  for (const e of b.etapas) {
    const er = S.length + 1;
    const first = er + 1, last = er + e.itens.length;
    const sub = r2(e.itens.reduce((a, it) => a + (it.total || 0), 0));
    S.push([{ v: e.num, s: 'etapa' }, null, null, { v: e.desc.toUpperCase(), s: 'etapa' }, null, null, null, null, { v: sub, f: `SUM(I${first}:I${last})`, s: 'etapaMoney' }]);
    etapaRows.push(er);
    for (const it of e.itens) {
      const r = S.length + 1;
      const ref = it.ref;
      const row = [it.item, ref ? ref.code : '', ref ? ref.banco : '', { v: ref ? ref.desc : it.line.desc, s: 'wrap' }, it.unit, it.qty == null ? '' : { v: it.qty, s: 'money' }];
      if (it.vu != null) {
        row.push({ v: it.vu, s: 'money' });
        row.push(it.vuBdi == null ? '' : { v: it.vuBdi, f: `ROUND(G${r}*(1+${BDI}),2)`, s: 'money' });
        row.push(it.total == null ? '' : { v: it.total, f: `ROUND(F${r}*H${r},2)`, s: 'money' });
      }
      S.push(row);
    }
  }
  S.push([]);
  S.push([null, null, null, { v: 'TOTAL SEM BDI', s: 'bold' }, null, null, null, null, { v: b.totalSemBdi, s: 'moneyBold' }]);
  S.push([null, null, null, { v: 'TOTAL COM BDI', s: 'bold' }, null, null, null, null, { v: b.total, f: etapaRows.length ? etapaRows.map((r) => `I${r}`).join('+') : undefined, s: 'moneyBold' }]);

  // CPUs
  const C = [[{ v: 'Composições de preço unitário', s: 'bold' }], []];
  for (const { item, ref } of usedRefs(b, refs)) {
    C.push([item, 'Código', 'Banco', 'Descrição', 'Tipo', '', 'Und', 'Quant.', 'Valor Unit', 'Total'].map((v) => ({ v, s: 'head' })));
    const cr = C.length + 1;
    C.push([{ v: 'Composição', s: 'bold' }, ref.code, ref.banco, { v: ref.desc, s: 'wrap' }, ref.tipo === 'INSUMO' ? 'Insumo' : '', '', ref.unit, 1, ref.price == null ? '' : { v: ref.price, s: 'money' }, ref.price == null ? '' : { v: ref.price, f: `ROUND(H${cr}*I${cr},2)`, s: 'money' }]);
    for (const x of ref.items || []) {
      const r = C.length + 1;
      const tot = x.coef != null && x.price != null ? x.coef * x.price : null;
      C.push([x.tipo === 'COMPOSICAO' ? 'Composição Auxiliar' : 'Insumo', x.code, x.banco, { v: x.desc, s: 'wrap' }, '', '', x.unit, x.coef == null ? '' : { v: x.coef, s: 'coef' }, x.price == null ? '' : { v: x.price, s: 'money' }, tot == null ? '' : { v: tot, f: `H${r}*I${r}`, s: 'money' }]);
    }
    const br = C.length + 1;
    const vb = ref.price == null || bdiFrac == null ? null : r2(ref.price * (1 + bdiFrac));
    C.push([null, null, null, null, 'Valor do BDI =>', vb == null ? '' : { v: r2(vb - ref.price), f: `J${br}-I${cr}`, s: 'money' }, null, null, 'Valor com BDI =>', vb == null ? '' : { v: vb, f: `ROUND(I${cr}*(1+'Sintético'!${BDI}),2)`, s: 'moneyBold' }]);
    C.push([]);
  }

  // Memória
  const item = new Map();
  for (const e of b.etapas) for (const it of e.itens) item.set(it.line.key, it.item);
  const etapaPt = new Map(ETAPAS);
  const M = [['Item', 'Etapa', 'Serviço', 'Und', 'Local', 'Cálculo', 'Valor', 'Quantidade'].map((v) => ({ v, s: 'head' }))];
  for (const l of t.lines) {
    l.memo.forEach((x, i) => {
      const head = i === 0;
      M.push([head ? item.get(l.key) || '' : '', head ? etapaPt.get(l.etapa) : '', head ? { v: l.desc, s: 'wrap' } : '', head ? l.unit : '', { v: x.onde, s: 'wrap' }, { v: x.conta, s: 'wrap' }, x.valor == null ? '' : { v: r2(x.valor), s: 'money' }, i === l.memo.length - 1 && l.qty != null ? { v: l.qty, s: 'moneyBold' } : '']);
    });
  }
  for (const bInfo of t.info) for (const x of bInfo.memo) M.push(['', '', { v: bInfo.titulo, s: 'wrap' }, '', { v: x.onde, s: 'wrap' }, { v: x.conta, s: 'wrap' }, '', '']);

  return [
    { name: 'Sintético', rows: S, cols: [8, 12, 10, 70, 7, 11, 13, 13, 15], freeze: 4 },
    { name: 'CPUs', rows: C, cols: [20, 12, 10, 70, 14, 12, 7, 12, 13, 14] },
    { name: 'Memória', rows: M, cols: [8, 22, 46, 7, 30, 60, 12, 13], freeze: 1 },
  ];
}

/** XLSX do orçamento (Uint8Array). */
export function budgetXlsx(t, b, refs, meta) {
  return writeXlsx(budgetSheets(t, b, refs, meta));
}
