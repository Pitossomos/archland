// Ponto de entrada do pacote do editor (CodeMirror 6) que scripts/vendor-libs.mjs empacota em
// vendor/codemirror/codemirror.js. Exporta só o que o site usa.
export {
  EditorState, EditorSelection, StateField, StateEffect, Prec, Compartment, Annotation, Transaction,
  RangeSetBuilder, Text, ChangeSet,
} from '@codemirror/state';
export {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars,
  drawSelection, dropCursor, rectangularSelection, crosshairCursor, hoverTooltip, showTooltip, tooltips,
  Decoration, ViewPlugin, WidgetType, gutter, GutterMarker,
} from '@codemirror/view';
export {
  defaultKeymap, history, historyKeymap, indentWithTab, toggleComment, undo, redo, undoDepth, redoDepth,
  selectAll, insertNewlineAndIndent, isolateHistory,
} from '@codemirror/commands';
export {
  StreamLanguage, LanguageSupport, syntaxHighlighting, HighlightStyle, bracketMatching, indentOnInput,
  indentUnit, codeFolding, foldGutter, foldKeymap, foldService, getIndentUnit, StringStream, foldable, foldEffect,
} from '@codemirror/language';
export {
  autocompletion, completionKeymap, startCompletion, closeCompletion, acceptCompletion, completionStatus,
  currentCompletions, selectedCompletion, insertCompletionText,
} from '@codemirror/autocomplete';
export {
  lintGutter, setDiagnostics, lintKeymap, openLintPanel, closeLintPanel, forEachDiagnostic, diagnosticCount,
} from '@codemirror/lint';
export {
  search, searchKeymap, highlightSelectionMatches, openSearchPanel, closeSearchPanel, gotoLine,
} from '@codemirror/search';
export { tags } from '@lezer/highlight';
