import { getDb, nowIso } from "../db";
import { opsAuditLog } from "../db/schema";

export function opsAudit(staffId: number | null, warehouseId: number | null, action: string, entity: string, entityId: string, detail = ""): void {
  getDb()
    .insert(opsAuditLog)
    .values({
      staffId,
      warehouseId,
      action,
      entity,
      entityId,
      detail: detail.slice(0, 500),
      createdAt: nowIso(),
    })
    .run();
}
