// ArchLang — símbolos de mobiliário em planta, em coordenadas locais:
// x ao longo (−a/2..a/2), y em profundidade, costas em y = −d/2 (norte quando rotate 0), frente em +d/2.

const f = (n) => (Math.round(n * 100) / 100).toString();
const rect = (x, y, w, h, extra = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.max(0, w))}" height="${f(Math.max(0, h))}" ${extra}/>`;
const rrect = (x, y, w, h, r, extra = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.max(0, w))}" height="${f(Math.max(0, h))}" rx="${f(r)}" ${extra}/>`;
const line = (x1, y1, x2, y2, extra = '') => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${extra}/>`;
const circle = (cx, cy, r, extra = '') => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" ${extra}/>`;
const ellipse = (cx, cy, rx, ry, extra = '') => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" ${extra}/>`;
const poly = (pts, extra = '') => `<polygon points="${pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' ')}" ${extra}/>`;
const pline = (pts, extra = '') => `<polyline points="${pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' ')}" fill="none" ${extra}/>`;

/**
 * @param {string} family
 * @param {number} a ao longo
 * @param {number} d profundidade
 * @param {object} o { stroke, fill, thin, dash, label, labelSize, font, labelColor, category }
 */
export function drawSymbol(family, a, d, o) {
  const x0 = -a / 2, y0 = -d / 2, x1 = a / 2, y1 = d / 2;
  const S = `stroke="${o.stroke}" stroke-width="${f(o.thin)}"`;
  const F = `fill="${o.fill}"`;
  const NF = 'fill="none"';
  const base = rect(x0, y0, a, d, `${F} ${S}`);
  const m = Math.min(a, d);
  const out = [];
  switch (family) {
    case 'bed':
    case 'bed2': {
      out.push(base);
      out.push(rect(x0, y0, a, Math.min(80, d * 0.05), `fill="${o.stroke}" stroke="none"`));
      const pw = family === 'bed2' ? a / 2 - 80 : a - 160;
      const ph = Math.min(400, d * 0.18);
      if (family === 'bed2') {
        out.push(rrect(x0 + 60, y0 + 120, pw, ph, 60, `${NF} ${S}`));
        out.push(rrect(x0 + a / 2 + 20, y0 + 120, pw, ph, 60, `${NF} ${S}`));
      } else out.push(rrect(x0 + 80, y0 + 120, pw, ph, 60, `${NF} ${S}`));
      const fy = y0 + d * 0.38;
      out.push(line(x0, fy, x1, fy, S));
      out.push(pline([[x0, fy + 150], [x0 + a * 0.18, fy], ], S));
      break;
    }
    case 'crib':
      out.push(base);
      for (let x = x0 + 80; x < x1 - 40; x += 90) out.push(line(x, y0 + 40, x, y0 + 100, S), line(x, y1 - 100, x, y1 - 40, S));
      out.push(rect(x0 + 60, y0 + 120, a - 120, d - 240, `${NF} ${S}`));
      break;
    case 'wardrobe': {
      out.push(base);
      out.push(line(x0 + 40, 0 - d * 0.05, x1 - 40, 0 - d * 0.05, S));
      const n = Math.max(3, Math.floor(a / 130));
      for (let i = 1; i < n; i++) {
        const x = x0 + (a * i) / n;
        out.push(line(x - 60, -d * 0.05 - 180, x + 60, -d * 0.05 + 180, S));
      }
      out.push(line(x0, y1 - 20, x1, y1 - 20, S));
      out.push(line(0, y1 - 20, 0, y1, S));
      break;
    }
    case 'sofa':
    case 'armchair': {
      const back = Math.min(220, d * 0.25), arm = Math.min(180, a * 0.15);
      out.push(rrect(x0, y0, a, d, 60, `${F} ${S}`));
      out.push(line(x0 + arm, y0 + back, x1 - arm, y0 + back, S));
      out.push(line(x0 + arm, y0 + back, x0 + arm, y1, S));
      out.push(line(x1 - arm, y0 + back, x1 - arm, y1, S));
      const seats = family === 'armchair' ? 1 : Math.max(2, Math.round((a - 2 * arm) / 650));
      for (let i = 1; i < seats; i++) {
        const x = x0 + arm + ((a - 2 * arm) * i) / seats;
        out.push(line(x, y0 + back, x, y1 - 40, S));
      }
      break;
    }
    case 'sofa_l': {
      const back = 220, seat = Math.min(900, d * 0.5), chaise = Math.min(900, a * 0.35);
      out.push(poly([[x0, y0], [x1, y0], [x1, y0 + seat], [x0 + chaise, y0 + seat], [x0 + chaise, y1], [x0, y1]], `${F} ${S}`));
      out.push(pline([[x1, y0 + back], [x0 + back, y0 + back], [x0 + back, y1]], S));
      out.push(line(x0 + back, y0 + seat, x0 + chaise, y0 + seat, S));
      const seats = Math.max(2, Math.round((a - chaise) / 650));
      for (let i = 0; i < seats; i++) {
        const x = x0 + chaise + ((a - chaise) * i) / seats;
        out.push(line(x, y0 + back, x, y0 + seat, S));
      }
      break;
    }
    case 'chaise':
      out.push(rrect(x0, y0, a, d, 80, `${F} ${S}`));
      out.push(rrect(x0 + 60, y0 + 60, a - 120, d * 0.3, 60, `${NF} ${S}`));
      break;
    case 'chair':
      out.push(rrect(x0, y0 + d * 0.15, a, d * 0.85, 40, `${F} ${S}`));
      out.push(rrect(x0, y0, a, d * 0.2, 30, `fill="${o.stroke}" stroke="none"`));
      break;
    case 'table': {
      out.push(rrect(x0, y0, a, d, Math.min(40, m * 0.05), `${F} ${S}`));
      if (o.seats) {
        const cw = 450, cd = 420;
        const n = Math.max(1, Math.floor(a / 650));
        for (let i = 0; i < n; i++) {
          const cx = x0 + (a * (i + 0.5)) / n;
          out.push(chairAt(cx, y0 - cd / 2 - 40, cw, cd, 180, o));
          out.push(chairAt(cx, y1 + cd / 2 + 40, cw, cd, 0, o));
        }
        if (d >= 800) {
          out.push(chairAt(x0 - cd / 2 - 40, 0, cw, cd, 90, o));
          out.push(chairAt(x1 + cd / 2 + 40, 0, cw, cd, 270, o));
        }
      }
      break;
    }
    case 'desk':
      out.push(base);
      out.push(line(x0, y0 + d * 0.15, x1, y0 + d * 0.15, S));
      out.push(chairAt(0, y1 + 260, 480, 460, 0, o));
      break;
    case 'wc': {
      const cw = Math.min(a, 420), ch = Math.min(d * 0.28, 200);
      out.push(rrect(-cw / 2, y0, cw, ch, 30, `${F} ${S}`));
      out.push(ellipse(0, y0 + ch + (d - ch) * 0.5, a * 0.42, (d - ch) * 0.47, `${F} ${S}`));
      out.push(ellipse(0, y0 + ch + (d - ch) * 0.52, a * 0.28, (d - ch) * 0.33, `${NF} ${S}`));
      break;
    }
    case 'bidet':
      out.push(ellipse(0, 0, a * 0.48, d * 0.48, `${F} ${S}`));
      out.push(ellipse(0, d * 0.05, a * 0.3, d * 0.32, `${NF} ${S}`));
      out.push(circle(0, y0 + d * 0.15, Math.min(25, a * 0.06), `fill="${o.stroke}"`));
      break;
    case 'urinal':
      out.push(`<path d="M${f(x0)},${f(y0)} L${f(x1)},${f(y0)} L${f(x1)},${f(y0 + d * 0.4)} Q${f(x1)},${f(y1)} 0,${f(y1)} Q${f(x0)},${f(y1)} ${f(x0)},${f(y0 + d * 0.4)} Z" ${F} ${S}/>`);
      break;
    case 'basin':
      out.push(rrect(x0, y0, a, d, 40, `${F} ${S}`));
      out.push(ellipse(0, d * 0.06, a * 0.36, d * 0.32, `${NF} ${S}`));
      out.push(circle(0, y0 + d * 0.12, Math.min(20, m * 0.05), `fill="${o.stroke}"`));
      break;
    case 'vanity':
      out.push(base);
      out.push(ellipse(0, d * 0.05, Math.min(a * 0.3, 260), d * 0.3, `${NF} ${S}`));
      out.push(circle(0, y0 + d * 0.12, 18, `fill="${o.stroke}"`));
      break;
    case 'bathtub':
      out.push(rrect(x0, y0, a, d, 40, `${F} ${S}`));
      out.push(rrect(x0 + 70, y0 + 70, a - 140, d - 140, Math.min(250, d * 0.35), `${NF} ${S}`));
      out.push(circle(x0 + 220, 0, 30, `${NF} ${S}`));
      break;
    case 'shower':
      out.push(base);
      out.push(line(x0, y0, x1, y1, S), line(x1, y0, x0, y1, S));
      out.push(circle(0, 0, Math.min(50, m * 0.06), `${F} ${S}`));
      break;
    case 'sink':
    case 'sink1': {
      out.push(base);
      const n = family === 'sink' && a >= 700 ? 2 : 1;
      const bw = (a - 60 * (n + 1)) / n;
      for (let i = 0; i < n; i++) out.push(rrect(x0 + 60 + i * (bw + 60), y0 + d * 0.18, bw, d * 0.62, 50, `${NF} ${S}`));
      out.push(circle(0, y0 + d * 0.1, 22, `fill="${o.stroke}"`));
      break;
    }
    case 'counter':
      out.push(base);
      out.push(line(x0, y1 - 40, x1, y1 - 40, `${S} stroke-dasharray="${f(o.thin * 6)} ${f(o.thin * 4)}"`));
      break;
    case 'stove': {
      out.push(base);
      const r = Math.min(a, d) * 0.17;
      for (const [cx, cy] of [[-a / 4, -d / 4], [a / 4, -d / 4], [-a / 4, d / 4], [a / 4, d / 4]]) out.push(circle(cx, cy, r, `${NF} ${S}`));
      break;
    }
    case 'fridge':
      out.push(base);
      out.push(rect(x0 + 40, y0 + 40, a - 80, d - 80, `${NF} ${S}`));
      out.push(line(x0 + 40, y1 - 40, x1 - 40, y0 + 40, S));
      break;
    case 'appliance':
      out.push(base);
      out.push(rect(x0 + a * 0.12, y0 + d * 0.12, a * 0.76, d * 0.76, `${NF} ${S}`));
      break;
    case 'washer':
      out.push(base);
      out.push(circle(0, d * 0.05, Math.min(a, d) * 0.32, `${NF} ${S}`));
      break;
    case 'upper':
      out.push(rect(x0, y0, a, d, `${NF} ${S} stroke-dasharray="${f(o.thin * 8)} ${f(o.thin * 5)}"`));
      out.push(line(x0, y0, x1, y1, `${S} stroke-dasharray="${f(o.thin * 8)} ${f(o.thin * 5)}"`));
      break;
    case 'cabinet':
      out.push(base);
      out.push(line(x0, y1 - Math.min(40, d * 0.1), x1, y1 - Math.min(40, d * 0.1), S));
      if (a > 700) out.push(line(0, y1 - Math.min(40, d * 0.1), 0, y1, S));
      break;
    case 'shelf': {
      out.push(base);
      const n = Math.max(2, Math.floor(a / 300));
      for (let i = 1; i < n; i++) out.push(line(x0 + (a * i) / n, y0, x0 + (a * i) / n, y1, S));
      break;
    }
    case 'thin':
      out.push(rect(x0, y0, a, d, `fill="${o.stroke}" stroke="none"`));
      break;
    case 'rail':
      out.push(line(x0, 0, x1, 0, S), circle(x0, 0, Math.max(15, d * 0.3), `fill="${o.stroke}"`), circle(x1, 0, Math.max(15, d * 0.3), `fill="${o.stroke}"`));
      break;
    case 'round':
      out.push(ellipse(0, 0, a / 2, d / 2, `${F} ${S}`));
      break;
    case 'lamp':
      out.push(circle(0, 0, m / 2, `${F} ${S}`), line(-m / 2, 0, m / 2, 0, S), line(0, -m / 2, 0, m / 2, S));
      break;
    case 'box':
      out.push(base);
      break;
    case 'rug':
      out.push(rect(x0, y0, a, d, `${F} ${S}`));
      out.push(rect(x0 + 60, y0 + 60, a - 120, d - 120, `${NF} ${S} stroke-dasharray="${f(o.thin * 3)} ${f(o.thin * 3)}"`));
      break;
    case 'plant': {
      out.push(circle(0, 0, m / 2, `${F} ${S}`));
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3;
        out.push(ellipse(Math.cos(ang) * m * 0.2, Math.sin(ang) * m * 0.2, m * 0.16, m * 0.09, `${NF} ${S} transform="rotate(${f((ang * 180) / Math.PI)} ${f(Math.cos(ang) * m * 0.2)} ${f(Math.sin(ang) * m * 0.2)})"`));
      }
      break;
    }
    case 'piano':
      out.push(base);
      out.push(rect(x0, y1 - d * 0.25, a, d * 0.25, `${NF} ${S}`));
      for (let x = x0 + a / 26; x < x1; x += a / 26) out.push(line(x, y1 - d * 0.25, x, y1, S));
      break;
    case 'fireplace':
      out.push(base);
      out.push(poly([[x0 + a * 0.2, y0 + d * 0.15], [x1 - a * 0.2, y0 + d * 0.15], [x1 - a * 0.1, y1], [x0 + a * 0.1, y1]], `${NF} ${S}`));
      break;
    case 'pool':
      out.push(rrect(x0, y0, a, d, 60, `${F} ${S}`));
      out.push(rect(x0 + 120, y0 + 120, a - 240, d - 240, `${NF} ${S}`));
      for (const [cx, cy] of [[x0 + 120, y0 + 120], [0, y0 + 120], [x1 - 120, y0 + 120], [x0 + 120, y1 - 120], [0, y1 - 120], [x1 - 120, y1 - 120]]) out.push(circle(cx, cy, 45, `fill="${o.stroke}"`));
      break;
    case 'treadmill':
      out.push(rrect(x0, y0, a, d, 60, `${F} ${S}`));
      out.push(rect(x0 + a * 0.15, y0 + d * 0.15, a * 0.7, d * 0.75, `${NF} ${S}`));
      break;
    case 'hedge': {
      const n = Math.max(2, Math.round(a / Math.max(300, d)));
      const r = Math.min(d / 2, a / n / 1.6);
      for (let i = 0; i < n; i++) out.push(circle(x0 + (a * (i + 0.5)) / n, 0, r, `fill="${o.green || o.fill}" ${S}`));
      break;
    }
    case 'planting':
      out.push(rect(x0, y0, a, d, `fill="${o.green || o.fill}" ${S}`));
      for (let x = x0 + 250; x < x1; x += 450) for (let y = y0 + 250; y < y1; y += 450) out.push(circle(x, y, 120, `${NF} ${S}`));
      break;
    case 'rack': {
      out.push(rect(x0, y0, a, d, `${NF} ${S}`));
      const n = Math.max(2, Math.floor(a / 400));
      for (let i = 0; i <= n; i++) out.push(line(x0 + (a * i) / n, y0, x0 + (a * i) / n, y1, S));
      break;
    }
    case 'car':
      out.push(rrect(x0, y0, a, d, Math.min(a, d) * 0.2, `${F} ${S}`));
      out.push(rrect(x0 + a * 0.1, y0 + d * 0.28, a * 0.8, d * 0.42, Math.min(a, d) * 0.12, `${NF} ${S}`));
      break;
    default: {
      out.push(base);
      if (o.label) out.push(furnLabel(o.label, a, d, o));
      return out.join('');
    }
  }
  return out.join('');
}

function chairAt(cx, cy, w, d, rot, o) {
  const S = `stroke="${o.stroke}" stroke-width="${f(o.thin)}"`;
  return `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${rot})">${rrect(-w / 2, -d / 2 + d * 0.15, w, d * 0.85, 40, `fill="${o.fill}" ${S}`)}${rrect(-w / 2, -d / 2, w, d * 0.2, 30, `fill="${o.stroke}" stroke="none"`)}</g>`;
}

function furnLabel(text, a, d, o) {
  const size = o.labelSize;
  const w = text.length * size * 0.56;
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (w <= a * 0.92 && size <= d * 0.9) {
    return `<text x="0" y="${f(size * 0.35)}" font-size="${f(size)}" text-anchor="middle" fill="${o.labelColor}" font-family='${o.font}' transform="rotate(${-o.rot || 0})">${esc}</text>`;
  }
  if (w <= d * 0.92 && size <= a * 0.9) {
    return `<text x="0" y="${f(size * 0.35)}" font-size="${f(size)}" text-anchor="middle" fill="${o.labelColor}" font-family='${o.font}' transform="rotate(-90)">${esc}</text>`;
  }
  return '';
}
