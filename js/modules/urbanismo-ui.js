// Aba Módulos → Parâmetros urbanísticos: perfis (um por município/zona, preenchidos pelo usuário
// a partir da lei), quadro de índices da planta aberta, desenho da implantação com os recuos e
// exportação do quadro de áreas (CSV/XLSX). Cálculo em urbanismo.js.

import { siteMetrics, checkProfile, areaTable, emptyProfile, LIMITS, OUTDOOR_KINDS, ROOM_USES, STATUS_LABEL, DIR_LABEL, fmt2 } from './urbanismo.js';
import { writeXlsx } from './xlsx.js';
import { toCsvBr } from '../app/exports.js';

export const URB_KEY = 'archland.urbanismo.v1';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const isStr = (v) => typeof v === 'string';
const KINDS = new Set(OUTDOOR_KINDS.map(([k]) => k));
const USES = new Set(ROOM_USES.map(([k]) => k));

/** Perfil lido de JSON (importado ou guardado): só os campos conhecidos, com os tipos certos. */
export function cleanProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const base = emptyProfile(isStr(p.name) && p.name.trim() ? p.name.trim().slice(0, 120) : 'Perfil');
  if (isStr(p.id) && /^[\w-]{1,40}$/.test(p.id)) base.id = p.id;
  for (const k of ['municipio', 'zona', 'lei', 'notas']) if (isStr(p[k])) base[k] = p[k].slice(0, 4000);
  const L = p.limits && typeof p.limits === 'object' ? p.limits : {};
  for (const l of LIMITS) {
    const v = L[l.id];
    if (!v || typeof v !== 'object') continue;
    const n = (x) => (isStr(x) || typeof x === 'number' ? String(x).slice(0, 20) : '');
    base.limits[l.id] = { v: n(v.v), ref: isStr(v.ref) ? v.ref.slice(0, 400) : '', ...(l.h ? { div: n(v.div) } : {}) };
  }
  if (Array.isArray(p.permeaveis)) base.permeaveis = p.permeaveis.filter((k) => KINDS.has(k));
  if (Array.isArray(p.naoComputaveis)) base.naoComputaveis = p.naoComputaveis.filter((k) => USES.has(k));
  for (const k of ['livrePermeavel', 'varandaNaProjecao', 'beiralNaProjecao', 'varandaComputavel']) if (typeof p[k] === 'boolean') base[k] = p[k];
  return base;
}

export function loadUrb(storage) {
  const st = { v: 1, profiles: [], files: {} };
  try {
    const j = JSON.parse((storage && storage.getItem(URB_KEY)) || 'null');
    if (j && j.v === 1) {
      st.profiles = (Array.isArray(j.profiles) ? j.profiles : []).map(cleanProfile).filter(Boolean);
      if (j.files && typeof j.files === 'object') for (const [f, s] of Object.entries(j.files)) if (s && typeof s === 'object') st.files[f] = cleanFileState(s);
    }
  } catch { /* corrompido: recomeça */ }
  return st;
}
function cleanFileState(s) {
  return {
    profile: isStr(s.profile) ? s.profile : '',
    streets: Array.isArray(s.streets) ? s.streets.filter((d) => ['N', 'S', 'E', 'W'].includes(d)) : [],
    levelsOff: s.levelsOff && typeof s.levelsOff === 'object' ? Object.fromEntries(Object.entries(s.levelsOff).filter(([, v]) => v === true)) : {},
    alturaManual: isStr(s.alturaManual) || typeof s.alturaManual === 'number' ? String(s.alturaManual).slice(0, 12) : '',
  };
}
export function saveUrb(storage, st) {
  if (!storage) return true;
  try { storage.setItem(URB_KEY, JSON.stringify(st)); return true; } catch { return false; }
}
/** Perfis importados (arquivo exportado por esta tela): devolve os perfis válidos. */
export function parseProfiles(text) {
  const j = JSON.parse(text);
  const list = j && j.archland === 'perfis-urbanisticos' && Array.isArray(j.profiles) ? j.profiles : null;
  if (!list) throw new Error('arquivo de perfis inválido');
  return list.map(cleanProfile).filter(Boolean);
}
export function profilesJson(profiles) {
  return JSON.stringify({ archland: 'perfis-urbanisticos', v: 1, profiles }, null, 1);
}
const num = (v) => (v === '' || v == null || !Number.isFinite(+String(v).replace(',', '.')) ? null : +String(v).replace(',', '.'));

// ---------------------------------------------------------------- desenho da implantação

export function siteSvg(x) {
  if (!x || x.empty) return '';
  const G = x.grid;
  const W = G.nx * G.h, H = G.ny * G.h;
  const sw = Math.max(W, H) / 400;
  const pts = (P) => P.map((p) => `${(p.x).toFixed(0)},${(p.y).toFixed(0)}`).join(' ');
  const pad = sw * 24; // espaço para o rótulo da rua
  let s = `<svg class="urb-svg" viewBox="${(G.x0 - pad).toFixed(0)} ${(G.y0 - pad).toFixed(0)} ${(W + 2 * pad).toFixed(0)} ${(H + 2 * pad).toFixed(0)}" role="img" aria-label="Implantação com recuos">`;
  const ground = x.levels.filter((L) => L.elevation == null || L.elevation === 0);
  for (const L of ground.length ? ground : x.levels.slice(0, 1)) for (const o of L.outdoor) if (o.pts && o.kind !== 'balcony') s += `<polygon points="${pts(o.pts)}" class="urb-o ${x.permSet && x.permSet.has(o.kind) ? 'perm' : ''}"/>`;
  for (const L of x.levels) {
    for (const r of L.rooms) s += `<polygon points="${pts(r.floor_polygon)}" class="urb-b"/>`;
    for (const P of L.wallPolys) s += `<polygon points="${pts(P)}" class="urb-b"/>`;
    for (const b of L.balconies) s += `<polygon points="${pts(b.pts)}" class="urb-b balc"/>`;
    for (const r of L.roofs) s += `<polygon points="${pts(r.pts)}" class="urb-roof" stroke-width="${sw}" stroke-dasharray="${sw * 4} ${sw * 3}"/>`;
  }
  if (x.lot) {
    s += `<polygon points="${pts(x.lot.pts)}" class="urb-lot" stroke-width="${sw * 1.6}" stroke-dasharray="${sw * 8} ${sw * 3}"/>`;
    for (const e of x.lot.edges) if (e.kind === 'frontal') {
      const m = { x: (e.a.x + e.b.x) / 2 + e.normal.x * sw * 14, y: (e.a.y + e.b.y) / 2 + e.normal.y * sw * 14 };
      s += `<text x="${m.x.toFixed(0)}" y="${m.y.toFixed(0)}" class="urb-t" font-size="${sw * 9}" text-anchor="middle" dominant-baseline="middle">RUA</text>`;
    }
    for (const [kind, R] of Object.entries(x.recuos || {})) {
      if (!R.min || R.min.d <= 0) continue;
      const { p, q } = R.min;
      const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      s += `<line x1="${p.x.toFixed(0)}" y1="${p.y.toFixed(0)}" x2="${q.x.toFixed(0)}" y2="${q.y.toFixed(0)}" class="urb-dim" stroke-width="${sw * 1.2}"/>`;
      for (const c of [p, q]) s += `<circle cx="${c.x.toFixed(0)}" cy="${c.y.toFixed(0)}" r="${sw * 2}" class="urb-dot"/>`;
      s += `<text x="${m.x.toFixed(0)}" y="${m.y.toFixed(0)}" class="urb-t dim" font-size="${sw * 7.5}" text-anchor="middle" dominant-baseline="middle" paint-order="stroke" stroke-width="${sw * 2.5}">${esc(kind)} ${fmt2(R.min.d / 1000)} m</text>`;
    }
  }
  return s + '</svg>';
}

// ---------------------------------------------------------------- interface

class UrbView {
  constructor(el, ctx) {
    this.el = el;
    this.ctx = ctx;
    this.storage = ctx.persist === false ? null : ctx.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.st = loadUrb(this.storage);
    this.result = null;
    this.x = null;
    this.rows = null;
    el.innerHTML = `<div class="orc urb">
      <div class="orc-ref">
        <label>Perfil <select class="urb-prof" aria-label="Perfil urbanístico"></select></label>
        <button class="small" data-act="new">Novo perfil</button>
        <button class="small" data-act="edit">Editar</button>
        <button class="small" data-act="dup">Duplicar</button>
        <button class="small" data-act="del">Excluir</button>
        <button class="small" data-act="exp" title="Perfis em JSON, para levar a outro navegador ou guardar com o projeto">Exportar perfis</button>
        <button class="small" data-act="imp">Importar perfis</button>
        <input type="file" class="urb-file" accept=".json,application/json" hidden>
      </div>
      <div class="urb-src hint"></div>
      <details class="orc-params"><summary>Opções desta planta</summary><div class="orc-params-body urb-opts"></div></details>
      <div class="orc-msg urb-msg"></div>
      <div class="table-wrap urb-table"></div>
      <div class="urb-draw"></div>
      <div class="table-wrap urb-levels"></div>
      <div class="orc-actions">
        <button class="small" data-act="csv">Quadro de áreas (CSV)</button>
        <button class="small primary" data-act="xlsx">Quadro de áreas (XLSX)</button>
      </div>
      <div class="orc-notes hint"><p>Os índices são calculados da planta: projeção = cômodos + paredes (face externa) de todos os pavimentos; área construída = mesma ocupação por pavimento. Exclusões e regras de cálculo variam por lei municipal: ajuste as opções do perfil conforme o texto legal e confira o resultado antes de usá-lo em projeto legal.</p></div>
      <dialog class="assist-dialog orc-dialog urb-dialog"></dialog>
    </div>`;
    this.q = (s) => el.querySelector(s);
    this.dlg = this.q('.urb-dialog');
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('change', (e) => this.onChange(e));
    this.renderProfiles();
  }

  fileName() { return (this.ctx.fileName && this.ctx.fileName()) || 'planta'; }
  fileState() {
    const f = this.fileName();
    if (!this.st.files[f]) this.st.files[f] = cleanFileState({ profile: this.st.profiles[0] ? this.st.profiles[0].id : '' });
    return this.st.files[f];
  }
  profile() {
    const fs = this.fileState();
    return this.st.profiles.find((p) => p.id === fs.profile) || null;
  }
  save() { if (!saveUrb(this.storage, this.st)) this.toast('Sem espaço no navegador para guardar os perfis: exporte-os (JSON).'); }
  toast(m) { if (this.ctx.toast) this.ctx.toast(m); }

  update(result) {
    this.result = result;
    this.recompute();
  }

  recompute() {
    const r = this.result;
    this.renderProfiles();
    this.renderOptions();
    const prof = this.profile();
    const src = prof ? [prof.municipio, prof.zona].filter(Boolean).join(' — ') + (prof.lei ? ` · ${prof.lei}` : '') : '';
    this.q('.urb-src').innerHTML = prof
      ? esc(src || 'Perfil sem município/lei informados: edite o perfil e cite a legislação.')
      : 'Crie um perfil com os índices da lei do município e da zona do lote (Plano Diretor, Lei de Uso e Ocupação do Solo, Código de Obras). Nenhum valor vem preenchido: digite cada índice com o artigo correspondente.';
    if (!r || !r.ok || !r.model) {
      this.x = this.rows = null;
      this.q('.urb-msg').innerHTML = '<p class="muted">Compile a planta sem erros para calcular os índices.</p>';
      for (const s of ['.urb-table', '.urb-draw', '.urb-levels']) this.q(s).innerHTML = '';
      return;
    }
    const fs = this.fileState();
    const used = prof || emptyProfile('');
    this.x = siteMetrics(r, { profile: used, streets: fs.streets, levelsOff: fs.levelsOff, alturaManual: fs.alturaManual });
    if (!this.x || this.x.empty) {
      this.rows = null;
      this.q('.urb-msg').innerHTML = '<p class="muted">A planta não tem cômodos nem paredes para medir.</p>';
      for (const s of ['.urb-table', '.urb-draw', '.urb-levels']) this.q(s).innerHTML = '';
      return;
    }
    this.x.permSet = new Set(used.permeaveis);
    this.rows = checkProfile(this.x, prof);
    const msg = [];
    if (!this.x.lot) msg.push('Sem lote: declare <code>site { street south boundary (x,y) (x,y) … }</code> para calcular TO, CA, TP e recuos. Abaixo, só áreas, altura e pavimentos.');
    else if (!this.x.streets.length) msg.push('Lote sem rua: declare <code>street north|south|east|west</code> no bloco <code>site</code> para classificar frente, laterais e fundos.');
    if (this.x.outside > 0.01) msg.push(`<span class="orc-warn">${fmt2(this.x.outside)} m² da edificação estão fora do lote.</span>`);
    this.q('.urb-msg').innerHTML = msg.map((m) => `<p>${m}</p>`).join('');
    this.renderTable();
    this.q('.urb-draw').innerHTML = siteSvg(this.x);
    this.renderLevels();
  }

  renderProfiles() {
    const sel = this.q('.urb-prof');
    const fs = this.fileState();
    const opts = ['<option value="">— sem perfil —</option>', ...this.st.profiles.map((p) => `<option value="${esc(p.id)}">${esc([p.name, p.municipio, p.zona].filter(Boolean).join(' · '))}</option>`)].join('');
    if (sel.dataset.html !== opts) { sel.innerHTML = opts; sel.dataset.html = opts; }
    sel.value = this.profile() ? fs.profile : '';
    for (const a of ['edit', 'dup', 'del']) this.q(`[data-act="${a}"]`).disabled = !this.profile();
  }

  renderOptions() {
    const fs = this.fileState();
    const r = this.result;
    const main = r && r.model && r.model.site && r.model.site.street;
    const box = this.q('.urb-opts');
    const key = `${this.fileName()}|${main}|${JSON.stringify(fs)}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    let h = `<span>Frentes adicionais (lote de esquina):</span>`;
    for (const d of ['N', 'S', 'E', 'W']) {
      if (d === main) continue;
      h += `<label class="toggle"><input type="checkbox" data-street="${d}"${fs.streets.includes(d) ? ' checked' : ''}> ${DIR_LABEL[d]}</label>`;
    }
    h += `<label>Altura da edificação (m) <input class="urb-h" inputmode="decimal" size="6" placeholder="da planta" value="${esc(fs.alturaManual)}" title="Informe quando a lei mede a altura de outro ponto (ex.: do meio-fio) ou a planta não declara pés-direitos"></label>`;
    box.innerHTML = h;
  }

  renderTable() {
    let h = '<table class="orc-tab urb-tab"><thead><tr><th>Parâmetro</th><th>Projeto</th><th>Exigência</th><th>Situação</th><th>Fonte</th></tr></thead><tbody>';
    for (const r of this.rows) {
      h += `<tr class="st-${r.status}"><td>${esc(r.label)}<div class="hint">${esc(r.calc)}</div></td><td class="num">${esc(r.valueText)}</td><td>${esc(r.limitText || '—')}</td><td><span class="urb-st ${r.status}">${esc(STATUS_LABEL[r.status])}</span></td><td>${esc(r.ref)}</td></tr>`;
    }
    this.q('.urb-table').innerHTML = h + '</tbody></table>';
  }

  renderLevels() {
    const x = this.x;
    let h = '<table class="orc-tab"><thead><tr><th>Conta</th><th>Pavimento</th><th class="num">Cota (m)</th><th class="num">Pé-direito (m)</th><th class="num">Área fechada (m²)</th><th class="num">Varandas (m²)</th><th class="num">Não computável (m²)</th><th class="num">Computável (m²)</th></tr></thead><tbody>';
    for (const L of x.levels) {
      h += `<tr${L.counts ? '' : ' class="off"'}><td><input type="checkbox" data-level="${esc(L.key)}"${L.counts ? ' checked' : ''} aria-label="${esc(L.name)} conta no CA e nos pavimentos"></td><td>${esc(L.name)}</td><td class="num">${L.elevation == null ? '—' : fmt2(L.elevation / 1000)}</td><td class="num">${L.storey == null ? '—' : fmt2(L.storey / 1000)}</td><td class="num">${fmt2(L.grossArea)}</td><td class="num">${fmt2(L.balconyArea)}</td><td class="num">${fmt2(L.nonComputable)}</td><td class="num">${fmt2(L.computable)}</td></tr>`;
    }
    h += `<tr class="orc-etapa"><td></td><td>Total</td><td></td><td></td><td class="num">${fmt2(x.levels.reduce((s, L) => s + L.grossArea, 0))}</td><td class="num">${fmt2(x.levels.reduce((s, L) => s + L.balconyArea, 0))}</td><td></td><td class="num">${fmt2(x.computableArea)}</td></tr>`;
    this.q('.urb-levels').innerHTML = h + '</tbody></table><p class="hint">Desmarque o pavimento que a lei não conta no coeficiente nem no número de pavimentos (ex.: subsolo, ático, casa de máquinas). Projeção: todos os pavimentos.</p>';
  }

  onChange(e) {
    const t = e.target;
    const fs = this.fileState();
    if (t.classList.contains('urb-prof')) { fs.profile = t.value; this.save(); this.recompute(); }
    else if (t.dataset.street) {
      const d = t.dataset.street;
      fs.streets = t.checked ? [...new Set([...fs.streets, d])] : fs.streets.filter((s) => s !== d);
      this.save(); this.recompute();
    } else if (t.classList.contains('urb-h')) {
      const v = t.value.trim();
      if (v !== '' && num(v) == null) { this.toast('Altura inválida.'); return; }
      fs.alturaManual = v.replace(',', '.'); this.save(); this.recompute();
    } else if (t.dataset.level != null) {
      if (t.checked) delete fs.levelsOff[t.dataset.level]; else fs.levelsOff[t.dataset.level] = true;
      this.save(); this.recompute();
    } else if (t.classList.contains('urb-file') && t.files[0]) {
      const f = t.files[0];
      t.value = '';
      f.text().then((txt) => {
        const list = parseProfiles(txt);
        let n = 0;
        for (const p of list) {
          const i = this.st.profiles.findIndex((q) => q.id === p.id);
          if (i >= 0) this.st.profiles[i] = p; else this.st.profiles.push(p);
          n++;
        }
        this.save(); this.recompute();
        this.toast(`${n} perfil(is) importado(s).`);
      }).catch((err) => this.toast(`Não foi possível importar: ${err.message}`));
    }
  }

  onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !this.el.contains(b)) return;
    const act = b.dataset.act, fs = this.fileState(), prof = this.profile();
    if (act === 'new') this.openEditor(emptyProfile(), true);
    else if (act === 'edit' && prof) this.openEditor(JSON.parse(JSON.stringify(prof)), false);
    else if (act === 'dup' && prof) { const p = { ...JSON.parse(JSON.stringify(prof)), id: emptyProfile().id, name: `${prof.name} (cópia)` }; this.openEditor(p, true); }
    else if (act === 'del' && prof) {
      if (!confirm(`Excluir o perfil "${prof.name}"?`)) return;
      this.st.profiles = this.st.profiles.filter((p) => p.id !== prof.id);
      for (const s of Object.values(this.st.files)) if (s.profile === prof.id) s.profile = '';
      this.save(); this.recompute();
    } else if (act === 'exp') {
      if (!this.st.profiles.length) { this.toast('Nenhum perfil para exportar.'); return; }
      this.ctx.download('archland-perfis-urbanisticos.json', profilesJson(this.st.profiles), 'application/json');
    } else if (act === 'imp') this.q('.urb-file').click();
    else if (act === 'csv' || act === 'xlsx') {
      if (!this.x || !this.rows) { this.toast('Compile a planta primeiro.'); return; }
      const T = areaTable(this.x, this.rows, prof);
      if (act === 'csv') this.ctx.download(`${this.ctx.baseName()}-quadro-de-areas.csv`, '﻿' + toCsvBr(T), 'text/csv;charset=utf-8');
      else {
        const rows = T.map((r, i) => r.map((c) => (i === 0 || r[0] === 'Pavimento' || r[0] === 'Parâmetro' ? { v: c, s: i === 0 ? 'bold' : 'head' } : typeof c === 'number' ? { v: c, s: 'money' } : c)));
        this.ctx.download(`${this.ctx.baseName()}-quadro-de-areas.xlsx`, writeXlsx([{ name: 'Quadro de áreas', rows, cols: [34, 16, 26, 16, 60, 40] }]), XLSX_TYPE);
      }
    }
  }

  openEditor(p, isNew) {
    const d = this.dlg;
    const chk = (name, list, opts) => opts.map(([k, lab]) => `<label class="toggle"><input type="checkbox" name="${name}" value="${k}"${list.includes(k) ? ' checked' : ''}> ${esc(lab)}</label>`).join('');
    let rows = '';
    for (const l of LIMITS) {
      const v = p.limits[l.id] || { v: '', ref: '' };
      rows += `<tr><td>${esc(l.label)}${l.unit ? ` (${esc(l.unit)})` : ''}</td><td><input name="v:${l.id}" inputmode="decimal" size="7" value="${esc(v.v)}"></td>
        <td>${l.h ? `<input name="div:${l.id}" inputmode="decimal" size="4" value="${esc(v.div || '')}" title="Recuo mínimo = altura da edificação ÷ este número, se maior que o valor fixo">` : ''}</td>
        <td><input name="ref:${l.id}" size="28" placeholder="ex.: art. 00, Anexo II" value="${esc(v.ref)}"></td></tr>`;
    }
    d.innerHTML = `<form method="dialog" class="urb-form">
      <div class="dlg-head"><h3>${isNew ? 'Novo perfil' : 'Editar perfil'}</h3><button type="button" data-close aria-label="Fechar">✕</button></div>
      <div class="ol-grid">
        <label>Nome <input name="name" required size="22" value="${esc(p.name)}"></label>
        <label>Município <input name="municipio" size="18" value="${esc(p.municipio)}"></label>
        <label>Zona / macrozona <input name="zona" size="14" value="${esc(p.zona)}"></label>
      </div>
      <label class="ol-wide">Legislação <input name="lei" placeholder="ex.: Lei Complementar nº …/…, Plano Diretor" value="${esc(p.lei)}"></label>
      <p class="hint">Deixe em branco o índice que a lei não fixa para a zona. Valores e artigos vêm da lei: o app não traz índices prontos.</p>
      <div class="table-wrap"><table class="orc-tab"><thead><tr><th>Índice</th><th>Valor</th><th title="Opcional: recuo = H ÷ n">H ÷ n</th><th>Artigo / fonte</th></tr></thead><tbody>${rows}</tbody></table></div>
      <fieldset><legend>Áreas permeáveis (tipos de <code>outdoor</code> que contam)</legend>${chk('perm', p.permeaveis, OUTDOOR_KINDS.filter(([k]) => k !== 'balcony'))}
        <label class="toggle"><input type="checkbox" name="livrePermeavel"${p.livrePermeavel ? ' checked' : ''}> área do lote sem revestimento declarado conta como permeável</label></fieldset>
      <fieldset><legend>Projeção e área computável</legend>
        <label class="toggle"><input type="checkbox" name="varandaNaProjecao"${p.varandaNaProjecao ? ' checked' : ''}> varandas/sacadas entram na projeção e nos recuos</label>
        <label class="toggle"><input type="checkbox" name="beiralNaProjecao"${p.beiralNaProjecao ? ' checked' : ''}> beirais (roof) entram na projeção</label>
        <label class="toggle"><input type="checkbox" name="varandaComputavel"${p.varandaComputavel ? ' checked' : ''}> varandas entram na área computável</label>
        <div>Usos de cômodo não computáveis: ${chk('nc', p.naoComputaveis, ROOM_USES)}</div></fieldset>
      <label class="ol-wide">Notas <input name="notas" value="${esc(p.notas)}"></label>
      <div class="assist-dialog-actions"><button type="button" data-close>Cancelar</button><span class="spacer"></span><button value="ok" class="primary">Salvar perfil</button></div>
    </form>`;
    const form = d.querySelector('form');
    // fechar/cancelar não são botões de envio: Enter num campo salva (botão padrão = Salvar perfil)
    for (const c of form.querySelectorAll('[data-close]')) c.addEventListener('click', () => d.close());
    form.addEventListener('submit', (ev) => {
      const f = new FormData(form);
      const bad = LIMITS.filter((l) => (f.get(`v:${l.id}`) || '').trim() && num(f.get(`v:${l.id}`)) == null);
      if (bad.length) { ev.preventDefault(); this.toast(`Valor inválido: ${bad.map((l) => l.label).join(', ')}`); return; }
      const out = { ...p, name: (f.get('name') || '').trim() || 'Perfil', municipio: (f.get('municipio') || '').trim(), zona: (f.get('zona') || '').trim(), lei: (f.get('lei') || '').trim(), notas: (f.get('notas') || '').trim() };
      out.limits = {};
      for (const l of LIMITS) out.limits[l.id] = { v: (f.get(`v:${l.id}`) || '').trim().replace(',', '.'), ref: (f.get(`ref:${l.id}`) || '').trim(), ...(l.h ? { div: (f.get(`div:${l.id}`) || '').trim().replace(',', '.') } : {}) };
      out.permeaveis = f.getAll('perm');
      out.naoComputaveis = f.getAll('nc');
      for (const k of ['livrePermeavel', 'varandaNaProjecao', 'beiralNaProjecao', 'varandaComputavel']) out[k] = f.get(k) === 'on';
      const clean = cleanProfile(out);
      const i = this.st.profiles.findIndex((q) => q.id === clean.id);
      if (i >= 0) this.st.profiles[i] = clean; else this.st.profiles.push(clean);
      this.fileState().profile = clean.id;
      this.save();
      this.recompute();
    });
    d.showModal();
  }
}

export const urbanismoModule = {
  id: 'urbanismo',
  title: 'Parâmetros urbanísticos',
  status: 'prévia',
  description: 'Taxa de ocupação, coeficiente de aproveitamento, taxa de permeabilidade, recuos, altura e pavimentos calculados do lote (site) e da implantação, verificados contra um perfil por município/zona que você preenche a partir da lei.',
  mount: (el, ctx) => new UrbView(el, ctx),
};
