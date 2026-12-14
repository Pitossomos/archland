// Área de trabalho local (localStorage): arquivos do usuário e cópias editadas dos exemplos.
import { decodePlanHashWeb } from '../../vendor/archlang/share.js';

const KEY = 'archland.workspace.v1';

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const ws = JSON.parse(raw);
      if (ws && typeof ws.files === 'object') return ws;
    }
  } catch (e) { /* armazenamento indisponível */ }
  return { files: {}, current: null };
}

export class Workspace {
  constructor() { this.ws = load(); }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.ws)); return true; } catch (e) { return false; }
  }
  /** Lista de arquivos do usuário: { name, updated } */
  list() {
    return Object.entries(this.ws.files)
      .map(([name, f]) => ({ name, updated: f.updated || 0, example: !!f.example }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  has(name) { return Object.prototype.hasOwnProperty.call(this.ws.files, name); }
  get(name) { return this.has(name) ? this.ws.files[name].text : null; }
  put(name, text, extra = {}) {
    this.ws.files[name] = { ...(this.ws.files[name] || {}), ...extra, text, updated: Date.now() };
    return this.save();
  }
  remove(name) { delete this.ws.files[name]; this.save(); }
  rename(from, to) {
    if (!this.has(from) || this.has(to)) return false;
    this.ws.files[to] = this.ws.files[from];
    delete this.ws.files[from];
    if (this.ws.current === from) this.ws.current = to;
    return this.save();
  }
  get current() { return this.ws.current; }
  set current(v) { this.ws.current = v; this.save(); }
}

// ---- links compartilháveis: código comprimido no fragmento (#z=…), o formato do playground oficial ----
const b64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function encodeShare(text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream !== 'undefined') {
    try { return 'z=' + b64url(await pipe(bytes, new CompressionStream('deflate-raw'))); } catch (e) { /* segue */ }
  }
  return 't=' + b64url(bytes);
}

export async function decodeShare(hash) {
  const h = hash.replace(/^#/, '');
  const params = new URLSearchParams(h);
  if (params.has('z')) {
    // decodificador oficial do playground: mesmo formato, com teto de 1 MiB descomprimido
    const r = await decodePlanHashWeb(params.get('z'));
    if (!r.ok) throw new Error(r.code === 'source_too_large' ? 'o código do link passa de 1 MiB' : 'link corrompido');
    return r.source;
  }
  if (params.has('t')) return new TextDecoder().decode(unb64url(params.get('t')));
  return null;
}
