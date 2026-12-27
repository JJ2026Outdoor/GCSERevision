// Small SVG diagrams drawn from a question's own numbers, so the picture
// always matches the wording. Each function returns a data: URI that goes in
// the question's `image` field.

const W = 320;
const H = 220;

function uri(body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, sans-serif" font-size="15" text-anchor="middle"><rect width="${W}" height="${H}" fill="#fff"/>${body}<text x="${W - 6}" y="${H - 6}" font-size="10" text-anchor="end" fill="#555">Not drawn to scale</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
const text = (x, y, s, anchor = "middle") => `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="#111">${s}</text>`;
const shape = (points) => `<polygon points="${points.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#111" stroke-width="2"/>`;
const line = (x1, y1, x2, y2, dashed) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111" stroke-width="2"${dashed ? ' stroke-dasharray="5 4"' : ""}/>`;

// Fit a w-by-h shape into a box, keeping proportions but never so thin that
// the labels collide.
function fit(w, h, maxW, maxH) {
  const k = Math.min(maxW / w, maxH / h);
  return [Math.max(70, w * k), Math.max(55, h * k)];
}

export function rectangleDiagram(length, width) {
  const [w, h] = fit(length, width, 200, 140);
  const x = (W - w) / 2;
  const y = (H - h) / 2 - 10;
  return uri(shape([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) + text(W / 2, y + h + 20, `${length} cm`) + text(x - 8, y + h / 2 + 5, `${width} cm`, "end"));
}

export function cuboidDiagram(length, width, height) {
  const [w, h] = fit(length, height, 140, 100);
  const d = 35 + width * 3;
  const [dx, dy] = [d * 0.75, -d * 0.55];
  const x = (W - w - dx) / 2 + 10;
  const y = 85;
  const front = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  return uri(
    shape(front) +
      shape([[x, y], [x + dx, y + dy], [x + w + dx, y + dy], [x + w, y]]) +
      shape([[x + w, y], [x + w + dx, y + dy], [x + w + dx, y + h + dy], [x + w, y + h]]) +
      text(x + w / 2, y + h + 20, `${length} cm`) +
      text(x - 8, y + h / 2 + 5, `${height} cm`, "end") +
      text(x + w + dx / 2 + 8, y + h + dy / 2 + 16, `${width} cm`, "start")
  );
}

export function rightTriangleDiagram(base, height) {
  const [w, h] = fit(base, height, 190, 140);
  const x = (W - w) / 2;
  const y = 30 + h;
  return uri(
    shape([[x, y], [x + w, y], [x, y - h]]) +
      `<path d="M${x + 12},${y} v-12 h-12" fill="none" stroke="#111" stroke-width="1.5"/>` +
      text(x + w / 2, y + 20, `${base} cm`) +
      text(x - 8, y - h / 2 + 5, `${height} cm`, "end") +
      text(x + w / 2 + 12, y - h / 2 - 6, "?", "start")
  );
}

export function triangleAnglesDiagram(left, right, unknown) {
  return uri(shape([[40, 170], [280, 170], [134, 37]]) + text(78, 162, left) + text(235, 162, right) + text(136, 72, unknown));
}

export function squareDiagram(side) {
  return uri(shape([[90, 30], [230, 30], [230, 170], [90, 170]]) + text(160, 190, `${side} cm`));
}

export function circleRadiusDiagram(radius) {
  return uri(`<circle cx="160" cy="105" r="85" fill="none" stroke="#111" stroke-width="2"/><circle cx="160" cy="105" r="3" fill="#111"/>` + line(160, 105, 245, 105, true) + text(202, 98, `${radius} cm`));
}
