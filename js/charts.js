// Graphiques SVG légers (pas de librairie à charger).
import { esc } from './ui.js';

// Barres verticales. items: [{ label, value, value2? }]
export function bars(items, { height = 150, unit = '', fmt = (v) => v, stacked = false } = {}) {
  const W = 340, H = height, padL = 30, padB = 22, padT = 14;
  const max = Math.max(1, ...items.map((i) => (stacked ? (i.value || 0) + (i.value2 || 0) : i.value || 0)));
  const nice = niceMax(max);
  const bw = (W - padL - 6) / Math.max(1, items.length);
  const y = (v) => padT + (H - padT - padB) * (1 - v / nice);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (let k = 0; k <= 2; k++) {
    const v = (nice / 2) * k;
    s += `<line class="grid" x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${padL - 4}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(v))}</text>`;
  }
  items.forEach((it, i) => {
    const x = padL + i * bw + bw * 0.18, w = bw * 0.64;
    const v1 = it.value || 0;
    if (v1 > 0) s += `<rect class="bar" x="${x}" y="${y(v1)}" width="${w}" height="${y(0) - y(v1)}" rx="3"><title>${esc(it.label)} : ${esc(fmt(v1))}${unit}</title></rect>`;
    if (stacked && it.value2) s += `<rect class="bar2" x="${x}" y="${y(v1 + it.value2)}" width="${w}" height="${y(0) - y(it.value2)}" rx="3"/>`;
    if (items.length <= 16 || i % 2 === 0) s += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${esc(it.label)}</text>`;
  });
  return s + '</svg>';
}

// Nuage de points : heures d'étude (x) vs note (y). points: [{ x, y, label }]
export function scatter(points, { xLabel = 'heures', yLabel = 'note' } = {}) {
  const W = 340, H = 210, padL = 34, padB = 30, padT = 12, padR = 12;
  const maxX = niceMax(Math.max(1, ...points.map((p) => p.x)));
  const minY = Math.max(0, Math.floor(Math.min(100, ...points.map((p) => p.y)) / 10) * 10 - 10);
  const X = (v) => padL + (W - padL - padR) * (v / maxX);
  const Y = (v) => padT + (H - padT - padB) * (1 - (v - minY) / (100 - minY));
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (let v = minY; v <= 100; v += Math.max(10, Math.round((100 - minY) / 4 / 10) * 10)) {
    s += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${padL - 4}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  for (let k = 0; k <= 4; k++) {
    const v = (maxX / 4) * k;
    s += `<text x="${X(v)}" y="${H - 14}" text-anchor="middle">${Math.round(v * 10) / 10}</text>`;
  }
  s += `<text x="${W - padR}" y="${H - 2}" text-anchor="end">${esc(xLabel)}</text><text x="2" y="${padT - 2}">${esc(yLabel)}</text>`;
  // droite de tendance si 3 points et plus
  if (points.length >= 3) {
    const n = points.length, mx = points.reduce((a, p) => a + p.x, 0) / n, my = points.reduce((a, p) => a + p.y, 0) / n;
    const num = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0), den = points.reduce((a, p) => a + (p.x - mx) ** 2, 0) || 1;
    const b = num / den, a0 = my - b * mx;
    const clampY = (v) => Math.min(100, Math.max(minY, v));
    s += `<line x1="${X(0)}" y1="${Y(clampY(a0))}" x2="${X(maxX)}" y2="${Y(clampY(a0 + b * maxX))}" stroke="var(--accent)" stroke-dasharray="4 4" stroke-width="1.5"/>`;
  }
  points.forEach((p) => {
    s += `<circle class="dot" cx="${X(p.x)}" cy="${Y(p.y)}" r="6"><title>${esc(p.label)} : ${p.x.toFixed(1)} h → ${p.y}%</title></circle>`;
    s += `<text class="label" x="${X(p.x) + 8}" y="${Y(p.y) - 7}">${esc(p.label.slice(0, 14))}</text>`;
  });
  return s + '</svg>';
}

function niceMax(v) {
  if (v <= 1) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
