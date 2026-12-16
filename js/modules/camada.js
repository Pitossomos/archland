// Camadas de projeto complementar sobre o desenho oficial: insere um grupo SVG (em mm da planta,
// o mesmo sistema do viewBox oficial) antes do fechamento do SVG e, com `crop`, enquadra a vista
// nos pontos dados (folhas com carimbo e implantação ocupam o desenho todo).

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** svg: desenho oficial; pts: pontos a enquadrar; layer(size) → texto do grupo SVG. */
export function overlayLayer(svg, pts, layer, { crop = true } = {}) {
  if (!svg || !/<\/svg>\s*$/.test(svg)) return svg || '';
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (!p) continue;
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const vb = /viewBox="([-\d.\s]+)"/.exec(svg);
  let w = vb ? Number(vb[1].trim().split(/\s+/)[2]) : 10000;
  let out = svg;
  if (crop && Number.isFinite(minX)) {
    const pad = Math.max(800, (maxX - minX) * 0.06);
    const box = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad].map((v) => v.toFixed(0));
    w = Number(box[2]);
    out = out.replace(/<svg\b[^>]*>/, (tag) => tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/viewBox="[^"]*"/, `viewBox="${box.join(' ')}"`));
  }
  const size = Math.max(60, Math.min(220, w / 110));
  return out.replace(/<\/svg>\s*$/, `${layer(size)}</svg>`);
}
