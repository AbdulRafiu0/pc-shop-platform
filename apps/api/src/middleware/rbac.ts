import { FastifyReply, FastifyRequest } from "fastify";
import { hasPermission, Permission, UserRole } from "@pc-shop/shared";

export interface AuthUser {
  sub: string;
  role: UserRole;
  tokenVersion: number;
}

export function requirePermission(permission: Permission) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = request.user as AuthUser | undefined;

    if (!user) {
      return reply.code(401).send({ error: "Authentication required" });
    }

    if (!hasPermission(user.role, permission)) {
      return reply.code(403).send({
        error: "Forbidden",
        requiredPermission: permission
      });
    }
  };
}