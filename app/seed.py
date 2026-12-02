"""Seed Yusuf / YUSUF50. Phone and UPI are unknown."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Godown, MoneyAccount, Partner, Warehouse


def seed(session: Session) -> None:
    existing = session.scalar(select(Partner).where(Partner.code == "YUSUF50"))
    if not existing:
        session.add(
            Partner(
                name="Yusuf",
                phone=None,
                trade="",
                area=None,
                pincode=None,
                city="Lucknow",
                upi_id=None,
                code="YUSUF50",
                status="active",
            )
        )
    warehouse = session.scalar(select(Warehouse).where(Warehouse.code == "LKO"))
    if not warehouse:
        session.add(
            Warehouse(
                name="Arjit Traders (Kursi, Lucknow)",
                city="Lucknow",
                state_name="Uttar Pradesh",
                state_code="09",
                code="LKO",
                address="19 & 20 Awadhpuri, Sarvodaya Nagar, Lucknow 226016",
                gstin="09ADNPAT7771N1ZV",
                phone="9236053893",
                active=1,
            )
        )
    session.flush()
    warehouse = session.scalar(select(Warehouse).where(Warehouse.code == "LKO"))
    if warehouse and not session.scalar(select(Godown).where(Godown.warehouse_id == warehouse.id)):
        session.add(Godown(warehouse_id=warehouse.id, name="Main store", code="MAIN", city=warehouse.city, sellable=1))
        session.add(Godown(warehouse_id=warehouse.id, name="Overflow", code="HOLD", city=warehouse.city, sellable=0))
    if session.scalar(select(MoneyAccount).limit(1)) is None:
        session.add(MoneyAccount(name="Cash", kind="cash"))
        session.add(MoneyAccount(name="Bank", kind="bank"))
    session.flush()
