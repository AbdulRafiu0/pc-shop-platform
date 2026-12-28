import { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { createClient, RedisClientType } from "redis";

declare module "fastify" {
  interface FastifyInstance {
    redis: RedisClientType | null;
  }
}

async function redisConnector(app: FastifyInstance) {
  const url = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
  const client: RedisClientType = createClient({
    url,
    socket: {
      connectTimeout: 1000,
      reconnectStrategy: false
    }
  });

  client.on("error", () => {
    // Handled during connect; avoid unhandled error events
  });

  try {
    await client.connect();
    app.decorate("redis", client);
    app.log.info("Connected to Redis");
  } catch {
    app.log.warn("Redis not running on port 6379; continuing without cache");
    app.decorate("redis", null);
  }

  app.addHook("onClose", async () => {
    if (app.redis?.isOpen) {
      await app.redis.quit();
    }
  });
}

export const redisPlugin = fp(redisConnector, {
  name: "redis-plugin"
});