// ArchLang — avaliador (expansão em tempo de compilação): let, funções, for/if/while, set,
// component/place/import, zone, level, strip → mundos (pavimentos) com elementos numéricos.
import { ArchError } from './lexer.js';
import { arcPoints, circlePoints, bboxOf, polygonArea, isSelfIntersecting, rectPts } from './geometry.js';
import { furnitureInfo } from './catalog.js';

const MAX_DEPTH = 64;
const MAX_WHILE = 10000;
const MAX_ELEMENTS = 5000;
const MAX_STEPS = 5_000_000;

const BUILTINS = {
  min: (...a) => Math.min(...a.map(num)),
  max: (...a) => Math.max(...a.map(num)),
  abs: (x) => Math.abs(num(x)),
  sqrt: (x) => { if (num(x) < 0) throw new Error('sqrt de número negativo'); return Math.sqrt(x); },
  floor: (x) => Math.floor(num(x)),
  ceil: (x) => Math.ceil(num(x)),
  round: (x) => Math.round(num(x)),
  len: (x) => (Array.isArray(x) || typeof x === 'string' ? x.length : (() => { throw new Error('len espera array ou texto'); })()),
  str: (x) => toStr(x),
};
function num(x) { if (typeof x !== 'number') throw new Error(`esperado número, recebido ${typeName(x)}`); return x; }
function typeName(v) {
  if (Array.isArray(v)) return 'array';
  if (v && v.type === 'fn') return 'função';
  if (v && v.type === 'component') return 'componente';
  return typeof v === 'string' ? 'texto' : typeof v === 'boolean' ? 'booleano' : typeof v;
}
export function toStr(v) {
  if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6);
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (Array.isArray(v)) return '[' + v.map(toStr).join(', ') + ']';
  return String(v);
}

export class Scope {
  constructor(parent = null, fallback = null) { this.vars = new Map(); this.parent = parent; this.fallback = fallback; }
  lookup(name) {
    let s = this;
    while (s) { if (s.vars.has(name)) return { found: true, v: s.vars.get(name), scope: s }; s = s.parent; }
    if (this.fallback) return this.fallback.lookup(name);
    // procura no fallback dos pais
    s = this.parent;
    while (s) { if (s.fallback) { const r = s.fallback.lookup(name); if (r.found) return r; } s = s.parent; }
    return { found: false };
  }
  names() {
    const out = new Set();
    let s = this;
    while (s) { for (const k of s.vars.keys()) out.add(k); if (s.fallback) for (const k of s.fallback.names()) out.add(k); s = s.parent; }
    return [...out];
  }
}

function suggest(name, candidates) {
  let best = null, bd = 3;
  for (const c of candidates) {
    const d = lev(name, c);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
function lev(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[m][n];
}

export function newWorld(prefix = '') {
  return {
    prefix,
    rooms: [], walls: [], wfr: [], openings: [], furniture: [], dims: [], columns: [], stairs: [], elevators: [],
    escalators: [], roofs: [], voids: [], outdoors: [], fences: [], routes: [], sections: [], keeps: [],
    instances: [], merged: [], ids: new Map(), roomById: new Map(), counters: {}, count: 0,
  };
}

export function defaultSettings() {
  return {
    units: 'mm', grid: 0, paper: null, scale: null, scaleHidden: false, north: { deg: 0, hidden: false, set: false },
    dimsAuto: null, accTitle: null, accDescr: null, height: null, clearHeight: null, datumLevel: null,
    sheetText: {}, title: {}, titleHidden: false, theme: { name: null, from: null, keys: {} }, styles: {},
    legend: false, schedules: {}, notes: [], site: null, axes: null, show: { routes: new Set() }, seen: {},
  };
}

/**
 * @param {object} ast programa analisado
 * @param {object} opts { modules: Map<path, ast>, path }
 */
export function evaluate(ast, opts = {}) {
  const diags = [];
  const settings = defaultSettings();
  const planScope = new Scope(null);
  const planWorld = newWorld('');
  const storeys = [];
  const ctx = {
    world: planWorld, scope: planScope, settings, diags, setRules: {}, zone: [], depth: 0, steps: 0,
    modules: opts.modules || new Map(), path: opts.path || 'main.arch', planScope, storeys, inLevel: null,
    importerPlanScope: planScope,
  };
  execBlock(ast.body, planScope, ctx);

  const hasLevels = storeys.length > 0;
  if (hasLevels) {
    if (planWorld.count > 0) diags.push({ severity: 'warning', code: 'E_LEVEL_MIX', message: 'Elementos desenháveis fora de um bloco level num plano com pavimentos: foram anexados ao pavimento mais baixo.', line: 0, col: 0 });
    storeys.sort((a, b) => a.n - b.n);
    const seen = new Set();
    for (const s of storeys) {
      if (seen.has(s.n)) diags.push({ severity: 'error', code: 'E_LEVEL_DUP', message: `Pavimento ${s.n} declarado duas vezes`, line: s.line, col: s.col });
      seen.add(s.n);
    }
    if (planWorld.count > 0) mergeWorldInto(storeys[0].world, planWorld);
  } else {
    storeys.push({ n: 0, name: null, height: null, slab: null, clear: null, world: planWorld, implicit: true });
  }
  return { settings, storeys, diagnostics: diags, title: ast.title ? evalStr(ast.title, planScope, ctx) : 'Plano' };
}

function mergeWorldInto(target, src) {
  for (const k of ['rooms', 'walls', 'wfr', 'openings', 'furniture', 'dims', 'columns', 'stairs', 'elevators', 'escalators', 'roofs', 'voids', 'outdoors', 'fences', 'routes', 'sections', 'keeps', 'instances', 'merged']) {
    target[k].push(...src[k]);
  }
  for (const [k, v] of src.roomById) target.roomById.set(k, v);
  for (const [k, v] of src.ids) target.ids.set(k, v);
  target.count += src.count;
}

// ---------------------------------------------------------------------------
function execBlock(stmts, scope, ctx) {
  const savedRules = ctx.setRules;
  ctx.setRules = { ...savedRules };
  for (const s of stmts) {
    try {
      execStmt(s, scope, ctx);
    } catch (e) {
      if (e && e.fatal) throw e;
      const msg = e instanceof ArchError ? e.message : (e && e.message) || String(e);
      ctx.diags.push({
        severity: 'error', code: e.code || 'E_EVAL', message: msg,
        line: (e.line || s.line || 0), col: (e.col || s.col || 0), fix: e.fix || null,
      });
    }
  }
  ctx.setRules = savedRules;
}

function step(ctx, n = 1) {
  ctx.steps += n;
  if (ctx.steps > MAX_STEPS) { const e = new ArchError('E_STEP_LIMIT', 'Limite de passos de avaliação excedido (laço muito grande?)'); e.fatal = true; throw e; }
}

function err(code, message, node, fix) { return new ArchError(code, message, node || {}, fix); }

function execStmt(s, scope, ctx) {
  step(ctx);
  switch (s.k) {
    case 'nested_plan': execBlock(s.body, scope, ctx); return;
    case 'setting': return execSetting(s, scope, ctx);
    case 'theme': {
      const t = ctx.settings.theme;
      if (s.name) t.name = s.name;
      if (s.from) t.from = evalStr(s.from, scope, ctx);
      for (const [k, v] of Object.entries(s.keys)) t.keys[k] = evalExpr(v, scope, ctx);
      return;
    }
    case 'style': {
      const st = (ctx.settings.styles[s.kind] = ctx.settings.styles[s.kind] || {});
      for (const [k, v] of Object.entries(s.keys)) st[k] = evalExpr(v, scope, ctx);
      return;
    }
    case 'schedule':
      for (const it of s.items) {
        ctx.settings.schedules[it.what] = true;
        if (it.net) ctx.settings.schedules.roomsNet = true;
        if (it.sizes) ctx.settings.schedules.openingsSizes = true;
      }
      return;
    case 'notes': for (const n of s.items) ctx.settings.notes.push(evalStr(n, scope, ctx)); return;
    case 'site': return execSite(s, scope, ctx);
    case 'axes': return execAxes(s, scope, ctx);
    case 'show':
      if (s.what === 'route') for (const k of (s.items.length ? s.items : ['ped', 'veh', 'fire', 'service'])) ctx.settings.show.routes.add(k);
      else ctx.diags.push({ severity: 'warning', code: 'W_UNKNOWN_SHOW', message: `show ${s.what} não reconhecido`, line: s.line, col: s.col });
      return;
    case 'let': {
      if (scope.vars.has(s.name)) throw err('E_REDEFINE', `'${s.name}' já foi definido neste escopo`, s, 'Use outro nome ou um escopo interno');
      scope.vars.set(s.name, evalExpr(s.value, scope, ctx));
      return;
    }
    case 'letfn':
      if (scope.vars.has(s.name)) throw err('E_REDEFINE', `'${s.name}' já foi definido neste escopo`, s);
      scope.vars.set(s.name, { type: 'fn', params: s.params, body: s.body, closure: scope, name: s.name });
      return;
    case 'assign': {
      const r = scope.lookup(s.name);
      if (!r.found) throw err('E_UNKNOWN_NAME', `Reatribuição de '${s.name}', que nunca foi declarado com let`, s);
      r.scope.vars.set(s.name, evalExpr(s.value, scope, ctx));
      if (!ctx.inWhile) ctx.diags.push({ severity: 'warning', code: 'W_REASSIGN_DEPRECATED', message: `Reatribuição (${s.name} = …) está obsoleta; declare um novo nome com let`, line: s.line, col: s.col });
      return;
    }
    case 'for': {
      let it = evalExpr(s.iter, scope, ctx);
      if (!Array.isArray(it)) throw err('E_TYPE', 'for espera um array ou intervalo (a..b)', s);
      for (const v of it) {
        step(ctx);
        const inner = new Scope(scope);
        inner.vars.set(s.v, v);
        execBlock(s.body, inner, ctx);
      }
      return;
    }
    case 'if': {
      const c = evalExpr(s.cond, scope, ctx);
      if (typeof c !== 'boolean') throw err('E_TYPE', 'A condição do if deve ser booleana', s);
      if (c) execBlock(s.then, new Scope(scope), ctx);
      else if (s.els) execBlock(s.els, new Scope(scope), ctx);
      return;
    }
    case 'while': {
      ctx.diags.push({ severity: 'warning', code: 'W_WHILE_DEPRECATED', message: 'while está obsoleto; use for i in a..b', line: s.line, col: s.col });
      let n = 0;
      const saved = ctx.inWhile;
      ctx.inWhile = true;
      while (evalExpr(s.cond, scope, ctx) === true) {
        if (++n > MAX_WHILE) throw err('E_WHILE_LIMIT', 'while excedeu 10.000 iterações', s);
        execBlock(s.body, new Scope(scope), ctx);
      }
      ctx.inWhile = saved;
      return;
    }
    case 'set': {
      const cur = { ...(ctx.setRules[s.kind] || {}) };
      for (const [k, v] of Object.entries(s.attrs)) cur[k] = v.k === 'word' ? v.v : evalExpr(v, scope, ctx);
      ctx.setRules[s.kind] = cur;
      return;
    }
    case 'import': return execImport(s, scope, ctx);
    case 'component':
      scope.vars.set(s.name, { type: 'component', name: s.name, params: s.params, body: s.body, closure: scope });
      return;
    case 'call': return execCall(s, scope, ctx);
    case 'place': return execPlace(s, scope, ctx);
    case 'zone': {
      ctx.zone.push(s.id);
      if (s.label) {
        ctx.zoneLabels = ctx.zoneLabels || {};
      }
      const saved = ctx.zone.slice();
      try { execBlock(s.body, new Scope(scope), ctx); } finally { ctx.zone = saved.slice(0, -1); }
      const path = saved.join('.');
      ctx.world.zones = ctx.world.zones || {};
      ctx.world.zones[path] = s.label ? evalStr(s.label, scope, ctx) : s.id;
      return;
    }
    case 'level': return execLevel(s, scope, ctx);
    case 'strip': return execStrip(s, scope, ctx);
    case 'wall': return addWall(s, scope, ctx);
    case 'wallsFromRooms': return addWFR(s, scope, ctx);
    case 'room': return addRoom(s, scope, ctx);
    case 'opening': return addOpening(s, scope, ctx);
    case 'furniture': return addFurniture(s, scope, ctx);
    case 'dim': return addDim(s, scope, ctx);
    case 'column': return addRectEl('columns', 'column', s, scope, ctx);
    case 'elevator': return addRectEl('elevators', 'elevator', s, scope, ctx);
    case 'escalator': return addRectEl('escalators', 'escalator', s, scope, ctx, { dir: s.dir || 'up' });
    case 'stair': return addStair(s, scope, ctx);
    case 'roof': return addRoof(s, scope, ctx);
    case 'void': return addVoid(s, scope, ctx);
    case 'outdoor': return addOutdoor(s, scope, ctx);
    case 'fence': return addFence(s, scope, ctx);
    case 'section': {
      const a = evalPoint(s.a, scope, ctx), b = evalPoint(s.b, scope, ctx);
      if (Math.abs(a[0] - b[0]) > 1 && Math.abs(a[1] - b[1]) > 1) throw err('E_SECTION_AXIS', 'A linha de corte deve ser horizontal ou vertical', s);
      ctx.world.sections.push({ name: s.name, a, b, look: s.look, line: s.line });
      return;
    }
    case 'route': {
      const id = claimId(ctx, 'route', s.id, s);
      ctx.world.routes.push({ id, kind: s.kind, pts: evalVerts(s.verts, scope, ctx).pts, label: s.label ? evalStr(s.label, scope, ctx) : null, line: s.line });
      return;
    }
    case 'keep': return addKeep(s, scope, ctx);
    default:
      throw err('E_EVAL', `Declaração não suportada: ${s.k}`, s);
  }
}

// ---------- settings ----------
function execSetting(s, scope, ctx) {
  const st = ctx.settings;
  const once = ['units', 'grid', 'paper', 'scale', 'height', 'datumLevel', 'north', 'dimsAuto', 'title'];
  if (once.includes(s.name)) {
    if (st.seen[s.name]) ctx.diags.push({ severity: 'warning', code: 'W_SETTING_REPEATED', message: `'${s.name}' declarado novamente (linha ${st.seen[s.name]}); o último vale`, line: s.line, col: s.col });
    st.seen[s.name] = s.line;
  }
  const v = s.value;
  switch (s.name) {
    case 'units':
      if (v !== 'mm') ctx.diags.push({ severity: 'warning', code: 'W_UNITS', message: 'Apenas "units mm" é suportado; os números continuam em mm', line: s.line, col: s.col });
      st.units = 'mm'; break;
    case 'grid': st.grid = num(evalExpr(v, scope, ctx)); break;
    case 'paper': st.paper = v; break;
    case 'scale': {
      const a = evalExpr(v.a, scope, ctx);
      const b = v.b ? evalExpr(v.b, scope, ctx) : null;
      st.scale = b ? b / a : a;
      st.scaleHidden = v.hidden;
      break;
    }
    case 'north': {
      const map = { up: 0, right: 90, down: 180, left: 270 };
      st.north = { deg: v.dir ? map[v.dir] : num(evalExpr(v.deg, scope, ctx)), hidden: v.hidden, set: true };
      break;
    }
    case 'dimsAuto': st.dimsAuto = v; break;
    case 'accTitle': st.accTitle = evalStr(v, scope, ctx); break;
    case 'accDescr': st.accDescr = evalStr(v, scope, ctx); break;
    case 'height': {
      const h = num(evalExpr(v.v, scope, ctx));
      if (h <= 0 || h > 100000) throw err('E_HEIGHT_RANGE', 'height deve estar entre 0 e 100000 mm', s);
      st.height = h;
      if (v.clear) st.clearHeight = num(evalExpr(v.clear, scope, ctx));
      break;
    }
    case 'datumLevel': st.datumLevel = num(evalExpr(v, scope, ctx)); break;
    case 'sheetText': for (const [k, e] of Object.entries(v)) st.sheetText[k] = evalStr(e, scope, ctx); break;
    case 'title': for (const [k, e] of Object.entries(v)) st.title[k] = evalStr(e, scope, ctx); break;
    case 'titleHidden': st.titleHidden = true; break;
    case 'legend': st.legend = v; break;
    default: break;
  }
}

function execSite(s, scope, ctx) {
  if (ctx.settings.site) ctx.diags.push({ severity: 'warning', code: 'E_SITE_DUP', message: 'Apenas um bloco site por plano', line: s.line, col: s.col });
  const site = ctx.settings.site || {};
  if (s.street) site.street = s.street;
  if (s.hemisphere) site.hemisphere = s.hemisphere;
  if (s.boundary) {
    site.boundary = evalVerts(s.boundary, scope, ctx).pts;
    if (site.boundary.length < 3 || Math.abs(polygonArea(site.boundary)) < 1) throw err('E_SITE_BOUNDARY_DEGENERATE', 'O limite do lote precisa de pelo menos 3 vértices não colineares', s);
    if (isSelfIntersecting(site.boundary)) throw err('E_SITE_BOUNDARY_SELF_INTERSECT', 'O limite do lote cruza a si mesmo', s);
  }
  if (s.ground) site.ground = num(evalExpr(s.ground, scope, ctx));
  if (s.datum) { site.datum = num(evalExpr(s.datum, scope, ctx)); site.datumSystem = s.datumSystem ? evalStr(s.datumSystem, scope, ctx) : null; }
  if (s.terrain) site.terrain = s.terrain.map((tri) => tri.map((p) => p.map((e) => num(evalExpr(e, scope, ctx)))));
  site.line = s.line;
  ctx.settings.site = site;
}

const AXIS_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXY'.split('');
function execAxes(s, scope, ctx) {
  const ax = ctx.settings.axes || { x: [], y: [] };
  for (const e of s.x) ax.x.push(num(evalExpr(e, scope, ctx)));
  for (const e of s.y) ax.y.push(num(evalExpr(e, scope, ctx)));
  // x: numerados 1,2,3… da esquerda para a direita; y: letras A,B,C… de baixo para cima
  const xs = [...new Set(ax.x)].sort((a, b) => a - b);
  const ys = [...new Set(ax.y)].sort((a, b) => b - a);
  ax.labels = {};
  ax.xList = xs.map((v, i) => ({ label: String(i + 1), pos: v }));
  ax.yList = ys.map((v, i) => ({ label: AXIS_LETTERS[i] || 'Y' + i, pos: v }));
  for (const a of ax.xList) ax.labels[a.label] = { axis: 'x', pos: a.pos };
  for (const a of ax.yList) ax.labels[a.label] = { axis: 'y', pos: a.pos };
  ctx.settings.axes = ax;
}

// ---------- expressions ----------
export function evalExpr(e, scope, ctx) {
  step(ctx);
  switch (e.k) {
    case 'num': return e.v;
    case 'str': return evalStr(e, scope, ctx);
    case 'bool': return e.v;
    case 'name': {
      const r = scope.lookup(e.name);
      if (r.found) return r.v;
      if (BUILTINS[e.name]) return { type: 'builtin', name: e.name };
      const sug = suggest(e.name, [...scope.names(), ...Object.keys(BUILTINS)]);
      // pode ser um id de cômodo usado como valor
      throw err('E_UNKNOWN_NAME', `Nome desconhecido '${e.name}'` + (sug ? ` — você quis dizer '${sug}'?` : ''), e, sug ? `Use '${sug}'` : 'Declare com let antes de usar');
    }
    case 'path': return evalDatum(e.parts, e, ctx);
    case 'arr': return e.items.map((x) => evalExpr(x, scope, ctx));
    case 'range': {
      const lo = num(evalExpr(e.lo, scope, ctx)), hi = num(evalExpr(e.hi, scope, ctx));
      const out = [];
      for (let i = lo; i < hi; i++) { out.push(i); if (out.length > 100000) throw err('E_RANGE', 'Intervalo grande demais', e); }
      return out;
    }
    case 'un': {
      const v = evalExpr(e.e, scope, ctx);
      if (e.op === '!') { if (typeof v !== 'boolean') throw err('E_TYPE', '! espera booleano', e); return !v; }
      if (typeof v !== 'number') throw err('E_TYPE', `'${e.op}' espera número`, e);
      return e.op === '-' ? -v : v;
    }
    case 'bin': return evalBin(e, scope, ctx);
    case 'callx': return callFn(e, scope, ctx);
    case 'index': {
      const a = evalExpr(e.e, scope, ctx);
      const i = evalExpr(e.idx, scope, ctx);
      if (!Array.isArray(a) && typeof a !== 'string') throw err('E_TYPE', 'Indexação espera um array', e);
      if (typeof i !== 'number' || i < 0 || i >= a.length || Math.floor(i) !== i) throw err('E_INDEX', `Índice ${toStr(i)} fora do intervalo (0..${a.length - 1})`, e);
      return a[i];
    }
    case 'ifx': {
      const c = evalExpr(e.cond, scope, ctx);
      if (typeof c !== 'boolean') throw err('E_TYPE', 'Condição do if deve ser booleana', e);
      return evalExpr(c ? e.a : e.b, scope, ctx);
    }
    default: throw err('E_EVAL', `Expressão inválida (${e.k})`, e);
  }
}

function evalBin(e, scope, ctx) {
  if (e.op === '&&') { const l = evalExpr(e.l, scope, ctx); if (l !== true) return false; return evalExpr(e.r, scope, ctx) === true; }
  if (e.op === '||') { const l = evalExpr(e.l, scope, ctx); if (l === true) return true; return evalExpr(e.r, scope, ctx) === true; }
  const l = evalExpr(e.l, scope, ctx), r = evalExpr(e.r, scope, ctx);
  if (e.op === '==') return deepEq(l, r);
  if (e.op === '!=') return !deepEq(l, r);
  if (e.op === '+' && (typeof l === 'string' || typeof r === 'string')) return toStr(l) + toStr(r);
  if (e.op === '+' && Array.isArray(l) && Array.isArray(r)) return [...l, ...r];
  if (typeof l !== 'number' || typeof r !== 'number') throw err('E_TYPE', `Operador '${e.op}' espera números (recebeu ${typeName(l)} e ${typeName(r)})`, e);
  switch (e.op) {
    case '+': return l + r;
    case '-': return l - r;
    case '*': return l * r;
    case '/': if (r === 0) throw err('E_DIV_ZERO', 'Divisão por zero', e); return l / r;
    case '%': if (r === 0) throw err('E_DIV_ZERO', 'Módulo por zero', e); return l % r;
    case '<': return l < r;
    case '>': return l > r;
    case '<=': return l <= r;
    case '>=': return l >= r;
  }
  throw err('E_EVAL', `Operador desconhecido ${e.op}`, e);
}
function deepEq(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEq(x, b[i]));
  return a === b;
}

function callFn(e, scope, ctx) {
  const r = scope.lookup(e.name);
  const args = e.args.map((a) => evalExpr(a, scope, ctx));
  if (r.found && r.v && r.v.type === 'fn') {
    const f = r.v;
    if (args.length !== f.params.length) throw err('E_ARITY', `${e.name} espera ${f.params.length} argumento(s), recebeu ${args.length}`, e);
    if (++ctx.depth > MAX_DEPTH) { ctx.depth = 0; throw err('E_RECURSION', 'Recursão profunda demais', e); }
    const inner = new Scope(f.closure);
    f.params.forEach((p, i) => inner.vars.set(p, args[i]));
    try { return evalExpr(f.body, inner, ctx); } finally { ctx.depth--; }
  }
  if (r.found && r.v && r.v.type === 'component') throw err('E_TYPE', `'${e.name}' é um componente; use-o como declaração`, e);
  if (BUILTINS[e.name]) {
    try { return BUILTINS[e.name](...args); } catch (x) { throw err('E_TYPE', `${e.name}: ${x.message}`, e); }
  }
  throw err('E_UNKNOWN_NAME', `Função desconhecida '${e.name}'`, e);
}

export function evalStr(s, scope, ctx) {
  if (!s) return null;
  if (s.k !== 'str') return toStr(evalExpr(s, scope, ctx));
  return s.parts.map((p) => (p.text !== undefined ? p.text : toStr(evalExpr(p.expr, scope, ctx)))).join('');
}

const DATUMS_Y = ['top', 'bottom', 'cy', 'north', 'south'];
const DATUMS_X = ['left', 'right', 'cx', 'west', 'east'];
function evalDatum(parts, node, ctx) {
  if (parts[0] === 'axis' && parts.length === 2) {
    const ax = ctx.settings.axes;
    if (!ax || !ax.labels[parts[1]]) throw err('E_UNKNOWN_AXIS', `Eixo '${parts[1]}' não declarado em axes { … }`, node);
    return ax.labels[parts[1]].pos;
  }
  const r = datumOf(parts, node, ctx);
  return r.value;
}

export function datumOf(parts, node, ctx) {
  const name = parts[parts.length - 1];
  const id = parts.slice(0, -1).join('.');
  const room = ctx.world.roomById.get(id);
  if (!room) {
    const sug = suggest(id, [...ctx.world.roomById.keys()]);
    throw err('E_DATUM_BEFORE_ROOMS', `Cômodo '${id}' não encontrado para o datum .${name}` + (sug ? ` — você quis dizer '${sug}'?` : ' (declare o cômodo antes de usá-lo)'), node);
  }
  if (room.shape === 'circle') throw err('E_ROOM_NOT_RECTANGLE', `O cômodo circular '${id}' não tem datums de borda`, node);
  let key = name;
  const nmap = compassMap(ctx.settings.north.deg);
  if (['north', 'south', 'east', 'west'].includes(name)) {
    if (!nmap) throw err('E_DATUM_COMPASS', 'Datums cardeais exigem north up/down/left/right', node);
    key = nmap[name];
  }
  const b = room;
  const v = { top: b.y, bottom: b.y + b.h, left: b.x, right: b.x + b.w, cx: b.x + b.w / 2, cy: b.y + b.h / 2 }[key];
  if (v === undefined) throw err('E_DATUM', `Datum desconhecido '.${name}' (use top, bottom, left, right, cx, cy)`, node);
  return { value: v, axis: ['top', 'bottom', 'cy'].includes(key) ? 'y' : 'x', room, edge: key };
}

export function compassMap(deg) {
  const d = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (d === 0) return { north: 'top', south: 'bottom', east: 'right', west: 'left' };
  if (d === 90) return { north: 'right', south: 'left', east: 'bottom', west: 'top' };
  if (d === 180) return { north: 'bottom', south: 'top', east: 'left', west: 'right' };
  return { north: 'left', south: 'right', east: 'top', west: 'bottom' };
}

function evalNum(e, scope, ctx, what = 'valor') {
  const v = evalExpr(e, scope, ctx);
  if (typeof v !== 'number' || !isFinite(v)) throw err('E_TYPE', `${what} deve ser um número (recebeu ${typeName(v)})`, e);
  return v;
}
function evalPoint(p, scope, ctx) { return [evalNum(p[0], scope, ctx, 'coordenada x'), evalNum(p[1], scope, ctx, 'coordenada y')]; }
function evalSize(sz, scope, ctx) {
  const w = evalNum(sz[0], scope, ctx, 'largura'), h = evalNum(sz[1], scope, ctx, 'altura');
  return [w, h];
}
function snap(v, ctx) { const g = ctx.settings.grid; return g ? Math.round(v / g) * g : v; }

// vértices com arcos → pontos tesselados
function evalVerts(verts, scope, ctx, closed = false) {
  const pts = [];
  const arcs = [];
  const raw = [];
  for (const v of verts) {
    const p = evalPoint(v.pt, scope, ctx);
    if (v.arc) {
      if (!pts.length) throw err('E_ARC_START', 'Um arco precisa de um vértice anterior', v);
      const r = evalNum(v.r, scope, ctx, 'raio');
      const prev = pts[pts.length - 1];
      const a = arcPoints(prev, p, r, v.cw, v.major);
      if (!a) continue;
      if (a.error) throw err('E_ARC_RADIUS', `Raio ${r} menor que metade da corda (${Math.round(Math.hypot(p[0] - prev[0], p[1] - prev[1]) / 2)})`, v);
      const startIdx = pts.length - 1;
      pts.push(...a.pts);
      arcs.push({ center: a.center, r, startIdx, endIdx: pts.length - 1, length: a.length, sweep: a.sweep });
      raw.push({ pt: p, arc: true, r, cw: v.cw, major: v.major });
    } else {
      pts.push(p);
      raw.push({ pt: p });
    }
  }
  return { pts, arcs, raw };
}

// ---------- ids ----------
function claimId(ctx, kind, explicit, node) {
  const w = ctx.world;
  let id = explicit;
  if (id && id.includes('.') ) throw err('E_DOTTED_DECL', `Id com ponto '${id}' só pode ser referência (o namespace pertence ao place)`, node);
  if (!id) {
    w.counters[kind] = (w.counters[kind] || 0) + 1;
    id = `${kind}_${w.counters[kind]}`;
    while (w.ids.has(id)) { w.counters[kind]++; id = `${kind}_${w.counters[kind]}`; }
  } else if (w.ids.has(id)) {
    throw err('E_DUP_ID', `Id '${id}' já usado (linha ${w.ids.get(id)})`, node, 'Ids devem ser únicos');
  }
  w.ids.set(id, node.line);
  w.count++;
  if (w.count > MAX_ELEMENTS) { const e = err('E_ELEMENT_LIMIT', 'Mais de 5000 elementos num pavimento', node); e.fatal = true; throw e; }
  return id;
}
function zonePath(ctx) { return ctx.zone.length ? ctx.zone.join('.') : null; }
function rule(ctx, kind, attr) { const r = ctx.setRules[kind]; return r ? r[attr] : undefined; }

// ---------- elements ----------
function addRoom(s, scope, ctx, forced = null) {
  const id = claimId(ctx, 'room', s.id, s);
  const room = {
    id, explicitId: !!s.id, label: s.label ? evalStr(s.label, scope, ctx) : null, uses: s.uses || [], floor: s.floor || null,
    zone: zonePath(ctx), line: s.line, col: s.col,
  };
  if (s.labelAt) room.labelAt = evalPoint(s.labelAt, scope, ctx);
  if (forced) Object.assign(room, forced);
  else if (s.form === 'rect') {
    const [x, y] = evalPoint(s.at, scope, ctx);
    const [w, h] = evalSize(s.size, scope, ctx);
    if (w <= 0 || h <= 0) throw err('E_ROOM_SIZE', 'Dimensões do cômodo devem ser positivas', s);
    Object.assign(room, { shape: 'rect', x: snap(x, ctx), y: snap(y, ctx), w: snap(w, ctx) || w, h: snap(h, ctx) || h });
  } else if (s.form === 'rel') {
    const ref = ctx.world.roomById.get(s.rel.ref);
    if (!ref) throw err('E_UNKNOWN_ROOM', `Cômodo de referência '${s.rel.ref}' não encontrado (declare-o antes)`, s);
    const [w, h] = evalSize(s.size, scope, ctx);
    const gap = s.rel.gap ? evalNum(s.rel.gap, scope, ctx) : 0;
    let align = s.rel.align;
    let x, y;
    const horiz = s.rel.dir === 'right-of' || s.rel.dir === 'left-of';
    if (align === 'middle') align = 'center';
    if (align && horiz && !['top', 'center', 'bottom'].includes(align)) throw err('E_ROOM_ALIGN_AXIS', `align ${align} não vale para ${s.rel.dir}; use top | middle | bottom`, s);
    if (align && !horiz && !['left', 'center', 'right'].includes(align)) throw err('E_ROOM_ALIGN_AXIS', `align ${align} não vale para ${s.rel.dir}; use left | center | right`, s);
    if (horiz) {
      x = s.rel.dir === 'right-of' ? ref.x + ref.w + gap : ref.x - gap - w;
      y = align === 'center' ? ref.y + ref.h / 2 - h / 2 : align === 'bottom' ? ref.y + ref.h - h : ref.y;
    } else {
      y = s.rel.dir === 'below' ? ref.y + ref.h + gap : ref.y - gap - h;
      x = align === 'center' ? ref.x + ref.w / 2 - w / 2 : align === 'right' ? ref.x + ref.w - w : ref.x;
    }
    Object.assign(room, { shape: 'rect', x, y, w, h });
  } else if (s.form === 'poly') {
    const v = evalVerts(s.verts, scope, ctx);
    let pts = v.pts.map((p) => [snap(p[0], ctx), snap(p[1], ctx)]);
    if (pts.length > 1 && Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 0.5 && Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 0.5) pts.pop();
    if (pts.length < 3 || Math.abs(polygonArea(pts)) < 1) throw err('E_ROOM_POLY_DEGENERATE', 'Polígono do cômodo degenerado (≥3 vértices não colineares)', s);
    if (isSelfIntersecting(pts)) throw err('E_ROOM_POLY_SELF_INTERSECT', 'Polígono do cômodo cruza a si mesmo', s);
    const b = bboxOf(pts);
    Object.assign(room, { shape: 'poly', pts, arcs: v.arcs.length > 0, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });
  } else if (s.form === 'circle') {
    const c = evalPoint(s.center, scope, ctx);
    const r = evalNum(s.radius, scope, ctx, 'raio');
    Object.assign(room, { shape: 'circle', circle: { c, r }, pts: circlePoints(c, r), x: c[0] - r, y: c[1] - r, w: 2 * r, h: 2 * r });
  }
  if (room.shape === 'rect') room.pts = rectPts(room.x, room.y, room.w, room.h);
  ctx.world.rooms.push(room);
  ctx.world.roomById.set(id, room);
  return room;
}

function execStrip(s, scope, ctx) {
  let [x, y] = evalPoint(s.at, scope, ctx);
  const gap = s.gap ? evalNum(s.gap, scope, ctx) : 0;
  const cross = s.cross ? evalNum(s.cross, scope, ctx) : null;
  for (const r of s.rooms) {
    const main = evalNum(r.stripSize ? r.stripSize[0] : { k: 'num', v: 3000 }, scope, ctx);
    const c = r.stripSize && r.stripSize[1] ? evalNum(r.stripSize[1], scope, ctx) : cross;
    if (c == null) throw err('E_STRIP_CROSS', 'strip precisa de height/width ou cada room de size principalxtransversal', r);
    let rect;
    if (s.dir === 'right') { rect = { x, y, w: main, h: c }; x += main + gap; }
    else if (s.dir === 'left') { rect = { x: x - main, y, w: main, h: c }; x -= main + gap; }
    else if (s.dir === 'down') { rect = { x, y, w: c, h: main }; y += main + gap; }
    else { rect = { x, y: y - main, w: c, h: main }; y -= main + gap; }
    addRoom(r, scope, ctx, { shape: 'rect', ...rect });
  }
}

function addWall(s, scope, ctx) {
  const id = claimId(ctx, 'wall', s.id, s);
  const t = evalNum(s.thickness, scope, ctx, 'thickness');
  if (t <= 0) throw err('E_WALL_THICKNESS', 'Espessura da parede deve ser positiva', s);
  const wall = {
    id, explicitId: !!s.id, category: s.category, t, material: s.material || 'poche', status: s.status || 'existing', retaining: s.retaining || null,
    matScale: s.matScale ? evalNum(s.matScale, scope, ctx) : 1, matAngle: s.matAngle ? evalNum(s.matAngle, scope, ctx) : 0,
    height: s.height ? evalNum(s.height, scope, ctx) : null, zone: zonePath(ctx), line: s.line, col: s.col,
  };
  const MATS = ['poche', 'concrete', 'brick', 'insulation', 'tile', 'none'];
  if (!MATS.includes(wall.material)) {
    ctx.diags.push({ severity: 'warning', code: 'W_UNKNOWN_MATERIAL', message: `Material '${wall.material}' desconhecido; usando poche`, line: s.line, col: s.col });
    wall.material = 'poche';
  }
  if (s.verts) {
    const v = evalVerts(s.verts, scope, ctx);
    wall.pts = v.pts.map((p) => [snap(p[0], ctx), snap(p[1], ctx)]);
    wall.arcs = v.arcs;
    wall.closed = !!s.closed;
    if (wall.closed && wall.pts.length > 2) {
      const a = wall.pts[0], b = wall.pts[wall.pts.length - 1];
      if (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5) wall.pts.pop();
    }
    if (wall.pts.length < 2) throw err('E_WALL_POINTS', 'Uma parede precisa de pelo menos 2 pontos', s);
  } else if (s.between) wall.between = s.between;
  else if (s.around) wall.around = s.around;
  ctx.world.walls.push(wall);
}

function addWFR(s, scope, ctx) {
  ctx.world.count++;
  ctx.world.wfr.push({
    exterior: evalNum(s.exterior, scope, ctx), partition: evalNum(s.partition, scope, ctx), status: s.status || 'existing',
    material: s.material || 'poche',
    except: s.except, open: s.open.map((o) => ({ ...o, width: o.width ? evalNum(o.width, scope, ctx) : null })),
    overrides: s.overrides.map((o) => ({ ...o, thickness: evalNum(o.thickness, scope, ctx) })), line: s.line, col: s.col,
    zone: zonePath(ctx),
  });
}

function evalPos(pos, scope, ctx) {
  if (!pos) return { k: 'center' };
  switch (pos.k) {
    case 'center': return { k: 'center' };
    case 'pct': return { k: 'pct', v: evalNum(pos.e, scope, ctx) };
    case 'abs': return { k: 'abs', v: evalNum(pos.e, scope, ctx) };
    case 'from': {
      const v = evalNum(pos.e, scope, ctx);
      if (pos.from === 'datum') {
        const parts = pos.ref.split('.');
        const d = datumOf(parts, pos, ctx);
        return { k: 'from', v, from: 'datum', datum: { value: d.value, axis: d.axis, ref: pos.ref } };
      }
      return { k: 'from', v, from: pos.from };
    }
    case 'corner': {
      const d = datumOf(pos.ref.split('.'), pos, ctx);
      return { k: 'corner', datum: { value: d.value, axis: d.axis, ref: pos.ref, edge: d.edge } };
    }
    case 'axis': {
      const ax = ctx.settings.axes;
      if (!ax || !ax.labels[pos.label]) throw err('E_UNKNOWN_AXIS', `Eixo '${pos.label}' não declarado`, pos);
      return { k: 'axis', label: pos.label, value: ax.labels[pos.label].pos, axis: ax.labels[pos.label].axis };
    }
  }
  return { k: 'center' };
}

function addOpening(s, scope, ctx) {
  const id = claimId(ctx, s.type, s.id, s);
  const o = {
    id, explicitId: !!s.id, type: s.type, kind: s.kind || (s.type === 'door' ? 'hinged' : s.type === 'window' ? 'casement' : 'cased'),
    width: evalNum(s.width, scope, ctx, 'width'), wall: s.wall || null, zone: zonePath(ctx), line: s.line, col: s.col,
  };
  if (o.width <= 0) throw err('E_OPENING_WIDTH', 'width deve ser positivo', s);
  const p = s.place;
  if (p.k === 'at') o.place = { k: 'at', pt: evalPoint(p.pt, scope, ctx) };
  else if (p.k === 'on') o.place = { k: 'on', ref: p.ref, pos: evalPos(p.pos, scope, ctx) };
  else o.place = { k: 'between', a: p.a, b: p.b, pos: p.pos ? evalPos(p.pos, scope, ctx) : null };
  if (s.type === 'door') {
    o.hinge = s.hinge || rule(ctx, 'door', 'hinge') || 'left';
    o.swing = s.swing || rule(ctx, 'door', 'swing') || 'in';
    o.slide = s.slide || rule(ctx, 'door', 'slide') || 'left';
    o.open = s.open ? evalNum(s.open, scope, ctx) : null;
    if (o.open != null && (o.open < 0 || o.open > 1)) throw err('E_DOOR_OPEN_RANGE', 'open deve estar entre 0 e 1', s);
    const allowed = {
      hinged: ['hinge', 'swing'], sliding: ['slide', 'open'], pocket: ['slide', 'open'], glazed_sliding: ['slide', 'open'],
      barn: ['swing', 'slide', 'open'], bifold: ['swing', 'slide', 'open'], garage: [], double: ['swing'],
    }[o.kind] || [];
    for (const c of ['hinge', 'swing', 'slide', 'open']) {
      if (s[c] != null && !allowed.includes(c)) throw err('E_DOOR_KIND_CLAUSE', `Porta ${o.kind} não aceita a cláusula ${c}`, s);
    }
    if (s.sill) throw err('E_PARSE', 'Porta não tem sill', s);
  } else if (s.type === 'window') {
    o.hinge = s.hinge || null;
    o.sill = s.sill != null ? evalNum(s.sill, scope, ctx) : null;
  }
  o.head = s.head != null ? evalNum(s.head, scope, ctx) : null;
  if (o.sill != null && o.head != null && o.sill >= o.head) throw err('E_SILL_ABOVE_HEAD', 'sill deve ser menor que head', s);
  ctx.world.openings.push(o);
}

function addFurniture(s, scope, ctx) {
  const id = claimId(ctx, 'furniture', s.id, s);
  const f = {
    id, explicitId: !!s.id, category: s.category, label: s.label ? evalStr(s.label, scope, ctx) : null,
    size: s.size ? evalSize(s.size, scope, ctx) : null, rotate: s.rotate != null ? evalNum(s.rotate, scope, ctx) : null,
    facing: s.facing || null, mirror: !!s.mirror, flush: !!s.flush, inset: s.inset != null ? evalNum(s.inset, scope, ctx) : 0,
    offset: s.offset != null ? evalNum(s.offset, scope, ctx) : null, side: s.side || null, inRoom: s.inRoom || null,
    clearFront: s.clear_front != null ? evalNum(s.clear_front, scope, ctx) : null, clearSides: s.clear_sides != null ? evalNum(s.clear_sides, scope, ctx) : null,
    zone: zonePath(ctx), line: s.line, col: s.col,
  };
  if (f.rotate != null && ![0, 90, 180, 270].includes(((f.rotate % 360) + 360) % 360)) throw err('E_FURN_ROTATE', 'rotate deve ser 0, 90, 180 ou 270', s);
  if (s.segment) f.segment = s.segment.n ? { n: evalNum(s.segment.n, scope, ctx) } : s.segment;
  const p = s.place;
  if (p.k === 'at') f.place = { k: 'at', pt: evalPoint(p.pt, scope, ctx) };
  else f.place = { ...p };
  if (!f.size && !furnitureInfo(f.category)) {
    throw err('E_FURN_SIZE', `'${f.category}' não está no catálogo: informe size LxA`, s, 'Ex.: size 1200x600');
  }
  ctx.world.furniture.push(f);
}

function addDim(s, scope, ctx) {
  ctx.world.count++;
  const d = { mode: s.mode, line: s.line, col: s.col, text: s.text ? evalStr(s.text, scope, ctx) : null };
  d.offset = s.offset != null ? evalNum(s.offset, scope, ctx) : (s.mode === 'radius' || s.mode === 'diameter' ? 0 : 300);
  if (s.mode === 'radius' || s.mode === 'diameter') { d.ref = s.ref; d.segment = s.segment ? evalNum(s.segment, scope, ctx) : null; }
  else { d.a = evalPoint(s.a, scope, ctx); d.b = evalPoint(s.b, scope, ctx); }
  ctx.world.dims.push(d);
}

function addRectEl(coll, kind, s, scope, ctx, extra = {}) {
  const id = claimId(ctx, kind, s.id, s);
  if (!s.at || !s.size) throw err('E_PARSE', `${kind} precisa de at (x,y) size LxA`, s);
  const [x, y] = evalPoint(s.at, scope, ctx);
  const [w, h] = evalSize(s.size, scope, ctx);
  ctx.world[coll].push({ id, explicitId: !!s.id, x: snap(x, ctx), y: snap(y, ctx), w, h, zone: zonePath(ctx), line: s.line, col: s.col, ...extra });
}

function addStair(s, scope, ctx) {
  const id = claimId(ctx, 'stair', s.id, s);
  const st = { id, explicitId: !!s.id, dir: s.dir || 'up', zone: zonePath(ctx), line: s.line, col: s.col };
  st.width = s.width ? evalNum(s.width, scope, ctx) : null;
  if (s.pieces) {
    st.pieces = s.pieces.map((p) => {
      if (!p.at || !p.size) throw err('E_STAIR_PIECES', `${p.kind} precisa de at (x,y) size LxA`, p);
      const [x, y] = evalPoint(p.at, scope, ctx);
      const [w, h] = evalSize(p.size, scope, ctx);
      return { kind: p.kind, x, y, w, h, winders: p.winders ? evalNum(p.winders, scope, ctx) : 0 };
    });
  } else {
    const [x, y] = evalPoint(s.at, scope, ctx);
    const [w, h] = evalSize(s.size, scope, ctx);
    st.x = x; st.y = y; st.w = w; st.h = h;
  }
  ctx.world.stairs.push(st);
}

function addRoof(s, scope, ctx) {
  ctx.world.count++;
  if (ctx.inComponent) throw err('E_ROOF_PLACEMENT', 'roof não pode estar dentro de um component', s);
  const r = { line: s.line, col: s.col };
  if (s.overhang != null) {
    r.overhang = evalNum(s.overhang, scope, ctx);
    if (r.overhang <= 0) throw err('E_ROOF_OVERHANG', 'overhang deve ser positivo', s);
    r.wall = s.wall || null;
  } else {
    r.pts = evalVerts(s.verts, scope, ctx).pts;
    if (r.pts.length < 3) throw err('E_ROOF_POLY_DEGENERATE', 'polygon do telhado precisa de ≥3 vértices', s);
  }
  ctx.world.roofs.push(r);
}

function addVoid(s, scope, ctx) {
  const id = claimId(ctx, 'void', s.id, s);
  const v = { id, explicitId: !!s.id, rail: s.rail || [], line: s.line, col: s.col, zone: zonePath(ctx) };
  if (s.verts) {
    v.pts = evalVerts(s.verts, scope, ctx).pts;
    for (let i = 0; i < v.pts.length; i++) {
      const a = v.pts[i], b = v.pts[(i + 1) % v.pts.length];
      if (Math.abs(a[0] - b[0]) > 0.5 && Math.abs(a[1] - b[1]) > 0.5) throw err('E_VOID_POLY', 'polygon do void só admite arestas horizontais/verticais', s);
    }
    v.shape = 'poly';
  } else {
    if (!s.at || !s.size) throw err('E_VOID_SIZE', 'void precisa de at (x,y) size LxA ou polygon', s);
    const [x, y] = evalPoint(s.at, scope, ctx);
    const [w, h] = evalSize(s.size, scope, ctx);
    if (w <= 0 || h <= 0) throw err('E_VOID_SIZE', 'Dimensões do void devem ser positivas', s);
    v.pts = rectPts(x, y, w, h);
    v.shape = 'rect';
  }
  ctx.world.voids.push(v);
}

function addOutdoor(s, scope, ctx) {
  const id = claimId(ctx, 'outdoor', s.id, s);
  const o = { id, explicitId: !!s.id, kind: s.kind, label: s.label ? evalStr(s.label, scope, ctx) : null, rail: s.rail || null, zone: zonePath(ctx), line: s.line, col: s.col };
  if (o.rail && o.kind !== 'balcony') throw err('E_OUTDOOR_RAIL', 'rail só vale para outdoor balcony', s);
  if (s.verts) {
    o.pts = evalVerts(s.verts, scope, ctx).pts;
    if (o.pts.length < 3 || Math.abs(polygonArea(o.pts)) < 1) throw err('E_OUTDOOR_POLY_DEGENERATE', 'polygon degenerado', s);
    if (isSelfIntersecting(o.pts)) throw err('E_OUTDOOR_POLY_SELF_INTERSECT', 'polygon do outdoor cruza a si mesmo', s);
    o.shape = 'poly';
  } else {
    const [x, y] = evalPoint(s.at, scope, ctx);
    const [w, h] = evalSize(s.size, scope, ctx);
    if (w <= 0 || h <= 0) throw err('E_OUTDOOR_SIZE', 'Dimensões do outdoor devem ser positivas', s);
    o.pts = rectPts(x, y, w, h);
    o.shape = 'rect';
  }
  ctx.world.outdoors.push(o);
}

function addFence(s, scope, ctx) {
  const id = claimId(ctx, 'fence', s.id, s);
  if (s.verts.some((v) => v.arc)) throw err('E_FENCE_CURVED', 'Cercas não aceitam arc; use trechos retos', s);
  const pts = evalVerts(s.verts, scope, ctx).pts;
  ctx.world.fences.push({ id, style: s.style, pts, closed: s.closed, line: s.line, col: s.col, zone: zonePath(ctx) });
}

function addKeep(s, scope, ctx) {
  ctx.world.count++;
  const k = { ...s };
  if (s.mm) k.mmv = evalNum(s.mm, scope, ctx);
  if (s.levels) k.levelsv = s.levels.map((e) => evalNum(e, scope, ctx));
  ctx.world.keeps.push(k);
}

// ---------- components / place / import ----------
function execCall(s, scope, ctx) {
  const r = scope.lookup(s.name);
  if (!r.found || !r.v || r.v.type !== 'component') {
    if (r.found && r.v && r.v.type === 'fn') throw err('E_TYPE', `'${s.name}' é uma função de valor, não um componente`, s);
    const comps = scope.names().filter((n) => { const x = scope.lookup(n); return x.v && x.v.type === 'component'; });
    const sug = suggest(s.name, comps);
    throw err('E_UNKNOWN_COMPONENT', `Componente desconhecido '${s.name}'` + (sug ? ` — você quis dizer '${sug}'?` : ''), s);
  }
  const c = r.v;
  const args = s.args.map((a) => evalExpr(a, scope, ctx));
  if (args.length !== c.params.length) throw err('E_ARITY', `${s.name} espera ${c.params.length} argumento(s), recebeu ${args.length}`, s);
  if (++ctx.depth > MAX_DEPTH) { ctx.depth = 0; throw err('E_RECURSION', 'Recursão de componentes profunda demais', s); }
  const inner = new Scope(c.closure);
  c.params.forEach((p, i) => inner.vars.set(p, args[i]));
  const saved = ctx.inComponent;
  ctx.inComponent = true;
  try { execBlock(c.body, inner, ctx); } finally { ctx.depth--; ctx.inComponent = saved; }
}

function execPlace(s, scope, ctx) {
  const r = scope.lookup(s.comp);
  if (!r.found || !r.v || r.v.type !== 'component') throw err('E_UNKNOWN_COMPONENT', `Componente desconhecido '${s.comp}'`, s);
  if (s.as.includes('.')) throw err('E_DOTTED_DECL', 'Nome de instância não pode ter ponto', s);
  if (ctx.world.instances.some((i) => i.name === s.as)) throw err('E_DUP_INSTANCE', `Instância '${s.as}' já existe`, s);
  const c = r.v;
  const args = s.args.map((a) => evalExpr(a, scope, ctx));
  if (args.length !== c.params.length) throw err('E_ARITY', `${s.comp} espera ${c.params.length} argumento(s), recebeu ${args.length}`, s);
  const at = evalPoint(s.at, scope, ctx);
  const rotate = s.rotate ? ((evalNum(s.rotate, scope, ctx) % 360) + 360) % 360 : 0;
  if (![0, 90, 180, 270].includes(rotate)) throw err('E_PLACE_ROTATE', 'rotate deve ser 0, 90, 180 ou 270', s);
  if (++ctx.depth > MAX_DEPTH) { ctx.depth = 0; throw err('E_RECURSION', 'Aninhamento de place profundo demais', s); }
  const world = newWorld(s.as);
  const inner = new Scope(c.closure);
  c.params.forEach((p, i) => inner.vars.set(p, args[i]));
  const saved = { world: ctx.world, zone: ctx.zone, inComponent: ctx.inComponent, setRules: ctx.setRules };
  ctx.world = world;
  ctx.zone = [];
  ctx.inComponent = true;
  try { execBlock(c.body, inner, ctx); } finally {
    ctx.world = saved.world; ctx.zone = saved.zone; ctx.inComponent = saved.inComponent; ctx.setRules = saved.setRules; ctx.depth--;
  }
  const inst = { name: s.as, component: s.comp, at, rotate, mirror: s.mirror || null, world, zone: [...ctx.zone, s.as].join('.'), line: s.line };
  ctx.world.instances.push(inst);
  ctx.world.count += world.count;
}

function execLevel(s, scope, ctx) {
  if (ctx.inLevel != null) throw err('E_LEVEL_NESTED', 'level não pode ser aninhado', s);
  const n = evalNum(s.n, scope, ctx, 'número do pavimento');
  const world = newWorld('');
  const savedWorld = ctx.world;
  ctx.world = world;
  ctx.inLevel = n;
  const storey = {
    n, name: s.name ? evalStr(s.name, scope, ctx) : null,
    height: s.height ? evalNum(s.height, scope, ctx) : null, slab: s.slab ? evalNum(s.slab, scope, ctx) : null,
    clear: s.clear ? evalNum(s.clear, scope, ctx) : null, world, line: s.line, col: s.col,
  };
  try { execBlock(s.body, new Scope(scope), ctx); } finally { ctx.world = savedWorld; ctx.inLevel = null; }
  ctx.storeys.push(storey);
}

const NON_DRAWABLE = ['setting', 'theme', 'style', 'schedule', 'notes', 'site', 'axes', 'show'];
function execImport(s, scope, ctx) {
  const path = evalStr(s.path, scope, ctx);
  const resolved = resolvePath(ctx.path, path);
  const mod = ctx.modules.get(resolved);
  if (!mod) throw err('E_IMPORT', `Não foi possível importar '${path}' (procurado em ${resolved})`, s);
  if (mod.diagnostics && mod.diagnostics.length) {
    for (const d of mod.diagnostics) ctx.diags.push({ ...d, severity: d.severity, message: `[${resolved}] ${d.message}`, line: s.line, col: s.col });
  }
  if (s.as) {
    const body = mod.ast.body.filter((st) => !NON_DRAWABLE.includes(st.k));
    const modScope = new Scope(null);
    scope.vars.set(s.as, { type: 'component', name: s.as, params: [], body, closure: new Scope(ctx.importerPlanScope, modScope), module: resolved });
    return;
  }
  // avalia let/função/componente do módulo no seu próprio escopo
  const modScope = new Scope(null);
  const savedPath = ctx.path;
  ctx.path = resolved;
  try {
    for (const st of mod.ast.body) {
      if (['let', 'letfn', 'component', 'import'].includes(st.k)) execStmt(st, modScope, ctx);
    }
  } finally { ctx.path = savedPath; }
  const names = s.names.length ? s.names : [...modScope.vars.keys()];
  for (const n of names) {
    if (!modScope.vars.has(n)) throw err('E_IMPORT_NAME', `'${n}' não existe em ${path}`, s);
    const v = modScope.vars.get(n);
    if (v && v.type === 'component') {
      scope.vars.set(n, { ...v, closure: new Scope(ctx.importerPlanScope, v.closure) });
    } else scope.vars.set(n, v);
  }
}

export function resolvePath(from, rel) {
  if (rel.startsWith('/')) return rel.slice(1);
  const base = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
  const parts = (base + rel).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}
