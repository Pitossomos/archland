// Assistência de edição no editor CodeMirror, com os serviços de linguagem do compilador oficial
// (funções puras em assist.js): autocompletar com a documentação de cada item, documentação ao
// passar o mouse, ajuda de assinatura, ir para a definição (F12 / Ctrl+clique), renomear (F2),
// correções rápidas (Ctrl+.) e formatador (Shift+Alt+F).
import {
  EditorView, StateField, StateEffect, showTooltip, hoverTooltip, keymap, Prec, autocompletion, startCompletion,
  closeCompletion, acceptCompletion, completionStatus, selectedCompletion,
} from '../../vendor/codemirror/codemirror.js';
import {
  KIND_PT, wordAt, wordTail, wordAround, completionsAt, mdToHtml, hoverAt, signatureAt, definitionAt, applyEdits,
  renameAt, quickFixesAt, formatSource,
} from './assist.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Tipo do compilador → ícone do CodeMirror. */
const CM_TYPE = { keyword: 'keyword', element: 'class', variable: 'variable', function: 'function', component: 'namespace', enum: 'enum' };

function box(cls, inner) {
  const d = document.createElement('div');
  d.className = cls;
  d.innerHTML = inner;
  return d;
}

/** Palavra que termina em `pos`, lida só do trecho anterior (sem copiar o documento inteiro). */
function prefixAt(state, pos) {
  const from = Math.max(0, pos - 80);
  return wordAt(state.doc.sliceString(from, pos), pos - from).prefix;
}

// ---------------------------------------------------------------- ajuda de assinatura

const closeSig = StateEffect.define();

/**
 * Assinatura da chamada sob o cursor: abre ao digitar "(" ou "," (ou ao aceitar uma função),
 * acompanha o cursor enquanto aberta e fecha com ")" , Esc ou quando o cursor sai da chamada.
 */
const sigField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(closeSig)) return null;
    if (!tr.docChanged && !tr.selection) return value;
    let open = value != null;
    if (tr.docChanged && (tr.isUserEvent('input.type') || tr.isUserEvent('input.complete'))) {
      let typed = '';
      tr.changes.iterChanges((fa, ta, fb, tb, ins) => { typed += ins.toString(); });
      const last = typed.slice(-1);
      if (last === '(' || last === ',') open = true;
      else if (last === ')') open = false;
    }
    if (!open) return null;
    const pos = tr.state.selection.main.head;
    const s = signatureAt(tr.state.doc.toString(), pos);
    return s ? { pos, html: s.html } : null;
  },
  provide: (f) => showTooltip.from(f, (v) => (v ? {
    pos: v.pos,
    above: true,
    create: () => ({ dom: box('arch-sig', `<code>${v.html}</code>`) }),
  } : null)),
});

// ---------------------------------------------------------------- assistência

/**
 * Liga a assistência ao editor.
 * @param {{ toast: (m: string) => void, world: () => object|null }} deps
 * Uso: `const assist = new EditorAssist(deps); const editor = new Editor({ extensions: assist.extensions() });
 * assist.attach(editor);`
 */
export class EditorAssist {
  constructor(deps) {
    this.deps = deps;
    this.editor = null;
    this.pendingFix = null; // correções rápidas a mostrar na lista de sugestões (Ctrl+.)
    this.askedAt = -1; // posição do último Ctrl+Espaço (o aviso "sem sugestões" vale só para ele)
  }

  attach(editor) { this.editor = editor; }

  get view() { return this.editor.view; }

  extensions() {
    // Enter/Tab: com a sugestão igual ao que já foi digitado, seguem para o editor (nova linha, indentação)
    const acceptKey = (key) => (view) => {
      if (completionStatus(view.state) !== 'active') return false;
      const sel = selectedCompletion(view.state);
      if (sel && sel.type !== 'text' && sel.label === prefixAt(view.state, view.state.selection.main.head)) {
        closeCompletion(view);
        return false;
      }
      return key === 'Tab' ? acceptCompletion(view) : false;
    };
    return [
      Prec.highest(keymap.of([
        { key: 'Enter', run: acceptKey('Enter') },
        { key: 'Tab', run: acceptKey('Tab') },
        {
          key: 'Ctrl-Space',
          run: (view) => { this.askedAt = view.state.selection.main.head; startCompletion(view); return true; },
        },
      ])),
      autocompletion({
        override: [(ctx) => this.source(ctx)],
        maxRenderedOptions: 80,
        optionClass: (c) => (c.type === 'text' ? 'arch-fix-option' : ''),
      }),
      sigField,
      hoverTooltip((view, pos) => this.hover(view, pos), { hoverTime: 450 }),
      keymap.of([
        { key: 'F12', preventDefault: true, run: () => { this.goToDefinition(); return true; } },
        { key: 'F2', preventDefault: true, run: () => { this.rename(); return true; } },
        { key: 'Mod-.', preventDefault: true, run: () => { this.quickFix(); return true; } },
        { key: 'Shift-Alt-f', preventDefault: true, run: () => { this.format(); return true; } },
        {
          key: 'Escape',
          run: (view) => {
            if (!view.state.field(sigField, false)) return false;
            view.dispatch({ effects: closeSig.of(null) });
            return true;
          },
        },
      ]),
      EditorView.domEventHandlers({
        mousedown: (e, view) => {
          // Ctrl+clique (Cmd no Mac): vai à definição, em vez de criar mais um cursor
          if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return false;
          const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
          if (pos == null) return false;
          e.preventDefault();
          view.dispatch({ selection: { anchor: pos } });
          this.goToDefinition();
          return true;
        },
        blur: (e, view) => {
          setTimeout(() => {
            if (!view.hasFocus && view.state.field(sigField, false)) view.dispatch({ effects: closeSig.of(null) });
          }, 150);
          return false;
        },
      }),
    ];
  }

  // ---- autocompletar (e a lista de correções rápidas, que usa a mesma interface)
  source(ctx) {
    const doc = ctx.state.doc.toString();
    const pos = ctx.pos;
    const pf = this.pendingFix;
    if (pf) {
      this.pendingFix = null;
      if (ctx.explicit && pf.pos === pos && pf.doc === doc) return this.fixResult(pf, pos);
    }
    const asked = ctx.explicit && this.askedAt === pos;
    this.askedAt = -1;
    const res = completionsAt(doc, pos);
    // ao digitar um nome novo (id=…, let …, component …) as sugestões só atrapalham
    if (!ctx.explicit && /(?:\bid\s*=|\b(?:let|component|for)\s+)$/.test(doc.slice(Math.max(0, res.from - 40), res.from))) return null;
    if (!res.items.length || (!ctx.explicit && !res.prefix)) {
      if (asked) this.deps.toast('Sem sugestões aqui.');
      return null;
    }
    const tail = wordTail(doc, pos);
    const next = doc[pos + tail.length];
    const p = res.prefix.toLowerCase();
    return {
      from: res.from,
      to: pos + tail.length, // troca a palavra inteira, também o que está depois do cursor
      filter: false, // completionsAt já filtrou e ordenou (primeiro quem começa com o que foi digitado)
      options: res.items.map((it) => ({
        label: it.label,
        type: CM_TYPE[it.kind] || 'text',
        detail: KIND_PT[it.kind] || it.kind || '',
        info: it.detail || it.doc
          ? () => box('arch-doc', (it.detail ? `<pre><code>${esc(it.detail)}</code></pre>` : '') + (it.doc ? mdToHtml(it.doc) : ''))
          : undefined,
        apply: it.kind === 'function' && next !== '(' ? `${it.label}(` : undefined,
      })),
      getMatch: (c) => {
        if (!p) return [];
        const l = c.label.toLowerCase();
        const i = l.startsWith(p) ? 0 : l.indexOf(p);
        return i >= 0 ? [i, i + p.length] : [];
      },
    };
  }

  fixResult(pf, pos) {
    return {
      from: pos,
      to: pos,
      filter: false,
      options: pf.fixes.map((f) => ({
        label: f.title,
        type: 'text',
        detail: f.preferred ? 'preferida' : f.code || '',
        boost: f.preferred ? 1 : 0,
        info: f.message ? () => box('arch-doc', `<p><code>${esc(f.code)}</code> — ${esc(f.message)}</p>`) : undefined,
        apply: (view) => {
          closeCompletion(view);
          if (view.state.doc.toString() !== pf.doc) { this.deps.toast('O código mudou: peça as correções de novo (Ctrl+.).'); return; }
          this.applyText(applyEdits(pf.doc, f.edits), `Correção aplicada: ${f.title}`);
        },
      })),
    };
  }

  // ---- documentação ao passar o mouse
  hover(view, pos) {
    const h = hoverAt(view.state.doc.toString(), pos);
    if (!h) return null;
    return {
      pos: h.span ? h.span.start : pos,
      end: h.span ? h.span.end : pos,
      above: false,
      create: () => ({ dom: box('arch-doc arch-hover', h.html) }),
    };
  }

  // ---- navegação e refatoração
  goToDefinition() {
    const d = definitionAt(this.editor.value, this.view.state.selection.main.head);
    if (!d) { this.deps.toast('Definição não encontrada para o nome sob o cursor.'); return; }
    this.editor.selectRange(d.start, d.end);
  }

  rename() {
    const src = this.editor.value;
    const head = this.view.state.selection.main.head;
    const w = wordAround(src, head);
    if (!w) { this.deps.toast('Ponha o cursor num nome para renomear.'); return; }
    const name = prompt(`Novo nome para “${w.word}”:`, w.word);
    this.editor.focus();
    if (!name || name.trim() === w.word) return;
    if (this.editor.value !== src) { this.deps.toast('O código mudou: tente de novo.'); return; }
    const r = renameAt(src, head, name.trim(), this.deps.world());
    if (r.error) { this.deps.toast(r.error); return; }
    this.applyText(r.text, `“${r.from}” renomeado para “${name.trim()}” (${r.count} ${r.count === 1 ? 'ocorrência' : 'ocorrências'}).`);
  }

  quickFix() {
    const st = this.view.state;
    const { from, to, head } = st.selection.main;
    const doc = st.doc.toString();
    const fixes = quickFixesAt(doc, from, to);
    if (!fixes.length) { this.deps.toast('Nenhuma correção automática para este trecho.'); return; }
    this.pendingFix = { pos: head, doc, fixes };
    startCompletion(this.view);
  }

  format() {
    const before = this.editor.value;
    const r = formatSource(before);
    if (r.error) {
      // com erro de sintaxe o formatador oficial não lê o código: só reindenta pelas chaves
      this.editor.normalizeIndent();
      this.deps.toast(this.editor.value === before
        ? 'O código tem erro de sintaxe: o formatador oficial só roda sem erros.'
        : 'O código tem erro de sintaxe: só a indentação foi ajustada. Ctrl+Z desfaz.');
      return;
    }
    if (r.text === before) { this.deps.toast('O código já está formatado.'); return; }
    this.applyText(r.text, 'Código formatado (formatador oficial). Ctrl+Z desfaz.');
  }

  /** Troca o texto todo como um só passo de desfazer. */
  applyText(text, msg) {
    this.editor.applyText(text);
    if (msg) this.deps.toast(msg);
  }
}
