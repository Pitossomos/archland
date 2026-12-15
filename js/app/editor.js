// Editor de código: CodeMirror 6 (vendor/codemirror) com a linguagem ArchLang (arch-mode.js).
// Realce, números de linha, dobra de blocos, busca e substituição (Ctrl+F), desfazer/refazer,
// diagnósticos do compilador sublinhados no texto e na margem, com as correções oficiais.
import {
  EditorView, EditorState, StateEffect, StateField, Decoration, Prec, keymap, lineNumbers, highlightActiveLine,
  highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor,
  history, historyKeymap, defaultKeymap, indentWithTab, isolateHistory, bracketMatching, indentOnInput, indentUnit,
  foldGutter, foldKeymap, lintGutter, setDiagnostics, lintKeymap, search, searchKeymap, highlightSelectionMatches,
  openSearchPanel, Transaction,
} from '../../vendor/codemirror/codemirror.js';
import { archlang, PHRASES_PT } from './arch-mode.js';

/** Edições feitas pelo site (correções, formatar, inserir, renomear): um passo de desfazer cada. */
const SITE_EDIT = 'archland.site';

// destaque passageiro da linha para onde o editor pulou (diagnóstico, clique no desenho…)
const flashEffect = StateEffect.define();
const flashField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(flashEffect)) deco = e.value == null ? Decoration.none : Decoration.set([Decoration.line({ class: 'cm-flash' }).range(e.value)]);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Tema do editor sobre as cores do site (css/app.css). */
const theme = EditorView.theme({
  '&': { height: '100%', fontSize: 'var(--fs-code)', backgroundColor: 'var(--code-bg)', color: 'var(--ink)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: 'var(--lh-code)' },
  '.cm-content': { padding: '8px 0 40px', caretColor: 'var(--ink)' },
  '.cm-gutters': { backgroundColor: '#f3f1ed', color: '#a3a09a', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { backgroundColor: 'rgba(47, 111, 176, 0.05)' },
  '.cm-activeLineGutter': { backgroundColor: 'rgba(47, 111, 176, 0.10)', color: 'var(--ink)' },
  '&.cm-focused': { outline: '2px solid rgba(47, 111, 176, 0.55)', outlineOffset: '-2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'var(--sel)' },
  '.cm-selectionMatch': { backgroundColor: 'rgba(47, 111, 176, 0.12)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'rgba(26, 127, 55, 0.18)', outline: '1px solid rgba(26, 127, 55, 0.5)' },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'rgba(180, 35, 24, 0.18)' },
  '.cm-flash': { backgroundColor: 'rgba(47, 111, 176, 0.18)' },
  '.cm-tooltip': { border: '1px solid var(--line)', borderRadius: '6px', backgroundColor: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,.14)' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--mono)', maxHeight: '15em' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'rgba(47, 111, 176, 0.16)', color: 'var(--ink)' },
  '.cm-completionDetail': { color: 'var(--muted)', fontStyle: 'normal', fontFamily: 'var(--sans)', fontSize: '11px', marginLeft: '1.2em' },
  '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700' },
  '.cm-completionInfo': { padding: '6px 10px', maxWidth: '360px' },
  '.cm-diagnostic': { padding: '4px 8px 4px 6px' },
  '.cm-diagnosticText': { whiteSpace: 'pre-wrap' },
  '.cm-diagnosticSource': { fontFamily: 'var(--mono)', opacity: '0.75' },
  '.cm-diagnostic-error': { borderLeft: '4px solid var(--err)' },
  '.cm-diagnostic-warning': { borderLeft: '4px solid var(--warn)' },
  '.cm-diagnostic-info': { borderLeft: '4px solid var(--info)' },
  '.cm-diagnosticAction': { backgroundColor: 'var(--accent)', borderRadius: '4px', padding: '1px 8px', font: '12px var(--sans)' },
  '.cm-panels': { backgroundColor: '#f7f5f1', color: 'var(--ink)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
  '.cm-panel input, .cm-panel button, .cm-panel label': { fontSize: '12px' },
  '.cm-foldPlaceholder': { backgroundColor: '#ece9e2', border: '1px solid var(--line)', color: 'var(--muted)', padding: '0 4px' },
});

/**
 * Editor de código ArchLang.
 * @param {{
 *   parent: HTMLElement,
 *   onChange?: (text: string) => void,       // texto mudou (digitação ou edição do site)
 *   onCursor?: (line: number, col: number) => void,
 *   onSave?: () => void, onRun?: () => void, // Ctrl+S e Ctrl+Enter
 *   onFix?: (diag: object, fix: object) => void, // botão de correção num diagnóstico sublinhado
 *   extensions?: any[],                      // assistência de edição (assist-ui.js)
 * }} opts
 */
export class Editor {
  constructor({ parent, onChange, onCursor, onSave, onRun, onFix, extensions = [] }) {
    this.onChange = onChange || (() => {});
    this.onCursor = onCursor || (() => {});
    this.onFix = onFix || null;
    this.extensions = [
      // Ctrl+S e Ctrl+Enter antes de tudo (inclusive com a lista de sugestões aberta)
      Prec.highest(keymap.of([
        { key: 'Mod-s', preventDefault: true, run: () => { if (onSave) onSave(); return true; } },
        { key: 'Mod-Enter', preventDefault: true, run: () => { if (onRun) onRun(); return true; } },
      ])),
      ...extensions,
      lineNumbers(),
      foldGutter({ openText: '▾', closedText: '▸' }),
      lintGutter(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      indentUnit.of('  '),
      EditorState.tabSize.of(2),
      bracketMatching(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      archlang(),
      PHRASES_PT,
      flashField,
      theme,
      EditorView.contentAttributes.of({ 'aria-label': 'Código ArchLang', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
      keymap.of([...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...lintKeymap, indentWithTab]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) this.onChange(this.value);
        if (u.docChanged || u.selectionSet) this.emitCursor();
      }),
    ];
    this.view = new EditorView({ parent, state: this.makeState('') });
  }

  makeState(doc) {
    return EditorState.create({ doc, extensions: this.extensions });
  }

  get value() { return this.view.state.doc.toString(); }

  /** Troca o arquivo: texto novo, histórico de desfazer e diagnósticos zerados, rolagem no topo. */
  set value(v) {
    this.view.setState(this.makeState(v));
    this.view.scrollDOM.scrollTop = 0;
    this.view.scrollDOM.scrollLeft = 0;
    this.emitCursor();
  }

  /** Posição do cursor (offset) e trecho selecionado. */
  get selection() { const m = this.view.state.selection.main; return { from: m.from, to: m.to, head: m.head }; }

  focus() { this.view.focus(); }

  /** Abre o painel de busca e substituição (Ctrl+F). */
  openSearch() { openSearchPanel(this.view); }

  emitCursor() {
    const st = this.view.state;
    const pos = st.selection.main.head;
    const line = st.doc.lineAt(pos);
    this.onCursor(line.number, pos - line.from + 1);
  }

  /**
   * Sublinha os diagnósticos do compilador. `src` é o texto que foi compilado: se o editor já
   * mudou desde então, nada é marcado (as posições seriam de outro texto) e devolve false.
   */
  setMarks(diags, src = null) {
    if (src != null && src !== this.value) return false;
    const doc = this.view.state.doc;
    const len = doc.length;
    const clamp = (n) => Math.max(0, Math.min(len, n));
    const list = [];
    diags.forEach((d) => {
      if (d.file || d.fromModule) return; // de módulo importado: listado na aba Diagnósticos
      let from;
      let to;
      if (d.span && d.span.end >= d.span.start) {
        from = clamp(d.span.start);
        to = clamp(d.span.end);
      } else {
        const line = doc.line(Math.max(1, Math.min(doc.lines, d.line || 1)));
        from = clamp(line.from + Math.max(0, (d.col || 1) - 1));
        to = line.to;
      }
      if (to <= from) {
        if (from < len) to = from + 1;
        else if (from > 0) { from -= 1; to = len; }
      }
      const fixes = (d.fixes || []).slice(0, 3);
      list.push({
        from,
        to,
        severity: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'info',
        source: d.code || undefined,
        message: d.message + (d.hints && d.hints.length ? `\n${d.hints.join('\n')}` : ''),
        actions: this.onFix ? fixes.map((f) => ({ name: `Corrigir: ${f.title}`, apply: () => this.onFix(d, f) })) : [],
      });
    });
    this.view.dispatch(setDiagnostics(this.view.state, list));
    return true;
  }

  /** Destaca a linha por um instante. */
  flash(lineFrom) {
    this.view.dispatch({ effects: flashEffect.of(lineFrom) });
    clearTimeout(this._flashT);
    this._flashT = setTimeout(() => this.view.dispatch({ effects: flashEffect.of(null) }), 1400);
  }

  /** Vai para a linha (e coluna), rolando até ela e destacando-a brevemente. */
  goTo(line, col = 1, { focus = true } = {}) {
    const doc = this.view.state.doc;
    const l = doc.line(Math.max(1, Math.min(doc.lines, Math.round(line) || 1)));
    const indent = /^\s*/.exec(l.text)[0].length;
    const pos = l.from + (col > 1 ? Math.min(col - 1, l.length) : indent);
    this.view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    this.flash(l.from);
    if (focus) this.view.focus();
  }

  /** Seleciona [start, end), rolando até lá e destacando a linha. */
  selectRange(start, end) {
    const len = this.view.state.doc.length;
    const a = Math.max(0, Math.min(len, start));
    const b = Math.max(0, Math.min(len, end));
    this.view.dispatch({ selection: { anchor: a, head: b }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
    this.flash(this.view.state.doc.lineAt(a).from);
    this.view.focus();
  }

  /** Troca o trecho [start, end) por `text` como um passo de desfazer (Ctrl+Z). */
  replaceRange(start, end, text, { select = null } = {}) {
    const tr = {
      changes: { from: start, to: end, insert: text },
      annotations: [Transaction.userEvent.of(SITE_EDIT), isolateHistory.of('full')],
    };
    if (select) tr.selection = select;
    this.view.dispatch(tr);
  }

  /**
   * Troca um trecho por um ajuste contínuo (controle deslizante): ajustes seguidos no mesmo lugar
   * (menos de 0,5 s entre eles) viram um passo só de desfazer; o cursor não se move. Sem userEvent:
   * um evento de digitação abriria o autocompletar na posição do cursor.
   */
  adjustRange(start, end, text) {
    this.view.dispatch({ changes: { from: start, to: end, insert: text } });
  }

  /** Insere `text` numa linha nova depois de `line`, com a mesma indentação (desfazível com Ctrl+Z). */
  insertLineAfter(line, text) {
    const doc = this.view.state.doc;
    const l = doc.line(Math.max(1, Math.min(doc.lines, line)));
    const indent = /^[ \t]*/.exec(l.text)[0];
    this.replaceRange(l.to, l.to, '\n' + indent + text);
    this.goTo(l.number + 1);
  }

  /** Troca o texto todo, mexendo só no trecho que mudou (um passo de desfazer, sem pular a rolagem). */
  applyText(text) {
    const old = this.value;
    if (old === text) return;
    let a = 0;
    while (a < old.length && a < text.length && old[a] === text[a]) a++;
    let b = 0;
    while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
    this.replaceRange(a, old.length - b, text.slice(a, text.length - b));
  }

  /** Reindenta pelo nível de chaves (2 espaços): usado quando o formatador oficial não lê o código. */
  normalizeIndent() {
    let depth = 0;
    const out = this.value.split('\n').map((raw) => {
      const l = raw.trim();
      if (!l) return '';
      const code = l.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/#.*$/, '');
      const opens = (code.match(/\{/g) || []).length;
      const closes = (code.match(/\}/g) || []).length;
      const lead = /^\}/.test(code) ? 1 : 0;
      const line = '  '.repeat(Math.max(0, depth - lead)) + l;
      depth = Math.max(0, depth + opens - closes);
      return line;
    });
    this.applyText(out.join('\n'));
  }
}
