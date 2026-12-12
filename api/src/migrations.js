/**
 * Numbered database migrations that each run once.
 *
 * Older columns are still added by the additive checks in db.js and
 * postgres-store.js. Everything from Phase 2 on lives here, recorded in the
 * schema_migrations table so a cold start doesn't repeat the work.
 *
 * Each migration lists SQL for both databases and may have a backfill step.
 * A backfill gets a tiny driver with all(sql, args) and run(sql, args) that
 * takes "?" placeholders on both databases.
 */

const { linesToOrderItems, toMinor } = require("./money");

/** Ignore "column already exists" so a half-applied migration can finish. */
function isAlreadyThere(err) {
  const msg = String((err && err.message) || err || "").toLowerCase();
  return msg.includes("duplicate column") || msg.includes("already exists");
}

const MIGRATIONS = [
  {
    version: 1,
    name: "order money in paise, payment details, tax snapshot, order_items, item cost",
    sqlite: [
      "ALTER TABLE orders ADD COLUMN tax_rate REAL",
      "ALTER TABLE orders ADD COLUMN subtotal_minor INTEGER",
      "ALTER TABLE orders ADD COLUMN tax_minor INTEGER",
      "ALTER TABLE orders ADD COLUMN total_minor INTEGER",
      "ALTER TABLE orders ADD COLUMN paid_at INTEGER",
      "ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT ''",
      "ALTER TABLE orders ADD COLUMN paid_by TEXT DEFAULT ''",
      "ALTER TABLE orders ADD COLUMN ready_at INTEGER",
      "ALTER TABLE orders ADD COLUMN closed_at INTEGER",
      "ALTER TABLE orders ADD COLUMN cancelled_at INTEGER",
      "ALTER TABLE items ADD COLUMN cost REAL",
      `CREATE TABLE IF NOT EXISTS order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL,
        cafe_id INTEGER NOT NULL,
        item_id TEXT NOT NULL,
        category_id TEXT DEFAULT '',
        name TEXT NOT NULL,
        qty INTEGER NOT NULL,
        unit_price_minor INTEGER NOT NULL,
        line_total_minor INTEGER NOT NULL,
        unit_cost_minor INTEGER,
        options TEXT DEFAULT '',
        selections TEXT DEFAULT '[]',
        has_addon INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      )`,
      "CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)",
      "CREATE INDEX IF NOT EXISTS idx_order_items_cafe_created ON order_items(cafe_id, created_at)",
      "CREATE INDEX IF NOT EXISTS idx_orders_cafe_status ON orders(cafe_id, status)",
      "CREATE INDEX IF NOT EXISTS idx_orders_cafe_paid ON orders(cafe_id, paid_at)",
    ],
    postgres: [
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_rate DOUBLE PRECISION",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal_minor BIGINT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_minor BIGINT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS total_minor BIGINT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at BIGINT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT ''",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_by TEXT DEFAULT ''",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS ready_at BIGINT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS closed_at BIGINT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at BIGINT",
      "ALTER TABLE items ADD COLUMN IF NOT EXISTS cost DOUBLE PRECISION",
      `CREATE TABLE IF NOT EXISTS order_items (
        id BIGSERIAL PRIMARY KEY,
        order_id TEXT NOT NULL,
        cafe_id INTEGER NOT NULL,
        item_id TEXT NOT NULL,
        category_id TEXT DEFAULT '',
        name TEXT NOT NULL,
        qty INTEGER NOT NULL,
        unit_price_minor BIGINT NOT NULL,
        line_total_minor BIGINT NOT NULL,
        unit_cost_minor BIGINT,
        options TEXT DEFAULT '',
        selections TEXT DEFAULT '[]',
        has_addon INTEGER DEFAULT 0,
        created_at BIGINT NOT NULL
      )`,
      "CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)",
      "CREATE INDEX IF NOT EXISTS idx_order_items_cafe_created ON order_items(cafe_id, created_at)",
      "CREATE INDEX IF NOT EXISTS idx_orders_cafe_status ON orders(cafe_id, status)",
      "CREATE INDEX IF NOT EXISTS idx_orders_cafe_paid ON orders(cafe_id, paid_at)",
    ],
    async backfill(db) {
      const cafes = await db.all("SELECT id, tax_rate FROM cafes");
      const rateFor = Object.fromEntries(cafes.map((c) => [c.id, Number(c.tax_rate) || 0]));
      const items = await db.all("SELECT id, category_id, cost FROM items");
      const itemInfo = Object.fromEntries(items.map((i) => [i.id, i]));
      const orders = await db.all(
        "SELECT id, cafe_id, items, subtotal, tax, total, status, status_at, updated_at, created_at FROM orders WHERE subtotal_minor IS NULL"
      );
      for (const o of orders) {
        const status = String(o.status || "new");
        // Before this change every order was paid in cash when staff approved it.
        const paidAt = status === "new" || status === "cancelled" ? null : Number(o.status_at) || Number(o.updated_at) || null;
        await db.run(
          `UPDATE orders SET subtotal_minor = ?, tax_minor = ?, total_minor = ?, tax_rate = ?,
             paid_at = ?, payment_method = ?, cancelled_at = ?
           WHERE id = ?`,
          [
            toMinor(o.subtotal),
            toMinor(o.tax),
            toMinor(o.total),
            rateFor[o.cafe_id] ?? 0,
            paidAt,
            paidAt ? "cash" : "",
            status === "cancelled" ? Number(o.status_at) || Number(o.updated_at) || null : null,
            o.id,
          ]
        );
        let lines = [];
        try {
          lines = typeof o.items === "string" ? JSON.parse(o.items || "[]") : o.items || [];
        } catch (_) {
          lines = [];
        }
        const have = await db.all("SELECT id FROM order_items WHERE order_id = ? LIMIT 1", [o.id]);
        if (have.length) continue;
        for (const r of linesToOrderItems(lines, { orderId: o.id, cafeId: o.cafe_id, createdAt: Number(o.created_at) || 0, itemInfo })) {
          await db.run(
            `INSERT INTO order_items (order_id, cafe_id, item_id, category_id, name, qty, unit_price_minor, line_total_minor, unit_cost_minor, options, selections, has_addon, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            orderItemArgs(r)
          );
        }
      }
    },
  },
  {
    version: 2,
    name: "cafe UPI ID for guest payments",
    sqlite: ["ALTER TABLE cafes ADD COLUMN upi_id TEXT"],
    postgres: ["ALTER TABLE cafes ADD COLUMN IF NOT EXISTS upi_id TEXT"],
  },
  {
    version: 3,
    name: "accept step, service calls, Hindi menu, GST and FSSAI details",
    sqlite: [
      "ALTER TABLE orders ADD COLUMN accepted_at INTEGER",
      "ALTER TABLE orders ADD COLUMN accepted_by TEXT DEFAULT ''",
      "ALTER TABLE cafes ADD COLUMN accept_orders INTEGER DEFAULT 1",
      "ALTER TABLE cafes ADD COLUMN gstin TEXT",
      "ALTER TABLE cafes ADD COLUMN fssai TEXT",
      "ALTER TABLE cafes ADD COLUMN review_url TEXT",
      "ALTER TABLE cafes ADD COLUMN logo_url TEXT",
      "ALTER TABLE items ADD COLUMN name_hi TEXT",
      "ALTER TABLE items ADD COLUMN description_hi TEXT",
      "ALTER TABLE categories ADD COLUMN name_hi TEXT",
      `CREATE TABLE IF NOT EXISTS service_calls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cafe_id INTEGER NOT NULL,
        table_no TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        done_at INTEGER,
        done_by TEXT DEFAULT ''
      )`,
      "CREATE INDEX IF NOT EXISTS idx_service_calls_cafe_open ON service_calls(cafe_id, done_at)",
      // Orders already in the system were never waiting for acceptance.
      "UPDATE orders SET accepted_at = created_at WHERE accepted_at IS NULL",
    ],
    postgres: [
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_at BIGINT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_by TEXT DEFAULT ''",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS accept_orders INTEGER DEFAULT 1",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS gstin TEXT",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS fssai TEXT",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS review_url TEXT",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS logo_url TEXT",
      "ALTER TABLE items ADD COLUMN IF NOT EXISTS name_hi TEXT",
      "ALTER TABLE items ADD COLUMN IF NOT EXISTS description_hi TEXT",
      "ALTER TABLE categories ADD COLUMN IF NOT EXISTS name_hi TEXT",
      `CREATE TABLE IF NOT EXISTS service_calls (
        id SERIAL PRIMARY KEY,
        cafe_id INTEGER NOT NULL,
        table_no TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        done_at BIGINT,
        done_by TEXT DEFAULT ''
      )`,
      "CREATE INDEX IF NOT EXISTS idx_service_calls_cafe_open ON service_calls(cafe_id, done_at)",
      "UPDATE orders SET accepted_at = created_at WHERE accepted_at IS NULL",
    ],
  },
  {
    version: 4,
    name: "GST bill numbers per financial year",
    sqlite: [
      "ALTER TABLE orders ADD COLUMN invoice_no TEXT",
      "CREATE TABLE IF NOT EXISTS invoice_counters (cafe_id INTEGER NOT NULL, fy TEXT NOT NULL, last INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (cafe_id, fy))",
    ],
    postgres: [
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_no TEXT",
      "CREATE TABLE IF NOT EXISTS invoice_counters (cafe_id INTEGER NOT NULL, fy TEXT NOT NULL, last INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (cafe_id, fy))",
    ],
  },
  {
    version: 5,
    name: "Guest consent for WhatsApp offers (DPDP Act)",
    sqlite: ["ALTER TABLE orders ADD COLUMN whatsapp_opt_in INTEGER NOT NULL DEFAULT 0"],
    postgres: ["ALTER TABLE orders ADD COLUMN IF NOT EXISTS whatsapp_opt_in INTEGER NOT NULL DEFAULT 0"],
  },
  {
    version: 6,
    name: "Promo codes and stamp card",
    sqlite: [
      "ALTER TABLE orders ADD COLUMN discount REAL NOT NULL DEFAULT 0",
      "ALTER TABLE orders ADD COLUMN promo_code TEXT",
      "ALTER TABLE orders ADD COLUMN reward_used INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE orders ADD COLUMN phone_key TEXT",
      "CREATE INDEX IF NOT EXISTS idx_orders_phone_key ON orders (cafe_id, phone_key)",
      "ALTER TABLE cafes ADD COLUMN stamps_goal INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE cafes ADD COLUMN reward_max REAL NOT NULL DEFAULT 0",
      `CREATE TABLE IF NOT EXISTS promo_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cafe_id INTEGER NOT NULL,
        code TEXT NOT NULL,
        kind TEXT NOT NULL,
        value REAL NOT NULL,
        min_subtotal REAL NOT NULL DEFAULT 0,
        max_uses INTEGER NOT NULL DEFAULT 0,
        uses INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        ends_at INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        UNIQUE (cafe_id, code)
      )`,
    ],
    postgres: [
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount DOUBLE PRECISION NOT NULL DEFAULT 0",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_code TEXT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS reward_used INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS phone_key TEXT",
      "CREATE INDEX IF NOT EXISTS idx_orders_phone_key ON orders (cafe_id, phone_key)",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS stamps_goal INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS reward_max DOUBLE PRECISION NOT NULL DEFAULT 0",
      `CREATE TABLE IF NOT EXISTS promo_codes (
        id SERIAL PRIMARY KEY,
        cafe_id INTEGER NOT NULL,
        code TEXT NOT NULL,
        kind TEXT NOT NULL,
        value DOUBLE PRECISION NOT NULL,
        min_subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
        max_uses INTEGER NOT NULL DEFAULT 0,
        uses INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        ends_at BIGINT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        UNIQUE (cafe_id, code)
      )`,
    ],
  },
  {
    version: 7,
    name: "Happy hours and combos",
    sqlite: [
      "ALTER TABLE cafes ADD COLUMN hh_percent INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE cafes ADD COLUMN hh_from TEXT",
      "ALTER TABLE cafes ADD COLUMN hh_to TEXT",
      "ALTER TABLE cafes ADD COLUMN hh_days TEXT",
      "ALTER TABLE cafes ADD COLUMN hh_category TEXT",
      "ALTER TABLE items ADD COLUMN includes TEXT",
    ],
    postgres: [
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS hh_percent INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS hh_from TEXT",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS hh_to TEXT",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS hh_days TEXT",
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS hh_category TEXT",
      "ALTER TABLE items ADD COLUMN IF NOT EXISTS includes TEXT",
    ],
  },
  {
    version: 8,
    name: "Pay at the end: one open bill per table",
    sqlite: [
      "ALTER TABLE cafes ADD COLUMN pay_at_end INTEGER NOT NULL DEFAULT 1",
      `CREATE TABLE IF NOT EXISTS tabs (
        id TEXT PRIMARY KEY,
        cafe_id TEXT NOT NULL,
        table_no TEXT NOT NULL,
        code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        opened_at INTEGER NOT NULL,
        closed_at INTEGER,
        payment_method TEXT,
        closed_by TEXT,
        invoice_no TEXT
      )`,
      "CREATE UNIQUE INDEX IF NOT EXISTS tabs_one_open ON tabs (cafe_id, table_no) WHERE status = 'open'",
      "CREATE INDEX IF NOT EXISTS idx_tabs_cafe ON tabs (cafe_id, status)",
      "ALTER TABLE orders ADD COLUMN tab_id TEXT",
      "ALTER TABLE orders ADD COLUMN tab_code TEXT",
      "CREATE INDEX IF NOT EXISTS idx_orders_tab ON orders (tab_id)",
    ],
    postgres: [
      "ALTER TABLE cafes ADD COLUMN IF NOT EXISTS pay_at_end INTEGER NOT NULL DEFAULT 1",
      `CREATE TABLE IF NOT EXISTS tabs (
        id TEXT PRIMARY KEY,
        cafe_id TEXT NOT NULL,
        table_no TEXT NOT NULL,
        code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        opened_at BIGINT NOT NULL,
        closed_at BIGINT,
        payment_method TEXT,
        closed_by TEXT,
        invoice_no TEXT
      )`,
      "CREATE UNIQUE INDEX IF NOT EXISTS tabs_one_open ON tabs (cafe_id, table_no) WHERE status = 'open'",
      "CREATE INDEX IF NOT EXISTS idx_tabs_cafe ON tabs (cafe_id, status)",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS tab_id TEXT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS tab_code TEXT",
      "CREATE INDEX IF NOT EXISTS idx_orders_tab ON orders (tab_id)",
    ],
  },
];

function orderItemArgs(r) {
  return [
    r.order_id,
    r.cafe_id,
    r.item_id,
    r.category_id,
    r.name,
    r.qty,
    r.unit_price_minor,
    r.line_total_minor,
    r.unit_cost_minor,
    r.options,
    r.selections,
    r.has_addon,
    r.created_at,
  ];
}

const ORDER_ITEM_INSERT = `INSERT INTO order_items (order_id, cafe_id, item_id, category_id, name, qty, unit_price_minor, line_total_minor, unit_cost_minor, options, selections, has_addon, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** Turn "?" placeholders into $1, $2… for Postgres. */
function pgSql(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

/**
 * Run every migration newer than the database's recorded version.
 * driver: { dialect: "sqlite" | "postgres", exec(sql), all(sql, args), run(sql, args) }
 */
async function runMigrations(driver) {
  await driver.exec(
    driver.dialect === "postgres"
      ? "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at BIGINT)"
      : "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at INTEGER)"
  );
  const done = new Set((await driver.all("SELECT version FROM schema_migrations")).map((r) => Number(r.version)));
  const applied = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    for (const sql of m[driver.dialect]) {
      try {
        await driver.exec(sql);
      } catch (e) {
        if (!isAlreadyThere(e)) throw e;
      }
    }
    if (m.backfill) await m.backfill(driver);
    await driver.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)", [m.version, m.name, Date.now()]);
    applied.push(m.version);
  }
  return applied;
}

module.exports = { MIGRATIONS, runMigrations, pgSql, orderItemArgs, ORDER_ITEM_INSERT };
