-- Close leftover legacy reservations after stock was already deducted at order placement.
-- Append-only ledger: insert a consume row. Does not change inventory or order columns.
-- Safe when stock_deducted is missing or still 0; the boot backfill runs again after 0023 marks those orders.
INSERT INTO ops_reservations (warehouse_id, order_id, variant_id, kind, qty_delta, staff_id, note, created_at)
SELECT open.warehouse_id, open.order_id, open.variant_id, 'consume', -open.net, NULL, 'legacy-backfill', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (
  SELECT warehouse_id, order_id, variant_id, SUM(qty_delta) AS net
  FROM ops_reservations
  GROUP BY warehouse_id, order_id, variant_id
  HAVING SUM(qty_delta) > 0
) AS open
JOIN orders o ON o.id = open.order_id
WHERE COALESCE(o.stock_deducted, 0) = 1
  AND NOT EXISTS (
    SELECT 1 FROM ops_reservations c
    WHERE c.order_id = open.order_id AND c.variant_id = open.variant_id AND c.kind = 'consume'
  );
