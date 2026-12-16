// Geração automática de plantas — alternativas de código .arch a partir de um programa de
// necessidades e do lote. Partido em faixas: área íntima ao fundo, circulação no meio e área social e
// de serviço à frente (rua ao sul do desenho). As variações combinam a ordem dos ambientes em cada
// faixa, a largura da casa e o alinhamento no lote. Cada alternativa é compilada pelo compilador
// oficial e avaliada: programa (áreas úteis do describe), `taste` do compilador, parâmetros
// urbanísticos do perfil escolhido e os módulos elétrico, hidrossanitário e de pilares. A alternativa
// escolhida recebe o mobiliário do `finish furnish` oficial ao ser aberta. Valores do programa, recuos, circulação e pé-direito vêm do usuário.

import { siteMetrics, checkProfile } from './urbanismo.js';
import { electrical } from './eletrico.js';
import { hydraulic } from './hidro.js';
import { pillars } from './pilares.js';

/** Tipos de ambiente do programa. zone: back (íntima), front (social/serviço). */
export const TIPOS = {
  estar: { label: 'Estar / Jantar', uses: ['living', 'dining'], zone: 'front', flex: true },
  cozinha: { label: 'Cozinha', uses: ['kitchen'], zone: 'front', flex: true },
  servico: { label: 'Área de serviço', uses: ['utility'], zone: 'front' },
  lavabo: { label: 'Lavabo', uses: ['wc'], zone: 'front', wet: true },
  quarto: { label: 'Quarto', uses: ['bedroom'], zone: 'back', flex: true },
  suite: { label: 'Suíte', uses: ['bedroom'], zone: 'back', flex: true },
  banho: { label: 'Banho', uses: ['bath'], zone: 'back', wet: true },
  escritorio: { label: 'Escritório', uses: ['office'], zone: 'back', flex: true },
};

/** Programa de exemplo (valores editáveis; confira as dimensões mínimas no código de obras do município). */
export const EXEMPLO = {
  testada: 12, profundidade: 30, recuoFrente: 5, recuoLateral: 1.5, recuoFundos: 3, circulacao: 1.1, peDireito: 2.8,
  programa: [
    { tipo: 'estar', n: 1, area: 18, lado: 3 },
    { tipo: 'cozinha', n: 1, area: 8, lado: 2.4 },
    { tipo: 'servico', n: 1, area: 4, lado: 1.6 },
    { tipo: 'suite', n: 1, area: 11, lado: 3 },
    { tipo: 'quarto', n: 2, area: 9, lado: 2.6 },
    { tipo: 'banho', n: 1, area: 3, lado: 1.5 },
  ],
};

const M = 135; // mm entre eixo e face (meia parede + meia parede vizinha, aproximado) para dimensionar pela área útil
const BATH_W = 1600, BATH_D = 2400; // mínimos geométricos para a disposição de aparelhos usada aqui
const MIN_SIDE = 1500; // piso geométrico (entre eixos) para linhas sem área ou lado: evita ambientes-tira; não é valor normativo
const ceil50 = (x) => Math.ceil(x / 50 - 1e-9) * 50;
const r50 = (x) => Math.round(x / 50) * 50;

/** Lista de ambientes a partir do programa; cada suíte leva um banho próprio (mesmas medidas do primeiro banho). */
export function expandProgram(programa) {
  const items = [];
  const count = {};
  const bathSpec = programa.find((p) => p.tipo === 'banho') || { area: 3, lado: 1.5 };
  const qty = (p) => Math.max(0, Math.min(8, Math.round(Number(p.n) || 0)));
  // total por tipo no programa inteiro: duas linhas do mesmo tipo também levam sufixo (ids únicos)
  const total = {};
  for (const p of programa) if (TIPOS[p.tipo]) total[p.tipo] = (total[p.tipo] || 0) + qty(p);
  for (const p of programa) {
    const T = TIPOS[p.tipo];
    if (!T) continue;
    const n = qty(p), many = total[p.tipo] > 1;
    for (let k = 0; k < n; k++) {
      count[p.tipo] = (count[p.tipo] || 0) + 1;
      const i = count[p.tipo];
      const id = { estar: 'estar', cozinha: 'cozinha', servico: 'servico', lavabo: 'lavabo', quarto: 'q', suite: 'suite', banho: 'banho', escritorio: 'esc' }[p.tipo] + (many || ['quarto', 'suite', 'banho', 'escritorio'].includes(p.tipo) ? i : '');
      const label = many || p.tipo === 'quarto' ? `${T.label} ${i}` : T.label;
      const it = { id, tipo: p.tipo, label, uses: T.uses, zone: T.zone, flex: !!T.flex, wet: !!T.wet, area: Number(p.area) || 0, lado: Number(p.lado) || 0 };
      items.push(it);
      if (p.tipo === 'suite') items.push({ id: `bs${i}`, tipo: 'banho', label: many ? `Banho suíte ${i}` : 'Banho suíte', uses: ['bath'], zone: 'back', wet: true, suiteOf: id, area: Number(bathSpec.area) || 0, lado: Number(bathSpec.lado) || 0 });
    }
  }
  return items;
}

/** Larguras dos ambientes de uma faixa com profundidade mínima; null se não cabe em W. */
export function solveRow(items, W, { dMin = 0, dMax = 9000 } = {}) {
  if (!items.length) return { d: 0, w: [] };
  const sMin = (it) => Math.max(it.lado * 1000 + M, MIN_SIDE, it.wet ? BATH_W : 0);
  let d = Math.max(dMin, ...items.map((it) => Math.max(it.lado * 1000 + M, MIN_SIDE, it.wet ? BATH_D : 0)));
  d = ceil50(d);
  for (; d <= dMax; d += 100) {
    const w = items.map((it) => Math.max(ceil50(sMin(it)), ceil50((it.area * 1e6) / (d - M) + M)));
    const sum = w.reduce((s, x) => s + x, 0);
    if (sum > W) continue;
    // sobra para os ambientes flexíveis (proporcional à área)
    let left = W - sum;
    const flex = items.map((it, i) => (it.flex ? i : -1)).filter((i) => i >= 0);
    const fi = flex.length ? flex : items.map((_, i) => i);
    const totA = fi.reduce((s, i) => s + (items[i].area || 1), 0);
    for (const i of fi) { const add = r50((left * (items[i].area || 1)) / totA); w[i] += add; }
    w[fi[fi.length - 1]] += W - w.reduce((s, x) => s + x, 0);
    return { d, w };
  }
  return null;
}


/** Ordens da faixa do fundo: suítes (com o banho junto aos banhos sociais), banhos, quartos, escritórios. */
function backOrders(items) {
  const suites = items.filter((i) => i.tipo === 'suite');
  const bs = (s) => items.find((i) => i.suiteOf === s.id);
  const baths = items.filter((i) => i.tipo === 'banho' && !i.suiteOf);
  const quartos = items.filter((i) => i.tipo === 'quarto');
  const esc = items.filter((i) => i.tipo === 'escritorio');
  const sg = (rev) => suites.flatMap((s) => (rev ? [bs(s), s] : [s, bs(s)]));
  const half = Math.ceil(quartos.length / 2);
  const out = [
    { key: 'suíte à esquerda, banhos juntos', order: [...sg(false), ...baths, ...quartos, ...esc] },
    { key: 'suíte à direita, banhos juntos', order: [...esc, ...quartos, ...baths, ...sg(true)] },
    { key: 'banhos entre os quartos', order: [...sg(false), ...quartos.slice(0, half), ...baths, ...quartos.slice(half), ...esc] },
  ];
  return out.filter((o, i) => out.findIndex((p) => p.order.map((x) => x.id).join() === o.order.map((x) => x.id).join()) === i);
}
function frontOrders(items) {
  const estar = items.filter((i) => i.tipo === 'estar');
  const coz = items.filter((i) => i.tipo === 'cozinha');
  const serv = items.filter((i) => i.tipo === 'servico');
  const lav = items.filter((i) => i.tipo === 'lavabo');
  const out = [
    { key: 'estar à esquerda', order: [...estar, ...lav, ...coz, ...serv] },
    { key: 'estar à direita', order: [...serv, ...coz, ...lav, ...estar] },
  ];
  return out.filter((o, i) => out.findIndex((p) => p.order.map((x) => x.id).join() === o.order.map((x) => x.id).join()) === i);
}

/** Lote edificável (mm) pelos recuos (m). */
export function buildable(o) {
  const W = o.testada * 1000, D = o.profundidade * 1000;
  return { x0: o.recuoLateral * 1000, x1: W - o.recuoLateral * 1000, y0: o.recuoFundos * 1000, y1: D - o.recuoFrente * 1000, W, D };
}

/** Alturas dos ambientes de uma pilha (corredor longitudinal) com largura w; null se algum não cabe. */
export function solveStack(items, w) {
  const h = [];
  for (const it of items) {
    if (w < Math.max(it.lado * 1000 + M, MIN_SIDE) || (it.wet && w < BATH_W)) return null;
    let x = Math.max(it.lado * 1000 + M, MIN_SIDE, ceil50((it.area * 1e6) / (w - M) + M));
    if (it.wet) x = Math.max(x, w < BATH_D ? BATH_D : BATH_W);
    h.push(ceil50(x));
  }
  return h;
}
function spread(items, h, total) {
  let left = total - h.reduce((s, x) => s + x, 0);
  if (left <= 0) return h;
  const fi = items.map((it, i) => (it.flex ? i : -1)).filter((i) => i >= 0);
  const idx = fi.length ? fi : [items.length - 1];
  const totA = idx.reduce((s, i) => s + (items[i].area || 1), 0);
  for (const i of idx) h[i] += r50((left * (items[i].area || 1)) / totA);
  h[idx[idx.length - 1]] += total - h.reduce((s, x) => s + x, 0);
  return h;
}

/** Variações geométricas (sem compilar): retângulos dos ambientes e da circulação. */
export function layouts(o) {
  const items = expandProgram(o.programa || []);
  const B = buildable(o);
  const Wb = B.x1 - B.x0, Db = B.y1 - B.y0;
  const c = Math.round((Number(o.circulacao) || 0) * 1000);
  const out = [];
  if (!items.length || !(Wb > 0) || !(Db > 0) || !(c > 0)) return { items, out, B };
  const back = items.filter((i) => i.zone === 'back'), front = items.filter((i) => i.zone === 'front');
  const widths = [...new Set([Wb, r50(Wb * 0.85), r50(Wb * 0.7)])].filter((w) => w > 0);
  const seen = new Set();
  const push = (name, rooms, circ, Wh, H, x0, y0) => {
    const sig = rooms.map((r) => `${r.id}@${r.x},${r.y},${r.w},${r.h}`).join(';');
    if (seen.has(sig)) return;
    seen.add(sig);
    out.push({ name, rooms, circ, Wh, H, x0, y0 });
  };
  const fmtW = (Wh) => `${(Wh / 1000).toFixed(2).replace('.', ',')} m de largura`;
  // partido 1: faixas transversais (íntima ao fundo, circulação, social à frente)
  for (const bo of back.length ? backOrders(back) : [{ key: '', order: [] }]) for (const fo of front.length ? frontOrders(front) : [{ key: '', order: [] }]) for (const Wh of widths) {
    const rb = solveRow(bo.order, Wh), rf = solveRow(fo.order, Wh);
    if (!rb || !rf) continue;
    const H = rb.d + c + rf.d;
    if (H > Db) continue;
    for (const align of Wh < Wb ? ['esquerda', 'direita'] : ['']) {
      const x0 = align === 'direita' ? B.x1 - Wh : B.x0;
      const y0 = B.y1 - H; // frente da casa no recuo frontal
      const rooms = [];
      let x = x0;
      bo.order.forEach((it, i) => { rooms.push({ ...it, x, y: y0, w: rb.w[i], h: rb.d }); x += rb.w[i]; });
      const circ = { id: 'circ', label: 'Circulação', uses: ['hall'], x: x0, y: y0 + rb.d, w: Wh, h: c };
      x = x0;
      fo.order.forEach((it, i) => { rooms.push({ ...it, x, y: y0 + rb.d + c, w: rf.w[i], h: rf.d }); x += rf.w[i]; });
      push(['faixas transversais', bo.key, fo.key, fmtW(Wh), align && `alinhada à ${align}`].filter(Boolean).join(' · '), rooms, circ, Wh, H, x0, y0);
    }
  }
  // partido 2: corredor longitudinal desde a fachada, ambientes empilhados dos dois lados
  const estar = front.filter((i) => i.tipo === 'estar'), lav = front.filter((i) => i.tipo === 'lavabo');
  const coz = front.filter((i) => i.tipo === 'cozinha'), serv = front.filter((i) => i.tipo === 'servico');
  const suites = back.filter((i) => i.tipo === 'suite');
  const rest = back.filter((i) => i.tipo !== 'suite' && !i.suiteOf);
  for (const estarLeft of [true, false]) for (const suiteWithEstar of suites.length ? [true, false] : [true]) for (const share of [0.5, 0.58]) for (const Wh of widths) {
    const sideW = Wh - c;
    if (sideW <= 0) continue;
    const wE = r50(sideW * share), wO = sideW - wE;
    const colE = [...estar, ...lav], colO = [...coz, ...serv];
    // suítes (com o banho acima) no lado escolhido; o restante equilibra as alturas
    const sg = suites.flatMap((s) => [s, back.find((i) => i.suiteOf === s.id)]);
    if (suiteWithEstar) colE.push(...sg); else colO.push(...sg);
    const area = (col) => col.reduce((sum, it) => sum + it.area, 0);
    const baths = rest.filter((i) => i.wet), dry = rest.filter((i) => !i.wet);
    const frontN = (col) => col.filter((x) => x.zone === 'front').length;
    for (const it of [...baths, ...dry]) {
      const col = area(colE) <= area(colO) ? colE : colO;
      if (it.wet) col.splice(frontN(col), 0, it); else col.push(it); // banhos junto à área social; quartos ao fundo
    }
    const hE = solveStack(colE, wE), hO = solveStack(colO, wO);
    if (!hE || !hO) continue;
    const H = Math.max(hE.reduce((a, b) => a + b, 0), hO.reduce((a, b) => a + b, 0));
    if (H > Db) continue;
    spread(colE, hE, H); spread(colO, hO, H);
    for (const align of Wh < Wb ? ['esquerda', 'direita'] : ['']) {
      const x0 = align === 'direita' ? B.x1 - Wh : B.x0;
      const y0 = B.y1 - H;
      const [left, hl, wl, right, hr, wr] = estarLeft ? [colE, hE, wE, colO, hO, wO] : [colO, hO, wO, colE, hE, wE];
      const rooms = [];
      const stack = (col, hs, x, w) => { let y = y0 + H; col.forEach((it, i) => { y -= hs[i]; rooms.push({ ...it, x, y, w, h: hs[i] }); }); };
      stack(left, hl, x0, wl);
      stack(right, hr, x0 + wl + c, wr);
      const circ = { id: 'circ', label: 'Circulação', uses: ['hall'], x: x0 + wl, y: y0, w: c, h: H };
      push(['corredor longitudinal', `estar à ${estarLeft ? 'esquerda' : 'direita'}`, suites.length ? `suíte do lado ${suiteWithEstar ? 'do estar' : 'da cozinha'}` : '', fmtW(Wh), align && `alinhada à ${align}`].filter(Boolean).join(' · '), rooms, circ, Wh, H, x0, y0);
    }
  }
  return { items, out, B };
}

// ---------------------------------------------------------------- código .arch

const shared = (a, b) => {
  if (Math.abs(a.x + a.w - b.x) < 1 || Math.abs(b.x + b.w - a.x) < 1) return Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  if (Math.abs(a.y + a.h - b.y) < 1 || Math.abs(b.y + b.h - a.y) < 1) return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  return 0;
};
/** Lado de `a` voltado para `b` (vizinhos). */
const sideTo = (a, b) => (Math.abs(a.x + a.w - b.x) < 1 ? 'right' : Math.abs(b.x + b.w - a.x) < 1 ? 'left' : Math.abs(a.y + a.h - b.y) < 1 ? 'bottom' : 'top');
const q = (s) => `"${String(s).replace(/["\\]/g, '')}"`;

/** Lados externos (sobre o contorno da casa) e o comprimento de cada um. */
function exterior(r, bb) {
  const e = {};
  if (Math.abs(r.y - bb.y0) < 1) e.top = r.w;
  if (Math.abs(r.y + r.h - bb.y1) < 1) e.bottom = r.w;
  if (Math.abs(r.x - bb.x0) < 1) e.left = r.h;
  if (Math.abs(r.x + r.w - bb.x1) < 1) e.right = r.h;
  return e;
}
/** Código .arch de uma variação (sem mobiliário além dos aparelhos sanitários). */
export function toArch(L, o, title = 'Planta gerada') {
  const B = buildable(o);
  const all = [...L.rooms, L.circ];
  const byId = Object.fromEntries(all.map((r) => [r.id, r]));
  const bb = { x0: Math.min(...all.map((r) => r.x)), x1: Math.max(...all.map((r) => r.x + r.w)), y0: Math.min(...all.map((r) => r.y)), y1: Math.max(...all.map((r) => r.y + r.h)) };
  const lines = [];
  lines.push(`plan ${q(title)} {`, '  units mm', `  height ${Math.round((Number(o.peDireito) || 2.8) * 1000)}`, '');
  lines.push('  site {', '    street south', '    hemisphere south', `    boundary (0,0) (${B.W},0) (${B.W},${B.D}) (0,${B.D})`, '  }', '');
  for (const r of all) lines.push(`  room id=${r.id} at (${r.x},${r.y}) size ${r.w}x${r.h} label ${q(r.label)} uses ${r.uses.join(' ')}${r.wet ? ' floor tile' : ''}`);
  const openEstar = byId.estar && shared(byId.estar, L.circ) > 0;
  lines.push('  walls from rooms exterior 150 partition 120' + (openEstar ? ' {\n    open between estar and circ\n  }' : ''), '');
  const fits = (a, b, w) => shared(a, b) >= w + 400;
  const doorTo = {}, doorPairs = [], winSide = {};
  const door = (a, b, w, into, kind = '') => { lines.push(`  door ${kind}between ${a.id} and ${b.id} at center width ${w}${kind ? '' : ` swing into ${into.id}`}`); doorTo[a.id] = doorTo[a.id] || b; doorTo[b.id] = doorTo[b.id] || a; doorPairs.push([a.id, b.id]); };
  // entrada: pela circulação quando ela chega à fachada da rua; senão pelo estar
  const ent = exterior(L.circ, bb).bottom >= 1300 ? L.circ : byId.estar || L.rooms.find((r) => exterior(r, bb).bottom) || L.rooms[0];
  const entAt = ent === L.circ ? r50(ent.w / 2) : r50(ent.w * 0.28);
  lines.push(`  door id=entrada on ${ent.id}.bottom at ${entAt} from start width 900 swing into ${ent.id}`);
  const used = { [ent.id]: { bottom: true } };
  for (const r of L.rooms) {
    if (r.id === 'estar' && openEstar) continue;
    if (r.suiteOf) { const s = byId[r.suiteOf]; if (fits(r, s, 800)) { door(r, s, 800, r); continue; } }
    if (r.tipo === 'cozinha' && byId.estar && fits(r, byId.estar, 900)) { door(byId.estar, r, 900, r); continue; }
    if (r.tipo === 'servico') {
      const k = L.rooms.find((x) => x.tipo === 'cozinha' && fits(x, r, 800));
      if (k) door(k, r, 800, r, 'sliding ');
      else if (fits(r, L.circ, 800)) door(r, L.circ, 800, r);
      const ex = exterior(r, bb);
      const side = ['left', 'right', 'bottom', 'top'].find((k2) => ex[k2] >= 1300);
      if (side) { lines.push(`  door id=porta_${r.id} on ${r.id}.${side} at center width 800 swing into ${r.id}`); (used[r.id] = used[r.id] || {})[side] = true; }
      continue;
    }
    if (fits(r, L.circ, 800)) door(r, L.circ, 800, r);
    else if (r.id === 'estar' && byId.estar && !openEstar) { /* estar sem circulação: entrada direta */ }
  }
  lines.push('');
  // janelas: na fachada de frente ou de fundos quando houver; senão na lateral (o lado mais longo)
  for (const r of L.rooms) {
    const ex = exterior(r, bb);
    const sides = Object.keys(ex).filter((k) => !(used[r.id] && used[r.id][k]));
    if (!sides.length) continue;
    const pref = sides.sort((a, b) => (['top', 'bottom'].includes(b) - ['top', 'bottom'].includes(a)) || ex[b] - ex[a]);
    const side = pref[0], len = ex[side];
    winSide[r.id] = side;
    if (r.wet) { if (len >= 1000) lines.push(`  window on ${r.id}.${side} width 600 sill 1600`); continue; }
    const max = { estar: 2000, cozinha: 1200, servico: 800 }[r.tipo] || 1500;
    const ww = Math.min(max, r50(len - 800));
    if (ww < 600) continue;
    const sill = { cozinha: 1100, servico: 1500, estar: 600 }[r.tipo] || 1000;
    lines.push(`  window ${r.tipo === 'cozinha' || r.tipo === 'servico' ? '' : 'sliding '}on ${r.id}.${side} width ${ww} sill ${sill}`);
  }
  lines.push('');
  // aparelhos de banho, cozinha e serviço (o restante do mobiliário vem do finish do compilador ao abrir)
  const doorSides = (r) => {
    const sides = new Set(Object.keys((used[r.id]) || {}));
    for (const [a, b] of doorPairs) { if (a === r.id) sides.add(sideTo(r, byId[b])); if (b === r.id) sides.add(sideTo(r, byId[a])); }
    return sides;
  };
  const wallLen = (r, side) => (side === 'top' || side === 'bottom' ? r.w : r.h);
  const freeWall = (r, prefer) => {
    const busy = doorSides(r);
    const cands = ['top', 'bottom', 'left', 'right'].filter((k) => !busy.has(k));
    if (prefer && cands.includes(prefer)) return prefer;
    return cands.sort((a, b) => wallLen(r, b) - wallLen(r, a))[0] || 'top';
  };
  for (const r of L.rooms) {
    if (r.wet) {
      // eixo maior do ambiente: chuveiro numa ponta (longe da porta), bacia na parede longa sem porta a
      // 1400 mm da ponta do chuveiro e lavatório na parede curta oposta (ou na outra parede longa)
      const t = doorTo[r.id];
      const dside = t ? sideTo(r, t) : null;
      const horiz = r.w >= r.h, len = horiz ? r.w : r.h, other = horiz ? r.h : r.w;
      const longs = horiz ? ['top', 'bottom'] : ['left', 'right'], shorts = horiz ? ['left', 'right'] : ['top', 'bottom'];
      const atStart = dside !== shorts[0];
      const wcWall = longs.find((k) => k !== dside) || longs[0];
      const d = r.tipo === 'lavabo' ? 600 : 1400;
      if (r.tipo !== 'lavabo') {
        const anchor = horiz ? `${wcWall}-${atStart ? 'left' : 'right'}` : `${atStart ? 'top' : 'bottom'}-${wcWall}`;
        lines.push(`  furniture shower in ${r.id} anchor ${anchor} flush size 900x900`);
      }
      lines.push(`  furniture wc against ${r.id}.${wcWall} offset ${r50(atStart ? d : len - d)}`);
      const farShort = atStart ? shorts[1] : shorts[0];
      if (dside !== farShort) lines.push(`  furniture basin against ${r.id}.${farShort} offset ${r50(other / 2)}`);
      else lines.push(`  furniture basin against ${r.id}.${longs.find((k) => k !== wcWall)} offset ${r50(atStart ? d : len - d)}`); // em frente à bacia, longe da porta
    } else if (r.tipo === 'cozinha') {
      // bancada linear numa parede livre (sem porta e, se possível, sem janela): geladeira, bancada, fogão, bancada, pia
      const busy = doorSides(r);
      const free = ['top', 'bottom', 'left', 'right'].filter((k) => !busy.has(k));
      const side = free.filter((k) => k !== winSide[r.id]).sort((a, b) => wallLen(r, b) - wallLen(r, a))[0] || free[0] || 'top';
      const len = wallLen(r, side) - 200;
      const runs = [[['fridge', 700], ['counter', 400], ['stove', 600], ['counter', 400], ['kitchen_sink', 1200]], [['counter', 400], ['stove', 600], ['counter', 400], ['kitchen_sink', 1200]], [['stove', 600], ['counter', 400], ['kitchen_sink', 1200]], [['counter', 600], ['kitchen_sink', 1200]], [['kitchen_sink', 1200]]];
      const run = runs.find((k) => k.reduce((a, [, w]) => a + w, 0) <= len) || runs[runs.length - 1];
      let at = 100;
      for (const [cat, w] of run) { lines.push(`  furniture ${cat} against ${r.id}.${side} offset ${at + w / 2} size ${w}x600`); at += w; }
    } else if (r.tipo === 'servico') {
      const opp = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
      const ext = Object.keys(used[r.id] || {})[0];
      const side = freeWall(r, ext && opp[ext]);
      const len = wallLen(r, side);
      lines.push(`  furniture laundry_sink against ${r.id}.${side} offset ${r50(Math.max(450, len * 0.3))}`);
      if (len >= 1700) lines.push(`  furniture washer against ${r.id}.${side} offset ${r50(Math.max(1250, len * 0.7))}`);
    }
  }
  // áreas externas: jardins em volta da casa e caminho da entrada até a rua
  const out = [];
  if (bb.y0 > 0) out.push(['quintal', 'lawn', 0, 0, B.W, bb.y0, 'Quintal']);
  if (B.D - bb.y1 > 0) out.push(['jardim', 'lawn', 0, bb.y1, B.W, B.D - bb.y1, 'Jardim']);
  if (bb.x0 > 0) out.push(['lat_esq', 'lawn', 0, bb.y0, bb.x0, bb.y1 - bb.y0, '']);
  if (B.W - bb.x1 > 0) out.push(['lat_dir', 'lawn', bb.x1, bb.y0, B.W - bb.x1, bb.y1 - bb.y0, '']);
  if (B.D - bb.y1 > 0) out.push(['acesso', 'paving', ent.x + entAt - 600, bb.y1, 1200, B.D - bb.y1, 'Acesso']);
  lines.push('');
  for (const [id, kind, x, y, w, h, label] of out) if (w > 0 && h > 0) lines.push(`  outdoor id=${id} ${kind} at (${x},${y}) size ${w}x${h}${label ? ` label ${q(label)}` : ''}`);
  lines.push('}');
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------- avaliação

/**
 * Compila e avalia uma alternativa. deps: { compile(src) → result, Arch, profile }.
 * Devolve { ok, src, result, program[], taste, urb, avisos[], score }.
 */
export async function evaluate(L, o, deps, title) {
  const { compile, Arch } = deps;
  const src = toArch(L, o, title);
  const r = await compile(src);
  if (!r || !r.ok) return { ok: false, src, errors: ((r && r.diagnostics) || []).filter((d) => d.severity === 'error').map((d) => d.message) };
  const m = r.model;
  const rooms = new Map((m.rooms || []).map((x) => [x.id, x]));
  const program = L.rooms.map((it) => {
    const x = rooms.get(it.id) || {};
    const net = Number.isFinite(x.net_area_m2) ? x.net_area_m2 : x.area_m2;
    const lado = Math.min(it.w, it.h) / 1000 - M / 1000;
    return { id: it.id, label: it.label, area: it.area, net, lado: it.lado, ladoReal: lado, ok: !(net < it.area - 1e-9) && !(lado < it.lado - 1e-9) };
  });
  let taste = null;
  try { taste = Arch.taste(src, { world: r.world }); } catch { /* sem nota */ }
  const urb = siteMetrics(r, deps.profile ? { profile: deps.profile } : {});
  const urbRows = deps.profile ? checkProfile(urb, deps.profile) : [];
  const lotA = urb.lot && urb.lot.area;
  const idx = lotA ? { to: (urb.projection / lotA) * 100, ca: urb.computableArea / lotA, tp: (urb.permeable / lotA) * 100 } : { to: null, ca: null, tp: null };
  const urbFail = urbRows.filter((x) => x.status === 'falha');
  const avisos = [];
  const el = electrical(r, {});
  const semPorta = el.levels.flatMap((Lv) => Lv.rooms).filter((x) => x.notes.some((n) => /porta não identificada/.test(n)));
  if (semPorta.length) avisos.push(`sem porta identificada: ${semPorta.map((x) => x.label).join(', ')}`);
  const hx = hydraulic(r, {});
  const seco = hx.levels.flatMap((Lv) => Lv.rooms).filter((x) => !x.fixtures.length);
  if (seco.length) avisos.push(`ambiente molhado sem aparelhos: ${seco.map((x) => x.label).join(', ')}`);
  const px = pillars(r, { vao: 5000 });
  const emVao = px.levels.flatMap((Lv) => Lv.pillars).filter((p) => p.vao);
  if (emVao.length) avisos.push(`${emVao.length} pilar(es) em vão de porta/janela no pré-lançamento`);
  const progFail = program.filter((p) => !p.ok);
  const tasteScore = taste && Number.isFinite(taste.uncapped) ? taste.uncapped : taste && Number.isFinite(taste.score) ? taste.score : 0;
  const validity = (taste && taste.validity && taste.validity.codes) || [];
  return {
    ok: true, src, result: r, name: L.name, program, progFail, taste, tasteScore, validity, urb, idx, urbRows, urbFail, avisos,
    uhc: hx.totals.uhc, va: el.totals.total, pilares: px.totals.pilares,
    atende: !progFail.length && !urbFail.length,
  };
}

/**
 * Ordenação: atende ao programa e ao perfil; menos avisos de validade do compilador; maior nota de
 * qualidade (`taste`, sem o teto imposto pelos avisos); menos avisos dos módulos; menor área construída.
 */
export function rank(evals) {
  const area = (e) => (e.urb && Number.isFinite(e.urb.builtArea) ? e.urb.builtArea : Infinity);
  return evals.filter((e) => e.ok).sort((a, b) => (b.atende - a.atende) || (a.validity.length - b.validity.length) || (b.tasteScore - a.tasteScore) || (a.avisos.length - b.avisos.length) || (area(a) - area(b)));
}

/** Uma alternativa por conjunto de medidas: espelhamentos e alinhamentos no lote ficam só com a melhor. */
export function distinct(ranked) {
  const seen = new Set();
  return ranked.filter((e) => {
    const sig = e.program.map((p) => `${p.id}:${p.net}`).sort().join(';');
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  });
}

/** Completa o mobiliário com o `finish furnish` oficial (cômodos vazios); devolve o código final. */
export async function furnish(src, { compile, Arch }) {
  try {
    const r = await compile(src);
    if (!r || !r.ok) return src;
    const f = Arch.finish(src, { only: 'furnish', world: r.world });
    if (!f || !f.source || f.source === src) return src;
    const r2 = await compile(f.source);
    return r2 && r2.ok ? f.source : src;
  } catch { return src; }
}
