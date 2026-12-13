// ArchLang — parser (descendente recursivo) → AST
import { lex, ArchError } from './lexer.js';

const ROOM_DIRS = ['right-of', 'left-of', 'below', 'above'];
const DOOR_KINDS = ['hinged', 'sliding', 'barn', 'bifold', 'pocket', 'garage', 'double', 'glazed_sliding'];
const WINDOW_KINDS = ['fixed', 'casement', 'tilt', 'tilt_turn', 'sliding'];
const OUTDOOR_KINDS = ['lawn', 'planting', 'paving', 'deck', 'gravel', 'water', 'driveway', 'patio', 'balcony', 'sand', 'soil'];
const FENCE_KINDS = ['picket', 'panel', 'post'];
const ROUTE_KINDS = ['ped', 'veh', 'fire', 'service'];

export const STATEMENT_KEYWORDS = [
  'plan', 'units', 'grid', 'paper', 'scale', 'north', 'dims', 'accTitle', 'accDescr', 'height', 'datum',
  'sheet', 'title', 'theme', 'style', 'legend', 'schedule', 'notes', 'site', 'axes', 'show', 'let', 'for',
  'if', 'while', 'set', 'import', 'component', 'place', 'zone', 'level', 'strip', 'wall', 'walls', 'room',
  'door', 'window', 'opening', 'furniture', 'dim', 'column', 'stair', 'elevator', 'escalator', 'roof',
  'void', 'outdoor', 'fence', 'section', 'route', 'keep',
];

export function parse(src) {
  const p = new Parser(lex(src));
  return p.parseProgram();
}

export function parseExpression(src, line, col) {
  const p = new Parser(lex(src, line, col));
  const e = p.parseExpr();
  return e;
}

class Parser {
  constructor(toks) {
    this.toks = toks;
    this.p = 0;
    this.diagnostics = [];
  }

  // ---------- helpers ----------
  peek(k = 0) { return this.toks[Math.min(this.p + k, this.toks.length - 1)]; }
  next() { const t = this.toks[this.p]; if (this.p < this.toks.length - 1) this.p++; return t; }
  isId(v, k = 0) { const t = this.peek(k); return t.t === 'id' && (v === undefined || (Array.isArray(v) ? v.includes(t.v) : t.v === v)); }
  isOp(v, k = 0) { const t = this.peek(k); return t.t === 'op' && (v === undefined || t.v === v); }
  eof() { return this.peek().t === 'eof'; }
  err(msg, t = this.peek(), code = 'E_PARSE', fix = null) { throw new ArchError(code, msg, t, fix); }
  loc(t = this.peek()) { return { line: t.line, col: t.col }; }
  expectId(v) {
    const t = this.peek();
    if (t.t !== 'id' || (v !== undefined && (Array.isArray(v) ? !v.includes(t.v) : t.v !== v))) {
      this.err(v ? `Esperado '${Array.isArray(v) ? v.join('|') : v}', encontrado ${describeTok(t)}` : `Esperado identificador, encontrado ${describeTok(t)}`);
    }
    return this.next().v;
  }
  expectOp(v) {
    const t = this.peek();
    if (t.t !== 'op' || t.v !== v) this.err(`Esperado '${v}', encontrado ${describeTok(t)}`);
    return this.next();
  }
  acceptId(v) { if (this.isId(v)) { return this.next().v; } return null; }
  acceptOp(v) { if (this.isOp(v)) { this.next(); return true; } return false; }
  // fim de cláusulas: nova linha, '}' ou EOF
  endOfClauses() { const t = this.peek(); return t.t === 'eof' || t.nl || (t.t === 'op' && t.v === '}'); }
  expectStr() {
    const t = this.peek();
    if (t.t !== 'str') this.err(`Esperado texto entre aspas, encontrado ${describeTok(t)}`);
    this.next();
    return this.strNode(t);
  }
  strNode(t) {
    const parts = t.v.map((pt) => (pt.text !== undefined ? { text: pt.text } : { expr: parseExpression(pt.expr, pt.line, pt.col) }));
    return { k: 'str', parts, line: t.line, col: t.col };
  }

  skipStatement(startDepth = 0) {
    // avança até a próxima linha (mantendo balanço de chaves)
    let depth = 0;
    this.next();
    while (!this.eof()) {
      const t = this.peek();
      if (depth === 0 && t.nl) break;
      if (t.t === 'op' && t.v === '{') depth++;
      if (t.t === 'op' && t.v === '}') { if (depth === 0) break; depth--; }
      this.next();
    }
  }

  // ---------- program ----------
  parseProgram() {
    const body = [];
    let title = null;
    let planLoc = null;
    const pre = [];
    while (!this.eof()) {
      if (this.isId('plan')) {
        const t = this.next();
        planLoc = this.loc(t);
        title = this.peek().t === 'str' ? this.expectStr() : null;
        const b = this.parseBlock();
        body.push(...b);
      } else {
        const s = this.parseStatementSafe();
        if (s) pre.push(s);
      }
    }
    return { k: 'program', title, planLoc, body: [...pre, ...body], diagnostics: this.diagnostics, hasPlan: !!planLoc };
  }

  parseBlock() {
    this.expectOp('{');
    const out = [];
    while (!this.eof() && !this.isOp('}')) {
      const s = this.parseStatementSafe();
      if (s) out.push(s);
    }
    this.expectOp('}');
    return out;
  }

  parseStatementSafe() {
    const start = this.p;
    try {
      return this.parseStatement();
    } catch (e) {
      if (!(e instanceof ArchError)) throw e;
      this.diagnostics.push({ severity: 'error', code: e.code, message: e.message, line: e.line, col: e.col, fix: e.fix });
      if (this.p === start) this.skipStatement();
      else {
        // pula o resto da linha
        while (!this.eof() && !this.peek().nl && !this.isOp('}')) {
          if (this.isOp('{')) { this.skipBraces(); continue; }
          this.next();
        }
      }
      return null;
    }
  }

  skipBraces() {
    let depth = 0;
    do {
      if (this.isOp('{')) depth++;
      else if (this.isOp('}')) depth--;
      this.next();
    } while (!this.eof() && depth > 0);
  }

  parseStatement() {
    const t = this.peek();
    if (t.t === 'op' && t.v === ';') { this.next(); return null; }
    if (t.t !== 'id') this.err(`Declaração inesperada: ${describeTok(t)}`);
    const L = this.loc(t);
    const kw = t.v;
    const fn = this['st_' + kw];
    if (fn && !this.isOp('=', 1)) {
      const node = fn.call(this);
      if (node) { node.line = node.line || L.line; node.col = node.col || L.col; }
      return node;
    }
    // reatribuição: NAME = expr
    if (this.isOp('=', 1)) {
      this.next(); this.next();
      return { k: 'assign', name: kw, value: this.parseExpr(), ...L };
    }
    // chamada de componente inline: name(args)
    if (this.isOp('(', 1)) {
      this.next();
      const args = this.parseArgs();
      return { k: 'call', name: kw, args, ...L };
    }
    this.err(`Declaração desconhecida '${kw}'`, t, 'E_UNKNOWN_STATEMENT');
  }

  parseArgs() {
    this.expectOp('(');
    const args = [];
    while (!this.isOp(')')) {
      args.push(this.parseExpr());
      if (!this.acceptOp(',')) break;
    }
    this.expectOp(')');
    return args;
  }

  // ---------- expressions ----------
  parseExpr(opts = {}) { return this.parseOr(opts); }
  parseOr(o) {
    let l = this.parseAnd(o);
    while (this.isOp('||')) { const t = this.next(); l = { k: 'bin', op: '||', l, r: this.parseAnd(o), line: t.line, col: t.col }; }
    return l;
  }
  parseAnd(o) {
    let l = this.parseEq(o);
    while (this.isOp('&&')) { const t = this.next(); l = { k: 'bin', op: '&&', l, r: this.parseEq(o), line: t.line, col: t.col }; }
    return l;
  }
  parseEq(o) {
    let l = this.parseCmp(o);
    while (this.isOp('==') || this.isOp('!=')) { const t = this.next(); l = { k: 'bin', op: t.v, l, r: this.parseCmp(o), line: t.line, col: t.col }; }
    return l;
  }
  parseCmp(o) {
    let l = this.parseRange(o);
    while (this.isOp('<') || this.isOp('>') || this.isOp('<=') || this.isOp('>=')) {
      const t = this.next(); l = { k: 'bin', op: t.v, l, r: this.parseRange(o), line: t.line, col: t.col };
    }
    return l;
  }
  parseRange(o) {
    let l = this.parseAdd(o);
    if (this.isOp('..')) { const t = this.next(); l = { k: 'range', lo: l, hi: this.parseAdd(o), line: t.line, col: t.col }; }
    return l;
  }
  parseAdd(o) {
    let l = this.parseMul(o);
    while (this.isOp('+') || this.isOp('-')) { const t = this.next(); l = { k: 'bin', op: t.v, l, r: this.parseMul(o), line: t.line, col: t.col }; }
    return l;
  }
  parseMul(o) {
    let l = this.parseUnary(o);
    while (this.isOp('*') || this.isOp('/') || (this.isOp('%') && !o.stopPercent)) {
      const t = this.next(); l = { k: 'bin', op: t.v, l, r: this.parseUnary(o), line: t.line, col: t.col };
    }
    return l;
  }
  parseUnary(o) {
    if (this.isOp('-') || this.isOp('+') || this.isOp('!')) {
      const t = this.next();
      return { k: 'un', op: t.v, e: this.parseUnary(o), line: t.line, col: t.col };
    }
    return this.parsePostfix(o);
  }
  parsePostfix(o) {
    let e = this.parsePrimary(o);
    for (;;) {
      if (this.isOp('(') && !this.peek().ws && (e.k === 'name')) {
        const t = this.peek();
        const args = this.parseArgs();
        e = { k: 'callx', name: e.name, args, line: t.line, col: t.col };
        continue;
      }
      if (this.isOp('[') && !this.peek().ws) {
        const t = this.next();
        const idx = this.parseExpr();
        this.expectOp(']');
        e = { k: 'index', e, idx, line: t.line, col: t.col };
        continue;
      }
      break;
    }
    return e;
  }
  parsePrimary(o) {
    const t = this.peek();
    if (t.t === 'num') { this.next(); return { k: 'num', v: t.v, line: t.line, col: t.col }; }
    if (t.t === 'str') { this.next(); return this.strNode(t); }
    if (t.t === 'op' && t.v === '(') {
      this.next();
      const e = this.parseExpr();
      this.expectOp(')');
      return e;
    }
    if (t.t === 'op' && t.v === '[') {
      this.next();
      const items = [];
      while (!this.isOp(']')) {
        items.push(this.parseExpr());
        if (!this.acceptOp(',')) break;
      }
      this.expectOp(']');
      return { k: 'arr', items, line: t.line, col: t.col };
    }
    if (t.t === 'id') {
      if (t.v === 'true' || t.v === 'false') { this.next(); return { k: 'bool', v: t.v === 'true', line: t.line, col: t.col }; }
      if (t.v === 'if') {
        this.next();
        const cond = this.parseExpr();
        this.expectOp('{'); const a = this.parseExpr(); this.expectOp('}');
        this.expectId('else');
        let b;
        if (this.isId('if')) b = this.parsePrimary(o);
        else { this.expectOp('{'); b = this.parseExpr(); this.expectOp('}'); }
        return { k: 'ifx', cond, a, b, line: t.line, col: t.col };
      }
      this.next();
      // caminho com ponto (datum): a.b.c  / axis.3
      if (this.isOp('.') && !this.peek().ws) {
        const parts = [t.v];
        while (this.isOp('.') && !this.peek().ws) {
          this.next();
          const q = this.peek();
          if (q.t === 'id' || q.t === 'num') { this.next(); parts.push(String(q.v)); } else this.err('Esperado nome após "."');
        }
        return { k: 'path', parts, line: t.line, col: t.col };
      }
      return { k: 'name', name: t.v, line: t.line, col: t.col };
    }
    this.err(`Expressão esperada, encontrado ${describeTok(t)}`);
  }

  parsePoint() {
    const t = this.expectOp('(');
    const x = this.parseExpr();
    this.expectOp(',');
    const y = this.parseExpr();
    let z = null;
    if (this.acceptOp(',')) z = this.parseExpr();
    this.expectOp(')');
    return z ? [x, y, z] : [x, y];
  }
  parseSize() {
    const w = this.parseExpr();
    if (!this.isId('x')) this.err("Tamanho deve ser escrito como LxA (ex.: 4000x3000)", this.peek(), 'E_PARSE', 'Use 4000x3000 ou (expr) x (expr)');
    this.next();
    const h = this.parseExpr();
    return [w, h];
  }
  parseRef() {
    const t = this.peek();
    if (t.t !== 'id') this.err(`Esperado referência (id), encontrado ${describeTok(t)}`);
    this.next();
    let s = t.v;
    while (this.isOp('.') && !this.peek().ws) {
      this.next();
      const q = this.next();
      s += '.' + q.v;
    }
    return s;
  }
  parseIdClause(node) {
    if (this.isId('id') && this.isOp('=', 1)) {
      this.next(); this.next();
      node.id = this.parseRef();
      return true;
    }
    return false;
  }
  parseVertices(allowClose = false) {
    const verts = [];
    let closed = false;
    for (;;) {
      if (this.isOp('(')) { verts.push({ pt: this.parsePoint() }); continue; }
      if (this.isId('arc')) {
        const t = this.next();
        const pt = this.parsePoint();
        this.expectId('radius');
        const r = this.parseExpr();
        const v = { pt, arc: true, r, cw: false, major: false, line: t.line, col: t.col };
        for (;;) {
          if (this.acceptId('cw')) { v.cw = true; continue; }
          if (this.acceptId('ccw')) { v.cw = false; continue; }
          if (this.acceptId('major')) { v.major = true; continue; }
          break;
        }
        verts.push(v);
        continue;
      }
      if (allowClose && this.isId('close')) { this.next(); closed = true; continue; }
      break;
    }
    return { verts, closed };
  }

  // posição ao longo de uma parede / aresta
  parsePos() {
    if (this.acceptId('center')) return { k: 'center' };
    if (this.isId('corner')) { this.next(); return { k: 'corner', ref: this.parseRef() }; }
    if (this.isId('axis') && !(this.isOp('.', 1) && !this.peek(1).ws)) {
      this.next();
      const t = this.next();
      return { k: 'axis', label: String(t.v) };
    }
    const e = this.parseExpr({ stopPercent: true });
    if (this.acceptOp('%')) return { k: 'pct', e };
    if (this.isId('from')) {
      this.next();
      if (this.acceptId('start')) return { k: 'from', e, from: 'start' };
      if (this.acceptId('end')) return { k: 'from', e, from: 'end' };
      return { k: 'from', e, from: 'datum', ref: this.parseRef() };
    }
    return { k: 'abs', e };
  }

  // ---------- statements ----------
  st_plan() { this.next(); if (this.peek().t === 'str') this.expectStr(); return { k: 'nested_plan', body: this.parseBlock() }; }
  st_units() { this.next(); return { k: 'setting', name: 'units', value: this.expectId() }; }
  st_grid() { this.next(); return { k: 'setting', name: 'grid', value: this.parseExpr() }; }
  st_paper() {
    this.next();
    const size = this.expectId(['A4', 'A3', 'A2', 'A1', 'A0']);
    const orient = this.acceptId(['landscape', 'portrait']) || 'landscape';
    return { k: 'setting', name: 'paper', value: { size, orient } };
  }
  st_scale() {
    this.next();
    const a = this.parseExpr({});
    let b = null;
    if (this.acceptOp(':')) b = this.parseExpr();
    const hidden = !!this.acceptId('hidden');
    return { k: 'setting', name: 'scale', value: { a, b, hidden } };
  }
  st_north() {
    this.next();
    let dir = null, deg = null;
    if (this.isId(['up', 'down', 'left', 'right'])) dir = this.next().v;
    else deg = this.parseExpr();
    const hidden = !!this.acceptId('hidden');
    return { k: 'setting', name: 'north', value: { dir, deg, hidden } };
  }
  st_dims() {
    this.next();
    this.expectId('auto');
    const scope = this.acceptId(['overall', 'rooms', 'walls', 'all']) || 'all';
    return { k: 'setting', name: 'dimsAuto', value: scope };
  }
  st_accTitle() { this.next(); return { k: 'setting', name: 'accTitle', value: this.expectStr() }; }
  st_accDescr() { this.next(); return { k: 'setting', name: 'accDescr', value: this.expectStr() }; }
  st_height() {
    this.next();
    const v = this.parseExpr();
    let clear = null;
    if (this.acceptId('clear')) clear = this.parseExpr();
    return { k: 'setting', name: 'height', value: { v, clear } };
  }
  st_datum() { this.next(); this.expectId('level'); return { k: 'setting', name: 'datumLevel', value: this.parseExpr() }; }
  st_sheet() {
    this.next();
    this.expectId('text');
    return { k: 'setting', name: 'sheetText', value: this.parseKeyStrBlock() };
  }
  parseKeyStrBlock() {
    this.expectOp('{');
    const out = {};
    while (!this.isOp('}') && !this.eof()) {
      const key = this.expectId();
      out[key] = this.expectStr();
      this.acceptOp(',');
    }
    this.expectOp('}');
    return out;
  }
  st_title() {
    this.next();
    if (this.acceptId('hidden')) return { k: 'setting', name: 'titleHidden', value: true };
    return { k: 'setting', name: 'title', value: this.parseKeyStrBlock() };
  }
  parseKeyValueBlock() {
    this.expectOp('{');
    const out = {};
    while (!this.isOp('}') && !this.eof()) {
      const key = this.expectId();
      this.acceptOp(':');
      out[key] = this.parseExpr();
      this.acceptOp(',');
      this.acceptOp(';');
    }
    this.expectOp('}');
    return out;
  }
  st_theme() {
    this.next();
    const node = { k: 'theme', name: null, from: null, keys: {} };
    if (this.isId() && !this.isId('from')) node.name = this.next().v;
    if (this.acceptId('from')) node.from = this.expectStr();
    if (this.isOp('{')) node.keys = this.parseKeyValueBlock();
    return node;
  }
  st_style() {
    this.next();
    const kind = this.expectId();
    return { k: 'style', kind, keys: this.parseKeyValueBlock() };
  }
  st_legend() { this.next(); return { k: 'setting', name: 'legend', value: this.acceptId('all') ? 'all' : true }; }
  st_schedule() {
    this.next();
    const items = [];
    while (this.isId(['rooms', 'openings', 'outdoor'])) {
      const w = this.next().v;
      const it = { what: w };
      if (w === 'rooms' && this.acceptId('net')) it.net = true;
      if (w === 'openings' && this.acceptId('sizes')) it.sizes = true;
      items.push(it);
    }
    if (!items.length) this.err('schedule espera rooms | openings | outdoor');
    return { k: 'schedule', items };
  }
  st_notes() {
    this.next();
    const items = [];
    while (this.peek().t === 'str') items.push(this.expectStr());
    return { k: 'notes', items };
  }
  st_site() {
    this.next();
    this.expectOp('{');
    const node = { k: 'site' };
    while (!this.isOp('}') && !this.eof()) {
      const key = this.expectId(['street', 'hemisphere', 'boundary', 'ground', 'datum', 'terrain']);
      if (key === 'street') node.street = this.expectId(['north', 'south', 'east', 'west']);
      else if (key === 'hemisphere') node.hemisphere = this.expectId(['north', 'south']);
      else if (key === 'boundary') node.boundary = this.parseVertices().verts;
      else if (key === 'ground') node.ground = this.parseExpr();
      else if (key === 'datum') { node.datum = this.parseExpr(); if (this.peek().t === 'str') node.datumSystem = this.expectStr(); }
      else if (key === 'terrain') {
        this.expectOp('{');
        node.terrain = [];
        while (this.acceptId('tri')) node.terrain.push([this.parsePoint(), this.parsePoint(), this.parsePoint()]);
        this.expectOp('}');
      }
    }
    this.expectOp('}');
    return node;
  }
  st_axes() {
    this.next();
    this.expectOp('{');
    const node = { k: 'axes', x: [], y: [] };
    while (!this.isOp('}') && !this.eof()) {
      const which = this.expectId(['x', 'y']);
      this.expectId('at');
      do { node[which].push(this.parseExpr()); } while (this.acceptOp(','));
    }
    this.expectOp('}');
    return node;
  }
  st_show() {
    this.next();
    const what = this.expectId();
    const items = [];
    while (!this.endOfClauses() && this.isId()) items.push(this.next().v);
    return { k: 'show', what, items };
  }
  st_let() {
    this.next();
    const name = this.expectId();
    if (this.isOp('(')) {
      this.next();
      const params = [];
      while (!this.isOp(')')) { params.push(this.expectId()); if (!this.acceptOp(',')) break; }
      this.expectOp(')');
      this.expectOp('=');
      return { k: 'letfn', name, params, body: this.parseExpr() };
    }
    this.expectOp('=');
    return { k: 'let', name, value: this.parseExpr() };
  }
  st_for() {
    this.next();
    const v = this.expectId();
    this.expectId('in');
    const iter = this.parseExpr();
    return { k: 'for', v, iter, body: this.parseBlock() };
  }
  st_if() {
    this.next();
    const cond = this.parseExpr();
    const then = this.parseBlock();
    let els = null;
    if (this.isId('else')) {
      this.next();
      if (this.isId('if')) { const n = this.peek(); const s = this.st_if(); s.line = n.line; s.col = n.col; els = [s]; }
      else els = this.parseBlock();
    }
    return { k: 'if', cond, then, els };
  }
  st_while() {
    this.next();
    const cond = this.parseExpr();
    return { k: 'while', cond, body: this.parseBlock() };
  }
  st_set() {
    this.next();
    const kind = this.expectId();
    this.expectOp('(');
    const attrs = {};
    while (!this.isOp(')')) {
      const key = this.expectId();
      this.expectOp(':');
      if (this.isId() && !this.isOp('(', 1)) attrs[key] = { k: 'word', v: this.next().v };
      else attrs[key] = this.parseExpr();
      if (!this.acceptOp(',')) break;
    }
    this.expectOp(')');
    return { k: 'set', kind, attrs };
  }
  st_import() {
    this.next();
    const path = this.expectStr();
    if (this.acceptId('as')) return { k: 'import', path, as: this.expectId() };
    const names = [];
    if (this.acceptOp(':')) {
      do { if (this.isId()) names.push(this.next().v); } while (this.acceptOp(',') || (this.isId() && !this.peek().nl));
    }
    return { k: 'import', path, names };
  }
  st_component() {
    this.next();
    const name = this.expectId();
    const params = [];
    if (this.acceptOp('(')) {
      while (!this.isOp(')')) { params.push(this.expectId()); if (!this.acceptOp(',')) break; }
      this.expectOp(')');
    }
    return { k: 'component', name, params, body: this.parseBlock() };
  }
  st_place() {
    this.next();
    const comp = this.expectId();
    const args = this.isOp('(') ? this.parseArgs() : [];
    this.expectId('as');
    const as = this.expectId();
    this.expectId('at');
    const at = this.parsePoint();
    const node = { k: 'place', comp, args, as, at, rotate: null, mirror: null };
    while (!this.endOfClauses()) {
      if (this.acceptId('rotate')) node.rotate = this.parseExpr();
      else if (this.acceptId('mirror')) node.mirror = this.expectId(['x', 'y']);
      else this.err(`Cláusula inesperada em place: ${describeTok(this.peek())}`);
    }
    return node;
  }
  st_zone() {
    this.next();
    const id = this.expectId();
    const label = this.peek().t === 'str' ? this.expectStr() : null;
    return { k: 'zone', id, label, body: this.parseBlock() };
  }
  st_level() {
    this.next();
    const n = this.parseExpr();
    const node = { k: 'level', n, name: null, height: null, slab: null, clear: null };
    if (this.peek().t === 'str') node.name = this.expectStr();
    for (;;) {
      if (this.acceptId('height')) node.height = this.parseExpr();
      else if (this.acceptId('slab')) node.slab = this.parseExpr();
      else if (this.acceptId('clear')) node.clear = this.parseExpr();
      else break;
    }
    node.body = this.parseBlock();
    return node;
  }
  st_strip() {
    this.next();
    const dir = this.expectId(['right', 'left', 'down', 'up']);
    this.expectId('at');
    const at = this.parsePoint();
    const node = { k: 'strip', dir, at, gap: null, cross: null };
    for (;;) {
      if (this.acceptId('gap')) node.gap = this.parseExpr();
      else if (this.acceptId('height') || this.acceptId('width')) node.cross = this.parseExpr();
      else break;
    }
    this.expectOp('{');
    node.rooms = [];
    while (!this.isOp('}') && !this.eof()) {
      const t = this.peek();
      this.expectId('room');
      const r = { k: 'room', form: 'strip', line: t.line, col: t.col, uses: [] };
      this.parseIdClause(r);
      while (!this.endOfClauses()) {
        if (this.parseIdClause(r)) continue;
        if (this.acceptId('size')) {
          const main = this.parseExpr();
          let cross = null;
          if (this.isId('x')) { this.next(); cross = this.parseExpr(); }
          r.stripSize = [main, cross];
        } else if (this.acceptId('label')) r.label = this.expectStr();
        else if (this.acceptId('uses')) r.uses = this.parseUses();
        else if (this.acceptId('floor')) r.floor = this.expectId();
        else this.err(`Cláusula inesperada em room: ${describeTok(this.peek())}`);
      }
      node.rooms.push(r);
    }
    this.expectOp('}');
    return node;
  }

  parseUses() {
    const out = [];
    const stop = ['label', 'uses', 'floor', 'size', 'align', 'gap', 'id', 'at'];
    while (!this.endOfClauses() && this.isId() && !stop.includes(this.peek().v)) out.push(this.next().v);
    return out;
  }

  st_wall() {
    const t = this.next();
    const node = { k: 'wall', id: null, category: null, line: t.line, col: t.col };
    this.parseIdClause(node);
    node.category = this.expectId();
    this.parseIdClause(node);
    while (!this.isOp('{') && !this.endOfClauses()) {
      if (this.parseIdClause(node)) continue;
      if (this.acceptId('thickness')) node.thickness = this.parseExpr();
      else if (this.acceptId('material')) {
        node.material = this.expectId();
        for (;;) {
          if (this.acceptId('scale')) node.matScale = this.parseExpr();
          else if (this.acceptId('angle')) node.matAngle = this.parseExpr();
          else break;
        }
      } else if (this.acceptId('height')) node.height = this.parseExpr();
      else if (this.acceptId('status')) node.status = this.expectId(['existing', 'demolish', 'new']);
      else if (this.acceptId('retaining')) node.retaining = this.expectId(['left', 'right']);
      else if (this.acceptId('between')) {
        node.between = [this.parseRef()];
        this.expectId('and');
        node.between.push(this.parseRef());
      } else if (this.acceptId('around')) {
        node.around = [];
        if (this.acceptOp('[')) {
          while (!this.isOp(']')) { node.around.push(this.parseRef()); this.acceptOp(','); }
          this.expectOp(']');
        }
      } else this.err(`Cláusula inesperada em wall: ${describeTok(this.peek())}`);
    }
    if (this.isOp('{')) {
      this.next();
      const { verts, closed } = this.parseVertices(true);
      node.verts = verts;
      node.closed = closed;
      this.expectOp('}');
    }
    if (!node.verts && !node.between && !node.around) this.err('wall precisa de pontos { (x,y) … }, between A and B ou around [...]', t);
    if (node.thickness == null) this.err('wall precisa de thickness <mm>', t, 'E_PARSE', 'Ex.: wall exterior thickness 200 { … }');
    return node;
  }

  st_walls() {
    const t = this.next();
    this.expectId('from');
    this.expectId('rooms');
    const node = { k: 'wallsFromRooms', exterior: null, partition: null, status: null, except: [], open: [], overrides: [], line: t.line, col: t.col };
    while (!this.isOp('{') && !this.endOfClauses()) {
      if (this.acceptId('exterior')) node.exterior = this.parseExpr();
      else if (this.acceptId('partition')) node.partition = this.parseExpr();
      else if (this.acceptId('status')) node.status = this.expectId(['existing', 'demolish', 'new']);
      else if (this.acceptId('material')) node.material = this.expectId();
      else this.err(`Cláusula inesperada em walls from rooms: ${describeTok(this.peek())}`);
    }
    if (this.isOp('{')) {
      this.next();
      while (!this.isOp('}') && !this.eof()) {
        const s = this.peek();
        if (this.acceptId('except')) {
          while (this.isId() && !this.isId(['open', 'between', 'except'])) node.except.push(this.parseRef());
        } else if (this.acceptId('open')) {
          const o = { line: s.line, col: s.col };
          this.parseIdClause(o);
          this.expectId('between');
          o.a = this.parseRef(); this.expectId('and'); o.b = this.parseRef();
          if (this.acceptId('width')) o.width = this.parseExpr();
          node.open.push(o);
        } else if (this.acceptId('between')) {
          const o = { line: s.line, col: s.col };
          o.a = this.parseRef(); this.expectId('and'); o.b = this.parseRef();
          this.expectId('thickness');
          o.thickness = this.parseExpr();
          node.overrides.push(o);
        } else this.err(`Esperado except | open | between, encontrado ${describeTok(this.peek())}`);
      }
      this.expectOp('}');
    }
    if (node.exterior == null) node.exterior = { k: 'num', v: 200 };
    if (node.partition == null) node.partition = { k: 'num', v: 100 };
    return node;
  }

  st_room() {
    const t = this.next();
    const node = { k: 'room', id: null, uses: [], line: t.line, col: t.col };
    this.parseIdClause(node);
    // forma
    if (this.acceptId('at')) { node.form = 'rect'; node.at = this.parsePoint(); }
    else if (this.isId(ROOM_DIRS)) {
      node.form = 'rel';
      node.rel = { dir: this.next().v, ref: this.parseRef(), align: null, gap: null };
    } else if (this.acceptId('polygon')) { node.form = 'poly'; node.verts = this.parseVertices().verts; }
    else if (this.acceptId('circle')) {
      node.form = 'circle';
      this.expectId('at');
      node.center = this.parsePoint();
      this.expectId('radius');
      node.radius = this.parseExpr();
    } else this.err('room espera at (x,y) size LxA | right-of/left-of/below/above <id> | polygon | circle', this.peek(), 'E_PARSE');
    while (!this.endOfClauses()) {
      if (this.parseIdClause(node)) continue;
      if (this.acceptId('size')) node.size = this.parseSize();
      else if (this.acceptId('label')) {
        node.label = this.expectStr();
        if (this.isId('at') && this.isOp('(', 1)) { this.next(); node.labelAt = this.parsePoint(); }
      } else if (this.acceptId('uses')) node.uses = this.parseUses();
      else if (this.acceptId('floor')) node.floor = this.expectId();
      else if (node.form === 'rel' && this.acceptId('align')) node.rel.align = this.expectId();
      else if (node.form === 'rel' && this.acceptId('gap')) node.rel.gap = this.parseExpr();
      else this.err(`Cláusula inesperada em room: ${describeTok(this.peek())}`);
    }
    if ((node.form === 'rect' || node.form === 'rel') && !node.size) this.err('room precisa de size LxA', t, 'E_PARSE', 'Ex.: room at (0,0) size 4000x3000');
    return node;
  }

  parseOpening(type) {
    const t = this.next();
    const node = { k: 'opening', type, id: null, kind: null, line: t.line, col: t.col };
    const kinds = type === 'door' ? DOOR_KINDS : type === 'window' ? WINDOW_KINDS : [];
    this.parseIdClause(node);
    if (this.isId(kinds)) node.kind = this.next().v;
    this.parseIdClause(node);
    // placement
    if (this.acceptId('at')) node.place = { k: 'at', pt: this.parsePoint() };
    else if (this.acceptId('on')) {
      node.place = { k: 'on', ref: this.parseRef(), pos: null };
      if (this.acceptId('at')) node.place.pos = this.parsePos();
    } else if (this.acceptId('between')) {
      const a = this.parseRef();
      this.expectId('and');
      const b = this.parseRef();
      node.place = { k: 'between', a, b, pos: null };
      if (this.acceptId('at')) node.place.pos = this.parsePos();
    } else this.err(`${type} espera at (x,y) | on <parede|cômodo.borda> at <pos> | between A and B at <pos>`);
    while (!this.endOfClauses()) {
      if (this.parseIdClause(node)) continue;
      if (this.isId(kinds) && !node.kind) { node.kind = this.next().v; continue; }
      if (this.acceptId('width')) node.width = this.parseExpr();
      else if (this.acceptId('wall')) node.wall = this.parseRef();
      else if (this.acceptId('hinge')) {
        if (this.acceptId('near')) node.hinge = this.expectId(['start', 'end']) === 'start' ? 'left' : 'right';
        else node.hinge = this.expectId(['left', 'right']);
      } else if (this.acceptId('swing')) {
        const w = this.expectId(['in', 'out', 'inward', 'outward', 'into']);
        node.swing = w === 'into' ? { into: this.parseRef() } : w;
      } else if (this.acceptId('slide')) node.slide = this.expectId(['left', 'right']);
      else if (this.acceptId('open')) node.open = this.parseExpr();
      else if (this.acceptId('head')) node.head = this.parseExpr();
      else if (this.acceptId('sill')) node.sill = this.parseExpr();
      else this.err(`Cláusula inesperada em ${type}: ${describeTok(this.peek())}`);
    }
    if (!node.width) this.err(`${type} precisa de width <mm>`, t, 'E_PARSE', 'Ex.: width 900');
    return node;
  }
  st_door() { return this.parseOpening('door'); }
  st_window() { return this.parseOpening('window'); }
  st_opening() { return this.parseOpening('opening'); }

  st_furniture() {
    const t = this.next();
    const node = { k: 'furniture', id: null, line: t.line, col: t.col };
    this.parseIdClause(node);
    node.category = this.expectId();
    this.parseIdClause(node);
    // placement
    if (this.acceptId('at')) node.place = { k: 'at', pt: this.parsePoint() };
    else if (this.acceptId('against')) {
      if (this.acceptId('wall')) node.place = { k: 'againstWall', ref: this.parseRef() };
      else node.place = { k: 'againstEdge', ref: this.parseRef() };
    } else if (this.acceptId('in')) {
      node.place = { k: 'in', room: this.parseRef() };
      if (this.acceptId('centered')) node.place.centered = true;
      else if (this.acceptId('anchor')) {
        node.place.anchor = this.expectId(['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right']);
      } else node.place.centered = true;
    } else this.err('furniture espera at (x,y) | against wall <id> | against <cômodo>.<borda> | in <cômodo> centered|anchor …');
    while (!this.endOfClauses()) {
      if (this.parseIdClause(node)) continue;
      if (this.acceptId('size')) node.size = this.parseSize();
      else if (this.acceptId('label')) node.label = this.expectStr();
      else if (this.acceptId('rotate')) node.rotate = this.parseExpr();
      else if (this.acceptId('facing')) node.facing = this.parseRef();
      else if (this.acceptId('mirror')) node.mirror = true;
      else if (this.acceptId('flush')) node.flush = true;
      else if (this.acceptId('inset')) node.inset = this.parseExpr();
      else if (this.acceptId('offset')) node.offset = this.parseExpr();
      else if (this.acceptId('side')) node.side = this.expectId(['left', 'right']);
      else if (this.acceptId('segment')) {
        if (this.acceptId('containing')) node.segment = { containing: this.parseRef() };
        else if (this.isId(['north', 'south', 'east', 'west'])) node.segment = { dir: this.next().v };
        else node.segment = { n: this.parseExpr() };
      } else if (this.acceptId('clear')) {
        const which = this.expectId(['front', 'sides']);
        node['clear_' + which] = this.parseExpr();
      } else if (this.acceptId('in')) node.inRoom = this.parseRef();
      else this.err(`Cláusula inesperada em furniture: ${describeTok(this.peek())}`);
    }
    return node;
  }

  st_dim() {
    const t = this.next();
    const node = { k: 'dim', mode: null, line: t.line, col: t.col };
    if (this.acceptId('radius')) {
      node.mode = 'radius'; node.ref = this.parseRef();
      if (this.acceptId('segment')) node.segment = this.parseExpr();
    } else if (this.acceptId('diameter')) {
      node.mode = 'diameter'; node.ref = this.parseRef();
    } else {
      if (this.isId(['faces', 'clear'])) node.mode = this.next().v;
      node.a = this.parsePoint();
      this.expectOp('->');
      node.b = this.parsePoint();
    }
    while (!this.endOfClauses()) {
      if (this.acceptId('offset')) node.offset = this.parseExpr();
      else if (this.acceptId('text')) node.text = this.expectStr();
      else this.err(`Cláusula inesperada em dim: ${describeTok(this.peek())}`);
    }
    return node;
  }

  simpleRect(kind, extra = {}) {
    const t = this.next();
    const node = { k: kind, id: null, line: t.line, col: t.col };
    this.parseIdClause(node);
    while (!this.endOfClauses() && !this.isOp('{')) {
      if (this.parseIdClause(node)) continue;
      if (this.acceptId('at')) node.at = this.parsePoint();
      else if (this.acceptId('size')) node.size = this.parseSize();
      else if (extra.dir && this.acceptId('dir')) node.dir = this.expectId(['up', 'down']);
      else if (extra.width && this.acceptId('width')) node.width = this.parseExpr();
      else this.err(`Cláusula inesperada em ${kind}: ${describeTok(this.peek())}`);
    }
    return node;
  }
  st_column() { const n = this.simpleRect('column'); if (!n.at || !n.size) this.err('column precisa de at (x,y) size LxA'); return n; }
  st_elevator() { const n = this.simpleRect('elevator'); if (!n.at || !n.size) this.err('elevator precisa de at (x,y) size LxA'); return n; }
  st_escalator() { return this.simpleRect('escalator', { dir: true }); }
  st_stair() {
    const node = this.simpleRect('stair', { dir: true, width: true });
    if (this.isOp('{')) {
      this.next();
      node.pieces = [];
      while (!this.isOp('}') && !this.eof()) {
        const s = this.peek();
        const kind = this.expectId(['flight', 'landing']);
        const piece = { kind, line: s.line, col: s.col };
        while (!this.endOfClauses()) {
          if (this.acceptId('at')) piece.at = this.parsePoint();
          else if (this.acceptId('size')) piece.size = this.parseSize();
          else if (this.acceptId('winders')) piece.winders = this.parseExpr();
          else this.err(`Cláusula inesperada em ${kind}: ${describeTok(this.peek())}`);
        }
        node.pieces.push(piece);
      }
      this.expectOp('}');
    } else if (!node.at || !node.size) this.err('stair precisa de at (x,y) size LxA dir up|down, ou de peças { flight … landing … }');
    if (!node.dir) node.dir = 'up';
    return node;
  }
  st_roof() {
    const t = this.next();
    const node = { k: 'roof', line: t.line, col: t.col };
    if (this.acceptId('overhang')) {
      node.overhang = this.parseExpr();
      if (this.acceptId('wall')) node.wall = this.parseRef();
    } else if (this.acceptId('polygon')) node.verts = this.parseVertices().verts;
    else this.err('roof espera overhang <mm> | polygon (x,y)…');
    return node;
  }
  parseRail() {
    const out = [];
    while (!this.endOfClauses() && (this.isId(['top', 'bottom', 'left', 'right', 'all', 'none']) || this.peek().t === 'num')) {
      out.push(String(this.next().v));
    }
    return out;
  }
  st_void() {
    const t = this.next();
    const node = { k: 'void', id: null, line: t.line, col: t.col };
    this.parseIdClause(node);
    while (!this.endOfClauses()) {
      if (this.parseIdClause(node)) continue;
      if (this.acceptId('at')) node.at = this.parsePoint();
      else if (this.acceptId('size')) node.size = this.parseSize();
      else if (this.acceptId('polygon')) node.verts = this.parseVertices().verts;
      else if (this.acceptId('rail')) node.rail = this.parseRail();
      else this.err(`Cláusula inesperada em void: ${describeTok(this.peek())}`);
    }
    return node;
  }
  st_outdoor() {
    const t = this.next();
    const node = { k: 'outdoor', id: null, line: t.line, col: t.col };
    this.parseIdClause(node);
    node.kind = this.expectId(OUTDOOR_KINDS);
    this.parseIdClause(node);
    while (!this.endOfClauses()) {
      if (this.parseIdClause(node)) continue;
      if (this.acceptId('at')) node.at = this.parsePoint();
      else if (this.acceptId('size')) node.size = this.parseSize();
      else if (this.acceptId('polygon')) node.verts = this.parseVertices().verts;
      else if (this.acceptId('label')) node.label = this.expectStr();
      else if (this.acceptId('rail')) node.rail = this.parseRail();
      else this.err(`Cláusula inesperada em outdoor: ${describeTok(this.peek())}`);
    }
    if (!node.verts && !(node.at && node.size)) this.err('outdoor precisa de at (x,y) size LxA ou polygon (x,y)…', t);
    return node;
  }
  st_fence() {
    const t = this.next();
    const node = { k: 'fence', id: null, style: 'picket', line: t.line, col: t.col };
    this.parseIdClause(node);
    if (this.isId(FENCE_KINDS)) node.style = this.next().v;
    this.parseIdClause(node);
    this.expectOp('{');
    const { verts, closed } = this.parseVertices(true);
    node.verts = verts; node.closed = closed;
    this.expectOp('}');
    return node;
  }
  st_section() {
    const t = this.next();
    const nt = this.next();
    const node = { k: 'section', name: String(nt.v), line: t.line, col: t.col };
    node.a = this.parsePoint();
    this.expectOp('->');
    node.b = this.parsePoint();
    this.expectId('look');
    node.look = this.expectId(['north', 'south', 'east', 'west']);
    return node;
  }
  st_route() {
    const t = this.next();
    const node = { k: 'route', id: null, line: t.line, col: t.col };
    this.parseIdClause(node);
    node.kind = this.expectId(ROUTE_KINDS);
    node.verts = this.parseVertices().verts;
    if (this.acceptId('label')) node.label = this.expectStr();
    return node;
  }
  parseDatumTerm() {
    if (this.isId('axis') && !(this.isOp('.', 1) && !this.peek(1).ws)) {
      this.next();
      return { axis: String(this.next().v) };
    }
    return { ref: this.parseRef() };
  }
  st_keep() {
    const t = this.next();
    const node = { k: 'keep', line: t.line, col: t.col, strength: 'hard' };
    const form = this.expectId(['align', 'equal', 'offset', 'min', 'on', 'stacked', 'fixed']);
    node.form = form;
    if (form === 'align') {
      node.terms = [];
      while (!this.endOfClauses() && !this.isId(['hard', 'soft', 'advisory'])) node.terms.push(this.parseDatumTerm());
    } else if (form === 'equal') {
      node.measure = this.expectId(['width', 'depth']);
      node.ids = [];
      while (!this.endOfClauses() && !this.isId(['hard', 'soft', 'advisory'])) node.ids.push(this.parseRef());
    } else if (form === 'offset') {
      node.x = this.parseDatumTerm();
      this.expectId('from');
      node.d = this.parseDatumTerm();
      node.mm = this.parseExpr();
    } else if (form === 'min') {
      this.expectId('clear');
      node.room = this.parseRef();
      node.mm = this.parseExpr();
    } else if (form === 'on') {
      this.expectId('axis');
      node.axis = String(this.next().v);
      node.target = this.parseRef();
    } else if (form === 'stacked') {
      node.target = this.parseRef();
      this.expectId('on');
      this.expectId('levels');
      node.levels = [];
      while (!this.endOfClauses() && !this.isId(['hard', 'soft', 'advisory'])) node.levels.push(this.parseExpr());
    } else if (form === 'fixed') {
      node.d = this.parseDatumTerm();
      this.expectId('at');
      node.mm = this.parseExpr();
    }
    if (this.isId(['hard', 'soft', 'advisory'])) node.strength = this.next().v;
    return node;
  }
}

function describeTok(t) {
  if (t.t === 'eof') return 'fim do arquivo';
  if (t.t === 'str') return 'texto';
  return `'${t.v}'`;
}
