// Testes: `node tests/run.mjs` (sem dependências: usam o compilador oficial em vendor/).
// 1) o compilador incluído confere com VERSION.json e com o package.json;
// 2) cada exemplo e biblioteca compila sem erros nem avisos;
// 3) verificações pontuais da integração (imports, pavimentos, posições, CSV, diagnósticos).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Arch, compilePlan, joinPath, lineIndex, importSpecs, buildWorld, topModule } from '../js/app/engine.js';
import { roomsCsv, renderData } from '../js/app/panels.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const exDir = path.join(root, 'examples');
let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.error('✗', msg); } };
const fetchModule = async (p) => {
  const f = path.join(exDir, p);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
};
const build = (src) => compilePlan(src, { fetchModule });
const read = (f) => fs.readFileSync(path.join(exDir, f), 'utf8');

// 1) compilador incluído
const vendorDir = path.join(root, 'vendor', 'archlang');
const manifest = JSON.parse(fs.readFileSync(path.join(vendorDir, 'VERSION.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
ok(manifest.version === pkg.devDependencies['@chanmeng666/archlang'], `vendor ${manifest.version} ≠ package.json ${pkg.devDependencies['@chanmeng666/archlang']}`);
for (const [file, sha] of Object.entries(manifest.files)) {
  const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(vendorDir, file), 'utf8')).digest('hex');
  ok(got === sha, `vendor/archlang/${file} alterado (sha256 não confere): rode npm run vendor`);
}
ok(fs.existsSync(path.join(vendorDir, 'LICENSE')) && fs.existsSync(path.join(vendorDir, 'THIRD-PARTY-NOTICES.md')), 'licenças do compilador ausentes');
console.log(`compilador oficial ${manifest.name} ${manifest.version} (${Object.keys(manifest.files).length} módulos)`);

// 2) exemplos e bibliotecas
const index = JSON.parse(fs.readFileSync(path.join(exDir, 'index.json'), 'utf8'));
const listed = new Set(index.examples.map((e) => e.file));
for (const f of fs.readdirSync(exDir).filter((f) => f.endsWith('.arch'))) ok(listed.has(f), `${f} não está em examples/index.json`);
const results = {};
for (const file of index.examples.map((e) => e.file).concat(index.libraries || [])) {
  const r = await build(read(file));
  results[file] = r;
  const errs = r.diagnostics.filter((d) => d.severity === 'error');
  const warns = r.diagnostics.filter((d) => d.severity === 'warning');
  const show = (ds) => ds.map((d) => `${d.code} L${d.line} ${d.message}`).join('; ');
  ok(errs.length === 0, `${file}: erros: ${show(errs)}`);
  ok(warns.length === 0, `${file}: avisos: ${show(warns)}`);
  ok(r.pages.length > 0 && r.pages.every((p) => p.svg.startsWith('<svg') && p.svg.includes('data-span=')), `${file}: sem páginas SVG anotadas`);
  const area = r.levels ? r.levels.reduce((a, l) => a + l.totals.floor_area_m2, 0) : r.model && r.model.totals.floor_area_m2;
  ok(area > 0, `${file}: área dos cômodos nula`);
  console.log(`${errs.length || warns.length ? '✗' : '✓'} ${file.padEnd(30)} ${r.pages.length} pág. · ${area} m² · ${Math.round(r.ms)} ms`);
}

// 3) verificações pontuais
{ // pavimentos: uma página por level, com describe por nível
  const r = results['06-circulacao-vertical.arch'];
  ok(r.pages.length === 3 && r.levels.length === 3, 'sobrado: 3 páginas e 3 níveis');
  ok(r.pages.map((p) => p.level).join() === '0,1,2', 'sobrado: níveis em ordem crescente');
}
{ // imports: módulos lidos e cliques de instância importada levam ao `place`
  const src = read('08-script.arch');
  const r = results['08-script.arch'];
  ok(Object.keys(r.files).sort().join() === 'lib/ala.arch,lib/banheiro.arch', `imports lidos: ${Object.keys(r.files)}`);
  const placeLine = src.split('\n').findIndex((l) => /place banheiro\(.*\) as wc_m/.test(l)) + 1;
  ok(placeLine > 0 && r.instanceLine('wc_m.b') === placeLine, 'linha do place de componente importado');
  ok(r.instanceLine('q1.k') === 0, 'componente local usa a posição do próprio arquivo');
  ok(/12ft = 3658 mm/.test(r.pages[0].svg), 'interpolação e sufixo ft');
}
{ // unidades e áreas
  const r = await build('plan "T" {\n  units mm\n  room id=a at (0,0) size 3m x 450cm label "A"\n  walls from rooms exterior 200 partition 100\n}');
  ok(r.ok && r.model.rooms[0].area_m2 === 13.5, `área 3 m × 4,5 m: ${r.model && r.model.rooms[0].area_m2}`);
}
{ // erro: linha correta (com acentos antes), sem páginas, cartão de erro e dica de correção
  const src = 'plan "Ação" {\n  units mm\n  room id=a at (0,0) size 1000x1000 label "Cômodo"\n  door at (5,5)\n}';
  const r = await build(src);
  const e = r.diagnostics.find((d) => d.severity === 'error');
  ok(!r.ok && r.pages.length === 0 && r.errorSvg.startsWith('<svg'), 'erro: sem páginas e com cartão de erro');
  ok(e && e.line === 4 && e.code === 'E_PARSE' && e.fix, `erro na linha 4 com código e correção: ${e && e.line}`);
}
{ // import inexistente
  const r = await build('plan "T" {\n  units mm\n  import "lib/nao-existe.arch": x\n  room at (0,0) size 1000x1000\n}');
  ok(r.diagnostics.some((d) => d.code === 'E_IMPORT_NOT_FOUND' && d.line === 3), 'import inexistente acusado na linha 3');
}
{ // utilidades
  ok(joinPath('lib', '../a.arch') === 'a.arch' && joinPath('', './lib/b.arch') === 'lib/b.arch' && joinPath('lib', 'c/d.arch') === 'lib/c/d.arch', 'joinPath');
  const at = lineIndex('ção\nab\n\nx');
  ok(at(0).line === 1 && at(4).line === 2 && at(5).col === 2 && at(8).line === 4, 'lineIndex');
  ok(importSpecs('# import "a.arch": x\n  import "b.arch" as b\nimport "c.arch": y').join() === 'b.arch,c.arch', 'importSpecs ignora comentários');
  ok(Arch.offsetToLineCol('ab\ncd', 3).line === 2, 'offsetToLineCol oficial');
}
{ // componente importado posicionado dentro de componente local: id resolvido segmento a segmento
  const mods = {
    'lib/b.arch': 'plan "b" {\n  component cb() {\n    room id=r at (0,0) size 3000x3000 label "R"\n  }\n}\n',
    'lib/a.arch': 'plan "a" {\n  import "b.arch": cb\n  component ca() {\n    cb()\n  }\n}\n',
    'lib/c.arch': 'plan "c" {\n  import "d.arch": cd\n  component cc() {\n    room id=r at (0,0) size 2000x2000\n  }\n}\n',
    'lib/d.arch': 'plan "d" {\n  component cd() {\n    room id=r at (0,0) size 2000x2000\n  }\n}\n',
  };
  const fm = async (p) => mods[p] ?? null;
  const src = 'plan "T" {\n  units mm\n  import "lib/b.arch": cb\n  component loc() {\n    place cb() as b at (0,0)\n  }\n  component outro() {\n    room id=r at (0,0) size 1000x1000\n  }\n  place loc() as w at (0,0)\n  place outro() as b at (5000,0)\n}\n';
  const r = await compilePlan(src, { fetchModule: fm });
  ok(r.ok && r.instanceLine('w.b.r') === 5, `place interno do componente local: ${r.instanceLine('w.b.r')}`);
  ok(r.instanceLine('b.r') === 0, 'alias homônimo do plano não usa o place de dentro do componente');
  // diagnóstico de módulo importado com "./": linha do import (canônica)
  const r2 = await compilePlan('plan "T" {\n  units mm\n  import "./lib/a.arch": ca\n  place ca() as k at (0,0)\n}\n', { fetchModule: fm });
  const d2 = r2.diagnostics.find((d) => d.file === 'lib/a.arch');
  ok(d2 && d2.line === 3, `diagnóstico de "./lib/a.arch" na linha do import: ${d2 && d2.line}`);
  // módulo aninhado (lib/d.arch via lib/c.arch): a cadeia de imports sobe até o import do arquivo principal
  const { parents } = await buildWorld('plan "T" {\n  import "./lib/c.arch": cc\n}\n', fm);
  ok(parents['lib/d.arch'] === 'lib/c.arch' && topModule('lib/d.arch', parents) === 'lib/c.arch' && topModule('lib/c.arch', parents) === 'lib/c.arch', `cadeia de imports: ${JSON.stringify(parents)}`);
}
{ // aba Dados: áreas externas por pavimento (describe põe em levels[i].outdoor)
  const r = results['06-circulacao-vertical.arch'];
  const el = { innerHTML: '' };
  renderData(el, r, { page: 2 });
  ok(/Áreas externas/.test(el.innerHTML) && /áreas externas<\/div>/.test(el.innerHTML), 'sobrado: deck do pavimento 2 na aba Dados');
  renderData(el, { ...r, model: null, describeError: 'falhou X' });
  ok(/falhou X/.test(el.innerHTML), 'falha do describe aparece na aba Dados');
}
{ // CSV do quadro de áreas
  const csv = roomsCsv(results['casa-terrea.arch']).split('\n');
  ok(csv[0] === 'pavimento;id;ambiente;usos;zona;area_m2;area_util_m2', 'cabeçalho do CSV');
  ok(csv.some((l) => /^;suite;Suíte;bedroom;intima;12,96;12,01$/.test(l)), `linha da suíte no CSV: ${csv[1]}`);
}

console.log(`\n${passed} verificações ok, ${failed} falhas`);
process.exit(failed ? 1 : 0);
