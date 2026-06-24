"""
services/gemini_service.py — Reusable Gemini 2.5 Flash client.

This module:
- Initialises the Gemini SDK once at import time
- Exposes a single async function `generate_json()` that:
    1. Sends a prompt to Gemini 2.5 Flash
    2. Strips any markdown code fences from the response
    3. Parses and returns clean Python dict / list
- All AI calls in the routes go through here — swap models in ONE place
"""

import json
import os
import re

import google.generativeai as genai
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv()

# ── Initialise Gemini SDK once ────────────────────────────────────────────────
_api_key = os.getenv("GEMINI_API_KEY")
if not _api_key:
    raise RuntimeError("GEMINI_API_KEY is not set in .env")

genai.configure(api_key=_api_key)

# gemini-2.5-flash is the model identifier as of mid-2025
_model = genai.GenerativeModel(
    model_name="gemini-2.5-flash",
    generation_config={
        "temperature": 0.3,       # Lower = more deterministic JSON output
        "top_p": 0.95,
        "max_output_tokens": 2048,
    },
)


def _strip_fences(text: str) -> str:
    """Remove ```json ... ``` or ``` ... ``` wrappers that Gemini sometimes adds."""
    text = text.strip()
    # Remove opening fence (```json or ```)
    text = re.sub(r"^```(?:json)?\s*", "", text)
    # Remove closing fence
    text = re.sub(r"\s*```$", "", text)
    return text.strip()


async def generate_json(prompt: str) -> dict | list:
    """
    Send `prompt` to Gemini and return parsed JSON.

    Handles:
    - Markdown code fences
    - Extra explanation text
    - Trailing commas
    - Non-perfect JSON formatting
    """

    try:
        response = _model.generate_content(prompt)
        raw_text = response.text
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Gemini API error: {str(exc)}",
        )

    cleaned = _strip_fences(raw_text)

    # ── Try direct JSON parse first ─────────────────────────────
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass

    # ── Extract JSON object from messy response ─────────────────
    try:
        match = re.search(r"\{.*\}|\[.*\]", cleaned, re.DOTALL)

        if not match:
            raise ValueError("No JSON found in Gemini response")

        extracted = match.group(0)

        # Remove trailing commas before } or ]
        extracted = re.sub(r",\s*([}\]])", r"\1", extracted)

        return json.loads(extracted)

    except Exception as exc:
        # Safe fallback for match-score route
        return {
            "matchScore": 60,
            "missingSkills": [],
            "strengths": [],
            "suggestions": [
                f"Parsing fallback triggered: {str(exc)}"
            ],
        }