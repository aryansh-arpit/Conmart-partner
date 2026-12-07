"""How-to pictorial on the product page. Admin only, and only when HOWTO_ENABLED is on."""

from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import csrf_ok, require_admin
from app.howto.errors import HowToError, redact
from app.howto.service import (
    attach_picture,
    begin_generate,
    draft_steps,
    png_path,
    providers_for,
    review_steps,
)
from app.inventory.sync import audit
from app.models import CatalogProduct
from app.routes.purchase import actor
from app.routes.webhook import get_session

log = logging.getLogger("conmart.howto")
router = APIRouter()


def _enabled(request: Request) -> None:
    if not request.app.state.settings.howto_enabled:
        raise HTTPException(status_code=404)
    require_admin(request)


def _product(session: Session, product_id: str) -> CatalogProduct | None:
    return session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))


def _back(product_id: str, message: str) -> RedirectResponse:
    from urllib.parse import quote

    return RedirectResponse(f"/purchase/catalog/{product_id}?tab=howto&msg={quote(message)}", status_code=303)


def _fail(request: Request, product_id: str, exc: Exception) -> RedirectResponse:
    message = redact(str(exc), request.app.state.settings)[:300] or "The how-to picture could not be updated."
    log.info("howto failed for %s: %s", product_id, message)
    return _back(product_id, message)


def _record(session: Session, request: Request, action: str, product_id: str, detail: str) -> None:
    audit(session, actor(request), action, "product", product_id, None, {"action": action}, detail[:500])


@router.post("/purchase/catalog/{product_id}/howto/draft")
async def howto_draft(request: Request, product_id: str, session: Session = Depends(get_session)):
    _enabled(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _back(product_id, "That page expired. Open it again.")
    product = _product(session, product_id)
    if product is None:
        return _back(product_id, "That product is not in the saved catalog.")
    try:
        spec = draft_steps(
            request.app.state.settings,
            product,
            str(form.get("source") or ""),
            str(form.get("explanation") or ""),
            providers_for(request.app),
            actor(request),
        )
    except Exception as exc:
        return _fail(request, product_id, exc)
    _record(session, request, "howto.draft", product.product_id, f"Drafted {len(spec['steps'])} steps.")
    return _back(product_id, "Steps are ready. Read them, edit anything wrong, then confirm.")


@router.post("/purchase/catalog/{product_id}/howto/review")
async def howto_review(request: Request, product_id: str, session: Session = Depends(get_session)):
    _enabled(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _back(product_id, "That page expired. Open it again.")
    product = _product(session, product_id)
    if product is None:
        return _back(product_id, "That product is not in the saved catalog.")
    posted = {key: str(value) for key, value in form.items()}
    try:
        review_steps(request.app.state.settings, product, posted, actor(request))
    except Exception as exc:
        return _fail(request, product_id, exc)
    _record(session, request, "howto.review", product.product_id, "Steps confirmed.")
    return _back(product_id, "Steps confirmed. Generate the picture when they look right.")


@router.post("/purchase/catalog/{product_id}/howto/generate")
async def howto_generate(request: Request, product_id: str, session: Session = Depends(get_session)):
    _enabled(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _back(product_id, "That page expired. Open it again.")
    product = _product(session, product_id)
    if product is None:
        return _back(product_id, "That product is not in the saved catalog.")
    settings = request.app.state.settings
    try:
        state = begin_generate(
            settings,
            product,
            providers_for(request.app),
            actor(request),
            session_factory=request.app.state.session_factory,
            inline=bool(settings.howto_inline),
        )
    except Exception as exc:
        return _fail(request, product_id, exc)
    if state == "done":
        _record(session, request, "howto.generate", product.product_id, "Picture drawn.")
        return _back(product_id, "The picture is ready. Check it, then attach it.")
    return _back(product_id, "Drawing the picture. This page refreshes until it is ready.")


@router.post("/purchase/catalog/{product_id}/howto/attach")
async def howto_attach(request: Request, product_id: str, session: Session = Depends(get_session)):
    _enabled(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _back(product_id, "That page expired. Open it again.")
    product = _product(session, product_id)
    if product is None:
        return _back(product_id, "That product is not in the saved catalog.")
    price = product.price_sell_paise
    cost = product.price_buy_paise
    stock_count = product.stock_count
    visible = product.store_visible
    cover = product.image_url
    try:
        result = attach_picture(request.app.state.settings, product, request.app.state.stock, actor(request))
    except Exception as exc:
        return _fail(request, product_id, exc)
    if result.sent and result.images is not None:
        product.images_json = json.dumps(result.images)
        product.price_sell_paise = price
        product.price_buy_paise = cost
        product.stock_count = stock_count
        product.store_visible = visible
        product.image_url = cover
    _record(session, request, "howto.attach" if result.sent else "howto.attach_skipped", product.product_id, result.message)
    return _back(product_id, result.message)


@router.get("/purchase/catalog/{product_id}/howto/image")
def howto_image(request: Request, product_id: str):
    _enabled(request)
    try:
        path = png_path(request.app.state.settings, product_id)
    except HowToError as exc:
        raise HTTPException(status_code=404) from exc
    return FileResponse(path, media_type="image/png")
