// Assistência de edição com os serviços de linguagem do compilador oficial: autocompletar,
// documentação ao passar o mouse, ajuda de assinatura, ir para a definição, renomear, correções
// rápidas, formatador, repair/finish e explicação dos códigos de diagnóstico.
// Funções puras (testadas no Node); assist-ui.js as liga ao editor CodeMirror.
import { Arch } from './engine.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const KIND_PT = {
  keyword: 'palavra-chave', element: 'elemento', variable: 'variável', function: 'função', component: 'componente', enum: 'valor',
};

// ---------------------------------------------------------------- funções puras

/** Palavra que termina em `offset` (o que já foi digitado do nome). */
export function wordAt(src, offset) {
  const m = /[A-Za-z_À-ɏ](?:[\wÀ-ɏ]|-(?=[A-Za-z]))*$/.exec(src.slice(Math.max(0, offset - 80), offset));
  const prefix = m ? m[0] : '';
  return { from: offset - prefix.length, prefix };
}

/** Resto da palavra depois de `offset` (para trocar a palavra inteira ao aceitar uma sugestão). */
export function wordTail(src, offset) {
  return /^(?:[\wÀ-ɏ]|-(?=[A-Za-z]))*/.exec(src.slice(offset, offset + 80))[0];
}

/**
 * Onde `offset` cai na linha: 'code', 'comment' (depois de #) ou 'string' (dentro de "…", fora de
 * uma interpolação {…}, que é código).
 */
export function contextAt(src, offset) {
  const ls = src.lastIndexOf('\n', offset - 1) + 1;
  let inStr = false;
  let depth = 0;
  for (let i = ls; i < offset; i++) {
    const c = src[i];
    if (inStr && depth > 0) {
      if (c === '{') depth++;
      else if (c === '}') depth--;
    } else if (inStr) {
      if (c === '"') inStr = false;
      else if (c === '{') depth = 1;
    } else if (c === '#') return 'comment';
    else if (c === '"') { inStr = true; depth = 0; }
  }
  return inStr && depth === 0 ? 'string' : 'code';
}

/** Palavra que contém `offset` (para definição e hover de ids). */
export function wordAround(src, offset) {
  const left = /[\wÀ-ɏ]*$/.exec(src.slice(Math.max(0, offset - 80), offset))[0];
  const right = /^[\wÀ-ɏ]*/.exec(src.slice(offset, offset + 80))[0];
  const word = left + right;
  return /^[A-Za-z_À-ɏ]/.test(word) ? { start: offset - left.length, end: offset + right.length, word } : null;
}

/**
 * Sugestões do compilador para o cursor, filtradas pelo que já foi digitado
 * (primeiro as que começam com o prefixo, depois as que o contêm).
 * @returns {{from: number, to: number, prefix: string, items: {label, kind, detail?, doc?}[]}}
 */
export function completionsAt(src, offset, max = 80) {
  const { from, prefix } = wordAt(src, offset);
  // comentário ou texto: nada a sugerir
  if (contextAt(src, offset) !== 'code') return { from, to: offset, prefix, items: [] };
  let list;
  try { list = Arch.completion(src, offset) || []; } catch (e) { list = []; }
  const p = prefix.toLowerCase();
  const seen = new Set();
  const out = [];
  list.forEach((it, i) => {
    if (!it || !it.label || seen.has(it.label)) return;
    const l = String(it.label).toLowerCase();
    const rank = !p || l.startsWith(p) ? 0 : l.includes(p) ? 1 : -1;
    if (rank < 0) return;
    seen.add(it.label);
    out.push({ label: it.label, kind: it.kind, detail: it.detail || '', doc: it.doc || '', rank, i });
  });
  out.sort((a, b) => a.rank - b.rank || a.i - b.i);
  // só o próprio nome já digitado: nada a sugerir
  if (out.length === 1 && out[0].label === prefix) out.length = 0;
  return { from, to: offset, prefix, items: out.slice(0, max) };
}

const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

/** Markdown simples da documentação do compilador (blocos de código, listas, `código`), escapado. */
export function mdToHtml(md) {
  const out = [];
  String(md || '').split('```').forEach((part, i) => {
    if (i % 2 === 1) {
      out.push(`<pre><code>${esc(part.replace(/^[\w-]*\n/, '').replace(/\n$/, ''))}</code></pre>`);
      return;
    }
    for (const para of part.split(/\n\s*\n/)) {
      const t = para.trim();
      if (!t) continue;
      const lines = t.split('\n');
      if (lines.every((l) => /^\s*[-*] /.test(l))) out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ''))}</li>`).join('')}</ul>`);
      else out.push(`<p>${inline(t)}</p>`);
    }
  });
  return out.join('');
}

/** Documentação do que está sob `offset`, ou null. */
export function hoverAt(src, offset) {
  let h = null;
  try { h = Arch.hover(src, offset); } catch (e) { h = null; }
  if (!h || !h.contents) return null;
  return { html: mdToHtml(h.contents), span: h.span || null };
}

/** Assinatura da chamada (função ou componente) em que o cursor está, com o parâmetro atual em destaque. */
export function signatureAt(src, offset) {
  let s = null;
  try { s = Arch.signatureHelp(src, offset); } catch (e) { s = null; }
  if (!s || !s.label) return null;
  const label = String(s.label);
  const active = s.activeParameter ?? 0;
  return { html: signatureHtml(label, active), label, active, params: s.params || [] };
}

/** Assinatura em HTML com o parâmetro `active` em negrito (respeita parênteses aninhados). */
export function signatureHtml(label, active) {
  // lista de parâmetros: do 1º "(" ao seu par, separando nas vírgulas de nível 0
  const open = label.indexOf('(');
  let html = esc(label);
  if (open >= 0) {
    const cuts = [open + 1];
    let depth = 0;
    let close = -1;
    for (let i = open + 1; i < label.length && close < 0; i++) {
      const c = label[i];
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { if (depth === 0) close = i; else depth--; }
      else if (c === ',' && depth === 0) cuts.push(i + 1);
    }
    if (close > open && active < cuts.length) {
      const a = cuts[active];
      const b = active + 1 < cuts.length ? cuts[active + 1] - 1 : close;
      const lead = /^\s*/.exec(label.slice(a, b))[0].length;
      html = `${esc(label.slice(0, a + lead))}<strong>${esc(label.slice(a + lead, b))}</strong>${esc(label.slice(b))}`;
    }
  }
  return html;
}

/**
 * Onde está definido o nome sob `offset`: `let`, parâmetro e componente pelo compilador; ids de
 * cômodos e elementos (`id=nome`, que o compilador não resolve aqui) pela declaração no arquivo.
 * @returns {{start: number, end: number} | null}
 */
export function definitionAt(src, offset) {
  let d = null;
  try { d = Arch.definition(src, offset); } catch (e) { d = null; }
  if (d && d.end > d.start) return d;
  const w = wordAround(src, offset);
  if (!w) return null;
  const re = new RegExp(`\\bid\\s*=\\s*(${w.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\wÀ-ɏ])`, 'g');
  const hits = [];
  for (const m of src.matchAll(re)) {
    if (contextAt(src, m.index) !== 'code') continue; // em comentário ou texto
    const start = m.index + m[0].length - m[1].length;
    hits.push({ start, end: start + m[1].length });
  }
  const own = hits.find((h) => offset >= h.start && offset <= h.end);
  if (own) return own; // já está na declaração
  return hits.length === 1 ? hits[0] : null;
}

/** Aplica edições `{span:{start,end}, newText}` (de trás para frente). Recusa edições sobrepostas. */
export function applyEdits(src, edits) {
  const list = [...edits].sort((a, b) => b.span.start - a.span.start || b.span.end - a.span.end);
  let out = src;
  let limit = Infinity;
  for (const e of list) {
    if (e.span.end > limit) throw new Error('edições sobrepostas');
    out = out.slice(0, e.span.start) + e.newText + out.slice(e.span.end);
    limit = e.span.start;
  }
  return out;
}

const compileOf = (src, world) => {
  try {
    const r = Arch.compile(src, world ? { world } : {});
    return { errors: r.errors.length, drawing: r.pages ? r.pages.map((p) => p.svg).join('\f') : r.svg || '' };
  } catch (e) {
    return { errors: Infinity, drawing: '' };
  }
};

/**
 * Renomeia o símbolo sob `offset` (let, parâmetro, componente) e confere que a planta continua
 * compilando como antes: o compilador nem sempre acha todos os usos (ex.: `place` de componente).
 * @returns {{text: string, count: number, from: string} | {error: string}}
 */
export function renameAt(src, offset, newName, world) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newName || '')) return { error: 'Nome inválido: use letras, números e _, começando por letra.' };
  let edits = null;
  try { edits = Arch.rename(src, offset, newName); } catch (e) { edits = null; }
  if (!edits || !edits.length) {
    return { error: 'Nada para renomear aqui. O compilador renomeia variáveis (let), parâmetros e componentes; ids de cômodos ainda não.' };
  }
  const from = src.slice(edits[0].span.start, edits[0].span.end);
  if (newName === from) return { error: 'O nome é o mesmo.' };
  // um nome que já existe no arquivo pode ser capturado (ex.: parâmetro de uma função) e mudar o cálculo
  const word = new RegExp(`(^|[^\\wÀ-ɏ])${newName}(?![\\wÀ-ɏ])`, 'g');
  for (const m of src.matchAll(word)) {
    if (contextAt(src, m.index + m[1].length) === 'code') return { error: `“${newName}” já é usado neste arquivo: escolha outro nome.` };
  }
  let text;
  try { text = applyEdits(src, edits); } catch (e) { return { error: 'O compilador devolveu edições sobrepostas.' }; }
  const a = compileOf(src, world);
  const b = compileOf(text, world);
  if (b.errors > a.errors) {
    return { error: `Renomear “${from}” quebraria a planta: o compilador não encontrou todos os usos. Renomeie à mão.` };
  }
  if (a.errors === 0 && b.drawing !== a.drawing) {
    return { error: `Renomear “${from}” mudaria o desenho: o compilador não encontrou todos os usos. Renomeie à mão.` };
  }
  return { text, count: edits.length, from };
}

/** Correções rápidas do compilador para o trecho [start, end] (diagnósticos com correção). */
export function quickFixesAt(src, start, end = start) {
  let acts = [];
  try { acts = Arch.codeActions(src, { start, end }) || []; } catch (e) { acts = []; }
  return acts.filter((a) => a && a.edits && a.edits.length).map((a) => ({
    title: a.title,
    edits: a.edits,
    preferred: !!a.isPreferred,
    code: (a.diagnostic && a.diagnostic.code) || '',
    message: (a.diagnostic && a.diagnostic.message) || '',
  }));
}

/** Formatador oficial. Só formata código que o compilador consegue ler. */
export function formatSource(src) {
  let text;
  try {
    text = Arch.format(src);
    if (typeof text !== 'string') throw new Error('sem resultado');
  } catch (e) {
    return { error: `O formatador não conseguiu ler o código: ${e.message || e}` };
  }
  if (text === src) {
    // o formatador devolve o texto intacto quando não consegue lê-lo (erro de sintaxe)
    let syntax;
    try { syntax = Arch.compile(src, {}).errors.some((e) => !e.code || e.code === 'E_PARSE'); } catch (e) { syntax = true; }
    if (syntax) return { error: 'O formatador oficial só lê código sem erro de sintaxe.' };
  }
  return { text };
}

/** `repair`: afasta móveis sobrepostos, tira-os das portas etc. (só o arquivo principal, sem imports). */
export function repairSource(src) {
  return Arch.repair(src);
}

/** `finish`: mobília cômodos vazios (`furnish`) e monta a folha (`sheet`: papel, escala, cotas, quadros). */
export function finishSource(src, { only, world } = {}) {
  return Arch.finish(src, { ...(only ? { only } : {}), ...(world ? { world } : {}) });
}

const CHANGE_PT = { moved: 'movido', added: 'incluído', removed: 'removido', resized: 'redimensionado', rotated: 'girado', changed: 'alterado' };
const pt = (p) => (p && p.x != null ? `(${p.x}, ${p.y})` : '');

/** Resumo em HTML do que repair/finish vão mudar e do que não resolveram. */
export function changesHtml(res) {
  let h = '';
  const ch = res.changes || [];
  if (ch.length) {
    h += `<h4>Mudanças <span class="pill">${ch.length}</span></h4><ul class="changes">`;
    for (const c of ch) {
      const what = c.text ? `<code>${esc(c.text)}</code>` : `<code>${esc(c.id || c.statement || '')}</code> ${esc(CHANGE_PT[c.kind] || c.kind || '')}${c.from ? ` de ${pt(c.from)} para ${pt(c.to)}` : ''}`;
      h += `<li>${what}${c.reason ? `<br><span class="hint">${esc(c.reason)}</span>` : ''}</li>`;
    }
    h += '</ul>';
  } else h += '<p class="muted">Nenhuma mudança.</p>';
  const un = res.unresolved || [];
  if (un.length) {
    h += `<h4>Não resolvido <span class="pill">${un.length}</span></h4><ul class="changes">`;
    for (const u of un) h += `<li>${u.id || u.room ? `<code>${esc(u.id || u.room)}</code>: ` : ''}${esc(u.reason)}</li>`;
    h += '</ul>';
  }
  return h;
}

/** Explicação do código de diagnóstico pelo catálogo oficial (causa, correção, exemplo), ou ''. */
export function explainHtml(code) {
  const e = code && Arch.ERROR_CATALOG && Arch.ERROR_CATALOG[code];
  if (!e) return '';
  let h = `<p><strong>${esc(e.message)}</strong></p>`;
  if (e.cause) h += `<p><em>Causa:</em> ${inline(e.cause)}</p>`;
  if (e.fix) h += `<p><em>Correção:</em> ${inline(e.fix)}</p>`;
  if (e.example) h += `<pre><code>${esc(e.example)}</code></pre>`;
  return h;
}
