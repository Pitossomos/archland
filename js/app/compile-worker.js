// Web Worker de compilação: roda o compilador oficial fora do thread da interface.
// Recebe o código e os módulos já lidos (o armazenamento local só existe no thread principal)
// e devolve os dados clonáveis de compileCore; as cenas (Scene) ficam de fora (ensureScenes).
import { compileCore } from './engine.js';

self.onmessage = (e) => {
  const { id, src, files, parents, opts } = e.data || {};
  try {
    const core = compileCore(src, files || {}, parents || {}, opts || {});
    for (const p of core.pages) p.scene = null;
    if (core.view) core.view.scene = null;
    core.scenes = false;
    self.postMessage({ id, core });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
self.postMessage({ ready: true });
