"use strict";

/**
 * Menu routes: categories and items (owner edits, public reads).
 * Moved out of index.js; behaviour unchanged.
 */
function register(app, store, d) {
  const { categorySchema, cleanIncludes, fromZod, itemCost, itemSchema, mapCategory, mapItem, nid, parseCost, requireOwner, resolveItemModifiersAndFlags, sendError, serializeModifiers, wrap } = d;

  app.post(
    "/cafes/:slug/categories",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const parsed = categorySchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const name = (parsed.data.name || "New category").trim();
      const sort = (await store.maxCategorySort(cafe.id)) + 1;
      const id = nid("cat");
      await store.createCategory({ id, cafe_id: cafe.id, name, sort });
      if (parsed.data.nameHi !== undefined) await store.setHindi("categories", id, cafe.id, { name_hi: parsed.data.nameHi });
      await store.touchCafe(cafe.id);
      res.status(201).json(mapCategory(await store.getCategory(id, cafe.id)));
    })
  );

  app.patch(
    "/cafes/:slug/categories/:id",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const parsed = categorySchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const { nameHi, ...rest } = parsed.data;
      const updated = await store.updateCategory(req.params.id, cafe.id, rest);
      if (!updated) return sendError(res, 404, "CATEGORY_NOT_FOUND", "Category not found");
      if (nameHi !== undefined) await store.setHindi("categories", updated.id, cafe.id, { name_hi: nameHi });
      await store.touchCafe(cafe.id);
      res.json(mapCategory(await store.getCategory(updated.id, cafe.id)));
    })
  );

  app.delete(
    "/cafes/:slug/categories/:id",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const row = await store.getCategory(req.params.id, cafe.id);
      if (!row) return sendError(res, 404, "CATEGORY_NOT_FOUND", "Category not found");
      await store.deleteCategory(row.id, cafe.id);
      await store.touchCafe(cafe.id);
      res.json({ ok: true });
    })
  );

  /** Owner only: what each item costs to make, for margins in the reports. */
  app.get(
    "/cafes/:slug/item-costs",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const rows = await store.listItems(cafe.id);
      res.json(Object.fromEntries(rows.map((r) => [r.id, itemCost(r)])));
    })
  );

  app.post(
    "/cafes/:slug/items",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const parsed = itemSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const b = parsed.data;
      const categoryId = b.categoryId || b.category_id;
      if (!categoryId) return sendError(res, 400, "VALIDATION_ERROR", "categoryId required");
      if (!(b.name || "").toString().trim()) return sendError(res, 400, "VALIDATION_ERROR", "name required");
      const cat = await store.getCategory(categoryId, cafe.id);
      if (!cat) return sendError(res, 400, "INVALID_CATEGORY", "Invalid category");
      // Ids are always made here, never taken from the browser.
      const id = nid("item");
      const available = b.available === false || b.available === 0 ? 0 : 1;
      const resolved = resolveItemModifiersAndFlags(b, null, cafe);
      const row = await store.createItem({
        id,
        cafe_id: cafe.id,
        category_id: categoryId,
        name: (b.name || "Untitled").trim(),
        description: b.description || "",
        price: Number.isFinite(Number(b.price)) ? Math.max(0, Number(b.price)) : 0,
        prep_minutes: Number.isFinite(Number(b.prepMinutes ?? b.prep_minutes))
          ? Math.max(0, Number(b.prepMinutes ?? b.prep_minutes))
          : 5,
        tags: b.tags || [],
        image: b.image || "",
        has_milk: resolved.has_milk,
        has_extra_shot: resolved.has_extra_shot,
        modifiers: serializeModifiers(resolved.modifiers),
        active: b.active === false ? 0 : 1,
        available,
        cost: parseCost(b.cost) ?? null,
      });
      if (b.nameHi !== undefined || b.descriptionHi !== undefined) {
        await store.setHindi("items", id, cafe.id, { name_hi: b.nameHi, description_hi: b.descriptionHi });
      }
      if (b.includes !== undefined) {
        await store.setItemIncludes(id, cafe.id, await cleanIncludes(store, cafe.id, id, b.includes));
      }
      await store.touchCafe(cafe.id);
      res.status(201).json(mapItem((await store.getItem(id, cafe.id)) || row, { withCost: true }));
    })
  );

  app.patch(
    "/cafes/:slug/items/:id",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const row = await store.getItem(req.params.id, cafe.id);
      if (!row) return sendError(res, 404, "ITEM_NOT_FOUND", "Item not found");
      const parsed = itemSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const b = parsed.data;
      const categoryId =
        b.categoryId !== undefined
          ? b.categoryId
          : b.category_id !== undefined
            ? b.category_id
            : row.category_id;
      if (categoryId !== row.category_id) {
        const cat = await store.getCategory(categoryId, cafe.id);
        if (!cat) return sendError(res, 400, "INVALID_CATEGORY", "Invalid category");
      }
      const tags = b.tags !== undefined ? JSON.stringify(Array.isArray(b.tags) ? b.tags : []) : row.tags;
      let available = row.available === undefined || row.available === null ? 1 : row.available;
      if (b.available !== undefined) available = b.available ? 1 : 0;
      const resolved = resolveItemModifiersAndFlags(b, row, cafe);
      const updated = await store.updateItem(row.id, cafe.id, {
        category_id: categoryId,
        name: b.name !== undefined ? String(b.name).trim() || row.name : row.name,
        description: b.description !== undefined ? String(b.description) : row.description,
        price:
          b.price !== undefined && Number.isFinite(Number(b.price))
            ? Math.max(0, Number(b.price))
            : row.price,
        prep_minutes:
          b.prepMinutes !== undefined && Number.isFinite(Number(b.prepMinutes))
            ? Math.max(0, Number(b.prepMinutes))
            : b.prep_minutes !== undefined && Number.isFinite(Number(b.prep_minutes))
              ? Math.max(0, Number(b.prep_minutes))
              : row.prep_minutes,
        tags,
        image: b.image !== undefined ? String(b.image) : row.image,
        has_milk: resolved.has_milk,
        has_extra_shot: resolved.has_extra_shot,
        modifiers: serializeModifiers(resolved.modifiers),
        active: b.active !== undefined ? (b.active ? 1 : 0) : row.active,
        available,
        cost: parseCost(b.cost),
      });
      {
        const hi = {};
        if (b.nameHi !== undefined) hi.name_hi = b.nameHi;
        if (b.descriptionHi !== undefined) hi.description_hi = b.descriptionHi;
        await store.setHindi("items", row.id, cafe.id, hi);
      }
      if (b.includes !== undefined) {
        await store.setItemIncludes(row.id, cafe.id, await cleanIncludes(store, cafe.id, row.id, b.includes));
      }
      await store.touchCafe(cafe.id);
      res.json(mapItem((await store.getItem(row.id, cafe.id)) || updated, { withCost: true }));
    })
  );

  app.delete(
    "/cafes/:slug/items/:id",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const row = await store.getItem(req.params.id, cafe.id);
      if (!row) return sendError(res, 404, "ITEM_NOT_FOUND", "Item not found");
      await store.deleteItem(row.id);
      await store.touchCafe(cafe.id);
      res.json({ ok: true });
    })
  );
}

module.exports = { register };
