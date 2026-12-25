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

export const STAFF_AREAS = [
  "dashboard",
  "orders",
  "dispatch",
  "auto_dispatch",
  "catalog",
  "categories",
  "customers",
  "riders",
  "marketing",
  "kaarigar",
  "reports",
  "settings",
  "staff",
] as const;

export const AREA_PERMS: Record<string, string[]> = {
  dashboard: ["dashboard", "ops"],
  orders: ["orders.read", "orders.update", "orders.cancel", "orders.refund", "orders.accept"],
  dispatch: ["orders.assign"],
  auto_dispatch: ["auto_dispatch", "orders.assign"],
  catalog: ["products.read", "products.stock"],
  categories: ["categories.read"],
  customers: ["customers.read", "customers.write"],
  riders: ["riders.manage"],
  marketing: ["coupons.read", "content.manage"],
  kaarigar: ["kaarigar.manage"],
  reports: ["finance.read"],
  settings: ["settings.manage", "cities.manage", "stores.read"],
  staff: ["staff.manage", "audit.read", "otp.read"],
};

export function can(role: Role, perm: string, grants?: readonly string[] | null): boolean {
  if (role === "owner") return true;
  if (grants) return grants.some((area) => (AREA_PERMS[area] || []).includes(perm) || area === perm);
  const list = MATRIX[role] || [];
  return list.includes("*") || list.includes(perm);
}

export type NavItem = { href: string; label: string; perm: string; group: string };

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", perm: "dashboard", group: "Overview" },
  { href: "/admin/orders", label: "Orders", perm: "orders.read", group: "Orders" },
  { href: "/admin/exceptions", label: "Exceptions", perm: "orders.read", group: "Orders" },
  { href: "/admin/alerts", label: "Live alerts", perm: "orders.read", group: "Orders" },
  { href: "/admin/support", label: "Support", perm: "orders.read", group: "Orders" },
  { href: "/admin/dispatch", label: "Dispatch", perm: "orders.assign", group: "Orders" },
  { href: "/admin/dispatch/trips", label: "Delivery trips", perm: "orders.assign", group: "Orders" },
  { href: "/desk", label: "Store Desk", perm: "ops", group: "Orders" },
  { href: "/ops", label: "Warehouse Ops", perm: "dashboard", group: "Orders" },
  { href: "/admin/products", label: "Products", perm: "products.read", group: "Catalog" },
  { href: "/admin/products/missing-images", label: "Missing images", perm: "products.read", group: "Catalog" },
  { href: "/admin/product-analyzer", label: "Product Analyzer", perm: "products.read", group: "Catalog" },
  { href: "/admin/categories", label: "Categories", perm: "categories.read", group: "Catalog" },
  { href: "/admin/facets", label: "Facets", perm: "settings.manage", group: "Catalog" },
  { href: "/admin/synonyms", label: "Search Synonyms", perm: "settings.manage", group: "Catalog" },
  { href: "/admin/custom", label: "Custom Rates", perm: "settings.manage", group: "Catalog" },
  { href: "/admin/customers", label: "Customers", perm: "customers.read", group: "Customers" },
  { href: "/admin/customers/abandoned-carts", label: "Abandoned Carts", perm: "customers.read", group: "Customers" },
  { href: "/admin/cities", label: "Cities & Pincodes", perm: "cities.manage", group: "Delivery" },
  { href: "/admin/stores", label: "Stores", perm: "stores.read", group: "Delivery" },
  { href: "/admin/warehouses", label: "Warehouses", perm: "cities.manage", group: "Delivery" },
  { href: "/admin/riders", label: "Riders", perm: "riders.manage", group: "Delivery" },
  { href: "/admin/auto-dispatch", label: "Auto-Dispatch", perm: "orders.assign", group: "Delivery" },
  { href: "/admin/riders/settlements", label: "Settlements", perm: "riders.manage", group: "Delivery" },
  { href: "/admin/banners", label: "Banners & Offers", perm: "content.manage", group: "Marketing" },
  { href: "/admin/coupons", label: "Coupons", perm: "coupons.read", group: "Marketing" },
  { href: "/admin/notifications", label: "Notifications", perm: "content.manage", group: "Marketing" },
  { href: "/admin/marketing/push", label: "Push Campaigns", perm: "content.manage", group: "Marketing" },
  { href: "/admin/kaarigar", label: "Kaarigar", perm: "kaarigar.manage", group: "Marketing" },
  { href: "/admin/reports", label: "Sales & GST", perm: "finance.read", group: "Reports" },
  { href: "/admin/reports/reconciliation", label: "Daily reconciliation", perm: "finance.read", group: "Reports" },
  { href: "/admin/payments", label: "Payments", perm: "finance.read", group: "Finance & System" },
  { href: "/admin/staff", label: "Staff", perm: "staff.manage", group: "Finance & System" },
  { href: "/admin/audit", label: "Audit Log", perm: "audit.read", group: "Finance & System" },
  { href: "/admin/otp", label: "OTP Log", perm: "otp.read", group: "Finance & System" },
  { href: "/admin/cms", label: "CMS", perm: "settings.manage", group: "Finance & System" },
  { href: "/admin/settings", label: "Settings", perm: "settings.manage", group: "Finance & System" },
];

export const ORDER_STATUSES = [
  "quote",
  "placed",
  "confirmed",
  "packing",
  "packed",
  "dispatched",
  "picked_up",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "on_hold",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const NEXT: Record<OrderStatus, OrderStatus[]> = {
  quote: ["confirmed", "cancelled"],
  placed: ["confirmed", "cancelled"],
  confirmed: ["packing", "packed", "dispatched", "out_for_delivery", "cancelled"],
  packing: ["packed", "dispatched", "out_for_delivery", "cancelled"],
  packed: ["dispatched", "picked_up", "out_for_delivery", "cancelled"],
  dispatched: ["picked_up", "out_for_delivery", "cancelled"],
  picked_up: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
  on_hold: ["cancelled"],
};

export function allowedTargets(from: OrderStatus, role: Role): OrderStatus[] {
  if (role === "rider") {
    if (from === "confirmed" || from === "packing" || from === "packed" || from === "dispatched" || from === "picked_up") {
      return ["out_for_delivery"];
    }
    if (from === "out_for_delivery") return ["delivered"];
    return [];
  }
  if (!can(role, "orders.update")) return [];
  return NEXT[from].filter((status) => status !== "cancelled" || can(role, "orders.cancel"));
}

export function canTransition(from: OrderStatus, to: OrderStatus, role: Role): boolean {
  return allowedTargets(from, role).includes(to);
}
