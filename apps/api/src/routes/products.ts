import { FastifyInstance } from "fastify";
import { z } from "zod";
import { requirePermission } from "../middleware/rbac.js";
import { writeAuditLog } from "../middleware/audit.js";
import { getCachedJson, invalidateProductsCache, setCachedJson } from "../utils/cache.js";

const createProductSchema = z.object({
  categorySlug: z.string().min(1).max(64),
  brandName: z.string().min(1).max(100),
  sku: z.string().min(1).max(64),
  name: z.string().min(2).max(255),
  slug: z.string().min(2).max(255),
  condition: z.enum(["new", "open_box", "refurbished"]).default("new"),
  priceCents: z.number().int().min(0),
  costCents: z.number().int().min(0),
  stockQty: z.number().int().min(0).default(0),
  specs: z.record(z.unknown()).default({}),
  status: z.enum(["draft", "active", "unavailable", "archived"]).default("draft")
});

const adjustStockSchema = z.object({
  delta: z.number().int().refine((val) => val !== 0, "Delta cannot be zero"),
  reason: z.enum(["manual_restock", "damaged", "return", "correction"]),
  referenceId: z.string().uuid().optional()
});

export async function productRoutes(app: FastifyInstance) {
  app.get("/products", async (request, reply) => {
    const query = request.query as {
      q?: string;
      category?: string;
      brand?: string;
      condition?: string;
      minPriceCents?: string;
      maxPriceCents?: string;
      sort?: "price_asc" | "price_desc" | "newest";
    };

    const cacheKey = `products:${JSON.stringify({
      q: query.q?.trim() ?? "",
      category: query.category ?? "",
      brand: query.brand ?? "",
      condition: query.condition ?? "",
      minPriceCents: query.minPriceCents ?? "",
      maxPriceCents: query.maxPriceCents ?? "",
      sort: query.sort ?? "newest"
    })}`;

    const cached = await getCachedJson<{ products: unknown[] }>(app.redis, cacheKey);
    if (cached) {
      return reply.header("x-cache", "HIT").send(cached);
    }

    const conditions: string[] = ["status = 'active'"];
    const values: unknown[] = [];

    if (query.q && query.q.trim().length > 0) {
      values.push(`%${query.q.trim()}%`);
      conditions.push(`(name ILIKE $${values.length} OR sku ILIKE $${values.length} OR brand_name ILIKE $${values.length})`);
    }

    if (query.category) {
      values.push(query.category);
      conditions.push(`category_slug = $${values.length}`);
    }

    if (query.brand) {
      values.push(query.brand);
      conditions.push(`brand_name = $${values.length}`);
    }

    if (query.condition) {
      values.push(query.condition);
      conditions.push(`condition = $${values.length}`);
    }

    if (query.minPriceCents) {
      const minVal = Number(query.minPriceCents);
      if (!Number.isNaN(minVal)) {
        values.push(minVal);
        conditions.push(`price_cents >= $${values.length}`);
      }
    }

    if (query.maxPriceCents) {
      const maxVal = Number(query.maxPriceCents);
      if (!Number.isNaN(maxVal)) {
        values.push(maxVal);
        conditions.push(`price_cents <= $${values.length}`);
      }
    }

    let orderBy = "created_at DESC";
    if (query.sort === "price_asc") orderBy = "price_cents ASC";
    if (query.sort === "price_desc") orderBy = "price_cents DESC";
    if (query.sort === "newest") orderBy = "created_at DESC";

    const sql = `
      SELECT id, category_slug, brand_name, sku, name, slug, condition, price_cents, stock_qty, specs, created_at
      FROM products
      WHERE ${conditions.join(" AND ")}
      ORDER BY ${orderBy}
    `;

    const res = await app.db.query(sql, values);
    const payload = { products: res.rows };

    await setCachedJson(app.redis, cacheKey, payload, 30);
    return reply.header("x-cache", "MISS").send(payload);
  });

  app.post(
    "/admin/products",
    {
      preHandler: [app.authenticate, requirePermission("products:write")]
    },
    async (request, reply) => {
      const parsed = createProductSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid product payload", details: parsed.error.flatten() });
      }

      const data = parsed.data;
      const client = await app.db.connect();

      try {
        await client.query("BEGIN");

        const insertRes = await client.query(
          `INSERT INTO products
            (category_slug, brand_name, sku, name, slug, condition, price_cents, cost_cents, stock_qty, specs, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
           RETURNING *`,
          [
            data.categorySlug,
            data.brandName,
            data.sku,
            data.name,
            data.slug,
            data.condition,
            data.priceCents,
            data.costCents,
            data.stockQty,
            JSON.stringify(data.specs),
            data.status
          ]
        );

        const product = insertRes.rows[0];

        if (data.stockQty > 0) {
          await client.query(
            `INSERT INTO inventory_adjustments (product_id, actor_id, delta, reason)
             VALUES ($1, $2, $3, 'manual_restock')`,
            [product.id, request.user.sub, data.stockQty]
          );
        }

        await writeAuditLog({
          db: app.db,
          actorId: request.user.sub,
          action: "product.created",
          entityType: "product",
          entityId: product.id,
          afterState: product,
          ipAddress: request.ip
        });

        await client.query("COMMIT");
        await invalidateProductsCache(app.redis);
        return reply.code(201).send({ product });
      } catch (err: unknown) {
        await client.query("ROLLBACK");
        const pgErr = err as { code?: string };
        if (pgErr.code === "23505") {
          return reply.code(409).send({ error: "Product SKU or slug already exists" });
        }
        throw err;
      } finally {
        client.release();
      }
    }
  );

  app.post(
    "/admin/products/:id/stock-adjustments",
    {
      preHandler: [app.authenticate, requirePermission("products:write")]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = adjustStockSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid stock adjustment", details: parsed.error.flatten() });
      }

      const client = await app.db.connect();
      try {
        await client.query("BEGIN");

        const currentRes = await client.query(
          `SELECT * FROM products WHERE id = $1 FOR UPDATE`,
          [id]
        );
        const current = currentRes.rows[0];
        if (!current) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Product not found" });
        }

        const nextStock = current.stock_qty + parsed.data.delta;
        if (nextStock < 0) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Stock quantity cannot go below zero" });
        }

        const updatedRes = await client.query(
          `UPDATE products SET stock_qty = $1 WHERE id = $2 RETURNING *`,
          [nextStock, id]
        );

        await client.query(
          `INSERT INTO inventory_adjustments (product_id, actor_id, delta, reason, reference_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, request.user.sub, parsed.data.delta, parsed.data.reason, parsed.data.referenceId ?? null]
        );

        await writeAuditLog({
          db: app.db,
          actorId: request.user.sub,
          action: "product.stock_adjusted",
          entityType: "product",
          entityId: id,
          beforeState: current,
          afterState: updatedRes.rows[0],
          ipAddress: request.ip
        });

        await client.query("COMMIT");
        await invalidateProductsCache(app.redis);
        return reply.send({ product: updatedRes.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }
  );
}