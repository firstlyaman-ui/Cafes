/** PostgresStore — durable store when DATABASE_URL is set (Neon / Vercel Postgres / any Postgres). */

const { Pool } = require("pg");
const { runMigrations, pgSql, orderItemArgs, ORDER_ITEM_INSERT } = require("../migrations");
const { linesToOrderItems, toMinor } = require("../money");
const { addSharedMethods } = require("./shared");

/** Order columns that a status change may set besides the status itself. */
const STATUS_EXTRA_COLS = ["paid_at", "payment_method", "paid_by", "ready_at", "closed_at", "cancelled_at", "accepted_at", "accepted_by"];

function numOrNull(v) {
  return v === undefined || v === null || v === "" ? null : Number(v);
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cafes (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT DEFAULT '',
  accent_color TEXT DEFAULT '#E8B62C',
  hours TEXT DEFAULT '',
  address TEXT DEFAULT '',
  table_count INTEGER DEFAULT 8,
  cash_only INTEGER DEFAULT 1,
  currency TEXT DEFAULT 'USD',
  country TEXT DEFAULT 'US',
  tax_name TEXT DEFAULT 'Tax',
  tax_rate DOUBLE PRECISION DEFAULT 0.08,
  alt_milk_price DOUBLE PRECISION,
  extra_shot_price DOUBLE PRECISION,
  owner_pin TEXT DEFAULT '1234',
  staff_pin TEXT DEFAULT '1234',
  owner_user TEXT DEFAULT '',
  owner_password TEXT DEFAULT '',
  staff_user TEXT DEFAULT '',
  staff_password TEXT DEFAULT '',
  ordering_enabled INTEGER DEFAULT 1,
  header_messages TEXT DEFAULT '[]',
  guest_status_enabled INTEGER DEFAULT 0,
  last_call_enabled INTEGER DEFAULT 0,
  last_call_message TEXT DEFAULT '',
  last_call_ends_at BIGINT,
  updated_at BIGINT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  price DOUBLE PRECISION NOT NULL,
  prep_minutes INTEGER DEFAULT 5,
  tags TEXT DEFAULT '[]',
  image TEXT DEFAULT '',
  has_milk INTEGER DEFAULT 0,
  has_extra_shot INTEGER DEFAULT 0,
  modifiers TEXT DEFAULT '[]',
  active INTEGER DEFAULT 1,
  available INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  table_no TEXT NOT NULL,
  guest_name TEXT DEFAULT 'Guest',
  phone TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  items TEXT NOT NULL,
  subtotal DOUBLE PRECISION NOT NULL,
  tax DOUBLE PRECISION NOT NULL,
  tax_name TEXT DEFAULT '',
  total DOUBLE PRECISION NOT NULL,
  status TEXT DEFAULT 'new',
  estimated_wait INTEGER DEFAULT 5,
  confirm_code TEXT DEFAULT '',
  dining_option TEXT DEFAULT 'dine_in',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_categories_cafe ON categories(cafe_id);
CREATE INDEX IF NOT EXISTS idx_items_cafe ON items(cafe_id);
CREATE INDEX IF NOT EXISTS idx_orders_cafe ON orders(cafe_id);

CREATE TABLE IF NOT EXISTS auth_failures (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start BIGINT NOT NULL DEFAULT 0,
  locked_until BIGINT NOT NULL DEFAULT 0
);
`;

function normalizeCafe(row) {
  if (!row) return null;
  return {
    ...row,
    cash_only: Number(row.cash_only),
    table_count: Number(row.table_count),
    ordering_enabled: Number(row.ordering_enabled),
    tax_rate: row.tax_rate === undefined || row.tax_rate === null ? 0.08 : Number(row.tax_rate),
    alt_milk_price: row.alt_milk_price === undefined || row.alt_milk_price === null ? null : Number(row.alt_milk_price),
    extra_shot_price: row.extra_shot_price === undefined || row.extra_shot_price === null ? null : Number(row.extra_shot_price),
    country: row.country || "US",
    tax_name: row.tax_name || "Tax",
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at === undefined || row.updated_at === null ? 0 : Number(row.updated_at),
    header_messages: row.header_messages == null || row.header_messages === "" ? "[]" : String(row.header_messages),
    guest_status_enabled: Number(row.guest_status_enabled || 0),
    last_call_enabled: Number(row.last_call_enabled || 0),
    last_call_message: row.last_call_message || "",
    last_call_ends_at:
      row.last_call_ends_at === undefined || row.last_call_ends_at === null || row.last_call_ends_at === ""
        ? null
        : Number(row.last_call_ends_at),
  };
}

function normalizeItem(row) {
  if (!row) return null;
  return {
    ...row,
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    has_milk: Number(row.has_milk),
    has_extra_shot: Number(row.has_extra_shot),
    active: Number(row.active),
    available: Number(row.available),
    cost: numOrNull(row.cost),
  };
}

function normalizeOrder(row) {
  if (!row) return null;
  return {
    ...row,
    subtotal: Number(row.subtotal),
    tax: Number(row.tax),
    tax_name: row.tax_name || "",
    total: Number(row.total),
    estimated_wait: Number(row.estimated_wait),
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
    status_at: Number(row.status_at) || 0,
    confirm_tries: Number(row.confirm_tries) || 0,
    tax_rate: numOrNull(row.tax_rate),
    subtotal_minor: numOrNull(row.subtotal_minor),
    tax_minor: numOrNull(row.tax_minor),
    total_minor: numOrNull(row.total_minor),
    paid_at: numOrNull(row.paid_at),
    ready_at: numOrNull(row.ready_at),
    closed_at: numOrNull(row.closed_at),
    cancelled_at: numOrNull(row.cancelled_at),
  };
}

class PostgresStore {
  constructor(pool) {
    this.pool = pool;
    this.driver = "postgres";
  }

  async query(text, params = []) {
    return this.pool.query(text, params);
  }

  async ping() {
    try {
      await this.query("SELECT 1 AS n");
      return true;
    } catch {
      return false;
    }
  }

  async migrate() {
    await this.query(SCHEMA);
    // Additive column safety for older Neon DBs created mid-upgrade
    const alters = [
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS ordering_enabled INTEGER DEFAULT 1`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'US'`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS tax_name TEXT DEFAULT 'Tax'`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS tax_rate DOUBLE PRECISION DEFAULT 0.08`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS alt_milk_price DOUBLE PRECISION`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS extra_shot_price DOUBLE PRECISION`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS updated_at BIGINT DEFAULT 0`,
      `ALTER TABLE items ADD COLUMN IF NOT EXISTS available INTEGER DEFAULT 1`,
      `ALTER TABLE items ADD COLUMN IF NOT EXISTS modifiers TEXT DEFAULT '[]'`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirm_code TEXT DEFAULT ''`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS dining_option TEXT DEFAULT 'dine_in'`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_name TEXT DEFAULT ''`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS owner_user TEXT DEFAULT ''`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS owner_password TEXT DEFAULT ''`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS staff_user TEXT DEFAULT ''`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS staff_password TEXT DEFAULT ''`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS header_messages TEXT DEFAULT '[]'`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS guest_status_enabled INTEGER DEFAULT 0`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS last_call_enabled INTEGER DEFAULT 0`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS last_call_message TEXT DEFAULT ''`,
      `ALTER TABLE cafes ADD COLUMN IF NOT EXISTS last_call_ends_at BIGINT`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_key TEXT`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS prev_status TEXT DEFAULT ''`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS status_at BIGINT DEFAULT 0`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT DEFAULT ''`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_by TEXT DEFAULT ''`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirm_tries INTEGER DEFAULT 0`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_client_key ON orders(cafe_id, client_key) WHERE client_key IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS idx_orders_cafe_created ON orders(cafe_id, created_at)`,
      `CREATE INDEX IF NOT EXISTS idx_orders_cafe_updated ON orders(cafe_id, updated_at)`,
    ];
    for (const sql of alters) {
      try {
        await this.query(sql);
      } catch (_) {}
    }
    try {
      await this.query(
        `UPDATE cafes SET country = 'IN', tax_name = 'GST', tax_rate = 0.05
         WHERE currency = 'INR' AND (country IS NULL OR country = '' OR country = 'US')
           AND (tax_name IS NULL OR tax_name = '' OR tax_name = 'Tax')`
      );
      await this.query(`UPDATE cafes SET country = 'NP', tax_name = 'VAT', tax_rate = 0.13 WHERE currency = 'NPR'`);
      await this.query(`UPDATE cafes SET updated_at = (EXTRACT(EPOCH FROM NOW()) * 1000)::bigint WHERE updated_at IS NULL OR updated_at = 0`);
    } catch (_) {}

    // Backfill structured modifiers from legacy flags when empty
    try {
      const { modifiersFromFlags, parseModifiers, serializeModifiers } = require("../modifiers");
      const cafes = (await this.query("SELECT id, currency FROM cafes")).rows;
      const cafeCur = Object.fromEntries(cafes.map((c) => [c.id, c.currency]));
      const items = (await this.query("SELECT id, cafe_id, has_milk, has_extra_shot, modifiers FROM items")).rows;
      for (const it of items) {
        const existing = parseModifiers(it.modifiers);
        if (existing.length) continue;
        if (!Number(it.has_milk) && !Number(it.has_extra_shot)) continue;
        const mods = modifiersFromFlags(!!Number(it.has_milk), !!Number(it.has_extra_shot), cafeCur[it.cafe_id]);
        if (mods.length) {
          await this.query("UPDATE items SET modifiers = $1 WHERE id = $2", [serializeModifiers(mods), it.id]);
        }
      }
    } catch (_) {}

    // Backfill demo login credentials (cafe1/cafe2/cafe3 · pass · 1234)
    try {
      const { defaultCredsForSlug, demoUserForSlug, hashPassword, DEMO_PASS } = require("../auth");
      const cafes = (await this.query("SELECT id, slug, owner_user, staff_user, owner_password, staff_password FROM cafes")).rows;
      for (const c of cafes) {
        const need =
          !c.owner_user || !c.staff_user || !c.owner_password || !c.staff_password;
        if (!need) continue;
        const creds = defaultCredsForSlug(c.slug);
        await this.query(
          `UPDATE cafes SET
            owner_user = CASE WHEN owner_user IS NULL OR owner_user = '' THEN $1 ELSE owner_user END,
            staff_user = CASE WHEN staff_user IS NULL OR staff_user = '' THEN $2 ELSE staff_user END,
            owner_password = CASE WHEN owner_password IS NULL OR owner_password = '' THEN $3 ELSE owner_password END,
            staff_password = CASE WHEN staff_password IS NULL OR staff_password = '' THEN $4 ELSE staff_password END
           WHERE id = $5`,
          [creds.owner_user, creds.staff_user, creds.owner_password, creds.staff_password, c.id]
        );
      }
      // Unique indexes (ignore if duplicates exist)
      try {
        await this.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_cafes_owner_user ON cafes (owner_user) WHERE owner_user <> ''`);
        await this.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_cafes_staff_user ON cafes (staff_user) WHERE staff_user <> ''`);
      } catch (_) {}
    } catch (e) {
      console.warn("[db] credential backfill skipped", e && e.message);
    }
  }

  async listCafes() {
    const { rows } = await this.query(
      "SELECT slug, name, tagline, currency, country, tax_name, tax_rate, accent_color FROM cafes ORDER BY name"
    );
    return rows;
  }

  async getCafeBySlug(slug) {
    const { rows } = await this.query("SELECT * FROM cafes WHERE slug = $1", [slug]);
    return normalizeCafe(rows[0] || null);
  }

  async getCafeByLoginUser(userId, role) {
    const u = String(userId || "").trim();
    if (!u) return null;
    if (role === "owner") {
      const { rows } = await this.query("SELECT * FROM cafes WHERE lower(owner_user) = lower($1)", [u]);
      return normalizeCafe(rows[0] || null);
    }
    const { rows } = await this.query("SELECT * FROM cafes WHERE lower(staff_user) = lower($1)", [u]);
    return normalizeCafe(rows[0] || null);
  }

  async findCafeUsingUserId(userId, excludeCafeId = null) {
    const u = String(userId || "").trim();
    if (!u) return null;
    const { rows } = await this.query(
      `SELECT * FROM cafes WHERE (lower(owner_user) = lower($1) OR lower(staff_user) = lower($1))
       AND ($2::int IS NULL OR id <> $2) LIMIT 1`,
      [u, excludeCafeId]
    );
    return normalizeCafe(rows[0] || null);
  }

  async updateCafeCredentials(id, fields) {
    await this.query(
      `UPDATE cafes SET
        owner_user = COALESCE($1, owner_user),
        owner_password = COALESCE($2, owner_password),
        owner_pin = COALESCE($3, owner_pin),
        staff_user = COALESCE($4, staff_user),
        staff_password = COALESCE($5, staff_password),
        staff_pin = COALESCE($6, staff_pin),
        updated_at = $7
       WHERE id = $8`,
      [
        fields.owner_user ?? null,
        fields.owner_password ?? null,
        fields.owner_pin ?? null,
        fields.staff_user ?? null,
        fields.staff_password ?? null,
        fields.staff_pin ?? null,
        Date.now(),
        id,
      ]
    );
    const { rows } = await this.query("SELECT * FROM cafes WHERE id = $1", [id]);
    return normalizeCafe(rows[0]);
  }

  async createCafe(row) {
    await this.query(
      `INSERT INTO cafes (slug, name, tagline, accent_color, hours, address, table_count, cash_only, currency, country, tax_name, tax_rate, alt_milk_price, extra_shot_price, owner_pin, staff_pin, owner_user, owner_password, staff_user, staff_password, ordering_enabled, header_messages, guest_status_enabled, last_call_enabled, last_call_message, last_call_ends_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)`,
      [
        row.slug,
        row.name,
        row.tagline ?? "",
        row.accent_color ?? "#E8B62C",
        row.hours ?? "",
        row.address ?? "",
        row.table_count ?? 8,
        row.cash_only ?? 1,
        row.currency ?? "USD",
        row.country ?? "US",
        row.tax_name ?? "Tax",
        row.tax_rate ?? 0.08,
        row.alt_milk_price ?? null,
        row.extra_shot_price ?? null,
        row.owner_pin ?? "1234",
        row.staff_pin ?? "1234",
        row.owner_user ?? "",
        row.owner_password ?? "",
        row.staff_user ?? "",
        row.staff_password ?? "",
        row.ordering_enabled ?? 1,
        row.header_messages ?? "[]",
        row.guest_status_enabled ?? 0,
        row.last_call_enabled ?? 0,
        row.last_call_message ?? "",
        row.last_call_ends_at ?? null,
        row.updated_at ?? Date.now(),
      ]
    );
    return this.getCafeBySlug(row.slug);
  }

  async setCafeUpi(id, upiId) {
    await this.query("UPDATE cafes SET upi_id = $1, updated_at = $2 WHERE id = $3", [upiId || null, Date.now(), id]);
  }

  async updateCafe(id, fields) {
    await this.query(
      `UPDATE cafes SET
        name = COALESCE($1, name),
        tagline = COALESCE($2, tagline),
        accent_color = COALESCE($3, accent_color),
        hours = COALESCE($4, hours),
        address = COALESCE($5, address),
        table_count = COALESCE($6, table_count),
        cash_only = COALESCE($7, cash_only),
        currency = COALESCE($8, currency),
        country = COALESCE($9, country),
        tax_name = COALESCE($10, tax_name),
        tax_rate = COALESCE($11, tax_rate),
        alt_milk_price = COALESCE($12, alt_milk_price),
        extra_shot_price = COALESCE($13, extra_shot_price),
        ordering_enabled = COALESCE($14, ordering_enabled),
        header_messages = COALESCE($15, header_messages),
        guest_status_enabled = COALESCE($16, guest_status_enabled),
        last_call_enabled = COALESCE($17, last_call_enabled),
        last_call_message = COALESCE($18, last_call_message),
        last_call_ends_at = CASE WHEN $19::int = 1 THEN $20 ELSE last_call_ends_at END,
        updated_at = $21
       WHERE id = $22`,
      [
        fields.name ?? null,
        fields.tagline ?? null,
        fields.accent_color ?? null,
        fields.hours ?? null,
        fields.address ?? null,
        fields.table_count ?? null,
        fields.cash_only ?? null,
        fields.currency ?? null,
        fields.country ?? null,
        fields.tax_name ?? null,
        fields.tax_rate ?? null,
        fields.alt_milk_price ?? null,
        fields.extra_shot_price ?? null,
        fields.ordering_enabled ?? null,
        fields.header_messages ?? null,
        fields.guest_status_enabled ?? null,
        fields.last_call_enabled ?? null,
        fields.last_call_message ?? null,
        Object.prototype.hasOwnProperty.call(fields, "last_call_ends_at") ? 1 : 0,
        Object.prototype.hasOwnProperty.call(fields, "last_call_ends_at") ? fields.last_call_ends_at : null,
        Date.now(),
        id,
      ]
    );
    const { rows } = await this.query("SELECT * FROM cafes WHERE id = $1", [id]);
    return normalizeCafe(rows[0]);
  }

  async touchCafe(cafeId) {
    await this.query("UPDATE cafes SET updated_at = $1 WHERE id = $2", [Date.now(), cafeId]);
  }

  async deleteCafeCascade(cafeId) {
    await this.query("DELETE FROM orders WHERE cafe_id = $1", [cafeId]);
    await this.query("DELETE FROM items WHERE cafe_id = $1", [cafeId]);
    await this.query("DELETE FROM categories WHERE cafe_id = $1", [cafeId]);
    await this.query("DELETE FROM cafes WHERE id = $1", [cafeId]);
  }

  async countCafes() {
    const { rows } = await this.query("SELECT COUNT(*)::int AS n FROM cafes");
    return Number(rows[0]?.n || 0);
  }

  async listCategories(cafeId) {
    const { rows } = await this.query(
      "SELECT * FROM categories WHERE cafe_id = $1 ORDER BY sort, name",
      [cafeId]
    );
    return rows;
  }

  async getCategory(id, cafeId) {
    const { rows } = await this.query("SELECT * FROM categories WHERE id = $1 AND cafe_id = $2", [
      id,
      cafeId,
    ]);
    return rows[0] || null;
  }

  async maxCategorySort(cafeId) {
    const { rows } = await this.query("SELECT MAX(sort) AS m FROM categories WHERE cafe_id = $1", [
      cafeId,
    ]);
    return rows[0]?.m ? Number(rows[0].m) : 0;
  }

  async createCategory(row) {
    await this.query(`INSERT INTO categories (id, cafe_id, name, sort) VALUES ($1,$2,$3,$4)`, [
      row.id,
      row.cafe_id,
      row.name,
      row.sort,
    ]);
    return { id: row.id, name: row.name, sort: row.sort };
  }

  async updateCategory(id, cafeId, fields) {
    const row = await this.getCategory(id, cafeId);
    if (!row) return null;
    const name = fields.name !== undefined ? String(fields.name) : row.name;
    const sort = fields.sort !== undefined ? Number(fields.sort) : row.sort;
    await this.query("UPDATE categories SET name = $1, sort = $2 WHERE id = $3", [name, sort, id]);
    return { id, name, sort };
  }

  async deleteCategory(id, cafeId) {
    await this.query("DELETE FROM items WHERE category_id = $1 AND cafe_id = $2", [id, cafeId]);
    await this.query("DELETE FROM categories WHERE id = $1", [id]);
  }

  async listItems(cafeId, { activeOnly = false } = {}) {
    const q = activeOnly
      ? "SELECT * FROM items WHERE cafe_id = $1 AND active = 1 ORDER BY name"
      : "SELECT * FROM items WHERE cafe_id = $1 ORDER BY name";
    const { rows } = await this.query(q, [cafeId]);
    return rows.map(normalizeItem);
  }

  async getItem(id, cafeId) {
    const { rows } = await this.query("SELECT * FROM items WHERE id = $1 AND cafe_id = $2", [
      id,
      cafeId,
    ]);
    return normalizeItem(rows[0] || null);
  }

  async createItem(row) {
    await this.query(
      `INSERT INTO items (id, cafe_id, category_id, name, description, price, prep_minutes, tags, image, has_milk, has_extra_shot, modifiers, active, available, cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        row.id,
        row.cafe_id,
        row.category_id,
        row.name,
        row.description ?? "",
        row.price ?? 0,
        row.prep_minutes ?? 5,
        typeof row.tags === "string" ? row.tags : JSON.stringify(row.tags || []),
        row.image ?? "",
        row.has_milk ?? 0,
        row.has_extra_shot ?? 0,
        typeof row.modifiers === "string" ? row.modifiers : JSON.stringify(row.modifiers || []),
        row.active ?? 1,
        row.available ?? 1,
        row.cost === undefined ? null : row.cost,
      ]
    );
    const { rows } = await this.query("SELECT * FROM items WHERE id = $1", [row.id]);
    return normalizeItem(rows[0]);
  }

  async updateItem(id, cafeId, fields) {
    const row = await this.getItem(id, cafeId);
    if (!row) return null;
    await this.query(
      `UPDATE items SET
        category_id = $1, name = $2, description = $3, price = $4, prep_minutes = $5,
        tags = $6, image = $7, has_milk = $8, has_extra_shot = $9, modifiers = $10, active = $11, available = $12, cost = $13
       WHERE id = $14`,
      [
        fields.category_id,
        fields.name,
        fields.description,
        fields.price,
        fields.prep_minutes,
        fields.tags,
        fields.image,
        fields.has_milk,
        fields.has_extra_shot,
        typeof fields.modifiers === "string" ? fields.modifiers : JSON.stringify(fields.modifiers || []),
        fields.active,
        fields.available,
        fields.cost === undefined ? row.cost ?? null : fields.cost,
        id,
      ]
    );
    const { rows } = await this.query("SELECT * FROM items WHERE id = $1", [id]);
    return normalizeItem(rows[0]);
  }

  async deleteItem(id) {
    await this.query("DELETE FROM items WHERE id = $1", [id]);
  }

  async listOrders(cafeId, opts = {}) {
    const where = ["cafe_id = $1"];
    const args = [cafeId];
    if (Number(opts.since) > 0) {
      args.push(Number(opts.since));
      where.push(`updated_at > $${args.length}`);
    }
    if (Number(opts.from) > 0) {
      args.push(Number(opts.from));
      where.push(`created_at >= $${args.length}`);
    }
    if (Number(opts.to) > 0) {
      args.push(Number(opts.to));
      where.push(`created_at < $${args.length}`);
    }
    const cap = opts.all ? 100000 : 2000;
    const limit = Math.max(1, Math.min(cap, Number(opts.limit) || cap));
    const { rows } = await this.query(
      `SELECT * FROM orders WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ${limit}`,
      args
    );
    return rows.map(normalizeOrder);
  }

  async getOrderByClientKey(cafeId, clientKey) {
    if (!clientKey) return null;
    const { rows } = await this.query("SELECT * FROM orders WHERE cafe_id = $1 AND client_key = $2", [
      cafeId,
      clientKey,
    ]);
    return normalizeOrder(rows[0] || null);
  }

  /** Compare-and-set: with expectStatus, only writes if the order is still in that status; returns null if it moved. */
  async setOrderStatus(id, cafeId, fields, expectStatus) {
    const extra = STATUS_EXTRA_COLS.filter((c) => Object.prototype.hasOwnProperty.call(fields, c));
    const guard = expectStatus === undefined ? "" : " AND status = ?";
    const result = await this.query(
      pgSql(
        `UPDATE orders SET status = ?, prev_status = ?, status_at = ?, cancel_reason = ?, cancelled_by = ?, updated_at = ?${extra
          .map((c) => `, ${c} = ?`)
          .join("")}
         WHERE id = ? AND cafe_id = ?${guard}`
      ),
      [
        fields.status,
        fields.prev_status ?? "",
        fields.status_at ?? 0,
        fields.cancel_reason ?? "",
        fields.cancelled_by ?? "",
        fields.updated_at,
        ...extra.map((c) => (fields[c] === undefined ? null : fields[c])),
        id,
        cafeId,
        ...(expectStatus === undefined ? [] : [expectStatus]),
      ]
    );
    if (expectStatus !== undefined && result && Number(result.rowCount) === 0) return null;
    return this.getOrder(id, cafeId);
  }

  async bumpConfirmTries(id, cafeId) {
    const { rows } = await this.query(
      "UPDATE orders SET confirm_tries = COALESCE(confirm_tries, 0) + 1 WHERE id = $1 AND cafe_id = $2 RETURNING confirm_tries",
      [id, cafeId]
    );
    return Number(rows[0]?.confirm_tries) || 0;
  }

  async getAuthFailure(key) {
    const { rows } = await this.query("SELECT * FROM auth_failures WHERE key = $1", [key]);
    const r = rows[0];
    if (!r) return null;
    return {
      key: r.key,
      count: Number(r.count) || 0,
      window_start: Number(r.window_start) || 0,
      locked_until: Number(r.locked_until) || 0,
    };
  }

  async putAuthFailure(row) {
    await this.query(
      `INSERT INTO auth_failures (key, count, window_start, locked_until) VALUES ($1, $2, $3, $4)
       ON CONFLICT (key) DO UPDATE SET count = EXCLUDED.count, window_start = EXCLUDED.window_start, locked_until = EXCLUDED.locked_until`,
      [row.key, row.count, row.window_start, row.locked_until]
    );
  }

  async clearAuthFailure(key) {
    await this.query("DELETE FROM auth_failures WHERE key = $1", [key]);
  }

  async getOrder(id, cafeId) {
    const { rows } = await this.query("SELECT * FROM orders WHERE id = $1 AND cafe_id = $2", [
      id,
      cafeId,
    ]);
    return normalizeOrder(rows[0] || null);
  }

  async orderIdExists(id) {
    const { rows } = await this.query("SELECT id FROM orders WHERE id = $1", [id]);
    return !!rows[0];
  }

  async createOrder(row) {
    const lines = typeof row.items === "string" ? JSON.parse(row.items || "[]") : row.items || [];
    const itemRows = (
      await this.query("SELECT id, name, category_id, cost, modifiers FROM items WHERE cafe_id = $1", [row.cafe_id])
    ).rows;
    const itemInfo = Object.fromEntries(itemRows.map((i) => [i.id, i]));
    // The order and its item rows are written together or not at all.
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO orders (id, cafe_id, table_no, guest_name, phone, notes, items, subtotal, tax, tax_name, total, status, estimated_wait, confirm_code, dining_option, created_at, updated_at, client_key, status_at,
           tax_rate, subtotal_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        [
          row.id,
          row.cafe_id,
          row.table_no,
          row.guest_name,
          row.phone ?? "",
          row.notes ?? "",
          JSON.stringify(lines),
          row.subtotal,
          row.tax,
          row.tax_name ?? "",
          row.total,
          row.status ?? "new",
          row.estimated_wait ?? 5,
          row.confirm_code ?? "",
          row.dining_option ?? "dine_in",
          row.created_at,
          row.updated_at,
          row.client_key || null,
          row.created_at,
          row.tax_rate ?? null,
          toMinor(row.subtotal),
          toMinor(row.tax),
          toMinor(row.total),
        ]
      );
      const insert = pgSql(ORDER_ITEM_INSERT);
      for (const r of linesToOrderItems(lines, { orderId: row.id, cafeId: row.cafe_id, createdAt: row.created_at, itemInfo })) {
        await client.query(insert, orderItemArgs(r));
      }
      await client.query("COMMIT");
    } catch (e) {
      try {
        await client.query("ROLLBACK");
      } catch (_) {}
      throw e;
    } finally {
      client.release();
    }
    const { rows } = await this.query("SELECT * FROM orders WHERE id = $1", [row.id]);
    return normalizeOrder(rows[0]);
  }

  /** Item rows of orders placed in [from, to). */
  async listOrderItems(cafeId, { from = 0, to = 0 } = {}) {
    const where = ["cafe_id = $1"];
    const args = [cafeId];
    if (from > 0) {
      args.push(from);
      where.push(`created_at >= $${args.length}`);
    }
    if (to > 0) {
      args.push(to);
      where.push(`created_at < $${args.length}`);
    }
    const { rows } = await this.query(`SELECT * FROM order_items WHERE ${where.join(" AND ")}`, args);
    return rows.map((r) => ({
      ...r,
      qty: Number(r.qty),
      unit_price_minor: Number(r.unit_price_minor),
      line_total_minor: Number(r.line_total_minor),
      unit_cost_minor: numOrNull(r.unit_cost_minor),
      has_addon: Number(r.has_addon) || 0,
      created_at: Number(r.created_at),
    }));
  }

  async updateOrderStatus(id, cafeId, status, updatedAt) {
    await this.query(
      "UPDATE orders SET status = $1, updated_at = $2 WHERE id = $3 AND cafe_id = $4",
      [status, updatedAt, id, cafeId]
    );
    return this.getOrder(id, cafeId);
  }

  async deleteOrder(id) {
    await this.query("DELETE FROM orders WHERE id = $1", [id]);
  }
}

// Any fixed number works; it only has to be the same for every copy of the server.
const MIGRATION_LOCK_ID = 74210931;

async function createPostgresStore(connectionString) {
  const pool = new Pool({
    connectionString,
    // Check the database's certificate (Neon uses a public one). PG_SSL_NO_VERIFY=1 is an escape hatch only.
    ssl: /localhost|127\.0\.0\.1|host=\/tmp/.test(connectionString)
      ? false
      : { rejectUnauthorized: process.env.PG_SSL_NO_VERIFY !== "1" },
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
  });
  const store = new PostgresStore(pool);
  // Several server copies can start at once on Vercel. They set up the tables
  // one at a time inside one database transaction that holds a lock. A
  // transaction lock (not a session lock) is used because Neon's pooled
  // connection hands each transaction to any server, so a session lock could
  // be left behind and block every later start.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '60s'");
    await client.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK_ID]);
    const txStore = new PostgresStore({ query: (text, params) => client.query(text, params) });
    await txStore.migrate();
    // Each step runs under a savepoint, so a step that finds its column or
    // table already there doesn't cancel the rest of the transaction.
    let n = 0;
    const step = async (sql, args) => {
      const sp = `m${++n}`;
      await client.query(`SAVEPOINT ${sp}`);
      try {
        const r = await client.query(sql, args);
        await client.query(`RELEASE SAVEPOINT ${sp}`);
        return r;
      } catch (e) {
        await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        throw e;
      }
    };
    await runMigrations({
      dialect: "postgres",
      exec: (sql) => step(sql),
      all: async (sql, args = []) => (await step(pgSql(sql), args)).rows,
      run: (sql, args = []) => step(pgSql(sql), args),
    });
    await client.query("COMMIT");
  } catch (e) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* the connection is already gone */
    }
    throw e;
  } finally {
    client.release();
  }
  console.log("[db] postgres @ DATABASE_URL");
  return addSharedMethods(store, {
    all: async (sql, args = []) => (await store.query(pgSql(sql), args)).rows,
    run: async (sql, args = []) => Number((await store.query(pgSql(sql), args)).rowCount || 0),
  });
}

module.exports = { PostgresStore, createPostgresStore };
