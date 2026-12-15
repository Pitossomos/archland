// Visualizador SVG com pan/zoom, enquadrar e clique-para-código.
// O compilador oficial anota cada elemento (annotate: true) com data-span="início:fim"
// (posição no código), data-arch-id, data-arch-kind e data-arch-label; aqui viram data-line.

export class Viewer {
  constructor({ viewer, stage, empty, tooltip, info, onPick, describe }) {
    this.describe = describe || (() => []); // linhas extras da dica (medidas, avisos) de um elemento
    this.el = viewer;
    this.stage = stage;
    this.empty = empty;
    this.tooltip = tooltip;
    this.info = info;
    this.onPick = onPick || (() => {});
    this.k = 1; this.x = 0; this.y = 0;
    this.svgW = 0; this.svgH = 0;
    this.fitted = true;
    this.stale = false;
    this.pointers = new Map();
    this.bind();
    new ResizeObserver(() => { if (this.fitted) this.fit(); }).observe(this.el);
  }

  /**
   * Mostra um SVG; preserva o enquadramento se `keepView` e o tamanho não mudou muito.
   * `lineOf(offset)` converte a posição de data-span em linha; `instanceLine(id)` devolve a
   * linha do `place` quando o elemento vem de um componente importado (posição de outro arquivo).
   */
  show(svgText, { keepView = false, lineOf = null, instanceLine = () => 0 } = {}) {
    if (!svgText) {
      this.stage.innerHTML = '';
      this.empty.hidden = false;
      this.svgW = this.svgH = 0;
      return;
    }
    this.empty.hidden = true;
    this.tooltip.hidden = true; // a dica era do desenho anterior
    const prevW = this.svgW, prevH = this.svgH;
    this.stage.innerHTML = svgText;
    const svg = this.stage.querySelector('svg');
    if (!svg) return;
    if (lineOf) {
      for (const n of svg.querySelectorAll('[data-span]')) {
        const id = n.getAttribute('data-arch-id') || '';
        const line = instanceLine(id) || lineOf(parseInt(n.getAttribute('data-span'), 10) || 0);
        n.setAttribute('data-line', line);
        if (id) n.setAttribute('data-id', id);
        n.setAttribute('data-kind', n.getAttribute('data-arch-kind') || '');
      }
    }
    const vb = svg.viewBox.baseVal;
    // tamanho de tela base: 1 px = (largura do viewBox / 1200)
    const baseW = 1200;
    const ratio = vb && vb.width ? vb.height / vb.width : 0.7;
    this.svgW = baseW;
    this.svgH = baseW * ratio;
    svg.setAttribute('width', this.svgW);
    svg.setAttribute('height', this.svgH);
    const similar = prevW && Math.abs(prevH / prevW - this.svgH / this.svgW) < 0.02;
    if (keepView && similar && !this.fitted) this.apply();
    else this.fit();
  }

  fit() {
    if (!this.svgW) return;
    const r = this.el.getBoundingClientRect();
    const pad = 16;
    const k = Math.min((r.width - 2 * pad) / this.svgW, (r.height - 2 * pad) / this.svgH);
    this.k = Math.max(0.02, k);
    this.x = (r.width - this.svgW * this.k) / 2;
    this.y = (r.height - this.svgH * this.k) / 2;
    this.fitted = true;
    this.apply();
  }

  zoomAt(factor, cx, cy) {
    const k2 = Math.min(40, Math.max(0.02, this.k * factor));
    const f = k2 / this.k;
    this.x = cx - (cx - this.x) * f;
    this.y = cy - (cy - this.y) * f;
    this.k = k2;
    this.fitted = false;
    this.apply();
  }

  zoomCenter(factor) {
    const r = this.el.getBoundingClientRect();
    this.zoomAt(factor, r.width / 2, r.height / 2);
  }

  apply() {
    this.stage.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.k})`;
    if (this.info) this.info.textContent = `${Math.round(this.k * 100)}%`;
  }

  bind() {
    const el = this.el;
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      this.zoomAt(factor, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });

    let start = null;
    let moved = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      moved = false;
      start = { x: e.clientX, y: e.clientY, ox: this.x, oy: this.y };
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        start.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.k, ox: this.x, oy: this.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) { this.hover(e); return; }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!start) return;
      if (this.pointers.size === 2 && start.pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = el.getBoundingClientRect();
        const p = start.pinch;
        const k2 = Math.min(40, Math.max(0.02, p.k * (d / p.d)));
        const cx = p.cx - r.left, cy = p.cy - r.top;
        this.x = cx - (cx - p.ox) * (k2 / p.k);
        this.y = cy - (cy - p.oy) * (k2 / p.k);
        this.k = k2;
        this.fitted = false;
        moved = true;
        this.apply();
        return;
      }
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      el.classList.add('panning');
      this.x = start.ox + dx;
      this.y = start.oy + dy;
      this.fitted = false;
      this.apply();
    });
    const end = (e) => {
      const was = this.pointers.has(e.pointerId);
      this.pointers.delete(e.pointerId);
      el.classList.remove('panning');
      if (was && !moved && e.type === 'pointerup') this.pick(e);
      if (this.pointers.size === 0) start = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', () => { this.tooltip.hidden = true; });
    el.addEventListener('dblclick', () => this.fit());
    el.addEventListener('keydown', (e) => {
      if (e.key === '+' || e.key === '=') this.zoomCenter(1.25);
      else if (e.key === '-') this.zoomCenter(0.8);
      else if (e.key === '0') this.fit();
      else if (e.key === 'ArrowLeft') { this.x += 40; this.apply(); }
      else if (e.key === 'ArrowRight') { this.x -= 40; this.apply(); }
      else if (e.key === 'ArrowUp') { this.y += 40; this.apply(); }
      else if (e.key === 'ArrowDown') { this.y -= 40; this.apply(); }
      else return;
      e.preventDefault();
    });
  }

  /**
   * Desenho desatualizado: o código tem erros e o desenho é o da última compilação válida,
   * então as linhas anotadas podem não bater mais com o código; o clique-para-código fica desligado.
   */
  setStale(stale) {
    this.stale = !!stale;
    this.stage.classList.toggle('stale', this.stale);
    if (this.stale) this.tooltip.hidden = true;
  }

  target(e) {
    if (this.stale) return null;
    const t = document.elementFromPoint(e.clientX, e.clientY);
    return t && t.closest ? t.closest('[data-line]') : null;
  }

  hover(e) {
    const g = this.target(e);
    if (!g || !this.stage.contains(g)) { this.tooltip.hidden = true; return; }
    const r = this.el.getBoundingClientRect();
    const kind = g.getAttribute('data-kind') || '';
    const id = g.getAttribute('data-id') || '';
    const label = g.getAttribute('data-arch-label') || '';
    const name = label && label !== id && label !== kind ? ` “${label}”` : '';
    const extra = this.describe(g) || [];
    this.tooltip.textContent = [`${KIND_PT[kind] || kind}${id ? ' · ' + id : ''}${name} — linha ${g.getAttribute('data-line')}`, ...extra].join('\n');
    this.tooltip.classList.toggle('multi', extra.length > 0);
    this.tooltip.hidden = false;
    // dentro do visualizador: vira para a esquerda/para cima perto das bordas
    const tw = this.tooltip.offsetWidth, th = this.tooltip.offsetHeight;
    let x = e.clientX - r.left + 12, y = e.clientY - r.top + 12;
    if (x + tw > r.width - 4) x = Math.max(4, e.clientX - r.left - tw - 12);
    if (y + th > r.height - 4) y = Math.max(4, e.clientY - r.top - th - 12);
    this.tooltip.style.left = `${x}px`;
    this.tooltip.style.top = `${y}px`;
  }

  pick(e) {
    const g = this.target(e);
    if (!g || !this.stage.contains(g)) return;
    const line = parseInt(g.getAttribute('data-line'), 10);
    if (line > 0) this.onPick(line, g.getAttribute('data-kind'), g.getAttribute('data-id'));
    this.highlight(g.getAttribute('data-id'));
  }

  /** Destaca os grupos de um id no desenho. */
  highlight(id) {
    for (const n of this.stage.querySelectorAll('.hl')) n.classList.remove('hl');
    if (!id) return;
    for (const n of this.stage.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)) n.classList.add('hl');
    clearTimeout(this._hlT);
    this._hlT = setTimeout(() => { for (const n of this.stage.querySelectorAll('.hl')) n.classList.remove('hl'); }, 1600);
  }

  /** Destaca os elementos de uma linha do código. */
  highlightLine(line) {
    for (const n of this.stage.querySelectorAll('.hl')) n.classList.remove('hl');
    if (this.stale) return 0;
    const nodes = this.stage.querySelectorAll(`[data-line="${line}"]`);
    for (const n of nodes) n.classList.add('hl');
    return nodes.length;
  }
}

const KIND_PT = {
  room: 'cômodo', wall: 'parede', door: 'porta', window: 'janela', opening: 'vão', furniture: 'móvel', dim: 'cota',
  column: 'pilar', stair: 'escada', elevator: 'elevador', escalator: 'escada rolante', roof: 'cobertura', void: 'vazio',
  outdoor: 'área externa', fence: 'cerca', section: 'corte', route: 'rota', site: 'lote', axis: 'eixo', zone: 'zona',
  keep: 'restrição', title: 'carimbo', schedule: 'quadro', legend: 'legenda', notes: 'notas', axes: 'eixos',
};
