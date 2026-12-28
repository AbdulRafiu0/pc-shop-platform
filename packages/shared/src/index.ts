export type UserRole = "customer" | "staff" | "manager" | "super_admin";

export type Permission =
  | "products:read"
  | "products:write"
  | "orders:read"
  | "orders:fulfill"
  | "orders:refund"
  | "promotions:manage"
  | "messages:reply"
  | "reviews:moderate"
  | "admins:manage"
  | "settings:write";

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  customer: [],
  staff: ["products:read", "products:write", "orders:read", "orders:fulfill"],
  manager: [
    "products:read",
    "products:write",
    "orders:read",
    "orders:fulfill",
    "orders:refund",
    "promotions:manage",
    "messages:reply",
    "reviews:moderate"
  ],
  super_admin: [
    "products:read",
    "products:write",
    "orders:read",
    "orders:fulfill",
    "orders:refund",
    "promotions:manage",
    "messages:reply",
    "reviews:moderate",
    "admins:manage",
    "settings:write"
  ]
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}