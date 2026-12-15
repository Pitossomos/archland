// Compilação fora do thread da interface (Web Worker), com o mesmo resultado de compilePlan.
// Sem Worker (navegador antigo, file://, erro ao carregar), compila aqui mesmo.
import { buildWorld, compileCore, hydrate } from './engine.js';

export class CompileClient {
  /** `WorkerImpl`: injeção para testes (no navegador, o Worker do próprio navegador). */
  constructor(url = new URL('./compile-worker.js', import.meta.url), WorkerImpl = globalThis.Worker) {
    this.seq = 0;
    this.waiting = new Map(); // id → pedido enviado ao worker
    this.pending = null;      // o pedido mais recente à espera (os anteriores são substituídos)
    this.busy = false;
    this.worker = null;
    this.mode = 'main';
    try {
      if (!WorkerImpl) throw new Error('sem Worker');
      const w = new WorkerImpl(url, { type: 'module' });
      w.onmessage = (e) => this.receive(e.data);
      w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); this.fail(new Error((e && e.message) || 'falha no worker de compilação')); };
      w.onmessageerror = () => this.fail(new Error('resposta do worker ilegível'));
      this.worker = w;
      this.mode = 'worker';
    } catch (e) {
      this.worker = null;
    }
  }

  /** Compila um pedido aqui mesmo (sem worker ou depois de uma falha dele). */
  local(job) {
    try { job.resolve(compileCore(job.src, job.files, job.parents, job.opts)); } catch (e) { job.reject(e); }
  }

  send(job) {
    const id = ++this.seq;
    this.busy = true;
    this.waiting.set(id, job);
    this.worker.postMessage({ id, src: job.src, files: job.files, parents: job.parents, opts: job.opts });
  }

  next() {
    const job = this.pending;
    this.pending = null;
    if (!job) return;
    if (this.worker) this.send(job);
    else this.local(job);
  }

  receive(data) {
    if (!data || data.ready) return;
    const job = this.waiting.get(data.id);
    if (!job) return;
    this.waiting.delete(data.id);
    this.busy = false;
    if (data.error) {
      // falhou no worker: se aqui compila, o problema é do worker (ex.: dado não clonável) e ele sai
      let core = null;
      try { core = compileCore(job.src, job.files, job.parents, job.opts); } catch (e) { job.reject(e); }
      if (core) { job.resolve(core); this.fail(new Error(data.error)); }
    } else {
      job.resolve(data.core);
    }
    this.next();
  }

  /** Desiste do worker: o que esperava é refeito aqui; os próximos também. */
  fail(err) {
    if (this.worker) {
      console.warn('Compilação no thread principal:', err.message);
      try { this.worker.terminate(); } catch (e) { /* já encerrado */ }
    }
    this.worker = null;
    this.mode = 'main';
    this.busy = false;
    const jobs = [...this.waiting.values()];
    this.waiting.clear();
    for (const job of jobs) this.local(job);
    this.next();
  }

  /**
   * Dados de compileCore, pelo worker. Com um pedido em andamento, só o mais recente espera a vez:
   * os substituídos se resolvem com `null` (o código já mudou de novo).
   */
  run(src, files, parents, opts) {
    return new Promise((resolve, reject) => {
      const job = { src, files, parents, opts, resolve, reject };
      if (!this.worker) { this.local(job); return; }
      if (this.busy) {
        if (this.pending) this.pending.resolve(null);
        this.pending = job;
        return;
      }
      this.send(job);
    });
  }

  /** Igual a compilePlan(src, opts): lê os imports aqui e compila no worker. `null`: substituído. */
  async compile(src, { fetchModule = async () => null, view = 'plan', overlays = [], theme = '' } = {}) {
    const t0 = (globalThis.performance || Date).now();
    const { files, parents } = await buildWorld(src, fetchModule);
    const core = await this.run(src, files, parents, { view, overlays, theme });
    if (!core) return null;
    const r = hydrate(core, { files, parents });
    r.ms = (globalThis.performance || Date).now() - t0;
    return r;
  }
}
