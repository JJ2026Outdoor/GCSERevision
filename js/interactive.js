// Three tap-based question types, used in daily and topic revision:
//   order  { items: [...in the correct order] }          answer: array of items
//   match  { pairs: [[left, right], ...] }               answer: { leftIndex: right }
//   table  { columns: [...], rows: [[cell, ...], ...] }  answer: array, one per blank
// A table cell is either text, or { a: "750" } for a blank she fills in.
// Tapping (not dragging) so it works the same with a mouse, a finger or a keyboard.

export const INTERACTIVE_TYPES = ["order", "match", "table"];

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Shuffled once per question object, so moving back to it keeps the same layout.
const layouts = new WeakMap();
function scrambled(q, list) {
  if (!layouts.has(q)) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    // Never hand her the answer by leaving it in the right order.
    if (out.length > 1 && out.every((v, i) => v === list[i])) out.push(out.shift());
    layouts.set(q, out);
  }
  return layouts.get(q);
}

export const blanks = (q) => q.rows.flat().filter((c) => typeof c === "object");

export function renderInteractiveHtml(q, savedAnswer) {
  if (q.type === "table") {
    let n = 0;
    const body = q.rows
      .map((row) => `<tr>${row
        .map((cell, col) => {
          if (typeof cell !== "object") return `<td>${escapeHtml(cell)}</td>`;
          const i = n++;
          const value = savedAnswer && savedAnswer[i] !== undefined ? savedAnswer[i] : "";
          return `<td><input type="text" inputmode="decimal" class="table-blank" data-i="${i}" value="${escapeHtml(value)}" autocomplete="off" aria-label="${escapeHtml(`${q.columns[col]}, ${row[0]}`)}" /></td>`;
        })
        .join("")}</tr>`)
      .join("");
    return `<div class="table-fill-wrap"><table class="table-fill"><thead><tr>${q.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  return `<div class="tap-question" id="tap-question"></div>`;
}

// onAnswer(value) is called on every change; undefined means "nothing answered".
export function setupInteractive(q, savedAnswer, onAnswer) {
  if (q.type === "table") {
    const inputs = [...document.querySelectorAll(".table-blank")];
    inputs.forEach((input) =>
      input.addEventListener("input", () => {
        const values = inputs.map((el) => el.value);
        onAnswer(values.some((v) => v.trim()) ? values : undefined);
      })
    );
    return;
  }

  const box = document.getElementById("tap-question");
  const button = (cls, attrs, text) => `<button type="button" class="tap-item ${cls}" ${attrs}>${text}</button>`;

  if (q.type === "order") {
    let chosen = Array.isArray(savedAnswer) ? savedAnswer.slice() : [];
    const draw = () => {
      const left = scrambled(q, q.items).filter((item) => !chosen.includes(item));
      box.innerHTML = `
        <div class="tap-help">Tap in order, first to last. Tap a numbered one to take it back.</div>
        <ol class="tap-chosen">${chosen.map((item, i) => `<li>${button("picked", `data-remove="${i}"`, `<span class="tap-badge">${i + 1}</span>${escapeHtml(item)}`)}</li>`).join("")}</ol>
        <div class="tap-pool">${left.map((item) => button("", `data-add="${escapeHtml(item)}"`, escapeHtml(item))).join("")}</div>`;
      box.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => update([...chosen, b.dataset.add])));
      box.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => update(chosen.filter((_, i) => i !== Number(b.dataset.remove)))));
    };
    const update = (next) => {
      chosen = next;
      onAnswer(chosen.length ? chosen : undefined);
      draw();
    };
    draw();
    return;
  }

  // match
  let pairs = { ...(savedAnswer || {}) };
  let active = null;
  const rights = () => scrambled(q, q.pairs.map((p) => p[1]));
  const draw = () => {
    const numberFor = (right) => Object.keys(pairs).find((k) => pairs[k] === right);
    const badge = (i) => (i === undefined ? "" : `<span class="tap-badge">${Number(i) + 1}</span>`);
    box.innerHTML = `
      <div class="tap-help">Tap one on the left, then its partner on the right.</div>
      <div class="tap-columns">
        <div>${q.pairs.map((p, i) => button(`${pairs[i] !== undefined ? "picked" : ""} ${active === i ? "active" : ""}`, `data-left="${i}" aria-pressed="${active === i}"`, badge(pairs[i] !== undefined ? i : undefined) + escapeHtml(p[0]))).join("")}</div>
        <div>${rights().map((r) => button(numberFor(r) !== undefined ? "picked" : "", `data-right="${escapeHtml(r)}"`, badge(numberFor(r)) + escapeHtml(r))).join("")}</div>
      </div>`;
    box.querySelectorAll("[data-left]").forEach((b) => b.addEventListener("click", () => {
      active = Number(b.dataset.left);
      draw();
    }));
    box.querySelectorAll("[data-right]").forEach((b) => b.addEventListener("click", () => {
      const right = b.dataset.right;
      const owner = numberFor(right);
      if (active === null) {
        if (owner === undefined) return;
        delete pairs[owner]; // tapping a used partner on its own frees it
      } else {
        if (owner !== undefined) delete pairs[owner];
        pairs[active] = right;
        active = null;
      }
      onAnswer(Object.keys(pairs).length ? { ...pairs } : undefined);
      draw();
    }));
  };
  draw();
}
