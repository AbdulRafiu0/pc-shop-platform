import { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { z } from "zod";
import { writeAuditLog } from "../middleware/audit.js";

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(2).max(150)
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16)
});

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function authRoutes(app: FastifyInstance) {
  app.post("/auth/register", async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }

    const email = parsed.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);

    try {
      const result = await app.db.query(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, 'customer')
         RETURNING id, email, full_name, role, token_version`,
        [email, passwordHash, parsed.data.fullName]
      );

      const user = result.rows[0];
      return reply.code(201).send({
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role
        }
      });
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === "23505") {
        return reply.code(409).send({ error: "Email already registered" });
      }
      throw err;
    }
  });

  app.post("/auth/login", async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid credentials payload" });
    }

    const email = parsed.data.email.toLowerCase();
    const userRes = await app.db.query(
      `SELECT id, email, password_hash, full_name, role, token_version, is_active
       FROM users WHERE email = $1`,
      [email]
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      return reply.code(401).send({ error: "Invalid email or password" });
    }

    const valid = await bcrypt.compare(parsed.data.password, user.password_hash);
    if (!valid) {
      return reply.code(401).send({ error: "Invalid email or password" });
    }

    const accessToken = app.jwt.sign(
      {
        sub: user.id,
        role: user.role,
        tokenVersion: user.token_version
      },
      { expiresIn: "15m" }
    );

    const rawRefreshToken = crypto.randomBytes(48).toString("hex");
    const refreshHash = hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await app.db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, refreshHash, expiresAt]
    );

    if (user.role !== "customer") {
      await writeAuditLog({
        db: app.db,
        actorId: user.id,
        action: "admin.login",
        entityType: "user",
        entityId: user.id,
        ipAddress: request.ip
      });
    }

    return reply.send({
      accessToken,
      refreshToken: rawRefreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role
      }
    });
  });

  app.post("/auth/refresh", async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Refresh token is required" });
    }

    const tokenHash = hashToken(parsed.data.refreshToken);
    const tokenRes = await app.db.query(
      `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.role, u.token_version, u.is_active
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = $1`,
      [tokenHash]
    );

    const record = tokenRes.rows[0];
    if (
      !record ||
      record.revoked_at ||
      !record.is_active ||
      new Date(record.expires_at) <= new Date()
    ) {
      return reply.code(401).send({ error: "Invalid or expired refresh token" });
    }

    await app.db.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`,
      [record.id]
    );

    const nextRawRefresh = crypto.randomBytes(48).toString("hex");
    const nextRefreshHash = hashToken(nextRawRefresh);
    const nextExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await app.db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [record.user_id, nextRefreshHash, nextExpires]
    );

    const accessToken = app.jwt.sign(
      {
        sub: record.user_id,
        role: record.role,
        tokenVersion: record.token_version
      },
      { expiresIn: "15m" }
    );

    return reply.send({
      accessToken,
      refreshToken: nextRawRefresh
    });
  });

  app.post("/auth/logout", async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body);
    if (parsed.success) {
      await app.db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
        [hashToken(parsed.data.refreshToken)]
      );
    }
    return reply.send({ loggedOut: true });
  });
}