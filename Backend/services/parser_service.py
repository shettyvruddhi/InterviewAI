"""
services/parser_service.py — Robust resume file parser.

Why this file exists:
  The browser's FileReader.readAsText() silently garbles PDF and DOCX files
  because both are binary formats. You must parse them server-side.

This module handles:
  - PDF  → pypdf (pure-Python, no system dependencies)
  - DOCX → mammoth (converts .docx to clean plain text)
  - TXT  → decoded directly from bytes
  - Validation: file size limit, empty-file guard, unknown format error
"""

import io

import mammoth
from fastapi import HTTPException, UploadFile
from pypdf import PdfReader

MAX_FILE_SIZE_MB = 5
MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024


async def extract_text_from_file(file: UploadFile) -> str:
    """
    Read an uploaded file and return its plain-text content.

    Accepts: .pdf, .docx, .txt
    Raises HTTPException on bad input or parse failure.
    """
    # ── Read raw bytes ────────────────────────────────────────────────────────
    raw_bytes = await file.read()

    if len(raw_bytes) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File too large. Maximum allowed size is {MAX_FILE_SIZE_MB} MB.",
        )

    filename = (file.filename or "").lower()

    # ── PDF ───────────────────────────────────────────────────────────────────
    if filename.endswith(".pdf"):
        return _parse_pdf(raw_bytes)

    # ── DOCX ──────────────────────────────────────────────────────────────────
    if filename.endswith(".docx"):
        return _parse_docx(raw_bytes)

    # ── Plain text ────────────────────────────────────────────────────────────
    if filename.endswith(".txt"):
        try:
            return raw_bytes.decode("utf-8", errors="replace")
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Could not decode text file: {exc}")

    raise HTTPException(
        status_code=415,
        detail="Unsupported file type. Please upload a PDF, DOCX, or TXT file.",
    )


def _parse_pdf(raw_bytes: bytes) -> str:
    """Extract text from PDF bytes using pypdf."""
    try:
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages_text = []
        for page in reader.pages:
            text = page.extract_text()
            if text:
                pages_text.append(text)

        result = "\n".join(pages_text).strip()
        if not result:
            raise HTTPException(
                status_code=422,
                detail="PDF parsed but no text was found. It may be a scanned image PDF.",
            )
        return result

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"PDF parsing failed: {str(exc)}")


def _parse_docx(raw_bytes: bytes) -> str:
    """Extract plain text from DOCX bytes using mammoth."""
    try:
        result = mammoth.extract_raw_text(io.BytesIO(raw_bytes))
        text = result.value.strip()

        if not text:
            raise HTTPException(
                status_code=422,
                detail="DOCX parsed but no text was found. The document may be empty.",
            )
        return text

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"DOCX parsing failed: {str(exc)}")
