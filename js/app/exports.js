// Exportações: tudo gerado pelo compilador oficial (vendor/archlang) a partir do resultado
// de compilePlan(). Funções puras (sem DOM), testadas no Node em tests/run.mjs.
import { Arch } from './engine.js';

/** Playground oficial: abre o código pelo fragmento `#z=<deflate-raw em base64url>&edit`. */
export const PLAYGROUND_URL = 'https://playground.archlang.uk/';

/** Falha de exportação com mensagem para o usuário. */
export class ExportError extends Error {}

// ---------------------------------------------------------------- desenho

/** DXF (AutoCAD 2000, ASCII) de uma página: blocos para portas, janelas, louças e cotas. */
export function dxfOf(page) {
  if (!page || !page.scene) throw new ExportError('Desenho indisponível para DXF.');
  return Arch.toDxf(page.scene);
}

/** Planta em texto de largura fixa (caracteres de desenho de caixa). */
export function asciiOf(page, { cols = 120, charset = 'unicode' } = {}) {
  if (!page || !page.scene) throw new ExportError('Desenho indisponível para TXT.');
  return Arch.renderAscii(page.scene, { cols, charset });
}

/** Tamanho de impressão de um SVG: `width`/`height` em mm quando a planta declara `paper`. */
export function svgPaperSize(svg) {
  const head = (String(svg).match(/<svg\b[^>]*>/) || [''])[0];
  const w = head.match(/\swidth="([\d.]+)mm"/);
  const h = head.match(/\sheight="([\d.]+)mm"/);
  return w && h ? { w: +w[1], h: +h[1] } : null;
}

/**
 * Documento HTML para imprimir (ou salvar em PDF) as páginas na folha e escala declaradas.
 * Planta com `paper`: o SVG já vem em mm, e a página de impressão recebe o mesmo tamanho,
 * sem margens, então 1:100 no desenho é 1:100 no papel. Sem `paper`: ajusta à folha A4.
 * @param {{svg: string}[]} pages
 */
export function printDocument(pages, title = 'Planta') {
  const size = svgPaperSize(pages[0] && pages[0].svg);
  const page = size ? `${size.w}mm ${size.h}mm` : 'A4';
  const box = size ? `width:${size.w}mm;height:${size.h}mm` : 'width:100%;height:auto;max-height:100vh';
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const body = pages.map((p) => `<div class="pg">${p.svg}</div>`).join('');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: ${page}; margin: ${size ? '0' : '10mm'}; }
html, body { margin: 0; padding: 0; background: #fff; }
.pg { page-break-after: always; break-after: page; }
.pg:last-child { page-break-after: auto; break-after: auto; }
.pg > svg { display: block; ${box}; }
</style></head><body>${body}</body></html>`;
}

// ---------------------------------------------------------------- dados

/**
 * Plan JSON oficial (formato de intercâmbio, um pavimento por documento). Plantas com
 * script (`let`/`for`/`component`) saem como o que produzem; o que o formato não tem campo
 * para guardar vem em `dropped`.
 */
export function planJsonOf(result, pageIndex = 0) {
  const r = Arch.planToJson(result.src, { world: result.world });
  if (!r.json) {
    const why = r.diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}: ${d.message}`);
    throw new ExportError(`O Plan JSON não representa esta planta. ${why.join(' ')}`.trim());
  }
  const page = r.pages ? r.pages[Math.min(pageIndex, r.pages.length - 1)] : null;
  return { doc: page ? page.json : r.json, level: page ? page.level : null, dropped: r.dropped || [], droppedKeeps: r.droppedKeeps || 0 };
}

/** Lê CSV (RFC 4180, separador vírgula) em linhas de células. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Escreve CSV para planilhas em pt-BR: separador ";" e vírgula decimal nos números (só em `number`).
 * Texto que começa com = + - @ ganha um apóstrofo, para a planilha não o executar como fórmula.
 */
export function toCsvBr(rows) {
  return rows.map((r) => r.map((c) => {
    let s = typeof c === 'number' ? String(c).replace('.', ',') : String(c ?? '');
    if (typeof c !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\n');
}

/** Quantitativos oficiais (`takeoffCsv`: uma linha por grandeza) convertidos para pt-BR. */
export function takeoffCsvBr(model) {
  if (!model) throw new ExportError('Compile a planta sem erros para gerar os quantitativos.');
  const [head, ...rows] = parseCsv(Arch.takeoffCsv(model)).filter((r) => r.length > 1 || r[0] !== '');
  const numeric = new Set(['level', 'width_mm', 'value']);
  const isNum = (s) => /^-?\d+(\.\d+)?$/.test(s);
  return toCsvBr([head, ...rows.map((r) => r.map((c, i) => (numeric.has(head[i]) && isNum(c) ? Number(c) : c)))]);
}

/** Pavimentos do modelo: os `levels` do describe, ou o próprio modelo (um pavimento). */
const storeys = (result) => result.levels || [{ level: '', ...result.model }];

/** Quadro de áreas: pavimento, id, ambiente, usos, zona, área e área útil. */
export function roomsCsv(result) {
  const m = result.model;
  const zoneOf = new Map((m.schedule || []).map((s) => [s.id, s.zone]));
  const rows = [['pavimento', 'id', 'ambiente', 'usos', 'zona', 'area_m2', 'area_util_m2']];
  for (const l of storeys(result)) {
    for (const r of l.rooms || []) rows.push([l.level ?? '', r.id, r.label || r.id, (r.uses || []).join(' '), r.zone || zoneOf.get(r.id) || '', r.area_m2, r.net_area_m2]);
  }
  return toCsvBr(rows);
}

/** Quadro de esquadrias: portas, janelas e vãos, com dimensões em mm. */
export function openingsCsv(result) {
  const rows = [['pavimento', 'tipo', 'id', 'modelo', 'entre_ou_comodo', 'largura_mm', 'peitoril_mm', 'altura_mm', 'orientacao']];
  for (const l of storeys(result)) {
    for (const d of l.doors || []) rows.push([l.level ?? '', 'porta', d.id, d.kind || 'hinged', (d.between || []).join(' / '), d.width, '', d.head ?? '', '']);
    for (const w of l.windows || []) rows.push([l.level ?? '', 'janela', w.id, w.kind || '', w.room || '', w.width, w.sill ?? '', w.head ?? '', w.facing || '']);
    for (const o of l.openings || []) rows.push([l.level ?? '', 'vão', o.id, '', (o.between || []).join(' / '), o.width, '', o.head ?? '', '']);
  }
  return toCsvBr(rows);
}

// ---------------------------------------------------------------- arquivos

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * ZIP sem compressão (método "store"), com nomes UTF-8 e data fixa (saída reprodutível).
 * @param {{name: string, data: string|Uint8Array}[]} files
 * @returns {Uint8Array}
 */
export function zipStore(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nomes em UTF-8
    local.setUint16(8, 0, true);      // store
    local.setUint16(10, 0, true);
    local.setUint16(12, DATE, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true);
    cd.setUint16(14, DATE, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

/** Sufixo de arquivo de um pavimento (`-pav1`, `-pav-1`); vazio para planta de um pavimento. */
export const levelSuffix = (page) => (page && page.level != null ? `-pav${page.level}` : '');

/** Link do playground oficial com o código embutido (o mesmo formato de `#z=`). */
export function playgroundUrl(zPayload) {
  return `${PLAYGROUND_URL}#z=${zPayload}&edit`;
}
