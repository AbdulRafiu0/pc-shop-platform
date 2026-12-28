import { FastifyInstance } from "fastify";
import { requirePermission } from "../middleware/rbac.js";

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => {
    return { status: "ok", timestamp: new Date().toISOString() };
  });

  app.get(
    "/admin/ping",
    {
      preHandler: [app.authenticate, requirePermission("products:read")]
    },
    async (request) => {
      return { ok: true, user: request.user };
    }
  );
}