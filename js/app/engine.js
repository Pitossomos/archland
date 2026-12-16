// Ponte entre a aplicação e o compilador oficial ArchLang (vendor/archlang).
// Funciona no navegador e no Node (testes): o acesso a arquivos é injetado.
import * as Arch from '../../vendor/archlang/index.js';

export { Arch };

/** Versão do compilador incluído (vendor/archlang/VERSION.json). */
export const COMPILER = { name: '@chanmeng666/archlang', version: null };

// ---------------------------------------------------------------- caminhos e imports

/** Junta e normaliza caminhos POSIX relativos ("lib/../a.arch" → "a.arch"). */
export function joinPath(dir, rel) {
  const parts = (dir ? dir + '/' : '').concat(rel).split('/');
  const out = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..' && out.length && out[out.length - 1] !== '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** Caminhos citados em `import "…"` (ignora linhas comentadas). */
export function importSpecs(src) {
  const out = [];
  for (const m of src.matchAll(/^[ \t]*import[ \t]+"([^"\n]+)"/gm)) out.push(m[1]);
  return out;
}

/**
 * Lê recursivamente os módulos importados e devolve o "World" que o compilador consulta.
 * As chaves seguem a canonicalização do compilador: cada import é relativo ao arquivo
 * que o escreve, e o arquivo principal está na raiz.
 * @param {string} src código do arquivo principal
 * @param {(path: string) => Promise<string|null>} fetchModule lê um módulo pelo caminho canônico
 */
export async function buildWorld(src, fetchModule) {
  const files = {};
  const parents = {}; // módulo → quem o importou primeiro ('' = arquivo principal)
  const queue = importSpecs(src).map((s) => [joinPath('', s), '']);
  const seen = new Set();
  while (queue.length) {
    const [p, from] = queue.shift();
    if (seen.has(p)) continue;
    seen.add(p);
    parents[p] = from;
    if (p.startsWith('../') || !p.endsWith('.arch')) continue; // fora da raiz: o compilador acusa
    let text = null;
    try { text = await fetchModule(p); } catch (e) { text = null; }
    if (text == null) continue;
    files[p] = text;
    for (const s of importSpecs(text)) queue.push([joinPath(dirOf(p), s), p]);
  }
  return { files, parents, world: Arch.makeVirtualWorld(files) };
}

/** Sobe pela cadeia de imports até o módulo importado diretamente pelo arquivo principal. */
export function topModule(file, parents) {
  let f = file;
  for (let i = 0; i < 64 && parents[f]; i++) f = parents[f];
  return f;
}

// ---------------------------------------------------------------- posições no código

/** Índice de linhas de um texto: offset (índice JS) → {line, col}, ambos a partir de 1. */
export function lineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  return (offset) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return { line: lo + 1, col: offset - starts[lo] + 1 };
  };
}

/** Percorre o corpo do AST (níveis, zonas, laços, condicionais, componentes). */
function walk(nodes, fn) {
  for (const n of nodes || []) {
    if (!n || typeof n !== 'object') continue;
    fn(n);
    for (const k of ['body', 'then', 'else', 'children', 'rooms']) if (Array.isArray(n[k])) walk(n[k], fn);
  }
}

/**
 * Linha do `place` para elementos que vêm de outro arquivo (componente importado):
 * o desenho traz posições do módulo, então o clique leva à linha do `place` no arquivo
 * principal. O id é resolvido segmento a segmento (`w.b.r`: instância `w` de um componente
 * local que posiciona `b`, importado), pois os aliases dentro de componentes são relativos.
 * Devolve 0 quando o elemento é do próprio arquivo (vale a posição de data-span).
 * @returns {(id: string) => number}
 */
export function instanceResolver(ast) {
  if (!ast) return () => 0;
  const imported = new Set();
  for (const imp of ast.imports || []) {
    if (imp.wholeAs) imported.add(imp.wholeAs);
    for (const it of imp.items || []) imported.add(it.alias || it.name);
  }
  const placesOf = (body) => {
    const m = new Map();
    walk(body, (n) => { if (n.kind === 'place' && n.alias && !m.has(n.alias)) m.set(n.alias, n); });
    return m;
  };
  const comps = ast.components instanceof Map ? ast.components : new Map(Object.entries(ast.components || {}));
  const compPlaces = new Map([...comps].map(([name, c]) => [name, placesOf(c && c.body)]));
  // componentes chamados como macro (sem `place`) não criam prefixo: seus `place` internos
  // aparecem em qualquer nível do id
  const inline = new Map();
  for (const m of compPlaces.values()) for (const [a, n] of m) if (!inline.has(a)) inline.set(a, n);
  const top = placesOf(ast.body);
  return (id) => {
    const segs = String(id || '').split('.');
    let scope = top;
    for (let i = 0; i < segs.length - 1; i++) { // o último segmento é o próprio elemento
      const n = scope.get(segs[i]) || inline.get(segs[i]);
      if (!n) return 0;
      if (imported.has(n.name)) return n.line;
      scope = compPlaces.get(n.name);
      if (!scope) return 0;
    }
    return 0;
  };
}

/**
 * Linha do código de um elemento pelo id (`data-arch-id`), lida das anotações do SVG da página.
 * Independe do que está na tela (vista 3D, desenho mantido com erros). Índice montado na 1ª consulta.
 */
function lineOfIdIn(svg, at, instanceLine) {
  let index = null;
  return (id) => {
    if (!id) return 0;
    if (!index) {
      index = new Map();
      for (const m of String(svg).matchAll(/<[^>]*\bdata-span="(\d+):\d+"[^>]*>/g)) {
        const idm = m[0].match(/\bdata-arch-id="([^"]*)"/);
        if (!idm || index.has(idm[1])) continue;
        index.set(idm[1], instanceLine(idm[1]) || at(+m[1]).line);
      }
    }
    return index.get(id) || 0;
  };
}

// ---------------------------------------------------------------- compilação

/** Vistas axonométricas do compilador oficial (ilustrativas). */
export const VIEWS = ['iso', 'axon'];

/** Temas de desenho do compilador (THEMES): por cima do tema do próprio arquivo. */
export const THEME_NAMES = Object.keys(Arch.THEMES || {});

/**
 * Compila um arquivo com o compilador oficial e reúne o que a interface usa.
 * @param {string} src
 * @param {{
 *   fetchModule?: (p: string) => Promise<string|null>,
 *   view?: 'plan'|'iso'|'axon',     // vista extra (axonométrica), além da planta
 *   overlays?: Array<'circulation'>, // sobreposições desenhadas sobre a planta
 *   theme?: string,                  // tema do compilador (THEMES) por cima do do arquivo; '' = o do arquivo
 * }} [opts]
 */
export async function compilePlan(src, { fetchModule = async () => null, ...opts } = {}) {
  const t0 = (globalThis.performance || Date).now();
  const { files, parents } = await buildWorld(src, fetchModule);
  const r = hydrate(compileCore(src, files, parents, opts), { files, parents });
  r.ms = (globalThis.performance || Date).now() - t0;
  return r;
}

/**
 * Parte da compilação que só produz dados (clonáveis): roda no Web Worker ou aqui mesmo.
 * `files`/`parents` vêm de `buildWorld` (lido no thread principal, que tem o armazenamento local).
 */
export function compileCore(src, files, parents, { view = 'plan', overlays = [], theme = '' } = {}) {
  const t0 = (globalThis.performance || Date).now();
  const world = Arch.makeVirtualWorld(files);
  const themeOpt = theme && Arch.THEMES && Arch.THEMES[theme] ? { theme: Arch.THEMES[theme] } : {};
  // onError: 'svg' devolve um cartão de erro desenhado quando a planta não compila
  const res = Arch.compile(src, { annotate: true, world, onError: 'svg', ...themeOpt });
  const ok = res.errors.length === 0;
  let model = null;
  let describeError = '';
  if (ok) {
    try {
      model = Arch.describe(src, { world, facts: ['quantities'] });
    } catch (e) {
      console.error(e);
      describeError = String((e && e.message) || e);
    }
  }
  const at = lineIndex(src);
  // chave canônica ("./lib/a.arch" → "lib/a.arch"), como o compilador informa em `file`
  const importLine = new Map((res.ast?.imports || []).map((i) => [joinPath('', i.spec), i.line]));

  const diagnostics = res.diagnostics.map((d) => {
    let j;
    try { j = Arch.diagnosticToJson(src, d); } catch (e) { j = { ...d }; }
    const out = {
      severity: d.severity,
      code: d.code || '',
      message: d.message,
      hints: d.hints || [],
      fix: j.fix || '',
      level: d.level,
      file: j.file || null,
      line: j.line || 1,
      col: j.col || 1,
      // trecho no arquivo principal (offsets), para sublinhar no editor
      span: !j.file && d.span && typeof d.span.start === 'number' ? { start: d.span.start, end: d.span.end } : null,
      // correções do compilador (posições no arquivo principal; as de módulos ficam de fora)
      fixes: !j.file && Array.isArray(d.fixes)
        ? d.fixes.filter((f) => f && Array.isArray(f.edits) && f.edits.length).map((f) => ({ title: f.title, applicability: f.applicability || '', edits: f.edits }))
        : [],
    };
    if (out.file) {
      // diagnóstico dentro de um módulo importado: aponta para a linha do import
      out.fileLine = out.line;
      out.line = importLine.get(topModule(out.file, parents)) || 1;
      out.col = 1;
    } else if (d.span) {
      const end = at(d.span.end);
      out.endLine = end.line;
    }
    return out;
  });

  const levels = model && Array.isArray(model.levels) ? model.levels : null;
  // cada página leva a Scene oficial, usada pelas exportações (DXF, TXT); `svg` e `scene` ficam
  // sempre sem sobreposições, que são só de tela (`displaySvg`)
  const raw = !ok ? [] : res.pages ? res.pages : res.svg ? [{ level: null, name: '', svg: res.svg, scene: res.scene }] : [];
  let overlaid = null;
  if (ok && overlays.length) {
    try {
      const o = Arch.compile(src, { annotate: true, world, overlays, ...themeOpt });
      if (!o.errors.length) overlaid = o.pages ? o.pages.map((p) => p.svg) : [o.svg];
    } catch (e) {
      console.error(e);
    }
  }
  const pages = raw.map((p, i) => ({
    level: p.level ?? null,
    name: p.name || '',
    svg: p.svg,
    displaySvg: (overlaid && overlaid[i]) || p.svg,
    scene: p.scene,
    walls: wallsOf(p.scene),
    site: siteOf(p.scene),
    furniture: furnitureOf(p.scene),
  }));

  // vista axonométrica: um único desenho do edifício (pavimentos empilhados), sem posições no código
  let viewDrawing = null;
  if (ok && VIEWS.includes(view)) {
    try {
      const v = Arch.compile(src, { world, view, ...themeOpt });
      if (!v.errors.length && v.svg) viewDrawing = { name: view, svg: v.svg, scene: v.scene };
    } catch (e) {
      console.error(e);
    }
  }

  return {
    ok,
    errorSvg: ok ? '' : res.svg || '',
    title: res.ast?.name || model?.plan || '',
    pages,
    levels,
    model,
    describeError,
    ast: res.ast || null,
    diagnostics,
    view: viewDrawing,
    theme: themeOpt.theme ? theme : '',
    optsKey: `${view}|${overlays.join(',')}|${themeOpt.theme ? theme : ''}`, // opções de desenho com que foi compilado
    src,
    scenes: true, // false quando as cenas ficaram no worker (não são clonáveis: ver ensureScenes)
    coreMs: (globalThis.performance || Date).now() - t0,
  };
}

/** Comprimento pelo eixo de uma parede da cena oficial (trechos retos e arcos), em mm. */
export function wallLength(w) {
  const P = w.points || [];
  const n = w.closed ? P.length : P.length - 1;
  let L = 0;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    const arc = w.arcs && w.arcs[i];
    L += arc ? Math.abs(arc.sweep) * arc.r : Math.hypot(b.x - a.x, b.y - a.y);
  }
  return L;
}

/** Eixo da parede como polilinha: arcos discretizados a cada ~10°. */
export function wallPath(w) {
  const P = w.points || [];
  if (!P.length) return [];
  const n = w.closed ? P.length : P.length - 1;
  const out = [{ x: P[0].x, y: P[0].y }];
  for (let i = 0; i < n; i++) {
    const b = P[(i + 1) % P.length];
    const arc = w.arcs && w.arcs[i];
    if (arc && arc.center && Number.isFinite(arc.sweep) && Number.isFinite(arc.start)) {
      const k = Math.max(2, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 18)));
      for (let j = 1; j < k; j++) {
        const t = arc.start + (arc.sweep * j) / k;
        out.push({ x: arc.center.x + arc.r * Math.cos(t), y: arc.center.y + arc.r * Math.sin(t) });
      }
    }
    out.push({ x: b.x, y: b.y });
  }
  return out;
}

/**
 * Lote e implantação da cena oficial em dados simples: divisa do lote (camada C-PROP), contorno
 * das coberturas (A-ROOF) e polígonos das áreas externas (outdoor), por id.
 */
export function siteOf(scene) {
  const out = { lot: null, roofs: [], outdoor: [] };
  if (!scene || !Array.isArray(scene.nodes)) return out;
  const pts = (n) => (n.prim.pts || []).map((q) => ({ x: q.x, y: q.y }));
  for (const n of scene.nodes) {
    if (!n.prim || n.prim.t !== 'polygon') continue;
    if (n.layerName === 'C-PROP' && !out.lot) out.lot = pts(n);
    else if (n.layerName === 'A-ROOF' && n.elementId) { if (!out.roofs.some((r) => r.id === n.elementId)) out.roofs.push({ id: n.elementId, pts: pts(n) }); }
    else if (n.elementKind === 'outdoor' && n.elementPrimary && n.elementId && !out.outdoor.some((o) => o.id === n.elementId)) out.outdoor.push({ id: n.elementId, pts: pts(n) });
  }
  return out;
}

/** Caixa (bbox) de cada peça de mobiliário/aparelho da cena, por id: base para posicionar pontos de instalação. */
export function furnitureOf(scene) {
  if (!scene || !Array.isArray(scene.nodes)) return [];
  const by = new Map();
  const add = (id, x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    let b = by.get(id);
    if (!b) by.set(id, (b = { id, minX: x, minY: y, maxX: x, maxY: y }));
    b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x); b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y);
  };
  for (const n of scene.nodes) {
    if (n.elementKind !== 'furniture' || !n.elementId || !n.prim) continue;
    const q = n.prim, id = n.elementId;
    for (const p of q.pts || []) add(id, p.x, p.y);
    if (q.a) add(id, q.a.x, q.a.y);
    if (q.b) add(id, q.b.x, q.b.y);
    if (q.center && Number.isFinite(q.r)) { add(id, q.center.x - q.r, q.center.y - q.r); add(id, q.center.x + q.r, q.center.y + q.r); }
    for (const l of q.loops || []) { if (l.start) add(id, l.start.x, l.start.y); for (const e of l.edges || []) if (e.to) add(id, e.to.x, e.to.y); }
  }
  return [...by.values()].map((b) => ({ ...b, x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }));
}

/**
 * Paredes da cena oficial em dados simples (clonáveis, atravessam o worker): categoria, espessura,
 * material, status, comprimento e vãos (posição e largura), na ordem da cena (a mesma de
 * `describe.heights.walls`).
 */
export function wallsOf(scene) {
  if (!scene || !Array.isArray(scene.walls)) return [];
  return scene.walls.map((w) => ({
    category: w.category || '',
    thickness: w.thickness ?? null,
    material: w.material || '',
    status: w.status || '',
    derived: !!w._derived,
    length: wallLength(w),
    points: (w.points || []).map((q) => ({ x: q.x, y: q.y })),
    closed: !!w.closed,
    arcs: (w.arcs || []).map((a, i) => (a ? i : -1)).filter((i) => i >= 0), // trechos em arco (índices)
    path: wallPath(w), // eixo com os arcos discretizados (fechado: repete o primeiro ponto)
    openings: (w.openings || []).map((o) => ({ x: o.at ? o.at.x : null, y: o.at ? o.at.y : null, width: o.width })),
  }));
}

/** Acrescenta ao resultado de `compileCore` o World e as funções de posição (não clonáveis). */
export function hydrate(core, { files, parents }) {
  const r = core;
  const at = lineIndex(r.src);
  const instanceLine = instanceResolver(r.ast);
  const importLine = new Map((r.ast?.imports || []).map((i) => [joinPath('', i.spec), i.line]));
  for (const p of r.pages) p.lineOfId = lineOfIdIn(p.svg, at, instanceLine);
  r.files = files;
  r.world = Arch.makeVirtualWorld(files);
  r.lineOf = (offset) => at(offset).line;
  /** Linha do import (no arquivo principal) por onde chega um módulo, ou 1. */
  r.importLineOf = (file) => importLine.get(topModule(file, parents)) || 1;
  /** Linha de um id em qualquer pavimento (o primeiro que o desenha). */
  r.lineOfAnyId = (id) => { for (const p of r.pages) { const l = p.lineOfId(id); if (l) return l; } return 0; };
  r.instanceLine = instanceLine;
  if (r.ms == null) r.ms = r.coreMs;
  return r;
}

/**
 * Desenhos das páginas sem o tema escolhido na tela (a animação 3D espera o desenho claro do
 * compilador). Sem tema, são os próprios; com tema, compila uma vez e guarda no resultado.
 */
export function plainPages(r) {
  if (!r || !r.theme) return r ? r.pages : [];
  if (!r._plainPages) {
    const res = Arch.compile(r.src, { annotate: true, world: r.world });
    const svgs = res.pages ? res.pages.map((p) => p.svg) : [res.svg];
    r._plainPages = r.pages.map((p, i) => ({ ...p, svg: svgs[i] || p.svg }));
  }
  return r._plainPages;
}

/**
 * Cenas oficiais (Scene) das páginas, para DXF e TXT. As do worker não atravessam o postMessage
 * (têm campos não enumeráveis): recompila aqui, uma vez, quando a exportação pede.
 */
export function ensureScenes(r) {
  if (!r || r.scenes !== false || !r.ok) return r;
  const themeOpt = r.theme && Arch.THEMES[r.theme] ? { theme: Arch.THEMES[r.theme] } : {};
  const res = Arch.compile(r.src, { annotate: true, world: r.world, ...themeOpt });
  const scenes = res.pages ? res.pages.map((p) => p.scene) : [res.scene];
  r.pages.forEach((p, i) => { p.scene = scenes[i] || null; });
  r.scenes = true;
  return r;
}

/** Lê vendor/archlang/VERSION.json (no navegador) para mostrar a versão do compilador. */
export async function loadCompilerVersion(fetchText) {
  try {
    const v = JSON.parse(await fetchText('vendor/archlang/VERSION.json'));
    COMPILER.version = v.version;
  } catch (e) { /* opcional */ }
  return COMPILER;
}
