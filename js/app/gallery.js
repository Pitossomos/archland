// Galeria de exemplos e arquivos com miniaturas, e o serviço de miniaturas (também usado pelo histórico).
// As miniaturas são compiladas uma por vez num compilador próprio (worker separado do editor).

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Normaliza para a busca: minúsculas e sem acentos. */
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtra itens {title, desc, name} por todas as palavras da busca. */
export function filterItems(items, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((it) => {
    const hay = fold(`${it.title} ${it.desc || ''} ${it.name || ''}`);
    return words.every((w) => hay.includes(w));
  });
}

export class ThumbService {
  /**
   * `compile(src)` → resultado de compilePlan (ou null se substituído). `keyOf(src)`: chave do cache
   * (o código, mais o que mudar o resultado, como a versão dos módulos importados).
   */
  constructor({ compile, max = 80, keyOf = (src) => src }) {
    this.compile = compile;
    this.keyOf = keyOf;
    this.max = max;
    this.cache = new Map(); // chave → Promise<{ url, ok, title }>
    this.queue = Promise.resolve();
  }

  /** Miniatura (SVG da primeira página como blob: URL) do código; memorizada pelo texto. */
  thumb(src) {
    const key = this.keyOf(src);
    if (this.cache.has(key)) {
      const p = this.cache.get(key);
      this.cache.delete(key); // mais recente no fim (LRU)
      this.cache.set(key, p);
      return p;
    }
    const p = (this.queue = this.queue.then(() => this.make(src), () => this.make(src)));
    this.cache.set(key, p);
    while (this.cache.size > this.max) {
      const [k, old] = this.cache.entries().next().value;
      this.cache.delete(k);
      old.then((t) => { if (t && t.url) URL.revokeObjectURL(t.url); }, () => {});
    }
    return p;
  }

  async make(src) {
    try {
      const r = await this.compile(src);
      if (!r) return { url: '', ok: false, title: '' };
      const svg = r.ok && r.pages.length ? r.pages[0].svg : '';
      if (!svg) return { url: '', ok: false, title: r.title || '' };
      return { url: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), ok: true, title: r.title || '', levels: r.pages.length };
    } catch (e) {
      return { url: '', ok: false, title: '' };
    }
  }
}

export class Gallery {
  /**
   * `items()` → [{ key, title, desc, kind: 'example'|'file', edited, updated, name }]
   * `readText(key)` → Promise<string|null>; `onOpen(key)`; `thumbs`: ThumbService.
   */
  constructor({ dialog, items, readText, onOpen, thumbs, current }) {
    this.dialog = dialog;
    this.items = items;
    this.readText = readText;
    this.onOpen = onOpen;
    this.thumbs = thumbs;
    this.current = current || (() => null);
    this.gen = 0;
    this.grid = dialog.querySelector('.gallery-grid');
    this.search = dialog.querySelector('input[type=search]');
    this.search.addEventListener('input', () => this.render());
    this.grid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-key]');
      if (card) this.pick(card.dataset.key);
    });
    this.grid.addEventListener('keydown', (e) => {
      const card = e.target.closest('[data-key]');
      if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.pick(card.dataset.key); }
    });
    dialog.addEventListener('close', () => { this.gen++; });
  }

  open() {
    this.search.value = '';
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
    const cur = this.grid.querySelector('.current') || this.grid.querySelector('[data-key]');
    if (cur) cur.focus(); else this.search.focus();
  }

  pick(key) {
    this.dialog.close();
    this.onOpen(key);
  }

  render() {
    const gen = ++this.gen;
    const all = this.items();
    const list = filterItems(all, this.search.value);
    const cur = this.current();
    const when = (t) => (t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
    const card = (it) => `<div class="g-card${it.key === cur ? ' current' : ''}" data-key="${esc(it.key)}" tabindex="0" role="button" aria-label="Abrir ${esc(it.title)}">
      <div class="g-thumb" data-thumb="${esc(it.key)}"><span class="g-wait">gerando miniatura…</span></div>
      <div class="g-meta"><div class="g-title">${esc(it.title)}</div>
      ${it.desc ? `<div class="g-desc">${esc(it.desc)}</div>` : ''}
      <div class="g-tags">${it.kind === 'file' ? `<span class="pill">meu arquivo</span> <span class="hint">${esc(when(it.updated))}</span>` : it.edited ? '<span class="pill">exemplo editado</span>' : ''}${it.key === cur ? ' <span class="pill planned">aberto</span>' : ''}</div></div>
    </div>`;
    const ex = list.filter((i) => i.kind === 'example');
    const mine = list.filter((i) => i.kind === 'file');
    let h = '';
    if (mine.length) h += `<h4>Meus arquivos (neste navegador)</h4><div class="g-row">${mine.map(card).join('')}</div>`;
    if (ex.length) h += `<h4>Exemplos</h4><div class="g-row">${ex.map(card).join('')}</div>`;
    if (!list.length) h = `<p class="muted">Nada encontrado para “${esc(this.search.value)}”.</p>`;
    this.grid.innerHTML = h;
    this.fill(list, gen);
  }

  /** Preenche as miniaturas em ordem, parando se a galeria fechar ou for redesenhada. */
  async fill(list, gen) {
    for (const it of list) {
      if (gen !== this.gen) return;
      const slot = this.grid.querySelector(`[data-thumb="${CSS.escape(it.key)}"]`);
      if (!slot) continue;
      let t = null;
      try {
        const text = await this.readText(it.key);
        if (gen !== this.gen) return;
        t = text == null ? null : await this.thumbs.thumb(text);
      } catch (e) { t = null; }
      if (gen !== this.gen) return;
      if (t && t.url) slot.innerHTML = `<img src="${t.url}" alt="Miniatura de ${esc(it.title)}" decoding="async">${t.levels > 1 ? `<span class="g-levels">${t.levels} pavimentos</span>` : ''}`;
      else slot.innerHTML = `<span class="g-wait">${t ? 'com erros — abra para ver' : 'não foi possível ler'}</span>`;
    }
  }
}
