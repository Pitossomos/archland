// Aba Verificação: lint por perfil, pontuação de qualidade (taste), sugestões de topologia,
// programa de necessidades (intent) e impacto de alterações, todos do compilador oficial.
// As funções de análise são puras (testadas no Node); VerifyPanel cuida da interface.
import { Arch, buildWorld } from './engine.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const num = (v, d = 2) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d }));
const signed = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), d);

// ---------------------------------------------------------------- vocabulário

export const LINT_PROFILE_PT = {
  'residential-basic': 'Residencial básico (padrão)',
  'accessibility-advisory': 'Acessibilidade (consultivo)',
  'cn-residential-advisory': 'China (consultivo)',
  'uk-residential-advisory': 'Reino Unido (consultivo)',
  'us-residential-advisory': 'EUA (consultivo)',
};
export const TASTE_PROFILE_PT = {
  generic: 'Genérico (padrão)',
  'cn-residential-advisory': 'China (consultivo)',
  'uk-residential-advisory': 'Reino Unido (consultivo)',
  'us-residential-advisory': 'EUA (consultivo)',
};
const SUBSCORE_PT = {
  circulation: 'circulação', zoning: 'zoneamento', light: 'iluminação', geometry: 'geometria', furnishing: 'mobiliário',
  facade: 'fachada', rooms: 'cômodos', labels: 'ambientes', area: 'áreas', adjacency: 'adjacências', windows: 'janelas',
  reachable: 'acessos', dimensions: 'dimensões', fixtures: 'peças',
};
const CHANGE_PT = {
  moved: 'movido', resized: 'redimensionado', added: 'incluído', removed: 'removido', reshaped: 'mudou de forma',
  relabeled: 'rótulo alterado', retyped: 'tipo alterado', rotated: 'girado', changed: 'alterado',
};
const KIND_PT = {
  room: 'cômodo', wall: 'parede', door: 'porta', window: 'janela', opening: 'vão', furniture: 'móvel', column: 'pilar',
  stair: 'escada', elevator: 'elevador', outdoor: 'área externa', dim: 'cota', void: 'vazio',
};
const LAYER_PT = { validity: 'Projeto', drafting: 'Desenho' };

/** Programa de necessidades de exemplo: ajuste os números ao programa real do cliente. */
export const BRIEF_TEMPLATE = {
  rooms: 6,
  roomsInclude: [
    { concept: 'bedroom', count: { min: 2 }, windows: { min: 1 } },
    { concept: 'bathroom', count: { min: 1 } },
    { concept: 'kitchen' },
    { concept: 'living-room', areaM2: { min: 12, source: 'sala com pelo menos 12 m²' } },
  ],
  totalAreaM2: { min: 45, max: 55, source: 'cerca de 50 m²' },
  adjacency: { requiredEdges: { kitchen: ['living-room'] }, source: 'cozinha integrada à sala' },
  reachable: true,
};

/** Conceitos de ambiente do compilador; os que têm `uses` reconhecem rótulos em português pelo uso. */
export function conceptList() {
  return Object.entries(Arch.CONCEPTS).map(([name, c]) => ({ name, uses: c.uses || [], labels: c.labels || [] }));
}

// ---------------------------------------------------------------- análises (puras)

/** Lint oficial por perfil, com a camada de cada aviso (projeto × desenho). */
export function lintOf(result, profile) {
  const r = Arch.lintReport(result.src, { world: result.world, ...(profile ? { profile } : {}) });
  const diagnostics = r.diagnostics.map((d) => ({
    ...d,
    layer: Arch.LINT_CODE_LAYERS[d.code] || 'validity',
    mainLine: d.file ? result.importLineOf(d.file) : d.line || 0,
  }));
  return { ...r, diagnostics };
}

/** Pontuação de qualidade (0–1), subnotas e critérios. */
export function tasteOf(result, profile) {
  return Arch.taste(result.src, { world: result.world, ...(profile ? { profile } : {}) });
}

/** Sugestões de portas e janelas para cômodos inacessíveis, sem entrada ou sem janela. */
export function suggestionsOf(result) {
  return Arch.suggestTopology(result.src, { world: result.world });
}

/**
 * Confere o programa de necessidades (texto JSON) contra a planta.
 * @returns {{ errors: string[] } | { errors: [], check: object }}
 */
export function checkBrief(result, text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { errors: [`JSON inválido: ${e.message}`] };
  }
  const parsed = Arch.intentFromJson(value);
  if (!parsed.intent) return { errors: parsed.errors.map((e) => `Programa fora do formato: ${e}`) };
  return { errors: [], check: Arch.validateIntent(result.src, parsed.intent, { world: result.world }) };
}

/** Impacto (o que mudou, por quê, o que ficou parado) e comparação de duas versões. */
export function impactOf(before, beforeWorld, result) {
  const impact = Arch.impact(before, result.src, { world: result.world, beforeWorld });
  let diff = null;
  try { diff = Arch.diffPlans(before, result.src, { world: result.world }); } catch (e) { diff = null; }
  return { impact, diff };
}

// ---------------------------------------------------------------- HTML

const lineAttr = (line) => (line > 0 ? ` data-line="${line}"` : '');

export function lintHtml(rep) {
  let h = `<p class="muted">${esc(rep.summary)}</p>`;
  if (!rep.diagnostics.length) return h + '<div class="ok-box">✓ Nenhum aviso neste perfil.</div>';
  for (const layer of ['validity', 'drafting']) {
    const list = rep.diagnostics.filter((d) => d.layer === layer);
    if (!list.length) continue;
    h += `<h4>${LAYER_PT[layer]} <span class="pill">${list.length}</span></h4><ul class="diag-list">`;
    for (const d of list) {
      const src = d.rule && d.rule.document ? `${d.rule.document}${d.rule.clause ? `, ${d.rule.clause}` : ''}${d.rule.edition ? ` (${d.rule.edition})` : ''}` : '';
      h += `<li${lineAttr(d.mainLine)}><span class="sev warning">▲</span><span class="loc">${d.file ? esc(`${d.file}:${d.line}`) : `L${d.line || '—'}`}${d.level != null ? `<br>pav. ${esc(d.level)}` : ''}</span>`;
      h += `<span><span class="code">${esc(d.code)}</span> — ${esc(d.message)}`;
      if (src) h += `<br><span class="hint">Referência: ${esc(src)}${d.rule.verification ? ` · verificação: ${esc(d.rule.verification)}` : ''}</span>`;
      if (d.fix) h += `<details class="fix"><summary>Como corrigir</summary>${esc(d.fix)}</details>`;
      h += '</span></li>';
    }
    h += '</ul>';
  }
  const cov = rep.coverage;
  if (cov) {
    const partial = (cov.families || []).filter((f) => f.status !== 'ran');
    const uncl = cov.unclassifiedRooms || [];
    if (partial.length || uncl.length) {
      h += `<details class="json"><summary>Cobertura do lint: ${partial.length} família(s) com regras puladas${uncl.length ? `, ${uncl.length} cômodo(s) sem uso` : ''}</summary><ul>`;
      for (const f of partial) {
        const why = (f.skipped || []).map((k) => k.why || k.reason).filter(Boolean);
        h += `<li><strong>${esc(f.family)}</strong> (${f.status === 'skipped' ? 'pulada' : 'parcial'})${why.length ? ': ' + esc([...new Set(why)].join('; ')) : ''}</li>`;
      }
      for (const u of uncl) h += `<li>cômodo sem uso classificado (<code>uses</code>): ${esc(u.name)}${u.level != null ? ` (pav. ${esc(u.level)})` : ''}</li>`;
      h += '</ul></details>';
    }
  }
  return h;
}

export function tasteHtml(t, lineOfId) {
  const bar = (v) => `<span class="bar"><span style="width:${v == null ? 0 : Math.round(v * 100)}%"></span></span>`;
  let h = `<div class="cards"><div class="card"><div class="v">${pct(t.score)}</div><div class="k">pontuação${t.capped ? ` (sem teto: ${pct(t.uncapped)})` : ''}</div></div></div>`;
  if (t.capped && t.validity) h += `<p class="muted">Pontuação limitada por ${esc(t.validity.warnings)} aviso(s) de projeto no lint: corrija-os para liberar a nota.</p>`;
  h += '<table class="data"><tbody>';
  for (const [k, v] of Object.entries(t.subscores || {})) h += `<tr><td>${esc(SUBSCORE_PT[k] || k)}</td><td>${bar(v)}</td><td class="num">${v == null ? 'não avaliado' : pct(v)}</td></tr>`;
  h += '</tbody></table>';
  const crit = (t.criteria || []).filter((c) => c.assessable);
  h += '<h4>Critérios</h4><div class="table-wrap"><table class="data"><thead><tr><th>Critério</th><th>Grupo</th><th class="num">Nota</th><th>Resultado</th><th>Fonte</th></tr></thead><tbody>';
  for (const c of crit) {
    const ids = (c.evidence || []).flatMap((e) => e.ids || []);
    const line = ids.length ? lineOfId(ids[0]) : 0;
    h += `<tr${lineAttr(line)}><td>${esc(c.id)} ${esc(c.name)}</td><td>${esc(SUBSCORE_PT[c.subscore] || c.subscore)}</td><td class="num">${pct(c.score)}</td><td>${esc(c.message)}${c.advice ? `<br><span class="hint">${esc(c.advice)}</span>` : ''}</td><td class="muted">${esc(c.source)}</td></tr>`;
  }
  h += '</tbody></table></div>';
  const skip = (t.coverage && t.coverage.skipped) || [];
  if (skip.length) h += `<p class="muted">Não avaliados: ${skip.map((s) => `${esc(s.criterion)} (${esc(s.reason)})`).join(', ')}.</p>`;
  return h;
}

export function suggestionsHtml(list, lineOfId) {
  if (!list.length) return '<div class="ok-box">✓ Todos os cômodos têm acesso e janela quando precisam.</div>';
  let h = '<ul class="suggest-list">';
  list.forEach((s, i) => {
    const line = lineOfId(s.roomId);
    h += `<li><div${lineAttr(line)} class="suggest-problem"><span class="code">${esc(s.code)}</span> — ${esc(s.problem)}${line ? ` <span class="muted">(L${line})</span>` : ''}</div><ol>`;
    s.candidates.forEach((c, j) => {
      h += `<li><code>${esc(c.insertText)}</code> <button class="small" data-suggest="${i}:${j}"${line ? '' : ' disabled'} title="Insere a linha logo depois do cômodo">Inserir</button><br><span class="hint">${esc(c.rationale)}</span></li>`;
    });
    h += '</ol></li>';
  });
  return h + '</ul>';
}

export function briefHtml(res) {
  if (res.errors.length) return `<ul class="errors">${res.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`;
  const c = res.check;
  let h = `<div class="cards"><div class="card"><div class="v">${c.ok ? '✓' : '✗'} ${c.satisfied}/${c.total}</div><div class="k">${c.ok ? 'programa atendido' : 'programa não atendido'}</div></div></div>`;
  h += '<table class="data"><tbody>';
  for (const [k, v] of Object.entries(c.subscores || {})) h += `<tr><td>${esc(SUBSCORE_PT[k] || k)}</td><td class="num">${pct(v)}</td></tr>`;
  h += '</tbody></table><ul class="assert-list">';
  for (const a of c.assertions) {
    const gate = a.predicate && a.predicate.gate === false ? ' <span class="pill planned">consultivo</span>' : '';
    h += `<li class="${a.pass ? 'pass' : 'fail'}">${a.pass ? '✓' : '✗'} ${esc(a.detail)}${gate}</li>`;
  }
  h += '</ul>';
  if (c.measures && c.measures.length) {
    h += '<h4>Medidas</h4><table class="data"><tbody>';
    const unit = (u) => (u === 'm2' ? 'm²' : u || '');
    for (const m of c.measures) {
      const val = m.measured && m.measured.length ? m.measured.map((v) => num(v)).join(' × ') + ' ' + unit(m.unit) : esc(m.reason || '—');
      h += `<tr class="${m.pass ? 'pass' : 'fail'}"><td>${m.pass ? '✓' : '✗'} ${esc(m.what)}${m.level != null ? ` (pav. ${esc(m.level)})` : ''}</td><td class="num">${val}</td></tr>`;
    }
    h += '</tbody></table>';
  }
  return h;
}

export function impactHtml({ impact, diff }, lineOfId) {
  const im = impact;
  let h = '';
  const t = im.totals || {};
  if (t.area_m2) {
    h += `<div class="cards"><div class="card"><div class="v">${signed(t.area_m2.delta)} m²</div><div class="k">área (${num(t.area_m2.before)} → ${num(t.area_m2.after)})</div></div>`;
    if (t.net_area_m2) h += `<div class="card"><div class="v">${signed(t.net_area_m2.delta)} m²</div><div class="k">área útil (${num(t.net_area_m2.before)} → ${num(t.net_area_m2.after)})</div></div>`;
    h += '</div>';
  }
  if (!im.ok) h += '<p class="errors">A versão atual tem erros que a referência não tinha (veja “Quebrou”).</p>';
  if ((im.lets || []).length) h += `<h4>Variáveis (let)</h4><ul>${im.lets.map((l) => `<li><code>${esc(l.name)}</code>: ${esc(l.before)} → ${esc(l.after)}</li>`).join('')}</ul>`;
  const changed = im.changed || [];
  h += `<h4>Alterados <span class="pill">${changed.length}</span></h4>`;
  if (changed.length) {
    h += '<div class="table-wrap"><table class="data"><thead><tr><th>Elemento</th><th>Tipo</th><th>Mudança</th><th>Detalhe</th><th>Causa</th></tr></thead><tbody>';
    for (const c of changed) {
      const why = (c.why || []).map((w) => `${w.via} ${w.name}`).join(' ← ') || (c.root === 'edited' ? 'editado diretamente' : c.root || '');
      h += `<tr${lineAttr(c.id ? lineOfId(c.id) : 0)}><td>${esc(c.id || c.name)}</td><td>${esc(KIND_PT[c.kind] || c.kind)}</td><td>${esc(CHANGE_PT[c.change] || c.change)}</td><td>${esc(c.detail)}</td><td class="muted">${esc(why)}</td></tr>`;
    }
    h += '</tbody></table></div>';
  } else h += '<p class="muted">Nenhum elemento mudou.</p>';
  if ((im.held || []).length) h += `<h4>Ficaram no lugar</h4><p class="muted">${im.held.map((x) => esc(x.id || x.name)).join(', ')}</p>`;
  const dg = im.diagnostics || {};
  if ((dg.broke || []).length) h += `<h4>Quebrou</h4><ul class="errors">${dg.broke.map((d) => `<li><span class="code">${esc(d.code)}</span> — ${esc(d.message)}</li>`).join('')}</ul>`;
  if ((dg.healed || []).length) h += `<h4>Corrigiu</h4><ul>${dg.healed.map((d) => `<li><span class="code">${esc(d.code)}</span> — ${esc(d.message)}</li>`).join('')}</ul>`;
  const circ = diff && diff.ok ? diff.circulation || [] : [];
  if (circ.length) {
    h += '<h4>Circulação (caminho a partir da entrada)</h4><table class="data"><thead><tr><th>Cômodo</th><th class="num">Percurso (mm)</th><th class="num">Passagem mínima (mm)</th></tr></thead><tbody>';
    for (const c of circ) h += `<tr${lineAttr(lineOfId(c.roomId))}><td>${esc(c.roomId)}</td><td class="num">${num(c.walkDistanceBeforeMm, 0)} → ${num(c.walkDistanceAfterMm, 0)}</td><td class="num">${num(c.bottleneckBeforeMm, 0)} → ${num(c.bottleneckAfterMm, 0)}</td></tr>`;
    h += '</tbody></table>';
  }
  return h;
}

// ---------------------------------------------------------------- interface

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* ignora */ } },
};

/**
 * Painel da aba Verificação.
 * @param {{
 *   el: HTMLElement,
 *   fetchModule: (p: string) => Promise<string|null>,
 *   fileKey: () => string|null,             // chave do arquivo aberto (para guardar programa e marco)
 *   files: () => {key: string, title: string}[],
 *   readFile: (key: string) => Promise<string|null>,
 *   originalOf: () => Promise<string|null>,  // código original do exemplo aberto, se for exemplo
 *   insertAfter: (line: number, text: string) => void,
 *   toast: (msg: string) => void,
 * }} deps
 */
export class VerifyPanel {
  constructor(deps) {
    Object.assign(this, deps);
    this.lintProfile = store.get('archland.lintProfile') || '';
    this.tasteProfile = store.get('archland.tasteProfile') || '';
    this.result = null;
    this.suggestions = [];
    this.el.addEventListener('change', (e) => this.onChange(e));
    this.el.addEventListener('click', (e) => this.onClick(e));
  }

  briefKey() { return `archland.brief.${this.fileKey() || '-'}`; }
  baselineKey() { return `archland.baseline.${this.fileKey() || '-'}`; }

  /** Redesenha tudo a partir de um resultado de compilePlan (sem erros). */
  async update(result) {
    this.result = result;
    const el = this.el;
    if (!result || !result.ok) {
      el.innerHTML = '<div class="panel-inner muted">Compile uma planta sem erros para verificá-la.</div>';
      return;
    }
    const keepBrief = el.querySelector('#brief-text');
    const briefText = keepBrief && keepBrief.dataset.key === this.briefKey() ? keepBrief.value : store.get(this.briefKey()) || '';
    const refSel = el.querySelector('#impact-ref');
    const ref = refSel ? refSel.value : (store.get(this.baselineKey()) ? 'baseline' : '');
    // a 1ª opção de cada perfil é o padrão do compilador (valor vazio)
    const opt = (map, cur) => Object.entries(map).map(([v, t], i) => {
      const val = i === 0 ? '' : v;
      return `<option value="${esc(val)}"${val === cur ? ' selected' : ''}>${esc(t)}</option>`;
    }).join('');

    let h = '<div class="panel-inner verify">';
    h += '<p class="muted">Verificações do compilador oficial. Os perfis estrangeiros são consultivos; não há perfil com normas brasileiras (NBR, códigos de obras): use as referências citadas só como comparação.</p>';

    // lint
    h += `<section><h2>Lint <select id="lint-profile" class="small">${opt(LINT_PROFILE_PT, this.lintProfile)}</select></h2><div id="lint-out"></div></section>`;
    // taste
    h += `<section><h2>Pontuação de qualidade <select id="taste-profile" class="small">${opt(TASTE_PROFILE_PT, this.tasteProfile)}</select></h2><div id="taste-out"></div></section>`;
    // sugestões
    h += '<section><h2>Sugestões de topologia</h2><div id="suggest-out"></div></section>';
    // programa
    h += `<section><h2>Programa de necessidades</h2>
<p class="muted">JSON no formato oficial de <em>intent</em>, guardado neste navegador junto com o arquivo. Áreas em m², dimensões em mm; cada faixa cita o trecho do programa (<code>source</code>).</p>
<textarea id="brief-text" class="brief" spellcheck="false" data-key="${esc(this.briefKey())}" placeholder="Clique em “Modelo” para começar.">${esc(briefText)}</textarea>
<div class="row"><button class="small" data-act="brief-check">Verificar</button> <button class="small" data-act="brief-template">Modelo</button>
<details class="inline"><summary>Conceitos de ambiente</summary><div id="concepts"></div></details></div>
<div id="brief-out"></div></section>`;
    // impacto
    h += `<section><h2>Impacto de alterações</h2>
<div class="row"><label>Comparar com <select id="impact-ref" class="small">${this.refOptions(ref)}</select></label>
<button class="small" data-act="baseline-set" title="Guarda o código atual como referência deste arquivo">Marcar versão atual</button></div>
<div id="impact-out"></div></section>`;
    h += '</div>';
    el.innerHTML = h;
    el.querySelector('#concepts').innerHTML = conceptsHtml();

    const lineOfId = (id) => result.lineOfAnyId(id);
    this.run('#lint-out', () => lintHtml(lintOf(result, this.lintProfile)));
    this.run('#taste-out', () => tasteHtml(tasteOf(result, this.tasteProfile), lineOfId));
    this.run('#suggest-out', () => { this.suggestions = suggestionsOf(result); return suggestionsHtml(this.suggestions, lineOfId); });
    if (briefText.trim()) this.run('#brief-out', () => briefHtml(checkBrief(result, briefText)));
    await this.runImpact();
  }

  run(sel, fn) {
    const out = this.el.querySelector(sel);
    try { out.innerHTML = fn(); } catch (e) { console.error(e); out.innerHTML = `<p class="errors">Falha: ${esc(e.message || e)}</p>`; }
  }

  refOptions(cur) {
    const opts = [];
    const base = store.get(this.baselineKey());
    if (base) {
      const when = new Date(JSON.parse(base).at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      opts.push(['baseline', `versão marcada (${when})`]);
    }
    if ((this.fileKey() || '').startsWith('examples/')) opts.push(['original', 'exemplo original']);
    for (const f of this.files()) opts.push([`file:${f.key}`, f.title]);
    const sel = cur || (opts[0] && opts[0][0]) || '';
    return '<option value="">—</option>' + opts.map(([v, t]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');
  }

  async runImpact() {
    const out = this.el.querySelector('#impact-out');
    const ref = this.el.querySelector('#impact-ref').value;
    if (!ref) { out.innerHTML = '<p class="muted">Marque a versão atual como referência, edite e volte aqui; ou compare com outro arquivo.</p>'; return; }
    let before = null;
    try {
      if (ref === 'baseline') before = JSON.parse(store.get(this.baselineKey()) || 'null')?.src ?? null;
      else if (ref === 'original') before = await this.originalOf();
      else if (ref.startsWith('file:')) before = await this.readFile(ref.slice(5));
    } catch (e) { before = null; }
    if (before == null) { out.innerHTML = '<p class="errors">Não foi possível ler a referência.</p>'; return; }
    const result = this.result;
    if (before === result.src) { out.innerHTML = '<p class="muted">O código atual é igual à referência.</p>'; return; }
    const { world: beforeWorld } = await buildWorld(before, this.fetchModule);
    if (this.result !== result) return;
    this.run('#impact-out', () => impactHtml(impactOf(before, beforeWorld, result), (id) => result.lineOfAnyId(id)));
  }

  onChange(e) {
    const t = e.target;
    if (t.id === 'lint-profile') {
      this.lintProfile = t.value;
      store.set('archland.lintProfile', t.value || null);
      this.run('#lint-out', () => lintHtml(lintOf(this.result, this.lintProfile)));
    } else if (t.id === 'taste-profile') {
      this.tasteProfile = t.value;
      store.set('archland.tasteProfile', t.value || null);
      this.run('#taste-out', () => tasteHtml(tasteOf(this.result, this.tasteProfile), (id) => this.result.lineOfAnyId(id)));
    } else if (t.id === 'impact-ref') {
      this.runImpact();
    } else if (t.id === 'brief-text') {
      store.set(this.briefKey(), t.value.trim() ? t.value : null);
    }
  }

  onClick(e) {
    const b = e.target.closest('button');
    if (!b || !this.result) return;
    if (b.dataset.suggest) {
      const [i, j] = b.dataset.suggest.split(':').map(Number);
      const s = this.suggestions[i];
      const line = s && this.result.lineOfAnyId(s.roomId);
      if (line) this.insertAfter(line, s.candidates[j].insertText);
      return;
    }
    const act = b.dataset.act;
    const ta = this.el.querySelector('#brief-text');
    if (act === 'brief-template') {
      if (ta.value.trim() && !confirm('Substituir o programa atual pelo modelo?')) return;
      ta.value = JSON.stringify(BRIEF_TEMPLATE, null, 2);
      store.set(this.briefKey(), ta.value);
      this.run('#brief-out', () => briefHtml(checkBrief(this.result, ta.value)));
    } else if (act === 'brief-check') {
      store.set(this.briefKey(), ta.value.trim() ? ta.value : null);
      this.run('#brief-out', () => briefHtml(checkBrief(this.result, ta.value)));
    } else if (act === 'baseline-set') {
      store.set(this.baselineKey(), JSON.stringify({ src: this.result.src, at: Date.now() }));
      this.el.querySelector('#impact-ref').innerHTML = this.refOptions('baseline');
      this.toast('Versão atual marcada como referência.');
      this.runImpact();
    }
  }
}

/** Lista de conceitos (HTML) para a ajuda do editor de programa. */
export function conceptsHtml() {
  const rows = conceptList().map((c) => `<tr><td><code>${esc(c.name)}</code></td><td>${c.uses.length ? esc(c.uses.join(', ')) : '<span class="muted">só por rótulo em inglês</span>'}</td></tr>`).join('');
  return `<table class="data"><thead><tr><th>Conceito</th><th>Reconhece pelos usos</th></tr></thead><tbody>${rows}</tbody></table>`;
}
