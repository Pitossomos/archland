// Editor leve: <textarea> transparente sobre um <pre> com realce de sintaxe,
// numeração de linhas e marcação de erros/avisos por linha.
import { STATEMENT_KEYWORDS, CLAUSE_WORDS, BUILTINS as BUILTIN_LIST } from './language.js';

const KEYWORDS = new Set([...STATEMENT_KEYWORDS, 'else', 'in', 'as', 'from']);
const WORDS = new Set(CLAUSE_WORDS);
const BUILTINS = new Set(BUILTIN_LIST);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Realça uma linha (sem estado entre linhas: a linguagem não tem strings multilinha). */
export function highlightLine(line) {
  let out = '';
  let i = 0;
  const n = line.length;
  while (i < n) {
    const c = line[i];
    if (c === '#') { out += `<span class="tk-c">${esc(line.slice(i))}</span>`; break; }
    if (c === '"') {
      let j = i + 1;
      let s = '"';
      let inner = '';
      while (j < n && line[j] !== '"') {
        if (line[j] === '{') {
          let k = j;
          let depth = 0;
          while (k < n) { if (line[k] === '{') depth++; if (line[k] === '}') { depth--; if (depth === 0) break; } k++; }
          inner += `<span class="tk-si">${esc(line.slice(j, k + 1))}</span>`;
          j = k + 1;
          continue;
        }
        inner += esc(line[j]);
        j++;
      }
      s = `<span class="tk-s">"${inner}${j < n ? '"' : ''}</span>`;
      out += s;
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(line[i + 1] || ''))) {
      const m = /^[0-9]*\.?[0-9]+(?:e[+-]?\d+)?(?:mm|cm|m|ft|in)?(?:x(?=[0-9(]))?/.exec(line.slice(i));
      const t = m ? m[0] : c;
      out += `<span class="tk-n">${esc(t)}</span>`;
      i += t.length;
      continue;
    }
    if (/[A-Za-z_À-ɏ]/.test(c)) {
      const m = /^[A-Za-z_À-ɏ][A-Za-z0-9_À-ɏ]*(?:-(?:of|left|right))?/.exec(line.slice(i));
      const w = m[0];
      const prev = line.slice(0, i).trimEnd();
      let cls = '';
      if (/id=$/.test(prev)) cls = 'tk-id';
      else if (KEYWORDS.has(w)) cls = 'tk-k';
      else if (BUILTINS.has(w)) cls = 'tk-b';
      else if (WORDS.has(w)) cls = 'tk-w';
      out += cls ? `<span class="${cls}">${esc(w)}</span>` : esc(w);
      i += w.length;
      continue;
    }
    if ('(){}[],:=<>+-*/%!.'.includes(c)) { out += `<span class="tk-o">${esc(c)}</span>`; i++; continue; }
    out += esc(c);
    i++;
  }
  return out;
}

export class Editor {
  constructor({ textarea, highlight, gutter, onChange, onCursor, onSave, onRun }) {
    this.ta = textarea;
    this.hl = highlight;
    this.gutter = gutter;
    this.onChange = onChange || (() => {});
    this.onCursor = onCursor || (() => {});
    this.marks = new Map(); // linha → 'err' | 'warn'
    this.flashLine = 0;
    this.keyHook = null; // (e) => true quando a assistência (autocompletar etc.) tratou a tecla
    this.ta.addEventListener('input', () => { this.render(); this.onChange(this.value); });
    this.ta.addEventListener('scroll', () => this.syncScroll());
    this.ta.addEventListener('keydown', (e) => this.keydown(e, onSave, onRun));
    for (const ev of ['keyup', 'click', 'select']) this.ta.addEventListener(ev, () => this.cursorChanged());
    new ResizeObserver(() => this.syncScroll()).observe(this.ta);
  }
  get value() { return this.ta.value; }
  set value(v) { this.ta.value = v; this.ta.scrollTop = 0; this.ta.scrollLeft = 0; this.render(); this.cursorChanged(); }

  setMarks(diags) {
    this.marks = new Map();
    for (const d of diags) {
      if (!d.line || d.fromModule) continue;
      const cur = this.marks.get(d.line);
      if (d.severity === 'error') this.marks.set(d.line, 'err');
      else if (d.severity === 'warning' && cur !== 'err') this.marks.set(d.line, 'warn');
    }
    this.render();
  }

  render() {
    const lines = this.ta.value.split('\n');
    let html = '';
    let g = '';
    const cur = this.currentLine();
    for (let i = 0; i < lines.length; i++) {
      const ln = i + 1;
      const m = this.marks.get(ln);
      const cls = ['ln', m || '', this.flashLine === ln ? 'flash' : ''].filter(Boolean).join(' ');
      html += `<span class="${cls}">${highlightLine(lines[i]) || ' '}</span>`;
      g += `<div class="${[m || '', ln === cur ? 'cur' : ''].filter(Boolean).join(' ')}">${ln}</div>`;
    }
    this.hl.innerHTML = html;
    this.gutter.innerHTML = g;
    this.syncScroll();
  }

  syncScroll() {
    this.hl.scrollTop = this.ta.scrollTop;
    this.hl.scrollLeft = this.ta.scrollLeft;
    this.gutter.scrollTop = this.ta.scrollTop;
  }

  currentLine() {
    const pos = this.ta.selectionStart || 0;
    return this.ta.value.slice(0, pos).split('\n').length;
  }

  cursorChanged() {
    const pos = this.ta.selectionStart || 0;
    const before = this.ta.value.slice(0, pos);
    const line = before.split('\n').length;
    const col = pos - before.lastIndexOf('\n');
    if (line !== this._lastLine) {
      this._lastLine = line;
      const kids = this.gutter.children;
      for (const k of kids) k.classList.remove('cur');
      if (kids[line - 1]) kids[line - 1].classList.add('cur');
    }
    this.onCursor(line, col);
  }

  /** Vai para a linha (e coluna) e destaca brevemente. */
  goTo(line, col = 1) {
    const lines = this.ta.value.split('\n');
    line = Math.max(1, Math.min(line, lines.length));
    let pos = 0;
    for (let i = 0; i < line - 1; i++) pos += lines[i].length + 1;
    const end = pos + lines[line - 1].length;
    this.ta.focus({ preventScroll: true });
    this.ta.setSelectionRange(pos + Math.max(0, Math.min(col - 1, lines[line - 1].length)), col > 1 ? pos + col - 1 : end);
    const lh = parseFloat(getComputedStyle(this.ta).lineHeight) || 20;
    const target = (line - 1) * lh - this.ta.clientHeight / 3;
    this.ta.scrollTop = Math.max(0, target);
    this.flashLine = line;
    this.render();
    clearTimeout(this._flashT);
    this._flashT = setTimeout(() => { this.flashLine = 0; this.render(); }, 1400);
    this.cursorChanged();
  }

  /** Insere `text` numa linha nova depois de `line`, com a mesma indentação (desfazível com Ctrl+Z). */
  insertLineAfter(line, text) {
    const lines = this.ta.value.split('\n');
    line = Math.max(1, Math.min(line, lines.length));
    let end = 0; // fim da linha `line` (antes do seu \n)
    for (let i = 0; i < line - 1; i++) end += lines[i].length + 1;
    end += lines[line - 1].length;
    const indent = (lines[line - 1].match(/^[ \t]*/) || [''])[0];
    const add = '\n' + indent + text;
    this.ta.focus({ preventScroll: true });
    this.ta.setSelectionRange(end, end);
    let done = false;
    try { done = document.execCommand('insertText', false, add); } catch (e) { done = false; }
    if (!done) {
      this.ta.setRangeText(add, end, end, 'end');
      this.ta.dispatchEvent(new Event('input'));
    }
    this.goTo(line + 1);
  }

  /** Troca o trecho [start, end) por `text` como uma edição desfazível (Ctrl+Z). */
  replaceRange(start, end, text) {
    this.ta.focus({ preventScroll: true });
    this.ta.setSelectionRange(start, end);
    let done = false;
    try { done = document.execCommand('insertText', false, text); } catch (e) { done = false; }
    if (!done) {
      this.ta.setRangeText(text, start, end, 'end');
      this.ta.dispatchEvent(new Event('input'));
    }
  }

  /** Troca o texto todo, mexendo só no trecho que mudou (uma edição desfazível, sem pular a rolagem). */
  applyText(text) {
    const old = this.ta.value;
    if (old === text) return;
    let a = 0;
    while (a < old.length && a < text.length && old[a] === text[a]) a++;
    let b = 0;
    while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
    const top = this.ta.scrollTop;
    const left = this.ta.scrollLeft;
    this.replaceRange(a, old.length - b, text.slice(a, text.length - b));
    this.ta.scrollTop = top;
    this.ta.scrollLeft = left;
    this.syncScroll();
  }

  /** Seleciona [start, end), rolando até lá e destacando a linha. */
  selectRange(start, end) {
    const line = this.ta.value.slice(0, start).split('\n').length;
    this.goTo(line);
    this.ta.setSelectionRange(start, end);
    this.cursorChanged();
  }

  insert(text) {
    const { selectionStart: s, selectionEnd: e } = this.ta;
    this.ta.setRangeText(text, s, e, 'end');
    this.ta.dispatchEvent(new Event('input'));
  }

  keydown(e, onSave, onRun) {
    const ta = this.ta;
    if (this.keyHook && this.keyHook(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); onSave && onSave(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); onRun && onRun(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === '/') {
      e.preventDefault();
      this.toggleComment();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en, value } = ta;
      if (s !== en && value.slice(s, en).includes('\n')) {
        const ls = value.lastIndexOf('\n', s - 1) + 1;
        const block = value.slice(ls, en);
        const out = e.shiftKey ? block.replace(/^ {1,2}/gm, '') : block.replace(/^/gm, '  ');
        ta.setRangeText(out, ls, en, 'select');
        ta.dispatchEvent(new Event('input'));
      } else if (e.shiftKey) {
        const ls = value.lastIndexOf('\n', s - 1) + 1;
        if (value.slice(ls, ls + 2) === '  ') { ta.setRangeText('', ls, ls + 2, 'end'); ta.dispatchEvent(new Event('input')); }
      } else this.insert('  ');
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
      // mantém a indentação e acrescenta um nível após "{"
      const { selectionStart: s, value } = ta;
      const ls = value.lastIndexOf('\n', s - 1) + 1;
      const lineBefore = value.slice(ls, s);
      const indent = /^\s*/.exec(lineBefore)[0];
      const extra = /\{\s*$/.test(lineBefore) ? '  ' : '';
      e.preventDefault();
      this.insert('\n' + indent + extra);
      return;
    }
    if (e.key === '}') {
      const { selectionStart: s, value } = ta;
      const ls = value.lastIndexOf('\n', s - 1) + 1;
      const lineBefore = value.slice(ls, s);
      if (/^\s+$/.test(lineBefore) && lineBefore.length >= 2) {
        e.preventDefault();
        ta.setRangeText(lineBefore.slice(2) + '}', ls, s, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    }
  }

  toggleComment() {
    const ta = this.ta;
    const { selectionStart: s, selectionEnd: en, value } = ta;
    const ls = value.lastIndexOf('\n', s - 1) + 1;
    let le = value.indexOf('\n', en);
    if (le < 0) le = value.length;
    const block = value.slice(ls, le);
    const lines = block.split('\n');
    const allC = lines.every((l) => /^\s*#/.test(l) || !l.trim());
    const out = lines.map((l) => (allC ? l.replace(/^(\s*)# ?/, '$1') : l.trim() ? l.replace(/^(\s*)/, '$1# ') : l)).join('\n');
    ta.setRangeText(out, ls, le, 'select');
    ta.dispatchEvent(new Event('input'));
  }

  /** Reindenta pelo nível de chaves (2 espaços). */
  normalizeIndent() {
    let depth = 0;
    const out = this.ta.value.split('\n').map((raw) => {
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
