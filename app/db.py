"""Engine setup for SQLite (default) and Postgres."""

from __future__ import annotations

from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

from app.models import Base


def normalize_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+psycopg" not in url.split("://", 1)[0]:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def _ensure_sqlite_dir(url: str) -> None:
    if not url.startswith("sqlite:///"):
        return
    path = url[len("sqlite:///") :]
    if path == ":memory:" or path.startswith("file:"):
        return
    # Relative SQLite URLs are sqlite:///relative. Absolute are sqlite:////abs.
    if path.startswith("/"):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    else:
        Path(path).parent.mkdir(parents=True, exist_ok=True)


def make_engine(url: str) -> Engine:
    url = normalize_url(url)
    _ensure_sqlite_dir(url)
    connect_args = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    engine = create_engine(url, connect_args=connect_args, future=True)
    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

    return engine


_PARTNER_SYNC_COLUMNS = (
    ("hyperzod_sync_status", "VARCHAR(20) DEFAULT 'manual'"),
    ("hyperzod_coupon_id", "VARCHAR(40)"),
    ("hyperzod_synced_code", "VARCHAR(32)"),
    ("hyperzod_sync_detail", "TEXT DEFAULT ''"),
    ("hyperzod_synced_at", "TIMESTAMP"),
)


def _ensure_partner_sync_columns(engine: Engine) -> None:
    """create_all does not add columns to a database that already exists."""
    inspector = inspect(engine)
    if "partners" not in inspector.get_table_names():
        return
    present = {column["name"] for column in inspector.get_columns("partners")}
    missing = [(name, ddl) for name, ddl in _PARTNER_SYNC_COLUMNS if name not in present]
    if not missing:
        return
    with engine.begin() as connection:
        for name, ddl in missing:
            connection.execute(text(f"ALTER TABLE partners ADD COLUMN {name} {ddl}"))


_BOOK_COLUMNS = {
    "suppliers": (
        ("opening_paise", "BIGINT DEFAULT 0"),
        ("credit_days", "INTEGER DEFAULT 0"),
    ),
    "purchase_bills": (
        ("credit_days", "INTEGER DEFAULT 0"),
        ("due_date", "DATE"),
        ("reverse_charge", "INTEGER DEFAULT 0"),
        ("po_id", "INTEGER"),
        ("grn_id", "INTEGER"),
        ("godown_id", "INTEGER"),
        ("stock_held_by", "VARCHAR(12) DEFAULT ''"),
        ("voucher_no", "VARCHAR(40) DEFAULT ''"),
    ),
    "stock_movements": (
        ("book_units", "INTEGER DEFAULT 0"),
        ("rate_paise", "BIGINT DEFAULT 0"),
        ("godown_id", "INTEGER"),
        ("sellable", "INTEGER DEFAULT 1"),
    ),
    "staff_users": (
        ("session_epoch", "INTEGER DEFAULT 0"),
        ("totp_secret", "VARCHAR(80) DEFAULT ''"),
    ),
    "catalog_products": (
        ("image_url", "VARCHAR(400) DEFAULT ''"),
        ("description_html", "TEXT DEFAULT ''"),
        ("content_json", "TEXT DEFAULT ''"),
        ("images_json", "TEXT DEFAULT ''"),
        ("store_visible", "INTEGER DEFAULT 1"),
    ),
}


def _ensure_book_columns(engine: Engine) -> None:
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    with engine.begin() as connection:
        for table, columns in _BOOK_COLUMNS.items():
            if table not in tables:
                continue
            present = {column["name"] for column in inspector.get_columns(table)}
            for name, ddl in columns:
                if name not in present:
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))


def init_db(engine: Engine) -> None:
    Base.metadata.create_all(engine)
    _ensure_partner_sync_columns(engine)
    _ensure_book_columns(engine)


def session_factory(engine: Engine):
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, future=True)
