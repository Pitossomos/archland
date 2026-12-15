// Compilação fora do thread da interface (Web Worker), com o mesmo resultado de compilePlan.
// Sem Worker (navegador antigo, file://, erro ao carregar), compila aqui mesmo.
import { buildWorld, compileCore, hydrate } from './engine.js';

export class CompileClient {
  constructor(url = new URL('./compile-worker.js', import.meta.url)) {
    this.seq = 0;
    this.waiting = new Map(); // id → { resolve, reject }
    this.worker = null;
    this.mode = 'main';
    try {
      const w = new Worker(url, { type: 'module' });
      w.onmessage = (e) => this.receive(e.data);
      w.onerror = (e) => { e.preventDefault?.(); this.fail(new Error(e.message || 'falha no worker de compilação')); };
      w.onmessageerror = () => this.fail(new Error('resposta do worker ilegível'));
      this.worker = w;
      this.mode = 'worker';
    } catch (e) {
      this.worker = null;
    }
  }

  receive(data) {
    if (!data || data.ready) return;
    const p = this.waiting.get(data.id);
    if (!p) return;
    this.waiting.delete(data.id);
    if (data.error) p.reject(new Error(data.error));
    else p.resolve(data.core);
  }

  /** Desiste do worker: o que esperava é refeito aqui; os próximos também. */
  fail(err) {
    if (this.worker) {
      console.warn('Compilação no thread principal:', err.message);
      try { this.worker.terminate(); } catch (e) { /* já encerrado */ }
    }
    this.worker = null;
    this.mode = 'main';
    for (const p of this.waiting.values()) p.fallback();
    this.waiting.clear();
  }

  run(src, files, parents, opts) {
    if (!this.worker) return Promise.resolve(compileCore(src, files, parents, opts));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, {
        resolve,
        reject,
        fallback: () => { try { resolve(compileCore(src, files, parents, opts)); } catch (e) { reject(e); } },
      });
      this.worker.postMessage({ id, src, files, parents, opts });
    });
  }

  /** Igual a compilePlan(src, opts): lê os imports aqui e compila no worker. */
  async compile(src, { fetchModule = async () => null, view = 'plan', overlays = [], theme = '' } = {}) {
    const t0 = performance.now();
    const { files, parents } = await buildWorld(src, fetchModule);
    const core = await this.run(src, files, parents, { view, overlays, theme });
    const r = hydrate(core, { files, parents });
    r.ms = performance.now() - t0;
    return r;
  }
}
