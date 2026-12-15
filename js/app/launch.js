// Parâmetros de abertura do site (incorporação, exemplo por link) e layout dos painéis.

export const LAYOUTS = ['code', 'split', 'view'];
export const VIEW_MODES = ['plan', '3d', 'iso', 'axon'];
const SAFE_FILE = /^[\w.-]+\.arch$/; // só arquivos da pasta examples/ (sem subpastas nem "..")

/**
 * Lê `?embed`, `?ex=`, `?view=`, `?theme=`, `?layout=` e o código no fragmento (#z= / #t=).
 * Valores fora da lista são ignorados.
 */
export function parseLaunch(search = '', hash = '', themes = []) {
  const q = new URLSearchParams(String(search).replace(/^\?/, ''));
  const flag = (k) => q.has(k) && !/^(0|false|no|não)$/i.test(q.get(k));
  const ex = q.get('ex');
  const view = q.get('view');
  const theme = q.get('theme');
  const layout = q.get('layout');
  return {
    embed: flag('embed'),
    example: ex && SAFE_FILE.test(ex) && !ex.startsWith('.') ? ex : null,
    view: VIEW_MODES.includes(view) ? view : null,
    theme: theme && themes.includes(theme) ? theme : null,
    layout: LAYOUTS.includes(layout) ? layout : null,
    shared: /^#?(z|t)=/.test(String(hash)),
  };
}

/** Layout efetivo: em tela estreita não há "lado a lado" (vira só o desenho). */
export function layoutFor(choice, narrow) {
  const l = LAYOUTS.includes(choice) ? choice : 'view';
  return narrow && l === 'split' ? 'view' : l;
}

/** Endereço de incorporação: a mesma página com ?embed (e vista/tema), código no fragmento ou exemplo por nome. */
export function embedUrl(base, { frag = null, example = null, view = null, theme = null } = {}) {
  const u = new URL(base);
  u.search = '';
  u.hash = '';
  const q = new URLSearchParams();
  q.set('embed', '1');
  if (example && !frag) q.set('ex', example);
  if (view && view !== 'plan') q.set('view', view);
  if (theme) q.set('theme', theme);
  u.search = q.toString();
  return u.toString() + (frag ? '#' + frag : '');
}

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Código HTML do iframe para colar em outra página. */
export function embedSnippet(url, title = 'Planta ArchLang', height = 480) {
  return `<iframe src="${attr(url)}" title="${attr(title)}" width="100%" height="${Math.round(height)}" style="border:1px solid #dedad3;border-radius:8px" loading="lazy" allowfullscreen></iframe>`;
}
