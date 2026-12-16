// Archland — aplicação: liga editor, compilador, visualizador, painéis e área de trabalho.
import { Arch, compilePlan, loadCompilerVersion, COMPILER, importSpecs, buildWorld, ensureScenes, THEME_NAMES } from './engine.js';
import { CompileClient } from './compile-client.js';
import { Editor } from './editor.js';
import { Viewer } from './viewer.js';
import { View3D, HINT_PT, glbOf } from './view3d.js';
import { Workspace, encodeShare, decodeShare } from './storage.js';
import { renderData, renderDiagnostics, fmt } from './panels.js';
import {
  ExportError, dxfOf, asciiOf, planJsonOf, takeoffCsvBr, roomsCsv, openingsCsv, zipStore, printDocument, levelSuffix, playgroundUrl,
} from './exports.js';
import { renderHelp } from './help.js';
import { VerifyPanel } from './verify.js';
import { applyEdits, repairSource, finishSource, changesHtml } from './assist.js';
import { EditorAssist } from './assist-ui.js';
import { lintOf } from './verify.js';
import { knobsOf, knobRange, knobText, relocateKnob, roomsOfPage, roomInfo, parseSpan, checkMarks } from './plan-tools.js';
import { MODULES } from '../modules/registry.js';
import { VersionHistory } from './history.js';
import { HistoryPanel } from './history-ui.js';
import { Gallery, ThumbService } from './gallery.js';
import { parseLaunch, layoutFor, embedUrl, embedSnippet } from './launch.js';

const $ = (id) => document.getElementById(id);
const ws = new Workspace();
const versions = new VersionHistory();
// ?embed (só o desenho, nada gravado no navegador), ?ex=, ?view=, ?theme=, ?layout=
const launch = parseLaunch(location.search, location.hash, THEME_NAMES);
const EMBED = launch.embed;
document.body.classList.toggle('embed', EMBED);

const state = {
  examples: [],
  key: null,          // chave do arquivo aberto: 'ex:<arquivo>' ou 'ws:<nome>'
  result: null,
  page: 0,
  compileSeq: 0,
  lastGood: null,     // último resultado sem erros do arquivo aberto (desenho mantido enquanto há erros)
  remoteCache: new Map(),
  view: launch.view || pref('archland.view', 'plan'), // 'plan' | '3d' | 'iso' | 'axon'
  overlay: pref('archland.overlay', '') === '1',  // sobreposição de circulação na planta
  theme: launch.theme || pref('archland.theme', ''), // tema do compilador por cima do do arquivo ('' = do arquivo)
  // painéis: 'code' | 'split' | 'view'; quem chega pela primeira vez vê o desenho
  layout: launch.layout || pref('archland.layout', ws.current ? 'split' : 'view'),
  checks: pref('archland.checks', '') === '1',    // avisos do lint marcados no desenho
  openedText: null,   // código do arquivo quando foi aberto (vai ao histórico na primeira edição)
  knobsOpen: !EMBED && pref('archland.knobs', '1') === '1', // painel de ajustes aberto (quando há variáveis)
};
// incorporado em outra página: não lê nem grava as preferências de quem vê
function pref(key, dflt) { if (EMBED) return dflt; try { return localStorage.getItem(key) || dflt; } catch (e) { return dflt; } }
function setPref(key, v) { if (EMBED) return; try { localStorage.setItem(key, v); } catch (e) { /* ignora */ } }

const TEMPLATE = `# Nova planta — ArchLang
# Medidas em mm. Origem no canto superior esquerdo; +y para baixo.

plan "Minha planta" {
  units mm
  north up

  room id=sala at (0,0) size 4000x3500 label "Sala" uses living
  room id=quarto right-of sala align top size 3000x3500 label "Quarto" uses bedroom
  walls from rooms exterior 200 partition 100

  door on sala.bottom at 1000 from start width 900 swing into sala
  door between sala and quarto at 1000 from start width 800 swing into quarto
  window on sala.top width 1500
  window on quarto.top width 1200
}
`;

// ---------------------------------------------------------------- utilidades
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const debounce = (fn, ms) => {
  let t = null, args = null;
  const d = (...a) => { args = a; clearTimeout(t); t = setTimeout(() => { t = null; fn(...args); }, ms); };
  d.flush = () => { if (t) { clearTimeout(t); t = null; fn(...args); } };
  d.cancel = () => { clearTimeout(t); t = null; };
  return d;
};
const baseName = () => {
  const k = state.key || 'planta';
  return k.replace(/^(ex|ws):/, '').replace(/^.*\//, '').replace(/\.arch$/i, '') || 'planta';
};
const isExample = () => state.key && state.key.startsWith('ex:');
const storeKey = () => (EMBED ? null : isExample() ? 'examples/' + state.key.slice(3) : state.key ? state.key.slice(3) : null);

// ---------------------------------------------------------------- editor e visualizador
// autocompletar, documentação, assinatura, definição, renomear, correções e formatador (compilador oficial)
const assist = new EditorAssist({ toast, world: () => (state.result ? state.result.world : null) });
const editor = new Editor({
  parent: $('editor'),
  extensions: assist.extensions(),
  onChange: () => {
    markDirty();
    persist();
    if ($('auto-compile').checked) compileSoon();
  },
  onCursor: (line, col) => {
    $('cursor-pos').textContent = `L${line}:C${col}`;
    if (activeTab() === 'plan') highlightFromCursor(line);
  },
  onSave: () => { persist.cancel(); saveNow(); toast('Salvo neste navegador.'); },
  onRun: () => runCompile(),
  onFix: (d, f) => applyFix(f),
});
assist.attach(editor);
$('btn-search').onclick = () => editor.openSearch();

const viewer = new Viewer({
  viewer: $('viewer'),
  stage: $('stage'),
  empty: $('viewer-empty'),
  tooltip: $('tooltip'),
  info: $('view-info'),
  // só com o desenho na tela, o cursor vai para a linha sem tirar o foco do desenho
  onPick: (line) => editor.goTo(line, 1, { focus: document.body.dataset.layout !== 'view' }),
  describe: (g) => describeElement(g),
});

// ---------------------------------------------------------------- dicas, verificações e ajustes
const checkNotes = new WeakMap(); // elemento do desenho → avisos do lint

/** Linhas extras da dica: medidas do cômodo (describe oficial) e avisos marcados. */
function describeElement(g) {
  const out = [];
  const r = state.result;
  if (g.getAttribute('data-kind') === 'room' && r && r.ok) {
    const info = roomInfo(roomsOfPage(r, state.page).get(g.getAttribute('data-id')));
    if (info) out.push(info);
  }
  for (const n of checkNotes.get(g) || []) out.push(`⚠ ${n.code}: ${n.message}`);
  return out;
}

/** Marca no desenho os elementos com avisos do lint (perfil da aba Verificação). */
function markChecks(r) {
  const badge = $('checks-badge');
  const stage = $('stage');
  for (const n of stage.querySelectorAll('.chk')) n.classList.remove('chk', 'chk-info');
  for (const n of stage.querySelectorAll('.chk-ov')) n.remove();
  if (!state.checks || state.view !== 'plan' || r !== state.result) { badge.hidden = true; return; }
  const profile = verify.lintProfile || '';
  if (!r.lint || r.lint.profile !== profile) {
    try {
      r.lint = { ...lintOf(r, profile), profile };
    } catch (e) {
      console.error(e);
      r.lint = { diagnostics: [], profile };
    }
  }
  const diags = r.lint.diagnostics.filter((d) => d.severity !== 'error');
  const visible = stage.offsetParent !== null; // aba Planta oculta: mede tudo zero; refeito ao voltar
  const els = [...stage.querySelectorAll('svg [data-span]')];
  const marks = checkMarks(diags, els.map((e) => ({ start: (parseSpan(e.getAttribute('data-span')) || {}).start, line: +e.getAttribute('data-line') || 0 })));
  for (const [i, list] of marks) {
    els[i].classList.add('chk');
    if (list.every((x) => x.severity !== 'warning')) els[i].classList.add('chk-info');
    checkNotes.set(els[i], list);
  }
  // moldura tracejada e marcador "!" por elemento marcado (partes com o mesmo trecho e id viram uma só)
  const svg = stage.querySelector('svg');
  const ctm = svg && svg.getScreenCTM();
  if (visible && svg && ctm && marks.size) {
    const inv = ctm.inverse();
    const groups = new Map();
    for (const [i] of marks) {
      const el = els[i];
      if (el.parentElement && el.parentElement.closest('.chk')) continue;
      const key = `${el.getAttribute('data-span')}|${el.getAttribute('data-id') || ''}`;
      const rc = el.getBoundingClientRect();
      if (!rc.width && !rc.height) continue;
      const g = groups.get(key) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, info: true };
      g.x0 = Math.min(g.x0, rc.left); g.y0 = Math.min(g.y0, rc.top);
      g.x1 = Math.max(g.x1, rc.right); g.y1 = Math.max(g.y1, rc.bottom);
      g.info = g.info && el.classList.contains('chk-info');
      groups.set(key, g);
    }
    const vb = svg.viewBox.baseVal;
    const unit = vb && vb.width ? vb.width / 300 : 10;
    const NS = 'http://www.w3.org/2000/svg';
    const layer = document.createElementNS(NS, 'g');
    layer.setAttribute('class', 'chk-ov');
    layer.setAttribute('pointer-events', 'none');
    const pt = (x, y) => new DOMPoint(x, y).matrixTransform(inv);
    let h = '';
    for (const g of groups.values()) {
      const a = pt(g.x0, g.y0), b = pt(g.x1, g.y1);
      const pad = unit * 0.6;
      const x = Math.min(a.x, b.x) - pad, y = Math.min(a.y, b.y) - pad;
      const w = Math.abs(b.x - a.x) + 2 * pad, hh = Math.abs(b.y - a.y) + 2 * pad;
      h += `<g class="${g.info ? 'chk-info' : ''}"><rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="${unit * 0.6}" fill="none" stroke-width="${unit * 0.35}" stroke-dasharray="${unit * 1.2} ${unit * 0.8}"/>`
        + `<circle cx="${x + w}" cy="${y}" r="${unit * 1.6}"/><text x="${x + w}" y="${y + unit * 0.75}" font-size="${unit * 2.2}" text-anchor="middle" font-weight="700">!</text></g>`;
    }
    layer.innerHTML = h;
    svg.appendChild(layer);
  }
  // avisos com elemento nesta página × total (outros pavimentos e avisos do plan inteiro ficam sem marca)
  const marked = new Set([...marks.values()].flat().map((x) => `${x.code}|${x.message}`)).size;
  badge.hidden = !diags.length;
  badge.textContent = marked === diags.length ? String(marked) : `${marked}/${diags.length}`;
  badge.title = `${diags.length} ${diags.length === 1 ? 'aviso' : 'avisos'} do lint; ${marked} com elemento marcado neste desenho (os demais estão na aba Verificação)`;
}

$('overlay-checks').checked = state.checks;
$('overlay-checks').addEventListener('change', (e) => {
  state.checks = e.target.checked;
  setPref('archland.checks', state.checks ? '1' : '');
  const r = state.result && state.result.ok ? state.result : null;
  if (r) markChecks(r);
  else $('checks-badge').hidden = true;
});

// ajustes (knobs): um controle deslizante por `let` numérico do corpo do plan
const knobs = { key: null, sig: '', list: [], ranges: new Map() };
const knobCompile = debounce(() => runCompile(), 60);

function renderKnobs(r) {
  const panel = $('knobs');
  const btn = $('btn-knobs');
  if (knobs.key !== state.key) { knobs.key = state.key; knobs.ranges.clear(); knobs.sig = ''; }
  // durante o arraste a compilação pode estar atrás do código: as posições locais valem mais
  if (r.src !== editor.value) return;
  const list = knobsOf(r);
  knobs.list = list;
  btn.hidden = !list.length;
  panel.hidden = !list.length || !state.knobsOpen;
  btn.setAttribute('aria-expanded', String(!panel.hidden));
  btn.textContent = list.length ? `Ajustes (${list.length})` : 'Ajustes';
  const sig = list.map((k) => k.name + '|' + k.unit + '|' + k.decimals).join();
  if (sig === knobs.sig) {
    // mesmas variáveis: só atualiza valores (o controle em uso continua o mesmo elemento)
    list.forEach((k, i) => {
      const row = panel.querySelector(`[data-knob="${i}"]`);
      if (!row) return;
      const input = row.querySelector('input');
      if (document.activeElement !== input) input.value = String(k.num);
      row.querySelector('output').textContent = k.text;
    });
    return;
  }
  knobs.sig = sig;
  let h = '<h4><span>Ajustes</span><button class="small" id="knobs-close" title="Fechar (o botão Ajustes reabre)" aria-label="Fechar ajustes">×</button></h4>';
  list.forEach((k, i) => {
    if (!knobs.ranges.has(k.name)) knobs.ranges.set(k.name, knobRange(k));
    const g = knobs.ranges.get(k.name);
    const min = Math.min(g.min, k.num), max = Math.max(g.max, k.num);
    h += `<div class="knob" data-knob="${i}"><label for="knob-${i}" title="Linha ${k.line}: clique para ir ao código">${escHtml(k.name)}</label><output id="knob-out-${i}">${escHtml(k.text)}</output>`
      + `<input type="range" id="knob-${i}" min="${min}" max="${max}" step="${g.step}" value="${k.num}" aria-label="${escAttr(k.name)}"></div>`;
  });
  panel.innerHTML = h;
  $('knobs-close').onclick = () => toggleKnobs(false);
  list.forEach((k, i) => {
    const row = panel.querySelector(`[data-knob="${i}"]`);
    row.querySelector('label').onclick = (e) => { e.preventDefault(); const kk = knobs.list[i]; if (kk) editor.goTo(kk.line); };
    row.querySelector('input').oninput = (e) => adjustKnob(i, e.target.value);
  });
}

function adjustKnob(i, value) {
  let k = knobs.list[i];
  if (!k) return;
  const doc = editor.value;
  if (doc.slice(k.from, k.to) !== k.text) {
    // o código mudou desde a última compilação válida: procura o literal no texto atual
    const again = relocateKnob(doc, k);
    if (!again) { toast(`Não encontrei “let ${k.name} = …” com um número no código: o ajuste não foi aplicado.`, 4000); return; }
    knobs.list[i] = k = again;
    for (const [j, o] of knobs.list.entries()) if (j !== i) knobs.list[j] = relocateKnob(doc, o) || o;
  }
  const text = knobText(k, value);
  if (text === k.text) return;
  const delta = text.length - k.text.length;
  editor.adjustRange(k.from, k.to, text);
  compileSoon.cancel(); // o onChange do editor agendou a compilação normal; a do ajuste é mais rápida
  for (const o of knobs.list) if (o !== k && o.from > k.from) { o.from += delta; o.to += delta; }
  k.to = k.from + text.length;
  k.text = text;
  k.num = +value;
  const out = $(`knob-out-${i}`);
  if (out) out.textContent = text;
  knobCompile();
}

function clearKnobs() {
  knobs.list = [];
  knobs.sig = '';
  $('knobs').hidden = true;
  $('knobs').innerHTML = '';
  $('btn-knobs').hidden = true;
}

function toggleKnobs(open = !state.knobsOpen) {
  state.knobsOpen = open;
  setPref('archland.knobs', open ? '1' : '0');
  $('knobs').hidden = !open || !knobs.list.length;
  $('btn-knobs').setAttribute('aria-expanded', String(!$('knobs').hidden));
}
$('btn-knobs').onclick = () => toggleKnobs();

// vista 3D interativa (three.js, pacote oficial archlang-3d), carregada só quando escolhida
$('v3d-hint').textContent = HINT_PT;
const view3d = new View3D({
  host: $('viewer3d'),
  canvas: $('canvas3d'),
  bar: $('v3d-bar'),
  msg: $('v3d-msg'),
  coreVersion: () => COMPILER.version,
  onNote: (limits, warnings) => {
    if (state.view !== '3d') return;
    const note = $('view-note');
    note.textContent = warnings.length ? `prévia 3D · ${warnings.length} ${warnings.length === 1 ? 'aviso' : 'avisos'}` : 'prévia 3D';
    note.title = [limits, ...warnings.map((w) => `• ${w.message}`)].join('\n');
  },
});

const highlightFromCursor = debounce((line) => viewer.highlightLine(line), 250);

$('zoom-in').onclick = () => viewer.zoomCenter(1.25);
$('zoom-out').onclick = () => viewer.zoomCenter(0.8);
$('zoom-fit').onclick = () => viewer.fit();

// ---------------------------------------------------------------- persistência
function saveNow() {
  const k = storeKey();
  if (!k) return;
  // primeira edição de um exemplo intacto: o código de quando foi aberto entra antes no histórico
  if (state.openedText != null && state.openedText !== editor.value && !versions.list(k).length) versions.add(k, state.openedText, { label: 'como estava ao abrir' });
  // o histórico divide o localStorage com os arquivos: se faltar espaço, ele cede versões antigas
  let saved = ws.put(k, editor.value, isExample() ? { example: true } : {});
  for (let i = 0; !saved && i < 500 && versions.freeSpace(); i++) saved = ws.save();
  if (!saved) toast('Não foi possível salvar neste navegador (armazenamento cheio): baixe o .arch para não perder o trabalho.', 7000);
  thumbStamp++; // um módulo importado pode ter mudado: miniaturas de quem importa são refeitas
  versions.add(k, editor.value, { auto: true }); // no máximo uma versão automática a cada 5 min
  ws.current = state.key;
  refreshFileState();
  refreshSelect();
}
const persist = debounce(saveNow, 600);
function markDirty() { $('file-state').textContent = 'salvando…'; $('file-state').className = 'file-state dirty'; }
function refreshFileState() {
  const el = $('file-state');
  el.className = 'file-state';
  if (isExample()) el.textContent = ws.has(storeKey()) ? 'exemplo (editado, salvo no navegador)' : 'exemplo';
  else el.textContent = 'salvo no navegador';
}

// ---------------------------------------------------------------- seletor de arquivos
function refreshSelect() {
  const sel = $('file-select');
  const opts = [];
  opts.push('<optgroup label="Exemplos">');
  for (const ex of state.examples) {
    const edited = ws.has('examples/' + ex.file);
    opts.push(`<option value="ex:${ex.file}" title="${escAttr(ex.desc || '')}">${escHtml(ex.title)}${edited ? ' •' : ''}</option>`);
  }
  opts.push('</optgroup>');
  const mine = ws.list().filter((f) => !f.example && !f.name.startsWith('examples/'));
  if (mine.length) {
    opts.push('<optgroup label="Meus arquivos (neste navegador)">');
    for (const f of mine) opts.push(`<option value="ws:${escAttr(f.name)}">${escHtml(f.name)}</option>`);
    opts.push('</optgroup>');
  }
  sel.innerHTML = opts.join('');
  if (state.key) sel.value = state.key;
}
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escHtml(s).replace(/"/g, '&quot;');

$('file-select').addEventListener('change', (e) => openKey(e.target.value));

async function fetchText(url) {
  if (state.remoteCache.has(url)) return state.remoteCache.get(url);
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${r.status} ao buscar ${url}`);
  const t = await r.text();
  state.remoteCache.set(url, t);
  return t;
}

/** Código de um arquivo pela chave ('ex:…' ou 'ws:…'): o editado no navegador ou o exemplo publicado. */
async function readKey(key) {
  if (key.startsWith('ex:')) return ws.get('examples/' + key.slice(3)) ?? (await fetchText('examples/' + key.slice(3)));
  return ws.get(key.slice(3));
}

async function openKey(key) {
  persist.flush();
  compileSoon.cancel();
  let text = null;
  try {
    if (key.startsWith('ex:')) {
      const file = key.slice(3);
      text = ws.get('examples/' + file);
      if (text == null) text = await fetchText('examples/' + file);
    } else {
      text = ws.get(key.slice(3));
    }
  } catch (e) {
    toast('Não foi possível abrir: ' + e.message, 4000);
    return;
  }
  if (text == null) { toast('Arquivo não encontrado.'); return; }
  state.key = key;
  state.page = 0;
  state.lastGood = null;
  state.openedText = text;
  ws.current = key;
  // o código ao abrir entra no histórico (exemplo intacto não: “Restaurar exemplo” já o traz de volta)
  if (!isExample() || ws.has(storeKey())) versions.add(storeKey(), text, { auto: true });
  editor.value = text;
  refreshSelect();
  refreshFileState();
  await runCompile({ fit: true });
}

// ---------------------------------------------------------------- compilação
const compileSoon = debounce(() => runCompile(), 350);
// compilação num Web Worker (a interface não trava enquanto o compilador trabalha)
const compiler = new CompileClient();

async function fetchModule(p) {
  // ordem: arquivo do usuário → exemplo editado → exemplo publicado no site (incorporado: só o publicado)
  if (EMBED) { try { return await fetchText('examples/' + p); } catch (e) { return null; } }
  const own = ws.get(p);
  if (own != null) return own;
  const ex = ws.get('examples/' + p);
  if (ex != null) return ex;
  try { return await fetchText('examples/' + p); } catch (e) { return null; }
}

/** Opções de desenho atuais: vista e, só na planta, a sobreposição de circulação. */
const drawOpts = () => ({
  fetchModule,
  view: state.view,
  overlays: state.view === 'plan' && state.overlay ? ['circulation'] : [],
  theme: THEME_NAMES.includes(state.theme) ? state.theme : '',
});

async function runCompile({ fit = false } = {}) {
  const seq = ++state.compileSeq;
  let redrawKept = false;
  const src = editor.value;
  const status = $('statusbar');
  let result;
  try {
    result = await compiler.compile(src, drawOpts());
    if (seq !== state.compileSeq || !result) return; // null: pedido substituído por um mais novo
    // com erro, o desenho mantido precisa seguir a vista e a sobreposição escolhidas agora
    if (!result.ok && state.lastGood && state.lastGood.optsKey !== result.optsKey) {
      const again = await compiler.compile(state.lastGood.src, drawOpts());
      if (seq !== state.compileSeq || !again) return;
      if (again.ok) { state.lastGood = again; redrawKept = true; }
      else state.lastGood.optsKey = result.optsKey; // módulo importado mudou: mantém o desenho, sem tentar de novo
    }
  } catch (e) {
    console.error(e);
    status.className = 'statusbar err';
    $('status-text').textContent = 'Falha interna do compilador: ' + (e.message || e);
    return;
  }
  if (seq !== state.compileSeq) return;
  state.result = result;
  // com erro o compilador não desenha: as páginas (e o pavimento escolhido) são as do último desenho válido
  const shown = result.ok ? result : state.lastGood;
  if (state.page >= (shown ? shown.pages.length : 0)) state.page = 0;

  // diagnósticos
  const errs = result.diagnostics.filter((d) => d.severity === 'error').length;
  const warns = result.diagnostics.filter((d) => d.severity === 'warning').length;
  editor.setMarks(result.diagnostics, src);
  renderDiagnostics($('panel-diag'), result.diagnostics);
  const badge = $('diag-badge');
  badge.hidden = !(errs || warns);
  badge.textContent = errs || warns;
  badge.className = errs ? 'badge' : 'badge warn';

  // desenho (com erro, mantém o último desenho válido, marcado como desatualizado)
  if (result.ok) state.lastGood = result;
  if (result.ok) renderKnobs(result);
  else if (!state.lastGood) clearKnobs();
  renderLevels();
  if (result.ok || redrawKept) showPage({ keepView: !fit && !redrawKept });
  else if (!state.lastGood) {
    if (state.view === '3d') { showPage(); view3d.clear(); view3d.message('A planta tem erros: corrija-os para ver o 3D.'); }
    viewer.show(result.errorSvg || null);
  }
  viewer.setStale(!result.ok && !!state.lastGood);
  view3d.host.classList.toggle('stale', !result.ok && !!state.lastGood);

  // barra de estado
  const parts = [];
  if (result.levels) parts.push(`${result.levels.length} pavimentos`);
  const area = result.levels
    ? result.levels.reduce((a, l) => a + ((l.totals || {}).floor_area_m2 || 0), 0)
    : result.model && result.model.totals && result.model.totals.floor_area_m2;
  if (result.ok && area) parts.push(`${fmt(area)} m² de cômodos`);
  if (errs) parts.push(`${errs} ${errs === 1 ? 'erro' : 'erros'}${state.lastGood ? ' (exibindo o último desenho válido)' : ''}`);
  if (warns) parts.push(`${warns} ${warns === 1 ? 'aviso' : 'avisos'}`);
  parts.push(`${Math.round(result.ms || 0)} ms`);
  status.className = 'statusbar ' + (errs ? 'err' : 'ok');
  $('status-text').textContent = (errs ? '✗ ' : '✓ ') + parts.join(' · ');
  if (result.title) document.title = `${result.title} — Archland`;

  if (activeTab() === 'data') renderDataTab();
  if (activeTab() === 'modules') renderModules();
  if (activeTab() === 'verify') verifySoon();
}

/** Mostra a página (pavimento) atual, a vista 3D ou a axonométrica, no visualizador. */
function showPage({ keepView = true } = {}) {
  const r = state.result && state.result.ok ? state.result : state.lastGood;
  const interactive = state.view === '3d';
  $('viewer').hidden = interactive;
  $('zoom-btns').hidden = interactive;
  $('view-info').hidden = interactive; // escala do desenho 2D
  view3d.setActive(interactive);
  if (!interactive) $('view-note').title = '';
  $('view-area').classList.toggle('mode-3d', interactive);
  if (state.view !== 'plan') markChecks(r);
  if (!r) return;
  if (interactive) {
    // mesma regra da planta: com erro, fica o último 3D válido (esmaecido)
    view3d.host.classList.toggle('stale', r !== state.result);
    if (!view3d.model) $('view-note').textContent = 'prévia 3D';
    view3d.show(r, { replay: !keepView, levelNames: new Map(r.pages.map((p) => [p.level, p.name])) });
    return;
  }
  const in3d = state.view !== 'plan';
  if (in3d && r.view) {
    viewer.show(r.view.svg, { keepView }); // desenho ilustrativo: sem posições no código
    $('view-note').textContent = 'vista ilustrativa: só paredes explícitas (wall) são extrudadas';
    return;
  }
  $('view-note').textContent = in3d ? 'vista 3D indisponível para esta planta' : '';
  const page = r.pages[state.page];
  if (!page) return;
  viewer.show(page.displaySvg || page.svg, { keepView, lineOf: r.lineOf, instanceLine: r.instanceLine });
  markChecks(r);
}

/** Linha do código de um elemento pelo id (anotações da página do pavimento, não do que está na tela). */
function lineOfId(id) {
  const r = state.result;
  const page = r && r.ok && r.pages[state.page];
  return page ? page.lineOfId(id) : 0;
}
const renderDataTab = () => renderData($('panel-data'), state.result, { page: state.page, lineOfId });

function renderLevels() {
  // na planta, o seletor fica sobre o desenho (do térreo, embaixo, ao mais alto); nas outras vistas, na barra
  const onStage = state.view === 'plan';
  const box = onStage ? $('stage-levels') : $('levels');
  (onStage ? $('levels') : $('stage-levels')).innerHTML = '';
  const shown = state.result && state.result.ok ? state.result : state.lastGood;
  const pages = shown ? shown.pages : [];
  for (const b of document.querySelectorAll('[data-multi]')) b.hidden = pages.length <= 1;
  $('stage-levels').hidden = !onStage || pages.length <= 1;
  if (pages.length <= 1) { box.innerHTML = ''; return; }
  // na vista 3D (edifício inteiro) os botões continuam: escolhem o pavimento de Dados e exportações
  box.title = state.view === 'plan' ? '' : 'Pavimento usado na aba Dados e nas exportações DXF, TXT e Plan JSON';
  box.innerHTML = pages.map((p, i) => `<button class="small${i === state.page ? ' active' : ''}" data-page="${i}" aria-pressed="${i === state.page}"${onStage ? ' title="PageUp/PageDown no desenho trocam o pavimento"' : ''}>${escHtml(p.name ? `${p.level} · ${p.name}` : `Pavimento ${p.level}`)}</button>`).join('');
  for (const b of box.querySelectorAll('button')) {
    b.onclick = () => {
      state.page = +b.dataset.page;
      renderLevels();
      showPage({ keepView: true });
      if (activeTab() === 'data') renderDataTab();
    };
  }
}

/** Troca o pavimento exibido (PageUp/PageDown no desenho). */
function stepPage(d) {
  const shown = state.result && state.result.ok ? state.result : state.lastGood;
  const n = shown ? shown.pages.length : 0;
  const next = state.page + d;
  if (n <= 1 || next < 0 || next >= n) return;
  state.page = next;
  renderLevels();
  showPage({ keepView: true });
  if (activeTab() === 'data') renderDataTab();
}
$('viewer').addEventListener('keydown', (e) => {
  if (e.key === 'PageUp') stepPage(1);
  else if (e.key === 'PageDown') stepPage(-1);
  else return;
  e.preventDefault();
});

$('btn-compile').onclick = () => runCompile();

// vista (planta / isométrica / axonométrica) e sobreposição de circulação
$('view-mode').value = state.view;
$('overlay-circ').checked = state.overlay;
$('overlay-wrap').hidden = state.view !== 'plan';
$('checks-wrap').hidden = state.view !== 'plan';
$('view-mode').addEventListener('change', (e) => {
  state.view = e.target.value;
  setPref('archland.view', state.view);
  $('overlay-wrap').hidden = state.view !== 'plan';
  $('checks-wrap').hidden = state.view !== 'plan';
  runCompile({ fit: true });
});
$('render-theme').value = THEME_NAMES.includes(state.theme) ? state.theme : '';
$('render-theme').addEventListener('change', (e) => {
  state.theme = e.target.value;
  setPref('archland.theme', state.theme);
  runCompile();
});
$('overlay-circ').addEventListener('change', (e) => {
  state.overlay = e.target.checked;
  setPref('archland.overlay', state.overlay ? '1' : '');
  runCompile();
});

// ---------------------------------------------------------------- abas
function activeTab() { const t = document.querySelector('.tab.active'); return t ? t.dataset.tab : 'plan'; }
for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('.tab')) { t.classList.toggle('active', t === tab); t.setAttribute('aria-selected', t === tab); }
    for (const p of document.querySelectorAll('.tab-panel')) p.classList.toggle('active', p.id === 'panel-' + tab.dataset.tab);
    if (tab.dataset.tab === 'data') renderDataTab();
    if (tab.dataset.tab === 'modules') renderModules();
    if (tab.dataset.tab === 'verify') { verifySoon.cancel(); verify.update(state.result); }
    if (tab.dataset.tab === 'plan' && viewer.fitted) viewer.fit();
    // marcas medidas com a aba oculta (ou com outro perfil de lint): refaz ao voltar
    if (tab.dataset.tab === 'plan' && state.result && state.result.ok && state.view === 'plan') markChecks(state.result);
  });
}
// cliques em linhas de tabelas e diagnósticos levam ao código
for (const id of ['panel-data', 'panel-diag', 'panel-verify']) {
  $(id).addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    const row = e.target.closest('[data-line]');
    if (!row) return;
    const line = +row.dataset.line;
    if (line > 0) { revealCode(); editor.goTo(line, +(row.dataset.col || 1)); }
  });
}

// correções do compilador: botões na aba Diagnósticos e no diagnóstico sublinhado no código
/** Aplica uma correção do compilador (posições do código compilado; se o código mudou, recompila). */
function applyFix(f) {
  if (!state.result || state.result.src !== editor.value) {
    toast('O código mudou desde a última compilação: correções atualizadas, confira e clique de novo.');
    runCompile();
    return;
  }
  try {
    assist.applyText(applyEdits(editor.value, f.edits), `Correção aplicada: ${f.title}`);
  } catch (err) {
    toast('Não foi possível aplicar a correção: ' + (err.message || err));
  }
}
$('panel-diag').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fix]');
  if (!b || !state.result) return;
  const [i, j] = b.dataset.fix.split(':').map(Number);
  const f = state.result.diagnostics[i] && state.result.diagnostics[i].fixes[j];
  if (f) applyFix(f);
});

// ---------------------------------------------------------------- verificação
const verify = new VerifyPanel({
  el: $('panel-verify'),
  fetchModule,
  fileKey: () => storeKey(),
  files: () => {
    const list = state.examples.map((x) => ({ key: 'ex:' + x.file, title: `exemplo: ${x.title}` }));
    for (const f of ws.list()) if (!f.example && !f.name.startsWith('examples/')) list.push({ key: 'ws:' + f.name, title: `arquivo: ${f.name}` });
    return list.filter((f) => f.key !== state.key);
  },
  readFile: readKey,
  originalOf: async () => (isExample() ? fetchText('examples/' + state.key.slice(3)) : null),
  source: () => editor.value,
  refresh: async () => { compileSoon.cancel(); await runCompile(); return state.result; },
  insertAfter: (line, text) => editor.insertLineAfter(line, text),
  toast,
});
// lint, pontuação e sugestões custam algumas centenas de ms: só com a aba aberta e após uma pausa
const verifySoon = debounce(() => { if (activeTab() === 'verify') verify.update(state.result); }, 700);

const moduleViews = new Map();
const moduleCtx = {
  fmt, Arch, toast, download, baseName,
  fileName: () => (state.key || '').replace(/^(ex|ws):/, ''),
  persist: !EMBED,
  /** Compila um código à parte (sem imports), no thread principal, sem mexer no arquivo aberto. */
  compile: (src) => compilePlan(src, { fetchModule }),
  /** Abre um código gerado como novo arquivo do navegador. */
  openSource: async (name, src) => {
    if (EMBED) { download(`${name}.arch`, src, 'text/plain;charset=utf-8'); return null; }
    const n = uniqueName(name);
    ws.put(n, src);
    await openKey('ws:' + n);
    revealCode();
    toast(`Aberto como ${n}.`);
    return n;
  },
};
function renderModules() {
  const el = $('panel-modules');
  if (!el.dataset.built) {
    el.dataset.built = '1';
    let h = '<div class="panel-inner"><h2>Módulos de análise</h2><p class="muted">Funcionalidades que leem o modelo da planta compilada pelo compilador oficial (aba Dados → JSON do <code>describe</code>). Cada módulo é um arquivo em <code>js/modules/</code> registrado em <code>registry.js</code>.</p>';
    for (const m of MODULES) {
      h += `<div class="module" data-module="${escHtml(m.id)}"><h3>${escHtml(m.title)} <span class="pill ${m.status === 'planejado' ? 'planned' : ''}">${escHtml(m.status)}</span></h3><div>${escHtml(m.description)}</div><div class="module-body"></div></div>`;
    }
    el.innerHTML = h + '</div>';
  }
  for (const m of MODULES) {
    const body = el.querySelector(`[data-module="${m.id}"] .module-body`);
    try {
      if (typeof m.mount === 'function') {
        if (!moduleViews.has(m.id)) moduleViews.set(m.id, m.mount(body, moduleCtx));
        moduleViews.get(m.id).update(state.result);
      } else if (typeof m.run === 'function') {
        body.innerHTML = state.result && state.result.ok && state.result.model ? `<div style="margin-top:8px">${m.run(state.result, { fmt, Arch }).html || ''}</div>` : '';
      }
    } catch (e) {
      console.error(e);
      body.innerHTML = `<div class="muted">Falha: ${escHtml(e.message)}</div>`;
      moduleViews.delete(m.id);
    }
  }
}

// ---------------------------------------------------------------- menus e ações
function setupMenu(btnId, menuId) {
  const btn = $(btnId), menu = $(menuId);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    for (const m of document.querySelectorAll('.menu-list')) m.hidden = true;
    menu.hidden = !open;
  });
  menu.addEventListener('click', () => { menu.hidden = true; });
}
setupMenu('btn-export', 'export-menu');
setupMenu('btn-more', 'more-menu');
setupMenu('btn-share', 'share-menu');
// celular: Novo, Abrir e Baixar ficam no menu ⋯
for (const b of document.querySelectorAll('[data-proxy]')) b.addEventListener('click', () => $(b.dataset.proxy).click());
document.addEventListener('click', () => { for (const m of document.querySelectorAll('.menu-list')) m.hidden = true; });

function uniqueName(base) {
  let name = base.endsWith('.arch') ? base : base + '.arch';
  if (!ws.has(name)) return name;
  const stem = name.replace(/\.arch$/, '');
  for (let i = 2; ; i++) { const n = `${stem}-${i}.arch`; if (!ws.has(n)) return n; }
}

$('btn-new').onclick = () => {
  const name = prompt('Nome do novo arquivo:', uniqueName('minha-planta'));
  if (!name) return;
  const n = uniqueName(name.trim());
  ws.put(n, TEMPLATE);
  openKey('ws:' + n);
  revealCode();
};

$('btn-open').onclick = () => $('file-input').click();
$('file-input').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const text = await file.text();
  const n = uniqueName(file.name.replace(/\.(txt)$/i, '.arch'));
  ws.put(n, text);
  await openKey('ws:' + n);
  revealCode();
  toast(`Aberto: ${n}`);
});

$('btn-download').onclick = () => download(baseName() + '.arch', editor.value, 'text/plain;charset=utf-8');

$('btn-rename').onclick = () => {
  if (isExample()) { toast('Exemplos não podem ser renomeados — use Novo ou Baixar.'); return; }
  const from = state.key.slice(3);
  const to = prompt('Novo nome:', from);
  if (!to || to === from) return;
  const n = to.endsWith('.arch') ? to : to + '.arch';
  if (!ws.rename(from, n)) { toast('Já existe um arquivo com esse nome.'); return; }
  versions.renameFile(from, n);
  state.key = 'ws:' + n;
  refreshSelect();
};
$('btn-restore').onclick = async () => {
  if (!isExample()) { toast('Disponível apenas para exemplos.'); return; }
  if (!ws.has(storeKey())) { toast('Este exemplo não foi editado.'); return; }
  if (!confirm('Descartar suas alterações e restaurar o exemplo original? (o código atual fica no histórico de versões)')) return;
  versions.add(storeKey(), editor.value, { label: 'antes de restaurar o exemplo' });
  ws.remove(storeKey());
  await openKey(state.key);
  toast('Exemplo restaurado.');
};
$('btn-delete').onclick = async () => {
  if (isExample()) { toast('Exemplos não podem ser excluídos (use Restaurar).'); return; }
  const n = state.key.slice(3);
  if (!confirm(`Excluir "${n}" e o seu histórico de versões deste navegador?`)) return;
  ws.remove(n);
  versions.removeFile(n);
  await openKey('ex:' + state.examples[0].file);
};
$('btn-format').onclick = () => assist.format();
$('btn-repair').onclick = () => codeTool('repair');
$('btn-finish-furnish').onclick = () => codeTool('furnish');
$('btn-finish-sheet').onclick = () => codeTool('sheet');

const TOOL_INFO = {
  repair: ['Reparar mobiliário (repair)', 'Move móveis e louças que se sobrepõem ou bloqueiam portas. O que não dá para mover sem criar outro problema fica listado como não resolvido. Vale só para o arquivo principal, sem <code>import</code>.'],
  furnish: ['Completar mobiliário (finish)', 'Coloca o mobiliário mínimo de cada uso (<code>uses</code>) nos cômodos vazios; cômodos que já têm móveis ficam como estão.'],
  sheet: ['Completar folha (finish)', 'Acrescenta o que falta à folha: papel e escala (a menor folha padrão em que o desenho cabe), cotas automáticas, quadro de áreas, legenda e carimbo.'],
};
/** repair/finish do compilador: mostra o que muda e aplica só com confirmação (Ctrl+Z desfaz). */
async function codeTool(kind) {
  const src = editor.value;
  let res;
  try {
    if (kind === 'repair') res = repairSource(src);
    else {
      const world = state.result && state.result.src === src ? state.result.world : (await buildWorld(src, fetchModule)).world;
      res = finishSource(src, { only: kind, world });
    }
  } catch (e) {
    console.error(e);
    toast('Falha do compilador: ' + (e.message || e));
    return;
  }
  const [title, intro] = TOOL_INFO[kind];
  const dlg = $('assist-dialog');
  $('assist-dialog-title').textContent = title;
  $('assist-dialog-body').innerHTML = `<p class="muted">${intro}</p>${changesHtml(res)}`;
  const can = res.changed && typeof res.source === 'string' && res.source !== src;
  $('assist-dialog-ok').hidden = !can;
  dlg.returnValue = '';
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok' || !can) return;
    if (editor.value !== src) { toast('O código mudou com o diálogo aberto: nada foi aplicado.'); return; }
    versions.add(storeKey(), src, { label: `antes de: ${title}` });
    assist.applyText(res.source, `${title}: ${(res.changes || []).length} mudança(s) aplicada(s). Ctrl+Z desfaz.`);
  };
  dlg.showModal();
}

$('btn-share-link').onclick = async () => {
  const frag = await encodeShare(editor.value);
  const url = `${location.origin}${location.pathname}#${frag}`;
  if (url.length > 60000) toast('Aviso: o link ficou muito longo e pode não abrir em todos os navegadores.', 4000);
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copiado: quem abrir verá este código.');
  } catch (e) {
    prompt('Copie o link:', url);
  }
};

for (const b of document.querySelectorAll('[data-export]')) {
  b.addEventListener('click', () => exportAs(b.dataset.export));
}
const csvBlob = (text) => '\ufeff' + text; // BOM: acentos corretos no Excel
const needModel = (r) => { if (!r.model) throw new ExportError('O compilador não conseguiu descrever a planta (veja a aba Dados).'); return r; };

async function exportAs(kind) {
  const r = state.result;
  if (!r || !r.ok || !r.pages.length) { toast('Corrija os erros antes de exportar.'); return; }
  const page = r.pages[state.page] || r.pages[0];
  const name = baseName();
  const sfx = levelSuffix(r.pages.length > 1 ? page : null);
  const view = state.view !== 'plan' && r.view ? r.view : null; // SVG/PNG/PDF seguem a vista exibida
  const shot3d = state.view === '3d' && view3d.handle; // na vista 3D, o PNG é o quadro exibido
  if (['dxf', 'dxf-all', 'txt'].includes(kind)) ensureScenes(r); // as cenas não voltam do worker
  try {
    switch (kind) {
      case 'svg':
        if (view) download(`${name}-${view.name}.svg`, view.svg, 'image/svg+xml');
        else download(`${name}${sfx}.svg`, page.svg, 'image/svg+xml');
        break;
      case 'png':
        if (shot3d) {
          const blob = await new Promise((ok) => view3d.canvas.toBlob(ok, 'image/png'));
          if (!blob) throw new ExportError('Não foi possível capturar a vista 3D.');
          download(`${name}-3d.png`, blob);
          break;
        }
        await pngOf(view ? view.svg : page.svg, view ? `${name}-${view.name}.png` : `${name}${sfx}.png`);
        break;
      case 'pdf':
        printPages(view ? [view] : r.pages, r.title || name);
        break;
      case 'dxf':
        download(`${name}${sfx}.dxf`, dxfOf(page), 'application/dxf');
        break;
      case 'dxf-all':
        download(`${name}-dxf.zip`, new Blob([zipStore(r.pages.map((p) => ({ name: `${name}${levelSuffix(p)}.dxf`, data: dxfOf(p) })))], { type: 'application/zip' }));
        break;
      case 'txt':
        download(`${name}${sfx}.txt`, asciiOf(page), 'text/plain;charset=utf-8');
        break;
      case 'glb': {
        toast('Gerando o modelo 3D…');
        let bytes;
        try { bytes = await glbOf(r, COMPILER.version); } catch (e) { throw new ExportError(e.message || String(e)); }
        download(`${name}.glb`, new Blob([bytes], { type: 'model/gltf-binary' }));
        toast('Modelo 3D (GLB) gerado.');
        break;
      }
      case 'plan-json': {
        const pj = planJsonOf(r, state.page);
        download(`${name}${levelSuffix(pj.level != null ? pj : null)}.plan.json`, JSON.stringify(pj.doc, null, 2) + '\n', 'application/json');
        const lost = pj.dropped.length + pj.droppedKeeps;
        if (lost) toast(`Plan JSON gerado. ${lost} cláusula(s) sem campo no formato (ex.: keep) ficaram de fora.`, 5000);
        break;
      }
      case 'json':
        download(`${name}.describe.json`, JSON.stringify(needModel(r).model, null, 2) + '\n', 'application/json');
        break;
      case 'csv':
        download(`${name}-quadro-de-areas.csv`, csvBlob(roomsCsv(needModel(r))), 'text/csv;charset=utf-8');
        break;
      case 'openings-csv':
        download(`${name}-esquadrias.csv`, csvBlob(openingsCsv(needModel(r))), 'text/csv;charset=utf-8');
        break;
      case 'takeoff-csv':
        download(`${name}-quantitativos.csv`, csvBlob(takeoffCsvBr(needModel(r).model)), 'text/csv;charset=utf-8');
        break;
      default:
        break;
    }
  } catch (e) {
    if (!(e instanceof ExportError)) console.error(e);
    toast(e instanceof ExportError ? e.message : `Falha na exportação: ${e.message || e}`, 6000);
  }
}

/** PNG a 3200 px de largura, fundo branco. */
function pngOf(svgText, fileName) {
  return new Promise((resolve) => {
    const svgEl = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement;
    const vb = svgEl.getAttribute('viewBox').split(/\s+/).map(Number);
    const W = 3200, H = Math.round((W * vb[3]) / vb[2]);
    svgEl.setAttribute('width', W);
    svgEl.setAttribute('height', H);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svgEl)], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      g.drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(url);
      c.toBlob((blob) => { download(fileName, blob); resolve(); }, 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('Falha ao gerar PNG.'); resolve(); };
    img.src = url;
  });
}

/** Imprime as páginas num iframe oculto, na folha e escala declaradas: “Salvar como PDF”. */
function printPages(pages, title) {
  const old = $('print-frame');
  if (old) old.remove();
  const f = document.createElement('iframe');
  f.id = 'print-frame';
  f.setAttribute('aria-hidden', 'true');
  f.tabIndex = -1;
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.onload = () => {
    f.contentWindow.focus();
    f.contentWindow.print();
  };
  f.srcdoc = printDocument(pages, title);
  document.body.appendChild(f);
  toast('Na impressão, escolha “Salvar como PDF”, escala 100% e sem margens.', 6000);
}

$('btn-playground').onclick = async () => {
  const frag = await encodeShare(editor.value);
  if (!frag.startsWith('z=')) { toast('Este navegador não comprime o código: copie-o e cole no playground.', 5000); return; }
  const imports = importSpecs(editor.value).length;
  window.open(playgroundUrl(frag.slice(2)), '_blank', 'noopener');
  if (imports) toast('O playground recebe só este arquivo: os módulos importados (import) não vão junto.', 6000);
};

// ---------------------------------------------------------------- painéis (código / lado a lado / desenho)
const narrowMq = matchMedia('(max-width: 860px)');
/** Aplica o layout escolhido (em tela estreita não há “lado a lado”; incorporado, só o desenho). */
function applyLayout() {
  const eff = EMBED ? 'view' : layoutFor(state.layout, narrowMq.matches);
  const was = document.body.dataset.layout;
  document.body.dataset.layout = eff;
  for (const b of document.querySelectorAll('#layout-switch [data-layout]')) b.setAttribute('aria-pressed', String(b.dataset.layout === eff));
  if (was && was !== eff) {
    editor.view.requestMeasure();
    // marcas das verificações medidas com o desenho oculto: refaz ao mostrar
    if (eff !== 'code' && activeTab() === 'plan' && state.result && state.result.ok && state.view === 'plan') requestAnimationFrame(() => markChecks(state.result));
  }
  return eff;
}
function setLayout(l) {
  state.layout = l;
  setPref('archland.layout', l);
  const eff = applyLayout();
  if (eff === 'code') editor.view.focus();
}
/** Mostra o código (para ir a uma linha) quando só o desenho está na tela. */
function revealCode() {
  if (document.body.dataset.layout === 'view') setLayout(narrowMq.matches ? 'code' : 'split');
}
for (const b of document.querySelectorAll('#layout-switch [data-layout]')) b.addEventListener('click', () => setLayout(b.dataset.layout));
narrowMq.addEventListener('change', applyLayout);
applyLayout();

// ---------------------------------------------------------------- galeria e histórico de versões
// miniaturas num compilador (worker) só delas, criado na primeira vez: não disputam com o editor
let thumbCompiler = null;
let thumbStamp = 0;
const thumbs = new ThumbService({
  keyOf: (src) => (importSpecs(src).length ? `${thumbStamp}\u0000${src}` : src),
  compile: (src) => {
    thumbCompiler = thumbCompiler || new CompileClient();
    return thumbCompiler.compile(src, { fetchModule, view: 'plan', overlays: [], theme: '' });
  },
});
const myFiles = () => ws.list().filter((f) => !f.example && !f.name.startsWith('examples/'));
const gallery = new Gallery({
  dialog: $('gallery'),
  thumbs,
  current: () => state.key,
  readText: readKey,
  onOpen: (key) => { if (key !== state.key) openKey(key); },
  items: () => [
    ...myFiles().map((f) => ({ key: 'ws:' + f.name, title: f.name, name: f.name, kind: 'file', updated: f.updated })),
    ...state.examples.map((x) => ({ key: 'ex:' + x.file, title: x.title, desc: x.desc, name: x.file, kind: 'example', edited: ws.has('examples/' + x.file) })),
  ],
});
$('btn-gallery').onclick = () => { persist.flush(); gallery.open(); };

const historyPanel = new HistoryPanel({
  dialog: $('history-dialog'),
  history: versions,
  thumbs,
  toast,
  fileKey: () => storeKey(),
  fileTitle: () => (isExample() ? `exemplo ${state.key.slice(3)}` : state.key ? state.key.slice(3) : ''),
  source: () => editor.value,
  restore: (text, msg) => assist.applyText(text, msg),
});
$('btn-history').onclick = () => { persist.flush(); historyPanel.open(); };

// ---------------------------------------------------------------- incorporar (iframe)
let embedFrag = null;
function refreshEmbed() {
  const pristine = isExample() && !ws.has(storeKey());
  const url = embedUrl(location.href, {
    frag: pristine ? null : embedFrag,
    example: pristine ? state.key.slice(3) : null,
    view: state.view,
    theme: THEME_NAMES.includes(state.theme) ? state.theme : null,
  });
  const h = Math.min(1600, Math.max(240, +$('embed-height').value || 480));
  $('embed-code').value = embedSnippet(url, (state.result && state.result.title) || 'Planta ArchLang', h);
  $('embed-preview').href = url;
  const notes = [];
  if (pristine) notes.push('Exemplo sem edições: o link aponta para o arquivo publicado no site.');
  if (!isExample() && importSpecs(editor.value).length) notes.push('Os módulos importados (import) são lidos dos exemplos publicados no site; arquivos seus importados não vão junto.');
  if (url.length > 8000) notes.push(`Link longo (${url.length} caracteres): algumas plataformas podem cortá-lo.`);
  $('embed-note').textContent = notes.join(' ');
}
$('btn-embed').onclick = async () => {
  embedFrag = await encodeShare(editor.value);
  refreshEmbed();
  $('embed-dialog').showModal();
  $('embed-code').select();
};
$('embed-height').addEventListener('input', refreshEmbed);
$('embed-copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('embed-code').value);
    toast('Código de incorporação copiado.');
    $('embed-dialog').close();
  } catch (e) {
    $('embed-code').select();
    toast('Não foi possível copiar: selecione o texto e use Ctrl+C.');
  }
};

/** Modo incorporado: abre o código do link (ou um exemplo publicado) sem tocar no navegador de quem vê. */
async function initEmbed() {
  let text = null;
  // “Abrir no Archland”: o mesmo código (ou exemplo), com a vista e o tema do iframe
  const q = new URLSearchParams();
  let hash = '';
  try {
    if (launch.shared) { text = await decodeShare(location.hash); hash = location.hash; }
    else if (launch.example && state.examples.some((x) => x.file === launch.example)) {
      text = await fetchText('examples/' + launch.example);
      q.set('ex', launch.example);
    }
  } catch (e) {
    viewer.show(null);
    $('viewer-empty').textContent = `Não foi possível abrir a planta: ${e.message || e}.`;
    $('viewer-empty').hidden = false;
    return;
  }
  if (launch.view) q.set('view', launch.view);
  if (launch.theme) q.set('theme', launch.theme);
  const link = $('embed-open');
  link.href = location.pathname + (q.toString() ? '?' + q : '') + hash;
  link.hidden = false;
  if (text == null) {
    $('viewer-empty').textContent = 'Nada para mostrar: o link não traz código (#z=…) nem um exemplo (?ex=…).';
    $('viewer-empty').hidden = false;
    return;
  }
  state.key = launch.example && !launch.shared ? 'ex:' + launch.example : null;
  editor.value = text;
  await runCompile({ fit: true });
}

// ---------------------------------------------------------------- divisor redimensionável
(function splitter() {
  const sp = $('splitter');
  const pane = document.querySelector('.editor-pane');
  const saved = pref('archland.split', '');
  if (saved) pane.style.width = saved;
  let dragging = false;
  sp.addEventListener('pointerdown', (e) => { dragging = true; sp.classList.add('dragging'); sp.setPointerCapture(e.pointerId); });
  sp.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const total = $('workspace').getBoundingClientRect();
    const w = Math.min(Math.max(260, e.clientX - total.left), total.width - 320);
    pane.style.width = `${w}px`;
  });
  const stop = () => {
    if (!dragging) return;
    dragging = false;
    sp.classList.remove('dragging');
    setPref('archland.split', pane.style.width);
    if (viewer.fitted) viewer.fit();
  };
  sp.addEventListener('pointerup', stop);
  sp.addEventListener('pointercancel', stop);
  sp.addEventListener('keydown', (e) => {
    const w = pane.getBoundingClientRect().width;
    if (e.key === 'ArrowLeft') pane.style.width = `${Math.max(260, w - 40)}px`;
    else if (e.key === 'ArrowRight') pane.style.width = `${w + 40}px`;
  });
})();

// ---------------------------------------------------------------- início
async function init() {
  await loadCompilerVersion(fetchText);
  renderHelp($('panel-help'), COMPILER);
  try {
    const idx = JSON.parse(await fetchText('examples/index.json'));
    state.examples = idx.examples || [];
  } catch (e) {
    state.examples = [];
    toast('Não foi possível carregar a lista de exemplos.', 4000);
  }
  if (EMBED) { await initEmbed(); return; }
  // link compartilhado tem prioridade
  if (/^#(z|t)=/.test(location.hash)) {
    try {
      const text = await decodeShare(location.hash);
      if (text != null) {
        const n = uniqueName('compartilhado');
        ws.put(n, text);
        history.replaceState(null, '', location.pathname + location.search);
        await openKey('ws:' + n);
        toast(`Código do link aberto como "${n}".`);
        return;
      }
    } catch (e) {
      toast(`Link compartilhado inválido: ${e.message || e}.`, 5000);
    }
  }
  // ?ex=<arquivo>: abre um exemplo pelo link (e limpa o endereço)
  if (launch.example && state.examples.some((x) => x.file === launch.example)) {
    history.replaceState(null, '', location.pathname + location.hash);
    await openKey('ex:' + launch.example);
    if (ws.has('examples/' + launch.example)) toast('Aberta a sua cópia editada deste exemplo (⋯ → Restaurar exemplo original traz a publicada).', 6000);
    return;
  }
  const cur = ws.current;
  const valid = cur && ((cur.startsWith('ex:') && state.examples.some((x) => 'ex:' + x.file === cur)) || (cur.startsWith('ws:') && ws.has(cur.slice(3))));
  if (valid) await openKey(cur);
  else if (state.examples.length) await openKey('ex:' + state.examples[0].file);
  else {
    ws.put('minha-planta.arch', TEMPLATE);
    await openKey('ws:minha-planta.arch');
  }
}

window.archland = { Arch, compilePlan, compiler: COMPILER, worker: compiler, state, editor, versions };
init();
