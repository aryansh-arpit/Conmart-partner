export const ROLES = ["owner", "store_manager", "support", "rider"] as const;
export type Role = (typeof ROLES)[number];

const MATRIX: Record<Role, string[]> = {
  owner: ["*"],
  store_manager: [
    "dashboard",
    "orders.read",
    "orders.update",
    "orders.accept",
    "orders.assign",
    "orders.cancel",
    "products.read",
    "products.stock",
    "categories.read",
    "stores.read",
    "customers.read",
    "ops",
  ],
  support: [
    "dashboard",
    "orders.read",
    "orders.update",
    "orders.cancel",
    "orders.refund",
    "customers.read",
    "customers.write",
    "coupons.read",
    "products.read",
    "otp.read",
  ],
  rider: ["rider"],
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function can(role: Role, perm: string): boolean {
  const list = MATRIX[role];
  return list.includes("*") || list.includes(perm);
}

export type NavItem = { href: string; label: string; perm: string };

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", perm: "dashboard" },
  { href: "/admin/orders", label: "Orders", perm: "orders.read" },
  { href: "/admin/dispatch", label: "Dispatch", perm: "orders.assign" },
  { href: "/admin/products", label: "Products", perm: "products.read" },
  { href: "/admin/categories", label: "Categories", perm: "categories.read" },
  { href: "/admin/facets", label: "Facets", perm: "settings.manage" },
  { href: "/admin/custom", label: "Custom rates", perm: "settings.manage" },
  { href: "/admin/cities", label: "Cities", perm: "cities.manage" },
  { href: "/admin/stores", label: "Stores", perm: "stores.read" },
  { href: "/admin/warehouses", label: "Warehouses", perm: "cities.manage" },
  { href: "/admin/customers", label: "Customers", perm: "customers.read" },
  { href: "/admin/riders", label: "Riders", perm: "riders.manage" },
  { href: "/admin/coupons", label: "Coupons", perm: "coupons.read" },
  { href: "/admin/banners", label: "Banners & Offers", perm: "content.manage" },
  { href: "/admin/notifications", label: "Notifications", perm: "content.manage" },
  { href: "/admin/payments", label: "Payments", perm: "finance.read" },
  { href: "/admin/staff", label: "Staff", perm: "staff.manage" },
  { href: "/admin/audit", label: "Audit", perm: "audit.read" },
  { href: "/admin/settings", label: "Settings", perm: "settings.manage" },
  { href: "/admin/otp", label: "OTP log", perm: "otp.read" },
  { href: "/desk", label: "Store desk", perm: "ops" },
];

export const ORDER_STATUSES = [
  "quote",
  "placed",
  "confirmed",
  "out_for_delivery",
  "delivered",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const NEXT: Record<OrderStatus, OrderStatus[]> = {
  quote: ["confirmed", "cancelled"],
  placed: ["confirmed", "cancelled"],
  confirmed: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function allowedTargets(from: OrderStatus, role: Role): OrderStatus[] {
  if (role === "rider") {
    if (from === "confirmed") return ["out_for_delivery"];
    if (from === "out_for_delivery") return ["delivered"];
    return [];
  }
  if (!can(role, "orders.update")) return [];
  return NEXT[from].filter((status) => status !== "cancelled" || can(role, "orders.cancel"));
}

export function canTransition(from: OrderStatus, to: OrderStatus, role: Role): boolean {
  return allowedTargets(from, role).includes(to);
}
