// Testes do compilador: `node tests/run.mjs`
// 1) cada exemplo compila sem erros e gera páginas SVG;
// 2) verificações pontuais da linguagem (lexer, expressões, geometria, describe).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, loadModules } from '../js/archlang/index.js';
import { lex } from '../js/archlang/lexer.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const exDir = path.join(root, 'examples');
let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.error('✗', msg); } };

async function build(src, file = 'main.arch') {
  const modules = await loadModules(src, file, async (p) => {
    const f = path.join(exDir, p);
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  });
  return compile(src, { modules, path: file, throwRender: true });
}

// 1) exemplos
const index = JSON.parse(fs.readFileSync(path.join(exDir, 'index.json'), 'utf8'));
for (const ex of index.examples) {
  const src = fs.readFileSync(path.join(exDir, ex.file), 'utf8');
  const r = await build(src, ex.file);
  const errs = r.diagnostics.filter((d) => d.severity === 'error');
  ok(errs.length === 0, `${ex.file}: ${errs.map((e) => `${e.code} L${e.line} ${e.message}`).join('; ')}`);
  ok(r.pages.length > 0 && r.pages.every((p) => p.svg.startsWith('<svg')), `${ex.file}: sem páginas SVG`);
  ok(r.model && r.model.totals.floor_area_m2 > 0, `${ex.file}: área construída nula`);
  console.log(`${errs.length ? '✗' : '✓'} ${ex.file.padEnd(30)} ${r.pages.length} pág. · ${r.model?.totals.floor_area_m2} m²`);
}

// 2) verificações pontuais
const t = lex('3m 450cm 12ft 6in 4000x3000');
ok(t[0].v === 3000 && t[1].v === 4500 && t[2].v === 3658 && t[3].v === 152, 'sufixos de unidade');
ok(t[4].v === 4000 && t[5].v === 'x' && t[6].v === 3000, 'literal LxA');

const one = await build(`plan "T" {
  let f(a) = a * 2
  let w = if 1 < 2 { f(2000) } else { 0 }
  room id=a at (0,0) size (w)x3000 label "A {w / 1000} m"
  room id=b right-of a size 3000x3000
  walls from rooms exterior 200 partition 100
  door between a and b at center width 800 swing into b
  door on a.left at center width 900 swing into a
}`);
const lvl = one.model.levels[0];
ok(one.diagnostics.filter((d) => d.severity === 'error').length === 0, 'plano mínimo sem erros');
ok(lvl.rooms[0].area_m2 === 12 && lvl.rooms[1].area_m2 === 9, 'áreas no eixo');
ok(lvl.rooms[0].name === 'A 4 m', 'interpolação de texto');
ok(Math.abs(lvl.rooms[0].net_area_m2 - (4000 - 100 - 50) * (3000 - 200) / 1e6) < 0.01, 'área útil desconta meia parede');
ok(lvl.access && typeof lvl.access === 'object', 'grafo de acesso presente');

const bad = await build('plan "E" {\n  room at (0,0) siz 10x10\n}');
ok(bad.diagnostics.some((d) => d.severity === 'error' && d.line === 2), 'erro de sintaxe com linha');

console.log(`\n${passed} verificações ok, ${failed} falhas`);
process.exit(failed ? 1 : 0);
