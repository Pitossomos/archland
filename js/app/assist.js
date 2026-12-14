// Assistência de edição com os serviços de linguagem do compilador oficial: autocompletar,
// documentação ao passar o mouse, ajuda de assinatura, ir para a definição, renomear, correções
// rápidas, formatador, repair/finish e explicação dos códigos de diagnóstico.
// As funções do início são puras (testadas no Node); EditorAssist liga tudo ao editor.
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

// ---------------------------------------------------------------- interface

/**
 * Liga a assistência ao editor (textarea sobre o realce).
 * @param {import('./editor.js').Editor} editor
 * @param {{ toast: (m: string) => void, world: () => object|null }} deps
 */
export class EditorAssist {
  constructor(editor, deps) {
    this.ed = editor;
    this.ta = editor.ta;
    this.deps = deps;
    const wrap = this.ta.parentElement;
    this.pop = Object.assign(document.createElement('div'), { className: 'assist-pop', hidden: true });
    this.pop.setAttribute('role', 'listbox');
    this.doc = Object.assign(document.createElement('div'), { className: 'assist-doc', hidden: true });
    this.tip = Object.assign(document.createElement('div'), { className: 'assist-tip', hidden: true });
    this.sig = Object.assign(document.createElement('div'), { className: 'assist-sig', hidden: true });
    wrap.append(this.pop, this.doc, this.tip, this.sig);
    this.menu = null; // {kind: 'complete'|'fix', items, sel, from}
    editor.keyHook = (e) => this.onKey(e);
    this.ta.addEventListener('input', (e) => this.onInput(e));
    this.ta.addEventListener('scroll', () => { this.close(); this.hideTip(); this.hideSig(); });
    this.ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== this.ta) { this.close(); this.hideSig(); } }, 120));
    this.ta.addEventListener('mousemove', (e) => this.onMouse(e));
    this.ta.addEventListener('mouseleave', () => { clearTimeout(this.hoverT); this.hideTip(); });
    this.ta.addEventListener('click', (e) => {
      this.close();
      if (e.ctrlKey || e.metaKey) this.goToDefinition();
      else this.updateSig();
    });
    for (const el of [this.pop, this.doc]) el.addEventListener('mousedown', (e) => e.preventDefault()); // mantém o foco no editor
    this.pop.addEventListener('click', (e) => {
      const row = e.target.closest('[data-i]');
      if (row) { this.menu.sel = +row.dataset.i; this.accept(); }
    });
  }

  // ---- geometria (fonte monoespaçada)
  metrics() {
    const cs = getComputedStyle(this.ta);
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if (this._font !== font) {
      const c = document.createElement('canvas').getContext('2d');
      c.font = font;
      this._cw = c.measureText('0'.repeat(50)).width / 50 || 8;
      this._font = font;
    }
    return {
      cw: this._cw,
      lh: parseFloat(cs.lineHeight) || 20,
      padL: parseFloat(cs.paddingLeft) || 0,
      padT: parseFloat(cs.paddingTop) || 0,
      tab: parseInt(cs.tabSize, 10) || 2,
    };
  }

  /** Posição (px, relativa ao editor) do início do caractere em `offset`. */
  coordsOf(offset) {
    const m = this.metrics();
    const src = this.ta.value;
    const ls = src.lastIndexOf('\n', offset - 1) + 1;
    let line = 0;
    for (let i = src.indexOf('\n'); i >= 0 && i < ls; i = src.indexOf('\n', i + 1)) line++;
    let col = 0;
    for (const ch of src.slice(ls, offset)) col = ch === '\t' ? col + m.tab - (col % m.tab) : col + 1;
    return { x: m.padL + col * m.cw - this.ta.scrollLeft, y: m.padT + line * m.lh - this.ta.scrollTop, lh: m.lh };
  }

  /** Offset do caractere sob o ponteiro, ou -1 fora do texto. */
  offsetAt(clientX, clientY) {
    const m = this.metrics();
    const r = this.ta.getBoundingClientRect();
    const x = clientX - r.left + this.ta.scrollLeft - m.padL;
    const y = clientY - r.top + this.ta.scrollTop - m.padT;
    if (x < 0 || y < 0) return -1;
    const lines = this.ta.value.split('\n');
    const line = Math.floor(y / m.lh);
    if (line >= lines.length) return -1;
    const target = Math.floor(x / m.cw);
    let col = 0;
    let idx = 0;
    const text = lines[line];
    for (; idx < text.length; idx++) {
      const w = text[idx] === '\t' ? m.tab - (col % m.tab) : 1;
      if (target < col + w) break;
      col += w;
    }
    if (idx >= text.length) return -1;
    let off = 0;
    for (let i = 0; i < line; i++) off += lines[i].length + 1;
    return off + idx;
  }

  place(el, x, y, below = true) {
    el.hidden = false;
    const wrap = this.ta.parentElement;
    const maxX = wrap.clientWidth - el.offsetWidth - 4;
    el.style.left = `${Math.max(4, Math.min(x, maxX))}px`;
    let top = below ? y : y - el.offsetHeight;
    if (below && top + el.offsetHeight > wrap.clientHeight - 4) top = Math.max(4, y - el.offsetHeight - 24);
    el.style.top = `${Math.max(2, top)}px`;
  }

  // ---- teclado
  onKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (this.menu) {
      const n = this.menu.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.menu.sel = (this.menu.sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        this.renderMenu();
        return true;
      }
      if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        this.menu.sel = Math.max(0, Math.min(n - 1, this.menu.sel + (e.key === 'PageDown' ? 8 : -8)));
        this.renderMenu();
        return true;
      }
      if (e.key === 'Escape') { e.preventDefault(); this.close(); return true; }
      if (e.key === 'Enter' || e.key === 'Tab') {
        const it = this.menu.items[this.menu.sel];
        // Ctrl+Enter compila; Shift/Alt+Enter e o nome já digitado por inteiro seguem para o editor
        if (mod || e.shiftKey || e.altKey || (this.menu.kind === 'complete' && it && it.label === this.menu.prefix)) {
          this.close();
          return false;
        }
        e.preventDefault();
        this.accept();
        return true;
      }
      if (/^Arrow(Left|Right)$|^Home$|^End$/.test(e.key)) this.close(); // o cursor sai da palavra
    }
    if (e.key === 'Escape' && (!this.sig.hidden || !this.tip.hidden)) { this.hideSig(); this.hideTip(); return true; }
    if (mod && (e.key === ' ' || e.code === 'Space')) { e.preventDefault(); this.complete(true); return true; }
    if (mod && e.key === '.') { e.preventDefault(); this.quickFix(); return true; }
    if (e.key === 'F12') { e.preventDefault(); this.goToDefinition(); return true; }
    if (e.key === 'F2') { e.preventDefault(); this.rename(); return true; }
    if (e.shiftKey && e.altKey && (e.key === 'F' || e.key === 'f' || e.code === 'KeyF')) { e.preventDefault(); this.format(); return true; }
    if (!mod && /^Arrow|^Home$|^End$/.test(e.key)) setTimeout(() => this.updateSig(), 0);
    return false;
  }

  onInput(e) {
    this.hideTip();
    if (this.ed.programmatic) { this.close(); return; } // edições do próprio site (correções, formatar…)
    const typed = e.inputType === 'insertText' && typeof e.data === 'string' && e.data.length === 1 ? e.data : '';
    const caret = this.ta.selectionStart;
    const collapsed = caret === this.ta.selectionEnd;
    if (this.menu && this.menu.kind === 'complete') {
      if (collapsed && wordAt(this.ta.value, caret).prefix) this.complete(false);
      else this.close();
    } else if (this.menu) this.close();
    else if (typed && collapsed && /[A-Za-z_À-ɏ]/.test(typed) && contextAt(this.ta.value, caret) === 'code') this.complete(false);
    if (typed === '(' || typed === ',') this.updateSig(true);
    else if (typed === ')') this.hideSig();
    else if (!this.sig.hidden) this.updateSig();
  }

  // ---- autocompletar
  complete(manual) {
    const caret = this.ta.selectionStart;
    const res = completionsAt(this.ta.value, caret);
    if (!res.items.length || (!manual && !res.prefix)) {
      this.close();
      if (manual) this.deps.toast('Sem sugestões aqui.');
      return;
    }
    const keep = this.menu && this.menu.kind === 'complete' ? this.menu.items[this.menu.sel]?.label : null;
    const sel = Math.max(0, res.items.findIndex((it) => it.label === keep));
    this.menu = { kind: 'complete', items: res.items, sel, from: res.from, prefix: res.prefix };
    this.renderMenu();
  }

  renderMenu() {
    const m = this.menu;
    if (!m) return;
    const n = m.prefix ? m.prefix.length : 0;
    this.pop.innerHTML = m.items.map((it, i) => {
      const label = m.kind === 'complete' && n && it.label.toLowerCase().startsWith(m.prefix.toLowerCase())
        ? `<b>${esc(it.label.slice(0, n))}</b>${esc(it.label.slice(n))}` : esc(it.label);
      const kind = m.kind === 'complete' ? KIND_PT[it.kind] || it.kind : it.preferred ? 'preferida' : it.code;
      return `<div class="opt${i === m.sel ? ' sel' : ''}" role="option" data-i="${i}"${i === m.sel ? ' aria-selected="true"' : ''}><span class="lbl">${label}</span><span class="kind">${esc(kind)}</span></div>`;
    }).join('');
    const at = this.coordsOf(m.kind === 'complete' ? m.from : this.ta.selectionStart);
    this.place(this.pop, at.x, at.y + at.lh);
    const cur = this.pop.children[m.sel];
    if (cur) cur.scrollIntoView({ block: 'nearest' });
    // documentação do item escolhido, ao lado da lista
    const it = m.items[m.sel];
    const doc = m.kind === 'complete'
      ? (it.detail ? `<pre><code>${esc(it.detail)}</code></pre>` : '') + (it.doc ? mdToHtml(it.doc) : '')
      : it.message ? `<p><span class="code">${esc(it.code)}</span> — ${esc(it.message)}</p>` : '';
    if (doc) {
      this.doc.innerHTML = doc;
      this.doc.hidden = false;
      const wrap = this.ta.parentElement;
      const left = parseFloat(this.pop.style.left);
      const top = parseFloat(this.pop.style.top);
      const right = left + this.pop.offsetWidth + 4;
      if (right + this.doc.offsetWidth <= wrap.clientWidth - 4) this.place(this.doc, right, top);
      else if (top + this.pop.offsetHeight + 4 + this.doc.offsetHeight <= wrap.clientHeight - 4) {
        // sem espaço à direita: logo abaixo da lista
        this.doc.style.left = `${Math.max(4, Math.min(left, wrap.clientWidth - this.doc.offsetWidth - 4))}px`;
        this.doc.style.top = `${top + this.pop.offsetHeight + 4}px`;
      } else this.doc.hidden = true;
    } else this.doc.hidden = true;
  }

  accept() {
    const m = this.menu;
    if (!m) return;
    const it = m.items[m.sel];
    this.close();
    if (!it) return;
    if (m.kind === 'complete') {
      const caret = this.ta.selectionStart;
      if (caret !== this.ta.selectionEnd || wordAt(this.ta.value, caret).from !== m.from) return; // o cursor saiu da palavra
      const tail = wordTail(this.ta.value, caret);
      const text = it.kind === 'function' && this.ta.value[caret + tail.length] !== '(' ? `${it.label}(` : it.label;
      this.ed.replaceRange(m.from, caret + tail.length, text);
      if (it.kind === 'function') this.updateSig(true);
    } else {
      this.applyText(applyEdits(this.ta.value, it.edits), `Correção aplicada: ${it.title}`);
    }
  }

  close() {
    this.menu = null;
    this.pop.hidden = true;
    this.doc.hidden = true;
  }

  // ---- assinatura
  updateSig(open = false) {
    if (!open && this.sig.hidden) return;
    const caret = this.ta.selectionStart;
    const s = signatureAt(this.ta.value, caret);
    if (!s) { this.hideSig(); return; }
    this.sig.innerHTML = `<code>${s.html}</code>`;
    const at = this.coordsOf(caret);
    this.place(this.sig, at.x, at.y - 2, false);
  }

  hideSig() { this.sig.hidden = true; }

  // ---- documentação ao passar o mouse
  onMouse(e) {
    clearTimeout(this.hoverT);
    if (this.menu) return;
    const x = e.clientX;
    const y = e.clientY;
    this.hoverT = setTimeout(() => {
      const off = this.offsetAt(x, y);
      if (off < 0) { this.hideTip(); return; }
      if (this.tipSpan && off >= this.tipSpan.start && off < this.tipSpan.end) return;
      const h = hoverAt(this.ta.value, off);
      if (!h) { this.hideTip(); return; }
      this.tipSpan = h.span;
      this.tip.innerHTML = h.html;
      const at = this.coordsOf(h.span ? h.span.start : off);
      this.place(this.tip, at.x, at.y + at.lh);
    }, 450);
  }

  hideTip() { this.tip.hidden = true; this.tipSpan = null; }

  // ---- navegação e refatoração
  goToDefinition() {
    const d = definitionAt(this.ta.value, this.ta.selectionStart);
    if (!d) { this.deps.toast('Definição não encontrada para o nome sob o cursor.'); return; }
    this.ed.selectRange(d.start, d.end);
  }

  rename() {
    const src = this.ta.value;
    const w = wordAround(src, this.ta.selectionStart);
    if (!w) { this.deps.toast('Ponha o cursor num nome para renomear.'); return; }
    const name = prompt(`Novo nome para “${w.word}”:`, w.word);
    if (!name || name === w.word) return;
    const r = renameAt(src, this.ta.selectionStart, name.trim(), this.deps.world());
    if (r.error) { this.deps.toast(r.error); return; }
    this.applyText(r.text, `“${r.from}” renomeado para “${name.trim()}” (${r.count} ${r.count === 1 ? 'ocorrência' : 'ocorrências'}).`);
  }

  quickFix() {
    const { selectionStart: s, selectionEnd: e } = this.ta;
    const fixes = quickFixesAt(this.ta.value, s, e);
    if (!fixes.length) { this.deps.toast('Nenhuma correção automática para este trecho.'); return; }
    this.menu = { kind: 'fix', items: fixes.map((f) => ({ ...f, label: f.title })), sel: Math.max(0, fixes.findIndex((f) => f.preferred)), from: s, prefix: '' };
    this.renderMenu();
  }

  format() {
    const r = formatSource(this.ta.value);
    if (r.error) {
      // com erro de sintaxe o formatador oficial não lê o código: só reindenta pelas chaves
      const before = this.ta.value;
      this.ed.normalizeIndent();
      this.deps.toast(this.ta.value === before
        ? 'O código tem erro de sintaxe: o formatador oficial só roda sem erros.'
        : 'O código tem erro de sintaxe: só a indentação foi ajustada. Ctrl+Z desfaz.');
      return;
    }
    if (r.text === this.ta.value) { this.deps.toast('O código já está formatado.'); return; }
    this.applyText(r.text, 'Código formatado (formatador oficial). Ctrl+Z desfaz.');
  }

  /** Troca o texto todo como uma só edição desfazível. */
  applyText(text, msg) {
    this.ed.applyText(text);
    if (msg) this.deps.toast(msg);
  }
}
