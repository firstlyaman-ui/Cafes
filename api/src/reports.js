/**
 * Owner reports, built from orders and order_items for a date range.
 *
 * All money is added up in paise (whole numbers) and turned back into rupees
 * only for the response. "Sales" means orders that were paid and not
 * cancelled. Days and hours are in the cafe's time zone (tzOffsetMin).
 */

const { fromMinor, toMinor } = require("./money");

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function orderMinor(o, key) {
  const m = o[`${key}_minor`];
  if (m !== undefined && m !== null && m !== "") return Number(m);
  return toMinor(o[key]);
}

function isSale(o) {
  return String(o.status) !== "cancelled" && Number(o.paid_at) > 0;
}

/** Local calendar date (YYYY-MM-DD), weekday and hour for a timestamp. */
function localParts(ts, tzOffsetMin) {
  const d = new Date(Number(ts) + tzOffsetMin * 60 * 1000);
  return {
    date: d.toISOString().slice(0, 10),
    weekday: d.getUTCDay(),
    hour: d.getUTCHours(),
  };
}

/** Midnight of the local day containing ts, as a UTC timestamp. */
function localDayStart(ts, tzOffsetMin) {
  const shifted = Number(ts) + tzOffsetMin * 60 * 1000;
  return shifted - (((shifted % DAY) + DAY) % DAY) - tzOffsetMin * 60 * 1000;
}

function pct(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

function money(minor) {
  return fromMinor(Math.round(minor));
}

/** Headline numbers for a set of orders. */
function headline(orders) {
  let sales = 0;
  let tax = 0;
  let count = 0;
  let cancelled = 0;
  let cancelledValue = 0;
  let open = 0;
  const pay = { cash: 0, upi: 0, card: 0 };
  const payCount = { cash: 0, upi: 0, card: 0 };
  for (const o of orders) {
    const status = String(o.status);
    if (status === "cancelled") {
      cancelled++;
      cancelledValue += orderMinor(o, "total");
      continue;
    }
    if (status === "new" || status === "preparing" || status === "ready") open++;
    if (!isSale(o)) continue;
    const total = orderMinor(o, "total");
    sales += total;
    tax += orderMinor(o, "tax");
    count++;
    const m = ["cash", "upi", "card"].includes(o.payment_method) ? o.payment_method : "cash";
    pay[m] += total;
    payCount[m]++;
  }
  return {
    sales: money(sales),
    orders: count,
    averageBill: count ? money(sales / count) : 0,
    tax: money(tax),
    cash: money(pay.cash),
    upi: money(pay.upi),
    card: money(pay.card),
    paymentCounts: payCount,
    openOrders: open,
    cancelledOrders: cancelled,
    cancelledValue: money(cancelledValue),
  };
}

function change(now, before) {
  if (!before) return now ? null : 0;
  return Math.round(((now - before) / before) * 1000) / 10;
}

/**
 * Menu engineering: popular if the item's share of quantity is at least 70% of
 * an even share; profitable if its margin per plate is at least the weighted
 * average. Items without a cost get no class.
 */
function classifyItems(rows) {
  const withCost = rows.filter((r) => r.marginPerUnit !== null);
  const totalQty = rows.reduce((s, r) => s + r.qty, 0);
  const evenShare = rows.length ? 1 / rows.length : 0;
  const qtyWithCost = withCost.reduce((s, r) => s + r.qty, 0);
  const avgMargin = qtyWithCost ? withCost.reduce((s, r) => s + r.marginPerUnit * r.qty, 0) / qtyWithCost : 0;
  for (const r of rows) {
    const popular = totalQty > 0 && r.qty / totalQty >= 0.7 * evenShare;
    if (r.marginPerUnit === null) {
      r.matrix = null;
      continue;
    }
    const profitable = r.marginPerUnit >= avgMargin;
    r.matrix = popular && profitable ? "star" : popular ? "plowhorse" : profitable ? "puzzle" : "dog";
  }
  return { averageMargin: money(avgMargin) };
}

/**
 * Build the full report.
 * orders: rows placed in [from, to); prevOrders: the same span one week earlier;
 * items: order_items rows in [from, to); menu: current item rows; categories: rows;
 * earlierPhones: set of phone numbers seen before `from`.
 */
function buildReport({ cafe, from, to, tzOffsetMin = 330, orders, prevOrders = [], items = [], menu = [], categories = [], earlierPhones = new Set() }) {
  const sales = orders.filter(isSale);
  const saleIds = new Set(sales.map((o) => o.id));
  const soldItems = items.filter((r) => saleIds.has(r.order_id));
  const now = headline(orders);
  const before = headline(prevOrders);

  // Sales by day, filling empty days so charts have no gaps.
  const byDayMap = new Map();
  for (let t = localDayStart(from, tzOffsetMin); t < to; t += DAY) {
    byDayMap.set(localParts(t, tzOffsetMin).date, { date: localParts(t, tzOffsetMin).date, sales: 0, orders: 0 });
  }
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const o of sales) {
    const p = localParts(o.created_at, tzOffsetMin);
    const day = byDayMap.get(p.date) || { date: p.date, sales: 0, orders: 0 };
    day.sales += orderMinor(o, "total");
    day.orders++;
    byDayMap.set(p.date, day);
    heat[p.weekday][p.hour] += orderMinor(o, "total");
  }
  const byDay = [...byDayMap.values()]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => ({ ...d, sales: money(d.sales) }));
  const heatmap = heat.map((hours, i) => ({ weekday: WEEKDAYS[i], hours: hours.map(money) }));

  // Items and menu
  const menuById = Object.fromEntries(menu.map((m) => [m.id, m]));
  const catName = Object.fromEntries(categories.map((c) => [c.id, c.name]));
  const itemAgg = new Map();
  let addonLines = 0;
  let addonEligible = 0;
  for (const r of soldItems) {
    const a = itemAgg.get(r.item_id) || { itemId: r.item_id, name: r.name, categoryId: r.category_id, qty: 0, revenueMinor: 0, costMinor: 0, costKnown: true };
    a.qty += Number(r.qty);
    a.revenueMinor += Number(r.line_total_minor);
    const unitCost =
      r.unit_cost_minor !== null && r.unit_cost_minor !== undefined
        ? Number(r.unit_cost_minor)
        : menuById[r.item_id] && menuById[r.item_id].cost !== null && menuById[r.item_id].cost !== undefined && menuById[r.item_id].cost !== ""
          ? toMinor(menuById[r.item_id].cost)
          : null;
    if (unitCost === null) a.costKnown = false;
    else a.costMinor += unitCost * Number(r.qty);
    itemAgg.set(r.item_id, a);
    const m = menuById[r.item_id];
    let hasOptions = false;
    try {
      hasOptions = !!(m && JSON.parse(m.modifiers || "[]").some((g) => (g.options || []).some((o) => Number(o.price) > 0)));
    } catch (_) {}
    if (hasOptions) {
      addonEligible += Number(r.qty);
      if (Number(r.has_addon)) addonLines += Number(r.qty);
    }
  }
  const itemRevenue = [...itemAgg.values()].reduce((s, a) => s + a.revenueMinor, 0);
  const itemRows = [...itemAgg.values()]
    .map((a) => ({
      itemId: a.itemId,
      name: a.name,
      category: catName[a.categoryId] || "",
      qty: a.qty,
      revenue: money(a.revenueMinor),
      share: pct(a.revenueMinor, itemRevenue),
      marginPerUnit: a.costKnown && a.qty ? (a.revenueMinor - a.costMinor) / a.qty : null,
    }))
    .sort((x, y) => y.revenue - x.revenue);
  const matrixInfo = classifyItems(itemRows);
  for (const r of itemRows) r.marginPerUnit = r.marginPerUnit === null ? null : money(r.marginPerUnit);
  // Items on the menu that sold nothing in the range.
  const unsold = menu
    .filter((m) => !itemAgg.has(m.id) && Number(m.active ?? 1) !== 0)
    .map((m) => ({ itemId: m.id, name: m.name, category: catName[m.category_id] || "" }));

  const catAgg = new Map();
  for (const a of itemAgg.values()) {
    const key = catName[a.categoryId] || "Other";
    catAgg.set(key, (catAgg.get(key) || 0) + a.revenueMinor);
  }
  const categoryMix = [...catAgg.entries()]
    .map(([name, v]) => ({ name, sales: money(v), share: pct(v, itemRevenue) }))
    .sort((x, y) => y.sales - x.sales);

  const dining = { dine_in: 0, takeaway: 0 };
  for (const o of sales) dining[o.dining_option === "takeaway" ? "takeaway" : "dine_in"] += orderMinor(o, "total");

  // Guests (only orders that left a phone number)
  const phones = new Map();
  for (const o of sales) {
    const ph = String(o.phone || "").replace(/\D/g, "");
    if (ph.length < 8) continue;
    const g = phones.get(ph) || { visits: 0, spentMinor: 0, name: o.guest_name || "Guest" };
    g.visits++;
    g.spentMinor += orderMinor(o, "total");
    phones.set(ph, g);
  }
  let newGuests = 0;
  let returning = 0;
  for (const [ph, g] of phones) {
    if (earlierPhones.has(ph) || g.visits > 1) returning++;
    else newGuests++;
  }
  const topGuests = [...phones.entries()]
    .sort((a, b) => b[1].spentMinor - a[1].spentMinor)
    .slice(0, 10)
    .map(([ph, g]) => ({ name: g.name, phoneEnd: ph.slice(-4), visits: g.visits, spent: money(g.spentMinor) }));

  // Operations
  const prepTimes = [];
  let late = 0;
  let withReady = 0;
  const toCash = [];
  for (const o of sales) {
    const paid = Number(o.paid_at) || 0;
    const ready = Number(o.ready_at) || 0;
    if (paid && o.created_at) toCash.push(paid - Number(o.created_at));
    if (ready && paid && ready >= paid) {
      prepTimes.push(ready - paid);
      withReady++;
      if (ready - Number(o.created_at) > (Number(o.estimated_wait) || 0) * 60 * 1000 + 2 * 60 * 1000) late++;
    }
  }
  const avgMin = (arr) => (arr.length ? Math.round((arr.reduce((s, x) => s + x, 0) / arr.length / 60000) * 10) / 10 : 0);
  const reasons = new Map();
  for (const o of orders) {
    if (String(o.status) !== "cancelled") continue;
    const r = String(o.cancel_reason || "No reason given");
    reasons.set(r, (reasons.get(r) || 0) + 1);
  }
  const tables = new Map();
  for (const o of sales) {
    const t = String(o.table_no || "");
    const x = tables.get(t) || { table: t, orders: 0, salesMinor: 0 };
    x.orders++;
    x.salesMinor += orderMinor(o, "total");
    tables.set(t, x);
  }

  // Daily close
  const rawRate = Number(cafe.tax_rate) || 0;
  // Cafes keep the rate as a fraction (0.05); show it as a percent (5).
  const rate = rawRate > 0 && rawRate <= 1 ? Math.round(rawRate * 10000) / 100 : rawRate;
  const isGst = String(cafe.tax_name || "").toUpperCase() === "GST";
  const taxMinor = sales.reduce((s, o) => s + orderMinor(o, "tax"), 0);
  const cgst = isGst ? Math.floor(taxMinor / 2) : 0;
  const offerSales = sales.filter((o) => orderMinor(o, "discount") > 0);
  const offers = {
    orders: offerSales.length,
    discountGiven: money(offerSales.reduce((s, o) => s + orderMinor(o, "discount"), 0)),
    stampRewards: offerSales.filter((o) => Number(o.reward_used)).length,
    salesWithOffer: money(offerSales.reduce((s, o) => s + orderMinor(o, "total"), 0)),
  };

  return {
    range: { from, to, tzOffsetMin },
    currency: cafe.currency || "INR",
    today: {
      ...now,
      vsLastWeek: {
        sales: change(now.sales, before.sales),
        orders: change(now.orders, before.orders),
        averageBill: change(now.averageBill, before.averageBill),
      },
      lastWeek: { sales: before.sales, orders: before.orders, averageBill: before.averageBill },
    },
    byDay,
    heatmap,
    items: itemRows,
    unsoldItems: unsold,
    menuMatrix: { ...matrixInfo, costsMissing: itemRows.filter((r) => r.matrix === null).length },
    addOnRate: pct(addonLines, addonEligible),
    categoryMix,
    offers,
    dining: { dineIn: money(dining.dine_in), takeaway: money(dining.takeaway) },
    guests: { withPhone: phones.size, newGuests, returning, repeatRate: pct(returning, phones.size), top: topGuests },
    operations: {
      averagePrepMinutes: avgMin(prepTimes),
      averageOrderToCashMinutes: avgMin(toCash),
      lateOrders: late,
      latePercent: pct(late, withReady),
      cancellations: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
      byTable: [...tables.values()].map((x) => ({ table: x.table, orders: x.orders, sales: money(x.salesMinor) })).sort((a, b) => b.sales - a.sales),
    },
    close: {
      cashExpected: now.cash,
      upi: now.upi,
      card: now.card,
      taxName: cafe.tax_name || "Tax",
      taxRate: rate,
      taxCollected: money(taxMinor),
      cgst: isGst ? money(cgst) : null,
      sgst: isGst ? money(taxMinor - cgst) : null,
      sales: now.sales,
      orders: now.orders,
    },
  };
}

function csvCell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  // Stop spreadsheet apps from running a cell as a formula.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** One row per order, for the accountant. Opens in Excel or Google Sheets. */
function ordersCsv(orders, items, tzOffsetMin = 330) {
  const byOrder = new Map();
  for (const r of items) {
    const list = byOrder.get(r.order_id) || [];
    list.push(`${r.qty} x ${r.name}${r.options ? ` (${r.options})` : ""}`);
    byOrder.set(r.order_id, list);
  }
  const head = ["Order", "Date", "Time", "Table", "Dine-in or takeaway", "Status", "Payment", "Items", "Subtotal", "Discount", "Offer", "Tax", "Total", "Cancel reason", "Bill no."];
  const rows = [head.join(",")];
  const sorted = [...orders].sort((a, b) => Number(a.created_at) - Number(b.created_at));
  for (const o of sorted) {
    const d = new Date(Number(o.created_at) + tzOffsetMin * 60 * 1000).toISOString();
    rows.push(
      [
        o.id,
        d.slice(0, 10),
        d.slice(11, 16),
        o.table_no,
        o.dining_option === "takeaway" ? "Takeaway" : "Dine-in",
        o.status,
        o.payment_method || "",
        (byOrder.get(o.id) || []).join("; "),
        money(orderMinor(o, "subtotal")).toFixed(2),
        money(orderMinor(o, "discount")).toFixed(2),
        Number(o.reward_used) ? "Stamp card" : o.promo_code === "HAPPY HOUR" ? "Happy hour" : o.promo_code || "",
        money(orderMinor(o, "tax")).toFixed(2),
        money(orderMinor(o, "total")).toFixed(2),
        o.cancel_reason || "",
        o.invoice_no || "",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return "﻿" + rows.join("\r\n") + "\r\n";
}

module.exports = { buildReport, ordersCsv, localDayStart, isSale };
