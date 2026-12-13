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
  const queue = importSpecs(src).map((s) => joinPath('', s));
  const seen = new Set();
  while (queue.length) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    seen.add(p);
    if (p.startsWith('../') || !p.endsWith('.arch')) continue; // fora da raiz: o compilador acusa
    let text = null;
    try { text = await fetchModule(p); } catch (e) { text = null; }
    if (text == null) continue;
    files[p] = text;
    for (const s of importSpecs(text)) queue.push(joinPath(dirOf(p), s));
  }
  return { files, world: Arch.makeVirtualWorld(files) };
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
 * Instâncias cujos elementos vêm de outro arquivo (componente importado): o desenho
 * traz posições do módulo, então o clique leva à linha do `place` no arquivo principal.
 * @returns {Map<string, {line: number, file: string}>}
 */
export function importedInstances(ast) {
  const out = new Map();
  if (!ast) return out;
  const fileOf = new Map();
  for (const imp of ast.imports || []) {
    if (imp.wholeAs) fileOf.set(imp.wholeAs, imp.spec);
    for (const it of imp.items || []) fileOf.set(it.alias || it.name, imp.spec);
  }
  walk(ast.body, (n) => {
    if (n.kind === 'place' && n.alias && fileOf.has(n.name)) out.set(n.alias, { line: n.line, file: fileOf.get(n.name) });
  });
  const comps = Array.isArray(ast.components) ? ast.components : Object.values(ast.components || {});
  for (const c of comps) walk(c && c.body, (n) => {
    if (n.kind === 'place' && n.alias && fileOf.has(n.name)) out.set(n.alias, { line: n.line, file: fileOf.get(n.name) });
  });
  return out;
}

// ---------------------------------------------------------------- compilação

/**
 * Compila um arquivo com o compilador oficial e reúne o que a interface usa.
 * @param {string} src
 * @param {{ fetchModule?: (p: string) => Promise<string|null> }} [opts]
 */
export async function compilePlan(src, { fetchModule = async () => null } = {}) {
  const t0 = (globalThis.performance || Date).now();
  const { files, world } = await buildWorld(src, fetchModule);
  // onError: 'svg' devolve um cartão de erro desenhado quando a planta não compila
  const res = Arch.compile(src, { annotate: true, world, onError: 'svg' });
  const ok = res.errors.length === 0;
  let model = null;
  if (ok) {
    try {
      model = Arch.describe(src, { world, facts: ['quantities'] });
    } catch (e) {
      model = null;
    }
  }
  const at = lineIndex(src);
  const imported = importedInstances(res.ast);
  const importLine = new Map((res.ast?.imports || []).map((i) => [i.spec, i.line]));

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
    };
    if (out.file) {
      // diagnóstico dentro de um módulo importado: aponta para a linha do import
      out.fileLine = out.line;
      out.line = importLine.get(out.file) || 1;
      out.col = 1;
    } else if (d.span) {
      const end = at(d.span.end);
      out.endLine = end.line;
    }
    return out;
  });

  const levels = model && Array.isArray(model.levels) ? model.levels : null;
  const pages = !ok ? []
    : res.pages ? res.pages.map((p) => ({ level: p.level, name: p.name || '', svg: p.svg }))
      : res.svg ? [{ level: null, name: '', svg: res.svg }] : [];

  return {
    ok,
    errorSvg: ok ? '' : res.svg || '',
    title: res.ast?.name || model?.plan || '',
    pages,
    levels,
    model,
    ast: res.ast || null,
    diagnostics,
    files,
    lineOf: (offset) => at(offset).line,
    instanceLine: (id) => {
      const head = String(id || '').split('.')[0];
      return imported.has(head) ? imported.get(head).line : 0;
    },
    ms: (globalThis.performance || Date).now() - t0,
  };
}

/** Lê vendor/archlang/VERSION.json (no navegador) para mostrar a versão do compilador. */
export async function loadCompilerVersion(fetchText) {
  try {
    const v = JSON.parse(await fetchText('vendor/archlang/VERSION.json'));
    COMPILER.version = v.version;
  } catch (e) { /* opcional */ }
  return COMPILER;
}
