// ArchLang — API de compilação: fonte .arch → SVG por pavimento + modelo (describe) + diagnósticos
import { parse } from './parser.js';
import { evaluate, resolvePath } from './evaluator.js';
import { resolveWorld } from './resolver.js';
import { renderPage } from './render.js';
import { describePlan } from './describe.js';
import { buildTheme, applyStyles } from './themes.js';
import { ArchError } from './lexer.js';
import { bboxOf } from './geometry.js';

export { parse };
export const VERSION = '0.1.0';

/** Lista os caminhos importados (recursivamente no AST). */
export function collectImports(ast) {
  const out = [];
  const walk = (stmts) => {
    for (const s of stmts || []) {
      if (!s) continue;
      if (s.k === 'import' && s.path && s.path.parts) out.push(s.path.parts.map((p) => p.text || '').join(''));
      for (const k of ['body', 'then', 'els']) if (Array.isArray(s[k])) walk(s[k]);
    }
  };
  walk(ast.body);
  return out;
}

/**
 * Carrega (assíncrono) os módulos importados.
 * @param {string} src
 * @param {string} path
 * @param {(path:string)=>Promise<string|null>} fetchFile
 */
export async function loadModules(src, path, fetchFile) {
  const modules = new Map();
  const visit = async (code, p, depth) => {
    if (depth > 16) return;
    let ast;
    try { ast = parse(code); } catch (e) { return; }
    for (const rel of collectImports(ast)) {
      const full = resolvePath(p, rel);
      if (modules.has(full)) continue;
      const text = await fetchFile(full);
      if (text == null) continue;
      let mast;
      try { mast = parse(text); } catch (e) {
        modules.set(full, { ast: { body: [] }, diagnostics: [{ severity: 'error', code: e.code || 'E_PARSE', message: e.message, line: e.line, col: e.col }] });
        continue;
      }
      modules.set(full, { ast: mast, diagnostics: mast.diagnostics });
      await visit(text, full, depth + 1);
    }
  };
  await visit(src, path, 0);
  return modules;
}

/**
 * Compila uma planta.
 * @returns {{ok:boolean, diagnostics:any[], pages:any[], model:any, settings:any, title:string}}
 */
export function compile(src, opts = {}) {
  const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const diagnostics = [];
  let ast;
  try {
    ast = parse(src);
  } catch (e) {
    const d = e instanceof ArchError ? e : { code: 'E_PARSE', message: String(e.message || e), line: 0, col: 0 };
    return { ok: false, diagnostics: [{ severity: 'error', code: d.code, message: d.message, line: d.line, col: d.col }], pages: [], model: null, ms: 0 };
  }
  diagnostics.push(...ast.diagnostics);
  if (!ast.hasPlan && !opts.allowNoPlan) {
    diagnostics.push({ severity: 'warning', code: 'W_NO_PLAN', message: 'O arquivo não tem um bloco plan "…" { … } (tratado como módulo).', line: 1, col: 1 });
  }
  let ev;
  try {
    ev = evaluate(ast, { modules: opts.modules || new Map(), path: opts.path || 'main.arch' });
  } catch (e) {
    diagnostics.push({ severity: 'error', code: e.code || 'E_EVAL', message: e.message, line: e.line || 0, col: e.col || 0 });
    return { ok: false, diagnostics: sortDiags(diagnostics), pages: [], model: null, ms: 0 };
  }
  diagnostics.push(...ev.diagnostics);
  const storeyResults = [];
  ev.storeys.forEach((storey, i) => {
    storey.isLowest = i === 0;
    const res = resolveWorld(storey.world, ev.settings, diagnostics, { lowest: i === 0 });
    storeyResults.push({ storey, res });
  });
  // keep stacked (entre pavimentos)
  for (const { res } of storeyResults) {
    for (const k of res.keeps) {
      if (k.form !== 'stacked') continue;
      const boxes = [];
      for (const n of k.levelsv || []) {
        const sr = storeyResults.find((s) => s.storey.n === n);
        if (!sr) { boxes.push(null); continue; }
        const el = [...sr.res.rooms, ...sr.res.stairs, ...sr.res.elevators, ...sr.res.voids].find((x) => x.id === k.target);
        if (!el) { boxes.push(null); continue; }
        const b = el.pts ? bboxOf(el.pts) : { x0: el.x, y0: el.y, x1: el.x + el.w, y1: el.y + el.h };
        boxes.push(b);
      }
      const ok = boxes.every((b) => b && Math.abs(b.x0 - boxes[0].x0) < 0.5 && Math.abs(b.y0 - boxes[0].y0) < 0.5 && Math.abs(b.x1 - boxes[0].x1) < 0.5 && Math.abs(b.y1 - boxes[0].y1) < 0.5);
      k.ok = ok;
      if (!ok) diagnostics.push({ severity: 'warning', code: 'W_KEEP_VIOLATED', message: `keep stacked ${k.target}: a projeção difere entre os pavimentos ${k.levelsv.join(', ')}`, line: k.line, col: k.col });
    }
  }
  // escadas sem par / sem void
  if (storeyResults.length > 1) {
    const ids = new Map();
    storeyResults.forEach(({ storey, res }) => res.stairs.forEach((s) => { if (!ids.has(s.id)) ids.set(s.id, []); ids.get(s.id).push({ storey, s, res }); }));
    for (const [id, arr] of ids) {
      if (arr.length === 1 && arr[0].s.explicitId) diagnostics.push({ severity: 'warning', code: 'W_STAIR_UNMATCHED', message: `A escada '${id}' existe só no pavimento ${arr[0].storey.n}`, line: arr[0].s.line, col: arr[0].s.col });
      arr.slice(1).forEach(({ storey, s, res }) => {
        if (!res.voids.length) diagnostics.push({ severity: 'warning', code: 'W_STAIR_NO_VOID', message: `O pavimento ${storey.n} não tem void sobre a escada '${id}'`, line: s.line, col: s.col });
      });
    }
  }
  const model = describePlan(ev, storeyResults);
  const theme = applyStyles(buildTheme(ev.settings.theme, diagnostics), ev.settings.styles, diagnostics);
  const pages = [];
  storeyResults.forEach(({ storey, res }, i) => {
    try {
      const out = renderPage(res, ev.settings, storey, { title: ev.title, roomInfo: model.levels[i].roomInfo }, theme);
      diagnostics.push(...out.warnings);
      pages.push({ level: storey.n, name: storey.name, svg: out.svg, scale: out.scale, width: out.width, height: out.height });
    } catch (e) {
      diagnostics.push({ severity: 'error', code: 'E_RENDER', message: `Falha ao desenhar: ${e.message}`, line: 0, col: 0 });
      if (opts.throwRender) throw e;
    }
  });
  if (ev.settings.scale && !ev.settings.paper) diagnostics.push({ severity: 'info', code: 'W_SCALE_WITHOUT_PAPER', message: 'scale sem paper: o carimbo indica NOT TO SCALE (declare paper A3, por exemplo)', line: ev.settings.seen.scale || 0, col: 1 });
  const t1 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const all = sortDiags(dedupe(diagnostics));
  return { ok: !all.some((d) => d.severity === 'error'), diagnostics: all, pages, model, settings: ev.settings, title: ev.title, ms: Math.round(t1 - t0) };
}

function dedupe(ds) {
  const seen = new Set();
  return ds.filter((d) => { const k = `${d.code}|${d.line}|${d.col}|${d.message}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
function sortDiags(ds) {
  const rank = { error: 0, warning: 1, info: 2 };
  return ds.slice().sort((a, b) => (rank[a.severity] - rank[b.severity]) || (a.line - b.line) || (a.col - b.col));
}
