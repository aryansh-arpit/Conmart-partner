"""Seed Yusuf / YUSUF50. Phone and UPI are unknown."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Partner


def seed(session: Session) -> None:
    existing = session.scalar(select(Partner).where(Partner.code == "YUSUF50"))
    if existing:
        return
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
    session.flush()
