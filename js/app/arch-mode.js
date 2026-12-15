// Suporte à linguagem ArchLang no editor CodeMirror 6: realce de sintaxe (tokenizador por linha),
// indentação pelas chaves, dobra de blocos { … } e textos da interface do editor em português.
// O vocabulário segue o modo do playground oficial (MIT, Chan Meng), mais as palavras de language.js.
import {
  StreamLanguage, LanguageSupport, HighlightStyle, syntaxHighlighting, foldService, EditorState, tags as t,
} from '../../vendor/codemirror/codemirror.js';
import { STATEMENT_KEYWORDS, CLAUSE_WORDS, BUILTINS } from './language.js';

// ---------------------------------------------------------------- vocabulário

/** Palavras de controle (estrutura do arquivo). */
const CONTROL = new Set(['plan', 'component', 'let', 'theme', 'title', 'style', 'import', 'for', 'if', 'while', 'else', 'set', 'strip', 'level', 'zone', 'place', 'axes', 'schedule', 'legend', 'site', 'notes', 'keep', 'in']);
/** Elementos desenhados. */
const ELEMENT = new Set(['wall', 'room', 'door', 'window', 'opening', 'furniture', 'dim', 'column', 'stair', 'elevator', 'escalator', 'roof', 'void', 'outdoor', 'fence', 'walls', 'section', 'route']);
/** Valores enumerados (lados, usos, tipos, papéis…). */
const ENUM = new Set(['up', 'down', 'left', 'right', 'inward', 'outward', 'mm', 'cm', 'm', 'top', 'middle', 'bottom', 'center', 'corner', 'centered', 'start', 'end', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'auto', 'overall', 'rooms', 'openings', 'all', 'net', 'sizes', 'cw', 'ccw', 'major', 'hinged', 'sliding', 'barn', 'bifold', 'pocket', 'double', 'glazed_sliding', 'casement', 'tilt', 'tilt_turn', 'A4', 'A3', 'A2', 'A1', 'A0', 'landscape', 'portrait', 'hidden', 'living', 'kitchen', 'dining', 'bedroom', 'bath', 'wc', 'hall', 'circulation', 'storage', 'utility', 'office', 'entry', 'south', 'east', 'west', 'none', 'front', 'sides', 'lawn', 'planting', 'paving', 'deck', 'gravel', 'water', 'driveway', 'patio', 'balcony', 'sand', 'soil', 'picket', 'panel', 'post', 'garage', 'hard', 'soft', 'advisory', 'existing', 'demolish', 'new', 'ped', 'veh', 'fire', 'service', 'exterior', 'partition']);
const BOOL = new Set(['true', 'false']);
const FUNCS = new Set(BUILTINS.filter((w) => !BOOL.has(w)));
/** Atributos e cláusulas: o resto do vocabulário conhecido. */
const ATTR = new Set([...STATEMENT_KEYWORDS, ...CLAUSE_WORDS].filter((w) => !CONTROL.has(w) && !ELEMENT.has(w) && !ENUM.has(w) && !BOOL.has(w) && !FUNCS.has(w)));

/** Classe de realce de uma palavra (nome de tag do CodeMirror), sem contexto. */
export function wordClass(word) {
  if (CONTROL.has(word)) return 'keyword';
  if (ELEMENT.has(word)) return 'typeName';
  if (BOOL.has(word)) return 'bool';
  if (FUNCS.has(word)) return 'variableName.standard';
  if (ATTR.has(word)) return 'propertyName';
  if (ENUM.has(word)) return 'atom';
  return 'variableName';
}

const OPEN = '{[(';
const CLOSE = '}])';
const NUM = /^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?(?:mm|cm|m|ft(?:(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)in)?|in)?/;
const DIM = new RegExp(`^${NUM.source.slice(1)}x${NUM.source.slice(1)}`);

// ---------------------------------------------------------------- tokenizador

/**
 * Tokenizador por linha. Estado: profundidade de chaves/colchetes/parênteses no código (para a
 * indentação), texto aberto (`str`) e profundidade da interpolação `{…}` dentro do texto (`interp`),
 * que é código. Um texto não atravessa linhas: o fim da linha o fecha.
 */
export const archStreamParser = {
  name: 'archlang',
  startState: () => ({ depth: 0, str: false, interp: 0, afterId: false }),
  copyState: (s) => ({ ...s }),
  languageData: {
    commentTokens: { line: '#' },
    indentOnInput: /^\s*[}\])]$/,
  },
  token(stream, state) {
    if (stream.sol()) { state.str = false; state.interp = 0; state.afterId = false; } // texto não atravessa linhas
    // dentro de um texto (fora da interpolação)
    if (state.str && state.interp === 0) {
      if (stream.peek() === '{') { stream.next(); state.interp = 1; return 'string.special'; }
      while (!stream.eol()) {
        const ch = stream.peek();
        if (ch === '\\') { stream.next(); stream.next(); continue; }
        if (ch === '"') { stream.next(); state.str = false; return 'string'; }
        if (ch === '{') return 'string';
        stream.next();
      }
      state.str = false;
      return 'string';
    }
    if (stream.eatSpace()) return null;
    const inInterp = state.str && state.interp > 0;
    if (!inInterp && stream.match(/^#.*/)) return 'comment';
    const ch = stream.peek();
    if (ch === '"' && inInterp) {
      // texto dentro da interpolação ("{f("a}")}"): vai até a aspa que o fecha, sem interpolação própria
      stream.next();
      while (!stream.eol()) { const c = stream.next(); if (c === '\\') stream.next(); else if (c === '"') break; }
      return 'string';
    }
    if (ch === '"') { stream.next(); state.str = true; state.interp = 0; state.afterId = false; return 'string'; }
    if (stream.match(DIM) || stream.match(NUM)) { state.afterId = false; return 'number'; }
    if (stream.match(/^(->|==|!=|<=|>=|&&|\|\||\.\.)/)) { state.afterId = false; return 'operator'; }
    if (ch && OPEN.includes(ch)) {
      stream.next();
      if (inInterp) { if (ch === '{') state.interp++; } else state.depth++;
      state.afterId = false;
      return ch === '{' ? 'brace' : ch === '[' ? 'squareBracket' : 'paren';
    }
    if (ch && CLOSE.includes(ch)) {
      stream.next();
      if (inInterp && ch === '}') {
        state.interp--;
        if (state.interp === 0) return 'string.special';
      } else if (!inInterp) state.depth = Math.max(0, state.depth - 1);
      state.afterId = false;
      return ch === '}' ? 'brace' : ch === ']' ? 'squareBracket' : 'paren';
    }
    if (ch === '=') {
      stream.next();
      return 'operator'; // mantém afterId: "id = nome"
    }
    if (stream.match(/^[+\-*/%:,<>!.]/)) { state.afterId = false; return 'operator'; }
    const w = stream.match(/^[A-Za-z_À-ɏ][A-Za-z0-9_À-ɏ]*(?:-(?:of|left|right)\b)?/);
    if (w) {
      const word = w[0];
      if (state.afterId) { state.afterId = false; return 'labelName'; }
      if (word === 'id' && /^\s*=/.test(stream.string.slice(stream.pos))) { state.afterId = true; return 'propertyName'; }
      return wordClass(word);
    }
    stream.next();
    state.afterId = false;
    return null;
  },
  indent(state, textAfter, cx) {
    if (state.str) return null;
    const closing = /^\s*[}\])]/.test(textAfter) ? 1 : 0;
    return Math.max(0, state.depth - closing) * cx.unit;
  },
};

export const archLanguage = StreamLanguage.define(archStreamParser);

// ---------------------------------------------------------------- dobra de blocos

/** Fim (índice da aspa de fechamento) de um texto aninhado numa interpolação que começa em `i`. */
function skipInner(text, i) {
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') j++;
    else if (c === '"') return j;
    else if (c === '\n') return j - 1;
  }
  return text.length;
}

/**
 * Fim do bloco aberto pelo `{` em `open` (offset do `}` correspondente), ignorando textos e
 * comentários; -1 se não fechar. Puro (testado no Node).
 */
export function matchBrace(text, open) {
  let depth = 0;
  let str = false;
  let interp = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (str) {
      if (interp > 0) {
        if (c === '"') i = skipInner(text, i);
        else if (c === '{') interp++;
        else if (c === '}') interp--;
        else if (c === '\n') { str = false; interp = 0; }
      } else if (c === '\\') i++;
      else if (c === '"' || c === '\n') str = false;
      else if (c === '{') interp = 1;
      continue;
    }
    if (c === '#') { const nl = text.indexOf('\n', i); if (nl < 0) return -1; i = nl; continue; }
    if (c === '"') { str = true; interp = 0; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** Bloco dobrável que começa na linha [lineStart, lineEnd): `{` de código no fim da linha até o `}` correspondente. */
export function foldRangeAt(text, lineStart, lineEnd) {
  // última "{" de código da linha, seguida só de espaços ou de comentário
  let str = false;
  let interp = 0;
  let open = -1;
  for (let i = lineStart; i < lineEnd; i++) {
    const c = text[i];
    if (str) {
      if (interp > 0) {
        if (c === '"') i = skipInner(text, i);
        else if (c === '{') interp++;
        else if (c === '}') interp--;
      } else if (c === '\\') i++;
      else if (c === '"') str = false;
      else if (c === '{') interp = 1;
      continue;
    }
    if (c === '#') break;
    if (c === '"') { str = true; interp = 0; open = -1; continue; }
    if (c === '{') open = i;
    else if (!/\s/.test(c)) open = -1;
  }
  if (open < 0 || str) return null;
  const close = matchBrace(text, open);
  if (close < 0) return null;
  const closeLineStart = text.lastIndexOf('\n', close - 1) + 1;
  if (closeLineStart <= lineEnd) return null; // abre e fecha na mesma linha
  return { from: open + 1, to: close };
}

const archFold = foldService.of((state, lineStart, lineEnd) => {
  const doc = state.doc;
  // só linhas com "{" (o resto do bloco é lido apenas para elas)
  if (!doc.sliceString(lineStart, lineEnd).includes('{')) return null;
  if (!foldRangeAt(doc.sliceString(lineStart, lineEnd) + '\n}', 0, lineEnd - lineStart)) return null;
  // procura o fim num trecho razoável depois da linha (blocos muito longos: até 200 mil caracteres)
  const text = doc.sliceString(lineStart, Math.min(doc.length, lineStart + 200000));
  const r = foldRangeAt(text, 0, lineEnd - lineStart);
  return r ? { from: lineStart + r.from, to: lineStart + r.to } : null;
});

// ---------------------------------------------------------------- realce

export const archHighlight = HighlightStyle.define([
  { tag: t.comment, color: '#6b7280', fontStyle: 'italic' },
  { tag: t.keyword, color: '#6b3ae0', fontWeight: '600' },
  { tag: t.typeName, color: '#1d4ed8', fontWeight: '600' },
  { tag: t.propertyName, color: '#14602a' },
  { tag: t.atom, color: '#0b57d0' },
  { tag: t.bool, color: '#0b57d0' },
  { tag: t.number, color: '#b3541e' },
  { tag: t.string, color: '#8a5a00' },
  { tag: t.special(t.string), color: '#7a3e9d', fontWeight: '600' },
  { tag: t.labelName, color: '#0e7490', fontWeight: '600' },
  { tag: t.standard(t.variableName), color: '#be185d' },
  { tag: [t.operator, t.paren, t.squareBracket, t.brace], color: '#4b5563' },
]);

/** Linguagem ArchLang completa para o editor: realce, indentação e dobra. */
export function archlang() {
  return new LanguageSupport(archLanguage, [syntaxHighlighting(archHighlight), archFold]);
}

// ---------------------------------------------------------------- textos da interface

/** Textos do CodeMirror (busca, ir para linha, diagnósticos, dobra) em português. */
export const PHRASES_PT = EditorState.phrases.of({
  Find: 'Procurar',
  Replace: 'Substituir',
  next: 'próximo',
  previous: 'anterior',
  all: 'todos',
  'match case': 'maiúsc./minúsc.',
  regexp: 'expressão regular',
  'by word': 'palavra inteira',
  replace: 'substituir',
  'replace all': 'substituir todos',
  close: 'fechar',
  'current match': 'ocorrência atual',
  'replaced $ matches': '$ ocorrências substituídas',
  'replaced match on line $': 'ocorrência substituída na linha $',
  'on line': 'na linha',
  'Go to line': 'Ir para a linha',
  go: 'ir',
  Diagnostics: 'Diagnósticos',
  'No diagnostics': 'Sem diagnósticos',
  'Folded lines': 'Linhas dobradas',
  'Unfolded lines': 'Linhas desdobradas',
  to: 'até',
  'folded code': 'código dobrado',
  unfold: 'desdobrar',
  'Fold line': 'Dobrar bloco',
  'Unfold line': 'Desdobrar bloco',
  Completions: 'Sugestões',
  'Control character': 'Caractere de controle',
  'Selection deleted': 'Seleção apagada',
});
