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
import { spawnSync } from 'node:child_process';
import os from 'node:os';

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

console.log(`\n${passed} verificações ok, ${failed} falhas`);
process.exit(failed ? 1 : 0);
