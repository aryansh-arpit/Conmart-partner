#!/usr/bin/env python3
"""Post a fake Hyperzod lifecycle for YUSUF50 and print the commission result.

Start the app first:

    uvicorn app.main:app --host 0.0.0.0 --port 43123

Then:

    python scripts/simulate_order.py
    python scripts/simulate_order.py --cancel
    python scripts/simulate_order.py --order-id 9008
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.samples import order_event, yusuf_lifecycle  # noqa: E402


def _load_dotenv() -> None:
    path = ROOT / ".env"
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def post(base: str, secret: str, payload: dict) -> dict:
    url = base.rstrip("/") + "/webhooks/hyperzod"
    if secret:
        url += "?secret=" + urllib.request.quote(secret)
    data = json.dumps(payload).encode()
    request = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode()
        print(f"HTTP {exc.code} for {payload.get('event')}: {detail}")
        if exc.code == 401:
            print("The server rejected the secret. Pass --secret or set WEBHOOK_SECRET to the same value as the app.")
        sys.exit(1)
    except urllib.error.URLError as exc:
        print(f"Could not reach {base}: {exc.reason}")
        print("Start the app with: uvicorn app.main:app --host 0.0.0.0 --port 43123")
        sys.exit(1)


def main() -> None:
    _load_dotenv()
    parser = argparse.ArgumentParser(description="Simulate a Conmart order for Kaarigar Partner (YUSUF50)")
    parser.add_argument("--base-url", default=os.environ.get("APP_BASE_URL", "http://127.0.0.1:43123"))
    parser.add_argument("--secret", default=os.environ.get("WEBHOOK_SECRET", ""))
    parser.add_argument("--order-id", default="9001")
    parser.add_argument("--cancel", action="store_true", help="Cancel the order after delivery and reverse commission")
    args = parser.parse_args()

    print(f"Posting order {args.order_id} to {args.base_url}")
    print("Goods ₹10,000, discount ₹150, delivery ₹90. Commission should be ₹98.50, not 1% of the grand total.")
    credited = None
    for payload in yusuf_lifecycle(args.order_id):
        result = post(args.base_url, args.secret, payload)
        print(f"  {payload['event']}: {result.get('result')}  commission={result.get('commission')}  balance={result.get('balance')}")
        if result.get("result") == "credited":
            credited = result
    retry = post(args.base_url, args.secret, order_event("order.completed", 6, order_id=args.order_id))
    print(f"  order.completed retry: {retry.get('result')} (a repeat must not credit twice)")
    if args.cancel:
        cancelled = post(args.base_url, args.secret, order_event("order.cancelled", 7, order_id=args.order_id))
        print(f"  order.cancelled: {cancelled.get('result')} balance={cancelled.get('balance')}")
        if cancelled.get("message"):
            print("\nReversal message:\n" + cancelled["message"])
    if credited and credited.get("message"):
        print("\nDry-run WhatsApp:\n" + credited["message"])
    elif retry.get("result") == "already_credited":
        print("\nThis order id was already credited. Use --order-id to simulate a new one.")
    else:
        print("\nThe completed event did not credit. Open the webhook log and check the coupon field.")
        sys.exit(1)


if __name__ == "__main__":
    main()
