// Archland — aplicação: liga editor, compilador, visualizador, painéis e área de trabalho.
import { Arch, compilePlan, loadCompilerVersion, COMPILER } from './engine.js';
import { Editor } from './editor.js';
import { Viewer } from './viewer.js';
import { Workspace, encodeShare, decodeShare } from './storage.js';
import { renderData, renderDiagnostics, roomsCsv, fmt } from './panels.js';
import { renderHelp } from './help.js';
import { MODULES } from '../modules/registry.js';

const $ = (id) => document.getElementById(id);
const ws = new Workspace();

const state = {
  examples: [],
  key: null,          // chave do arquivo aberto: 'ex:<arquivo>' ou 'ws:<nome>'
  result: null,
  page: 0,
  compileSeq: 0,
  lastGood: null,     // último resultado sem erros do arquivo aberto (desenho mantido enquanto há erros)
  remoteCache: new Map(),
};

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
const storeKey = () => (isExample() ? 'examples/' + state.key.slice(3) : state.key ? state.key.slice(3) : null);

// ---------------------------------------------------------------- editor e visualizador
const editor = new Editor({
  textarea: $('code'),
  highlight: $('highlight'),
  gutter: $('gutter'),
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
});

const viewer = new Viewer({
  viewer: $('viewer'),
  stage: $('stage'),
  empty: $('viewer-empty'),
  tooltip: $('tooltip'),
  info: $('view-info'),
  onPick: (line) => editor.goTo(line),
});

const highlightFromCursor = debounce((line) => viewer.highlightLine(line), 250);

$('zoom-in').onclick = () => viewer.zoomCenter(1.25);
$('zoom-out').onclick = () => viewer.zoomCenter(0.8);
$('zoom-fit').onclick = () => viewer.fit();

// ---------------------------------------------------------------- persistência
function saveNow() {
  const k = storeKey();
  if (!k) return;
  ws.put(k, editor.value, isExample() ? { example: true } : {});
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
  ws.current = key;
  editor.value = text;
  refreshSelect();
  refreshFileState();
  await runCompile({ fit: true });
}

// ---------------------------------------------------------------- compilação
const compileSoon = debounce(() => runCompile(), 350);

async function fetchModule(p) {
  // ordem: arquivo do usuário → exemplo editado → exemplo publicado no site
  const own = ws.get(p);
  if (own != null) return own;
  const ex = ws.get('examples/' + p);
  if (ex != null) return ex;
  try { return await fetchText('examples/' + p); } catch (e) { return null; }
}

async function runCompile({ fit = false } = {}) {
  const seq = ++state.compileSeq;
  const src = editor.value;
  const status = $('statusbar');
  let result;
  try {
    result = await compilePlan(src, { fetchModule });
    if (seq !== state.compileSeq) return;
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
  editor.setMarks(result.diagnostics);
  renderDiagnostics($('panel-diag'), result.diagnostics);
  const badge = $('diag-badge');
  badge.hidden = !(errs || warns);
  badge.textContent = errs || warns;
  badge.className = errs ? 'badge' : 'badge warn';

  // desenho (com erro, mantém o último desenho válido, marcado como desatualizado)
  if (result.ok) state.lastGood = result;
  renderLevels();
  if (result.ok) showPage({ keepView: !fit });
  else if (!state.lastGood) viewer.show(result.errorSvg || null);
  viewer.setStale(!result.ok && !!state.lastGood);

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
}

/** Mostra a página (pavimento) atual no visualizador, com clique-para-código. */
function showPage({ keepView = true } = {}) {
  const r = state.result && state.result.ok ? state.result : state.lastGood;
  const page = r && r.pages[state.page];
  if (!page) return;
  viewer.show(page.svg, { keepView, lineOf: r.lineOf, instanceLine: r.instanceLine });
}

/** Linha do código de um elemento pelo id, lida das anotações do desenho exibido. */
function lineOfId(id) {
  if (!id) return 0;
  const n = $('stage').querySelector(`[data-id="${CSS.escape(id)}"]`);
  return n ? +n.getAttribute('data-line') || 0 : 0;
}
const renderDataTab = () => renderData($('panel-data'), state.result, { page: state.page, lineOfId });

function renderLevels() {
  const box = $('levels');
  const shown = state.result && state.result.ok ? state.result : state.lastGood;
  const pages = shown ? shown.pages : [];
  if (pages.length <= 1) { box.innerHTML = ''; return; }
  box.innerHTML = pages.map((p, i) => `<button class="small${i === state.page ? ' active' : ''}" data-page="${i}">${escHtml(p.name ? `${p.level} · ${p.name}` : `Pavimento ${p.level}`)}</button>`).join('');
  for (const b of box.querySelectorAll('button')) {
    b.onclick = () => {
      state.page = +b.dataset.page;
      renderLevels();
      showPage({ keepView: true });
      if (activeTab() === 'data') renderDataTab();
    };
  }
}

$('btn-compile').onclick = () => runCompile();

// ---------------------------------------------------------------- abas
function activeTab() { const t = document.querySelector('.tab.active'); return t ? t.dataset.tab : 'plan'; }
for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('.tab')) { t.classList.toggle('active', t === tab); t.setAttribute('aria-selected', t === tab); }
    for (const p of document.querySelectorAll('.tab-panel')) p.classList.toggle('active', p.id === 'panel-' + tab.dataset.tab);
    if (tab.dataset.tab === 'data') renderDataTab();
    if (tab.dataset.tab === 'modules') renderModules();
    if (tab.dataset.tab === 'plan' && viewer.fitted) viewer.fit();
  });
}
// cliques em linhas de tabelas e diagnósticos levam ao código
for (const id of ['panel-data', 'panel-diag']) {
  $(id).addEventListener('click', (e) => {
    const row = e.target.closest('[data-line]');
    if (!row) return;
    const line = +row.dataset.line;
    if (line > 0) editor.goTo(line, +(row.dataset.col || 1));
  });
}

function renderModules() {
  const el = $('panel-modules');
  let h = '<div class="panel-inner"><h2>Módulos de análise</h2><p class="muted">Funcionalidades que leem o modelo da planta compilada pelo compilador oficial (aba Dados → JSON do <code>describe</code>). Cada módulo é um arquivo em <code>js/modules/</code> registrado em <code>registry.js</code>.</p>';
  for (const m of MODULES) {
    h += `<div class="module"><h3>${escHtml(m.title)} <span class="pill ${m.status === 'planejado' ? 'planned' : ''}">${escHtml(m.status)}</span></h3><div>${escHtml(m.description)}</div>`;
    if (typeof m.run === 'function' && state.result && state.result.ok && state.result.model) {
      try { h += `<div style="margin-top:8px">${m.run(state.result, { fmt, Arch }).html || ''}</div>`; } catch (e) { h += `<div class="muted">Falha: ${escHtml(e.message)}</div>`; }
    }
    h += '</div>';
  }
  el.innerHTML = h + '</div>';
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
  state.key = 'ws:' + n;
  refreshSelect();
};
$('btn-restore').onclick = async () => {
  if (!isExample()) { toast('Disponível apenas para exemplos.'); return; }
  if (!ws.has(storeKey())) { toast('Este exemplo não foi editado.'); return; }
  if (!confirm('Descartar suas alterações e restaurar o exemplo original?')) return;
  ws.remove(storeKey());
  await openKey(state.key);
  toast('Exemplo restaurado.');
};
$('btn-delete').onclick = async () => {
  if (isExample()) { toast('Exemplos não podem ser excluídos (use Restaurar).'); return; }
  const n = state.key.slice(3);
  if (!confirm(`Excluir "${n}" deste navegador?`)) return;
  ws.remove(n);
  await openKey('ex:' + state.examples[0].file);
};
$('btn-format').onclick = () => editor.normalizeIndent();

$('btn-share').onclick = async () => {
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
async function exportAs(kind) {
  const r = state.result;
  if (!r || !r.ok || !r.pages.length) { toast('Corrija os erros antes de exportar.'); return; }
  if ((kind === 'json' || kind === 'csv') && !r.model) { toast('O compilador não conseguiu descrever a planta (veja a aba Dados).'); return; }
  const page = r.pages[state.page];
  const suffix = r.pages.length > 1 ? `-pav${page.level}` : '';
  if (kind === 'svg') download(`${baseName()}${suffix}.svg`, page.svg, 'image/svg+xml');
  else if (kind === 'json') download(`${baseName()}.json`, JSON.stringify(r.model, null, 2), 'application/json');
  else if (kind === 'csv') download(`${baseName()}-comodos.csv`, '\ufeff' + roomsCsv(r), 'text/csv;charset=utf-8');
  else if (kind === 'png') {
    const svgEl = new DOMParser().parseFromString(page.svg, 'image/svg+xml').documentElement;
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
      c.toBlob((blob) => download(`${baseName()}${suffix}.png`, blob), 'image/png');
    };
    img.onerror = () => toast('Falha ao gerar PNG.');
    img.src = url;
  }
}

// ---------------------------------------------------------------- divisor redimensionável
(function splitter() {
  const sp = $('splitter');
  const pane = document.querySelector('.editor-pane');
  const saved = localStorage.getItem('archland.split');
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
    try { localStorage.setItem('archland.split', pane.style.width); } catch (e) { /* ignora */ }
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
      toast('Link compartilhado inválido.', 4000);
    }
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

window.archland = { Arch, compilePlan, compiler: COMPILER, state };
init();
