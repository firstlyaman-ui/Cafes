/**
 * Money as whole numbers of the smallest unit (paise, cents, paisa), so daily
 * totals never pick up rounding errors from decimal floats.
 */

const { parseModifiers } = require("./modifiers");

function toMinor(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

function fromMinor(minor) {
  const n = Number(minor);
  if (!Number.isFinite(n)) return 0;
  return n / 100;
}

/** Option names picked on a line, e.g. "Oat milk, Extra shot". */
function optionNames(line, modifiers) {
  const sels = Array.isArray(line.selections) ? line.selections : [];
  const names = [];
  for (const s of sels) {
    const g = modifiers.find((m) => m.id === s.groupId);
    const o = g && g.options.find((x) => x.id === s.optionId);
    if (o) names.push(o.name);
  }
  if (!names.length) {
    if (line.milk) names.push(`${String(line.milk).replace(/^\w/, (c) => c.toUpperCase())} milk`);
    if (line.extraShot) names.push("Extra shot");
  }
  return names;
}

/** True when the guest paid for at least one option on the line (an add-on). */
function hasPaidAddon(line, modifiers) {
  const sels = Array.isArray(line.selections) ? line.selections : [];
  for (const s of sels) {
    const g = modifiers.find((m) => m.id === s.groupId);
    const o = g && g.options.find((x) => x.id === s.optionId);
    if (o && Number(o.price) > 0) return true;
  }
  return !!line.extraShot || line.milk === "oat" || line.milk === "almond";
}

/**
 * Rows for the order_items table from an order's priced lines.
 * itemInfo maps item id to its row (category_id, cost, modifiers).
 */
function linesToOrderItems(lines, { orderId, cafeId, createdAt, itemInfo = {} }) {
  const out = [];
  for (const l of Array.isArray(lines) ? lines : []) {
    const itemId = String(l.itemId || l.item_id || "");
    if (!itemId) continue;
    const info = itemInfo[itemId] || {};
    const modifiers = parseModifiers(info.modifiers);
    const qty = Math.max(1, Math.floor(Number(l.qty) || 1));
    const unit = toMinor(l.unitPrice ?? l.unit_price ?? 0);
    const cost = info.cost === undefined || info.cost === null || info.cost === "" ? null : toMinor(info.cost);
    out.push({
      order_id: orderId,
      cafe_id: cafeId,
      item_id: itemId,
      category_id: String(info.category_id || ""),
      name: String(l.name || info.name || "Item"),
      qty,
      unit_price_minor: unit,
      line_total_minor: unit * qty,
      unit_cost_minor: cost,
      options: optionNames(l, modifiers).join(", "),
      selections: JSON.stringify(Array.isArray(l.selections) ? l.selections : []),
      has_addon: hasPaidAddon(l, modifiers) ? 1 : 0,
      created_at: createdAt,
    });
  }
  return out;
}

module.exports = { toMinor, fromMinor, linesToOrderItems, optionNames, hasPaidAddon };
