import { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import pg from "pg";

const { Pool } = pg;

async function dbConnector(app: FastifyInstance) {
  const connectionString =
    process.env.DATABASE_URL ?? "postgresql://admin:change_me_local@localhost:5432/pc_shop";

  const pool = new Pool({ connectionString });

  app.decorate("db", pool);

  app.addHook("onClose", async () => {
    await pool.end();
  });
}

export const dbPlugin = fp(dbConnector, {
  name: "db-plugin"
});