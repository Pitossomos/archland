// Histórico de versões por arquivo, guardado no navegador (localStorage), separado da área de trabalho.
// Versões automáticas (a cada intervalo de edição e antes de ações que trocam o código) e manuais (com rótulo).

export const HISTORY_KEY = 'archland.history.v1';
export const AUTO_EVERY_MS = 5 * 60 * 1000; // uma versão automática a cada 5 min de edição
export const MAX_PER_FILE = 40;             // versões por arquivo (as automáticas mais antigas saem primeiro)
export const MAX_TOTAL_CHARS = 1_000_000;   // teto do histórico inteiro (~2 MB em UTF-16; o localStorage costuma ter 5 MB e é dividido com os arquivos)

const memoryStore = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
};

/** localStorage, se acessível (num iframe de terceiros, até ler a propriedade pode lançar erro). */
function browserStore() {
  try { if (globalThis.localStorage) return globalThis.localStorage; } catch (e) { /* bloqueado */ }
  return memoryStore();
}

export class VersionHistory {
  /** `store`: localStorage ou equivalente (testes); `now`: relógio injetável. */
  constructor({ store = browserStore(), now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
    this.data = this.load();
  }

  load() {
    try {
      const raw = this.store.getItem(HISTORY_KEY);
      const d = raw ? JSON.parse(raw) : null;
      if (d && typeof d.files === 'object' && d.files) return d;
    } catch (e) { /* armazenamento indisponível ou corrompido */ }
    return { files: {} };
  }

  /** Grava; se a cota estourar, descarta versões automáticas antigas e tenta de novo. */
  save() {
    for (let tries = 0; tries < 50; tries++) {
      try { this.store.setItem(HISTORY_KEY, JSON.stringify(this.data)); return true; } catch (e) {
        if (!this.dropOldest()) return false;
      }
    }
    return false;
  }

  /** Versões do arquivo, da mais nova para a mais antiga. */
  list(file) { return (this.data.files[file] || []).slice().sort((a, b) => b.t - a.t); }
  get(file, id) { return (this.data.files[file] || []).find((v) => v.id === id) || null; }

  /**
   * Registra uma versão. `auto`: só grava se o código mudou e a última versão tem mais de
   * AUTO_EVERY_MS. Manuais e de ação (`label`) gravam sempre que o código difere da última.
   * Devolve a versão criada ou null.
   */
  add(file, text, { label = '', auto = false, force = false } = {}) {
    if (!file || typeof text !== 'string') return null;
    const list = this.data.files[file] || (this.data.files[file] = []);
    const last = list.reduce((a, v) => (!a || v.t > a.t ? v : a), null);
    const t = this.now();
    if (last && last.text === text && !force) {
      if (label && !last.label) { last.label = label; last.auto = false; this.save(); return last; }
      return null;
    }
    if (auto && last && t - last.t < AUTO_EVERY_MS) return null;
    const v = { id: `${t.toString(36)}-${Math.random().toString(36).slice(2, 7)}`, t, text, label: label || '', auto: !!auto && !label };
    list.push(v);
    this.trim(file);
    this.save();
    return this.get(file, v.id);
  }

  remove(file, id) {
    const list = this.data.files[file];
    if (!list) return false;
    const i = list.findIndex((v) => v.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    if (!list.length) delete this.data.files[file];
    this.save();
    return true;
  }

  /** Abre espaço no armazenamento (para a área de trabalho): descarta a versão mais descartável. */
  freeSpace() {
    if (!this.dropOldest()) return false;
    this.save();
    return true;
  }

  removeFile(file) { if (this.data.files[file]) { delete this.data.files[file]; this.save(); } }

  renameFile(from, to) {
    if (!this.data.files[from] || from === to) return;
    this.data.files[to] = (this.data.files[to] || []).concat(this.data.files[from]);
    delete this.data.files[from];
    this.trim(to);
    this.save();
  }

  /** Limites: por arquivo (MAX_PER_FILE) e no total (MAX_TOTAL_CHARS). */
  trim(file) {
    const list = this.data.files[file];
    while (list && list.length > MAX_PER_FILE) list.splice(this.victimIndex(list), 1);
    while (this.totalChars() > MAX_TOTAL_CHARS && this.dropOldest()) { /* segue */ }
  }

  totalChars() {
    let n = 0;
    for (const list of Object.values(this.data.files)) for (const v of list) n += v.text.length;
    return n;
  }

  /** Índice a descartar numa lista: a automática mais antiga; sem automáticas, a mais antiga. */
  victimIndex(list) {
    let best = -1;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (best < 0) { best = i; continue; }
      const b = list[best];
      if ((v.auto && !b.auto) || (v.auto === b.auto && v.t < b.t)) best = i;
    }
    return best;
  }

  /** Descarta a versão mais descartável de todo o histórico; false se não há mais nada. */
  dropOldest() {
    let pick = null;
    for (const [file, list] of Object.entries(this.data.files)) {
      if (!list.length) continue;
      const i = this.victimIndex(list);
      const v = list[i];
      if (!pick || (v.auto && !pick.v.auto) || (v.auto === pick.v.auto && v.t < pick.v.t)) pick = { file, i, v };
    }
    if (!pick) return false;
    const list = this.data.files[pick.file];
    list.splice(pick.i, 1);
    if (!list.length) delete this.data.files[pick.file];
    return true;
  }
}

/**
 * Linhas acrescentadas e removidas de `a` para `b` (subsequência comum mais longa).
 * Arquivos muito grandes usam uma contagem aproximada por multiconjunto de linhas.
 */
export function lineDiffStats(a, b) {
  const x = String(a).split('\n'), y = String(b).split('\n');
  let s = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let ex = x.length, ey = y.length;
  while (ex > s && ey > s && x[ex - 1] === y[ey - 1]) { ex--; ey--; }
  const xs = x.slice(s, ex), ys = y.slice(s, ey);
  const n = xs.length, m = ys.length;
  if (!n || !m) return { added: m, removed: n, approx: false };
  if (n * m > 4_000_000) {
    const count = new Map();
    for (const l of xs) count.set(l, (count.get(l) || 0) + 1);
    let common = 0;
    for (const l of ys) { const c = count.get(l); if (c) { common++; count.set(l, c - 1); } }
    return { added: m - common, removed: n - common, approx: true };
  }
  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) cur[j] = xs[i - 1] === ys[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    [prev, cur] = [cur, prev];
  }
  const lcs = prev[m];
  return { added: m - lcs, removed: n - lcs, approx: false };
}
