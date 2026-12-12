/** SqliteStore — wraps better-sqlite3 / sql.js adapter from ../db.js */

const { getDb } = require("../db");
const { runMigrations, orderItemArgs, ORDER_ITEM_INSERT } = require("../migrations");
const { linesToOrderItems, toMinor } = require("../money");
const { addSharedMethods } = require("./shared");

/** Order columns that a status change may set besides the status itself. */
const STATUS_EXTRA_COLS = ["paid_at", "payment_method", "paid_by", "ready_at", "closed_at", "cancelled_at", "accepted_at", "accepted_by"];

class SqliteStore {
  constructor(db) {
    this.db = db;
    this.driver = "sqlite";
  }

  async ping() {
    try {
      this.db.prepare("SELECT 1 AS n").get();
      return true;
    } catch {
      return false;
    }
  }

  async listCafes() {
    return this.db
      .prepare("SELECT slug, name, tagline, currency, country, tax_name, tax_rate, accent_color FROM cafes ORDER BY name")
      .all();
  }

  async getCafeBySlug(slug) {
    return this.db.prepare("SELECT * FROM cafes WHERE slug = ?").get(slug) || null;
  }

  async getCafeByLoginUser(userId, role) {
    const u = String(userId || "").trim();
    if (!u) return null;
    if (role === "owner") {
      return this.db.prepare("SELECT * FROM cafes WHERE lower(owner_user) = lower(?)").get(u) || null;
    }
    return this.db.prepare("SELECT * FROM cafes WHERE lower(staff_user) = lower(?)").get(u) || null;
  }

  async findCafeUsingUserId(userId, excludeCafeId = null) {
    const u = String(userId || "").trim();
    if (!u) return null;
    const row = this.db
      .prepare(
        `SELECT * FROM cafes WHERE (lower(owner_user) = lower(?) OR lower(staff_user) = lower(?))
         AND (? IS NULL OR id <> ?) LIMIT 1`
      )
      .get(u, u, excludeCafeId, excludeCafeId);
    return row || null;
  }

  async updateCafeCredentials(id, fields) {
    this.db
      .prepare(
        `UPDATE cafes SET
          owner_user = COALESCE(?, owner_user),
          owner_password = COALESCE(?, owner_password),
          owner_pin = COALESCE(?, owner_pin),
          staff_user = COALESCE(?, staff_user),
          staff_password = COALESCE(?, staff_password),
          staff_pin = COALESCE(?, staff_pin),
          updated_at = ?
         WHERE id = ?`
      )
      .run(
        fields.owner_user ?? null,
        fields.owner_password ?? null,
        fields.owner_pin ?? null,
        fields.staff_user ?? null,
        fields.staff_password ?? null,
        fields.staff_pin ?? null,
        Date.now(),
        id
      );
    return this.db.prepare("SELECT * FROM cafes WHERE id = ?").get(id);
  }

  async createCafe(row) {
    this.db
      .prepare(
        `INSERT INTO cafes (slug, name, tagline, accent_color, hours, address, table_count, cash_only, currency, country, tax_name, tax_rate, alt_milk_price, extra_shot_price, owner_pin, staff_pin, owner_user, owner_password, staff_user, staff_password, ordering_enabled, header_messages, guest_status_enabled, last_call_enabled, last_call_message, last_call_ends_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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
        row.updated_at ?? Date.now()
      );
    return this.getCafeBySlug(row.slug);
  }

  async setCafeUpi(id, upiId) {
    this.db.prepare("UPDATE cafes SET upi_id = ?, updated_at = ? WHERE id = ?").run(upiId || null, Date.now(), id);
  }

  async updateCafe(id, fields) {
    this.db
      .prepare(
        `UPDATE cafes SET
          name = COALESCE(?, name),
          tagline = COALESCE(?, tagline),
          accent_color = COALESCE(?, accent_color),
          hours = COALESCE(?, hours),
          address = COALESCE(?, address),
          table_count = COALESCE(?, table_count),
          cash_only = COALESCE(?, cash_only),
          currency = COALESCE(?, currency),
          country = COALESCE(?, country),
          tax_name = COALESCE(?, tax_name),
          tax_rate = COALESCE(?, tax_rate),
          alt_milk_price = COALESCE(?, alt_milk_price),
          extra_shot_price = COALESCE(?, extra_shot_price),
          ordering_enabled = COALESCE(?, ordering_enabled),
          header_messages = COALESCE(?, header_messages),
          guest_status_enabled = COALESCE(?, guest_status_enabled),
          last_call_enabled = COALESCE(?, last_call_enabled),
          last_call_message = COALESCE(?, last_call_message),
          last_call_ends_at = CASE WHEN ? = 1 THEN ? ELSE last_call_ends_at END,
          updated_at = ?
         WHERE id = ?`
      )
      .run(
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
        id
      );
    return this.db.prepare("SELECT * FROM cafes WHERE id = ?").get(id);
  }

  async touchCafe(cafeId) {
    this.db.prepare("UPDATE cafes SET updated_at = ? WHERE id = ?").run(Date.now(), cafeId);
  }

  async deleteCafeCascade(cafeId) {
    this.db.prepare("DELETE FROM orders WHERE cafe_id = ?").run(cafeId);
    this.db.prepare("DELETE FROM items WHERE cafe_id = ?").run(cafeId);
    this.db.prepare("DELETE FROM categories WHERE cafe_id = ?").run(cafeId);
    this.db.prepare("DELETE FROM cafes WHERE id = ?").run(cafeId);
  }

  async countCafes() {
    const r = this.db.prepare("SELECT COUNT(*) as n FROM cafes").get();
    return Number(r?.n || 0);
  }

  async listCategories(cafeId) {
    return this.db
      .prepare("SELECT * FROM categories WHERE cafe_id = ? ORDER BY sort, name")
      .all(cafeId);
  }

  async getCategory(id, cafeId) {
    return this.db.prepare("SELECT * FROM categories WHERE id = ? AND cafe_id = ?").get(id, cafeId) || null;
  }

  async maxCategorySort(cafeId) {
    const r = this.db.prepare("SELECT MAX(sort) as m FROM categories WHERE cafe_id = ?").get(cafeId);
    return r && r.m ? Number(r.m) : 0;
  }

  async createCategory(row) {
    this.db
      .prepare(`INSERT INTO categories (id, cafe_id, name, sort) VALUES (?, ?, ?, ?)`)
      .run(row.id, row.cafe_id, row.name, row.sort);
    return { id: row.id, name: row.name, sort: row.sort };
  }

  async updateCategory(id, cafeId, fields) {
    const row = await this.getCategory(id, cafeId);
    if (!row) return null;
    const name = fields.name !== undefined ? String(fields.name) : row.name;
    const sort = fields.sort !== undefined ? Number(fields.sort) : row.sort;
    this.db.prepare("UPDATE categories SET name = ?, sort = ? WHERE id = ?").run(name, sort, id);
    return { id, name, sort };
  }

  async deleteCategory(id, cafeId) {
    this.db.prepare("DELETE FROM items WHERE category_id = ? AND cafe_id = ?").run(id, cafeId);
    this.db.prepare("DELETE FROM categories WHERE id = ?").run(id);
  }

  async listItems(cafeId, { activeOnly = false } = {}) {
    if (activeOnly) {
      return this.db
        .prepare("SELECT * FROM items WHERE cafe_id = ? AND active = 1 ORDER BY name")
        .all(cafeId);
    }
    return this.db.prepare("SELECT * FROM items WHERE cafe_id = ? ORDER BY name").all(cafeId);
  }

  async getItem(id, cafeId) {
    return this.db.prepare("SELECT * FROM items WHERE id = ? AND cafe_id = ?").get(id, cafeId) || null;
  }

  async createItem(row) {
    this.db
      .prepare(
        `INSERT INTO items (id, cafe_id, category_id, name, description, price, prep_minutes, tags, image, has_milk, has_extra_shot, modifiers, active, available, cost)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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
        row.cost === undefined ? null : row.cost
      );
    return this.db.prepare("SELECT * FROM items WHERE id = ?").get(row.id);
  }

  async updateItem(id, cafeId, fields) {
    const row = await this.getItem(id, cafeId);
    if (!row) return null;
    this.db
      .prepare(
        `UPDATE items SET
          category_id = ?, name = ?, description = ?, price = ?, prep_minutes = ?,
          tags = ?, image = ?, has_milk = ?, has_extra_shot = ?, modifiers = ?, active = ?, available = ?, cost = ?
         WHERE id = ?`
      )
      .run(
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
        id
      );
    return this.db.prepare("SELECT * FROM items WHERE id = ?").get(id);
  }

  async deleteItem(id) {
    this.db.prepare("DELETE FROM items WHERE id = ?").run(id);
  }

  /**
   * opts.since: only orders changed after this time (ms).
   * opts.from: only orders created at or after this time (ms).
   * opts.limit: newest first, at most this many.
   */
  async listOrders(cafeId, opts = {}) {
    const where = ["cafe_id = ?"];
    const args = [cafeId];
    if (Number(opts.since) > 0) {
      where.push("updated_at > ?");
      args.push(Number(opts.since));
    }
    if (Number(opts.from) > 0) {
      where.push("created_at >= ?");
      args.push(Number(opts.from));
    }
    if (Number(opts.to) > 0) {
      where.push("created_at < ?");
      args.push(Number(opts.to));
    }
    const cap = opts.all ? 100000 : 2000;
    const limit = Math.max(1, Math.min(cap, Number(opts.limit) || cap));
    return this.db
      .prepare(`SELECT * FROM orders WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ${limit}`)
      .all(...args);
  }

  async getOrderByClientKey(cafeId, clientKey) {
    if (!clientKey) return null;
    return (
      this.db.prepare("SELECT * FROM orders WHERE cafe_id = ? AND client_key = ?").get(cafeId, clientKey) || null
    );
  }

  /** Update status and its bookkeeping in one write. */
  /** Compare-and-set: with expectStatus, only writes if the order is still in that status; returns null if it moved. */
  async setOrderStatus(id, cafeId, fields, expectStatus) {
    const extra = STATUS_EXTRA_COLS.filter((c) => Object.prototype.hasOwnProperty.call(fields, c));
    const guard = expectStatus === undefined ? "" : " AND status = ?";
    const info = this.db
      .prepare(
        `UPDATE orders SET status = ?, prev_status = ?, status_at = ?, cancel_reason = ?, cancelled_by = ?, updated_at = ?${extra
          .map((c) => `, ${c} = ?`)
          .join("")}
         WHERE id = ? AND cafe_id = ?${guard}`
      )
      .run(
        fields.status,
        fields.prev_status ?? "",
        fields.status_at ?? 0,
        fields.cancel_reason ?? "",
        fields.cancelled_by ?? "",
        fields.updated_at,
        ...extra.map((c) => (fields[c] === undefined ? null : fields[c])),
        id,
        cafeId,
        ...(expectStatus === undefined ? [] : [expectStatus])
      );
    if (expectStatus !== undefined && info && Number(info.changes) === 0) return null;
    return this.getOrder(id, cafeId);
  }

  async bumpConfirmTries(id, cafeId) {
    this.db
      .prepare("UPDATE orders SET confirm_tries = COALESCE(confirm_tries, 0) + 1 WHERE id = ? AND cafe_id = ?")
      .run(id, cafeId);
    const r = this.db.prepare("SELECT confirm_tries FROM orders WHERE id = ? AND cafe_id = ?").get(id, cafeId);
    return Number(r?.confirm_tries) || 0;
  }

  async getAuthFailure(key) {
    return this.db.prepare("SELECT * FROM auth_failures WHERE key = ?").get(key) || null;
  }

  async putAuthFailure(row) {
    this.db
      .prepare(
        `INSERT INTO auth_failures (key, count, window_start, locked_until) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET count = excluded.count, window_start = excluded.window_start, locked_until = excluded.locked_until`
      )
      .run(row.key, row.count, row.window_start, row.locked_until);
  }

  async clearAuthFailure(key) {
    this.db.prepare("DELETE FROM auth_failures WHERE key = ?").run(key);
  }

  async getOrder(id, cafeId) {
    return this.db.prepare("SELECT * FROM orders WHERE id = ? AND cafe_id = ?").get(id, cafeId) || null;
  }

  async orderIdExists(id) {
    return !!this.db.prepare("SELECT id FROM orders WHERE id = ?").get(id);
  }

  async createOrder(row) {
    const lines = typeof row.items === "string" ? JSON.parse(row.items || "[]") : row.items || [];
    const itemRows = this.db.prepare("SELECT id, name, category_id, cost, modifiers FROM items WHERE cafe_id = ?").all(row.cafe_id);
    const itemInfo = Object.fromEntries(itemRows.map((i) => [i.id, i]));
    const write = () => {
      this.db
        .prepare(
          `INSERT INTO orders (id, cafe_id, table_no, guest_name, phone, notes, items, subtotal, tax, tax_name, total, status, estimated_wait, confirm_code, dining_option, created_at, updated_at, client_key, status_at,
             tax_rate, subtotal_minor, tax_minor, total_minor)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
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
          toMinor(row.total)
        );
      const ins = this.db.prepare(ORDER_ITEM_INSERT);
      for (const r of linesToOrderItems(lines, { orderId: row.id, cafeId: row.cafe_id, createdAt: row.created_at, itemInfo })) {
        ins.run(...orderItemArgs(r));
      }
    };
    // The order and its item rows are written together or not at all.
    if (typeof this.db.transaction === "function") this.db.transaction(write);
    else write();
    return this.db.prepare("SELECT * FROM orders WHERE id = ?").get(row.id);
  }

  /** Item rows of orders placed in [from, to). */
  async listOrderItems(cafeId, { from = 0, to = 0 } = {}) {
    const where = ["cafe_id = ?"];
    const args = [cafeId];
    if (from > 0) {
      where.push("created_at >= ?");
      args.push(from);
    }
    if (to > 0) {
      where.push("created_at < ?");
      args.push(to);
    }
    return this.db.prepare(`SELECT * FROM order_items WHERE ${where.join(" AND ")}`).all(...args);
  }

  async updateOrderStatus(id, cafeId, status, updatedAt) {
    this.db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND cafe_id = ?").run(status, updatedAt, id, cafeId);
    return this.getOrder(id, cafeId);
  }

  async deleteOrder(id) {
    this.db.prepare("DELETE FROM orders WHERE id = ?").run(id);
  }
}

async function createSqliteStore() {
  const db = await getDb();
  await runMigrations({
    dialect: "sqlite",
    exec: async (sql) => db.exec(sql),
    all: async (sql, args = []) => db.prepare(sql).all(...args),
    run: async (sql, args = []) => db.prepare(sql).run(...args),
  });
  return addSharedMethods(new SqliteStore(db), {
    all: async (sql, args = []) => db.prepare(sql).all(...args),
    run: async (sql, args = []) => Number(db.prepare(sql).run(...args)?.changes || 0),
  });
}

module.exports = { SqliteStore, createSqliteStore };
