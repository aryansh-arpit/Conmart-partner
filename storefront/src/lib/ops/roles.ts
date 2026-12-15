export const OPS_ROLES = ["receiver", "picker", "packer", "dispatcher", "supervisor", "manager"] as const;
export type OpsRole = (typeof OPS_ROLES)[number];

export type OpsPerm = "receive" | "lookup" | "approve" | "admin.view" | "admin";

const MATRIX: Record<OpsRole, OpsPerm[]> = {
  receiver: ["receive", "lookup"],
  picker: ["lookup"],
  packer: ["lookup"],
  dispatcher: ["lookup"],
  supervisor: ["receive", "lookup", "approve", "admin.view"],
  manager: ["receive", "lookup", "approve", "admin.view", "admin"],
};

export function isOpsRole(value: string): value is OpsRole {
  return (OPS_ROLES as readonly string[]).includes(value);
}

export function opsCan(role: OpsRole, perm: OpsPerm): boolean {
  return MATRIX[role].includes(perm);
}

export function roleLabel(role: OpsRole): string {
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
