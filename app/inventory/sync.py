"""Post a purchase into Hyperzod stock without applying it twice.

The write is absolute: re-read product_inventory, add the bill quantity, POST
updateCountBulk in batches of 200, then re-read and mark each line verified or
mismatch. A failed write is queued with backoff. A timeout is left unverified
and the next pass only checks the live count before writing again. DRY_RUN
records the same ledger row and does not call the write API.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from datetime import timedelta
from uuid import uuid4

import httpx
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.dates import utcnow
from app.inventory.hyperzod import HyperzodError, HyperzodStock, WriteResult
from app.inventory.math import stock_target, units_for_stock
from app.models import AuditEvent, PurchaseBill, PurchaseLine, StockMovement, SyncJob, SyncLock

log = logging.getLogger("conmart.inventory")

BACKOFF_SECONDS = (30, 120, 600, 1800, 7200, 21600)
MAX_ATTEMPTS = 8
LOCK_TTL = timedelta(seconds=120)
TERMINAL = {"verified", "skipped"}


def backoff_seconds(attempt: int) -> int:
    index = min(max(int(attempt), 0), len(BACKOFF_SECONDS) - 1)
    return BACKOFF_SECONDS[index]


def audit(
    session: Session,
    actor: str,
    action: str,
    entity: str,
    entity_id: str,
    before,
    after,
    detail: str = "",
) -> None:
    session.add(
        AuditEvent(
            at=utcnow(),
            actor=actor or "system",
            action=action,
            entity=entity,
            entity_id=str(entity_id or ""),
            before_json=_dump(before),
            after_json=_dump(after),
            detail=(detail or "")[:2000],
        )
    )


def _dump(value) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value[:4000]
    try:
        return json.dumps(value, default=str)[:4000]
    except TypeError:
        return str(value)[:4000]


def acquire(factory, keys: list[str], owner: str) -> bool:
    if not keys:
        return True
    session = factory()
    try:
        now = utcnow()
        for key in sorted(set(keys)):
            row = session.scalar(select(SyncLock).where(SyncLock.key == key))
            if row and row.expires_at > now and row.owner != owner:
                session.rollback()
                return False
            if row is None:
                session.add(SyncLock(key=key, owner=owner, expires_at=now + LOCK_TTL))
            else:
                row.owner = owner
                row.expires_at = now + LOCK_TTL
            try:
                session.flush()
            except IntegrityError:
                session.rollback()
                return False
        session.commit()
        return True
    finally:
        session.close()


def release(factory, keys: list[str], owner: str) -> None:
    session = factory()
    try:
        now = utcnow()
        for key in set(keys):
            row = session.scalar(select(SyncLock).where(SyncLock.key == key))
            if row and row.owner == owner:
                row.expires_at = now - timedelta(seconds=1)
        session.commit()
    finally:
        session.close()


def _lines(session: Session, bill: PurchaseBill) -> list[PurchaseLine]:
    return list(
        session.scalars(select(PurchaseLine).where(PurchaseLine.bill_id == bill.id).order_by(PurchaseLine.position, PurchaseLine.id))
    )


def _movement(session: Session, key: str) -> StockMovement | None:
    return session.scalar(select(StockMovement).where(StockMovement.idempotency_key == key))


def _ensure_movement(session: Session, bill: PurchaseBill, line: PurchaseLine, kind: str, actor: str) -> StockMovement:
    key = f"{kind}:{bill.id}:{line.id}"
    row = _movement(session, key)
    if row:
        return row
    signed = units_for_stock(line.qty_milli)
    if kind == "reversal":
        signed = -signed
    row = StockMovement(
        bill_id=bill.id,
        line_id=line.id,
        product_id=line.product_id,
        sku=line.sku,
        product_name=line.product_name or line.description,
        warehouse_id=bill.warehouse_id,
        city=bill.buyer_state and "",
        kind=kind,
        qty_milli=line.qty_milli if kind == "purchase" else -line.qty_milli,
        requested_units=signed,
        book_units=signed,
        status="pending",
        idempotency_key=key,
        actor=actor,
    )
    row.city = ""
    session.add(row)
    session.flush()
    return row


def _refresh_bill(session: Session, bill: PurchaseBill) -> None:
    rows = list(session.scalars(select(StockMovement).where(StockMovement.bill_id == bill.id)))
    relevant = [row for row in rows if row.kind == ("reversal" if bill.status == "voided" else "purchase") or True]
    # Prefer the open action: reversals if any exist and the bill is not a clean posted purchase.
    reversals = [row for row in rows if row.kind == "reversal"]
    purchases = [row for row in rows if row.kind == "purchase"]
    chosen = reversals if reversals and bill.status != "posted" else purchases or reversals or rows
    statuses = {row.status for row in chosen if row.status != "skipped"}
    if not chosen:
        bill.sync_status = "none"
    elif not statuses:
        bill.sync_status = "skipped"
    elif statuses <= {"verified"}:
        bill.sync_status = "verified"
    elif statuses <= {"dry_run"}:
        bill.sync_status = "dry_run"
    elif "failed" in statuses or "queued" in statuses:
        bill.sync_status = "partial" if statuses - {"failed", "queued"} else "failed"
    elif "mismatch" in statuses:
        bill.sync_status = "mismatch"
    elif "unverified" in statuses or "writing" in statuses:
        bill.sync_status = "unverified"
    else:
        bill.sync_status = "partial"
    for line in _lines(session, bill):
        movement = _movement(session, f"purchase:{bill.id}:{line.id}")
        reversal = _movement(session, f"reversal:{bill.id}:{line.id}")
        current = reversal or movement
        if not line.stock_item or not line.product_id:
            line.sync_status = "skipped"
        elif current:
            line.sync_status = current.status
            line.sync_detail = current.detail
    detail = bill.sync_detail
    if bill.sync_status == "verified":
        detail = "Live stock matches the count written for this bill."
    elif bill.sync_status == "dry_run":
        detail = "Dry run. The ledger has the quantity, and live stock was not changed."
    bill.sync_detail = detail
    bill.updated_at = utcnow()


def queue_job(session: Session, bill_id: int, action: str, delay: int, error: str = "") -> None:
    job = session.scalar(
        select(SyncJob).where(SyncJob.bill_id == bill_id, SyncJob.action == action, SyncJob.status.in_(("queued", "running")))
    )
    when = utcnow() + timedelta(seconds=delay)
    if job is None:
        session.add(
            SyncJob(
                bill_id=bill_id,
                action=action,
                status="queued",
                attempt=0,
                next_attempt_at=when,
                last_error=(error or "")[:1000],
                updated_at=utcnow(),
            )
        )
    else:
        job.status = "queued"
        job.action = action
        job.next_attempt_at = when
        job.last_error = (error or job.last_error or "")[:1000]
        job.updated_at = utcnow()


def _delta_for(line: PurchaseLine, kind: str) -> int:
    units = units_for_stock(line.qty_milli)
    if kind == "reversal":
        return -units
    if line.stock_seeded:
        return units - int(line.seeded_units or 0)
    return units


def _read_many(client: HyperzodStock, product_ids: list[str]) -> tuple[dict[str, int | None], str]:
    found: dict[str, int | None] = {}
    error = ""
    for product_id in product_ids:
        try:
            found[product_id] = client.read_stock(product_id)
        except HyperzodError as exc:
            found[product_id] = None
            error = str(exc)
    return found, error


def apply_stock(
    session: Session,
    bill: PurchaseBill,
    client: HyperzodStock,
    settings: Settings,
    actor: str,
    kind: str,
) -> str:
    """Apply purchase or reversal quantities. Caller holds the product locks."""
    stock_lines = [line for line in _lines(session, bill) if line.stock_item and line.product_id]
    if settings.stock_sync_dry_run:
        lines = stock_lines
    else:
        lines = [line for line in stock_lines if not line.product_id.startswith("pending:")]
    if not lines:
        for line in _lines(session, bill):
            if not line.stock_item or not line.product_id:
                line.sync_status = "skipped"
        bill.sync_status = "skipped" if not any(line.stock_item for line in _lines(session, bill)) else bill.sync_status
        _refresh_bill(session, bill)
        return "No linked stock lines."

    work: list[tuple[PurchaseLine, StockMovement, int]] = []
    for line in lines:
        if units_for_stock(line.qty_milli) <= 0:
            line.sync_status = "failed"
            line.sync_detail = "Quantity rounds to 0 stock units."
            continue
        movement = _ensure_movement(session, bill, line, kind, actor)
        if movement.status in TERMINAL:
            continue
        if movement.status == "dry_run" and settings.stock_sync_dry_run:
            continue
        if movement.status == "mismatch" and kind == "purchase":
            continue
        if kind == "reversal":
            purchase = _movement(session, f"purchase:{bill.id}:{line.id}")
            if purchase is None or purchase.status in {"failed", "pending", "skipped"}:
                movement.status = "skipped"
                movement.detail = "The purchase never reached the store, so nothing was subtracted."
                line.sync_status = "skipped"
                line.sync_detail = movement.detail
                continue
            if purchase.status == "dry_run" and not settings.stock_sync_dry_run:
                movement.status = "skipped"
                movement.detail = "The dry-run purchase was never sent, so void does not change live stock."
                line.sync_status = "skipped"
                line.sync_detail = movement.detail
                continue
        delta = _delta_for(line, kind)
        movement.requested_units = delta
        movement.product_id = line.product_id
        if delta == 0 and kind == "purchase":
            current = None
            if client.configured() and not settings.stock_sync_dry_run:
                try:
                    current = client.read_stock(line.product_id)
                except HyperzodError as exc:
                    _mark(movement, line, "failed", None, line.seeded_units, None, str(exc))
                    continue
            if settings.stock_sync_dry_run or not client.configured():
                movement.status = "dry_run"
                movement.stock_intended = line.seeded_units
                movement.detail = "Dry run. Initial stock stays in the product preview and was not written."
                line.sync_status = "dry_run"
                line.sync_detail = movement.detail
            elif current == line.seeded_units:
                _mark(movement, line, "verified", current, line.seeded_units, current, "Initial stock was set when the product was created.")
                audit(session, actor, "stock.verify", "product", line.product_id, line.seeded_units, current, movement.detail)
            else:
                _mark(movement, line, "mismatch", current, line.seeded_units, current, f"Created at {line.seeded_units}, live product_inventory is {current}.")
            continue
        work.append((line, movement, delta))

    if not work and all(
        (_movement(session, f"{kind}:{bill.id}:{line.id}") or StockMovement(status="verified")).status in TERMINAL | {"dry_run", "mismatch"}
        for line in lines
    ):
        _refresh_bill(session, bill)
        if bill.sync_status == "verified":
            return "Already applied. Stock was not changed again."
        if bill.sync_status == "dry_run":
            return "Already recorded as a dry run."
        return "Nothing new to send."

    product_ids = list(dict.fromkeys(line.product_id for line, _movement, _delta in work))
    live: dict[str, int | None] = {}
    read_error = ""
    if client.configured():
        live, read_error = _read_many(client, product_ids)

    if settings.stock_sync_dry_run or not client.configured():
        return _finish_dry_run(session, bill, work, live, actor, client.configured(), read_error)

    # Resolve rows that may already have been written.
    pending_write: list[tuple[PurchaseLine, StockMovement, int]] = []
    for line, movement, delta in work:
        current = live.get(line.product_id)
        if movement.status in {"writing", "unverified"} and movement.stock_intended is not None and current == movement.stock_intended:
            _mark(movement, line, "verified", current, movement.stock_intended, current, "Re-read matches the count already sent.")
            audit(session, actor, "stock.verify", "product", line.product_id, movement.stock_intended, current, movement.detail)
            continue
        if movement.status in {"writing", "unverified"} and movement.stock_before is not None and current not in {None, movement.stock_before}:
            _mark(movement, line, "mismatch", movement.stock_before, movement.stock_intended, current, "Live stock changed before verify. Not written again.")
            audit(session, actor, "stock.verify", "product", line.product_id, movement.stock_intended, current, movement.detail)
            continue
        pending_write.append((line, movement, delta))

    if not pending_write:
        _refresh_bill(session, bill)
        return bill.sync_detail or "Checked."

    grouped: dict[str, list[tuple[PurchaseLine, StockMovement, int]]] = {}
    for item in pending_write:
        grouped.setdefault(item[0].product_id, []).append(item)

    writes: list[tuple[str, int]] = []
    for product_id, items in grouped.items():
        current = live.get(product_id)
        if current is None:
            for line, movement, _delta in items:
                _mark(movement, line, "failed", None, None, None, read_error or "The store did not return a stock count. Refused to overwrite stock.")
            continue
        cursor = current
        for line, movement, delta in items:
            before = cursor
            target = stock_target(cursor, delta)
            movement.stock_before = before
            movement.stock_intended = target.total
            movement.applied_units = target.total - before
            movement.status = "writing"
            note = []
            if target.shortfall:
                note.append(f"Only {movement.applied_units} could be removed. Short by {target.shortfall}.")
            if target.capped:
                note.append(f"Capped at 99999. {target.capped} not added.")
            movement.detail = " ".join(note)
            line.sync_status = "writing"
            cursor = target.total
            audit(
                session,
                actor,
                "stock.plan",
                "product",
                product_id,
                {"stock": before, "delta": delta},
                {"intended": target.total},
                movement.detail,
            )
        if any(item[1].status == "writing" for item in items):
            writes.append((product_id, cursor))

    session.commit()
    if not writes:
        queue_job(session, bill.id, kind, backoff_seconds(1), read_error or "Could not read stock.")
        _refresh_bill(session, bill)
        bill.sync_detail = read_error or "Could not read current stock, so nothing was written."
        return bill.sync_detail

    try:
        result = client.update_counts(writes)
    except httpx.TimeoutException:
        for product_id, _total in writes:
            for line, movement, _delta in grouped[product_id]:
                if movement.status == "writing":
                    _mark(movement, line, "unverified", movement.stock_before, movement.stock_intended, None, "Write timed out. It will be checked before another write.")
        queue_job(session, bill.id, kind, backoff_seconds(1), "Timed out")
        _refresh_bill(session, bill)
        audit(session, actor, "stock.write", "bill", bill.id, None, None, "timeout")
        return "The stock write timed out. It is queued for a verify, not a blind retry."
    except HyperzodError as exc:
        result = WriteResult(applied=[], failed=[product_id for product_id, _total in writes], error=str(exc))

    applied = set(result.applied)
    for product_id, intended in writes:
        items = grouped[product_id]
        if product_id not in applied:
            for line, movement, _delta in items:
                _mark(movement, line, "failed", movement.stock_before, movement.stock_intended, None, result.error or "The store rejected the stock update.")
            continue
        try:
            read_back = client.read_stock(product_id)
        except HyperzodError as exc:
            for line, movement, _delta in items:
                _mark(movement, line, "unverified", movement.stock_before, movement.stock_intended, None, f"Write was accepted. Verify failed: {exc}")
            continue
        state = "verified" if read_back == intended else "mismatch"
        detail = "Live product_inventory matches." if state == "verified" else f"Wrote {intended}, read back {read_back}."
        for line, movement, _delta in items:
            _mark(movement, line, state, movement.stock_before, movement.stock_intended, read_back, detail or movement.detail)
        audit(session, actor, "stock.verify", "product", product_id, {"intended": intended}, {"live": read_back}, detail)

    if any(movement.status == "failed" for _line, movement, _delta in pending_write):
        attempt = _job_attempt(session, bill.id, kind)
        queue_job(session, bill.id, kind, backoff_seconds(attempt), result.error)
    _refresh_bill(session, bill)
    if bill.sync_status == "verified":
        bill.sync_detail = "Stock updated and verified against product_inventory."
    elif bill.sync_status == "mismatch":
        bill.sync_detail = "The store accepted the write but the re-read does not match. It was not sent again."
    elif result.error:
        bill.sync_detail = result.error
    return bill.sync_detail or "Stock sync finished."


def _job_attempt(session: Session, bill_id: int, action: str) -> int:
    job = session.scalar(select(SyncJob).where(SyncJob.bill_id == bill_id, SyncJob.action == action).order_by(SyncJob.id.desc()))
    return (job.attempt if job else 0) + 1


def _mark(movement: StockMovement, line: PurchaseLine, status: str, before, intended, after, detail: str) -> None:
    movement.status = status
    if before is not None:
        movement.stock_before = before
    if intended is not None:
        movement.stock_intended = intended
    movement.stock_after = after
    if detail:
        movement.detail = detail[:1000]
    line.sync_status = status
    line.sync_detail = movement.detail


def _finish_dry_run(session, bill, work, live, actor, configured: bool, read_error: str) -> str:
    for line, movement, delta in work:
        current = live.get(line.product_id) if configured else None
        intended = None if current is None else stock_target(current, delta).total
        movement.stock_before = current
        movement.stock_intended = intended
        movement.stock_after = intended
        movement.applied_units = 0 if current is None else (intended - current)
        movement.status = "dry_run"
        if not configured:
            movement.detail = "Dry run. The store is not configured, so current stock was not read and nothing was written."
        elif current is None:
            movement.detail = f"Dry run. Stock was not read ({read_error or 'no stock count'}). Nothing was written."
        else:
            movement.detail = f"Dry run. Would set stock from {current} to {intended}. Nothing was written."
        line.sync_status = "dry_run"
        line.sync_detail = movement.detail
        audit(
            session,
            actor,
            "stock.dry_run",
            "product",
            line.product_id,
            {"stock": current, "delta": delta},
            {"intended": intended},
            movement.detail,
        )
    bill.sync_status = "dry_run"
    bill.sync_detail = "Dry run is on. Live stock was not changed."
    _refresh_bill(session, bill)
    bill.sync_status = "dry_run"
    bill.sync_detail = "Dry run is on. Live stock was not changed."
    return bill.sync_detail


def sync_bill(factory, session: Session, bill: PurchaseBill, client: HyperzodStock, settings: Settings, actor: str, kind: str = "purchase") -> str:
    owner = uuid4().hex
    lines = [line for line in _lines(session, bill) if line.stock_item and line.product_id]
    keys = [f"bill:{bill.id}"]
    for line in lines:
        if line.product_id.startswith("pending:"):
            keys.append(f"sku:{line.sku or line.product_id}")
        else:
            keys.append(f"product:{line.product_id}")
    if not acquire(factory, keys, owner):
        queue_job(session, bill.id, kind, 15, "Waiting for another stock post to finish.")
        bill.sync_status = "queued"
        bill.sync_detail = "Another post is updating this stock. This bill is queued."
        audit(session, actor, "stock.queue", "bill", bill.id, None, {"kind": kind}, bill.sync_detail)
        return bill.sync_detail
    try:
        from app.inventory import products as product_api

        product_api.publish_pending_lines(session, bill, client, settings, actor)
        session.commit()
        message = apply_stock(session, bill, client, settings, actor, kind)
        session.commit()
        return message
    finally:
        release(factory, keys, owner)


def blocking_purchase_status(session: Session, bill: PurchaseBill) -> str:
    rows = list(
        session.scalars(
            select(StockMovement).where(StockMovement.bill_id == bill.id, StockMovement.kind == "purchase")
        )
    )
    blocked = [row.status for row in rows if row.status in {"writing", "unverified", "mismatch", "queued"}]
    return blocked[0] if blocked else ""


def run_due(factory, client: HyperzodStock, settings: Settings, limit: int = 5) -> int:
    claimed = _claim(factory, limit)
    done = 0
    for job_id in claimed:
        session = factory()
        try:
            job = session.get(SyncJob, job_id)
            if job is None:
                continue
            bill = session.get(PurchaseBill, job.bill_id)
            if bill is None or bill.status == "draft":
                job.status = "done"
                job.updated_at = utcnow()
                session.commit()
                continue
            kind = job.action if job.action in {"purchase", "reversal"} else "purchase"
            if kind == "reversal" and bill.status == "voided":
                job.status = "done"
                session.commit()
                continue
            message = sync_bill(factory, session, bill, client, settings, "system", kind)
            job = session.get(SyncJob, job_id)
            if bill.sync_status == "queued":
                job.status = "queued"
                job.attempt += 1
                job.next_attempt_at = utcnow() + timedelta(seconds=15)
            elif bill.sync_status in {"failed", "partial", "unverified"}:
                job.attempt += 1
                job.last_error = (message or "")[:1000]
                if job.attempt >= MAX_ATTEMPTS:
                    job.status = "dead"
                else:
                    job.status = "queued"
                    job.next_attempt_at = utcnow() + timedelta(seconds=backoff_seconds(job.attempt))
            else:
                job.status = "done"
                job.last_error = ""
            job.updated_at = utcnow()
            session.commit()
            done += 1
        except Exception as exc:
            session.rollback()
            log.warning("stock retry failed: %s", exc)
            _fail_job(factory, job_id, str(exc))
        finally:
            session.close()
    return done


def _claim(factory, limit: int) -> list[int]:
    session = factory()
    try:
        now = utcnow()
        jobs = session.scalars(
            select(SyncJob).where(SyncJob.status == "queued", SyncJob.next_attempt_at <= now).order_by(SyncJob.id).limit(limit)
        ).all()
        claimed = []
        for job in jobs:
            result = session.execute(
                update(SyncJob)
                .where(SyncJob.id == job.id, SyncJob.status == "queued")
                .values(status="running", updated_at=now)
            )
            if result.rowcount == 1:
                claimed.append(job.id)
        session.commit()
        return claimed
    finally:
        session.close()


def _fail_job(factory, job_id: int, error: str) -> None:
    session = factory()
    try:
        job = session.get(SyncJob, job_id)
        if job is None:
            return
        job.attempt += 1
        job.last_error = error[:1000]
        job.updated_at = utcnow()
        if job.attempt >= MAX_ATTEMPTS:
            job.status = "dead"
        else:
            job.status = "queued"
            job.next_attempt_at = utcnow() + timedelta(seconds=backoff_seconds(job.attempt))
        session.commit()
    finally:
        session.close()


def _refresh_catalog_if_due(app) -> None:
    """Background read of the store catalog. Never calls the stock write API."""
    interval = int(getattr(app.state.settings, "catalog_refresh_seconds", 900) or 0)
    if interval <= 0 or not app.state.stock.configured():
        return
    now = time.monotonic()
    last = float(getattr(app.state, "_catalog_refresh_at", 0) or 0)
    if last and now - last < interval:
        return
    app.state._catalog_refresh_at = now
    from app.inventory.products import refresh_catalog, refresh_categories

    session = app.state.session_factory()
    try:
        try:
            refresh_categories(session, app.state.stock)
        except Exception:
            log.exception("category refresh")
        count = refresh_catalog(session, app.state.stock, app.state.settings.low_stock_default)
        session.commit()
        log.info("cached %s products from the store", count)
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def start_retry_worker(app) -> None:
    if app.state.settings.env == "test":
        return
    if getattr(app.state, "_retry_started", False):
        return
    app.state._retry_started = True
    stop = threading.Event()

    def loop() -> None:
        while not stop.wait(20):
            try:
                run_due(app.state.session_factory, app.state.stock, app.state.settings, limit=5)
            except Exception:
                log.exception("stock retry queue")
            try:
                _refresh_catalog_if_due(app)
            except Exception:
                log.exception("catalog refresh")

    threading.Thread(target=loop, name="stock-retry", daemon=True).start()
