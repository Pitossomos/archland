// Quantitativos de obra a partir do modelo oficial do compilador, por pavimento.
// Fontes: `describe` (cômodos, portas, janelas, vãos, `quantities`, `heights`) e as paredes da
// cena oficial (categoria, espessura, material, status, comprimento e vãos: `pages[].walls`).
// Puro (sem DOM): roda no navegador e nos testes. Cada linha leva a memória de cálculo.

/** Usos de cômodo com revestimento cerâmico de parede e sem rodapé (banhos, cozinhas e serviço). */
export const WET_USES = ['bath', 'wc', 'kitchen', 'utility', 'laundry'];

export const ETAPAS = [
  ['demolicoes', 'Demolições'],
  ['paredes', 'Paredes e vedações'],
  ['revestimentos', 'Revestimentos de parede'],
  ['pisos', 'Pisos, rodapés e soleiras'],
  ['tetos', 'Tetos'],
  ['pintura', 'Pintura'],
  ['esquadrias', 'Esquadrias e peitoris'],
];

/**
 * Parâmetros que a planta pode não declarar. Vazios por padrão: o módulo não supõe valores;
 * quando a planta não traz o dado e o campo está vazio, a linha fica pendente.
 */
export const PARAMS = [
  { id: 'obra', label: 'Obra', options: [['auto', 'detectar (reforma se houver status new/demolish)'], ['nova', 'nova: todas as paredes'], ['reforma', 'reforma: só paredes new']] },
  { id: 'peDireito', label: 'Pé-direito (mm)', hint: 'quando a planta não declara height' },
  { id: 'alturaPorta', label: 'Altura das portas (mm)', hint: 'quando a porta não tem head' },
  { id: 'peitoril', label: 'Peitoril das janelas (mm)', hint: 'quando a janela não tem sill' },
  { id: 'alturaJanela', label: 'Altura das janelas (mm)', hint: 'vão livre, quando a janela não tem head' },
  { id: 'alturaCeramica', label: 'Cerâmica de parede (banhos, cozinhas, serviço) até (mm)', hint: 'vazio: parede inteira' },
  { id: 'descontoMin', label: 'Descontar só vãos maiores que (m²)', hint: 'vazio: desconta todos' },
];

/** Ordem das linhas dentro de cada etapa (prefixo da chave). */
const RANK = ['dem', 'alv', 'chap-int', 'chap-ext', 'embo-cer', 'cer-parede', 'massa-int', 'reboco-ext', 'contrapiso', 'piso-seco', 'piso-molhado', 'rodape', 'soleira', 'teto', 'pint-int', 'pint-ext', 'pint-teto', 'porta', 'janela', 'peitoril'];

const KIND_PT = {
  hinged: 'de abrir', double: 'de abrir, 2 folhas', sliding: 'de correr', pocket: 'de correr embutida',
  barn: 'de correr aparente', bifold: 'camarão (articulada)', glazed_sliding: 'de correr, de vidro', garage: 'de garagem',
};
const CAT_PT = { exterior: 'externa', partition: 'interna', garden: 'muro (garden)' };
const MAT_BASE = {
  '': 'Alvenaria', poche: 'Alvenaria', none: 'Alvenaria', brick: 'Alvenaria de tijolos',
  concrete: 'Parede de concreto', insulation: 'Vedação com isolamento (insulation)', tile: 'Vedação revestida (tile)',
};

const num = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
const r2 = (x) => Math.round(x * 100) / 100;
/** Número em pt-BR com casas fixas (memória de cálculo). */
export function fmtN(x, d = 2) {
  if (x == null || !Number.isFinite(x)) return '—';
  return x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
}
const m = (mm) => fmtN(mm / 1000);
const catPt = (c) => CAT_PT[c] || `«${c}»`;

/** Distância de um ponto ao contorno de um polígono (mm). */
function distToPolygon(poly, p) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

/** Pavimentos do resultado, cada um com o describe e as paredes da página correspondente. */
export function storeysOf(result) {
  const model = result && result.model;
  if (!model) return [];
  const levels = Array.isArray(model.levels) && model.levels.length ? model.levels : [model];
  const pages = result.pages || [];
  return levels.map((L, i) => {
    const page = pages.find((p) => p.level != null && p.level === L.level) || pages[i] || null;
    const name = levels.length > 1 ? L.name || `Pavimento ${L.level ?? i}` : '';
    return { L, walls: (page && page.walls) || [], name };
  });
}

/** Obra de reforma: escolhida, ou detectada por paredes com status new/demolish. */
export function isReforma(result, obra = 'auto') {
  if (obra === 'nova') return false;
  if (obra === 'reforma') return true;
  return storeysOf(result).some((s) => s.walls.some((w) => w.status === 'new' || w.status === 'demolish'));
}

/**
 * Levantamento completo. `params` segue PARAMS (valores em texto ou número; vazio = não informado).
 * @returns {{lines: object[], warnings: string[], missing: string[], reforma: boolean, info: object[]}}
 */
export function takeoff(result, params = {}) {
  const p = {
    obra: params.obra || 'auto',
    peDireito: num(params.peDireito),
    alturaPorta: num(params.alturaPorta),
    peitoril: num(params.peitoril),
    alturaJanela: num(params.alturaJanela),
    alturaCeramica: num(params.alturaCeramica),
    descontoMin: num(params.descontoMin) || 0,
  };
  const reforma = isReforma(result, p.obra);
  const lines = new Map();
  const warnings = [];
  const missing = new Set();
  const info = [];
  const existentes = [];
  const mixed = [];
  const order = new Map(ETAPAS.map(([id], i) => [id, i]));
  const rank = (key) => { const k = key.split('|')[0]; const i = RANK.indexOf(k); return i < 0 ? RANK.length : i; };

  /** Soma `value` à linha `key` (cria na primeira vez); valor null deixa a linha pendente. */
  const add = (key, meta, value, memo, alt = {}) => {
    let l = lines.get(key);
    if (!l) {
      l = { key, etapa: meta.etapa, desc: meta.desc, unit: meta.unit, qty: 0, alt: {}, memo: [], pending: new Set(), seq: lines.size };
      lines.set(key, l);
    }
    if (value == null) {
      for (const r of memo.pending || []) l.pending.add(r);
    } else l.qty += value;
    for (const [u, v] of Object.entries(alt)) l.alt[u] = v == null || l.alt[u] === null ? null : (l.alt[u] || 0) + v;
    l.memo.push({ onde: memo.onde || '', conta: memo.conta || '', valor: value });
  };
  /** Área (m²) que se desconta de um vão, pelo critério escolhido. */
  const deduct = (area) => (area == null ? null : p.descontoMin > 0 && area <= p.descontoMin ? 0 : area);

  for (const { L, walls, name } of storeysOf(result)) {
    const where = (s) => [name, s].filter(Boolean).join(' · ');
    const H = num(L.heights && L.heights.storey_height) ?? p.peDireito;
    if (H == null) missing.add('peDireito');
    const hw = L.heights && Array.isArray(L.heights.walls) && L.heights.walls.length === walls.length ? L.heights.walls : null;
    const rooms = L.rooms || [];
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const labelOf = (id) => (id === 'exterior' ? 'exterior' : (roomById.get(id) && roomById.get(id).label) || id);
    const qRooms = new Map(((L.quantities && L.quantities.rooms) || []).map((r) => [r.id, r]));

    // vãos do describe, com altura livre (head − sill)
    const items = [];
    for (const d of L.doors || []) {
      const head = num(d.head) ?? p.alturaPorta;
      if (head == null) missing.add('alturaPorta');
      items.push({ type: 'door', id: d.id, width: d.width, between: d.between || [], rooms: (d.between || []).filter((x) => x !== 'exterior'), exterior: (d.between || []).includes('exterior'), at: d.centreline_at || null, sill: 0, head, kind: d.kind || 'hinged' });
    }
    for (const w of L.windows || []) {
      const sill = num(w.sill) ?? p.peitoril;
      let head = num(w.head);
      if (head == null && sill != null && p.alturaJanela != null) head = sill + p.alturaJanela;
      if (num(w.sill) == null && p.peitoril == null) missing.add('peitoril');
      if (num(w.head) == null && p.alturaJanela == null) missing.add('alturaJanela');
      items.push({ type: 'window', id: w.id, width: w.width, between: [w.room], rooms: w.room ? [w.room] : [], exterior: !!w.facing || !w.room, sill, head });
    }
    for (const o of L.openings || []) {
      items.push({ type: 'open', id: o.id, width: o.width, between: o.between || [], rooms: (o.between || []).filter((x) => x !== 'exterior'), exterior: (o.between || []).includes('exterior'), sill: 0, head: num(o.head) ?? H });
    }
    for (const it of items) it.area = it.head != null && it.sill != null ? (it.width * (it.head - it.sill)) / 1e6 : null;
    const itemText = (it) => `${it.type === 'door' ? 'porta' : it.type === 'window' ? 'janela' : 'vão'} ${it.id} ${m(it.width)} × ${it.area == null ? '?' : m(it.head - it.sill)}`;

    // paredes: casa cada vão da cena com um item do describe (largura, depois posição)
    const used = new Set();
    const onRoom = (id, pt, tol) => { const r = roomById.get(id); return !!(r && r.floor_polygon && r.floor_polygon.length > 2 && distToPolygon(r.floor_polygon, pt) <= tol); };
    const matchOpening = (o, w) => {
      let best = null, score = -1;
      const pt = o.x == null ? null : { x: o.x, y: o.y };
      const tol = (w.thickness || 0) / 2 + 50;
      for (const it of items) {
        if (used.has(it) || Math.abs(it.width - o.width) > 1) continue;
        let s = 1;
        if (pt && it.at && Math.hypot(it.at.x - pt.x, it.at.y - pt.y) < 50) s = 4;
        else if (pt && it.rooms.length && it.rooms.every((r) => onRoom(r, pt, tol))) s = 3;
        else if (pt && it.rooms.some((r) => onRoom(r, pt, tol))) s = 2;
        if (s > score) { best = it; score = s; }
      }
      if (best) used.add(best);
      return best;
    };

    walls.forEach((w, i) => {
      const h = hw ? num(hw[i].height) ?? H : H;
      const id = hw ? hw[i].id : '';
      const cls = w.status === 'demolish' ? 'demolir' : reforma && w.status !== 'new' ? 'existente' : 'construir';
      const ops = (w.openings || []).map((o) => ({ o, it: matchOpening(o, w) }));
      for (const { o, it } of ops) if (!it) warnings.push(`${where(id ? `parede ${id}` : `parede ${catPt(w.category)}`)}: vão de ${m(o.width)} m sem porta, janela ou vão correspondente no describe (não descontado).`);
      const t = w.thickness;
      const mat = w.material === 'poche' ? '' : w.material || '';
      const base = MAT_BASE[mat] || `Vedação (${mat})`;
      const descr = `${catPt(w.category)}, e = ${t ?? '?'} mm`;
      const P = w.points || [];
      const label = id || `parede ${catPt(w.category)}${P.length ? ` (${Math.round(P[0].x)}, ${Math.round(P[0].y)})–(${Math.round(P[P.length - 1].x)}, ${Math.round(P[P.length - 1].y)})` : ''}`;
      if (cls === 'existente') { existentes.push({ onde: where(label), conta: `${m(w.length)} m (${descr})` }); return; }
      const known = ops.filter((x) => x.it);
      const unknownH = known.some((x) => x.it.area == null);
      const opArea = known.reduce((a, x) => a + (deduct(x.it.area) || 0), 0);
      const gross = h == null ? null : (w.length * h) / 1e6;
      const value = gross == null || unknownH ? null : gross - opArea;
      const pending = [];
      if (h == null) pending.push('peDireito');
      if (unknownH) pending.push('alturas dos vãos');
      const desconto = known.length ? ` − ${unknownH ? '?' : fmtN(opArea)} m² (${known.map((x) => x.it.id).join(', ')})` : '';
      const conta = `${m(w.length)} m × ${h == null ? '?' : m(h)} m${desconto}`;
      if (cls === 'demolir') {
        add(`dem|${w.category}|${t}|${mat}`, { etapa: 'demolicoes', desc: `Demolição de ${base.toLowerCase()} — ${descr}`, unit: 'm²' }, value, { onde: where(label), conta, pending }, { 'm³': value == null || t == null ? null : (value * t) / 1000 });
      } else {
        add(`alv|${w.category}|${t}|${mat}`, { etapa: 'paredes', desc: `${base} — ${descr}`, unit: 'm²' }, value, { onde: where(label), conta, pending }, { 'm³': value == null || t == null ? null : (value * t) / 1000 });
      }
    });

    // trechos retos das paredes a demolir: as faces dos cômodos ao longo deles deixam de existir
    const demSegs = [];
    for (const w of walls) {
      if (w.status !== 'demolish') continue;
      const P = w.points || [];
      const n = w.closed ? P.length : P.length - 1;
      for (let i = 0; i < n; i++) if (!(w.arcs || []).includes(i)) demSegs.push({ a: P[i], b: P[(i + 1) % P.length], tol: (w.thickness || 0) / 2 + 50 });
    }
    /** Comprimento do contorno (pelo eixo) do cômodo que corre sobre paredes a demolir. */
    const demolishedAlong = (poly) => {
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        if (!L) continue;
        const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
        for (const g of demSegs) {
          const off = (q) => Math.abs((q.x - a.x) * uy - (q.y - a.y) * ux);
          if (off(g.a) > g.tol || off(g.b) > g.tol) continue;
          const t1 = (g.a.x - a.x) * ux + (g.a.y - a.y) * uy, t2 = (g.b.x - a.x) * ux + (g.b.y - a.y) * uy;
          s += Math.max(0, Math.min(L, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)));
        }
      }
      return s;
    };

    // faces internas, pisos, tetos e rodapés por cômodo
    const tileTop = H == null ? null : p.alturaCeramica != null ? Math.min(p.alturaCeramica, H) : H;
    let intLen = 0;
    for (const r of rooms) {
      const q = qRooms.get(r.id) || {};
      let per = num(q.perimeter_net_mm);
      const area = num(q.area_net_m2) ?? num(r.net_area_m2);
      let perTxt = per == null ? '' : m(per);
      const poly = r.floor_polygon || [];
      if (per != null && demSegs.length && poly.length > 2) {
        const along = demolishedAlong(poly);
        const centre = poly.reduce((a, q, i) => a + Math.hypot(poly[(i + 1) % poly.length].x - q.x, poly[(i + 1) % poly.length].y - q.y), 0);
        if (along > 1 && centre > 0) {
          const cut = (per * along) / centre;
          perTxt = `(${m(per)} − ${m(cut)}) m`;
          per -= cut;
        }
      }
      const uses = r.uses || [];
      const wet = uses.length > 0 && uses.every((u) => WET_USES.includes(u));
      if (!wet && uses.some((u) => WET_USES.includes(u))) mixed.push({ onde: where(r.label || r.id), conta: `usos ${uses.join(' + ')}: tratado como ambiente seco (pintura e rodapé)` });
      const lbl = where(r.label || r.id);
      const mine = items.filter((it) => it.rooms.includes(r.id));
      if (per != null) intLen += per;
      if (area != null) {
        const conta = `área útil ${fmtN(area)} m²`;
        add('contrapiso', { etapa: 'pisos', desc: 'Contrapiso / regularização de base', unit: 'm²' }, area, { onde: lbl, conta });
        add(wet ? 'piso-molhado' : 'piso-seco', { etapa: 'pisos', desc: wet ? 'Revestimento de piso — banhos, cozinhas e serviço' : 'Revestimento de piso — demais ambientes', unit: 'm²' }, area, { onde: lbl, conta });
        add('teto', { etapa: 'tetos', desc: 'Forro ou revestimento de teto', unit: 'm²' }, area, { onde: lbl, conta });
        add('pint-teto', { etapa: 'pintura', desc: 'Pintura de teto', unit: 'm²' }, area, { onde: lbl, conta });
      }
      if (per == null) continue;
      const ded = mine.reduce((a, it) => a + (deduct(it.area) || 0), 0);
      const unknown = mine.some((it) => it.area == null);
      const dedTxt = mine.length ? ` − ${unknown ? '?' : fmtN(ded)} m² (${mine.map((it) => it.id).join(', ')})` : '';
      const pending = [...(H == null ? ['peDireito'] : []), ...(unknown ? ['alturas dos vãos'] : [])];
      const aInt = H == null || unknown ? null : (per * H) / 1e6 - ded;
      const conta = `${perTxt}${perTxt.endsWith(') m') ? '' : ' m'} × ${H == null ? '?' : m(H)} m${dedTxt}`;
      add('chap-int', { etapa: 'revestimentos', desc: 'Chapisco — paredes internas', unit: 'm²' }, aInt, { onde: lbl, conta, pending });
      let paint = aInt;
      if (wet) {
        // parte de cada vão abaixo do topo da cerâmica
        const overlap = (it) => (it.area == null || tileTop == null ? null : deduct(it.area) === 0 ? 0 : (it.width * Math.max(0, Math.min(it.head, tileTop) - it.sill)) / 1e6);
        const tileDed = mine.reduce((a, it) => a + (overlap(it) || 0), 0);
        const tile = aInt == null ? null : (per * tileTop) / 1e6 - tileDed;
        const tconta = `${perTxt}${perTxt.endsWith(') m') ? '' : ' m'} × ${tileTop == null ? '?' : m(tileTop)} m${mine.length ? ` − ${fmtN(tileDed)} m² (vãos até ${tileTop == null ? '?' : m(tileTop)} m)` : ''}`;
        add('embo-cer', { etapa: 'revestimentos', desc: 'Emboço — paredes com revestimento cerâmico', unit: 'm²' }, tile, { onde: lbl, conta: tconta, pending });
        add('cer-parede', { etapa: 'revestimentos', desc: 'Revestimento cerâmico de parede — banhos, cozinhas e serviço', unit: 'm²' }, tile, { onde: lbl, conta: tconta, pending });
        paint = aInt == null ? null : aInt - tile;
        if (paint != null && paint > 1e-9) {
          add('massa-int', { etapa: 'revestimentos', desc: 'Massa única / reboco — paredes internas pintadas', unit: 'm²' }, paint, { onde: lbl, conta: `${fmtN(aInt)} m² − ${fmtN(tile)} m² (cerâmica)` });
          add('pint-int', { etapa: 'pintura', desc: 'Pintura — paredes internas', unit: 'm²' }, paint, { onde: lbl, conta: `${fmtN(aInt)} m² − ${fmtN(tile)} m² (cerâmica)` });
        }
      } else {
        add('massa-int', { etapa: 'revestimentos', desc: 'Massa única / reboco — paredes internas pintadas', unit: 'm²' }, aInt, { onde: lbl, conta, pending });
        add('pint-int', { etapa: 'pintura', desc: 'Pintura — paredes internas', unit: 'm²' }, aInt, { onde: lbl, conta, pending });
        const gaps = mine.filter((it) => it.type !== 'window');
        const gapW = gaps.reduce((a, it) => a + it.width, 0);
        add('rodape', { etapa: 'pisos', desc: 'Rodapé', unit: 'm' }, (per - gapW) / 1000, { onde: lbl, conta: `${perTxt}${perTxt.endsWith(') m') ? '' : ' m'}${gaps.length ? ` − ${m(gapW)} m (${gaps.map((it) => it.id).join(', ')})` : ''}` });
      }
    }

    // faces externas: todas as faces das paredes menos as internas dos cômodos
    const qWalls = (L.quantities && L.quantities.walls) || [];
    if (qWalls.length) {
      const faceLen = qWalls.reduce((a, w) => a + (num(w.length_face_mm) || 0), 0);
      const faceArea = qWalls.every((w) => num(w.face_area_before_openings_m2) != null) ? qWalls.reduce((a, w) => a + num(w.face_area_before_openings_m2), 0) : null;
      const outLen = faceLen - intLen;
      const ext = items.filter((it) => it.exterior);
      const unknown = ext.some((it) => it.area == null);
      const ded = ext.reduce((a, it) => a + (deduct(it.area) || 0), 0);
      let gross = null, conta = '';
      if (faceArea != null && H != null) {
        gross = faceArea - (intLen * H) / 1e6;
        conta = `${fmtN(faceArea)} m² (faces de todas as paredes) − ${m(intLen)} m × ${m(H)} m (faces internas)`;
      } else if (H != null) {
        gross = (outLen * H) / 1e6;
        conta = `${m(outLen)} m × ${m(H)} m`;
      } else conta = `${m(outLen)} m × ? m`;
      if (ext.length) conta += ` − ${unknown ? '?' : fmtN(ded)} m² (${ext.map((it) => it.id).join(', ')})`;
      const value = gross == null || unknown ? null : gross - ded;
      const pending = [...(H == null ? ['peDireito'] : []), ...(unknown ? ['alturas dos vãos'] : [])];
      if (outLen > 1) {
        const lbl = where('faces externas');
        add('chap-ext', { etapa: 'revestimentos', desc: 'Chapisco — faces externas', unit: 'm²' }, value, { onde: lbl, conta, pending });
        add('reboco-ext', { etapa: 'revestimentos', desc: 'Emboço / reboco — faces externas', unit: 'm²' }, value, { onde: lbl, conta, pending });
        add('pint-ext', { etapa: 'pintura', desc: 'Pintura — faces externas', unit: 'm²' }, value, { onde: lbl, conta, pending });
      }
    }

    // esquadrias (portas, depois janelas), soleiras e peitoris
    const between = (it) => it.between.map(labelOf).join(' / ');
    for (const it of items.filter((x) => x.type === 'door')) {
      add(`porta|${it.kind}|${it.width}|${it.head ?? ''}`, { etapa: 'esquadrias', desc: `Porta ${KIND_PT[it.kind] || it.kind} — ${it.width} × ${it.head ?? '?'} mm`, unit: 'un' }, 1, { onde: where(`${it.id} (${between(it)})`), conta: `1 un · ${m(it.width)} × ${it.head == null ? '?' : m(it.head)} m` }, { 'm²': it.area });
    }
    for (const it of items.filter((x) => x.type === 'window')) {
      const hgt = it.area == null ? null : it.head - it.sill;
      add(`janela|${it.width}|${hgt ?? ''}|${it.sill ?? ''}`, { etapa: 'esquadrias', desc: `Janela — ${it.width} × ${hgt ?? '?'} mm, peitoril ${it.sill ?? '?'} mm`, unit: 'un' }, 1, { onde: where(`${it.id} (${between(it)})`), conta: `1 un · ${m(it.width)} × ${hgt == null ? '?' : m(hgt)} m` }, { 'm²': it.area });
    }
    for (const it of items.filter((x) => x.type === 'door')) {
      add('soleira', { etapa: 'pisos', desc: 'Soleira', unit: 'm' }, it.width / 1000, { onde: where(`${it.id} (${between(it)})`), conta: `largura ${m(it.width)} m` });
    }
    for (const it of items.filter((x) => x.type === 'window')) {
      add('peitoril', { etapa: 'esquadrias', desc: 'Peitoril', unit: 'm' }, it.width / 1000, { onde: where(`${it.id} (${between(it)})`), conta: `largura ${m(it.width)} m` });
    }
  }

  if (mixed.length) info.push({ titulo: 'Ambientes de uso misto', memo: mixed });
  if (existentes.length) info.push({ titulo: 'Paredes existentes (reforma: não entram como alvenaria)', memo: existentes });
  const out = [...lines.values()].sort((a, b) => order.get(a.etapa) - order.get(b.etapa) || rank(a.key) - rank(b.key) || a.seq - b.seq);
  for (const l of out) {
    l.pending = [...l.pending];
    if (l.pending.length) l.qty = null;
    else l.qty = r2(l.qty);
    for (const u of Object.keys(l.alt)) if (l.alt[u] != null) l.alt[u] = r2(l.alt[u]);
    delete l.seq;
  }
  return { lines: out, warnings, missing: [...missing], reforma, info };
}

/** Quantidade da linha na unidade pedida (normalizada), ou null se a linha não a tem. */
export function qtyIn(line, unitNorm) {
  if (!unitNorm || normUnit(line.unit) === unitNorm) return line.qty;
  for (const [u, v] of Object.entries(line.alt || {})) if (normUnit(u) === unitNorm) return v;
  return undefined;
}

/** Unidade normalizada: 'M2', 'm²', 'm2 ' → 'm2'; 'UN', 'UND', 'Unid.' → 'un'. */
export function normUnit(u) {
  const s = String(u ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s.]/g, '').replace('²', '2').replace('³', '3');
  if (/^(un|und|unid|unidade|u|pc|peca)$/.test(s)) return 'un';
  if (/^m2$/.test(s)) return 'm2';
  if (/^m3$/.test(s)) return 'm3';
  if (/^(m|ml)$/.test(s)) return 'm';
  return s;
}

/** Memória de cálculo em linhas de planilha (cabeçalho incluído). */
export function memoryRows(t) {
  const etapa = new Map(ETAPAS);
  const rows = [['Etapa', 'Serviço', 'Und', 'Local', 'Cálculo', 'Valor', 'Quantidade']];
  for (const l of t.lines) {
    l.memo.forEach((x, i) => rows.push([etapa.get(l.etapa), l.desc, l.unit, x.onde, x.conta, x.valor == null ? '' : r2(x.valor), i === l.memo.length - 1 ? (l.qty ?? '') : '']));
  }
  for (const b of t.info) for (const x of b.memo) rows.push(['', b.titulo, '', x.onde, x.conta, '', '']);
  return rows;
}
