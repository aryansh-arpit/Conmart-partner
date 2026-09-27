"""Week boundaries in India time. Payout is the Monday after each Mon–Sun week."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def to_ist(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST)


def today_ist() -> date:
    return datetime.now(IST).date()


def ist_date(dt: datetime | None) -> date:
    if dt is None:
        return today_ist()
    return to_ist(dt).date()


def monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def week_range(d: date) -> tuple[date, date]:
    monday = monday_of(d)
    return monday, monday + timedelta(days=6)


def next_payout_monday(d: date) -> date:
    """Monday on which the week containing `d` is paid."""
    _monday, sunday = week_range(d)
    return sunday + timedelta(days=1)


def human_day(d: date) -> str:
    return f"{d.strftime('%A')}, {d.day} {d.strftime('%b')}"


def payout_phrase(d: date) -> str:
    return human_day(next_payout_monday(d))


def week_label(start: date, end: date) -> str:
    if start.year == end.year:
        return f"{start.day} {start.strftime('%b')} – {end.day} {end.strftime('%b %Y')}"
    return f"{start.day} {start.strftime('%b %Y')} – {end.day} {end.strftime('%b %Y')}"


def format_ist(dt: datetime | None) -> str:
    if dt is None:
        return "—"
    local = to_ist(dt)
    return f"{local.day} {local.strftime('%b %Y')}, {local.strftime('%I:%M %p').lstrip('0')}"


def parse_datetime(value) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return as_utc(value)
    if not isinstance(value, str):
        return None
    s = value.strip()
    if not s:
        return None
    iso = s.replace("Z", "+00:00")
    try:
        return as_utc(datetime.fromisoformat(iso))
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            continue
    return None
