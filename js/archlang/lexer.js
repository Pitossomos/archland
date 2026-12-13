// ArchLang — lexer
// Converte o texto-fonte .arch em tokens. Unidades: mm (padrão), cm, m, ft, in.

export class ArchError extends Error {
  constructor(code, message, loc = {}, fix = null) {
    super(message);
    this.code = code;
    this.line = loc.line || 0;
    this.col = loc.col || 0;
    this.fix = fix;
  }
}

const HYPHEN_WORDS = {
  right: ['of'],
  left: ['of'],
  top: ['left', 'right'],
  bottom: ['left', 'right'],
};

const isDigit = (c) => c >= '0' && c <= '9';
const isIdStart = (c) => /[A-Za-z_À-ɏ]/.test(c);
const isIdChar = (c) => /[A-Za-z0-9_À-ɏ]/.test(c);

const OPS2 = ['->', '..', '==', '!=', '<=', '>=', '&&', '||'];
const OPS1 = '(){}[],:=<>+-*/%!.';

function roundHalfAway(v) {
  return v < 0 ? -Math.round(-v) : Math.round(v);
}

/**
 * @returns {Array<{t:string,v:any,line:number,col:number,nl:boolean,ws:boolean,pos:number,end:number}>}
 */
export function lex(src, baseLine = 1, baseCol = 1) {
  const toks = [];
  let i = 0;
  let line = baseLine;
  let col = baseCol;
  let nl = true;
  let ws = true;
  const n = src.length;

  const adv = (k = 1) => {
    for (let j = 0; j < k; j++) {
      if (src[i] === '\n') { line++; col = 1; } else col++;
      i++;
    }
  };
  const push = (t, v, sl, sc, start) => {
    toks.push({ t, v, line: sl, col: sc, nl, ws, pos: start, end: i });
    nl = false;
    ws = false;
  };

  while (i < n) {
    const c = src[i];
    // whitespace
    if (c === '\n') { adv(); nl = true; ws = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { adv(); ws = true; continue; }
    // comment
    if (c === '#') {
      while (i < n && src[i] !== '\n') adv();
      continue;
    }
    const sl = line, sc = col, start = i;
    // number
    if (isDigit(c)) {
      let j = i;
      while (j < n && isDigit(src[j])) j++;
      if (src[j] === '.' && isDigit(src[j + 1] || '')) {
        j++;
        while (j < n && isDigit(src[j])) j++;
      }
      const numText = src.slice(i, j);
      let value = parseFloat(numText);
      let k = j;
      let unit = null;
      const rest = src.slice(k, k + 24);
      let m;
      if ((m = /^ft(\d+(?:\.\d+)?)in/.exec(rest))) {
        value = roundHalfAway(value * 304.8 + parseFloat(m[1]) * 25.4);
        k += m[0].length; unit = 'ftin';
      } else if ((m = /^ft/.exec(rest))) {
        value = roundHalfAway(value * 304.8); k += 2; unit = 'ft';
      } else if ((m = /^in/.exec(rest))) {
        value = roundHalfAway(value * 25.4); k += 2; unit = 'in';
      } else if ((m = /^mm/.exec(rest))) {
        k += 2; unit = 'mm';
      } else if ((m = /^cm/.exec(rest))) {
        value = Math.round(value * 10 * 1e6) / 1e6; k += 2; unit = 'cm';
      } else if ((m = /^m/.exec(rest))) {
        value = Math.round(value * 1000 * 1e6) / 1e6; k += 1; unit = 'm';
      }
      if (unit) {
        const after = src[k] || '';
        const okAfter = !isIdChar(after) || (after === 'x' && (isDigit(src[k + 1] || '') || src[k + 1] === '.'));
        if (!okAfter) {
          // sufixo não dispara quando seguido de letra (ex.: 3meters)
          value = parseFloat(numText);
          k = j;
          unit = null;
        }
      }
      adv(k - i);
      push('num', value, sl, sc, start);
      // literal WxH: 4000x3000
      if (src[i] === 'x' && (isDigit(src[i + 1] || ''))) {
        const xl = line, xc = col, xs = i;
        adv();
        push('id', 'x', xl, xc, xs);
        toks[toks.length - 1].sizeSep = true;
      }
      continue;
    }
    // string
    if (c === '"') {
      adv();
      const parts = [];
      let buf = '';
      let closed = false;
      while (i < n) {
        const d = src[i];
        if (d === '\\') {
          const e = src[i + 1];
          if (e === 'n') buf += '\n';
          else if (e === 't') buf += '\t';
          else if (e !== undefined) buf += e;
          adv(2);
          continue;
        }
        if (d === '"') { adv(); closed = true; break; }
        if (d === '{') {
          if (buf) { parts.push({ text: buf }); buf = ''; }
          const el = line, ec = col + 1;
          adv();
          let depth = 1;
          let expr = '';
          while (i < n && depth > 0) {
            const ch = src[i];
            if (ch === '{') depth++;
            else if (ch === '}') { depth--; if (depth === 0) break; }
            else if (ch === '"') {
              // string aninhada dentro da interpolação
              expr += ch; adv();
              while (i < n && src[i] !== '"') { if (src[i] === '\\') { expr += src[i]; adv(); } expr += src[i]; adv(); }
            }
            if (i < n) { expr += src[i]; adv(); }
          }
          if (src[i] === '}') adv();
          parts.push({ expr, line: el, col: ec });
          continue;
        }
        if (d === '\n') break;
        buf += d;
        adv();
      }
      if (!closed) throw new ArchError('E_PARSE', 'String sem aspas de fechamento', { line: sl, col: sc });
      if (buf || parts.length === 0) parts.push({ text: buf });
      push('str', parts, sl, sc, start);
      continue;
    }
    // identifier (com palavras hifenizadas: right-of, top-left …)
    if (isIdStart(c)) {
      // (expr)x1200: separador de tamanho logo após ')'
      const prevTok = toks[toks.length - 1];
      if (c === 'x' && isDigit(src[i + 1] || '') && prevTok && prevTok.t === 'op' && prevTok.v === ')' && prevTok.end === i) {
        adv();
        push('id', 'x', sl, sc, start);
        toks[toks.length - 1].sizeSep = true;
        continue;
      }
      let j = i;
      while (j < n && isIdChar(src[j])) j++;
      let word = src.slice(i, j);
      if (HYPHEN_WORDS[word] && src[j] === '-') {
        for (const suf of HYPHEN_WORDS[word]) {
          const cand = src.slice(j + 1, j + 1 + suf.length);
          if (cand === suf && !isIdChar(src[j + 1 + suf.length] || '')) {
            word = word + '-' + suf;
            j = j + 1 + suf.length;
            break;
          }
        }
      }
      adv(j - i);
      push('id', word, sl, sc, start);
      continue;
    }
    // operators
    const two = src.slice(i, i + 2);
    if (OPS2.includes(two)) {
      adv(2);
      push('op', two, sl, sc, start);
      continue;
    }
    if (OPS1.includes(c)) {
      adv();
      push('op', c, sl, sc, start);
      continue;
    }
    if (c === '²' || c === '³') { adv(); continue; }
    throw new ArchError('E_PARSE', `Caractere inesperado '${c}'`, { line: sl, col: sc });
  }
  toks.push({ t: 'eof', v: null, line, col, nl: true, ws: true, pos: n, end: n });
  return toks;
}
