// Aba Módulos → Geração automática de plantas: programa de necessidades e lote → alternativas .arch
// compiladas pelo compilador oficial e ordenadas pela avaliação (plantas.js). A alternativa escolhida
// abre como novo arquivo (com o mobiliário do `finish furnish` oficial) ou é baixada.

import { TIPOS, EXEMPLO, layouts, evaluate, rank, distinct, furnish, buildable } from './plantas.js';
import { loadUrb } from './urbanismo-ui.js';
import { parseNum } from './xlsx.js';
import { esc, overlayLayer } from './camada.js';

export const GEN_KEY = 'archland.plantas.v1';
const fmt = (x, d = 2) => (x == null || !Number.isFinite(x) ? '—' : Number(x).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const NUMS = { testada: [3, 500], profundidade: [3, 500], recuoFrente: [0, 100], recuoLateral: [0, 50], recuoFundos: [0, 100], circulacao: [0.6, 5], peDireito: [2, 10] };
const MAX_SHOW = 6;

export function cleanInput(s) {
  const o = JSON.parse(JSON.stringify(EXEMPLO));
  o.perfil = '';
  if (!s || typeof s !== 'object') return o;
  for (const [k, [a, b]] of Object.entries(NUMS)) if (Number.isFinite(s[k]) && s[k] >= a && s[k] <= b) o[k] = s[k];
  if (typeof s.perfil === 'string') o.perfil = s.perfil.slice(0, 60);
  if (Array.isArray(s.programa)) {
    o.programa = s.programa.filter((p) => p && TIPOS[p.tipo]).slice(0, 30).map((p) => ({
      tipo: p.tipo,
      n: Number.isInteger(p.n) && p.n >= 0 && p.n <= 8 ? p.n : 1,
      area: Number.isFinite(p.area) && p.area >= 0 && p.area <= 500 ? p.area : 0,
      lado: Number.isFinite(p.lado) && p.lado >= 0 && p.lado <= 30 ? p.lado : 0,
    }));
  }
  return o;
}
export function loadGen(storage) {
  try { const j = JSON.parse((storage && storage.getItem(GEN_KEY)) || 'null'); return cleanInput(j && j.v === 1 ? j.input : null); } catch { return cleanInput(null); }
}
export function saveGen(storage, input) {
  if (!storage) return true;
  try { storage.setItem(GEN_KEY, JSON.stringify({ v: 1, input })); return true; } catch { return false; }
}

class GenView {
  constructor(el, ctx) {
    this.el = el;
    this.ctx = ctx;
    this.storage = ctx.persist === false ? null : ctx.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.input = loadGen(this.storage);
    this.results = [];
    this.urls = [];
    this.run = 0;
    el.innerHTML = `<div class="orc gen">
      <h4 class="el-h">Lote e recuos</h4>
      <div class="orc-ref gen-lote">
        <label>Testada <input data-k="testada" inputmode="decimal" size="5"> m</label>
        <label>Profundidade <input data-k="profundidade" inputmode="decimal" size="5"> m</label>
        <label>Perfil urbanístico <select class="gen-perfil"></select></label>
        <label>Recuo frontal <input data-k="recuoFrente" inputmode="decimal" size="4"> m</label>
        <label>Laterais <input data-k="recuoLateral" inputmode="decimal" size="4"> m</label>
        <label>Fundos <input data-k="recuoFundos" inputmode="decimal" size="4"> m</label>
        <label title="Largura da circulação entre eixos de parede">Circulação <input data-k="circulacao" inputmode="decimal" size="4"> m</label>
        <label>Pé-direito <input data-k="peDireito" inputmode="decimal" size="4"> m</label>
      </div>
      <p class="hint">A rua fica ao sul do desenho (norte para cima, hemisfério sul). Com um perfil do módulo de parâmetros urbanísticos, os recuos são preenchidos pelo perfil e as alternativas são conferidas com ele (TO, CA, TP, recuos).</p>
      <h4 class="el-h">Programa de necessidades</h4>
      <div class="table-wrap gen-prog"></div>
      <p class="hint">Valores iniciais de exemplo: ajuste as áreas úteis e os lados mínimos ao programa do cliente e ao código de obras do município. Cada suíte recebe um banho com as medidas da linha "Banho".</p>
      <div class="orc-actions">
        <button class="small" data-act="add">Adicionar ambiente</button>
        <button class="small" data-act="exemplo">Restaurar exemplo</button>
        <button class="small primary" data-act="gerar">Gerar alternativas</button>
      </div>
      <div class="orc-msg gen-msg"></div>
      <div class="gen-res"></div>
      <div class="orc-notes hint"><p>Partidos: faixas transversais (íntima ao fundo, circulação, social e serviço à frente) e corredor longitudinal a partir da fachada (ambientes empilhados dos dois lados). As variações combinam a ordem dos ambientes, a largura da casa e o alinhamento no lote. Cada alternativa é compilada pelo compilador oficial e ordenada por: atende ao programa (áreas úteis do <code>describe</code>) e ao perfil urbanístico; avisos de validade e nota de qualidade do <code>taste</code> oficial; avisos dos módulos elétrico (porta para o interruptor), hidrossanitário (ambiente molhado sem aparelhos) e de pilares (pilar em vão); menor área construída.</p></div>
    </div>`;
    this.q = (s) => el.querySelector(s);
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('change', (e) => this.onChange(e));
    this.render();
  }
  save() { if (!saveGen(this.storage, this.input) && this.ctx.toast) this.ctx.toast('Sem espaço no navegador para guardar o programa.'); }
  profiles() { return loadUrb(this.storage).profiles; }
  profile() { return this.profiles().find((p) => p.id === this.input.perfil) || null; }
  update() { /* independe da planta aberta */ }

  render() {
    const o = this.input;
    for (const inp of this.el.querySelectorAll('.gen-lote input[data-k]')) inp.value = fmt(o[inp.dataset.k]);
    const ps = this.profiles();
    if (o.perfil && !ps.some((p) => p.id === o.perfil)) o.perfil = '';
    this.q('.gen-perfil').innerHTML = `<option value="">(nenhum)</option>${ps.map((p) => `<option value="${esc(p.id)}"${p.id === o.perfil ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}`;
    const opt = (t) => Object.entries(TIPOS).map(([k, T]) => `<option value="${k}"${k === t ? ' selected' : ''}>${esc(T.label)}</option>`).join('');
    this.q('.gen-prog').innerHTML = `<table class="orc-tab"><thead><tr><th>Ambiente</th><th class="num">Qtd.</th><th class="num">Área útil mín. (m²)</th><th class="num">Menor lado (m)</th><th></th></tr></thead><tbody>${o.programa.map((p, i) => `<tr>
      <td><select data-i="${i}" data-f="tipo">${opt(p.tipo)}</select></td>
      <td class="num"><input data-i="${i}" data-f="n" inputmode="numeric" size="2" value="${p.n}"></td>
      <td class="num"><input data-i="${i}" data-f="area" inputmode="decimal" size="5" value="${fmt(p.area)}"></td>
      <td class="num"><input data-i="${i}" data-f="lado" inputmode="decimal" size="5" value="${fmt(p.lado)}"></td>
      <td><button class="small" data-act="del" data-i="${i}" aria-label="Remover ambiente">✕</button></td></tr>`).join('')}</tbody></table>`;
  }

  onChange(e) {
    const t = e.target, o = this.input;
    if (t.classList.contains('gen-perfil')) {
      o.perfil = t.value;
      const P = this.profile();
      if (P) {
        const v = (id) => { const x = parseNum(String((P.limits[id] || {}).v || '')); return x != null && x >= 0 ? x : null; };
        if (v('recuoFrontal') != null) o.recuoFrente = v('recuoFrontal');
        if (v('recuoLateral') != null) o.recuoLateral = v('recuoLateral');
        if (v('recuoFundos') != null) o.recuoFundos = v('recuoFundos');
      }
    } else if (t.dataset.k) {
      const v = parseNum(t.value.trim());
      const [a, b] = NUMS[t.dataset.k];
      if (!(v != null && v >= a && v <= b)) { if (this.ctx.toast) this.ctx.toast(`Valor inválido (${fmt(a)} a ${fmt(b)}).`); this.render(); return; }
      o[t.dataset.k] = v;
    } else if (t.dataset.i != null && o.programa[t.dataset.i]) {
      const row = o.programa[t.dataset.i], f = t.dataset.f;
      if (f === 'tipo') row.tipo = t.value;
      else {
        const v = f === 'n' ? Number(t.value) : parseNum(t.value.trim());
        const ok = f === 'n' ? Number.isInteger(v) && v >= 0 && v <= 8 : v != null && v >= 0 && v <= (f === 'area' ? 500 : 30);
        if (!ok) { if (this.ctx.toast) this.ctx.toast('Valor inválido.'); this.render(); return; }
        row[f] = v;
      }
    } else return;
    this.save();
    this.render();
  }

  async onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !this.el.contains(b)) return;
    const act = b.dataset.act, o = this.input;
    if (act === 'add') o.programa.push({ ...(EXEMPLO.programa.find((p) => p.tipo === 'quarto') || { tipo: 'quarto', n: 1, area: 9, lado: 2.6 }), n: 1 });
    else if (act === 'del') o.programa.splice(Number(b.dataset.i), 1);
    else if (act === 'exemplo') { const perfil = o.perfil; this.input = cleanInput({ ...JSON.parse(JSON.stringify(EXEMPLO)), perfil }); }
    else if (act === 'gerar') return this.generate();
    else if (act === 'parar') { this.run++; return; }
    else if (act === 'abrir' || act === 'baixar') return this.useResult(Number(b.dataset.k), act);
    else return;
    this.save();
    this.render();
  }

  async generate() {
    const run = ++this.run;
    const o = JSON.parse(JSON.stringify(this.input));
    const msg = this.q('.gen-msg');
    // resultados anteriores saem já: não podem ser abertos com a mensagem de um programa novo
    this.results = [];
    this.q('.gen-res').innerHTML = '';
    const B = buildable(o);
    if (!(B.x1 > B.x0 && B.y1 > B.y0)) { msg.innerHTML = '<p class="muted">Os recuos não deixam área edificável no lote.</p>'; return; }
    const { out, items } = layouts(o);
    if (!items.length) { msg.innerHTML = '<p class="muted">Programa vazio.</p>'; return; }
    if (!out.length) { msg.innerHTML = '<p class="muted">Nenhum arranjo cabe na área edificável com essas medidas mínimas: reduza o programa, a circulação ou os recuos.</p>'; return; }
    const deps = { compile: (src) => this.ctx.compile(src), Arch: this.ctx.Arch, profile: this.profile() };
    const evals = [];
    // o botão Parar é criado uma vez: recriá-lo a cada alternativa perderia cliques no meio da troca
    msg.innerHTML = '<p><span class="gen-count"></span> <button class="small" data-act="parar">Parar</button></p>';
    const count = msg.querySelector('.gen-count');
    for (let i = 0; i < out.length; i++) {
      if (run !== this.run) { if (msg.contains(count)) msg.innerHTML = '<p class="muted">Geração interrompida.</p>'; return; }
      count.textContent = `Compilando e avaliando ${i + 1} de ${out.length}…`;
      await new Promise((r) => setTimeout(r, 0));
      try { evals.push(await evaluate(out[i], o, deps, `Alternativa ${i + 1}`)); } catch (err) { evals.push({ ok: false, errors: [String(err && err.message || err)] }); }
    }
    if (run !== this.run) return;
    const ranked = rank(evals);
    const shown = distinct(ranked).slice(0, MAX_SHOW);
    this.results = shown;
    const fails = evals.filter((e) => !e.ok).length;
    msg.innerHTML = `<p>${out.length} arranjos gerados, ${evals.length - fails} compilados${fails ? ` (${fails} com erro)` : ''}, ${ranked.filter((e) => e.atende).length} atendem ao programa${deps.profile ? ' e ao perfil' : ''}. As ${shown.length} melhores, sem repetir espelhamentos:</p>`;
    this.renderResults();
  }

  renderResults() {
    for (const u of this.urls) if (typeof URL !== 'undefined') URL.revokeObjectURL(u);
    this.urls = [];
    const card = (e, k) => {
      const page = e.result.pages && e.result.pages[0];
      // miniatura enquadrada na edificação (o lote inteiro deixaria a casa pequena demais)
      const svg = page && overlayLayer(page.svg, (e.result.model.rooms || []).flatMap((r) => r.floor_polygon || []), () => '');
      const url = svg && typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : '';
      if (url) this.urls.push(url);
      const st = e.atende ? '<span class="urb-st ok">atende</span>' : '<span class="urb-st falha">não atende</span>';
      const prog = e.progFail.map((p) => `${p.label}: ${fmt(p.net)} m² (mín. ${fmt(p.area)})`);
      const urb = e.urbFail.map((r) => `${r.label}: ${r.valueText} (${r.limitText})`);
      return `<div class="gen-card">
        ${url ? `<img alt="Alternativa ${k + 1}" src="${url}">` : ''}
        <div class="gen-meta"><b>${k + 1}. ${esc(e.name)}</b> ${st}
        <div class="hint">Área construída ${fmt(e.urb.builtArea)} m² · TO ${fmt(e.idx.to, 1)} % · CA ${fmt(e.idx.ca, 2)} · TP ${fmt(e.idx.tp, 1)} % · qualidade (taste) ${fmt(e.tasteScore * 100, 0)}/100</div>
        ${e.validity.length ? `<div class="hint">Avisos do compilador: ${esc(e.validity.join(', '))}</div>` : ''}
        ${[...prog, ...urb, ...e.avisos].map((a) => `<div class="hint">• ${esc(a)}</div>`).join('')}
        <div class="orc-actions"><button class="small primary" data-act="abrir" data-k="${k}">Abrir como novo arquivo</button><button class="small" data-act="baixar" data-k="${k}">Baixar .arch</button></div></div>
      </div>`;
    };
    this.q('.gen-res').innerHTML = `<div class="gen-grid">${this.results.map(card).join('')}</div>`;
  }

  async useResult(k, act) {
    const e = this.results[k];
    if (!e) return;
    const src = await furnish(e.src, { compile: (s) => this.ctx.compile(s), Arch: this.ctx.Arch });
    if (act === 'baixar') this.ctx.download(`alternativa-${k + 1}.arch`, src, 'text/plain;charset=utf-8');
    else if (this.ctx.openSource) this.ctx.openSource(`alternativa-${k + 1}`, src);
  }
}

export const plantasModule = {
  id: 'plantas-automaticas',
  title: 'Geração automática de plantas',
  status: 'prévia',
  description: 'Alternativas de planta (código .arch) a partir do programa de necessidades e do lote, compiladas pelo compilador oficial e ordenadas pelo programa, pelos parâmetros urbanísticos, pela nota de qualidade do compilador e pelos módulos complementares.',
  mount: (el, ctx) => new GenView(el, ctx),
};
