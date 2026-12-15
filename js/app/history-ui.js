// Janela do histórico de versões: lista, pré-visualização (miniatura e diferença), restaurar e excluir.
import { lineDiffStats } from './history.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "agora", "há 5 min", "há 3 h" ou data e hora. */
export function whenPt(t, now = Date.now()) {
  const d = Math.max(0, now - t);
  if (d < 45e3) return 'agora';
  if (d < 3600e3) return `há ${Math.max(1, Math.round(d / 60e3))} min`;
  if (d < 6 * 3600e3) return `há ${Math.round(d / 3600e3)} h`;
  return new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

/** Resumo da diferença entre uma versão e o código atual. */
export function diffText(version, current) {
  const d = lineDiffStats(version, current);
  if (!d.added && !d.removed) return 'igual ao código atual';
  return `linhas só nesta versão: ${d.removed} · só no código atual: ${d.added}${d.approx ? ' (aprox.)' : ''}`;
}

export class HistoryPanel {
  /**
   * `history`: VersionHistory; `fileKey()` → chave do arquivo; `fileTitle()`; `source()` → código atual;
   * `restore(text, msg)`: aplica o código (desfazível); `thumbs`: ThumbService; `toast`.
   */
  constructor({ dialog, history, fileKey, fileTitle, source, restore, thumbs, toast }) {
    Object.assign(this, { dialog, history, fileKey, fileTitle, source, restore, thumbs, toast });
    this.sel = null;
    this.list = dialog.querySelector('.h-list');
    this.preview = dialog.querySelector('.h-preview');
    this.saveBtn = dialog.querySelector('.h-save');
    this.saveBtn.addEventListener('click', () => this.saveManual());
    this.list.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      const row = e.target.closest('[data-id]');
      if (!row) return;
      if (b && b.dataset.act === 'restore') this.doRestore(row.dataset.id);
      else if (b && b.dataset.act === 'delete') this.doDelete(row.dataset.id);
      else this.select(row.dataset.id);
    });
    this.list.addEventListener('keydown', (e) => {
      if (e.target.matches('button')) return;
      const row = e.target.closest('[data-id]');
      if (!row) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.select(row.dataset.id); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const sib = e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
        if (sib && sib.dataset.id) { sib.focus(); this.select(sib.dataset.id); }
      }
    });
  }

  open() {
    this.sel = null;
    const file = this.fileKey();
    this.dialog.querySelector('.h-file').textContent = this.fileTitle();
    this.saveBtn.disabled = !file;
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
    const first = this.list.querySelector('[data-id]');
    if (first) { first.focus(); this.select(first.dataset.id); }
  }

  render() {
    const versions = this.history.list(this.fileKey());
    const cur = this.source();
    if (!versions.length) {
      this.list.innerHTML = '<p class="muted" style="padding:0 10px">Nenhuma versão guardada ainda. Versões automáticas são criadas ao abrir o arquivo, a cada 5 minutos de edição e antes de ações que trocam o código; use “Guardar versão agora” para marcar um ponto.</p>';
      this.preview.innerHTML = '';
      return;
    }
    const now = Date.now();
    this.list.innerHTML = versions.map((v) => {
      const same = v.text === cur;
      return `<div class="h-row${v.id === this.sel ? ' sel' : ''}" data-id="${esc(v.id)}" tabindex="0" role="option" aria-selected="${v.id === this.sel}">
        <div class="h-main"><span class="h-when" title="${esc(new Date(v.t).toLocaleString('pt-BR'))}">${esc(whenPt(v.t, now))}</span>
        <span class="h-label">${v.label ? esc(v.label) : '<span class="muted">automática</span>'}${same ? ' · <span class="muted">igual ao atual</span>' : ''}</span></div>
        <div class="h-acts"><button class="small" data-act="restore"${same ? ' disabled' : ''}>Restaurar</button><button class="small" data-act="delete" title="Excluir esta versão" aria-label="Excluir esta versão">✕</button></div>
      </div>`;
    }).join('');
  }

  async select(id) {
    const v = this.history.get(this.fileKey(), id);
    if (!v) return;
    this.sel = id;
    for (const r of this.list.querySelectorAll('[data-id]')) {
      const on = r.dataset.id === id;
      r.classList.toggle('sel', on);
      r.setAttribute('aria-selected', String(on));
    }
    const lines = v.text.split('\n').length;
    this.preview.innerHTML = `<div class="h-thumb"><span class="g-wait">gerando miniatura…</span></div>
      <div class="hint">${lines} linhas · ${esc(diffText(v.text, this.source()))}</div>
      <details><summary>Ver o código desta versão</summary><pre>${esc(v.text)}</pre></details>`;
    const t = await this.thumbs.thumb(v.text);
    if (this.sel !== id || !this.dialog.open) return;
    const slot = this.preview.querySelector('.h-thumb');
    if (slot) slot.innerHTML = t && t.url ? `<img src="${t.url}" alt="Miniatura da versão">` : '<span class="g-wait">esta versão tem erros de compilação</span>';
  }

  saveManual() {
    const file = this.fileKey();
    if (!file) return;
    const label = prompt('Rótulo da versão (opcional):', '');
    if (label === null) return;
    const src = this.source();
    const v = this.history.add(file, src, { label: label.trim() || 'guardada à mão' });
    const last = this.history.list(file)[0];
    this.toast(v ? 'Versão guardada.' : last && last.text === src ? 'Este código já está guardado como a última versão.' : 'Sem espaço no navegador para guardar esta versão.');
    this.render();
    if (v) this.select(v.id);
  }

  doRestore(id) {
    const file = this.fileKey();
    const v = this.history.get(file, id);
    if (!v) return;
    this.history.add(file, this.source(), { label: 'antes de restaurar uma versão' });
    this.restore(v.text, `Versão de ${whenPt(v.t)} restaurada (Ctrl+Z desfaz).`);
    this.dialog.close();
  }

  doDelete(id) {
    if (!confirm('Excluir esta versão do histórico?')) return;
    this.history.remove(this.fileKey(), id);
    if (this.sel === id) { this.sel = null; this.preview.innerHTML = ''; }
    this.render();
  }
}
