import { t, type Lang } from "../i18n";

export const OPS_ROLES = ["receiver", "picker", "packer", "dispatcher", "supervisor", "manager"] as const;
export type OpsRole = (typeof OPS_ROLES)[number];

export type OpsPerm =
  | "receive"
  | "lookup"
  | "approve"
  | "admin.view"
  | "admin"
  | "picklist"
  | "pick"
  | "pack"
  | "dispatch"
  | "transfer"
  | "transfer.receive";

const FLOOR: OpsPerm[] = ["picklist", "pick", "pack", "dispatch", "transfer", "transfer.receive"];

const MATRIX: Record<OpsRole, OpsPerm[]> = {
  receiver: ["receive", "lookup", "transfer.receive"],
  picker: ["lookup", "picklist", "pick"],
  packer: ["lookup", "pack"],
  dispatcher: ["lookup", "dispatch", "transfer", "transfer.receive"],
  supervisor: ["receive", "lookup", "approve", "admin.view", ...FLOOR],
  manager: ["receive", "lookup", "approve", "admin.view", "admin", ...FLOOR],
};

export function isOpsRole(value: string): value is OpsRole {
  return (OPS_ROLES as readonly string[]).includes(value);
}

export function opsCan(role: OpsRole, perm: OpsPerm): boolean {
  return MATRIX[role].includes(perm);
}

export function roleLabel(role: OpsRole, lang?: Lang): string {
  if (lang) {
    const keys = {
      receiver: "ops_role_receiver",
      picker: "ops_role_picker",
      packer: "ops_role_packer",
      dispatcher: "ops_role_dispatcher",
      supervisor: "ops_role_supervisor",
      manager: "ops_role_manager",
    } as const;
    return t(lang, keys[role]);
  }
  switch (role) {
    case "receiver":
      return "Receiver";
    case "picker":
      return "Picker";
    case "packer":
      return "Packer";
    case "dispatcher":
      return "Dispatcher";
    case "supervisor":
      return "Supervisor";
    case "manager":
      return "Manager";
  }
}

export function accessDecision(input: {
  role: OpsRole;
  perm?: OpsPerm;
  warehouseId: number;
  assignedWarehouseIds: number[];
}): string | null {
  if (input.perm && !opsCan(input.role, input.perm)) return "not_allowed";
  if (!input.assignedWarehouseIds.includes(input.warehouseId)) return "warehouse";
  return null;
}
