// Módulo "Quantitativos e orçamento" (aba Módulos): memória de cálculo a partir do modelo oficial,
// vínculo de cada serviço a uma composição da tabela de referência que o usuário carrega, BDI e
// exportação (CSV da memória; XLSX com Sintético, CPUs e Memória).
// Guarda no navegador: vínculos e composições usadas (localStorage); a tabela carregada (IndexedDB).
import { takeoff, PARAMS, ETAPAS, memoryRows, fmtN, normUnit, qtyIn } from './takeoff.js';
import { budget, budgetXlsx } from './orcamento.js';
import { readTables, colName, parseNum } from './xlsx.js';
import { RefBase, layoutAt, detectLayout, readPrices, readAnalytic, snapshot, FIELDS, missingFields, refKey, norm } from './referencias.js';
import { toCsvBr } from '../app/exports.js';

export const STATE_KEY = 'archland.orcamento.v1';
const IDB_NAME = 'archland';
const IDB_KEY = 'referencias';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (v) => (v == null ? '' : fmtN(v));

// ---------------------------------------------------------------- estado

/** Estado salvo: vínculos (globais: o mesmo serviço usa a mesma composição em qualquer planta) e, por arquivo, parâmetros, BDI e exclusões. */
export function emptyState() {
  return { v: 1, links: {}, refs: {}, files: {}, baseLabel: '', semComposicao: true, lastUf: '' };
}
export function loadState(storage) {
  try {
    const j = JSON.parse((storage && storage.getItem(STATE_KEY)) || 'null');
    if (j && j.v === 1) {
      const st = { ...emptyState(), ...j, refs: validRefs(j.refs) };
      st.links = Object.fromEntries(Object.entries(j.links && typeof j.links === 'object' ? j.links : {}).filter(([, rk]) => typeof rk === 'string' && st.refs[rk]));
      return st;
    }
  } catch { /* estado corrompido: recomeça */ }
  return emptyState();
}
/** Remove as composições guardadas que nenhum vínculo usa (nem como auxiliar). */
export function pruneRefs(st) {
  const keep = new Set();
  const visit = (k) => {
    if (!k || keep.has(k) || !st.refs[k]) return;
    keep.add(k);
    for (const it of st.refs[k].items || []) if (it.tipo === 'COMPOSICAO') visit(refKey(it.banco, it.code));
  };
  for (const k of Object.values(st.links)) visit(k);
  for (const k of Object.keys(st.refs)) if (!keep.has(k)) delete st.refs[k];
  return st;
}
export function saveState(storage, st) {
  if (!storage) return true;
  try {
    storage.setItem(STATE_KEY, JSON.stringify(pruneRefs(st)));
    return true;
  } catch {
    return false;
  }
}
/** Vínculos em JSON (para levar a outro navegador ou guardar com o projeto). */
export function linksJson(st) {
  pruneRefs(st);
  return JSON.stringify({ archland: 'vinculos', v: 1, links: st.links, refs: st.refs, baseLabel: st.baseLabel }, null, 1);
}
const isStr = (v) => typeof v === 'string';
const isNum = (v) => v == null || (typeof v === 'number' && Number.isFinite(v));
/** Só aceita fotografias com a forma que o módulo grava (arquivo editado ou truncado não quebra a tela). */
export function validRefs(refs) {
  const out = {};
  if (!refs || typeof refs !== 'object') return out;
  for (const [k, r] of Object.entries(refs)) {
    if (!r || typeof r !== 'object' || !isStr(r.code) || !isStr(r.banco) || !isStr(r.desc) || !isStr(r.unit) || !isNum(r.price)) continue;
    if (r.items != null && !Array.isArray(r.items)) continue;
    const items = (r.items || []).filter((i) => i && typeof i === 'object' && isStr(i.code) && isNum(i.coef) && isNum(i.price))
      .map((i) => ({ ...i, tipo: isStr(i.tipo) ? i.tipo : '', banco: isStr(i.banco) ? i.banco : r.banco, desc: isStr(i.desc) ? i.desc : '', unit: isStr(i.unit) ? i.unit : '' }));
    out[k] = { ...r, tipo: isStr(r.tipo) ? r.tipo : '', items };
  }
  return out;
}
/** Mescla vínculos importados; devolve quantos vieram. */
export function mergeLinks(st, text) {
  const j = JSON.parse(text);
  if (!j || j.archland !== 'vinculos' || typeof j.links !== 'object') throw new Error('arquivo de vínculos inválido');
  const refs = validRefs(j.refs);
  Object.assign(st.refs, refs);
  for (const [k, rk] of Object.entries(j.links)) if (typeof rk === 'string' && st.refs[rk]) st.links[k] = rk;
  if (!st.baseLabel && j.baseLabel) st.baseLabel = j.baseLabel;
  return Object.keys(j.links).filter((k) => st.links[k] === j.links[k]).length;
}

function idbOpen() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((res) => {
    try {
      const r = indexedDB.open(IDB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch { res(null); }
  });
}
async function idbDo(mode, fn) {
  const db = await idbOpen();
  if (!db) return null;
  return new Promise((res) => {
    try {
      const tx = db.transaction('kv', mode);
      const q = fn(tx.objectStore('kv'));
      tx.oncomplete = () => res(q && 'result' in q ? q.result : true);
      tx.onerror = () => res(null);
      tx.onabort = () => res(null);
    } catch { res(null); }
  });
}

// ---------------------------------------------------------------- interface

const PARAM_PLACEHOLDER = { alturaCeramica: 'parede inteira', descontoMin: 'todos' };

class OrcView {
  constructor(el, ctx) {
    this.el = el;
    this.ctx = ctx;
    this.storage = ctx.persist === false ? null : ctx.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.st = loadState(this.storage);
    this.base = new RefBase();
    this.result = null;
    this.t = null;
    this.b = null;
    this.open = new Set();
    this.paramsFile = null;
    el.innerHTML = `<div class="orc">
      <details class="orc-params"><summary>Parâmetros da medição <span class="orc-missing"></span></summary><div class="orc-params-body"></div></details>
      <div class="orc-ref">
        <button class="small" data-act="load" title="XLSX, CSV ou o ZIP baixado da CAIXA">Carregar tabela de referência…</button>
        <input type="file" class="orc-file" accept=".xlsx,.csv,.txt,.zip" hidden>
        <span class="orc-base hint"></span>
      </div>
      <div class="orc-ref">
        <label>Referência <input class="orc-label" placeholder="ex.: SINAPI GO 10/2025 não desonerado" size="34"></label>
        <label>BDI <input class="orc-bdi" inputmode="decimal" size="6" placeholder="%"> %</label>
        <label class="toggle"><input type="checkbox" class="orc-sem"> incluir serviços sem composição</label>
      </div>
      <div class="orc-actions">
        <button class="small" data-act="csv">Memória de cálculo (CSV)</button>
        <button class="small primary" data-act="xlsx">Orçamento (XLSX)</button>
        <button class="small" data-act="links-export" title="Vínculos serviço → composição, com as composições usadas">Exportar vínculos</button>
        <button class="small" data-act="links-import">Importar vínculos</button>
        <input type="file" class="orc-links-file" accept=".json,application/json" hidden>
        <button class="small" data-act="refresh" title="Atualiza custos e CPUs das composições vinculadas pela tabela carregada">Atualizar preços</button>
      </div>
      <div class="orc-msg"></div>
      <div class="table-wrap orc-table"></div>
      <div class="orc-notes hint"></div>
    </div>`;
    this.q = (s) => el.querySelector(s);
    this.q('.orc-label').value = this.st.baseLabel || '';
    this.q('.orc-sem').checked = this.st.semComposicao !== false;
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('change', (e) => this.onChange(e));
    el.addEventListener('input', (e) => this.onInput(e));
    this.linkDlg = this.makeLinkDialog();
    this.impDlg = this.makeImportDialog();
    idbDo('readonly', (s) => s.get(IDB_KEY)).then((j) => {
      if (j) { this.base = RefBase.fromJSON(j); this.renderBase(); }
    });
    this.renderBase();
  }

  fileName() { return (this.ctx.fileName && this.ctx.fileName()) || 'planta'; }
  fileState() {
    const f = this.fileName();
    if (!this.st.files[f]) this.st.files[f] = { params: {}, exclude: {}, bdi: '' };
    return this.st.files[f];
  }
  save() {
    if (!saveState(this.storage, this.st)) this.toast('Sem espaço no navegador para guardar o orçamento: exporte os vínculos (JSON).');
  }
  toast(msg) { if (this.ctx.toast) this.ctx.toast(msg); }

  update(result) {
    this.result = result;
    this.recompute();
  }

  recompute() {
    const r = this.result;
    const fs = this.fileState();
    if (this.paramsFile !== this.fileName()) this.renderParams();
    this.q('.orc-bdi').value = document.activeElement === this.q('.orc-bdi') ? this.q('.orc-bdi').value : fs.bdi ?? '';
    if (!r || !r.ok || !r.model) {
      this.t = this.b = null;
      this.q('.orc-msg').innerHTML = '<p class="muted">Compile a planta sem erros para levantar os quantitativos.</p>';
      this.q('.orc-table').innerHTML = '';
      this.q('.orc-notes').innerHTML = '';
      return;
    }
    this.t = takeoff(r, fs.params);
    this.b = budget(this.t, { bdi: fs.bdi === '' ? null : Number(String(fs.bdi).replace(',', '.')), links: this.st.links, refs: this.st.refs, exclude: fs.exclude }, { semComposicao: true });
    this.renderMissing();
    this.renderTable();
  }

  renderParams() {
    this.paramsFile = this.fileName();
    const fs = this.fileState();
    this.q('.orc-params-body').innerHTML = PARAMS.map((p) => {
      const v = fs.params[p.id] ?? '';
      if (p.options) return `<label>${esc(p.label)} <select data-param="${p.id}">${p.options.map(([k, t]) => `<option value="${k}"${(v || 'auto') === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
      return `<label title="${esc(p.hint || '')}">${esc(p.label)} <input data-param="${p.id}" inputmode="decimal" size="7" value="${esc(v)}" placeholder="${esc(PARAM_PLACEHOLDER[p.id] || 'da planta')}"></label>`;
    }).join('');
  }

  renderMissing() {
    const miss = this.t.missing;
    const labels = PARAMS.filter((p) => miss.includes(p.id)).map((p) => p.label.replace(/ \(.*\)$/, '').toLowerCase());
    this.q('.orc-missing').innerHTML = miss.length ? `<span class="orc-warn">a planta não declara: ${esc(labels.join(', '))} — informe aqui ou no código (<code>height</code>, <code>head</code>, <code>sill</code>)</span>` : `<span class="hint">${this.t.reforma ? 'reforma: só paredes new entram como alvenaria' : 'alturas lidas da planta'}</span>`;
    const det = this.q('.orc-params');
    if (miss.length && !det.dataset.touched) det.open = true;
    for (const inp of this.el.querySelectorAll('[data-param]')) inp.classList.toggle('need', miss.includes(inp.dataset.param) && !inp.value);
  }

  renderBase() {
    const b = this.base;
    const nA = b.analytic.size;
    const src = b.sources.map((s) => `${s.sheet || s.file} (${s.count})`).join(', ');
    this.q('.orc-base').innerHTML = b.size
      ? `Tabela carregada: ${b.size.toLocaleString('pt-BR')} itens${nA ? ` · analítico de ${nA.toLocaleString('pt-BR')} composições` : ' · sem analítico (CPUs sem insumos)'} <button class="link" data-act="clear-base" title="${esc(src)}">limpar</button>`
      : 'Nenhuma tabela carregada. Os vínculos já feitos continuam valendo (com os preços de quando foram escolhidos).';
  }

  renderTable() {
    const t = this.t, b = this.b;
    const fs = this.fileState();
    const items = new Map();
    for (const e of b.etapas) for (const it of e.itens) items.set(it.line.key, it);
    const sub = new Map(b.etapas.map((e) => [e.id, e.itens.reduce((a, it) => a + (it.total || 0), 0)]));
    let h = '<table class="data orc-tab"><thead><tr><th title="Incluir no orçamento"></th><th>Item</th><th>Serviço</th><th class="num">Quant.</th><th>Und</th><th>Composição</th><th class="num">Unit.</th><th class="num">c/ BDI</th><th class="num">Total</th></tr></thead><tbody>';
    for (const [id, nome] of ETAPAS) {
      const lines = t.lines.filter((l) => l.etapa === id);
      if (!lines.length) continue;
      h += `<tr class="orc-etapa"><td></td><td colspan="7">${esc(nome)}</td><td class="num">${sub.get(id) ? money(sub.get(id)) : ''}</td></tr>`;
      for (const l of lines) {
        const it = items.get(l.key);
        const off = !!fs.exclude[l.key];
        const ref = it ? it.ref : this.st.refs[this.st.links[l.key]] || null;
        const alt = Object.entries(l.alt || {}).filter(([, v]) => v != null).map(([u, v]) => `${fmtN(v)} ${u}`).join(' · ');
        const qty = it && it.ref && it.qty != null ? it.qty : l.qty;
        const unit = it ? it.unit : l.unit;
        h += `<tr data-key="${esc(l.key)}" class="${off ? 'off' : ''}${it && it.issue && it.ref ? ' issue' : ''}">
          <td><input type="checkbox" data-act="incl"${off ? '' : ' checked'} aria-label="Incluir ${esc(l.desc)}"></td>
          <td>${it ? esc(it.item) : ''}</td>
          <td><button class="link" data-act="memo" aria-expanded="${this.open.has(l.key)}">${esc(l.desc)}</button>${l.pending.length ? ` <span class="orc-warn">pendente: ${esc(l.pending.join(', '))}</span>` : ''}${alt ? ` <span class="hint">(${esc(alt)})</span>` : ''}</td>
          <td class="num">${qty == null ? '—' : fmtN(qty)}</td><td>${esc(unit)}</td>
          <td>${ref ? `<button class="small orc-ref-btn" data-act="link" title="${esc(ref.desc)}"><b>${esc(ref.banco)} ${esc(ref.code)}</b> ${esc(ref.desc.slice(0, 60))}${ref.desc.length > 60 ? '…' : ''}</button>` : `<button class="small" data-act="link">Vincular…</button>`}${it && it.issue && it.ref ? `<div class="orc-warn">${esc(it.issue)}</div>` : ''}</td>
          <td class="num">${it && it.vu != null ? money(it.vu) : ''}</td><td class="num">${it ? money(it.vuBdi) : ''}</td><td class="num">${it ? money(it.total) : ''}</td></tr>`;
        if (this.open.has(l.key)) {
          h += `<tr class="orc-memo"><td></td><td colspan="8"><table class="memo">${l.memo.map((x) => `<tr><td>${esc(x.onde)}</td><td>${esc(x.conta)}</td><td class="num">${x.valor == null ? '—' : fmtN(x.valor)}</td></tr>`).join('')}<tr class="total"><td colspan="2">Total</td><td class="num">${l.qty == null ? '—' : fmtN(l.qty)} ${esc(l.unit)}</td></tr></table></td></tr>`;
        }
      }
    }
    h += `</tbody><tfoot><tr class="total"><td></td><td colspan="7">Total sem BDI ${money(b.totalSemBdi)} · com BDI${b.bdi == null ? ' (informe o BDI)' : ` de ${fmtN(b.bdi)}%`}</td><td class="num">${money(b.total)}</td></tr></tfoot></table>`;
    this.q('.orc-table').innerHTML = h;
    const linked = b.etapas.reduce((a, e) => a + e.itens.filter((it) => it.ref).length, 0);
    const n = b.etapas.reduce((a, e) => a + e.itens.length, 0);
    this.q('.orc-msg').innerHTML = `<p class="hint">${t.lines.length} serviços medidos${t.reforma ? ' (reforma)' : ''}; ${linked} de ${n} incluídos com composição. Clique no serviço para ver a memória de cálculo. Quantidades do modelo oficial; confira os critérios de medição de cada composição escolhida.</p>`;
    const notes = [...t.warnings.map((w) => `⚠ ${esc(w)}`)];
    for (const bInfo of t.info) notes.push(`<b>${esc(bInfo.titulo)}:</b> ${bInfo.memo.map((x) => `${esc(x.onde)} — ${esc(x.conta)}`).join('; ')}`);
    this.q('.orc-notes').innerHTML = notes.map((x) => `<p>${x}</p>`).join('');
  }

  // ------------------------------------------------------------ eventos
  onClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn || !this.el.contains(btn)) return;
    const act = btn.dataset.act;
    const key = btn.closest('tr[data-key]')?.dataset.key;
    if (act === 'memo' && key) {
      if (this.open.has(key)) this.open.delete(key); else this.open.add(key);
      this.renderTable();
    } else if (act === 'link' && key) this.openLink(key);
    else if (act === 'load') this.q('.orc-file').click();
    else if (act === 'clear-base') {
      if (!confirm('Apagar a tabela de referência guardada neste navegador? Os vínculos continuam.')) return;
      this.base = new RefBase();
      idbDo('readwrite', (s) => s.delete(IDB_KEY));
      this.renderBase();
    } else if (act === 'csv') this.exportCsv();
    else if (act === 'xlsx') this.exportXlsx();
    else if (act === 'links-export') this.ctx.download('archland-vinculos.json', linksJson(this.st), 'application/json');
    else if (act === 'links-import') this.q('.orc-links-file').click();
    else if (act === 'refresh') this.refreshPrices();
  }
  onChange(e) {
    const el = e.target;
    const fs = this.fileState();
    if (el.matches('[data-act="incl"]')) {
      const key = el.closest('tr[data-key]').dataset.key;
      if (el.checked) delete fs.exclude[key]; else fs.exclude[key] = true;
      this.save();
      this.recompute();
    } else if (el.matches('select[data-param]')) {
      fs.params[el.dataset.param] = el.value;
      this.save();
      this.recompute();
    } else if (el.matches('.orc-sem')) {
      this.st.semComposicao = el.checked;
      this.save();
    } else if (el.matches('.orc-file') && el.files[0]) {
      const f = el.files[0];
      el.value = '';
      this.openImport(f);
    } else if (el.matches('.orc-links-file') && el.files[0]) {
      const f = el.files[0];
      el.value = '';
      f.text().then((txt) => {
        const n = mergeLinks(this.st, txt);
        this.save();
        this.recompute();
        this.toast(`${n} vínculos importados.`);
      }).catch((err) => this.toast(`Não foi possível importar: ${err.message}`));
    } else if (el.closest('.orc-params')) this.q('.orc-params').dataset.touched = '1';
  }
  onInput(e) {
    const el = e.target;
    const fs = this.fileState();
    if (el.matches('input[data-param]')) {
      fs.params[el.dataset.param] = el.value.trim().replace(',', '.');
      this.q('.orc-params').dataset.touched = '1';
      this.save();
      clearTimeout(this._t);
      this._t = setTimeout(() => this.recompute(), 250);
    } else if (el.matches('.orc-bdi')) {
      fs.bdi = el.value.trim().replace(',', '.');
      this.save();
      clearTimeout(this._t);
      this._t = setTimeout(() => this.recompute(), 250);
    } else if (el.matches('.orc-label')) {
      this.st.baseLabel = el.value;
      this.save();
    }
  }

  // ------------------------------------------------------------ exportações
  exportCsv() {
    if (!this.t) return this.toast('Compile a planta sem erros para gerar a memória.');
    this.ctx.download(`${this.ctx.baseName()}-memoria-de-calculo.csv`, '﻿' + toCsvBr(memoryRows(this.t)), 'text/csv;charset=utf-8');
  }
  exportXlsx() {
    if (!this.t) return this.toast('Compile a planta sem erros para gerar o orçamento.');
    const fs = this.fileState();
    const b = budget(this.t, { bdi: fs.bdi === '' ? null : Number(fs.bdi), links: this.st.links, refs: this.st.refs, exclude: fs.exclude }, { semComposicao: this.st.semComposicao !== false });
    if (b.bdi == null && b.etapas.some((e) => e.itens.some((it) => it.ref))) return this.toast('Informe o BDI (%) antes de exportar o orçamento (0 se não houver).');
    const x = budgetXlsx(this.t, b, this.st.refs, { title: (this.result && this.result.title) || '', base: this.st.baseLabel, date: new Date().toLocaleDateString('pt-BR') });
    this.ctx.download(`${this.ctx.baseName()}-orcamento.xlsx`, x, XLSX_TYPE);
    if (b.problems.length) this.toast(`Exportado, com ${b.problems.length} serviço(s) pendente(s): veja os avisos na tabela.`);
  }
  refreshPrices() {
    if (!this.base.size) return this.toast('Carregue uma tabela de referência para atualizar os preços.');
    let n = 0, miss = 0;
    const fresh = {};
    for (const [line, k] of Object.entries(this.st.links)) {
      const ref = this.st.refs[k];
      if (!ref || ref.manual) continue;
      if (this.base.get(ref.banco, ref.code)) { this.st.links[line] = snapshot(this.base, ref.banco, ref.code, fresh); n++; } else miss++;
    }
    for (const [k, v] of Object.entries(fresh)) this.st.refs[k] = v;
    this.save();
    this.recompute();
    this.toast(`${n} vínculo(s) atualizados pela tabela carregada${miss ? `; ${miss} não encontrados nela (mantidos)` : ''}.`);
  }

  // ------------------------------------------------------------ vínculo
  makeLinkDialog() {
    const d = document.createElement('dialog');
    d.className = 'assist-dialog orc-dialog';
    d.innerHTML = `<div class="dlg-head"><h3 class="ol-title">Composição</h3><form method="dialog"><button aria-label="Fechar">✕</button></form></div>
      <p class="hint ol-info"></p>
      <input type="search" class="ol-q" placeholder="Código ou palavras da descrição (ex.: alvenaria bloco ceramico 9)" aria-label="Buscar composição">
      <div class="ol-results" role="listbox" aria-label="Resultados"></div>
      <details class="ol-manual"><summary>Informar manualmente (cotação, outro banco)</summary>
        <div class="ol-grid"><label>Banco <input class="om-banco" value="Próprio" size="10"></label><label>Código <input class="om-code" size="10"></label><label>Unidade <input class="om-unit" size="5"></label><label>Preço unitário (R$) <input class="om-price" inputmode="decimal" size="10"></label></div>
        <label class="ol-wide">Descrição <input class="om-desc"></label>
        <div class="assist-dialog-actions"><button class="primary om-ok">Usar esta composição</button></div>
      </details>
      <div class="assist-dialog-actions"><button class="ol-unlink">Remover vínculo</button><span class="spacer"></span><form method="dialog"><button>Fechar</button></form></div>`;
    document.body.appendChild(d);
    const q = (s) => d.querySelector(s);
    q('.ol-q').addEventListener('input', () => this.searchLink());
    q('.ol-results').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ref]');
      if (!b) return;
      const [banco, ...rest] = b.dataset.ref.split(':');
      // fotografia nova (preço e CPU da tabela carregada agora), auxiliares incluídas
      const fresh = {};
      const k = snapshot(this.base, banco, rest.join(':'), fresh);
      Object.assign(this.st.refs, fresh);
      this.setLink(this.linkKey, k);
      d.close();
    });
    q('.om-ok').addEventListener('click', () => {
      const banco = q('.om-banco').value.trim() || 'Próprio';
      const code = q('.om-code').value.trim();
      const price = parseNum(q('.om-price').value.trim());
      const desc = q('.om-desc').value.trim();
      const unit = q('.om-unit').value.trim();
      if (!code || !desc || !unit || price == null || price < 0) { this.toast('Preencha banco, código, descrição, unidade e preço.'); return; }
      const k = refKey(banco, code);
      this.st.refs[k] = { code, banco, desc, unit, price, tipo: '', items: [], manual: true };
      this.setLink(this.linkKey, k);
      d.close();
    });
    q('.ol-unlink').addEventListener('click', () => {
      delete this.st.links[this.linkKey];
      this.save();
      this.recompute();
      d.close();
    });
    return d;
  }
  setLink(lineKey, k) {
    this.st.links[lineKey] = k;
    this.save();
    this.recompute();
  }
  openLink(key) {
    const line = this.t && this.t.lines.find((l) => l.key === key);
    if (!line) return;
    this.linkKey = key;
    const d = this.linkDlg;
    const q = (s) => d.querySelector(s);
    const cur = this.st.refs[this.st.links[key]];
    q('.ol-title').textContent = line.desc;
    const units = [line.unit, ...Object.keys(line.alt || {})].join(', ');
    q('.ol-info').innerHTML = `Quantidade: ${line.qty == null ? 'pendente' : `${fmtN(line.qty)} ${esc(line.unit)}`}${Object.keys(line.alt || {}).length ? ` (também em ${esc(Object.keys(line.alt).join(', '))})` : ''}. Unidades aceitas: ${esc(units)}.${cur ? `<br>Atual: <b>${esc(cur.banco)} ${esc(cur.code)}</b> — ${esc(cur.desc)} (${esc(cur.unit)}) R$ ${money(cur.price)}` : ''}`;
    q('.ol-unlink').hidden = !cur;
    q('.ol-q').value = '';
    q('.om-unit').value = line.unit;
    this.searchLink();
    d.showModal();
    q('.ol-q').focus();
  }
  searchLink() {
    const d = this.linkDlg;
    const box = d.querySelector('.ol-results');
    const query = d.querySelector('.ol-q').value;
    if (!this.base.size) { box.innerHTML = '<p class="hint">Carregue uma tabela de referência (botão “Carregar tabela de referência…”) para buscar composições, ou informe manualmente abaixo.</p>'; return; }
    if (!query.trim()) { box.innerHTML = '<p class="hint">Digite o código ou palavras da descrição.</p>'; return; }
    const line = this.t.lines.find((l) => l.key === this.linkKey);
    const res = this.base.search(query, 60);
    box.innerHTML = res.length ? res.map((r) => {
      const ok = line && qtyIn(line, normUnit(r.unit)) !== undefined;
      const hasA = this.base.analytic.has(refKey(r.banco, r.code));
      return `<button class="ol-item${ok ? '' : ' bad-unit'}" data-ref="${esc(refKey(r.banco, r.code))}" role="option"><span class="ol-code">${esc(r.banco)} ${esc(r.code)}</span> <span class="ol-desc">${esc(r.desc)}</span> <span class="ol-unit">${esc(r.unit)}${ok ? '' : ' ⚠'}</span> <span class="ol-price">${r.price == null ? 's/ preço' : `R$ ${money(r.price)}`}</span>${hasA ? ' <span class="pill">CPU</span>' : ''}</button>`;
    }).join('') : '<p class="hint">Nada encontrado.</p>';
  }

  // ------------------------------------------------------------ importação
  makeImportDialog() {
    const d = document.createElement('dialog');
    d.className = 'assist-dialog orc-dialog orc-import';
    d.innerHTML = `<div class="dlg-head"><h3>Importar tabela de referência <span class="hint oi-file"></span></h3><form method="dialog"><button aria-label="Fechar">✕</button></form></div>
      <p class="hint">Marque as abas e confira as colunas sugeridas. Tabelas de preços (composições e insumos) dão a busca e os custos; o analítico (composição → itens com coeficiente) dá as CPUs. Tudo fica só neste navegador.</p>
      <div class="oi-row"><label>Banco <input class="oi-banco" value="SINAPI" size="10"></label> <label>Referência <input class="oi-label" size="40" placeholder="ex.: SINAPI GO 10/2025 não desonerado"></label></div>
      <div class="oi-sheets"></div>
      <div class="assist-dialog-actions"><span class="oi-status hint"></span><span class="spacer"></span><form method="dialog"><button>Cancelar</button></form><button class="primary oi-go">Importar</button></div>`;
    document.body.appendChild(d);
    d.querySelector('.oi-sheets').addEventListener('change', (e) => {
      const fsEl = e.target.closest('fieldset[data-i]');
      if (!fsEl) return;
      const s = this.imp.sheets[+fsEl.dataset.i];
      if (e.target.matches('.oi-kind')) { s.layout = layoutAt(s.preview, s.layout.headerRow, e.target.value); this.renderSheet(fsEl, s); }
      else if (e.target.matches('.oi-head')) { s.layout = layoutAt(s.preview, Math.max(0, (+e.target.value || 1) - 1), s.layout.kind); this.renderSheet(fsEl, s); }
      else if (e.target.matches('select[data-field]')) { s.layout.map[e.target.dataset.field] = +e.target.value; this.renderSheet(fsEl, s); }
      else if (e.target.matches('.oi-use')) s.use = e.target.checked;
    });
    d.querySelector('.oi-go').addEventListener('click', () => this.runImport());
    return d;
  }
  async openImport(file) {
    const d = this.impDlg;
    d.querySelector('.oi-file').textContent = file.name;
    d.querySelector('.oi-label').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    d.querySelector('.oi-status').textContent = 'Lendo…';
    d.querySelector('.oi-sheets').innerHTML = '';
    d.showModal();
    try {
      const tables = await readTables(file.name, new Uint8Array(await file.arrayBuffer()));
      const sheets = [];
      for (const tb of tables) {
        const preview = await tb.rows(80);
        const layout = detectLayout(preview);
        sheets.push({ tb, preview, layout: layout || layoutAt(preview, 0), detected: !!layout, use: !!layout && !tb.hidden });
      }
      this.imp = { file, sheets };
      const box = d.querySelector('.oi-sheets');
      box.innerHTML = sheets.map((_, i) => `<fieldset class="oi-sheet" data-i="${i}"></fieldset>`).join('');
      sheets.forEach((s, i) => this.renderSheet(box.children[i], s));
      d.querySelector('.oi-status').textContent = sheets.some((s) => s.detected) ? '' : 'Nenhuma aba com cabeçalho reconhecido: escolha a linha do cabeçalho e as colunas.';
    } catch (err) {
      d.querySelector('.oi-status').textContent = `Não foi possível ler o arquivo: ${err.message}`;
    }
  }
  renderSheet(el, s) {
    const L = s.layout;
    const cols = L.headers.map((h, i) => `<option value="${i}">${colName(i)}${h ? ` — ${esc(h.slice(0, 40))}` : ''}</option>`).join('');
    // UF lembrada: escolhe a coluna de preço dessa UF
    if (L.kind === 'precos' && L.map.price < 0 && L.ufCols.length && this.st.lastUf) {
      const c = L.ufCols.find((u) => u.uf === this.st.lastUf);
      if (c) L.map.price = c.col;
    }
    const fields = FIELDS[L.kind].map(([id, label, req]) => `<label>${esc(label)}${req ? ' *' : ''} <select data-field="${id}"><option value="-1">—</option>${cols}</select></label>`).join('');
    const miss = missingFields(L.kind, L.map);
    const ids = FIELDS[L.kind].map(([id]) => id);
    const sample = s.preview.slice(L.dataStart, L.dataStart + 3);
    el.innerHTML = `<legend><label><input type="checkbox" class="oi-use"${s.use ? ' checked' : ''}> ${esc(s.tb.file !== s.tb.name ? `${s.tb.file} › ` : '')}${esc(s.tb.name)}</label>${s.tb.hidden ? ' <span class="hint">(aba oculta)</span>' : ''}</legend>
      <div class="oi-row"><label>Tipo <select class="oi-kind"><option value="precos"${L.kind === 'precos' ? ' selected' : ''}>Preços (composições ou insumos)</option><option value="analitico"${L.kind === 'analitico' ? ' selected' : ''}>Analítico (composição → itens)</option></select></label>
      <label>Cabeçalho na linha <input type="number" class="oi-head" min="1" max="80" value="${L.headerRow + 1}" size="3"></label>
      ${L.ufCols.length ? `<span class="hint">Preços por UF (${esc(L.ufCols.map((u) => u.uf).join(', '))}): escolha a coluna da UF em “Preço”.</span>` : ''}</div>
      <div class="oi-fields">${fields}</div>
      ${miss.length ? `<p class="orc-warn">Falta escolher: ${esc(miss.join(', '))}</p>` : ''}
      <div class="table-wrap"><table class="data oi-prev"><thead><tr>${ids.map((id) => `<th>${esc(FIELDS[L.kind].find((f) => f[0] === id)[1])}</th>`).join('')}</tr></thead><tbody>${sample.map((row) => `<tr>${ids.map((id) => `<td>${L.map[id] >= 0 ? esc(String(row[L.map[id]] ?? '').slice(0, 60)) : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    for (const sel of el.querySelectorAll('select[data-field]')) sel.value = String(L.map[sel.dataset.field] ?? -1);
  }
  async runImport() {
    const d = this.impDlg;
    const status = d.querySelector('.oi-status');
    const banco = d.querySelector('.oi-banco').value.trim() || 'SINAPI';
    const label = d.querySelector('.oi-label').value.trim();
    const use = (this.imp ? this.imp.sheets : []).filter((s) => s.use);
    if (!use.length) { status.textContent = 'Marque ao menos uma aba.'; return; }
    for (const s of use) {
      const miss = missingFields(s.layout.kind, s.layout.map);
      if (miss.length) { status.textContent = `Aba ${s.tb.name}: falta escolher ${miss.join(', ')}.`; return; }
    }
    const base = this.base;
    try {
      for (const s of use) {
        status.textContent = `Lendo ${s.tb.name}…`;
        await new Promise((r) => setTimeout(r, 20));
        const rows = await s.tb.rows();
        const src = { file: s.tb.file, sheet: s.tb.name, kind: s.layout.kind, label };
        if (s.layout.kind === 'analitico') base.addAnalytic(readAnalytic(rows, s.layout), banco, src);
        else {
          const nm = norm(`${s.tb.file} ${s.tb.name}`);
          const tipo = /insumo/.test(nm) ? 'INSUMO' : /compos/.test(nm) ? 'COMPOSICAO' : '';
          base.addPrices(readPrices(rows, s.layout, { banco, tipo }), src);
          const uf = s.layout.ufCols.find((u) => u.col === s.layout.map.price);
          if (uf) this.st.lastUf = uf.uf;
        }
      }
      if (label) { this.st.baseLabel = label; this.q('.orc-label').value = label; }
      this.save();
      status.textContent = 'Guardando no navegador…';
      const ok = await idbDo('readwrite', (st) => st.put(base.toJSON(), IDB_KEY));
      this.renderBase();
      this.recompute();
      d.close();
      this.toast(`Tabela importada: ${base.size.toLocaleString('pt-BR')} itens${base.analytic.size ? `, analítico de ${base.analytic.size.toLocaleString('pt-BR')} composições` : ''}${ok ? '' : ' (não foi possível guardá-la no navegador: vale só nesta sessão)'}.`);
    } catch (err) {
      status.textContent = `Falha ao importar: ${err.message}`;
    }
  }
}

export const quantitativosModule = {
  id: 'quantitativos',
  title: 'Quantitativos e orçamento',
  status: 'prévia',
  description: 'Memória de cálculo a partir do modelo oficial (paredes por espessura e material, vãos descontados, revestimentos, pisos, rodapés, tetos, pintura e esquadrias) e orçamento com as composições que você escolhe na tabela de referência carregada (SINAPI ou outra), BDI e exportação para planilha (Sintético, CPUs e Memória).',
  mount: (el, ctx) => new OrcView(el, ctx),
};

