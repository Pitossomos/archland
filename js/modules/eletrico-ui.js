// Aba Módulos → Instalações elétricas (NBR 5410): quadro de previsão de cargas por cômodo, pontos
// adotados, equipamentos (TUE) informados pelo usuário, divisão mínima de circuitos e a camada de
// pontos sobre o desenho oficial. Cálculo em eletrico.js.

import { electrical, overlaySvg, loadTable, CRITERIOS, NORMA } from './eletrico.js';
import { writeXlsx, parseNum } from './xlsx.js';
import { toCsvBr } from '../app/exports.js';

export const ELET_KEY = 'archland.eletrico.v1';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (x, d = 2) => (x == null ? '—' : Number(x).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const FIX_PT = { shower: 'chuveiro', washer: 'máquina de lavar', stove: 'fogão / cooktop', fridge: 'geladeira', dishwasher: 'lava-louças', bathtub: 'banheira', oven: 'forno' };

export function cleanFile(s) {
  const o = { tensao: '', reducao: false, tug: {}, tue: [] };
  if (!s || typeof s !== 'object') return o;
  if (['', '127', '220', '230', '380'].includes(String(s.tensao ?? ''))) o.tensao = String(s.tensao ?? '');
  o.reducao = s.reducao === true;
  if (s.tug && typeof s.tug === 'object') for (const [k, v] of Object.entries(s.tug)) if (Number.isInteger(v) && v >= 0 && v <= 99) o.tug[k] = v;
  if (Array.isArray(s.tue)) o.tue = s.tue.filter((t) => t && typeof t === 'object' && typeof t.room === 'string').slice(0, 200)
    .map((t) => ({ room: t.room, nome: typeof t.nome === 'string' ? t.nome.slice(0, 80) : '', va: Number.isFinite(+t.va) && +t.va >= 0 ? +t.va : 0 }));
  return o;
}
export function loadElet(storage) {
  const st = { v: 1, files: {} };
  try {
    const j = JSON.parse((storage && storage.getItem(ELET_KEY)) || 'null');
    if (j && j.v === 1 && j.files && typeof j.files === 'object') for (const [f, s] of Object.entries(j.files)) st.files[f] = cleanFile(s);
  } catch { /* recomeça */ }
  return st;
}
export function saveElet(storage, st) {
  if (!storage) return true;
  try { storage.setItem(ELET_KEY, JSON.stringify(st)); return true; } catch { return false; }
}

class EletView {
  constructor(el, ctx) {
    this.el = el;
    this.ctx = ctx;
    this.storage = ctx.persist === false ? null : ctx.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.st = loadElet(this.storage);
    this.result = null;
    this.x = null;
    this.level = 0;
    el.innerHTML = `<div class="orc elet">
      <div class="orc-ref">
        <label>Tensão <select class="el-v"><option value="">—</option><option>127</option><option>220</option><option>230</option><option>380</option></select> V</label>
        <label class="toggle" title="9.5.2.2.2 a): com mais de seis pontos no conjunto de banheiros, cozinhas e serviço, admite-se 600 VA só nos dois primeiros de cada ambiente"><input type="checkbox" class="el-red"> 600 VA só nos 2 primeiros pontos (mais de 6 TUG em áreas molhadas)</label>
      </div>
      <div class="orc-msg el-msg"></div>
      <div class="table-wrap el-table"></div>
      <h4 class="el-h">Equipamentos de uso específico (TUE)</h4>
      <p class="hint">Informe a potência de placa de cada equipamento: o módulo não traz potências prontas.</p>
      <div class="table-wrap el-tue"></div>
      <h4 class="el-h">Divisão mínima da instalação</h4>
      <ul class="el-circ"></ul>
      <div class="orc-ref el-lv"></div>
      <div class="el-draw"></div>
      <div class="orc-actions">
        <button class="small" data-act="csv">Previsão de cargas (CSV)</button>
        <button class="small primary" data-act="xlsx">Previsão de cargas (XLSX)</button>
        <button class="small" data-act="svg">Planta com pontos (SVG)</button>
      </div>
      <div class="orc-notes hint"><p>Mínimos da ${NORMA}, 9.5.2 (habitações): um ponto de luz no teto por cômodo, com interruptor; carga de iluminação pela área (9.5.2.1.2, alternativa à NBR 5413); pontos de tomada pelo uso, área e perímetro (9.5.2.2.1) e potências de 9.5.2.2.2. Área e perímetro úteis do <code>describe</code>. As posições são uma sugestão para o projeto: confira alturas, volumes de banheiro (9.1), dimensionamento de condutores e proteções, que este módulo não faz.</p></div>
      <datalist id="el-tue-names">${Object.values(FIX_PT).map((n) => `<option value="${esc(n)}">`).join('')}<option value="ar-condicionado"><option value="micro-ondas"><option value="aquecedor"></datalist>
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
  save() { if (!saveElet(this.storage, this.st) && this.ctx.toast) this.ctx.toast('Sem espaço no navegador para guardar a previsão elétrica.'); }
  update(result) { this.result = result; this.recompute(); }

  recompute() {
    const r = this.result, fs = this.fs();
    this.q('.el-v').value = fs.tensao;
    this.q('.el-red').checked = fs.reducao;
    if (!r || !r.ok || !r.model) {
      this.x = null;
      this.q('.el-msg').innerHTML = '<p class="muted">Compile a planta sem erros para prever pontos e cargas.</p>';
      for (const s of ['.el-table', '.el-tue', '.el-circ', '.el-draw', '.el-lv']) this.q(s).innerHTML = '';
      return;
    }
    this.x = electrical(r, { tensao: fs.tensao, reducao: fs.reducao, tug: fs.tug, tue: fs.tue });
    const rooms = this.x.levels.flatMap((L) => [...L.rooms, ...L.balconies]);
    this.q('.el-msg').innerHTML = rooms.length ? '' : '<p class="muted">A planta não tem cômodos.</p>';
    this.renderTable();
    this.renderTue();
    this.q('.el-circ').innerHTML = this.x.circuitos.map((c) => `<li><b>${esc(c.ref)}</b> — ${esc(c.text)}</li>`).join('');
    if (this.level >= this.x.levels.length) this.level = 0;
    this.q('.el-lv').innerHTML = this.x.levels.length > 1 ? `<label>Pavimento <select class="el-level">${this.x.levels.map((L, i) => `<option value="${i}"${i === this.level ? ' selected' : ''}>${esc(L.name)}</option>`).join('')}</select></label>` : '';
    this.renderDrawing();
  }

  pageSvg(i) {
    const L = this.x.levels[i];
    const pages = this.result.pages || [];
    const p = (L.level != null && pages.find((q) => q.level === L.level)) || pages[i] || pages[0];
    return p ? overlaySvg(p.svg, L) : '';
  }
  renderDrawing() {
    const svg = this.pageSvg(this.level);
    // <img> isola o SVG: os ids de <defs> (hachuras) não colidem com os do desenho principal
    if (this.url && typeof URL !== 'undefined') URL.revokeObjectURL(this.url);
    this.url = svg && typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : '';
    this.q('.el-draw').innerHTML = svg ? `<div class="el-svg"><img alt="Planta com os pontos elétricos" src="${this.url}"></div><p class="hint el-legend"><span class="el-k luz">⊗</span> ponto de luz no teto (carga de iluminação) · <span class="el-k int">●</span> S interruptor · <span class="el-k tug">▲</span> ponto de tomada (TUG; “2” = duas tomadas sobre a bancada)</p>` : '';
  }

  renderTable() {
    const x = this.x;
    let h = '<table class="orc-tab el-tab"><thead><tr><th>Ambiente</th><th>Critério</th><th class="num">Área (m²)</th><th class="num">Perím. (m)</th><th class="num">Luz (VA)</th><th class="num">TUG mín.</th><th class="num">TUG adot.</th><th class="num">TUG (VA)</th><th class="num">TUE (VA)</th><th>Observações</th></tr></thead><tbody>';
    for (const L of x.levels) {
      if (x.levels.length > 1) h += `<tr class="orc-etapa"><td colspan="10">${esc(L.name)}</td></tr>`;
      for (const r of [...L.rooms, ...L.balconies]) {
        const low = r.tug.n < r.tug.min;
        h += `<tr${low ? ' class="issue"' : ''}><td>${esc(r.label)}</td><td>${esc(CRITERIOS[r.crit].label)} <span class="hint">${esc(CRITERIOS[r.crit].ref)}</span></td>
          <td class="num">${fmt(r.area)}</td><td class="num">${r.perimeter == null ? '—' : fmt(r.perimeter)}</td><td class="num">${r.light ? r.light.va : '—'}</td>
          <td class="num">${r.tug.min}</td><td class="num"><input type="number" min="0" max="99" step="1" class="el-n" data-room="${esc(r.key)}" value="${r.tug.n}" aria-label="TUG adotadas em ${esc(r.label)}"></td>
          <td class="num">${r.tug.va}</td><td class="num">${r.tue.length ? r.tue.reduce((s, t) => s + t.va, 0) : ''}</td><td class="hint">${esc(r.notes.join('; '))}</td></tr>`;
      }
    }
    const t = x.totals;
    h += `<tr class="orc-etapa"><td colspan="4">Total (${t.luzPontos} pontos de luz, ${t.tugPontos} TUG)</td><td class="num">${t.luzVA}</td><td></td><td></td><td class="num">${t.tugVA}</td><td class="num">${t.tueVA}</td><td>${t.total} VA</td></tr>`;
    this.q('.el-table').innerHTML = h + '</tbody></table>';
  }

  renderTue() {
    const fs = this.fs();
    const rooms = this.x.levels.flatMap((L) => [...L.rooms, ...L.balconies].map((r) => ({ r, L })));
    const opt = (sel) => rooms.map(({ r, L }) => `<option value="${esc(r.key)}"${r.key === sel ? ' selected' : ''}>${esc(this.x.levels.length > 1 ? `${L.name} · ${r.label}` : r.label)}</option>`).join('');
    const sugg = [];
    for (const { r } of rooms) for (const c of r.fixtures || []) if (FIX_PT[c] && !fs.tue.some((t) => t.room === r.key && t.nome === FIX_PT[c])) sugg.push({ room: r.key, nome: FIX_PT[c], label: r.label });
    let h = '<table class="orc-tab"><thead><tr><th>Ambiente</th><th>Equipamento</th><th class="num">Potência (VA)</th><th class="num">Corrente (A)</th><th></th></tr></thead><tbody>';
    fs.tue.forEach((t, i) => {
      const calc = rooms.flatMap(({ r }) => r.tue).find((u) => u.room === t.room && u.nome === t.nome && u.va === t.va);
      const known = rooms.some(({ r }) => r.key === t.room);
      h += `<tr${known ? '' : ' class="off"'}><td><select class="el-tue-room" data-i="${i}">${known ? '' : `<option value="${esc(t.room)}" selected>${esc(t.room)} (não está na planta)</option>`}${opt(t.room)}</select></td>
        <td><input class="el-tue-nome" data-i="${i}" list="el-tue-names" value="${esc(t.nome)}" size="18"></td>
        <td class="num"><input class="el-tue-va" data-i="${i}" inputmode="decimal" size="7" value="${t.va || ''}"></td>
        <td class="num">${calc && calc.corrente != null ? fmt(calc.corrente, 1) : '—'}</td>
        <td><button class="small" data-act="tue-del" data-i="${i}" aria-label="Remover equipamento">✕</button></td></tr>`;
    });
    h += '</tbody></table>';
    h += `<div class="orc-actions"><button class="small" data-act="tue-add"${rooms.length ? '' : ' disabled'}>Adicionar equipamento</button>${sugg.slice(0, 6).map((s, k) => `<button class="small" data-act="tue-sugg" data-k="${k}" title="Aparelho desenhado na planta">+ ${esc(s.nome)} (${esc(s.label)})</button>`).join('')}</div>`;
    this.sugg = sugg;
    this.q('.el-tue').innerHTML = h;
  }

  onChange(e) {
    const t = e.target, fs = this.fs();
    if (t.classList.contains('el-v')) fs.tensao = t.value;
    else if (t.classList.contains('el-red')) fs.reducao = t.checked;
    else if (t.classList.contains('el-n')) {
      const v = Number(t.value);
      if (t.value === '') delete fs.tug[t.dataset.room];
      else if (Number.isInteger(v) && v >= 0 && v <= 99) fs.tug[t.dataset.room] = v;
      else { if (this.ctx.toast) this.ctx.toast('Número de pontos inválido.'); return; }
    } else if (t.classList.contains('el-level')) { this.level = Number(t.value) || 0; this.renderDrawing(); return; }
    else if (t.dataset.i != null && fs.tue[t.dataset.i]) {
      const row = fs.tue[t.dataset.i];
      if (t.classList.contains('el-tue-room')) row.room = t.value;
      else if (t.classList.contains('el-tue-nome')) row.nome = t.value.trim().slice(0, 80);
      else if (t.classList.contains('el-tue-va')) {
        const v = parseNum(t.value.trim());
        if (t.value.trim() !== '' && !(v != null && v >= 0)) { if (this.ctx.toast) this.ctx.toast('Potência inválida.'); return; }
        row.va = t.value.trim() === '' ? 0 : v;
      }
    } else return;
    this.save();
    this.recompute();
  }

  onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !this.el.contains(b)) return;
    const fs = this.fs(), act = b.dataset.act;
    if (act === 'tue-add') {
      const first = this.x && this.x.levels.flatMap((L) => [...L.rooms, ...L.balconies])[0];
      if (!first) return;
      fs.tue.push({ room: first.key, nome: '', va: 0 });
    } else if (act === 'tue-sugg') {
      const s = this.sugg && this.sugg[Number(b.dataset.k)];
      if (!s) return;
      fs.tue.push({ room: s.room, nome: s.nome, va: 0 });
    } else if (act === 'tue-del') fs.tue.splice(Number(b.dataset.i), 1);
    else if (act === 'csv' || act === 'xlsx') {
      if (!this.x) return;
      const T = loadTable(this.x);
      if (act === 'csv') this.ctx.download(`${this.ctx.baseName()}-previsao-de-cargas.csv`, '﻿' + toCsvBr(T), 'text/csv;charset=utf-8');
      else {
        const rows = T.map((r, i) => r.map((c) => (i === 0 || r[0] === 'Pavimento' ? { v: c, s: i === 0 ? 'bold' : 'head' } : c)));
        this.ctx.download(`${this.ctx.baseName()}-previsao-de-cargas.xlsx`, writeXlsx([{ name: 'Previsão de cargas', rows, cols: [14, 22, 34, 10, 12, 10, 14, 10, 10, 10, 20, 10, 60] }]), XLSX_TYPE);
      }
      return;
    } else if (act === 'svg') {
      if (!this.x) return;
      const L = this.x.levels[this.level];
      this.ctx.download(`${this.ctx.baseName()}-eletrico${this.x.levels.length > 1 ? `-${L.name}` : ''}.svg`, this.pageSvg(this.level), 'image/svg+xml');
      return;
    } else return;
    this.save();
    this.recompute();
  }
}

export const eletricoModule = {
  id: 'eletrico',
  title: 'Instalações elétricas (NBR 5410)',
  status: 'prévia',
  description: 'Pontos mínimos de luz, interruptores e tomadas por cômodo, previsão de cargas e divisão mínima de circuitos pela ABNT NBR 5410 (9.5), com a camada de pontos sobre a planta.',
  mount: (el, ctx) => new EletView(el, ctx),
};
