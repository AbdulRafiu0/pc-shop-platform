import pg from "pg";

export interface AuditInput {
  db: pg.Pool;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeState?: unknown;
  afterState?: unknown;
  ipAddress?: string | null;
}

export async function writeAuditLog(input: AuditInput): Promise<void> {
  await input.db.query(
    `INSERT INTO audit_logs
      (actor_id, action, entity_type, entity_id, before_state, after_state, ip_address)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
    [
      input.actorId ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      input.beforeState ? JSON.stringify(input.beforeState) : null,
      input.afterState ? JSON.stringify(input.afterState) : null,
      input.ipAddress ?? null
    ]
  );
}