"""
services/gemini_service.py — Reusable Gemini client.

This module:
- Configures the Gemini SDK once (API key from the environment, never logged)
- Exposes `generate_json()` which:
    1. Sends a prompt to Gemini in JSON mode (response_mime_type=application/json)
    2. Extracts the first complete JSON value from the reply, tolerating
       markdown fences, leading/trailing prose and trailing commas
    3. Raises a controlled AppError when the reply is unusable — it never
       substitutes made-up values
- Translates SDK failures (quota, bad key, safety block, timeouts) into
  user-friendly errors with appropriate HTTP status codes
- Caches results of deterministic calls (same prompt → same answer) in memory
  so unchanged resume/JD inputs don't spend quota twice
"""

import asyncio
import copy
import hashlib
import json
import logging
import os
import re
from collections import OrderedDict
from typing import Any, Callable

import google.generativeai as genai
from dotenv import load_dotenv

from utils.errors import AppError

load_dotenv()

logger = logging.getLogger("interviewiq.gemini")

# Strip whitespace: a key pasted into a hosting dashboard often carries a trailing
# newline, which makes every request fail with an "InvalidHeader" error.
_api_key = (os.getenv("GEMINI_API_KEY") or "").strip() or None
_model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

if _api_key:
    # REST (plain HTTPS) instead of the default gRPC transport: the SDK's async
    # gRPC calls hung indefinitely on Render (Linux), ignoring the timeout.
    genai.configure(api_key=_api_key, transport="rest")
else:
    logger.warning("GEMINI_API_KEY is not set — AI endpoints will return 503.")

# gemini-2.5 models spend part of max_output_tokens on internal "thinking".
# A small limit truncates the JSON mid-object, which is what produced the
# old "Extra data" / malformed JSON failures. Keep this generous.
_DEFAULT_MAX_TOKENS = 8192
_REQUEST_TIMEOUT_S = float(os.getenv("GEMINI_TIMEOUT_SECONDS", "90"))

_model = genai.GenerativeModel(model_name=_model_name) if _api_key else None

QUOTA_MESSAGE = (
    "AI analysis is temporarily unavailable because the Gemini API quota has been "
    "reached. Please try again after the quota resets."
)

# ── Small in-process cache for deterministic calls ────────────────────────────
_CACHE_MAX = 128
_cache: "OrderedDict[str, dict | list]" = OrderedDict()


def _cache_key(prompt: str, temperature: float) -> str:
    return hashlib.sha256(f"{_model_name}|{temperature}|{prompt}".encode()).hexdigest()


# ── JSON extraction ───────────────────────────────────────────────────────────

_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL | re.IGNORECASE)
_TRAILING_COMMA_RE = re.compile(r",\s*([}\]])")


def extract_json(text: str) -> dict | list:
    """
    Return the outermost JSON object/array in `text`.

    Uses JSONDecoder.raw_decode so anything after the JSON value (the cause of
    "Extra data: line X column Y") is ignored instead of breaking the parse.

    Only the FIRST opening bracket of each candidate is tried. If the outer value
    is malformed we fail rather than scanning forward: scanning would land on a
    nested fragment (e.g. `"preferredSkills": []`) and return a valid-looking but
    truncated result. Raises ValueError if the outer value can't be recovered.
    """
    if not text or not text.strip():
        raise ValueError("empty response")

    candidates = [m.group(1) for m in _FENCE_RE.finditer(text)] + [text]
    decoder = json.JSONDecoder()

    for candidate in candidates:
        for variant in (candidate, _TRAILING_COMMA_RE.sub(r"\1", candidate)):
            start = _first_json_start(variant)
            if start == -1:
                continue
            try:
                value, _ = decoder.raw_decode(variant, start)
            except json.JSONDecodeError:
                continue
            if isinstance(value, (dict, list)):
                return value

    raise ValueError("no valid JSON value found")


def _first_json_start(text: str) -> int:
    positions = [p for p in (text.find("{"), text.find("[")) if p != -1]
    return min(positions) if positions else -1


def expect_object(value: dict | list, *required_keys: str) -> dict:
    """
    Coerce a parsed Gemini value into the expected top-level object.

    Gemini occasionally wraps the object in a one-element array. Anything else
    that doesn't contain the required keys is rejected — never silently emptied.
    """
    if isinstance(value, list) and len(value) == 1 and isinstance(value[0], dict):
        value = value[0]
    if not isinstance(value, dict):
        raise AppError(502, "The AI returned an unexpected response format. Please try again.", "ai_bad_format")
    missing = [k for k in required_keys if k not in value]
    if missing:
        logger.warning("Gemini response missing keys: %s", missing)
        raise AppError(502, "The AI response was incomplete. Please try again.", "ai_incomplete")
    return value


# ── Error translation ─────────────────────────────────────────────────────────

def _redact(text: str) -> str:
    """Never let the API key reach the logs (some SDK errors echo header values)."""
    return text.replace(_api_key, "[REDACTED]") if _api_key else text


def _translate_sdk_error(exc: Exception) -> AppError:
    name = type(exc).__name__
    text = str(exc).lower()

    if name in ("ResourceExhausted", "TooManyRequests") or "429" in text or "quota" in text:
        return AppError(429, QUOTA_MESSAGE, "ai_quota")
    if "api key" in text or "api_key" in text or name in ("PermissionDenied", "Unauthenticated"):
        return AppError(503, "The AI service is not configured correctly (invalid or missing API key).", "ai_config")
    if name in ("DeadlineExceeded",) or "timeout" in text or "deadline" in text:
        return AppError(504, "The AI service took too long to respond. Please try again.", "ai_timeout")
    if name in ("ServiceUnavailable", "InternalServerError") or "503" in text or "overloaded" in text:
        return AppError(503, "The AI service is temporarily overloaded. Please try again in a moment.", "ai_unavailable")
    return AppError(502, "The AI service returned an error. Please try again.", "ai_error")


# ── Public API ────────────────────────────────────────────────────────────────

async def generate_json(
    prompt: str,
    *,
    temperature: float = 0.3,
    max_output_tokens: int = _DEFAULT_MAX_TOKENS,
    cache: bool = False,
    required_keys: tuple[str, ...] = (),
    validate: Callable[[Any], Any] | None = None,
) -> Any:
    """
    Send `prompt` to Gemini in JSON mode and return the parsed JSON value.

    cache=True reuses a previous result for an identical prompt (use only for
    deterministic tasks such as resume parsing, JD analysis and match scoring).
    required_keys validates the top-level object (see expect_object) and
    `validate(value)` lets the caller normalise / reject the reply. Both run
    BEFORE the reply is cached, so an incomplete or invalid reply is retried
    and never cached (a cached bad reply would make every retry fail the same way).
    The return value is validate's result when given, else the parsed JSON.

    Gemini's JSON mode occasionally emits malformed or incomplete JSON. Such a
    reply is re-requested once; if the retry is also unusable, a controlled
    AppError is raised — a partial result is never returned.
    """
    if _model is None:
        raise AppError(503, "The AI service is not configured (GEMINI_API_KEY is missing on the server).", "ai_config")

    key = _cache_key(prompt, temperature) if cache else None
    if key and key in _cache:
        _cache.move_to_end(key)
        cached = copy.deepcopy(_cache[key])
        return validate(cached) if validate else cached

    for attempt in (1, 2):
        try:
            raw = await _generate_once(prompt, temperature, max_output_tokens)
            if required_keys:
                raw = expect_object(raw, *required_keys)
            result = validate(copy.deepcopy(raw)) if validate else raw
            break
        except AppError as exc:
            if attempt == 2 or exc.code not in _RETRYABLE:
                raise
            logger.warning("Retrying Gemini call after %s", exc.code)

    if key:
        _cache[key] = copy.deepcopy(raw)
        if len(_cache) > _CACHE_MAX:
            _cache.popitem(last=False)
    return result


# Malformed/incomplete output is usually a one-off glitch, so it's worth one retry.
# Quota, config and safety errors are not retried.
_RETRYABLE = {"ai_bad_json", "ai_bad_format", "ai_incomplete", "ai_truncated", "ai_empty", "ai_invalid_field"}


async def _generate_once(prompt: str, temperature: float, max_output_tokens: int) -> dict | list:
    try:
        # The REST transport is synchronous, so run it in a worker thread to keep
        # the event loop free for other requests.
        response = await asyncio.to_thread(
            _model.generate_content,
            prompt,
            generation_config={
                "temperature": temperature,
                "top_p": 0.95,
                "max_output_tokens": max_output_tokens,
                "response_mime_type": "application/json",
            },
            # Without a timeout a stalled call holds the request open indefinitely
            # (the browser gives up after 120 s, but the server keeps waiting).
            request_options={"timeout": _REQUEST_TIMEOUT_S},
        )
    except Exception as exc:  # SDK raises google.api_core exceptions
        logger.error("Gemini call failed: %s: %s", type(exc).__name__, _redact(str(exc))[:300])
        raise _translate_sdk_error(exc) from None

    raw_text = _response_text(response)

    try:
        return extract_json(raw_text)
    except ValueError:
        logger.error("Unparseable Gemini output (first 300 chars): %r", raw_text[:300])
        raise AppError(502, "The AI returned a response that could not be read. Please try again.", "ai_bad_json") from None


def _response_text(response) -> str:
    """Read response.text, mapping blocked/truncated replies to clear errors."""
    candidates = getattr(response, "candidates", None) or []
    if not candidates:
        raise AppError(422, "The AI declined to process this content. Please review the input and try again.", "ai_blocked")

    finish = getattr(candidates[0], "finish_reason", None)
    finish_name = getattr(finish, "name", str(finish))

    try:
        text = response.text
    except Exception:
        text = ""

    if finish_name == "MAX_TOKENS" and not text.strip().endswith(("}", "]")):
        raise AppError(502, "The AI response was cut off before it finished. Please try again.", "ai_truncated")
    if finish_name == "SAFETY":
        raise AppError(422, "The AI declined to process this content for safety reasons.", "ai_blocked")
    if not text:
        raise AppError(502, "The AI returned an empty response. Please try again.", "ai_empty")
    return text
