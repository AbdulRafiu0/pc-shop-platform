import { FastifyReply, FastifyRequest } from "fastify";
import pg from "pg";

declare module "fastify" {
  interface FastifyInstance {
    db: pg.Pool;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: {
      sub: string;
      role: "customer" | "staff" | "manager" | "super_admin";
      tokenVersion: number;
    };
    user: {
      sub: string;
      role: "customer" | "staff" | "manager" | "super_admin";
      tokenVersion: number;
    };
  }
}