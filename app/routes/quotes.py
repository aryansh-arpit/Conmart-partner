"""Quote leads for the owner and accounts. Files stay behind the login."""

from pathlib import Path

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import require_accounts
from app.inventory.billing import upload_root
from app.models import QuoteRequest
from app.routes.purchase import render
from app.routes.webhook import get_session

router = APIRouter()


@router.get("/quotes")
def quote_list(request: Request, session: Session = Depends(get_session)):
    require_accounts(request)
    rows = session.scalars(select(QuoteRequest).order_by(QuoteRequest.id.desc())).all()
    return render(request, "quotes.html", quotes=rows)


@router.get("/quotes/{quote_id}/file")
def quote_file(request: Request, quote_id: int, session: Session = Depends(get_session)):
    require_accounts(request)
    row = session.get(QuoteRequest, quote_id)
    if row is None or not row.stored_name:
        return render(request, "quotes.html", quotes=[], status_code=404)
    folder = (upload_root(request.app.state.settings) / "quotes").resolve()
    path = (folder / Path(row.stored_name).name).resolve()
    if path.parent != folder or not path.is_file():
        return render(request, "quotes.html", quotes=[], status_code=404)
    return FileResponse(path, filename=row.original_name or path.name)
