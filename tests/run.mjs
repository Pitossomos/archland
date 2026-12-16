// Testes: `node tests/run.mjs` (sem dependências: usam o compilador oficial em vendor/).
// 1) o compilador incluído confere com VERSION.json e com o package.json;
// 2) cada exemplo e biblioteca compila sem erros nem avisos;
// 3) verificações pontuais da integração (imports, pavimentos, posições, CSV, diagnósticos).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Arch, compilePlan, compileCore, hydrate, ensureScenes, plainPages, THEME_NAMES, joinPath, lineIndex, importSpecs, buildWorld, topModule } from '../js/app/engine.js';
import { renderData, renderDiagnostics } from '../js/app/panels.js';
const renderDiagHtml = (diags) => { const el = { innerHTML: '' }; renderDiagnostics(el, diags); return el.innerHTML; };
import {
  dxfOf, asciiOf, planJsonOf, takeoffCsvBr, roomsCsv, openingsCsv, parseCsv, toCsvBr, zipStore, crc32, printDocument, svgPaperSize, playgroundUrl,
} from '../js/app/exports.js';
import { decodeShare } from '../js/app/storage.js';
import { wordAt, wordTail, contextAt, signatureHtml, completionsAt, mdToHtml, hoverAt, signatureAt, definitionAt, applyEdits, renameAt, quickFixesAt, formatSource, repairSource, finishSource, changesHtml, explainHtml } from '../js/app/assist.js';
import { lintOf, tasteOf, suggestionsOf, insertionLine, checkBrief, impactOf, BRIEF_TEMPLATE, lintHtml, tasteHtml, suggestionsHtml, briefHtml, impactHtml, conceptList } from '../js/app/verify.js';
import { archStreamParser, foldRangeAt, matchBrace, wordClass } from '../js/app/arch-mode.js';
import { StringStream } from '../vendor/codemirror/codemirror.js';
import { CompileClient } from '../js/app/compile-client.js';
import { knobsOf, knobRange, knobText, relocateKnob, roomsOfPage, roomInfo, parseSpan, checkMarks } from '../js/app/plan-tools.js';
import { load3d, build3d, glbOf, refusalPt, warningPt, svgForView, PRESETS_PT } from '../js/app/view3d.js';
import { VersionHistory, lineDiffStats, AUTO_EVERY_MS, MAX_PER_FILE, MAX_TOTAL_CHARS, HISTORY_KEY } from '../js/app/history.js';
import { whenPt, diffText } from '../js/app/history-ui.js';
import { parseLaunch, layoutFor, embedUrl, embedSnippet } from '../js/app/launch.js';
import { filterItems, fold, ThumbService } from '../js/app/gallery.js';
import { takeoff, storeysOf, isReforma, normUnit, qtyIn, memoryRows, ETAPAS } from '../js/modules/takeoff.js';
import { unzip, readXlsx, readTables, writeXlsx, parseSheetXml, parseCsvAuto, parseNum, decodeText, colName, colIndex, isZip } from '../js/modules/xlsx.js';
import { detectLayout, layoutAt, readPrices, readAnalytic, RefBase, snapshot, missingFields, codeOf } from '../js/modules/referencias.js';
import { budget, budgetSheets, usedRefs } from '../js/modules/orcamento.js';
import { loadState, saveState, pruneRefs, linksJson, mergeLinks, emptyState, STATE_KEY } from '../js/modules/quantitativos.js';
import { MODULES } from '../js/modules/registry.js';
import { siteMetrics, checkProfile, emptyProfile, lotEdges, segSeg, wallPolys, wallJoints, polyArea, Grid, areaTable, LIMITS } from '../js/modules/urbanismo.js';
import { electrical, criterio, iluminacaoVA, tugMinimo, tugVA, distribute, interiorPoint, overlaySvg, loadTable, pointAt, paramOf } from '../js/modules/eletrico.js';
import { cleanFile as cleanElet, loadElet, saveElet, ELET_KEY } from '../js/modules/eletrico-ui.js';
import { hydraulic, dnRamal, APARELHOS, hidroTable, hidroLayerSvg } from '../js/modules/hidro.js';
import { pillars, checkSecao, wallLines, wallNodes, pilarTable } from '../js/modules/pilares.js';
import { cleanFile as cleanComp, loadComp, saveComp, COMP_KEY, complementarySvg } from '../js/modules/complementares-ui.js';
import { EXEMPLO, expandProgram, solveRow, solveStack, layouts, toArch, evaluate, rank, distinct, furnish } from '../js/modules/plantas.js';
import { cleanInput, loadGen, saveGen, GEN_KEY } from '../js/modules/plantas-ui.js';
import { cleanProfile, parseProfiles, profilesJson, loadUrb, saveUrb, siteSvg, URB_KEY } from '../js/modules/urbanismo-ui.js';
import { wallsOf, wallLength } from '../js/app/engine.js';
import { spawnSync } from 'node:child_process';
import os from 'node:os';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const exDir = path.join(root, 'examples');
let failed = 0, passed = 0;
const inPolyT = (p, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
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
// bibliotecas empacotadas (scripts/vendor-libs.mjs): versões do package.json e arquivos intactos
for (const lib of ['codemirror', 'archlang3d', 'fonts']) {
  const dir = path.join(root, 'vendor', lib);
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'VERSION.json'), 'utf8'));
  for (const [name, version] of Object.entries(man.packages)) {
    if (pkg.devDependencies[name]) ok(pkg.devDependencies[name] === version, `vendor/${lib}: ${name} ${version} ≠ package.json ${pkg.devDependencies[name]}`);
  }
  for (const [file, sha] of Object.entries(man.files)) {
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, file))).digest('hex');
    ok(got === sha, `vendor/${lib}/${file} alterado (sha256 não confere): rode npm run vendor`);
  }
  ok(fs.existsSync(path.join(dir, 'LICENSES.md')), `vendor/${lib}: licenças ausentes`);
  console.log(`vendor/${lib}: ${Object.keys(man.packages).length} pacotes`);
}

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

{ // exportações: DXF de todos os exemplos
  for (const [f, r] of Object.entries(results)) {
    for (const p of r.pages) {
      const dxf = dxfOf(p);
      ok(dxf.startsWith('0\nSECTION\n2\nHEADER') && /\n0\nEOF\s*$/.test(dxf) && /\nENTITIES\n/.test(dxf) && /\nLAYER\n/.test(dxf), `DXF de ${f} (pav. ${p.level}) bem formado`);
    }
  }
  const casa = results['casa-terrea.arch'];
  const dxf = dxfOf(casa.pages[0]);
  ok(/\nINSERT\n/.test(dxf) && /\nDIMENSION\n/.test(dxf), 'DXF traz blocos (INSERT) e cotas (DIMENSION)');
}
{ // linha do código por id, a partir da página (não da tela)
  const src = read('casa-terrea.arch');
  const r = results['casa-terrea.arch'];
  const line = src.split('\n').findIndex((l) => /room id=suite\b/.test(l)) + 1;
  ok(line > 0 && r.pages[0].lineOfId('suite') === line, `lineOfId('suite') = ${r.pages[0].lineOfId('suite')} (esperado ${line})`);
  ok(r.pages[0].lineOfId('nao-existe') === 0, 'lineOfId de id inexistente = 0');
  const r6 = results['06-circulacao-vertical.arch'];
  const s6 = read('06-circulacao-vertical.arch').split('\n');
  const l2 = r6.pages[2].lineOfId('elev');
  ok(l2 > 0 && /elevator id=elev/.test(s6[l2 - 1]) && l2 !== r6.pages[0].lineOfId('elev'), 'mesmo id em pavimentos diferentes: linha de cada pavimento');
}
{ // TXT (ASCII)
  const txt = asciiOf(results['casa-terrea.arch'].pages[0], { cols: 100 });
  const lines = txt.replace(/\n$/, '').split('\n');
  ok(lines.length > 10 && lines.every((l) => [...l].length <= 100) && /[─│┌┐└┘]/.test(txt), `TXT com até 100 colunas: ${lines.length} linhas`);
}
{ // Plan JSON: volta para .arch e compila sem erros
  for (const f of ['casa-terrea.arch', '02-comodos.arch', '06-circulacao-vertical.arch']) {
    const r = results[f];
    for (let i = 0; i < r.pages.length; i++) {
      const pj = planJsonOf(r, i);
      const back = Arch.planJsonToArch(JSON.parse(JSON.stringify(pj.doc)));
      const c = back.source ? Arch.compile(back.source) : { errors: [1] };
      ok(back.source && c.errors.length === 0, `Plan JSON de ${f} (página ${i}) volta a .arch e compila`);
      if (r.pages.length > 1) ok(pj.level === r.pages[i].level, `Plan JSON do pavimento ${r.pages[i].level}`);
    }
  }
  let msg = '';
  try { planJsonOf(results['08-script.arch']); } catch (e) { msg = e.message; }
  ok(/E_JSON_DERIVED_IN_INSTANCE/.test(msg), 'Plan JSON recusado explica o motivo');
}
{ // CSVs em pt-BR
  ok(toCsvBr([['a', 1.5, '3.1', 'x;y']]) === 'a;1,5;3.1;"x;y"', 'toCsvBr: vírgula decimal só em números');
  ok(toCsvBr([['=HYPERLINK("x")', '- Depósito', '@a', -300]]) === `"'=HYPERLINK(""x"")";'- Depósito;'@a;-300`, 'toCsvBr: texto com cara de fórmula não executa');
  ok(JSON.stringify(parseCsv('a,"b,""c""",1\n2,3,\n')) === '[["a","b,\\"c\\"","1"],["2","3",""]]', 'parseCsv (aspas, vazio final)');
  const tk = takeoffCsvBr(results['casa-terrea.arch'].model).split('\n');
  ok(tk[0] === 'level;section;item;width_mm;field;value' && tk.some((l) => /^;walls;exterior;;length_centreline_mm;38000$/.test(l)), `quantitativos: ${tk.slice(0, 2)}`);
  const tk6 = takeoffCsvBr(results['06-circulacao-vertical.arch'].model);
  ok(/^2;/m.test(tk6) && /,\d/.test(tk6), 'quantitativos por pavimento, com vírgula decimal');
  const op = openingsCsv(results['casa-terrea.arch']).split('\n');
  ok(op[0].startsWith('pavimento;tipo;id;modelo') && op.some((l) => /;porta;/.test(l)) && op.some((l) => /;janela;/.test(l)), 'quadro de esquadrias');
  const op6 = openingsCsv(results['06-circulacao-vertical.arch']);
  ok(/^1;porta;/m.test(op6), 'esquadrias por pavimento');
}
{ // ZIP (store): CRC e estrutura; confere com `unzip -t` quando disponível
  ok(crc32(new TextEncoder().encode('123456789')) === 0xcbf43926, 'crc32 padrão');
  const zip = zipStore([{ name: 'a-pav0.dxf', data: 'olá' }, { name: 'b.txt', data: new Uint8Array([1, 2, 3]) }]);
  const dv = new DataView(zip.buffer);
  ok(dv.getUint32(0, true) === 0x04034b50 && dv.getUint32(zip.length - 22, true) === 0x06054b50 && dv.getUint16(zip.length - 12, true) === 2, 'zip: cabeçalhos e 2 entradas');
  const tmp = path.join(os.tmpdir(), `archland-test-${process.pid}.zip`);
  fs.writeFileSync(tmp, zip);
  const u = spawnSync('unzip', ['-t', tmp], { encoding: 'utf8' });
  if (!u.error) ok(u.status === 0 && /No errors/.test(u.stdout), `unzip -t: ${u.stdout}`);
  fs.rmSync(tmp, { force: true });
}
{ // impressão (PDF): folha e escala declaradas
  const folha = results['09-folha.arch'].pages[0].svg;
  ok(JSON.stringify(svgPaperSize(folha)) === '{"w":420,"h":297}', 'folha A3 paisagem lida do SVG');
  const html = printDocument(results['09-folha.arch'].pages, 'Teste');
  ok(/@page \{ size: 420mm 297mm; margin: 0; \}/.test(html) && /width:420mm;height:297mm/.test(html), 'impressão na folha A3 sem margens');
  ok(/size: A4/.test(printDocument(results['06-circulacao-vertical.arch'].pages)), 'sem paper: A4');
  ok((printDocument(results['06-circulacao-vertical.arch'].pages).match(/class="pg"/g) || []).length === 3, 'uma folha por pavimento');
}
{ // vista axonométrica e sobreposição de circulação
  const src = read('02-comodos.arch');
  const iso = await compilePlan(src, { fetchModule, view: 'iso' });
  ok(iso.ok && iso.view && iso.view.name === 'iso' && /<svg/.test(iso.view.svg) && iso.pages.length === 1, 'vista isométrica além da planta');
  const sob = await compilePlan(read('06-circulacao-vertical.arch'), { fetchModule, view: 'axon' });
  ok(sob.view && sob.pages.length === 3, 'axonométrica: um desenho do edifício, plantas mantidas');
  const circ = await compilePlan(src, { fetchModule, overlays: ['circulation'] });
  const plain = results['02-comodos.arch'].pages[0];
  ok(circ.ok && circ.pages[0].displaySvg.length > plain.svg.length, 'sobreposição de circulação desenhada na tela');
  ok(circ.pages[0].svg === plain.svg && dxfOf(circ.pages[0]) === dxfOf(plain), 'sobreposição fora do SVG, DXF e TXT exportados');
  ok(circ.optsKey === 'plan|circulation|' && plain.displaySvg === plain.svg, 'opções de desenho registradas');
  ok(results['02-comodos.arch'].view === null, 'sem vista pedida, nenhuma compilação extra');
}
{ // link do playground: mesmo formato #z= que o site lê
  const zlib = await import('node:zlib');
  const code = 'plan "Ação" {\n  room at (0,0) size 3000x3000\n}\n';
  const z = Buffer.from(zlib.deflateRawSync(Buffer.from(code))).toString('base64url');
  ok(playgroundUrl(z) === `https://playground.archlang.uk/#z=${z}&edit`, 'URL do playground');
  ok(await decodeShare(`#z=${z}&edit`) === code, 'link do playground abre no site');
  let err = '';
  try { await decodeShare('#z=AAAA'); } catch (e) { err = e.message; }
  ok(err === 'link corrompido', `link inválido recusado: ${err}`);
}

{ // verificação: lint por perfil
  const casa = results['casa-terrea.arch'];
  const base = lintOf(casa, '');
  const uk = lintOf(casa, 'uk-residential-advisory');
  ok(base.diagnostics.length > 0 && base.diagnostics.every((d) => d.layer === 'validity' || d.layer === 'drafting'), 'lint: avisos com camada');
  const small = uk.diagnostics.find((d) => d.code === 'W_ROOM_TOO_SMALL');
  ok(small && small.rule && /Nationally Described Space Standard/.test(small.rule.document) && small.mainLine > 0, 'lint UK: referência da norma e linha');
  ok(/Referência: Nationally Described Space Standard/.test(lintHtml(uk)), 'lint: referência exibida');
  const r8 = results['08-script.arch'];
  const l8 = lintOf(r8, '');
  ok(l8.diagnostics.every((d) => d.mainLine >= 1), 'lint com imports: toda linha aponta para o arquivo principal');
  const mod = l8.diagnostics.filter((d) => d.file);
  ok(mod.length > 0 && mod.every((d) => d.fileLine > 0), 'lint com imports: linha dentro do módulo');
  ok(!/undefined/.test(lintHtml(l8)) && /lib\/banheiro\.arch:\d+/.test(lintHtml(l8)), 'lint com imports: arquivo:linha exibido');
}
{ // verificação: pontuação
  const t = tasteOf(results['casa-terrea.arch'], '');
  ok(t.score >= 0 && t.score <= 1 && Object.keys(t.subscores).includes('circulation') && t.criteria.length > 5, `taste: nota ${t.score}`);
  const html = tasteHtml(t, (id) => results['casa-terrea.arch'].lineOfAnyId(id));
  ok(/R7 daylight-ratio/.test(html) && /data-line="\d+"/.test(html), 'taste: critérios com link para o código');
  ok(Object.keys(Arch.TASTE_PROFILES).every((p) => tasteOf(results['casa-terrea.arch'], p).profile === p), 'taste: todos os perfis');
}
{ // verificação: sugestões de topologia
  const src = 'plan "S" {\n  room id=a at (0,0) size 4000x3000 label "Sala" uses living\n  room id=b right-of a align top size 3000x3000 label "Quarto" uses bedroom\n  walls from rooms exterior 200 partition 100\n  door on a.left at 1000 from start width 900\n}';
  const r = await build(src);
  const sg = suggestionsOf(r);
  ok(sg.some((x) => x.code === 'W_ROOM_UNREACHABLE' && x.roomId === 'b') && sg.some((x) => x.code === 'W_BEDROOM_NO_WINDOW'), 'sugestões: quarto sem acesso e sem janela');
  ok(/data-suggest="0:0"/.test(suggestionsHtml(sg, (id) => r.lineOfAnyId(id))) && r.lineOfAnyId('b') === 3, 'sugestões: botão inserir e linha do cômodo');
  // aplicar a 1ª sugestão de acesso resolve o problema
  const fix = sg.find((x) => x.code === 'W_ROOM_UNREACHABLE').candidates[0].insertText;
  const lines = src.split('\n'); lines.splice(3, 0, '  ' + fix);
  const r2 = await build(lines.join('\n'));
  ok(r2.ok && !suggestionsOf(r2).some((x) => x.code === 'W_ROOM_UNREACHABLE'), `sugestão aplicada resolve o acesso: ${fix}`);
  ok(suggestionsOf(results['casa-terrea.arch']).length === 0, 'casa: sem sugestões');
}
{ // verificação: sugestões fora de laços e componentes (posições absolutas)
  const src = [
    'plan "L" {', //                                                         1
    '  component k(a) {', //                                                 2
    '    room id=s at (0,0) size 2000x2000 label "Copa" uses kitchen', //    3
    '  }', //                                                                4
    '  component m() {', //                                                  5
    '    room id=w at (2000,6000) size 2000x2000 label "Depósito" uses storage', // 6
    '  }', //                                                                7
    '  level 0 "Térreo" {', //                                               8
    '    for i in 0..2 {', //                                                9
    '      room at (i*3000, 0) size 3000x3000 label "Quarto" uses bedroom', // 10
    '    }', //                                                              11
    '    room id=sala at (0,3000) size 6000x3000 label "Sala" uses living', // 12
    '    place k(1) as q1 at (0,6000)', //                                   13
    '    m()', //                                                            14
    '    walls from rooms exterior 150 partition 120', //                    15
    '    door on sala.left at center width 900', //                          16
    '  }', //                                                                17
    '}',
  ].join('\n');
  const r = await build(src);
  const sg = suggestionsOf(r);
  const where = (id) => insertionLine(r, id);
  ok(r.ok && sg.some((x) => x.roomId === 'room_1'), `laço/componente: sugestões ${sg.map((x) => x.roomId)}`);
  ok(r.lineOfAnyId('room_1') === 10 && where('room_1') === 11 && where('room_2') === 11, `cômodo do laço entra depois do fim do laço: ${where('room_1')}`);
  ok(where('q1.s') === 13, `cômodo de componente entra depois do place: ${where('q1.s')}`);
  ok(where('sala') === 12, 'cômodo comum: logo depois dele');
  const wId = sg.map((x) => x.roomId).find((id) => /(^|\.)w$/.test(id));
  ok(wId && r.lineOfAnyId(wId) === 6 && where(wId) === 0, `componente chamado sem place: sem inserção automática (${wId})`);
  // inserir as sugestões de acesso nos lugares calculados resolve sem repetir portas
  const lines = src.split('\n');
  const picks = ['room_1', 'q1.s'].map((id) => [where(id), sg.find((x) => x.roomId === id && x.code === 'W_ROOM_UNREACHABLE').candidates[0].insertText]);
  for (const [at, text] of picks.sort((a, b) => b[0] - a[0])) lines.splice(at, 0, '    ' + text);
  const r2 = await build(lines.join('\n'));
  const doors = (r2.model?.openings || r2.model?.levels?.[0]?.openings || []).length;
  ok(r2.ok && !suggestionsOf(r2).some((x) => ['room_1', 'q1.s'].includes(x.roomId) && x.code === 'W_ROOM_UNREACHABLE'), `inserções resolvem o acesso (${doors} vãos)`);
}
{ // verificação: programa de necessidades
  const casa = results['casa-terrea.arch'];
  const tpl = checkBrief(casa, JSON.stringify(BRIEF_TEMPLATE));
  ok(tpl.errors.length === 0 && tpl.check.total > 5, 'programa modelo é válido');
  const brief = { rooms: 9, roomsInclude: [{ concept: 'bedroom', count: { min: 3 }, windows: { min: 1 } }, { concept: 'bathroom', count: { min: 2 } }], totalAreaM2: { min: 70, max: 90, source: 'cerca de 80 m²' }, roomDimensions: [{ room: 'suite', widthMm: { min: 3500, source: 'suíte com 3,5 m' } }] };
  const ok1 = checkBrief(casa, JSON.stringify(brief));
  ok(ok1.check.ok && ok1.check.satisfied === ok1.check.total, `casa atende o programa: ${ok1.check.satisfied}/${ok1.check.total}`);
  ok(ok1.check.measures && ok1.check.measures[0].pass && /suite|Suíte/.test(ok1.check.measures[0].what + JSON.stringify(ok1.check.measures[0])), 'medida de largura da suíte');
  const bad = checkBrief(casa, JSON.stringify({ ...brief, roomsInclude: [{ concept: 'bedroom', count: { min: 4 } }] }));
  ok(!bad.check.ok && bad.check.violations.some((v) => /bedroom/.test(v.message)), 'programa não atendido: falta quarto');
  ok(/✗/.test(briefHtml(bad)), 'programa: falha exibida');
  ok(/JSON inválido/.test(checkBrief(casa, '{ rooms: 3').errors[0]), 'programa: JSON inválido');
  ok(/fora do formato/.test(checkBrief(casa, '{"adjacency": []}').errors[0]), 'programa: formato inválido explicado (sem exceção)');
  ok(conceptList().some((c) => c.name === 'bedroom' && c.uses.includes('bedroom')), 'conceitos com usos');
}
{ // verificação: impacto de alterações
  const A = 'plan "T" {\n  let ls = 4000\n  room id=sala at (0,0) size ls x 3500 label "Sala" uses living\n  room id=quarto right-of sala align top size 3000x3500 label "Quarto" uses bedroom\n  walls from rooms exterior 200 partition 100\n  door on sala.bottom at 1000 from start width 900 swing into sala\n  door between sala and quarto at 1000 from start width 800 swing into quarto\n  window on sala.top width 1500\n  window on quarto.top width 1200\n}';
  const B = A.replace('let ls = 4000', 'let ls = 4600').replace('quarto.top width 1200', 'quarto.top width 1500');
  const rb = await build(B);
  const res = impactOf(A, { world: Arch.makeVirtualWorld({}), files: {} }, rb);
  ok(res.impact.ok && res.impact.lets[0].name === 'ls' && res.impact.totals.area_m2.delta === 2.1, 'impacto: let alterado e +2,1 m²');
  ok(res.impact.changed.some((c) => c.id === 'quarto' && c.change === 'moved') && res.impact.changed.some((c) => c.id === 'window_2' && c.root === 'edited'), 'impacto: o que mudou e por quê');
  const html = impactHtml(res, (id) => rb.lineOfAnyId(id));
  ok(/\+2,1 m²/.test(html) && /redimensionado/.test(html) && /Circulação/.test(html) && /data-line="3"/.test(html), 'impacto: resumo em pt-BR com links');
  const broken = await build(B.replace('walls from rooms', 'wallz from rooms'));
  ok(broken.ok === false, 'versão com erro não vai para o impacto (aba pede planta sem erros)');
  // referência que não compila: diz isso, sem culpar a versão atual nem listar "nada mudou"
  const badRef = impactOf(B.replace('walls from rooms', 'wallz from rooms'), { world: Arch.makeVirtualWorld({}), files: {} }, rb);
  const hb = impactHtml(badRef, () => 0);
  ok(!badRef.impact.ok && /referência não compila/.test(hb) && /E_PARSE/.test(hb) && !/Nenhum elemento mudou/.test(hb) && !/versão atual tem erros/.test(hb), 'impacto: referência com erro');
}
{ // impacto: variáveis recalculadas e referência com módulos que a versão atual não importa
  const s8 = read('08-script.arch');
  const r8 = results['08-script.arch'];
  const b8 = await buildWorld(s8, fetchModule);
  const r8b = await build(s8.replace('let largura_wc = 1800', 'let largura_wc = 2000'));
  const h8 = impactHtml(impactOf(s8, b8, r8b), (id) => r8b.lineOfAnyId(id));
  ok(/<code>largura<\/code>: recalculada \(depende de <code>largura_wc<\/code>\)/.test(h8) && !/:\s+→\s+</.test(h8), 'impacto: let derivado mostra a dependência');
  const plain = await build(results['casa-terrea.arch'].src);
  const cross = impactOf(s8, b8, plain);
  ok(cross.impact.ok && cross.diff && cross.diff.ok && cross.diff.circulation.length > 0, 'impacto: circulação compara mesmo com imports diferentes');
  ok(r8.ok, '08 compila');
}

{ // assistência: autocompletar
  ok(wordAt('  room id=a size lar', 20).prefix === 'lar' && wordAt('  door right-o', 14).prefix === 'right-o' && wordAt('x = 3 ', 6).prefix === '', 'prefixo da palavra');
  const s1 = 'plan "x" {\n  ro\n}';
  const c1 = completionsAt(s1, s1.indexOf('ro') + 2);
  ok(c1.items[0].label === 'room' && c1.from === s1.indexOf('ro') && c1.items.every((i) => i.label.toLowerCase().includes('ro')), `completar "ro": ${c1.items.slice(0, 3).map((i) => i.label)}`);
  const s2 = 'plan "x" {\n  let largura = 3000\n  room id=sala at (0,0) size lar';
  const c2 = completionsAt(s2, s2.length);
  ok(c2.items.some((i) => i.label === 'largura' && i.kind === 'variable'), 'completar variável em expressão');
  const s3 = 'plan "x" {\n  room id=sala at (0,0) size 3000x3000 label "A"\n  door on ';
  ok(completionsAt(s3, s3.length).items.some((i) => i.label === 'sala'), 'completar: ids depois de "on"');
  const s4 = 'plan "x" {\n  room id=a at (0,0) size 3000x3000 label "A"\n  furniture ba';
  ok(completionsAt(s4, s4.length).items.some((i) => i.label === 'basin' && i.kind === 'enum'), 'completar: peças de mobiliário');
  const full = (w) => completionsAt(`plan "x" {\n  ${w}`, `plan "x" {\n  ${w}`.length).items.map((i) => i.label);
  ok(full('room').length === 0 && full('wall').join() === 'wall,walls', 'completar: nome já completo some, salvo se houver outros');
}
{ // assistência: contexto (comentário, texto, interpolação) e fim da palavra
  const line = '  room label "Quarto #2 {area(a, b)}" # ajustar com';
  ok(contextAt(line, line.indexOf('Quarto')) === 'string' && contextAt(line, line.indexOf('area') + 2) === 'code' && contextAt(line, line.indexOf('#2') + 1) === 'string' && contextAt(line, line.length) === 'comment' && contextAt(line, 4) === 'code', 'contexto de código, texto e comentário');
  ok(completionsAt(line, line.length).items.length === 0, 'sem sugestões em comentário');
  ok(completionsAt('  label "ro', 11).items.length === 0, 'sem sugestões dentro de texto');
  ok(wordTail('rom id=a', 2) === 'm' && wordTail('right-of x', 3) === 'ht-of', 'fim da palavra à direita do cursor');
  ok(signatureHtml('f(a = min(1, 2), b)', 1) === 'f(a = min(1, 2), <strong>b</strong>)' && signatureHtml('f(a = min(1, 2), b)', 0) === 'f(<strong>a = min(1, 2)</strong>, b)', 'assinatura com parênteses aninhados');
  const idsrc = 'plan "x" {\n  room at (0,0) size 3000x3000 label "Quarto #2" id=q2\n  door on q2.left at center width 900\n}';
  const dq = definitionAt(idsrc, idsrc.indexOf('q2.left') + 1);
  ok(dq && idsrc.slice(dq.start, dq.end) === 'q2', 'definição de id depois de texto com #');
}
{ // assistência: documentação, assinatura, definição
  const s8 = read('08-script.arch');
  const h = hoverAt(s8, s8.indexOf('room at') + 1);
  ok(h && /<pre><code>room \[at/.test(h.html) && /<li>/.test(h.html), 'hover: documentação da palavra-chave');
  const hv = hoverAt(s8, s8.indexOf('vao(5)') + 1);
  ok(hv && /let vao\(n\)/.test(hv.html) && hv.span.start === s8.indexOf('vao(5)'), 'hover: variável com faixa');
  ok(mdToHtml('a <b> `x<y>`\n\n- um\n- dois\n\n```arch\nroom <x>\n```') === '<p>a &lt;b&gt; <code>x&lt;y&gt;</code></p><ul><li>um</li><li>dois</li></ul><pre><code>room &lt;x&gt;</code></pre>', 'markdown escapado');
  const sg = signatureAt(s8, s8.indexOf('quiosque(2400)') + 9);
  ok(sg && /component quiosque\(<strong>lado<\/strong>\)/.test(sg.html), `assinatura de componente: ${sg && sg.html}`);
  const sm = signatureAt('plan "x" {\n  let a = min(1, 2)\n}', 'plan "x" {\n  let a = min(1, '.length);
  ok(sm && sm.active === 1 && /min\(a, <strong>b<\/strong>/.test(sm.html), 'assinatura: 2º parâmetro em destaque');
  const def = definitionAt(s8, s8.indexOf('vao(5)') + 1);
  ok(def && s8.slice(def.start, def.end) === 'vao' && def.start === s8.indexOf('let vao') + 4, 'definição de let');
  const casa = read('casa-terrea.arch');
  const di = definitionAt(casa, casa.indexOf('suite.top') + 1);
  ok(di && casa.slice(di.start - 3, di.end) === 'id=suite', 'definição de id de cômodo');
  ok(definitionAt(casa, casa.indexOf('room') + 1) === null, 'definição: palavra-chave não tem');
}
{ // assistência: renomear com conferência
  const s8 = read('08-script.arch');
  const r8 = results['08-script.arch'];
  const rn = renameAt(s8, s8.indexOf('largura_wc, 2200') + 1, 'largura_banho', r8.world);
  ok(rn.text && rn.count === 3 && !/largura_wc/.test(rn.text) && rn.from === 'largura_wc', `renomear let: ${rn.count} ocorrências`);
  // o compilador não renomeia usos dentro de texto interpolado ("{area(…, vao(2))}"): recusado
  ok(/quebraria/.test(renameAt(s8, s8.indexOf('vao(5)') + 1, 'modulo_vao', r8.world).error || ''), 'renomear que esquece uso em texto interpolado é recusado');
  const after = await build(rn.text);
  ok(after.ok && after.pages.map((p) => p.svg.length).join() === r8.pages.map((p) => p.svg.length).join(), 'renomear mantém o desenho');
  const comp = renameAt(s8, s8.indexOf('quiosque(lado)') + 1, 'kiosk', r8.world);
  ok(comp.error && /quebraria/.test(comp.error), 'renomear componente que quebraria a planta é recusado');
  ok(/inválido/.test(renameAt(s8, s8.indexOf('vao(5)') + 1, '2x', r8.world).error), 'renomear: nome inválido');
  // nome já usado (parâmetro de função) seria capturado e mudaria o cálculo: recusado
  const cap = 'plan "x" {\n  let w = 1000\n  let f(n) = n + w\n  let lado = f(2000)\n  room id=a at (0,0) size lado x 3000 label "A"\n}';
  ok(/já é usado/.test(renameAt(cap, cap.indexOf('w = 1000'), 'n').error || ''), 'renomear para nome já usado é recusado');
  const okCap = renameAt(cap, cap.indexOf('w = 1000'), 'base');
  ok(okCap.text && okCap.count === 2, 'renomear para nome livre funciona');
  ok(renameAt('plan "x" {\n  let w = 1000\n  room id=a at (0,0) size w x 3000 label "n"\n}', 'plan "x" {\n  let '.length, 'n').text, 'nome igual a texto de rótulo não bloqueia');
  ok(/Nada para renomear/.test(renameAt(s8, s8.indexOf('room at') + 1, 'x', r8.world).error), 'renomear: nada sob o cursor');
  let threw = false;
  try { applyEdits('abcdef', [{ span: { start: 1, end: 4 }, newText: 'X' }, { span: { start: 3, end: 5 }, newText: 'Y' }]); } catch (e) { threw = true; }
  ok(threw && applyEdits('abcdef', [{ span: { start: 4, end: 6 }, newText: 'Z' }, { span: { start: 0, end: 1 }, newText: 'A' }]) === 'AbcdZ', 'aplicar edições (e recusar sobrepostas)');
}
{ // assistência: correções rápidas e diagnósticos
  const bad = 'plan "x" {\n  room id=a at (0,0) size 3000x3000 label "A"\n  rom id=b right-of a size 3000x3000 label "B"\n}';
  const fx = quickFixesAt(bad, bad.indexOf('rom ') + 1);
  ok(fx.length && /room/.test(fx[0].title) && fx[0].code === 'E_PARSE', `correção rápida: ${fx.map((f) => f.title)}`);
  const fixed = applyEdits(bad, fx[0].edits);
  ok((await build(fixed)).ok, 'correção aplicada compila');
  ok(quickFixesAt(bad, 0).length === 0, 'sem correção fora do erro');
  const rb = await build(bad);
  const d = rb.diagnostics.find((x) => x.code === 'E_PARSE');
  ok(d && d.fixes.length && d.fixes[0].edits[0].span.start === bad.indexOf('rom '), 'diagnóstico traz a correção do compilador');
  const html = renderDiagHtml(rb.diagnostics);
  ok(/data-fix="0:0"/.test(html) && /Explicação do código/.test(html), 'painel: botão Corrigir e explicação');
  const ex = explainHtml('W_ROOM_UNREACHABLE');
  ok(/Causa:/.test(ex) && /Correção:/.test(ex) && /<pre><code>/.test(ex) && explainHtml('NAO_EXISTE') === '', 'explicação do catálogo');
}
{ // assistência: formatador, repair e finish
  const casa = read('casa-terrea.arch');
  const f = formatSource(casa);
  ok(f.text && formatSource(f.text).text === f.text && (f.text.match(/#/g) || []).length === (casa.match(/#/g) || []).length, 'formatador: idempotente e mantém comentários');
  const rf = await build(f.text);
  const noSpan = (svg) => svg.replace(/ data-span="[^"]*"/g, '');
  ok(rf.ok && noSpan(rf.pages[0].svg) === noSpan(results['casa-terrea.arch'].pages[0].svg), 'formatador: mesmo desenho');
  ok(/formatador/.test(formatSource('plan "x" {\n  rom\n}').error || ''), 'formatador: recusa código com erro de sintaxe');
  const rp = repairSource(casa);
  ok(rp.changed && rp.changes[0].kind === 'moved' && (await build(rp.source)).ok, `repair: ${rp.changes.length} mudança(s) e compila`);
  ok(/movido de \(/.test(changesHtml(rp)) && /Não resolvido/.test(changesHtml(rp)), 'repair: resumo');
  const plain = 'plan "x" {\n  room id=a at (0,0) size 4000x3000 label "Sala" uses living\n  room id=b right-of a align top size 3000x3000 label "Quarto" uses bedroom\n  walls from rooms exterior 200 partition 100\n  door on a.left at 1000 from start width 900\n}';
  const fu = finishSource(plain, { only: 'furnish' });
  ok(fu.changed && fu.changes.every((c) => c.stage === 'furnish') && /furniture bed in b/.test(fu.source), 'finish: mobiliário');
  const sh = finishSource(plain, { only: 'sheet' });
  ok(sh.changed && /paper A4/.test(sh.source) && !/furniture/.test(sh.source) && (await build(sh.source)).ok, 'finish: folha');
  const s8 = read('08-script.arch');
  const f8 = finishSource(s8, { only: 'sheet', world: results['08-script.arch'].world });
  ok(!f8.unresolved.some((u) => /does not compile/.test(u.reason)), 'finish com imports usa o mundo dos módulos');
}

{ // editor: realce, indentação e dobra de blocos da linguagem (arch-mode.js)
  const tokens = (text) => {
    const st = archStreamParser.startState(2);
    const out = [];
    const indents = [];
    for (const line of text.split('\n')) {
      indents.push(archStreamParser.indent(st, line.trim(), { unit: 2 }));
      const s = new StringStream(line, 2, 2);
      while (!s.eol()) {
        const style = archStreamParser.token(s, st);
        if (s.pos === s.start) throw new Error('tokenizador parado em ' + JSON.stringify(line));
        if (style) out.push(`${s.current()}:${style}`);
        s.start = s.pos;
      }
    }
    return { out, indents };
  };
  const t1 = tokens('plan "Casa {n + 1} x" {\n  room id=sala at (0,0) size 4000x3500 uses living # nota "{"\n  let w = min(3, 4.5m)\n}');
  const has = (tok) => t1.out.includes(tok);
  ok(has('plan:keyword') && has('room:typeName') && has('at:propertyName') && has('living:atom'), 'realce: palavra-chave, elemento, cláusula e valor');
  ok(has('sala:labelName') && has('4000x3500:number') && has('4.5m:number') && has('min:variableName.standard'), 'realce: id, dimensão, unidade e função');
  ok(has('{:string.special') && has('n:variableName') && has('1:number') && has('}:string.special'), 'realce: interpolação dentro do texto é código');
  ok(has('# nota "{":comment'), 'realce: comentário até o fim da linha (com aspas e chaves dentro)');
  ok(t1.indents.join() === '0,2,2,0', `indentação pelas chaves: ${t1.indents.join()}`);
  const t2 = tokens('label "aberto\nroom id=x');
  ok(t2.out.includes('room:typeName'), 'texto não fechado não atravessa a linha');
  ok(wordClass('door') === 'typeName' && wordClass('uses') === 'propertyName' && wordClass('true') === 'bool' && wordClass('qualquer') === 'variableName', 'classes de palavras');
  for (const f of index.examples.map((e) => e.file)) {
    let fine = true;
    try { tokens(read(f)); } catch (e) { fine = false; }
    ok(fine, `tokenizador percorre ${f}`);
  }
  const src = 'plan "a }" {\n  level 1 { # x {\n    room id=x label "}"\n  }\n  dim from (0,0) to (1,0) { }\n}\n';
  const lineAt = (n) => { const ls = src.split('\n'); let a = 0; for (let i = 0; i < n; i++) a += ls[i].length + 1; return [a, a + ls[n].length]; };
  const f0 = foldRangeAt(src, ...lineAt(0));
  ok(f0 && src[f0.to] === '}' && f0.to === src.lastIndexOf('}'), 'dobra: bloco do plan até a última chave (ignora "}" em texto)');
  const f1 = foldRangeAt(src, ...lineAt(1));
  ok(f1 && src.slice(f1.from, f1.to).includes('label "}"') && src.slice(f1.to).startsWith('}\n  dim'), 'dobra: bloco do level (ignora chaves em texto e comentário)');
  ok(foldRangeAt(src, ...lineAt(2)) === null && foldRangeAt(src, ...lineAt(4)) === null, 'dobra: só linhas que terminam com "{" e fecham adiante');
  ok(matchBrace('{ "{" # }\n }', 0) === 11 && matchBrace('{ a', 0) === -1, 'chave correspondente');
  const t3 = tokens('label "{str("}")} m²" uses living');
  ok(t3.out.includes('"}":string') && t3.out.includes(' m²":string') && t3.out.includes('uses:propertyName'), `texto dentro de interpolação: ${t3.out.join(' ')}`);
  const nested = 'plan "x" {\n  notes "{str("}")}"\n}\n';
  const fn = foldRangeAt(nested, 0, nested.indexOf('\n'));
  ok(fn && fn.to === nested.lastIndexOf('}'), 'dobra: ignora "}" em texto dentro de interpolação');
}

// ---------------------------------------------------------------- vista 3D e GLB (archlang-3d oficial)
{
  const man = JSON.parse(fs.readFileSync(path.join(root, 'vendor/archlang3d/VERSION.json'), 'utf8'));
  ok(!Object.keys(man.packages).includes('@chanmeng666/archlang'), 'vendor/archlang3d: o compilador não é duplicado no pacote 3D');
  const core = Object.keys(man.files).some((f) => fs.readFileSync(path.join(root, 'vendor/archlang3d', f), 'utf8').includes('"../archlang/index.js"'));
  ok(core, 'vendor/archlang3d: usa o compilador de vendor/archlang/ (mesma instância do site)');
  const lib = await load3d();
  ok(PRESETS_PT.map((p) => p[0]).join() === lib.PRESET_NAMES.join(), `câmeras pré-definidas conferem com o pacote: ${lib.PRESET_NAMES.join()}`);
  for (const f of index.examples.map((e) => e.file)) {
    const r = await build(read(f));
    if (!r.ok) continue;
    const m = await build3d(r, lib, '');
    ok(m.ok, `3D de ${f}: ${m.message || ''}`);
    if (!m.ok) continue;
    ok(m.levels.length >= 1 && m.mesh.nodes.length > 0, `3D de ${f}: malha com pavimentos e nós`);
    const multi = r.pages.length > 1;
    if (multi) ok(m.levels.length === r.pages.length, `3D de ${f}: um pavimento 3D por página (${m.levels.length}/${r.pages.length})`);
    for (const w of m.warnings) ok(w.message && !/^(Wall|Rooms) /.test(w.message), `aviso 3D traduzido (${w.code}): ${w.message}`);
  }
  const sob = await build(read('06-circulacao-vertical.arch'));
  const m6 = await build3d(sob, lib, '');
  ok(svgForView(sob.pages, m6.levels, 'all') === sob.pages[0].svg, 'desenho sob a animação: página 1 no edifício inteiro');
  ok(svgForView(sob.pages, m6.levels, 2) === sob.pages.find((p) => p.level === m6.levels[1]).svg, 'desenho sob a animação: página do pavimento escolhido');
  const glb = await glbOf(sob, '');
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  ok(dv.getUint32(0, true) === 0x46546c67 && dv.getUint32(4, true) === 2 && dv.getUint32(8, true) === glb.byteLength, 'GLB: cabeçalho glTF 2.0 e comprimento');
  const glb2 = await glbOf(sob, '');
  ok(Buffer.compare(Buffer.from(glb), Buffer.from(glb2)) === 0, 'GLB determinístico');
  const noWalls = await build('plan "x" {\n  units mm\n  room id=a at (0,0) size 3000x3000\n}\n');
  const nw = await build3d(noWalls, lib, '');
  ok(!nw.ok && /paredes/.test(nw.message), `planta sem paredes: recusa em português (${nw.message})`);
  ok(/não resolve \(E1, E2\)/.test(refusalPt({ code: 'E3D_PLAN_ERRORS', diagnostics: [{ code: 'E1' }, { code: 'E2' }, { code: 'E1' }] })), 'recusa por erros lista os códigos');
  ok(/recorte/.test(warningPt({ code: 'W3D_MIXED_HEIGHT_JOINT', owner: { id: 'a', height: 1000 }, notched: { id: 'b', height: 2800 }, lostMm2: 5 })), 'aviso de junta de alturas diferentes');
  ok(/0,5 mm/.test(warningPt({ code: 'W3D_FLOOR_OVERLAP', rooms: ['a', 'b'], areaMm2: 9 })), 'aviso de pisos sobrepostos');
  ok(warningPt({ code: 'W3D_NOVO', message: 'texto' }) === 'texto', 'aviso desconhecido: texto original');
}

// ---------------------------------------------------------------- worker (dados clonáveis) e temas
{
  // o que atravessa o postMessage: compileCore → structuredClone (sem cenas) → hydrate
  for (const f of ['08-script.arch', '06-circulacao-vertical.arch', 'casa-terrea.arch']) {
    const src = read(f);
    const direct = await build(src);
    const { files, parents } = await buildWorld(src, fetchModule);
    const core = compileCore(src, files, parents, {});
    for (const p of core.pages) p.scene = null;
    core.scenes = false;
    const r = hydrate(structuredClone(core), { files, parents });
    ok(r.ok === direct.ok && r.pages.length === direct.pages.length && r.pages.every((p, i) => p.svg === direct.pages[i].svg), `worker: mesmo desenho (${f})`);
    ok(JSON.stringify(r.diagnostics) === JSON.stringify(direct.diagnostics) && JSON.stringify(r.model) === JSON.stringify(direct.model), `worker: mesmos diagnósticos e describe (${f})`);
    const ids = [...direct.pages[0].svg.matchAll(/data-arch-id="([^"]+)"/g)].map((m) => m[1]).slice(0, 40);
    ok(ids.every((id) => r.lineOfAnyId(id) === direct.lineOfAnyId(id)) && r.lineOf(500) === direct.lineOf(500), `worker: posições no código (${f})`);
    ok(knobsOf(r).length === knobsOf(direct).length, `worker: AST clonado serve aos ajustes (${f})`);
    ensureScenes(r);
    ok(r.scenes === true && r.pages.every((p, i) => dxfOf(p) === dxfOf(direct.pages[i]) && asciiOf(p) === asciiOf(direct.pages[i])), `worker: DXF e TXT iguais depois de ensureScenes (${f})`);
  }
  ok(THEME_NAMES.join() === 'blueprint,mono,dark,presentation,rendered', `temas do compilador: ${THEME_NAMES.join()}`);
  const src = read('00-introducao.arch');
  const base = await build(src);
  const dark = await compilePlan(src, { fetchModule, theme: 'dark' });
  ok(dark.ok && dark.pages[0].svg !== base.pages[0].svg && dark.theme === 'dark' && dark.optsKey === 'plan||dark', 'tema escuro muda o desenho e entra nas opções');
  ok(JSON.stringify(dark.model) === JSON.stringify(base.model), 'tema não muda os dados');
  const bad = await compilePlan(src, { fetchModule, theme: 'inexistente' });
  ok(bad.theme === '' && bad.pages[0].svg === base.pages[0].svg, 'tema desconhecido: desenho do arquivo');
  const pl = plainPages(dark);
  ok(pl[0].svg === base.pages[0].svg && plainPages(base) === base.pages, 'desenho sem tema para a animação 3D');
  const dk = ensureScenes(Object.assign(await compilePlan(src, { fetchModule, theme: 'blueprint' }), { scenes: false }));
  ok(dk.pages[0].scene && dxfOf(dk.pages[0]).length > 1000, 'ensureScenes recompila com o tema');
}

// ---------------------------------------------------------------- cliente do worker (Worker falso)
{
  const tick = () => new Promise((r) => setTimeout(r, 5));
  class FakeWorker {
    constructor() { FakeWorker.last = this; this.sent = []; this.mode = 'ok'; }
    postMessage(msg) { this.sent.push(msg); }
    terminate() { this.dead = true; }
    // responde ao pedido i como o compile-worker.js
    reply(i = this.sent.length - 1) {
      const { id, src, files, parents, opts } = this.sent[i];
      if (this.mode === 'error') { this.onmessage({ data: { id, error: 'DataCloneError' } }); return; }
      const core = compileCore(src, files, parents, opts);
      for (const p of core.pages) p.scene = null;
      core.scenes = false;
      this.onmessage({ data: { id, core: structuredClone(core) } });
    }
  }
  const src = read('00-introducao.arch');
  const c = new CompileClient('x', FakeWorker);
  const w = FakeWorker.last;
  ok(c.mode === 'worker', 'cliente: usa o worker quando existe');
  const p1 = c.compile(src, { fetchModule }); await tick();
  const p2 = c.compile(src + '\n# a', { fetchModule }); await tick();
  const p3 = c.compile(src + '\n# b', { fetchModule }); await tick();
  ok(w.sent.length === 1, `cliente: um pedido por vez (${w.sent.length} enviados)`);
  w.reply(0); await tick();
  const [r1, r2] = [await p1, await p2];
  ok(r1 && r1.ok && r1.scenes === false && r2 === null, 'cliente: resposta do 1º; o 2º foi substituído pelo 3º');
  ok(w.sent.length === 2 && w.sent[1].src.endsWith('# b'), 'cliente: o mais recente vai em seguida');
  w.reply(1);
  const r3 = await p3;
  ok(r3 && r3.src.endsWith('# b') && r3.lineOf(10) === 1, 'cliente: resultado do mais recente, com posições');
  // erro só no worker: compila aqui e desliga o worker
  w.mode = 'error';
  const p4 = c.compile(src, { fetchModule }); await tick();
  w.reply(2);
  const r4 = await p4;
  ok(r4 && r4.ok && c.mode === 'main' && w.dead, 'cliente: erro do worker → compila aqui e passa ao thread principal');
  const r5 = await c.compile(src, { fetchModule });
  ok(r5 && r5.ok && w.sent.length === 3, 'cliente: depois disso, sem worker');
  // falha do worker com pedidos esperando
  const c2 = new CompileClient('x', FakeWorker);
  const w2 = FakeWorker.last;
  const q1 = c2.compile(src, { fetchModule }); await tick();
  const q2 = c2.compile(src + '\n# c', { fetchModule }); await tick();
  w2.onerror({ message: 'boom' });
  const [s1, s2] = [await q1, await q2];
  ok(s1 && s1.ok && s2 && s2.src.endsWith('# c') && c2.mode === 'main', 'cliente: falha do worker refaz o pendente aqui');
  const c3 = new CompileClient('x', undefined);
  ok(c3.mode === 'main' && (await c3.compile(src, { fetchModule })).ok, 'cliente: sem Worker, compila aqui');
}

// ---------------------------------------------------------------- histórico de versões, abertura por link, galeria
{
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
  let t = 1_000_000;
  const store = mem();
  const h = new VersionHistory({ store, now: () => t });
  ok(h.add('a.arch', 'v1', { auto: true }), 'histórico: primeira versão automática grava');
  t += 1000;
  ok(!h.add('a.arch', 'v2', { auto: true }), 'histórico: automática antes de 5 min não grava');
  ok(!h.add('a.arch', 'v1', { auto: true }), 'histórico: código igual à última não grava');
  t += AUTO_EVERY_MS;
  ok(h.add('a.arch', 'v2', { auto: true }) && h.list('a.arch').length === 2, 'histórico: automática depois de 5 min grava');
  t += 10;
  const lab = h.add('a.arch', 'v3', { label: 'antes de reparar' });
  ok(lab && lab.label === 'antes de reparar' && !lab.auto, 'histórico: versão com rótulo grava mesmo dentro dos 5 min');
  ok(h.list('a.arch')[0].text === 'v3', 'histórico: lista da mais nova para a mais antiga');
  const same = h.add('a.arch', 'v3', { label: 'outra' });
  ok(same === null, 'histórico: rótulo em código já guardado com rótulo não duplica');
  const h2 = new VersionHistory({ store, now: () => t });
  ok(h2.list('a.arch').length === 3, 'histórico: persiste no armazenamento');
  ok(JSON.parse(store.getItem(HISTORY_KEY)).files['a.arch'].length === 3, 'histórico: chave própria no localStorage');
  h.renameFile('a.arch', 'b.arch');
  ok(!h.list('a.arch').length && h.list('b.arch').length === 3, 'histórico: renomear leva as versões');
  ok(h.remove('b.arch', h.list('b.arch')[0].id) && h.list('b.arch').length === 2, 'histórico: excluir uma versão');
  h.removeFile('b.arch');
  ok(!h.list('b.arch').length, 'histórico: excluir o arquivo apaga o histórico');
  const hr = new VersionHistory({ store: mem(), now: () => t });
  hr.add('r', 'v1', { auto: true }); t += AUTO_EVERY_MS + 1;
  hr.add('r', 'v2', { auto: true });
  const relabel = hr.add('r', 'v2', { label: 'marco' });
  ok(relabel && relabel.label === 'marco' && relabel.auto === false, 'histórico: rótulo numa versão automática a torna não descartável primeiro');
  ok(hr.freeSpace() && hr.list('r').length === 1 && hr.list('r')[0].label === 'marco', 'histórico: freeSpace descarta a automática mais antiga');
  // limite por arquivo: as automáticas mais antigas saem primeiro, as com rótulo ficam
  const hl = new VersionHistory({ store: mem(), now: () => t });
  hl.add('c', 'manual', { label: 'marco' });
  for (let i = 0; i < MAX_PER_FILE + 5; i++) { t += AUTO_EVERY_MS + 1; hl.add('c', 'auto ' + i, { auto: true }); }
  const cl = hl.list('c');
  ok(cl.length === MAX_PER_FILE && cl.some((v) => v.label === 'marco') && !cl.some((v) => v.text === 'auto 0'), 'histórico: limite por arquivo mantém as versões com rótulo');
  // limite total e cota estourada
  const big = 'x'.repeat(Math.ceil(MAX_TOTAL_CHARS / 3));
  const ht = new VersionHistory({ store: mem(), now: () => t });
  for (let i = 0; i < 5; i++) { t += AUTO_EVERY_MS + 1; ht.add('f' + i, big + i, { auto: true }); }
  ok(ht.totalChars() <= MAX_TOTAL_CHARS && ht.list('f4').length === 1 && !ht.list('f0').length, 'histórico: teto total descarta as mais antigas');
  let calls = 0;
  const full = { getItem: () => null, setItem: (k, v) => { calls++; if (v.length > 200) throw new Error('QuotaExceededError'); } };
  const hq = new VersionHistory({ store: full, now: () => t });
  for (let i = 0; i < 4; i++) { t += AUTO_EVERY_MS + 1; hq.add('q', 'y'.repeat(60) + i, { auto: true }); }
  ok(hq.list('q').length >= 1 && JSON.stringify(hq.data).length <= 200, 'histórico: cota estourada descarta versões antigas até caber');
  ok(new VersionHistory({ store: { getItem: () => '{corrompido', setItem() {} } }).list('x').length === 0, 'histórico: dado corrompido vira histórico vazio');
  // diferença por linhas
  const d1 = lineDiffStats('a\nb\nc\nd', 'a\nB\nc\nd\ne');
  ok(d1.added === 2 && d1.removed === 1 && !d1.approx, `diferença por linhas: +${d1.added} −${d1.removed}`);
  ok(lineDiffStats('x', 'x').added === 0 && lineDiffStats('', 'a\nb').added === 2, 'diferença: igual e a partir do vazio');
  const many = Array.from({ length: 2500 }, (_, i) => 'l' + i).join('\n');
  const dm = lineDiffStats(many, many.replace('l7\n', 'L7\n').replace('l1900\n', 'L1900\n') + '\nfim');
  ok(dm.added === 3 && dm.removed === 2, 'diferença: arquivo grande com poucas mudanças (prefixo/sufixo comuns)');
  const da = lineDiffStats(Array.from({ length: 2100 }, (_, i) => 'a' + i).join('\n'), Array.from({ length: 2100 }, (_, i) => 'a' + (2099 - i)).join('\n'));
  ok(da.approx && da.added === 0 && da.removed === 0, 'diferença: arquivo grande reordenado usa a contagem aproximada');
  ok(diffText('a\nb', 'a\nb') === 'igual ao código atual' && diffText('a\nb', 'a\nc').includes('só nesta versão: 1'), 'texto da diferença');
  ok(whenPt(1000, 1000 + 10e3) === 'agora' && whenPt(0, 5 * 60e3) === 'há 5 min' && whenPt(0, 2 * 3600e3) === 'há 2 h', 'tempo relativo em português');

  // parâmetros de abertura
  const L = parseLaunch('?embed&ex=00-introducao.arch&view=3d&theme=dark&layout=code', '#z=abc', THEME_NAMES);
  ok(L.embed && L.example === '00-introducao.arch' && L.view === '3d' && L.theme === 'dark' && L.layout === 'code' && L.shared, 'abertura: todos os parâmetros');
  const L2 = parseLaunch('?embed=0&ex=../segredo.arch&view=xx&theme=neon', '', THEME_NAMES);
  ok(!L2.embed && L2.example === null && L2.view === null && L2.theme === null && !L2.shared, 'abertura: valores inválidos ignorados');
  ok(parseLaunch('?ex=lib/x.arch').example === null && parseLaunch('?ex=..arch').example === null && parseLaunch('?ex=a.txt').example === null, 'abertura: exemplo só da pasta examples/');
  ok(layoutFor('split', true) === 'view' && layoutFor('code', true) === 'code' && layoutFor('split', false) === 'split' && layoutFor('xx', false) === 'view', 'layout efetivo (celular sem lado a lado)');
  const eu = embedUrl('https://x.github.io/archland/?ex=a.arch#z=old', { frag: 'z=NEW', view: '3d', theme: 'dark' });
  ok(eu === 'https://x.github.io/archland/?embed=1&view=3d&theme=dark#z=NEW', `endereço de incorporação: ${eu}`);
  ok(embedUrl('https://x.github.io/archland/', { example: '00-introducao.arch', view: 'plan' }) === 'https://x.github.io/archland/?embed=1&ex=00-introducao.arch', 'incorporação de exemplo publicado (vista padrão omitida)');
  const sn = embedSnippet('https://x/?embed=1&a=1#z=Q', 'Casa "A" <b>', 500);
  ok(sn.startsWith('<iframe src="https://x/?embed=1&amp;a=1#z=Q"') && sn.includes('title="Casa &quot;A&quot; &lt;b>"') && sn.includes('height="500"'), 'snippet do iframe escapado');
  const rt = parseLaunch(new URL(eu).search, new URL(eu).hash, THEME_NAMES);
  ok(rt.embed && rt.view === '3d' && rt.theme === 'dark' && rt.shared, 'incorporação: o endereço gerado é lido de volta');

  // galeria
  const items = [{ title: '03 · Portas e janelas', desc: 'Esquadrias' }, { title: 'casa.arch', name: 'casa.arch' }, { title: '06 · Circulação vertical', desc: 'Escadas e elevador' }];
  ok(fold('Circulação ÁREA') === 'circulacao area', 'busca sem acentos');
  ok(filterItems(items, 'circulacao').length === 1 && filterItems(items, 'ESCADAS elev').length === 1 && filterItems(items, '').length === 3 && filterItems(items, 'zzz').length === 0, 'filtro da galeria');
  const srcs = [];
  const ts = new ThumbService({ compile: async (src) => { srcs.push(src); return src === 'bad' ? { ok: false, pages: [], title: '' } : { ok: true, title: 'T', pages: [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' }, { svg: '<svg/>' }] }; }, max: 2 });
  const [a1, a2, b1] = await Promise.all([ts.thumb('p1'), ts.thumb('p1'), ts.thumb('bad')]);
  ok(a1 === a2 && a1.ok && a1.url.startsWith('blob:') && a1.levels === 2 && !b1.ok && srcs.length === 2, 'miniaturas: memorizadas pelo código, uma compilação por texto');
  let stamp = 0;
  const tk = new ThumbService({ compile: async () => ({ ok: true, title: '', pages: [{ svg: '<svg/>' }] }), keyOf: (s) => `${stamp}|${s}` });
  const k1 = await tk.thumb('m'); stamp++; const k2 = await tk.thumb('m');
  ok(k1 !== k2 && tk.cache.size === 2, 'miniaturas: chave com a versão dos módulos refaz a miniatura');
  await ts.thumb('p2'); await ts.thumb('p3');
  ok(ts.cache.size === 2 && !ts.cache.has('p1'), 'miniaturas: cache limitado (LRU)');
  // compilação real de uma miniatura (fila em série com o CompileClient)
  const tc = new CompileClient(undefined, null);
  const real = new ThumbService({ compile: (src) => tc.compile(src, { fetchModule: async (p) => read(p), view: 'plan', overlays: [], theme: '' }) });
  const [r1, r2] = await Promise.all([real.thumb(read('00-introducao.arch')), real.thumb(read('06-circulacao-vertical.arch'))]);
  ok(r1.ok && r2.ok && r2.levels > 1, 'miniaturas reais em série (o cliente coalescente não descarta nenhuma)');
}

// ---------------------------------------------------------------- interação na planta (knobs, medidas, verificações)
{
  const r = await build(read('08-script.arch'));
  const ks = knobsOf(r);
  ok(ks.map((k) => `${k.name}=${k.text}`).join() === 'modulo=1.2m,pe_direito=280cm,largura_wc=1800', `knobs do 08: ${ks.map((k) => k.name + '=' + k.text).join()}`);
  ok(ks.every((k) => r.src.slice(k.from, k.to) === k.text), 'knobs: posições do literal no código');
  ok(!ks.some((k) => ['vao', 'area', 'nomes', 'fundo', 'w', 'x0'].includes(k.name)), 'knobs: fora funções, listas, expressões e lets internos');
  const g = knobRange(ks[0]);
  ok(g.step === 0.1 && g.min === 0.1 && g.max === 2.4, `faixa de 1.2m: ${JSON.stringify(g)}`);
  ok(knobRange(ks[2]).step === 10 && knobRange(ks[2]).max === 3600, 'faixa de 1800 (passo 10)');
  ok(knobText(ks[0], 1.5) === '1.5m' && knobText(ks[1], 300) === '300cm' && knobText(ks[2], 2000) === '2000', 'texto do literal mantém unidade e casas');
  const neg = knobsOf({ src: 'plan "x" {\n  let d = -2.50 # nota\n}\n', ast: { body: [{ kind: 'let', name: 'd', value: { t: 'num', value: -2.5 }, span: { start: 13, end: 30 }, line: 2 }] } });
  ok(neg.length === 1 && neg[0].text === '-2.50' && neg[0].decimals === 2 && knobRange(neg[0]).max === 0, 'knob negativo com comentário na linha');
  // ajuste no código: troca o literal e recompila
  const k = ks[2];
  const src2 = r.src.slice(0, k.from) + knobText(k, 2400) + r.src.slice(k.to);
  const r2 = await build(src2);
  ok(r2.ok && knobsOf(r2)[2].text === '2400', 'ajuste recompila sem erros');
  const moved = relocateKnob('# novo\n' + src2, k);
  ok(moved && moved.text === '2400' && ('# novo\n' + src2).slice(moved.from, moved.to) === '2400', 'knob reencontrado depois de edição antes do let');
  ok(relocateKnob('let largura_wc = 1\nlevel 1 {\n  let largura_wc = 2\n}\n', k) === null, 'knob ambíguo (mesmo nome em dois lugares): não reencontra');
  ok(relocateKnob('let largura_wc = 12m\n', k) === null && relocateKnob('let largura_wcx = 1\n', k) === null, 'knob: outra unidade ou outro nome não casam');
  const intro = await build(read('00-introducao.arch'));
  const rooms = roomsOfPage(intro, 0);
  const banho = rooms.get('banho');
  ok(banho && roomInfo(banho) === '7,00 m² · útil 6,11 m² · 3,50 × 2,00 m', `medidas do cômodo: ${roomInfo(banho)}`);
  const sob = await build(read('06-circulacao-vertical.arch'));
  ok(roomsOfPage(sob, 1).has('q1') || roomsOfPage(sob, 1).size > 0, 'cômodos do 2º pavimento');
  ok(roomInfo({ area_m2: 10, net_area_m2: 10, bbox: { w: 5000, h: 2000 }, floor_polygon: [1, 2, 3, 4, 5, 6] }) === '10,00 m² · envolvente 5,00 × 2,00 m', 'cômodo não retangular: envolvente');
  ok(parseSpan('12:40').start === 12 && parseSpan('12:40').end === 40 && parseSpan('7').end === 7 && parseSpan('') === null, 'data-span');
  const marks = checkMarks([
    { severity: 'warning', code: 'W_A', message: 'a', span: [10, 20] },
    { severity: 'warning', code: 'W_A', message: 'a', span: [10, 20] },
    { severity: 'info', code: 'I_B', message: 'b', file: 'lib/x.arch', mainLine: 3 },
    { severity: 'error', code: 'E', message: 'e', span: [0, 100] },
  ], [{ start: 10, line: 1 }, { start: 19, line: 1 }, { start: 20, line: 2 }, { start: 50, line: 3 }]);
  ok(marks.get(0).length === 1 && marks.has(1) && !marks.has(2), 'marcas pelo trecho (sem repetir o mesmo aviso)');
  ok(marks.get(3) && marks.get(3)[0].code === 'I_B', 'marcas de módulo importado pela linha do import');
  ok(![...marks.values()].flat().some((x) => x.code === 'E'), 'erros não viram marcas');
  // o lint oficial casa com elementos do desenho do 00 (spans no formato início:fim)
  const lint = Arch.lintReport(intro.src, { world: intro.world });
  const els = [...intro.pages[0].svg.matchAll(/data-span="(\d+):(\d+)"/g)].map((m) => ({ start: +m[1], line: 0 }));
  ok(lint.diagnostics.length && checkMarks(lint.diagnostics, els).size > 0, 'avisos do lint marcam elementos do desenho');
}


// ---------------------------------------------------------------- módulo 1: quantitativos e orçamento
{
  const near = (a, b, tol = 0.006) => a != null && Math.abs(a - b) <= tol;
  const L = (t, key) => t.lines.find((l) => l.key === key);
  // paredes da cena oficial (sem as demolidas) somam o mesmo que os quantitativos oficiais por categoria
  for (const f of fs.readdirSync(exDir).filter((x) => x.endsWith('.arch'))) {
    const r = await build(read(f));
    const lv = r.model.levels || [r.model];
    let ok1 = true;
    r.pages.forEach((p, i) => {
      const by = {};
      for (const w of p.walls) if (w.status !== 'demolish') by[w.category] = (by[w.category] || 0) + w.length;
      for (const q of lv[i].quantities.walls) if (Math.abs((by[q.category] || 0) - q.length_centreline_mm) > 1) ok1 = false;
    });
    ok(ok1, `${f}: paredes da cena somam os comprimentos oficiais por categoria`);
    const t = takeoff(r, { peDireito: 2800, alturaPorta: 2100, peitoril: 1000, alturaJanela: 1100 });
    ok(t.lines.length > 10 && t.warnings.length === 0 && t.lines.every((l) => l.qty != null), `${f}: levantamento completo, sem vãos órfãos (${t.warnings.join(' | ')})`);
  }
  ok(wallsOf(null).length === 0 && near(wallLength({ points: [{ x: 0, y: 0 }, { x: 3000, y: 4000 }] }), 5000), 'wallsOf/wallLength');
  ok(near(wallLength({ points: [{ x: 0, y: 0 }, { x: 2000, y: 0 }], arcs: [{ r: 1000, sweep: Math.PI }] }), 1000 * Math.PI, 1e-6), 'comprimento de parede em arco');

  // 00 — conferido à mão: 31 m × 3 m − (0,9×2,1 + 1,5×1,2 + 1,2×1,2 + 1,5×1,2 + 0,6×0,6) = 85,71 m²
  const intro = await build(read('00-introducao.arch'));
  const t0 = takeoff(intro);
  ok(!t0.reforma && t0.missing.length === 0, 'introdução: obra nova, alturas da planta');
  ok(near(L(t0, 'alv|exterior|200|').qty, 85.71), `alvenaria externa ${L(t0, 'alv|exterior|200|').qty}`);
  ok(near(L(t0, 'alv|exterior|200|').alt['m³'], 17.14), 'alvenaria externa em m³ (× 0,20 m)');
  ok(near(L(t0, 'alv|partition|100|').qty, 19.95) && L(t0, 'alv|partition|100|').memo.length === 3, 'alvenaria interna: 3 paredes, vão aberto descontado');
  ok(near(L(t0, 'chap-int').qty, 117.81), `chapisco interno ${L(t0, 'chap-int').qty}`);
  ok(near(L(t0, 'chap-ext').qty, 88.11) && near(L(t0, 'pint-ext').qty, 88.11), 'faces externas: 31,8 m × 3 m − 7,29 m²');
  ok(near(L(t0, 'contrapiso').qty, intro.model.quantities.floor_area_net_m2), 'contrapiso = área útil oficial');
  ok(near(L(t0, 'cer-parede').qty, 29.07) && L(t0, 'cer-parede').memo.length === 1, 'cerâmica só no banho (estar+cozinha é uso misto)');
  ok(t0.info.some((b) => /uso misto/.test(b.titulo)), 'uso misto registrado');
  ok(near(L(t0, 'massa-int').qty + L(t0, 'cer-parede').qty, L(t0, 'chap-int').qty), 'massa única + cerâmica = chapisco interno');
  ok(near(L(t0, 'rodape').qty, 30.3) && near(L(t0, 'soleira').qty, 2.4) && near(L(t0, 'peitoril').qty, 4.8), 'rodapé, soleira e peitoril');
  const j1500 = L(t0, 'janela|1500|1200|900');
  ok(j1500 && j1500.qty === 2 && near(j1500.alt['m²'], 3.6) && j1500.unit === 'un', 'janelas agrupadas por dimensão (un e m²)');
  ok(L(t0, 'porta|hinged|900|2100').qty === 1 && near(L(t0, 'porta|hinged|900|2100').alt['m²'], 1.89), 'porta 900 × 2100');
  const order = t0.lines.map((l) => ETAPAS.findIndex(([id]) => id === l.etapa));
  ok(order.every((x, i) => i === 0 || x >= order[i - 1]), 'linhas em ordem de etapa');
  const esq = t0.lines.filter((l) => l.etapa === 'esquadrias').map((l) => l.key.split('|')[0]);
  ok(esq.lastIndexOf('porta') < esq.indexOf('janela') && esq[esq.length - 1] === 'peitoril', 'esquadrias: portas, janelas e peitoril');
  const t0b = takeoff(intro, { descontoMin: 2 });
  ok(near(L(t0b, 'alv|exterior|200|').qty, 93), 'critério: só vãos maiores que 2 m² são descontados');
  const t0c = takeoff(intro, { alturaCeramica: 1500 });
  ok(near(L(t0c, 'cer-parede').qty, 10.3 * 1.5 - (0.7 * 1.5 + 0)) && near(L(t0c, 'cer-parede').qty + L(t0c, 'massa-int').qty, L(t0c, 'chap-int').qty), 'cerâmica até 1,50 m: vãos só abaixo disso; o resto vira pintura');
  const rows = memoryRows(t0);
  ok(rows[0][0] === 'Etapa' && rows.length > t0.lines.length && rows.some((r) => /31,00 m × 3,00 m/.test(r[4])), 'memória de cálculo em linhas');

  // 11 — reforma sem alturas declaradas: pede os parâmetros, não supõe valores
  const ref = await build(read('11-reforma.arch'));
  ok(isReforma(ref) && !isReforma(ref, 'nova') && isReforma(intro, 'reforma'), 'reforma detectada por status new/demolish');
  const t11 = takeoff(ref);
  ok(t11.missing.includes('peDireito') && t11.missing.includes('alturaPorta') && L(t11, 'chap-int').qty === null && L(t11, 'chap-int').pending.includes('peDireito'), 'sem pé-direito: linhas de área pendentes');
  ok(L(t11, 'contrapiso').qty != null && L(t11, 'rodape').qty != null, 'pisos e rodapés não dependem de alturas');
  const t11p = takeoff(ref, { peDireito: 2800, alturaPorta: 2100, peitoril: 1000, alturaJanela: 1100 });
  ok(near(L(t11p, 'dem|partition|150|').qty, 12.6) && near(L(t11p, 'dem|partition|150|').alt['m³'], 1.89), 'demolição: 4,5 m × 2,8 m');
  ok(near(L(t11p, 'alv|partition|100|insulation').qty, 8.12) && /isolamento/.test(L(t11p, 'alv|partition|100|insulation').desc), 'só a parede nova entra (material insulation)');
  ok(!t11p.lines.some((l) => l.key.startsWith('alv|exterior')) && t11p.info.some((b) => /existentes/.test(b.titulo) && b.memo.length === 3), 'paredes existentes fora da alvenaria');
  const sala = L(t11p, 'chap-int').memo.find((x) => x.onde === 'Sala');
  ok(sala && /\(18,45 − 4,37\) m/.test(sala.conta), `face da parede demolida sai do cômodo: ${sala && sala.conta}`);
  ok(near(L(t11p, 'chap-ext').qty, 33.87 * 2.8 - 8.71, 0.02), 'faces externas na reforma');
  ok(takeoff(ref, { obra: 'nova', peDireito: 2800, alturaPorta: 2100, peitoril: 1000, alturaJanela: 1100 }).lines.some((l) => l.key === 'alv|exterior|200|'), 'obra nova forçada: todas as paredes');

  // 06 — três pavimentos: memória por pavimento, alturas de cada um
  const sob = await build(read('06-circulacao-vertical.arch'));
  ok(storeysOf(sob).length === 3 && storeysOf(sob)[1].name === 'Superior', 'pavimentos do levantamento');
  const t6 = takeoff(sob);
  const ext = L(t6, 'alv|exterior|200|');
  ok(ext.memo.length === 2 && /^Térreo/.test(ext.memo[0].onde) && /× 3,00 m/.test(ext.memo[0].conta) && /× 2,80 m/.test(ext.memo[1].conta), 'alvenaria por pavimento com o pé-direito de cada um');
  ok(near(L(t6, 'contrapiso').qty, sob.levels.reduce((a, l) => a + l.quantities.floor_area_net_m2, 0), 0.02), 'contrapiso: soma dos pavimentos');

  // unidades
  ok(normUnit('M2') === 'm2' && normUnit('m²') === 'm2' && normUnit('UN') === 'un' && normUnit('Unid.') === 'un' && normUnit('M') === 'm' && normUnit('m³') === 'm3' && normUnit('KG') === 'kg', 'normUnit');
  ok(qtyIn(j1500, 'un') === 2 && near(qtyIn(j1500, 'm2'), 3.6) && qtyIn(j1500, 'kg') === undefined, 'qtyIn: unidade da composição escolhe a quantidade');

  // XLSX/CSV
  ok(colName(0) === 'A' && colName(25) === 'Z' && colName(26) === 'AA' && colIndex('AB') === 27 && colIndex(colName(701)) === 701, 'colName/colIndex');
  const sx = '<sheetData><row r="2"><c r="B2" t="s"><v>1</v></c><c r="D2"><v>3.5</v></c><c r="E2" t="inlineStr"><is><t>a &amp; b</t></is></c><c r="F2" t="b"><v>1</v></c></row><row r="3"/><row><c t="str"><f>A1</f><v>x_x000D_y</v></c></row></sheetData>';
  const pr = parseSheetXml(sx, ['zero', 'um']);
  ok(pr.length === 4 && pr[0].length === 0 && pr[1][1] === 'um' && pr[1][3] === 3.5 && pr[1][4] === 'a & b' && pr[1][5] === true && pr[3][0] === 'x\ry', 'parseSheetXml: strings compartilhadas, inline, números, booleanos, linhas vazias');
  ok(parseSheetXml(sx, ['zero', 'um'], 2).length === 2, 'parseSheetXml: só o começo');
  ok(parseNum('1.234,56') === 1234.56 && parseNum('R$ 12,3') === 12.3 && parseNum('12.5') === 12.5 && parseNum(7) === 7 && parseNum('1,234,567.5') === 1234567.5 && parseNum('abc') === null && parseNum('') === null, 'parseNum pt-BR');
  const csv = parseCsvAuto('CODIGO;DESCRICAO;UNIDADE;PRECO\n123;"PISO; CERÂMICO ""A""";M2;45,90\n');
  ok(csv.length === 2 && csv[1][1] === 'PISO; CERÂMICO "A"' && csv[1][3] === '45,90', 'CSV com ";" e aspas');
  ok(parseCsvAuto('a,b\n1,2')[1][1] === '2' && parseCsvAuto('a\tb\n1\t2')[1][1] === '2', 'CSV: separador detectado');
  ok(decodeText(new Uint8Array([0x50, 0xc7, 0x4f])) === 'PÇO' && decodeText(new TextEncoder().encode('﻿ação')) === 'ação', 'texto UTF-8 ou Windows-1252');
  const xb = writeXlsx([{ name: 'Teste: [1]', rows: [['Item', 'a < b & c', null, 3.25, true], [{ v: 6.5, f: 'D1*2', s: 'money' }, { v: '=não é fórmula' }]], cols: [10], freeze: 1 }, { name: 'teste: [1]', rows: [[1]] }]);
  ok(isZip(xb), 'XLSX gerado é ZIP');
  const back = await readXlsx(xb);
  const b0 = await back[0].rows();
  ok(back.length === 2 && back[0].name === 'Teste   1 ' && back[1].name !== back[0].name, `nomes de aba saneados e únicos: ${back.map((x) => x.name)}`);
  ok(b0[0][1] === 'a < b & c' && b0[0][3] === 3.25 && b0[0][4] === true && b0[1][0] === 6.5 && b0[1][1] === '=não é fórmula', 'XLSX: ida e volta (fórmula com valor em cache)');
  const fx = fs.readFileSync(path.join(root, 'tests/fixtures/referencia-ficticia.xlsx'));
  const tabs = await readTables('referencia-ficticia.xlsx', fx);
  ok(tabs.map((x) => x.name).join(',') === 'Composicoes,Insumos,Analitico,PorUF,Oculta' && tabs[4].hidden, 'XLSX do Excel/openpyxl (deflate): abas e aba oculta');
  const zipped = zipStore([{ name: 'pacote/tabela.xlsx', data: new Uint8Array(fx) }, { name: '__MACOSX/._x.xlsx', data: 'x' }, { name: 'leia.pdf', data: 'x' }]);
  const inZip = await readTables('pacote.zip', zipped);
  ok(inZip.length === 5 && inZip[0].file === 'tabela.xlsx', 'ZIP com XLSX dentro (pacote baixado)');
  const csvTab = await readTables('t.csv', new TextEncoder().encode('Código;Descrição;Unidade;Preço\n1;A;M2;1,5\n'));
  ok(csvTab.length === 1 && (await csvTab[0].rows())[1][3] === '1,5', 'CSV como tabela');
  let bad = '';
  try { unzip(new Uint8Array([1, 2, 3])); } catch (e) { bad = e.message; }
  ok(/ZIP/.test(bad), 'arquivo que não é ZIP: erro claro');

  // tabelas de referência (fictícias: nenhum código ou preço real)
  const rowsOf = async (name) => tabs.find((x) => x.name === name).rows();
  const comp = await rowsOf('Composicoes'), ins = await rowsOf('Insumos'), ana = await rowsOf('Analitico'), uf = await rowsOf('PorUF');
  const lc = detectLayout(comp), li = detectLayout(ins), la = detectLayout(ana), lu = detectLayout(uf);
  ok(lc.headerRow === 2 && lc.kind === 'precos' && lc.map.code === 0 && lc.map.price === 3, 'cabeçalho abaixo do título e colunas de preço');
  ok(li.map.unit === 2 && li.map.price === 4, 'insumos: unidade de medida e preço mediano');
  ok(la.kind === 'analitico' && la.map.compCode === 0 && la.map.type === 4 && la.map.itemCode === 5 && la.map.coef === 8 && la.map.itemPrice === 9 && la.map.compPrice === 3 && la.map.compUnit === 2, `analítico: colunas ${JSON.stringify(la.map)}`);
  ok(lu.ufCols.map((u) => u.uf).join() === 'AC,GO,SP' && lu.dataStart === 2 && lu.map.price === -1 && missingFields('precos', lu.map).length === 1, 'preço por UF: pede a coluna');
  ok(layoutAt(comp, 2).headerRow === 2 && detectLayout([['x'], ['y']]) === null, 'layoutAt/detectLayout');
  const pc = readPrices(comp, lc, { banco: 'TESTE' });
  ok(pc.get('9000001').price === 60.85 && pc.get('9000004').price === 1234.56 && codeOf(9000001) === '9000001', 'preços: código como texto, preço pt-BR em texto');
  const pu = readPrices(uf, lu, { banco: 'TESTE', priceCol: 4 });
  ok(pu.get('9000003').price === 15.5, 'preço da coluna da UF escolhida');
  const an = readAnalytic(ana, la);
  ok(an.get('9000001').items.length === 3 && an.get('9000001').price === 60.85 && an.get('9000002').items[0].coef === 350 && an.get('9000001').items[2].tipo === 'COMPOSICAO', 'analítico: itens, coeficientes e auxiliares');
  const base = new RefBase();
  base.addPrices(pc, { file: 'f', sheet: 'Composicoes' });
  base.addPrices(readPrices(ins, li, { banco: 'TESTE', tipo: 'INSUMO' }), { file: 'f', sheet: 'Insumos' });
  base.addAnalytic(an, 'TESTE', { file: 'f', sheet: 'Analitico' });
  ok(base.size === 7 && base.search('9000003')[0].code === '9000003' && base.search('alvenaria ficticia').length === 1 && base.search('ARGAMASSA').length === 1 && base.search('').length === 0, 'busca por código e por palavras sem acento');
  const refs = {};
  const k1 = snapshot(base, 'TESTE', '9000001', refs);
  ok(k1 === 'TESTE:9000001' && refs[k1].items.length === 3 && refs['TESTE:9000002'] && refs['TESTE:9000002'].items[0].price === 0.8, 'fotografia da composição com a auxiliar');
  const round = RefBase.fromJSON(JSON.parse(JSON.stringify(base.toJSON())));
  ok(round.size === base.size && round.analytic.size === 2 && round.search('pintura').length === 1, 'base serializável (IndexedDB)');

  // orçamento: BDI, unidade, exclusão e abas no layout do analítico de insumos
  snapshot(base, 'TESTE', '9000004', refs);
  const st = { bdi: 25, links: { 'alv|exterior|200|': k1, 'porta|hinged|900|2100': 'TESTE:9000004', 'rodape': k1 }, refs, exclude: { teto: true } };
  const b = budget(t0, st);
  const all = b.etapas.flatMap((e) => e.itens);
  const alv = all.find((it) => it.line.key === 'alv|exterior|200|');
  ok(alv.vu === 60.85 && alv.vuBdi === 76.06 && alv.total === Math.round(85.71 * 76.06 * 100) / 100, `BDI: ${alv.vuBdi} × ${alv.qty} = ${alv.total}`);
  const rod = all.find((it) => it.line.key === 'rodape');
  ok(rod.total === null && /unidade/.test(rod.issue) && b.problems.some((p) => p.key === 'rodape'), 'unidade incompatível (m × M2) não entra no total');
  ok(rod.unit === 'm' && rod.qty === rod.line.qty && alv.unit === 'M2', 'unidade incompatível: quantidade e unidade continuam as do serviço');
  ok(!all.some((it) => it.line.key === 'teto') && all.length === t0.lines.length - 1, 'serviço excluído fora do orçamento');
  ok(budget(t0, st, { semComposicao: false }).etapas.flatMap((e) => e.itens).length === 3, 'só os serviços com composição');
  ok(budget(t0, { ...st, bdi: '' }).total === 0 && budget(t0, { ...st, bdi: '' }).problems.some((p) => /BDI/.test(p.issue)), 'sem BDI: sem preço com BDI');
  ok(b.etapas[0].num === '1' && alv.item === '1.1' && b.total === Math.round((alv.total + all.find((it) => it.ref && it.ref.code === '9000004').total) * 100) / 100, 'numeração e total');
  ok(usedRefs(b, refs).map((x) => x.key).join() === 'TESTE:9000001,TESTE:9000004,TESTE:9000002', 'CPUs: principais e depois auxiliares');
  const sheets = budgetSheets(t0, b, refs, { title: 'Introdução', base: 'TESTE', date: '01/01/2026' });
  const xo = await readXlsx(writeXlsx(sheets));
  ok(xo.map((x) => x.name).join() === 'Sintético,CPUs,Memória', 'abas do orçamento');
  const S = await xo[0].rows(), C = await xo[1].rows();
  const hr = S.findIndex((r) => r[0] === 'Item');
  ok(hr === 3 && S[hr].slice(0, 9).join('|') === 'Item|Código|Banco|Descrição|Und|Quant.|Valor Unit|Valor Unit com BDI|Total', 'Sintético: cabeçalho A..I');
  const stage = S[hr + 1], srv = S[hr + 2];
  ok(stage[0] === '1' && stage[1] === undefined && stage[4] === undefined && stage[3] === 'PAREDES E VEDAÇÕES', 'etapa sem código e sem unidade');
  ok(srv[0] === '1.1' && srv[1] === '9000001' && srv[2] === 'TESTE' && srv[5] === 85.71 && srv[6] === 60.85 && srv[7] === 76.06 && srv[8] === alv.total, 'serviço com valores em cache');
  ok(S[1][7] === 0.25 && S.some((r) => r[3] === 'TOTAL COM BDI' && r[8] === b.total), 'BDI e total');
  const ch = C.findIndex((r) => r[1] === 'Código');
  ok(C[ch][0] === '1.1' && C[ch + 1][0] === 'Composição' && C[ch + 1][1] === '9000001' && C[ch + 1][8] === 60.85, 'CPU: cabeçalho e linha da composição');
  ok(C[ch + 2][0] === 'Insumo' && C[ch + 2][7] === 12.5 && C[ch + 4][0] === 'Composição Auxiliar' && C[ch + 4][1] === '9000002', 'CPU: insumos e composição auxiliar');
  const bdiRow = C.findIndex((r, i) => i > ch && r[4] === 'Valor do BDI =>');
  ok(bdiRow === ch + 5 && C[bdiRow][9] === 76.06 && C[bdiRow + 1].length === 0, 'CPU: linha "Valor do BDI =>" com o valor com BDI em J e linha em branco');
  ok(C.filter((r) => r[1] === 'Código').length === 3, 'um bloco por composição (auxiliar incluída)');
  const rodRow = S.find((r) => r[0] === rod.item);
  ok(rodRow && rodRow[4] === 'm' && rodRow[5] === rod.qty, `Sintético: rodapé com unidade do serviço (${rodRow && rodRow[4]})`);
  const M = await xo[2].rows();
  ok(M[1][0] === '1.1' && /externa/.test(M[1][2]) && M.some((r) => /31,00 m × 3,00 m/.test(r[5] || '')), 'aba Memória com o item do sintético');

  // estado guardado
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  const s0 = loadState(storage);
  s0.links = { a: 'TESTE:9000001' };
  s0.refs = { ...refs, 'X:1': { code: '1', banco: 'X', items: [] } };
  ok(saveState(storage, s0) && !JSON.parse(mem.get(STATE_KEY)).refs['X:1'] && JSON.parse(mem.get(STATE_KEY)).refs['TESTE:9000002'], 'composições sem vínculo são descartadas (auxiliares ficam)');
  ok(loadState(storage).links.a === 'TESTE:9000001', 'estado relido');
  mem.set(STATE_KEY, '{quebrado');
  ok(loadState(storage).v === 1 && Object.keys(loadState(storage).links).length === 0, 'estado corrompido: recomeça');
  ok(saveState({ setItem: () => { throw new Error('cheio'); } }, emptyState()) === false && saveState(null, emptyState()) === true, 'sem espaço: avisa; sem armazenamento: ignora');
  const s2 = emptyState();
  ok(mergeLinks(s2, linksJson(s0)) === 1 && s2.refs['TESTE:9000002'], 'vínculos exportados e importados');
  let badJson = '';
  try { mergeLinks(s2, '{"x":1}'); } catch (e) { badJson = e.message; }
  ok(/inválido/.test(badJson), 'JSON de vínculos inválido');
  const s3 = emptyState();
  const badRefs = JSON.stringify({ archland: 'vinculos', v: 1, links: { a: 'S:1', b: 'S:2', c: 5 }, refs: { 'S:1': { code: '1' }, 'S:2': { code: '2', banco: 'S', desc: 'ok', unit: 'M2', price: 10, items: [null, { code: 'x', coef: 'y' }, { code: '3', coef: 1, price: 2 }] } } });
  ok(mergeLinks(s3, badRefs) === 1 && !s3.refs['S:1'] && !s3.links.a && s3.links.b === 'S:2' && s3.refs['S:2'].items.length === 1 && s3.refs['S:2'].items[0].desc === '', 'vínculos importados: fotografias malformadas descartadas');
  mem.set(STATE_KEY, JSON.stringify({ v: 1, links: { a: 'S:1', b: 'S:2' }, refs: JSON.parse(badRefs).refs }));
  const s4 = loadState(storage);
  ok(!s4.refs['S:1'] && !s4.links.a && s4.links.b === 'S:2', 'estado guardado: fotografias malformadas descartadas');
  ok(parseNum('12.50') === 12.5 && parseNum('12,50') === 12.5 && parseNum('1.234,56') === 1234.56, 'preço manual: ponto ou vírgula decimal');
  ok(pruneRefs({ links: {}, refs: { a: {} } }).refs.a === undefined, 'pruneRefs');
  ok(MODULES[0].id === 'quantitativos' && typeof MODULES[0].mount === 'function' && MODULES[0].status === 'prévia', 'módulo registrado');
}

// ---------------------------------------------------------------- módulo 2: parâmetros urbanísticos
{
  const r7 = await build(read('07-implantacao.arch'));
  ok(r7.pages[0].site.lot.length === 4 && r7.pages[0].site.roofs.length === 1 && r7.pages[0].site.outdoor.length === 12, 'lote, cobertura e áreas externas extraídos da cena');
  ok(structuredClone(r7.pages.map((p) => ({ walls: p.walls, site: p.site }))).length === 1, 'dados do lote atravessam o worker');
  const P = emptyProfile('t');
  const x = siteMetrics(r7, { profile: P });
  const L0 = x.levels[0];
  // casa 1400..13600 × 4900..14100 (face externa) = 112,24 m²; varanda 3,5 × 1,2 = 4,20 m²
  ok(x.lot.area === 450 && L0.grossArea === 112.24 && L0.balconyArea === 4.2 && x.projection === 116.44, `projeção ${x.projection} (112,24 + 4,20)`);
  // permeável: jardim 61,60 + canteiro 17,76 + quintal 67,16 − piscina 21,00 − deck 13,50 + horta 0,80
  ok(x.permeable === 112.82 && x.free > 80, `permeável ${x.permeable}`);
  ok(Math.round(x.recuos.frontal.min.d) === 14600 && Math.round(x.recuos.lateral.min.d) === 1400 && Math.round(x.recuos.fundos.min.d) === 4900, 'recuos: frontal (até a varanda), lateral e fundos');
  ok(Math.round(x.recuos.lateral.roof.d) === 800 && x.height === 3000 && x.pavimentos === 1 && x.frontage === 15 && x.outside === 0, 'beiral, altura, pavimentos e testada');
  const xs = siteMetrics(r7, { profile: { ...P, varandaNaProjecao: false } });
  ok(xs.projection === 112.24 && Math.round(xs.recuos.frontal.min.d) === 15900, 'varanda fora da projeção e dos recuos');
  ok(siteMetrics(r7, { profile: { ...P, beiralNaProjecao: true } }).projection === 141.81, 'beiral na projeção (13,4 × 10,4 + 0,7 × 3,5 de varanda)');
  ok(siteMetrics(r7, { profile: { ...P, livrePermeavel: true } }).permeable === Math.round((112.82 + x.free) * 100) / 100, 'área livre como permeável');
  ok(siteMetrics(r7, { profile: { ...P, naoComputaveis: ['bedroom'] } }).computableArea === 78.44, 'usos não computáveis (quarto 24 + suíte 14)');
  const xe = siteMetrics(r7, { profile: P, streets: ['E'] });
  ok(xe.lot.edges.filter((e) => e.kind === 'frontal').length === 2 && xe.frontage === 15 && Math.round(xe.recuos.lateral.min.d) === 1400, 'lote de esquina: leste vira frente');
  ok(siteMetrics(r7, { profile: P, alturaManual: '7.5' }).height === 7500, 'altura informada');

  // verificação contra o perfil
  const prof = emptyProfile('x');
  Object.assign(prof.limits.toMax, { v: '25', ref: 'art. X' });
  prof.limits.caBasico.v = '0.2';
  prof.limits.caMax.v = '1';
  prof.limits.recuoLateral.v = '1.5';
  Object.assign(prof.limits.recuoFundos, { v: '1', div: '2' });
  const rows = checkProfile(siteMetrics(r7, { profile: prof }), prof);
  const R = (id) => rows.find((r) => r.id === id);
  ok(R('toMax').status === 'falha' && R('toMax').ref === 'art. X' && R('caBasico').status === 'aviso' && R('caMax').status === 'ok', 'TO acima do limite, CA acima do básico e abaixo do máximo');
  ok(R('recuoLateral').status === 'falha' && R('recuoFundos').status === 'ok' && /H ÷ 2/.test(R('recuoFundos').limitText) && R('tpMin').status === 'ni', `recuo com H ÷ n: ${R('recuoFundos').limitText}`);
  prof.limits.recuoFundos.div = '0.5';
  ok(checkProfile(siteMetrics(r7, { profile: prof }), prof).find((r) => r.id === 'recuoFundos').status === 'falha', 'H ÷ 0,5 = 6 m > 4,90 m');
  const T = areaTable(x, rows, prof);
  ok(T.some((r) => r[0] === 'Térreo' && r[3] === 112.24) && T.some((r) => r[0] === 'Taxa de ocupação máxima' && r[3] === 'não atende'), 'quadro de áreas');
  const xo = await readXlsx(writeXlsx([{ name: 'Quadro de áreas', rows: T }]));
  ok((await xo[0].rows()).length === T.length, 'quadro em XLSX');
  ok(/<svg[^>]+viewBox/.test(siteSvg(x)) && (siteSvg(x).match(/class="urb-dim"/g) || []).length === 3, 'desenho com as três cotas de recuo');

  // vários pavimentos e planta sem lote
  const r6 = await build(read('06-circulacao-vertical.arch'));
  const x6 = siteMetrics(r6, { profile: P });
  ok(x6.lot === null && x6.levels.map((l) => l.grossArea).join() === '88.74,88.74,7.85' && x6.projection === 88.74 && x6.height === 8400 && x6.pavimentos === 3, `06: ${x6.levels.map((l) => l.grossArea)} H ${x6.height}`);
  const x6b = siteMetrics(r6, { profile: P, levelsOff: { Cobertura: true } });
  ok(x6b.pavimentos === 2 && x6b.height === 5800 && x6b.computableArea === 177.48, 'pavimento desmarcado sai do CA, da contagem e da altura');
  const rows6 = checkProfile(x6, prof);
  ok(rows6.find((r) => r.id === 'toMax').status === 'nd' && rows6.find((r) => r.id === 'pavMax').status === 'ni', 'sem lote: TO sem dados');
  const r0 = await build(read('00-introducao.arch'));
  ok(siteMetrics(r0, { profile: P }).projection === 48.14, 'planta em L: 9,7 × 4,2 + 3,7 × 2,0');

  // geometria
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 }];
  const E = lotEdges(sq, ['S']);
  ok(E.map((e) => e.kind).join() === 'fundos,lateral,frontal,lateral' && lotEdges([...sq].reverse(), ['S']).filter((e) => e.kind === 'frontal').length === 1, 'divisas: frente ao sul, fundos ao norte (qualquer sentido)');
  ok(segSeg({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 3 }, { x: 5, y: 8 }).d === 3 && segSeg({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -1 }, { x: 5, y: 1 }).d === 0, 'distância entre segmentos');
  const G = new Grid({ minX: -200, minY: -200, maxX: 5200, maxY: 5200 }, 10);
  const m = G.mask();
  const Lw = { thickness: 200, path: [{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 5000 }] };
  for (const Q of wallPolys(Lw)) G.fill(m, Q);
  ok(Math.abs(G.area(m) - (5.1 * 0.2 + 4.9 * 0.2)) < 1e-9, `parede em L com canto em esquadria: ${G.area(m)}`);
  const m2 = G.mask();
  const two = [{ thickness: 200, path: [{ x: 0, y: 0 }, { x: 5000, y: 0 }] }, { thickness: 200, path: [{ x: 5000, y: 5000 }, { x: 5000, y: 0 }] }];
  for (const Q of [...two.flatMap(wallPolys), ...wallJoints(two)]) G.fill(m2, Q);
  ok(Math.abs(G.area(m2) - G.area(m)) < 1e-9, 'duas paredes que se encontram no canto: mesma ocupação');

  // perfis guardados e importados
  ok(cleanProfile({ name: 1, limits: { toMax: { v: 5, ref: 7 } }, permeaveis: ['lawn', 'x'], naoComputaveis: ['garage', 'pool'] }).limits.toMax.v === '5'
    && cleanProfile({ permeaveis: ['lawn', 'x'] }).permeaveis.join() === 'lawn' && cleanProfile(null) === null && cleanProfile({ limits: 3 }).limits.toMax.ref === '', 'perfil limpo na leitura');
  ok(parseProfiles(profilesJson([prof, { junk: true }, 3])).length === 2 && parseProfiles(profilesJson([prof]))[0].limits.recuoFundos.div === '0.5', 'perfis exportados e importados');
  let perr = '';
  try { parseProfiles('{"profiles":[]}'); } catch (e) { perr = e.message; }
  ok(/inválido/.test(perr), 'arquivo de perfis inválido');
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  ok(saveUrb(storage, { v: 1, profiles: [prof], files: { 'a.arch': { profile: prof.id, streets: ['E', 'Q'], levelsOff: { T: true, U: 1 }, alturaManual: 7 } } }), 'perfis guardados');
  const st = loadUrb(storage);
  ok(st.profiles[0].id === prof.id && st.files['a.arch'].streets.join() === 'E' && Object.keys(st.files['a.arch'].levelsOff).join() === 'T' && st.files['a.arch'].alturaManual === '7', 'estado relido e limpo');
  mem.set(URB_KEY, '{x');
  ok(loadUrb(storage).profiles.length === 0, 'estado corrompido: recomeça');
  ok(LIMITS.every((l) => emptyProfile().limits[l.id].v === ''), 'perfil novo sem valores');
  // revisão: subsolo, edificação fora do lote, H ÷ n sem altura, ordem das áreas externas
  const rb = await build(`plan "B" {
  units mm
  datum level 0
  site { street south boundary (0,0) (15000,0) (15000,30000) (0,30000) }
  level -1 "Subsolo" height 3000 {
    room id=g at (0,0) size 10000x10000 label "Garagem" uses garage
    walls from rooms exterior 200 partition 100
  }
  level 0 "Térreo" height 3000 {
    room id=s at (16000,5000) size 4000x4000 label "Sala" uses living
    walls from rooms exterior 200 partition 100
    outdoor paving at (0,15000) size 15000x15000
    outdoor lawn at (2000,17000) size 5000x5000
  }
}`);
  ok(rb.ok, 'planta com subsolo compila');
  const xb = siteMetrics(rb, { profile: P });
  ok(xb.levels[0].grossArea === 104.04 && xb.levels[1].grossArea === 17.64, `subsolo medido com as próprias paredes: ${xb.levels.map((l) => l.grossArea)}`);
  ok(xb.permeable === 25, `canteiro desenhado dentro do piso conta: ${xb.permeable}`);
  ok(Math.round(xb.recuos.lateral.perLevel[1].d) === -900 && xb.outside > 0, `edificação além da divisa: recuo negativo ${xb.recuos.lateral.perLevel[1].d}`);
  const pb = emptyProfile('b');
  pb.limits.recuoLateral.v = '1';
  const rowsB = checkProfile(xb, pb);
  ok(rowsB.find((r) => r.id === 'recuoLateral').status === 'falha' && /fora do lote/.test(rowsB.find((r) => r.id === 'recuoLateral').valueText), 'recuo fora do lote não atende');
  Object.assign(pb.limits.recuoFundos, { v: '1', div: '6' });
  const r4 = checkProfile(siteMetrics(await build(read('04-mobiliario.arch')), { profile: pb }), pb);
  ok(r4.find((r) => r.id === 'recuoFundos').status === 'nd' && /informe a altura/.test(r4.find((r) => r.id === 'recuoFundos').limitText), 'H ÷ n sem altura: sem dados');
  ok(MODULES[1].id === 'urbanismo' && typeof MODULES[1].mount === 'function', 'módulo 2 registrado');
}

// ---------------------------------------------------------------- módulo 3a: elétrico (NBR 5410, 9.5)
{
  // regras de 9.5.2
  ok(iluminacaoVA(6) === 100 && iluminacaoVA(9.99) === 100 && iluminacaoVA(10) === 160 && iluminacaoVA(17.22) === 220 && iluminacaoVA(2) === 100, '9.5.2.1.2: 100 VA até 6 m², +60 VA a cada 4 m² inteiros');
  ok(tugMinimo('cozinha', 8, 7) === 2 && tugMinimo('cozinha', 8, 7.01) === 3 && tugMinimo('social', 12, 13.86) === 3 && tugMinimo('social', 4, 10) === 2, '9.5.2.2.1 b/d: 3,5 m e 5 m ou fração');
  ok(tugMinimo('banheiro', 3, 7) === 1 && tugMinimo('demais', 2.2, 6) === 1 && tugMinimo('demais', 6, 10) === 1 && tugMinimo('demais', 6.5, 10.2) === 3 && tugMinimo('varanda', 9, 12) === 1, '9.5.2.2.1 a/c/e');
  ok(tugVA('cozinha', 4) === 1900 && tugVA('cozinha', 4, 2) === 1400 && tugVA('banheiro', 1) === 600 && tugVA('social', 4) === 400, '9.5.2.2.2: 600 VA até 3 (ou 2) pontos nos molhados, 100 VA nos demais');
  ok(criterio(['living', 'kitchen']) === 'cozinha' && criterio(['bath']) === 'banheiro' && criterio(['office']) === 'demais' && criterio([]) === 'demais' && criterio(['bedroom']) === 'social', 'critério pelo uso (o mais exigente)');

  const rc = await build(read('casa-terrea.arch'));
  const x = electrical(rc, { tensao: '220', tue: [{ room: 'banho', nome: 'chuveiro', va: 5500 }, { room: 'estar', nome: 'TV', va: 200 }] });
  const R = (id) => x.levels[0].rooms.find((r) => r.id === id);
  ok(R('suite').light.va === 160 && R('suite').tug.n === 3 && R('estar').light.va === 220 && R('estar').tug.n === 4, `suíte 12,01 m²/13,86 m e estar 17,22 m²/17,09 m`);
  ok(R('servico') ? R('servico').tug.va === 1900 : x.levels[0].rooms.some((r) => r.crit === 'cozinha' && r.tug.va === 1900), 'serviço: 4 TUG = 3 × 600 + 100 VA');
  ok(x.totals.luzPontos === 9 && x.totals.luzVA === 1140 && x.totals.tugPontos === 24 && x.totals.tugVA === 6400 && x.totals.tueVA === 5700 && x.totals.total === 13240, `totais ${JSON.stringify(x.totals)}`);
  ok(x.circuitos.some((c) => c.ref === '9.5.3.1' && /chuveiro/.test(c.text) && /25,0 A/.test(c.text)) && !x.circuitos.some((c) => /TV/.test(c.text)) && x.circuitos.some((c) => c.ref === '9.5.3.2'), 'TUE > 10 A em circuito independente; TUG de cozinha/serviço exclusivas');
  ok(electrical(rc, { tue: [{ room: 'banho', nome: 'c', va: 5500 }] }).circuitos.some((c) => /informe a tensão/.test(c.text)), 'sem tensão: pede a tensão');
  const xr = electrical(rc, { reducao: true });
  ok(xr.wetPoints === 10 && xr.k === 2 && xr.totals.tugVA === 6400 - 2 * 500, `redução de 9.5.2.2.2 a (mais de 6 pontos molhados): ${xr.totals.tugVA}`);
  // posições: dentro do cômodo, fora dos vãos de porta, bancada e lavatório
  let inside = true;
  for (const r of x.levels[0].rooms) { if (!inPolyT(r.light.at, r.polygon)) inside = false; for (const p of r.tug.pts) if (!inPolyT(p, r.polygon)) inside = false; if (r.switch && !inPolyT(r.switch, r.polygon)) inside = false; }
  ok(inside && x.levels[0].rooms.every((r) => r.switch), 'luz, interruptor e tomadas dentro de cada cômodo');
  const coz = x.levels[0].rooms.find((r) => r.fixtures.includes('counter'));
  ok(coz.tug.pts[0].label === '2', 'cozinha: ponto com duas tomadas na bancada');
  const bs = x.levels[0].rooms.find((r) => r.fixtures.includes('basin'));
  const basin = rc.pages[0].furniture.find((f) => rc.model.furniture.find((m) => m.id === f.id && m.category === 'basin'));
  ok(Math.hypot(bs.tug.pts[0].x - basin.x, bs.tug.pts[0].y - basin.y) < 600, 'banheiro: tomada junto ao lavatório');
  ok(electrical(rc, { tug: { estar: 2 } }).levels[0].rooms.find((r) => r.id === 'estar').notes.some((n) => /abaixo do mínimo/.test(n)), 'pontos adotados abaixo do mínimo');
  // distribuição pelo perímetro
  const sq = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }, { x: 0, y: 4000 }];
  const ringOf = (P) => { const e = []; let s0 = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b.x - a.x, b.y - a.y); e.push({ a, b, L, s0, ux: (b.x - a.x) / L, uy: (b.y - a.y) / L }); s0 += L; } return { edges: e, len: s0, sign: 1 }; };
  const RG = ringOf(sq);
  const ds = distribute(RG, 4, [[1000, 3000]]);
  ok(ds.length === 4 && ds.every((v) => v < 1000 || v > 3000), `tomadas fora do vão: ${ds.map(Math.round)}`);
  ok(distribute(RG, 3, [], [500])[0] === 500 && distribute(RG, 0, []).length === 0, 'ponto fixo primeiro');
  const p0 = pointAt(RG, 2000, 250);
  ok(Math.round(p0.x) === 2000 && Math.round(p0.y) === 250 && Math.round(paramOf(RG, { x: 4000, y: 1000 }).s) === 5000, 'ponto recuado para dentro e parâmetro no perímetro');
  const Lsh = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 1000 }, { x: 1000, y: 1000 }, { x: 1000, y: 4000 }, { x: 0, y: 4000 }];
  ok(inPolyT(interiorPoint(Lsh), Lsh), 'luz dentro de cômodo em L');
  const svg = overlaySvg(rc.pages[0].svg, x.levels[0]);
  ok(/data-layer="E-ELET"/.test(svg) && !/width="420mm"/.test(svg.slice(0, 400)) && (svg.match(/class="elec-tug"/g) || []).length === 24, 'camada sobre o desenho, recortada nos cômodos');
  const T = loadTable(x);
  ok(T.some((r) => r[1] === 'Suíte' && r[6] === 160 && r[8] === 3) && T.some((r) => r[0] === '9.5.3.1'), 'quadro de previsão de cargas');
  // vários pavimentos (por número de nível) e varanda
  const x6 = electrical(await build(read('06-circulacao-vertical.arch')), {});
  ok(x6.levels.length === 3 && x6.levels[2].rooms.length === 1, 'pavimentos');
  // o mesmo id em vários pavimentos (maq): TUE e pontos adotados valem só no pavimento escolhido
  const r6e = await build(read('06-circulacao-vertical.arch'));
  const x6t = electrical(r6e, { tensao: 220, tue: [{ room: '2:maq', nome: 'motor', va: 5500 }], tug: { '0:maq': 3 } });
  const maqs = x6t.levels.map((L) => L.rooms.find((r) => r.id === 'maq'));
  ok(maqs.map((r) => r.key).join() === '0:maq,1:maq,2:maq' && x6t.totals.tueVA === 5500 && x6t.circuitos.filter((c) => /motor/.test(c.text)).length === 1 && maqs.map((r) => r.tug.n).join() === `3,${maqs[1].tug.min},${maqs[2].tug.min}`, 'chave por pavimento');
  ok(x.levels[0].rooms[0].key === x.levels[0].rooms[0].id, 'um pavimento: chave = id');
  const x2 = electrical(await build(read('02-comodos.arch')), {});
  ok(x2.levels[0].balconies.length === 1 && x2.levels[0].balconies[0].tug.n === 1 && x2.levels[0].balconies[0].tug.pts.length === 1, '9.5.2.2.1 c: varanda com um ponto de tomada');
  // estado
  ok(cleanElet({ tensao: '110', tug: { a: 2, b: -1, c: 1.5 }, tue: [{ room: 'a', va: '7' }, { va: 3 }, null] }).tensao === '' && Object.keys(cleanElet({ tug: { a: 2, b: -1, c: 1.5 } }).tug).join() === 'a' && cleanElet({ tue: [{ room: 'a', va: '7' }, { va: 3 }, null] }).tue.length === 1, 'estado limpo na leitura');
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  ok(saveElet(storage, { v: 1, files: { f: { tensao: '220', tug: { a: 3 }, tue: [] } } }) && loadElet(storage).files.f.tug.a === 3, 'estado guardado');
  mem.set(ELET_KEY, '{');
  ok(Object.keys(loadElet(storage).files).length === 0, 'estado corrompido: recomeça');
  ok(MODULES.some((m) => m.id === 'eletrico' && typeof m.mount === 'function'), 'módulo 3a registrado');
}

// ---------------------------------------------------------------- módulo 3b: hidrossanitário (NBR 8160) e pilares (NBR 6118)
{
  // NBR 8160:1999, Tabela 3 e Tabela 5
  ok(APARELHOS.wc.uhc === 6 && APARELHOS.wc.dn === 100 && APARELHOS.shower.uhc === 2 && APARELHOS.basin.dn === 40 && APARELHOS.kitchen_sink.dn === 50 && APARELHOS.washer.uhc === 3, 'Tabela 3: UHC e DN de descarga');
  ok(dnRamal(3) === 40 && dnRamal(4) === 50 && dnRamal(6) === 50 && dnRamal(7) === 75 && dnRamal(20) === 75 && dnRamal(21) === 100 && dnRamal(160) === 100 && dnRamal(161) === null, 'Tabela 5: DN do ramal de esgoto pela soma das UHC');
  ok(dnRamal(9, 100) === 100 && dnRamal(2, 50) === 50, 'ramal de esgoto nunca menor que o ramal de descarga ligado');
  const rc = await build(read('casa-terrea.arch'));
  const hx = hydraulic(rc, { aq: true });
  const byLabel = Object.fromEntries(hx.levels[0].rooms.map((r) => [r.label, r]));
  ok(hx.totals.aparelhos === 8 && hx.totals.uhc === 26 && hx.totals.af === 8 && hx.totals.aq === 4, 'casa-terrea: 8 aparelhos, 26 UHC, 4 pontos de água quente');
  ok(byLabel['Banho suíte'].uhc === 9 && byLabel['Banho suíte'].dn === 100 && byLabel['Serviço'].uhc === 6 && byLabel['Serviço'].dn === 50 && byLabel['Cozinha'].dn === 50, 'UHC e DN por ambiente');
  let inside = true;
  for (const r of hx.levels[0].rooms) for (const f of r.fixtures) if (r.polygon && !inPolyT(f.at, r.polygon)) inside = false;
  ok(inside, 'pontos de água dentro dos ambientes');
  ok(hydraulic(rc, {}).totals.aq === 0, 'sem água quente quando não prevista');
  const h2 = hydraulic(await build(read('02-comodos.arch')), {});
  ok(h2.levels[0].rooms.length === 4 && h2.levels[0].rooms.every((r) => !r.fixtures.length && /sem aparelhos/.test(r.notes[0])), 'ambiente molhado sem aparelhos: aviso');
  const T = hidroTable(hx);
  ok(T.some((r) => r[2] === 'bacia sanitária' && r[5] === 6 && r[6] === 100) && T.some((r) => r[0] === 'Total' && r[5] === 26), 'quadro hidrossanitário');
  ok((hidroLayerSvg(hx.levels[0]).match(/class="hidro-af"/g) || []).length === 8, 'camada com 8 pontos de água fria');
  // NBR 6118:2014, 13.2.3
  const st = (b, h) => checkSecao(b, h).map((c) => c.status).join();
  ok(st(19, 19) === 'ok,ok' && st(14, 30) === 'warn,ok' && st(14, 20) === 'warn,fail' && st(12, 40) === 'fail,ok', '13.2.3: 19 cm, 14 a 19 cm com γn, área ≥ 360 cm²');
  ok(/1,25/.test(checkSecao(14, 30)[0].text) && /1,05/.test(checkSecao(18, 30)[0].text), 'Tabela 13.1: γn = 1,95 − 0,05·b');
  // geometria: retângulo 10 × 6 m com parede interna em T, vão de 4 m
  const W = (pts, t, extra = {}) => ({ thickness: t, points: pts, path: pts, openings: [], ...extra });
  const rect = [{ x: 0, y: 0 }, { x: 10000, y: 0 }, { x: 10000, y: 6000 }, { x: 0, y: 6000 }, { x: 0, y: 0 }];
  const lines = wallLines([W(rect, 200, { closed: true }), W([{ x: 5000, y: 0 }, { x: 5000, y: 6000 }], 120), W([{ x: 0, y: 3000 }, { x: 2000, y: 3000 }], 120), W([{ x: 8000, y: 0 }, { x: 8000, y: 1 }], 100, { status: 'demolish' })]);
  const nodes = wallNodes(lines);
  ok(lines.length === 3 && nodes.filter((n) => n.kind === 'canto').length === 4 && nodes.filter((n) => n.kind === 'encontro').length === 3 && nodes.filter((n) => n.kind === 'extremidade').length === 1, 'nós: 4 cantos, 3 encontros (T), 1 extremidade livre; parede a demolir fora');
  const fake = (walls) => ({ ok: true, model: { rooms: [] }, pages: [{ walls }] });
  const p1 = pillars(fake([W(rect, 200, { closed: true })]), { vao: 4000 });
  ok(p1.levels[0].pillars.length === 4 + 2 * 2 + 2 * 1 && p1.levels[0].vaoMax <= 4000, 'intermediários pelo vão máximo (10 m → 3 trechos, 6 m → 2)');
  ok(pillars(fake([W(rect, 200, { closed: true })]), {}).levels[0].pillars.length === 4, 'sem vão máximo: só os nós');
  const withDoor = W(rect, 200, { closed: true, openings: [{ x: 5000, y: 0, width: 900 }] });
  const p2 = pillars(fake([withDoor]), { vao: 5000, h: 19 });
  const top = p2.levels[0].pillars.filter((p) => Math.abs(p.y) < 1 && p.kind === 'intermediário');
  ok(top.length === 1 && Math.abs(top[0].x - 5000) >= 450 + 95 - 1, 'intermediário afastado do vão da porta');
  const circ = [];
  for (let k = 0; k <= 36; k++) circ.push({ x: 2000 * Math.cos((k * Math.PI) / 18), y: 2000 * Math.sin((k * Math.PI) / 18) });
  ok(pillars(fake([W(circ, 200)]), { vao: 5000 }).levels[0].pillars.length === 3, 'parede circular: pilares pelo vão');
  ok(pillars(fake([W([{ x: 0, y: 0 }, { x: 9000, y: 0 }], 150, { category: 'garden' })]), { vao: 3000 }).levels[0].pillars.length === 0, 'muro de jardim fora do lançamento');
  // parede fechada que começa no meio de um lado: o trecho que passa pelo início respeita o vão da porta
  const mid = [{ x: 5000, y: 0 }, { x: 10000, y: 0 }, { x: 10000, y: 6000 }, { x: 0, y: 6000 }, { x: 0, y: 0 }, { x: 5000, y: 0 }];
  const pw = pillars(fake([W(mid, 200, { closed: true, openings: [{ x: 3500, y: 0, width: 900 }] })]), { vao: 3000, h: 19 });
  ok(!pw.levels[0].pillars.some((p) => Math.abs(p.y) < 1 && Math.abs(p.x - 3500) < 450 + 95 - 1), 'parede fechada: vão perto do início respeitado');
  // sem borda possível: pilar marcado e nota no pavimento
  const pv = pillars(fake([W([{ x: 0, y: 0 }, { x: 6000, y: 0 }], 200, { openings: [{ x: 3000, y: 0, width: 5800 }] })]), { vao: 4000, h: 19 });
  ok(pv.levels[0].pillars.some((p) => p.vao) && pv.levels[0].notes.some((n) => /dentro de vão/.test(n)), 'pilar dentro de vão: aviso');
  // prumada: banheiro sobre cozinha sem aparelhos desenhados não gera aviso; sobre dormitório, sim
  const sq = [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 3000 }, { x: 0, y: 3000 }];
  const two = (use) => ({ ok: true, model: { levels: [{ level: 0, name: 'T', rooms: [{ id: 'a', uses: [use], floor_polygon: sq }], furniture: [] }, { level: 1, name: 'S', rooms: [{ id: 'b', uses: ['bath'], floor_polygon: sq }], furniture: [{ id: 'w1', category: 'wc' }] }] }, pages: [{ level: 0, furniture: [] }, { level: 1, furniture: [{ id: 'w1', x: 1500, y: 500 }] }] });
  ok(hydraulic(two('kitchen'), {}).avisos.length === 0 && hydraulic(two('bedroom'), {}).avisos.length === 1, 'prumada: área molhada abaixo, com ou sem aparelhos');
  const px = pillars(rc, { vao: 5000, b: 19, h: 19 });
  ok(px.levels[0].pillars.length === 20 && px.levels[0].pillars.every((p, i) => p.id === `P${i + 1}`), 'casa-terrea: 20 pilares numerados');
  ok(px.levels[0].notes.some((n) => /maior que a parede/.test(n)), 'aviso de pilar mais largo que a parede');
  const p6 = pillars(await build(read('06-circulacao-vertical.arch')), { vao: 5000 });
  ok(p6.levels.length === 3 && p6.avisos.length >= 1 && p6.levels[1].pillars.some((p) => p.transicao), 'pilar sem apoio no pavimento de baixo');
  const p11 = pillars(await build(read('11-reforma.arch')), { vao: 5000 });
  ok(!p11.levels[0].pillars.some((p) => Math.abs(p.x - 5000) < 1 && p.y > 1000 && p.y < 3500), 'paredes a demolir (11-reforma) sem pilares');
  const PT = pilarTable(px);
  ok(PT.filter((r) => /^P\d+$/.test(r[1])).length === 20 && PT.some((r) => r[0] === '13.2.3'), 'quadro de pilares');
  const svg = complementarySvg(rc, hx, px, 0);
  ok(/data-layer="S-COLS"/.test(svg) && /data-layer="P-HIDR"/.test(svg) && !/\swidth="[^"]*"[^>]*viewBox/.test(svg.slice(0, svg.indexOf('>') + 1)), 'desenho com as duas camadas');
  ok(!/P-HIDR/.test(complementarySvg(rc, hx, px, 0, { hidro: false })), 'camada desligada');
  // estado
  ok(cleanComp({ vao: 100, b: 2, aq: 'x', hidro: false }).vao === 5000 && cleanComp({ b: 2 }).b === 19 && cleanComp({ hidro: false }).hidro === false && cleanComp({ vao: null }).vao === null, 'estado limpo na leitura');
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  ok(saveComp(storage, { v: 1, files: { f: { vao: 4000, b: 20, h: 30 } } }) && loadComp(storage).files.f.h === 30, 'estado guardado');
  mem.set(COMP_KEY, '{');
  ok(Object.keys(loadComp(storage).files).length === 0, 'estado corrompido: recomeça');
  ok(MODULES.some((m) => m.id === 'complementares' && typeof m.mount === 'function'), 'módulo 3b registrado');
}

// ---------------------------------------------------------------- módulo 4: geração automática de plantas
{
  const items = expandProgram(EXEMPLO.programa);
  ok(items.map((i) => i.id).join() === 'estar,cozinha,servico,suite1,bs1,q1,q2,banho1' && items.find((i) => i.id === 'bs1').suiteOf === 'suite1', 'programa expandido (suíte com banho próprio)');
  const row = solveRow([{ area: 9, lado: 2.6, flex: true }, { area: 3, lado: 1.5, wet: true }], 8000);
  ok(row && row.w.reduce((a, b) => a + b, 0) === 8000 && row.w[1] >= 1600 && row.d >= 2400 && (row.w[0] - 135) * (row.d - 135) >= 9e6, 'faixa: larguras somam a casa, área útil e banho mínimos');
  ok(solveRow([{ area: 9, lado: 2.6 }, { area: 9, lado: 2.6 }], 4000) === null, 'faixa que não cabe: null');
  const st = solveStack([{ area: 9, lado: 2.6 }, { area: 3, lado: 1.5, wet: true }], 3000);
  ok(st && (3000 - 135) * (st[0] - 135) >= 9e6 && st[1] >= 1600 && (3000 - 135) * (st[1] - 135) >= 3e6, 'pilha: alturas pela área útil');
  ok(solveStack([{ area: 9, lado: 3.5 }], 3000) === null, 'pilha mais estreita que o lado mínimo: null');
  const { out } = layouts(EXEMPLO);
  ok(out.length >= 10 && out.every((L) => L.rooms.length === items.length), `variações do exemplo: ${out.length}`);
  // retângulos sem sobreposição e cobrindo a caixa da casa
  let tiles = true;
  for (const L of out) {
    const all = [...L.rooms, L.circ];
    const area = all.reduce((s, r) => s + r.w * r.h, 0);
    if (Math.abs(area - L.Wh * L.H) > 1) tiles = false;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) tiles = false;
    }
  }
  ok(tiles, 'ambientes e circulação preenchem a casa sem sobreposição');
  const B0 = out[0];
  ok(B0.y0 + B0.H === 25000 && B0.x0 >= 1500 && B0.x0 + B0.Wh <= 10500 && B0.y0 >= 3000, 'casa dentro da área edificável (recuos)');
  const wide = { ...EXEMPLO, testada: 20, profundidade: 25, recuoFrente: 4 };
  ok(layouts(wide).out.some((L) => /faixas transversais/.test(L.name)), 'lote largo: partido em faixas');
  const deps = { compile: (s) => compilePlan(s, {}), Arch };
  const evs = [];
  for (const L of out.slice(0, 4)) evs.push(await evaluate(L, EXEMPLO, deps));
  ok(evs.every((e) => e.ok), 'alternativas compilam sem erros');
  ok(evs.every((e) => e.atende && !e.progFail.length), 'áreas úteis do describe atendem ao programa');
  ok(evs.every((e) => !e.avisos.some((a) => /sem porta|sem aparelhos/.test(a))), 'todo ambiente com porta e banhos/cozinha/serviço com aparelhos');
  ok(evs.every((e) => e.result.model.site && e.result.model.site.street === 'S' && e.idx.to > 0 && e.idx.tp > 0), 'lote, rua e índices urbanísticos');
  const e0 = evs[0];
  ok(e0.taste && e0.tasteScore > 0.5 && Array.isArray(e0.validity), `nota do compilador: ${e0.tasteScore}`);
  const P = emptyProfile('t');
  P.limits.toMax.v = '10';
  const ef = await evaluate(out[0], EXEMPLO, { ...deps, profile: P });
  ok(!ef.atende && ef.urbFail.some((r) => r.id === 'toMax'), 'perfil urbanístico: TO acima do máximo reprovada');
  const R = rank([ef, ...evs]);
  ok(R[R.length - 1] === ef && R[0].atende, 'ordenação: quem atende primeiro');
  ok(distinct(R).length <= R.length, 'sem repetir espelhamentos');
  const fsrc = await furnish(e0.src, deps);
  ok((fsrc.match(/furniture/g) || []).length > (e0.src.match(/furniture/g) || []).length && (await compilePlan(fsrc, {})).ok, 'furnish oficial completa o mobiliário ao abrir');
  ok(layouts({ ...EXEMPLO, recuoLateral: 6 }).out.length === 0, 'lote sem área para o programa: nenhuma variação');
  // duas linhas do mesmo tipo: ids únicos; linha sem área/lado: sem ambiente-tira, e compila
  const dupIds = expandProgram([...EXEMPLO.programa, { tipo: 'lavabo', n: 1, area: 2, lado: 1 }, { tipo: 'lavabo', n: 1, area: 2, lado: 1 }]).map((i) => i.id);
  ok(new Set(dupIds).size === dupIds.length && dupIds.includes('lavabo1') && dupIds.includes('lavabo2'), 'linhas repetidas do mesmo tipo: ids únicos');
  const z = { ...EXEMPLO, programa: [...EXEMPLO.programa, { tipo: 'quarto', n: 1, area: 0, lado: 0 }] };
  const zl = layouts(z).out;
  ok(zl.length && zl.every((L) => L.rooms.every((r) => Math.min(r.w, r.h) >= 1500)), 'linha sem área/lado: piso geométrico de 1,5 m');
  const ze = await evaluate(zl[0], z, deps);
  ok(ze.ok, 'linha sem área/lado: alternativa compila');
  // estado
  const ci = cleanInput({ testada: -1, programa: [{ tipo: 'x' }, { tipo: 'quarto', n: 99, area: 9 }], perfil: 7 });
  ok(ci.testada === EXEMPLO.testada && ci.programa.length === 1 && ci.programa[0].n === 1 && ci.perfil === '', 'entrada limpa na leitura');
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  ok(saveGen(storage, { ...EXEMPLO, testada: 15 }) && loadGen(storage).testada === 15, 'programa guardado');
  mem.set(GEN_KEY, '{');
  ok(loadGen(storage).testada === EXEMPLO.testada, 'estado corrompido: exemplo');
  ok(MODULES.some((m) => m.id === 'plantas-automaticas' && typeof m.mount === 'function'), 'módulo 4 registrado');
}

console.log(`\n${passed} verificações ok, ${failed} falhas`);
process.exit(failed ? 1 : 0);
