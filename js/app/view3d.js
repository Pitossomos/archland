// Vista 3D interativa (three.js) com o pacote oficial @chanmeng666/archlang-3d.
// O pacote (≈ 750 KiB) só é baixado quando a vista 3D ou a exportação GLB é usada.
// Mesmo fluxo do playground oficial: adaptPlan → buildMesh → viewMesh → replayPayload → mountReplay.

import { plainPages } from './engine.js';

const VIEW_LIB = '../../vendor/archlang3d/view.js';
const GLB_LIB = '../../vendor/archlang3d/glb.js';

const once = (url) => {
  let p = null;
  return () => (p ||= import(url).catch((e) => { p = null; throw e; }));
};
export const load3d = once(VIEW_LIB);
export const loadGlb = once(GLB_LIB);

/** Câmeras pré-definidas do pacote: [nome, rótulo, descrição]. */
export const PRESETS_PT = [
  ['iso', 'Iso', 'Vista isométrica (a câmera final da animação)'],
  ['top', 'Topo', 'Vista de cima'],
  ['north', 'Norte', 'Vista a partir do norte'],
  ['east', 'Leste', 'Vista a partir do leste'],
  ['south', 'Sul', 'Vista a partir do sul'],
  ['west', 'Oeste', 'Vista a partir do oeste'],
];

/** O que a prévia 3D mostra e não mostra (PREVIEW_LIMITS do pacote, em português). */
export const LIMITS_PT = 'Prévia 3D: paredes, aberturas, pisos, escadas, mobiliário, superfícies externas e cercas em cores simples; '
  + 'o terreno é do visualizador (não faz parte do edifício nem do arquivo); ainda sem telhados inclinados nem guarda-corpos de sacada; '
  + 'não é corte, fachada nem BIM.';

export const HINT_PT = 'Arraste para girar, botão direito (ou dois dedos) para mover, role para ampliar; com a vista em foco, setas giram e + / − ampliam.';

/** Recusa do pacote 3D em português. */
export function refusalPt(r) {
  if (!r) return 'A vista 3D não pôde ser gerada.';
  switch (r.code) {
    case 'E3D_CORE_TOO_OLD':
      return 'O compilador incluído é antigo demais para o pacote 3D.';
    case 'E3D_PLAN_ERRORS': {
      const codes = [...new Set((r.diagnostics || []).map((d) => d.code).filter(Boolean))].join(', ');
      return `A planta não resolve${codes ? ` (${codes})` : ''}: corrija os erros para ver o 3D.`;
    }
    case 'E3D_NO_WALLS':
      return 'A planta não tem paredes: não há o que levantar em 3D.';
    default:
      return r.message || 'A vista 3D não pôde ser gerada.';
  }
}

/** Avisos do pacote 3D em português (o texto original fica como reserva). */
export function warningPt(w) {
  if (w.code === 'W3D_MIXED_HEIGHT_JOINT' && w.owner && w.notched) {
    return `A parede ${w.owner.id} (${w.owner.height} mm de altura) ocupa ${w.lostMm2} mm² da projeção da parede mais alta ${w.notched.id} (${w.notched.height} mm): a mais alta recebe um recorte no encontro.`;
  }
  if (w.code === 'W3D_FLOOR_OVERLAP' && Array.isArray(w.rooms)) {
    const [a, b] = w.rooms;
    return `Os cômodos ${a} e ${b} se sobrepõem em ${w.areaMm2} mm²; o piso de ${b} fica 0,5 mm acima do de ${a} para os dois não se desenharem no mesmo plano.`;
  }
  return w.message || w.code || '';
}

/**
 * Prepara o modelo 3D de uma compilação válida (`compilePlan`): Scene3D e Mesh3D oficiais.
 * Devolve `{ ok, mesh, storeys, levels, warnings }` ou `{ ok: false, message }`.
 */
export async function build3d(result, lib, coreVersion) {
  const a = lib.adaptPlan(result.src, { world: result.world, coreVersion });
  if (!a.ok) return { ok: false, message: refusalPt(a.refusal) };
  const mesh = lib.buildMesh(a.scene);
  return {
    ok: true,
    scene: a.scene,
    mesh,
    levels: lib.storeysOf(mesh), // números dos pavimentos, do mais baixo ao mais alto
    warnings: (a.warnings || []).map((w) => ({ code: w.code, message: warningPt(w) })),
  };
}

/** GLB (binário glTF) do edifício inteiro, o mesmo do `archlang3d build`. */
export async function glbOf(result, coreVersion) {
  const lib = await loadGlb();
  const a = lib.adaptPlan(result.src, { world: result.world, coreVersion });
  if (!a.ok) throw new Error(refusalPt(a.refusal));
  return lib.writeGlb(lib.buildMesh(a.scene));
}

/**
 * Desenho do pavimento sob a animação: a página do compilador para aquele nível
 * (ou a primeira, na vista do edifício inteiro).
 */
export function svgForView(pages, levels, view) {
  if (view !== 'all') {
    const level = levels[view - 1];
    const p = pages.find((x) => x.level === level);
    if (p) return p.svg;
  }
  return pages[0] ? pages[0].svg : '';
}

/**
 * Vista 3D montada num canvas: animação (6 s), câmera livre, câmeras pré-definidas e pavimentos.
 * `show(result)` reconstrói a cena quando o código muda e mantém a câmera escolhida.
 */
export class View3D {
  constructor({ host, canvas, bar, msg, coreVersion = '', onNote = () => {} }) { // coreVersion: texto ou função
    this.host = host;
    this.canvas = canvas;
    this.bar = bar;
    this.msg = msg;
    this.coreVersion = coreVersion;
    this.onNote = onNote;
    this.handle = null;
    this.model = null;
    this.result = null;
    this.view = 'all'; // 'all' ou pavimento n (1-based, na ordem de `levels`)
    this.t = 1;
    this.playing = false;
    this.raf = 0;
    this.seconds = 6;
    this.seq = 0;
    this.active = false;
    this.buildBar();
    this.ro = new ResizeObserver(() => this.fitCanvas());
    this.ro.observe(host);
  }

  buildBar() {
    const b = this.bar;
    b.innerHTML = '';
    const btn = (text, title, onClick, data) => {
      const e = document.createElement('button');
      e.type = 'button';
      e.className = 'small';
      e.textContent = text;
      e.title = title;
      e.setAttribute('aria-label', title);
      if (data) e.dataset.preset = data;
      e.onclick = onClick;
      b.append(e);
      return e;
    };
    this.playBtn = btn('▶', 'Reproduzir a animação', () => this.togglePlay());
    this.playBtn.id = 'v3d-play';
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '1000';
    range.value = '1000';
    range.id = 'v3d-time';
    range.title = 'Linha do tempo da animação';
    range.setAttribute('aria-label', 'Linha do tempo da animação');
    range.oninput = () => { this.pause(); this.seek(+range.value / 1000); };
    b.append(range);
    this.range = range;
    const sep = () => { const s = document.createElement('span'); s.className = 'v3d-sep'; b.append(s); };
    sep();
    this.presetBtns = PRESETS_PT.map(([name, label, title]) => btn(label, title, () => this.preset(name), name));
    this.resetBtn = btn('⟲ Reiniciar', 'Volta à câmera da animação e a todos os pavimentos', () => this.reset());
    sep();
    const sel = document.createElement('select');
    sel.className = 'small';
    sel.id = 'v3d-storey';
    sel.title = 'Pavimentos exibidos';
    sel.setAttribute('aria-label', 'Pavimentos exibidos');
    sel.onchange = () => { this.view = sel.value === 'all' ? 'all' : +sel.value; this.remount({ replay: true }); };
    b.append(sel);
    this.storeySel = sel;
  }

  /** Esquece o modelo exibido e libera a GPU (outro arquivo, planta com erro ou recusada). */
  clear() {
    this.seq++;
    this.dispose();
    this.model = null;
    this.result = null;
  }

  /** Mensagem sobre a vista; a barra só aparece com um modelo montado. */
  message(text) {
    this.msg.hidden = !text;
    this.msg.textContent = text || '';
    this.bar.hidden = !!text;
  }

  /** Ativa ou desativa a vista (pausa a animação e libera a GPU quando sai). */
  setActive(on) {
    this.active = on;
    this.host.hidden = !on;
    if (!on) { this.pause(); this.dispose(); }
  }

  /** Mostra o resultado de uma compilação válida. `replay`: toca a animação desde o início. */
  async show(result, { replay = false, levelNames = null } = {}) {
    // mesmo resultado já montado (ex.: troca do pavimento de Dados): nada a refazer
    if (!replay && result === this.result && this.model && this.handle) return;
    const seq = ++this.seq;
    let lib;
    try {
      if (!this.handle) this.message('Carregando o 3D…');
      lib = await load3d();
    } catch (e) {
      if (seq === this.seq) this.message('Não foi possível carregar o pacote 3D: ' + (e.message || e));
      return;
    }
    if (seq !== this.seq || !this.active) return;
    let model;
    try {
      const cv = typeof this.coreVersion === 'function' ? this.coreVersion() : this.coreVersion;
      model = await build3d(result, lib, cv);
    } catch (e) {
      console.error(e);
      model = { ok: false, message: 'Falha ao montar o 3D: ' + (e.message || e) };
    }
    if (seq !== this.seq || !this.active) return;
    if (!model.ok) {
      this.clear();
      this.message(model.message);
      this.onNote(LIMITS_PT, []);
      return;
    }
    this.lib = lib;
    // pavimentos de outro edifício: volta a mostrar todos
    if (!this.model || this.model.levels.join() !== model.levels.join()) this.view = 'all';
    this.result = result;
    this.model = model;
    this.levelNames = levelNames;
    this.fillStoreys();
    this.message('');
    this.remount({ replay });
    if (!this.handle) return;
    this.onNote(LIMITS_PT, model.warnings);
  }

  fillStoreys() {
    const levels = this.model.levels;
    const sel = this.storeySel;
    sel.hidden = levels.length <= 1;
    const name = (lv) => {
      const n = this.levelNames && this.levelNames.get(lv);
      return n ? `${lv} · ${n}` : `Pavimento ${lv}`;
    };
    sel.innerHTML = '<option value="all">Todos os pavimentos</option>'
      + levels.map((lv, i) => `<option value="${i + 1}">Só ${escHtml(name(lv))}</option>`).join('');
    sel.value = String(this.view);
  }

  /** Remonta o canvas com o modelo atual; sem `replay`, mantém a câmera e o instante. */
  remount({ replay = false } = {}) {
    const { lib, model } = this;
    if (!lib || !model) return;
    const prev = this.handle && this.handle.view ? this.handle.view.state() : null;
    const wasPlaying = this.playing;
    const keepT = replay ? 0 : this.t;
    this.dispose();
    const { w, h } = this.size();
    let handle;
    try {
      const meshView = lib.viewMesh(model.mesh, this.view);
      const payload = lib.replayPayload(meshView, {
        title: this.result.title || 'Planta',
        svg: svgForView(plainPages(this.result), model.levels, this.view), // desenho claro, sem tema da tela
        width: w,
        height: h,
        seconds: this.seconds,
      });
      handle = lib.mountReplay(this.canvas, payload, undefined, {
        interactive: true,
        onTake: () => this.pause(),
      });
    } catch (e) {
      console.error(e);
      this.message('Não foi possível abrir o 3D neste navegador (WebGL indisponível?): ' + (e.message || e));
      return;
    }
    this.handle = handle;
    this.canvas.setAttribute('aria-label', `${this.result.title || 'Planta'}: vista 3D interativa; arraste ou use as setas para girar, role ou + e − para ampliar`);
    handle.view.onChange(() => this.syncButtons());
    // um pavimento só (ou a troca de pavimentos) não carrega a câmera de outra montagem
    if (prev && !replay) {
      try { handle.view.restore({ ...prev, storeys: 'all' }); } catch (e) { /* estado de outra planta */ }
    }
    this.t = keepT;
    handle.ready.then(() => {
      if (this.handle !== handle) return;
      // remontagem no meio da animação (código editado): continua tocando de onde estava
      if (replay || (wasPlaying && keepT < 1)) this.play();
      else this.draw();
    });
    this.syncButtons();
  }

  size() {
    const r = this.host.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5); // cada quadro passa pela CPU (drawImage)
    return { w: Math.max(1, Math.round(r.width * dpr)), h: Math.max(1, Math.round(r.height * dpr)) };
  }

  fitCanvas() {
    if (!this.handle || !this.active) return;
    const { w, h } = this.size();
    this.handle.resize(w, h);
  }

  /** Desenha o instante atual a partir da câmera de quem está com a vista. */
  draw() {
    if (!this.handle) return;
    if (this.handle.view && this.handle.view.camera !== 'replay') this.handle.view.at(this.t);
    else this.handle.seek(this.t);
    this.range.value = String(Math.round(this.t * 1000));
  }

  seek(t) {
    this.t = Math.max(0, Math.min(1, t));
    this.draw();
  }

  play() {
    if (!this.handle) return;
    if (this.t >= 1) this.t = 0;
    // a animação usa a câmera dela: devolve a vista (presets e órbita valem depois)
    this.handle.seek(this.t);
    this.playing = true;
    this.playBtn.textContent = '⏸';
    this.playBtn.title = 'Pausar a animação';
    this.playBtn.setAttribute('aria-label', 'Pausar a animação');
    let last = performance.now();
    const step = (now) => {
      if (!this.playing || !this.handle) return;
      this.t = Math.min(1, this.t + (now - last) / 1000 / this.seconds);
      last = now;
      this.handle.seek(this.t);
      this.range.value = String(Math.round(this.t * 1000));
      if (this.t >= 1) { this.pause(); return; }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.playBtn.textContent = '▶';
    this.playBtn.title = 'Reproduzir a animação';
    this.playBtn.setAttribute('aria-label', 'Reproduzir a animação');
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  preset(name) {
    if (!this.handle) return;
    this.pause();
    this.handle.view.preset(name);
  }

  reset() {
    if (!this.handle) return;
    this.pause();
    this.handle.view.reset();
    this.t = 1;
    this.range.value = '1000';
  }

  syncButtons() {
    const cam = this.handle && this.handle.view ? this.handle.view.camera : 'replay';
    for (const b of this.presetBtns) b.setAttribute('aria-pressed', String(b.dataset.preset === cam));
  }

  dispose() {
    this.pause();
    if (this.handle) {
      try { this.handle.dispose(); } catch (e) { /* já liberado */ }
      this.handle = null;
    }
  }
}

const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
