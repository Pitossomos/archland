// Aba Módulos → Projetos complementares: pré-lançamento hidrossanitário (pontos de água e esgoto por
// aparelho, NBR 8160) e estrutural (pilares, seção conferida pela NBR 6118), com as camadas sobre o
// desenho oficial. Cálculo em hidro.js e pilares.js.

import { hydraulic, hidroLayerSvg, hidroTable, NORMA_ESGOTO } from './hidro.js';
import { pillars, pilarLayerSvg, pilarTable, NORMA_CONCRETO } from './pilares.js';
import { overlayLayer, esc } from './camada.js';
import { writeXlsx, parseNum } from './xlsx.js';
import { toCsvBr } from '../app/exports.js';

export const COMP_KEY = 'archland.complementares.v1';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const fmt = (x, d = 2) => (x == null ? '—' : Number(x).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const ST = { ok: 'atende', warn: 'atenção', fail: 'não atende', nd: '—' };
const STC = { ok: 'ok', warn: 'aviso', fail: 'falha', nd: '' };

export const DEFAULTS = { aq: false, vao: 5000, b: 19, h: 19, hidro: true, pilar: true };
export function cleanFile(s) {
  const o = { ...DEFAULTS };
  if (!s || typeof s !== 'object') return o;
  for (const k of ['aq', 'hidro', 'pilar']) if (typeof s[k] === 'boolean') o[k] = s[k];
  if (s.vao === null || (Number.isFinite(s.vao) && s.vao >= 500 && s.vao <= 30000)) o.vao = s.vao;
  for (const k of ['b', 'h']) if (Number.isFinite(s[k]) && s[k] >= 5 && s[k] <= 300) o[k] = s[k];
  return o;
}
export function loadComp(storage) {
  const st = { v: 1, files: {} };
  try {
    const j = JSON.parse((storage && storage.getItem(COMP_KEY)) || 'null');
    if (j && j.v === 1 && j.files && typeof j.files === 'object') for (const [f, s] of Object.entries(j.files)) st.files[f] = cleanFile(s);
  } catch { /* recomeça */ }
  return st;
}
export function saveComp(storage, st) {
  if (!storage) return true;
  try { storage.setItem(COMP_KEY, JSON.stringify(st)); return true; } catch { return false; }
}

/** Desenho do pavimento i com as camadas escolhidas. */
export function complementarySvg(result, hx, px, i, { hidro = true, pilar = true, crop = true } = {}) {
  const pages = result.pages || [];
  const HL = hx && hx.levels[i], PL = px && px.levels[i];
  const lv = (HL || PL || {}).level;
  const p = (lv != null && pages.find((q) => q.level === lv)) || pages[i] || pages[0];
  if (!p) return '';
  const pts = [];
  if (hidro && HL) for (const r of HL.rooms) { pts.push(...(r.polygon || [])); for (const f of r.fixtures) pts.push(f.at, f.center); }
  if (pilar && PL) pts.push(...PL.pillars);
  return overlayLayer(p.svg, pts, (size) => (pilar && PL ? pilarLayerSvg(PL, px, size) : '') + (hidro && HL ? hidroLayerSvg(HL, size) : ''), { crop });
}

class CompView {
  constructor(el, ctx) {
    this.el = el;
    this.ctx = ctx;
    this.storage = ctx.persist === false ? null : ctx.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.st = loadComp(this.storage);
    this.result = null;
    this.hx = null;
    this.px = null;
    this.level = 0;
    el.innerHTML = `<div class="orc comp">
      <div class="orc-msg co-msg"></div>
      <h4 class="el-h">Hidrossanitário — pontos por aparelho</h4>
      <div class="orc-ref"><label class="toggle"><input type="checkbox" class="co-aq"> prever água quente (chuveiro, lavatório, pia, banheira, bidê)</label></div>
      <div class="table-wrap co-hidro"></div>
      <ul class="el-circ co-havisos"></ul>
      <h4 class="el-h">Estrutura — pré-lançamento de pilares</h4>
      <div class="orc-ref">
        <label>Seção <input class="co-b" inputmode="decimal" size="4" aria-label="Dimensão na espessura da parede (cm)"> × <input class="co-h" inputmode="decimal" size="4" aria-label="Dimensão ao longo da parede (cm)"> cm</label>
        <label title="Critério de pré-lançamento do projetista: não é limite da NBR 6118">Vão máximo ao longo da parede <input class="co-vao" inputmode="decimal" size="5"> m</label>
      </div>
      <ul class="el-circ co-secao"></ul>
      <div class="co-pil"></div>
      <div class="orc-ref co-lv"></div>
      <div class="orc-ref"><label class="toggle"><input type="checkbox" class="co-lh"> camada hidrossanitária</label><label class="toggle"><input type="checkbox" class="co-lp"> camada de pilares</label></div>
      <div class="el-draw co-draw"></div>
      <div class="orc-actions">
        <button class="small" data-act="csv">Quadros (CSV)</button>
        <button class="small primary" data-act="xlsx">Quadros (XLSX)</button>
        <button class="small" data-act="svg">Planta com camadas (SVG)</button>
      </div>
      <div class="orc-notes hint"><p>Esgoto: UHC e DN mínimo do ramal de descarga por aparelho (${NORMA_ESGOTO}, Tabela 3) e DN mínimo do ramal de esgoto do ambiente pela soma das UHC (Tabela 5). Pontos de água posicionados na parede mais próxima de cada aparelho desenhado. Não dimensiona vazões (NBR 5626), tubos de queda, subcoletores nem ventilação.</p>
      <p>Pilares nos cantos, encontros e extremidades de parede e, entre eles, intermediários pelo vão máximo informado, fora dos vãos de porta e janela. A seção é conferida com a ${NORMA_CONCRETO}, 13.2.3 (dimensão mínima e área). É um ponto de partida para o projeto estrutural, sem cálculo.</p></div>
    </div>`;
    this.q = (s) => el.querySelector(s);
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('change', (e) => this.onChange(e));
  }
  fileName() { return (this.ctx.fileName && this.ctx.fileName()) || 'planta'; }
  fs() {
    const f = this.fileName();
    if (!this.st.files[f]) this.st.files[f] = cleanFile({});
    return this.st.files[f];
  }
  save() { if (!saveComp(this.storage, this.st) && this.ctx.toast) this.ctx.toast('Sem espaço no navegador para guardar os complementares.'); }
  update(result) { this.result = result; this.recompute(); }

  recompute() {
    const r = this.result, fs = this.fs();
    this.q('.co-aq').checked = fs.aq;
    this.q('.co-b').value = fmt(fs.b, 0);
    this.q('.co-h').value = fmt(fs.h, 0);
    this.q('.co-vao').value = fs.vao ? fmt(fs.vao / 1000) : '';
    this.q('.co-lh').checked = fs.hidro;
    this.q('.co-lp').checked = fs.pilar;
    if (!r || !r.ok || !r.model) {
      this.hx = this.px = null;
      this.q('.co-msg').innerHTML = '<p class="muted">Compile a planta sem erros para gerar os complementares.</p>';
      for (const s of ['.co-hidro', '.co-havisos', '.co-secao', '.co-pil', '.co-draw', '.co-lv']) this.q(s).innerHTML = '';
      return;
    }
    this.hx = hydraulic(r, { aq: fs.aq });
    this.px = pillars(r, { vao: fs.vao, b: fs.b, h: fs.h });
    this.q('.co-msg').innerHTML = '';
    this.renderHidro();
    this.renderPil();
    if (this.level >= this.px.levels.length) this.level = 0;
    this.q('.co-lv').innerHTML = this.px.levels.length > 1 ? `<label>Pavimento <select class="co-level">${this.px.levels.map((L, i) => `<option value="${i}"${i === this.level ? ' selected' : ''}>${esc(L.name)}</option>`).join('')}</select></label>` : '';
    this.renderDrawing();
  }

  renderHidro() {
    const x = this.hx;
    const rows = x.levels.flatMap((L) => L.rooms.map((r) => ({ L, r })));
    if (!rows.length) { this.q('.co-hidro').innerHTML = '<p class="muted">Nenhum aparelho sanitário desenhado nem ambiente molhado na planta.</p>'; this.q('.co-havisos').innerHTML = ''; return; }
    let h = '<table class="orc-tab"><thead><tr><th>Ambiente</th><th>Aparelhos</th><th class="num">AF</th><th class="num">AQ</th><th class="num">UHC</th><th class="num">DN ramal</th><th>Observações</th></tr></thead><tbody>';
    for (const L of x.levels) {
      if (x.levels.length > 1 && L.rooms.length) h += `<tr class="orc-etapa"><td colspan="7">${esc(L.name)}</td></tr>`;
      for (const r of L.rooms) {
        h += `<tr${r.fixtures.length ? '' : ' class="issue"'}><td>${esc(r.label)}</td><td>${r.fixtures.map((f) => `${esc(f.nome)} <span class="hint">${f.uhc != null ? `${f.uhc} UHC · DN ${f.dn}` : 'UHC a estimar'}</span>`).join('<br>') || '—'}</td>
          <td class="num">${r.af}</td><td class="num">${r.aqn}</td><td class="num">${r.uhc}</td><td class="num">${r.dn ?? '—'}</td><td class="hint">${esc(r.notes.join('; '))}</td></tr>`;
      }
    }
    const t = x.totals;
    h += `<tr class="orc-etapa"><td colspan="2">Total (${t.aparelhos} aparelhos)</td><td class="num">${t.af}</td><td class="num">${t.aq}</td><td class="num">${t.uhc}</td><td></td><td></td></tr>`;
    this.q('.co-hidro').innerHTML = h + '</tbody></table>';
    this.q('.co-havisos').innerHTML = x.avisos.map((a) => `<li>${esc(a)}</li>`).join('');
  }

  renderPil() {
    const x = this.px;
    this.q('.co-secao').innerHTML = x.secao.map((c) => `<li><span class="urb-st ${STC[c.status]}">${ST[c.status]}</span> <b>${esc(c.ref)}</b> — ${esc(c.text)}</li>`).join('');
    let h = '';
    for (const L of x.levels) {
      const over = x.vao && L.vaoMax > x.vao + 1;
      h += `<details class="co-det"><summary>${x.levels.length > 1 ? `${esc(L.name)}: ` : ''}${L.pillars.length} pilares · maior trecho entre pilares ${fmt(L.vaoMax / 1000)} m${over ? ' (acima do vão adotado, por causa de portas e janelas)' : ''}</summary>
        <div class="table-wrap"><table class="orc-tab"><thead><tr><th>Pilar</th><th>Tipo</th><th class="num">X (m)</th><th class="num">Y (m)</th><th></th></tr></thead><tbody>${L.pillars.map((p) => `<tr${p.transicao || p.vao ? ' class="issue"' : ''}><td>${esc(p.id)}</td><td>${esc(p.kind)}</td><td class="num">${fmt(p.x / 1000)}</td><td class="num">${fmt(p.y / 1000)}</td><td class="hint">${[p.transicao ? 'sem pilar abaixo' : '', p.vao ? 'dentro de vão' : ''].filter(Boolean).join('; ')}</td></tr>`).join('')}</tbody></table></div></details>`;
      if (L.notes.length) h += `<p class="hint">${esc(L.notes.join('; '))}</p>`;
    }
    h += x.avisos.map((a) => `<p class="hint"><span class="urb-st aviso">aviso</span> ${esc(a)}</p>`).join('');
    this.q('.co-pil').innerHTML = h;
  }

  svgOf(i) {
    const fs = this.fs();
    return complementarySvg(this.result, this.hx, this.px, i, { hidro: fs.hidro, pilar: fs.pilar });
  }
  renderDrawing() {
    const svg = this.svgOf(this.level);
    if (this.url && typeof URL !== 'undefined') URL.revokeObjectURL(this.url);
    this.url = svg && typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : '';
    this.q('.co-draw').innerHTML = svg ? `<div class="el-svg"><img alt="Planta com as camadas complementares" src="${this.url}"></div><p class="hint el-legend"><span class="co-k af">●</span> água fria · <span class="co-k aq">●</span> água quente · <span class="co-k esg">■</span> esgoto (DN do ramal de descarga) · <span class="co-k pil">■</span> pilar (<span class="co-k tr">■</span> sem pilar abaixo)</p>` : '';
  }

  onChange(e) {
    const t = e.target, fs = this.fs();
    const num = (v) => parseNum(String(v).trim());
    if (t.classList.contains('co-aq')) fs.aq = t.checked;
    else if (t.classList.contains('co-lh')) fs.hidro = t.checked;
    else if (t.classList.contains('co-lp')) fs.pilar = t.checked;
    else if (t.classList.contains('co-b') || t.classList.contains('co-h')) {
      const v = num(t.value);
      if (!(v >= 5 && v <= 300)) { if (this.ctx.toast) this.ctx.toast('Dimensão do pilar inválida (5 a 300 cm).'); this.recompute(); return; }
      fs[t.classList.contains('co-b') ? 'b' : 'h'] = v;
    } else if (t.classList.contains('co-vao')) {
      if (t.value.trim() === '') fs.vao = null;
      else {
        const v = num(t.value);
        if (!(v >= 0.5 && v <= 30)) { if (this.ctx.toast) this.ctx.toast('Vão máximo inválido (0,5 a 30 m).'); this.recompute(); return; }
        fs.vao = Math.round(v * 1000);
      }
    } else if (t.classList.contains('co-level')) { this.level = Number(t.value) || 0; this.renderDrawing(); return; }
    else return;
    this.save();
    this.recompute();
  }

  onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !this.el.contains(b) || !this.hx) return;
    const act = b.dataset.act;
    const H = hidroTable(this.hx), P = pilarTable(this.px);
    if (act === 'csv') this.ctx.download(`${this.ctx.baseName()}-complementares.csv`, '﻿' + toCsvBr([...H, [], ...P]), 'text/csv;charset=utf-8');
    else if (act === 'xlsx') {
      const style = (T, head) => T.map((r, i) => r.map((c) => (i === 0 || r[0] === head ? { v: c, s: i === 0 ? 'bold' : 'head' } : c)));
      this.ctx.download(`${this.ctx.baseName()}-complementares.xlsx`, writeXlsx([
        { name: 'Hidrossanitário', rows: style(H, 'Pavimento'), cols: [14, 22, 28, 10, 10, 8, 12, 12, 12, 60] },
        { name: 'Pilares', rows: style(P, 'Pavimento'), cols: [14, 8, 14, 10, 10, 10, 30] },
      ]), XLSX_TYPE);
    } else if (act === 'svg') {
      const L = this.px.levels[this.level];
      this.ctx.download(`${this.ctx.baseName()}-complementares${this.px.levels.length > 1 ? `-${L.name}` : ''}.svg`, this.svgOf(this.level), 'image/svg+xml');
    }
  }
}

export const complementaresModule = {
  id: 'complementares',
  title: 'Projetos complementares (hidrossanitário e pilares)',
  status: 'prévia',
  description: 'Pontos de água fria e quente e de esgoto por aparelho, com UHC e DN mínimo dos ramais (NBR 8160), e pré-lançamento de pilares com a seção conferida pela NBR 6118 (13.2.3), em camadas sobre a planta.',
  mount: (el, ctx) => new CompView(el, ctx),
};
