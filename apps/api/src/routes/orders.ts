import { FastifyInstance } from "fastify";
import { z } from "zod";
import { writeAuditLog } from "../middleware/audit.js";
import { requirePermission } from "../middleware/rbac.js";
import { invalidateProductsCache } from "../utils/cache.js";

const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().min(1).max(50)
      })
    )
    .min(1)
});

export async function orderRoutes(app: FastifyInstance) {
  app.post(
    "/orders",
    {
      preHandler: [app.authenticate]
    },
    async (request, reply) => {
      const parsed = createOrderSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid order payload", details: parsed.error.flatten() });
      }

      const client = await app.db.connect();
      try {
        await client.query("BEGIN");

        let totalCents = 0;
        const resolvedItems: Array<{
          productId: string;
          sku: string;
          name: string;
          unitPriceCents: number;
          quantity: number;
        }> = [];

        for (const item of parsed.data.items) {
          const prodRes = await client.query(
            `SELECT id, sku, name, price_cents, stock_qty, status
             FROM products
             WHERE id = $1
             FOR UPDATE`,
            [item.productId]
          );

          const product = prodRes.rows[0];
          if (!product || product.status !== "active") {
            await client.query("ROLLBACK");
            return reply.code(404).send({ error: `Product not available: ${item.productId}` });
          }

          if (product.stock_qty < item.quantity) {
            await client.query("ROLLBACK");
            return reply.code(409).send({
              error: `Insufficient stock for ${product.sku}`,
              available: product.stock_qty
            });
          }

          await client.query(
            `UPDATE products SET stock_qty = stock_qty - $1 WHERE id = $2`,
            [item.quantity, product.id]
          );

          await client.query(
            `INSERT INTO inventory_adjustments (product_id, actor_id, delta, reason)
             VALUES ($1, $2, $3, 'correction')`,
            [product.id, request.user.sub, -item.quantity]
          );

          totalCents += product.price_cents * item.quantity;
          resolvedItems.push({
            productId: product.id,
            sku: product.sku,
            name: product.name,
            unitPriceCents: product.price_cents,
            quantity: item.quantity
          });
        }

        const orderRes = await client.query(
          `INSERT INTO orders (user_id, status, total_cents)
           VALUES ($1, 'confirmed', $2)
           RETURNING *`,
          [request.user.sub, totalCents]
        );
        const order = orderRes.rows[0];

        for (const line of resolvedItems) {
          await client.query(
            `INSERT INTO order_items (order_id, product_id, sku_snapshot, name_snapshot, unit_price_cents, quantity)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [order.id, line.productId, line.sku, line.name, line.unitPriceCents, line.quantity]
          );
        }

        await writeAuditLog({
          db: app.db,
          actorId: request.user.sub,
          action: "order.created",
          entityType: "order",
          entityId: order.id,
          afterState: { order, items: resolvedItems },
          ipAddress: request.ip
        });

        await client.query("COMMIT");
        await invalidateProductsCache(app.redis);
        return reply.code(201).send({ order, items: resolvedItems });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }
  );

  app.get(
    "/orders",
    {
      preHandler: [app.authenticate]
    },
    async (request, reply) => {
      const ordersRes = await app.db.query(
        `SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC`,
        [request.user.sub]
      );
      return reply.send({ orders: ordersRes.rows });
    }
  );

  app.post(
    "/orders/:id/cancel",
    {
      preHandler: [app.authenticate]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const client = await app.db.connect();

      try {
        await client.query("BEGIN");

        const orderRes = await client.query(
          `SELECT * FROM orders WHERE id = $1 FOR UPDATE`,
          [id]
        );
        const order = orderRes.rows[0];

        if (!order) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Order not found" });
        }

        const isOwner = order.user_id === request.user.sub;
        const isPrivileged = ["super_admin", "store_admin", "warehouse_staff"].includes(request.user.role);
        if (!isOwner && !isPrivileged) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "Forbidden" });
        }

        if (order.status === "cancelled") {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Order is already cancelled" });
        }

        const itemsRes = await client.query(
          `SELECT * FROM order_items WHERE order_id = $1`,
          [id]
        );

        for (const item of itemsRes.rows) {
          await client.query(
            `UPDATE products SET stock_qty = stock_qty + $1 WHERE id = $2`,
            [item.quantity, item.product_id]
          );

          await client.query(
            `INSERT INTO inventory_adjustments (product_id, actor_id, delta, reason, reference_id)
             VALUES ($1, $2, $3, 'return', $4)`,
            [item.product_id, request.user.sub, item.quantity, order.id]
          );
        }

        const cancelledRes = await client.query(
          `UPDATE orders SET status = 'cancelled' WHERE id = $1 RETURNING *`,
          [id]
        );

        await writeAuditLog({
          db: app.db,
          actorId: request.user.sub,
          action: "order.cancelled",
          entityType: "order",
          entityId: order.id,
          beforeState: order,
          afterState: cancelledRes.rows[0],
          ipAddress: request.ip
        });

        await client.query("COMMIT");
        await invalidateProductsCache(app.redis);
        return reply.send({ order: cancelledRes.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }
  );

  app.get(
    "/admin/orders",
    {
      preHandler: [app.authenticate, requirePermission("orders:read")]
    },
    async (_request, reply) => {
      const res = await app.db.query(
        `SELECT o.*, u.email AS customer_email, u.full_name AS customer_name
         FROM orders o
         JOIN users u ON u.id = o.user_id
         ORDER BY o.created_at DESC`
      );
      return reply.send({ orders: res.rows });
    }
  );
}