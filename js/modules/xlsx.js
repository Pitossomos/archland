// Planilhas sem dependências: leitura de XLSX (Office Open XML), ZIP e CSV; gravação de XLSX.
// Leitura: ZIP com entradas "store" ou "deflate" (DecompressionStream nativo do navegador e do
// Node) e o XML das planilhas por expressões regulares, sem DOM (roda também no worker e nos testes).
// Gravação: ZIP "store", estilos mínimos e fórmulas com o valor já calculado em cache, para que
// leitores que não recalculam (ex.: openpyxl com data_only=True) enxerguem os números.
import { zipStore } from '../app/exports.js';

const dec = new TextDecoder('utf-8');
/** Bytes descompactados de uma aba para mostrar as primeiras linhas. */
const PREVIEW_BYTES = 4 << 20;

// ---------------------------------------------------------------- ZIP

/** Descompacta dados "deflate" puros (método 8 do ZIP). */
export async function inflateRaw(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Só o começo dos dados descompactados (até `maxBytes`), sem descompactar o resto. */
export async function inflatePrefix(data, maxBytes) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let n = 0;
  while (n < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
  }
  reader.cancel().catch(() => {});
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/**
 * Índice de um ZIP (diretório central, com ZIP64). `read(nome)` devolve os bytes da entrada.
 * @returns {{names: string[], has(n: string): boolean, read(n: string, maxBytes?: number): Promise<Uint8Array>}}
 */
export function unzip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('não é um arquivo ZIP/XLSX válido');
  let count = dv.getUint16(eocd + 10, true);
  let cdOff = dv.getUint32(eocd + 16, true);
  if ((cdOff === 0xffffffff || count === 0xffff) && eocd >= 20 && dv.getUint32(eocd - 20, true) === 0x07064b50) {
    const z64 = Number(dv.getBigUint64(eocd - 12, true));
    count = Number(dv.getBigUint64(z64 + 32, true));
    cdOff = Number(dv.getBigUint64(z64 + 48, true));
  }
  const entries = new Map();
  let p = cdOff;
  for (let n = 0; n < count && p + 46 <= u8.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    let csize = dv.getUint32(p + 20, true);
    let usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    let lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    // ZIP64: tamanhos e posição no campo extra 0x0001, na ordem dos que estouraram
    let x = p + 46 + nlen;
    const xend = x + xlen;
    while (x + 4 <= xend) {
      const id = dv.getUint16(x, true), sz = dv.getUint16(x + 2, true);
      if (id === 0x0001) {
        let q = x + 4;
        if (usize === 0xffffffff) { usize = Number(dv.getBigUint64(q, true)); q += 8; }
        if (csize === 0xffffffff) { csize = Number(dv.getBigUint64(q, true)); q += 8; }
        if (lho === 0xffffffff) { lho = Number(dv.getBigUint64(q, true)); }
      }
      x += 4 + sz;
    }
    if (!name.endsWith('/')) entries.set(name, { method, csize, usize, lho });
    p += 46 + nlen + xlen + clen;
  }
  const find = (n) => entries.get(n) || entries.get(n.replace(/^\//, '')) || [...entries].find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1];
  return {
    names: [...entries.keys()],
    has: (n) => !!find(n),
    async read(n, maxBytes = Infinity) {
      const e = find(n);
      if (!e) throw new Error(`entrada ausente no ZIP: ${n}`);
      if (dv.getUint32(e.lho, true) !== 0x04034b50) throw new Error(`entrada corrompida no ZIP: ${n}`);
      const start = e.lho + 30 + dv.getUint16(e.lho + 26, true) + dv.getUint16(e.lho + 28, true);
      const data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return maxBytes < data.length ? data.subarray(0, maxBytes) : data;
      if (e.method === 8) return maxBytes === Infinity ? inflateRaw(data) : inflatePrefix(data, maxBytes);
      throw new Error(`compressão ZIP não suportada (método ${e.method}) em ${n}`);
    },
  };
}

/** O arquivo começa com a assinatura de ZIP (XLSX também é ZIP)? */
export const isZip = (u8) => u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 3 || u8[2] === 5) && (u8[3] === 4 || u8[3] === 6);

// ---------------------------------------------------------------- XML

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export function decodeXml(s) {
  return s
    .replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e]))
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
/** Texto de um <si>/<is>: junta os <t>, ignorando a transcrição fonética (<rPh>). */
function textOf(xml) {
  const body = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1];
  return decodeXml(out);
}
const attr = (s, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(s); return m ? decodeXml(m[1]) : null; };

/** "A" → 0, "Z" → 25, "AA" → 26. */
export function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
/** 0 → "A", 26 → "AA". */
export function colName(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * Linhas de uma planilha (XML de xl/worksheets/sheetN.xml): matriz de valores (texto, número,
 * booleano ou ausente). `maxRows` para ler só o começo (detecção de cabeçalho).
 */
export function parseSheetXml(xml, shared = [], maxRows = Infinity) {
  const rows = [];
  const rowRe = /<row\b([^>]*?)\/>|<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m, next = 0;
  while ((m = rowRe.exec(xml))) {
    const ra = attr(m[1] ?? m[2] ?? '', 'r');
    const r = ra ? +ra - 1 : next;
    next = r + 1;
    if (r >= maxRows) break;
    const row = [];
    if (m[3]) {
      let c, ci = 0;
      cellRe.lastIndex = 0;
      while ((c = cellRe.exec(m[3]))) {
        const ref = /\br="([A-Z]+)\d*"/.exec(c[1]);
        const col = ref ? colIndex(ref[1]) : ci;
        ci = col + 1;
        const t = attr(c[1], 't') || 'n';
        const body = c[2] || '';
        let v = null;
        if (t === 'inlineStr') v = textOf(body);
        else {
          const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (vm) {
            const raw = vm[1];
            if (t === 's') v = shared[+raw] ?? '';
            else if (t === 'b') v = raw === '1';
            else if (t === 'n') { const x = Number(raw); v = Number.isFinite(x) ? x : decodeXml(raw); }
            else v = decodeXml(raw);
          }
        }
        if (v !== null && v !== '') row[col] = v;
      }
    }
    rows[r] = row;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}

/**
 * Pastas de trabalho XLSX: lista de abas com leitura sob demanda.
 * @returns {Promise<{name: string, hidden: boolean, rows(max?: number): Promise<any[][]>}[]>}
 */
export async function readXlsx(bytes) {
  const z = unzip(bytes);
  const text = async (n, max) => dec.decode(await z.read(n, max));
  if (!z.has('xl/workbook.xml')) throw new Error('XLSX sem xl/workbook.xml (é um .xls antigo? Salve como .xlsx ou CSV)');
  const wb = await text('xl/workbook.xml');
  const rels = new Map();
  if (z.has('xl/_rels/workbook.xml.rels')) {
    for (const m of (await text('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b([^>]*)\/?>/g)) rels.set(attr(m[1], 'Id'), { target: attr(m[1], 'Target') || '', type: attr(m[1], 'Type') || '' });
  }
  const resolve = (t) => (t.startsWith('/') ? t.slice(1) : ('xl/' + t).replace(/[^/]+\/\.\.\//g, ''));
  let shared = null;
  const loadShared = async () => {
    if (shared) return shared;
    const rel = [...rels.values()].find((r) => /sharedStrings$/.test(r.type));
    const path = rel ? resolve(rel.target) : 'xl/sharedStrings.xml';
    shared = z.has(path) ? [...(await text(path)).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\s*\/>/g)].map((m) => (m[1] ? textOf(m[1]) : '')) : [];
    return shared;
  };
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const rid = attr(m[1], 'r:id') || attr(m[1], 'id');
    const rel = rels.get(rid);
    const path = rel ? resolve(rel.target) : `xl/worksheets/sheet${sheets.length + 1}.xml`;
    sheets.push({
      name: attr(m[1], 'name') || `Planilha${sheets.length + 1}`,
      hidden: /hidden/.test(attr(m[1], 'state') || ''),
      // para o começo (prévia), descompacta só os primeiros megabytes da aba
      async rows(max = Infinity) {
        if (!z.has(path)) return [];
        const xml = await text(path, max === Infinity ? Infinity : PREVIEW_BYTES);
        return parseSheetXml(xml, await loadShared(), max);
      },
    });
  }
  return sheets;
}

// ---------------------------------------------------------------- CSV

/** Texto de um arquivo: UTF-8 (com ou sem BOM) ou, se não for UTF-8 válido, Windows-1252. */
export function decodeText(u8) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(u8);
  }
}

/** CSV com separador detectado (";", "," ou tabulação) e aspas (RFC 4180). */
export function parseCsvAuto(text) {
  const first = (text.split(/\r?\n/).find((l) => l.trim()) || '');
  const count = (ch) => first.split('"').filter((_, i) => i % 2 === 0).join('').split(ch).length - 1;
  const sep = [';', '\t', ','].reduce((a, b) => (count(b) > count(a) ? b : a), ';');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((v) => (v.trim() === '' ? undefined : v.trim())));
}

/** Número de célula: já numérico, ou texto em pt-BR ("1.234,56", "R$ 12,3") ou com ponto decimal. */
export function parseNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v == null) return null;
  let s = String(v).replace(/R\$|\s| /g, '');
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}

/**
 * Qualquer arquivo de tabela: XLSX (abas), ZIP com XLSX/CSV dentro (como o pacote da CAIXA) ou CSV.
 * @returns {Promise<{file: string, name: string, hidden: boolean, rows(max?: number): Promise<any[][]>}[]>}
 */
export async function readTables(fileName, bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isZip(u8)) {
    const rows = parseCsvAuto(decodeText(u8));
    return [{ file: fileName, name: fileName.replace(/\.[^.]+$/, ''), hidden: false, rows: async (max = Infinity) => rows.slice(0, max) }];
  }
  const z = unzip(u8);
  if (z.has('xl/workbook.xml')) return (await readXlsx(u8)).map((s) => ({ file: fileName, ...s, rows: s.rows }));
  const out = [];
  for (const n of z.names) {
    if (/(^|\/)(__MACOSX|\.)/.test(n)) continue;
    if (/\.(xlsx|csv|zip)$/i.test(n)) {
      const inner = await readTables(n.split('/').pop(), await z.read(n));
      out.push(...inner);
    }
  }
  if (!out.length) throw new Error('o ZIP não contém planilhas XLSX ou CSV');
  return out;
}

// ---------------------------------------------------------------- gravação

const esc = (s) => String(s)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Estilos disponíveis para as células ({v, s: 'money'}). */
export const STYLES = { text: 0, head: 1, money: 2, moneyBold: 3, coef: 4, etapa: 5, etapaMoney: 6, pct: 7, wrap: 8, bold: 9 };

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0000###"/></numFmts>
<fonts count="2"><font><sz val="10"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="4" fontId="1" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>
<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function cellXml(ref, cell) {
  if (cell == null || cell === '') return '';
  const c = typeof cell === 'object' ? cell : { v: cell };
  const s = c.s != null ? ` s="${typeof c.s === 'number' ? c.s : STYLES[c.s] ?? 0}"` : '';
  if (c.f) {
    const v = typeof c.v === 'number' && Number.isFinite(c.v) ? `<v>${c.v}</v>` : '';
    return `<c r="${ref}"${s}><f>${esc(c.f)}</f>${v}</c>`;
  }
  if (typeof c.v === 'number') return Number.isFinite(c.v) ? `<c r="${ref}"${s}><v>${c.v}</v></c>` : '';
  if (typeof c.v === 'boolean') return `<c r="${ref}"${s} t="b"><v>${c.v ? 1 : 0}</v></c>`;
  if (c.v == null || c.v === '') return s ? `<c r="${ref}"${s}/>` : '';
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
}

function sheetXml({ rows, cols = [], freeze = 0 }) {
  let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
  if (freeze) x += `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
  if (cols.length) x += '<cols>' + cols.map((w, i) => (w ? `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>` : '')).join('') + '</cols>';
  x += '<sheetData>';
  rows.forEach((row, r) => {
    const cells = (row || []).map((cell, c) => cellXml(`${colName(c)}${r + 1}`, cell)).join('');
    if (cells) x += `<row r="${r + 1}">${cells}</row>`;
  });
  return x + '</sheetData></worksheet>';
}

/**
 * XLSX a partir de abas: `{name, rows: [[célula]], cols?: [largura], freeze?: nº de linhas fixas}`.
 * Célula: texto, número, booleano, vazio ou `{v, f?: fórmula sem "=", s?: estilo (STYLES)}`.
 * @returns {Uint8Array}
 */
export function writeXlsx(sheets) {
  const names = new Set();
  const safe = sheets.map((s, i) => {
    let n = String(s.name || `Planilha${i + 1}`).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || `Planilha${i + 1}`;
    while (names.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${i + 1}`;
    names.add(n.toLowerCase());
    return n;
  });
  const files = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + safe.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES_XML },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  return zipStore(files);
}
