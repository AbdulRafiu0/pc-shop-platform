import { RedisClientType } from "redis";

export async function getCachedJson<T>(redis: RedisClientType | null, key: string): Promise<T | null> {
  if (!redis || !redis.isOpen) return null;
  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setCachedJson(
  redis: RedisClientType | null,
  key: string,
  value: unknown,
  ttlSeconds = 30
): Promise<void> {
  if (!redis || !redis.isOpen) return;
  try {
    await redis.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch {
    // Ignore cache write errors
  }
}

export async function invalidateProductsCache(redis: RedisClientType | null): Promise<void> {
  if (!redis || !redis.isOpen) return;
  try {
    const keys: string[] = [];
    for await (const key of redis.scanIterator({ MATCH: "products:*", COUNT: 100 })) {
      keys.push(String(key));
    }
    if (keys.length > 0) {
      await redis.del(keys);
    }
  } catch {
    // Ignore cache invalidation errors
  }
}