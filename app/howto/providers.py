"""Server-side clients for search, step writing, and line art.

Keys stay in memory for the request. They are not written to logs or URLs.
Search is Tavily-compatible (POST {base}/search).
Steps and pictures are OpenAI-compatible chat and image calls.
"""

from __future__ import annotations

import base64
import io
import json
import re

import httpx
from PIL import Image, UnidentifiedImageError

from app.howto.errors import HowToError, redact
from app.howto.prompts import SYSTEM_PROMPT, writer_message

class HttpProviders:
    def __init__(self, settings, transport: httpx.BaseTransport | None = None):
        self.settings = settings
        self.transport = transport

    def problem(self, kind: str) -> str:
        if kind == "llm":
            if not self.settings.howto_llm_api_key:
                return "Writing steps needs HOWTO_LLM_API_KEY on the server."
            if not self.settings.howto_llm_model:
                return "Writing steps needs HOWTO_LLM_MODEL on the server."
            if not self.settings.howto_llm_base_url:
                return "Writing steps needs HOWTO_LLM_BASE_URL on the server."
        elif kind == "image":
            if not self.settings.howto_image_api_key:
                return "Pictures need HOWTO_IMAGE_API_KEY on the server."
            if not self.settings.howto_image_model:
                return "Pictures need HOWTO_IMAGE_MODEL on the server."
            if not self.settings.howto_image_base_url:
                return "Pictures need HOWTO_IMAGE_BASE_URL on the server."
        elif kind == "search":
            if not self.settings.howto_search_api_key:
                return "Web search needs HOWTO_SEARCH_API_KEY on the server."
            if not self.settings.howto_search_base_url:
                return "Web search needs HOWTO_SEARCH_BASE_URL on the server."
        return ""

    def search(self, query: str) -> list[dict]:
        issue = self.problem("search")
        if issue:
            raise HowToError(issue)
        body = {
            "api_key": self.settings.howto_search_api_key,
            "query": query,
            "search_depth": "basic",
            "max_results": 5,
            "include_raw_content": True,
        }
        payload = self._post_json(
            self.settings.howto_search_base_url,
            "/search",
            body,
            headers={"Accept": "application/json"},
            timeout=30,
            what="Web search",
        )
        results = payload.get("results") if isinstance(payload, dict) else None
        if not isinstance(results, list):
            return []
        rows = []
        for item in results:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "").strip()
            if not url.startswith(("https://", "http://")):
                continue
            content = item.get("raw_content") if isinstance(item.get("raw_content"), str) else ""
            if not content:
                content = str(item.get("content") or "")
            rows.append(
                {
                    "url": url,
                    "title": " ".join(str(item.get("title") or "").split())[:180],
                    "content": " ".join(content.split())[:3500],
                }
            )
        return rows

    def write_steps(self, brief: dict) -> dict:
        issue = self.problem("llm")
        if issue:
            raise HowToError(issue)
        body = {
            "model": self.settings.howto_llm_model,
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": writer_message(brief)},
            ],
        }
        payload = self._post_json(
            self.settings.howto_llm_base_url,
            "/chat/completions",
            body,
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {self.settings.howto_llm_api_key}",
            },
            timeout=60,
            what="The step writer",
        )
        return _message_json(payload)

    def draw(self, prompt: str) -> bytes:
        issue = self.problem("image")
        if issue:
            raise HowToError(issue)
        body = {
            "model": self.settings.howto_image_model,
            "prompt": prompt,
            "n": 1,
            "size": "1024x1024",
        }
        if (self.settings.howto_image_quality or "").strip():
            body["quality"] = self.settings.howto_image_quality.strip()
        payload = self._post_json(
            self.settings.howto_image_base_url,
            "/images/generations",
            body,
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {self.settings.howto_image_api_key}",
            },
            timeout=90,
            what="The picture service",
        )
        return self._image_bytes(payload)

    def _post_json(self, base: str, path: str, body: dict, headers: dict, timeout: float, what: str) -> dict:
        try:
            with httpx.Client(base_url=base, headers=headers, transport=self.transport, timeout=timeout) as client:
                response = client.post(path, json=body)
        except httpx.TimeoutException as exc:
            raise HowToError(f"{what} did not answer in time.") from exc
        except httpx.HTTPError as exc:
            raise HowToError(self._safe(f"{what} could not be reached.", exc)) from exc
        if len(response.content) > 8_000_000:
            raise HowToError(f"{what} returned too much data.")
        if response.status_code >= 300:
            raise HowToError(self._status_message(response, what))
        try:
            payload = response.json()
        except ValueError as exc:
            raise HowToError(f"{what} did not return JSON.") from exc
        if not isinstance(payload, dict):
            raise HowToError(f"{what} did not return JSON.")
        return payload

    def _image_bytes(self, payload: dict) -> bytes:
        data = payload.get("data")
        item = data[0] if isinstance(data, list) and data and isinstance(data[0], dict) else {}
        encoded = item.get("b64_json")
        if encoded:
            try:
                raw = base64.b64decode(encoded)
            except (ValueError, TypeError) as exc:
                raise HowToError("The picture service returned an unreadable image.") from exc
            _ensure_image(raw)
            return raw
        url = str(item.get("url") or "")
        if not url.startswith(("https://", "http://")):
            raise HowToError("The picture service did not return an image.")
        try:
            with httpx.Client(transport=self.transport, timeout=30, follow_redirects=True) as client:
                response = client.get(url)
        except httpx.HTTPError as exc:
            raise HowToError(self._safe("The picture could not be downloaded.", exc)) from exc
        if response.status_code >= 300 or len(response.content) > 8_000_000:
            raise HowToError("The picture could not be downloaded.")
        _ensure_image(response.content)
        return response.content

    def _status_message(self, response: httpx.Response, what: str) -> str:
        detail = ""
        try:
            payload = response.json()
        except ValueError:
            payload = None
        if isinstance(payload, dict):
            error = payload.get("error")
            if isinstance(error, dict):
                detail = str(error.get("message") or "")
            elif error:
                detail = str(error)
            elif payload.get("message"):
                detail = str(payload.get("message"))
        detail = redact(detail, self.settings)[:180]
        text = f"{what} failed ({response.status_code})."
        return f"{text} {detail}".strip()

    def _safe(self, prefix: str, exc: Exception) -> str:
        detail = redact(str(exc), self.settings)[:180]
        if detail and detail not in prefix:
            return f"{prefix} {detail}".strip()
        return prefix


def _message_json(payload: dict) -> dict:
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        raise HowToError("The step writer did not return steps.")
    message = choices[0].get("message") if isinstance(choices[0].get("message"), dict) else {}
    content = message.get("content")
    if isinstance(content, list):
        texts = []
        for part in content:
            if isinstance(part, dict) and part.get("text"):
                texts.append(str(part.get("text")))
            elif isinstance(part, str):
                texts.append(part)
        content = "\n".join(texts)
    if not isinstance(content, str) or not content.strip():
        raise HowToError("The step writer did not return steps.")
    return _parse_model_json(content)


def _parse_model_json(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?", "", cleaned).strip()
        cleaned = re.sub(r"```$", "", cleaned).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        raise HowToError("The draft was not usable. Try again.")
    try:
        payload = json.loads(cleaned[start : end + 1])
    except json.JSONDecodeError as exc:
        raise HowToError("The draft was not usable. Try again.") from exc
    if not isinstance(payload, dict):
        raise HowToError("The draft was not usable. Try again.")
    return payload


def _ensure_image(raw: bytes) -> None:
    if not raw:
        raise HowToError("The picture service did not return an image.")
    try:
        with Image.open(io_bytes(raw)) as image:
            image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise HowToError("The picture service did not return an image.") from exc


def io_bytes(raw: bytes):
    return io.BytesIO(raw)
