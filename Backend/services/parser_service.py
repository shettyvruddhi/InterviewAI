"""
services/parser_service.py — Robust resume file parser + deterministic ATS checks.

Why this file exists:
  The browser's FileReader.readAsText() silently garbles PDF and DOCX files
  because both are binary formats. You must parse them server-side.

This module handles:
  - PDF  → pypdf (pure-Python, no system dependencies)
  - DOCX → mammoth (converts .docx to clean plain text)
  - TXT  → decoded directly from bytes
  - Validation: file size limit, empty-file guard, extension + signature checks
  - resume_quality(): rule-based ATS-compatibility checks (no AI involved)
"""

import io
import logging
import re

import mammoth
from pypdf import PdfReader

from utils.errors import AppError

logger = logging.getLogger("interviewiq.parser")

MAX_FILE_SIZE_MB = 5
MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024
ALLOWED_EXTENSIONS = (".pdf", ".docx", ".txt")


async def extract_text_from_file(file) -> str:
    """
    Read an uploaded file and return its plain-text content.

    Accepts: .pdf, .docx, .txt
    Raises AppError on bad input or parse failure.
    """
    filename = (file.filename or "").lower()
    if not filename.endswith(ALLOWED_EXTENSIONS):
        raise AppError(415, "Unsupported file type. Please upload a PDF, DOCX, or TXT file.", "bad_file_type")

    # Read at most limit+1 bytes so an oversized upload is rejected without
    # buffering the whole thing.
    raw_bytes = await file.read(MAX_FILE_SIZE_BYTES + 1)

    if len(raw_bytes) == 0:
        raise AppError(400, "Uploaded file is empty.", "empty_file")
    if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
        raise AppError(413, f"File too large. Maximum allowed size is {MAX_FILE_SIZE_MB} MB.", "file_too_large")

    if filename.endswith(".pdf"):
        if not raw_bytes.startswith(b"%PDF"):
            raise AppError(415, "This file does not look like a valid PDF.", "bad_file_type")
        text = _parse_pdf(raw_bytes)
    elif filename.endswith(".docx"):
        if not raw_bytes.startswith(b"PK"):
            raise AppError(415, "This file does not look like a valid DOCX document.", "bad_file_type")
        text = _parse_docx(raw_bytes)
    else:
        text = _decode_txt(raw_bytes)

    if len(text) < 100:
        raise AppError(422, "Very little text could be read from this file. Please upload a text-based resume.", "too_little_text")
    return text


def _decode_txt(raw_bytes: bytes) -> str:
    """
    Decode a plain-text resume. Handles UTF-8 (with or without BOM) and UTF-16
    (Windows Notepad's "Unicode" encoding), falling back to Windows-1252.
    A binary file renamed to .txt is rejected instead of being sent to the AI
    as garbage.
    """
    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = raw_bytes.decode("utf-16", errors="replace")
    else:
        try:
            text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw_bytes.decode("cp1252", errors="replace")

    sample = text[:5000]
    bad = sum(1 for ch in sample if ch == "�" or (ord(ch) < 32 and ch not in "\n\r\t\f"))
    if sample and bad / len(sample) > 0.05:
        raise AppError(422, "This file does not look like a readable text document. It may be corrupted or not a text file.", "txt_unreadable")
    return text.strip()


def _parse_pdf(raw_bytes: bytes) -> str:
    """Extract text from PDF bytes using pypdf."""
    try:
        reader = PdfReader(io.BytesIO(raw_bytes))
        if reader.is_encrypted:
            # Many PDFs are "encrypted" with an empty user password (print/copy
            # restrictions only) and open fine; real password protection fails here.
            if not reader.decrypt(""):
                raise AppError(422, "This PDF is password-protected. Please upload an unprotected copy.", "pdf_encrypted")
        result = "\n".join(t for t in (page.extract_text() for page in reader.pages) if t).strip()
    except AppError:
        raise
    except Exception as exc:
        logger.warning("PDF parsing failed: %s", exc)
        raise AppError(422, "The PDF could not be read. It may be corrupted or password-protected.", "pdf_parse_failed") from None

    if not result:
        raise AppError(422, "PDF parsed but no text was found. It may be a scanned image PDF.", "pdf_no_text")
    return result


def _parse_docx(raw_bytes: bytes) -> str:
    """Extract plain text from DOCX bytes using mammoth."""
    try:
        text = mammoth.extract_raw_text(io.BytesIO(raw_bytes)).value.strip()
    except Exception as exc:
        logger.warning("DOCX parsing failed: %s", exc)
        raise AppError(422, "The DOCX file could not be read. It may be corrupted.", "docx_parse_failed") from None

    if not text:
        raise AppError(422, "DOCX parsed but no text was found. The document may be empty.", "docx_no_text")
    return text


# ── Deterministic ATS / resume-quality checks ─────────────────────────────────

_SECTION_PATTERNS = {
    "experience": r"\b(experience|employment|work history|internships?)\b",
    "education": r"\b(education|academics?|qualifications?)\b",
    "skills": r"\b(skills|technical skills|technologies|tech stack)\b",
    "projects": r"\b(projects?|portfolio)\b",
}
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
_PHONE_RE = re.compile(r"(\+?\d[\d\s().-]{8,}\d)")


def _has_phone(text: str) -> bool:
    # A phone number has 10-15 digits. Without this check a date range such as
    # "2019 - 2023" (8 digits) matched the pattern and passed the contact check.
    return any(10 <= sum(c.isdigit() for c in m) <= 15 for m in _PHONE_RE.findall(text))
_LINK_RE = re.compile(r"(linkedin\.com|github\.com|https?://)", re.IGNORECASE)
_METRIC_RE = re.compile(r"(\d+\s?%|\d+x\b|\$\s?\d|\b\d{2,}[+]?\s?(users|customers|requests|ms|hours|days|records|devices|clients))", re.IGNORECASE)
_BULLET_RE = re.compile(r"^\s*([•●▪◦\-*–]|\d+\.)\s+")


def resume_quality(text: str) -> dict:
    """
    Rule-based resume checks commonly used by ATS screeners.
    Returns {"score": 0-100, "checks": [{"id", "label", "passed", "tip"}]}.
    Only booleans are returned — no contact details leave this function.
    """
    lower = text.lower()
    words = len(text.split())
    lines = [l for l in text.splitlines() if l.strip()]
    bullet_lines = [l for l in lines if _BULLET_RE.match(l)]
    metric_hits = len(_METRIC_RE.findall(text))

    checks = [
        ("contact", "Contact details (email & phone)",
         bool(_EMAIL_RE.search(text)) and _has_phone(text),
         "Add a professional email and phone number at the top."),
        ("links", "Professional links (LinkedIn / GitHub / portfolio)",
         bool(_LINK_RE.search(text)),
         "Add LinkedIn and GitHub/portfolio links."),
    ]
    for key, pattern in _SECTION_PATTERNS.items():
        checks.append((
            f"section_{key}", f"'{key.title()}' section detected",
            re.search(pattern, lower) is not None,
            f"Add a clearly titled '{key.title()}' section so ATS parsers can find it.",
        ))
    checks += [
        ("length", "Length between 300 and 1,200 words",
         300 <= words <= 1200,
         "Aim for 1–2 pages: expand thin sections or trim older, less relevant detail."),
        ("metrics", "Quantified achievements (3+ numbers / % / scale)",
         metric_hits >= 3,
         "Quantify impact: users served, latency reduced, % improvement, time saved."),
        ("bullets", "Bullet-point formatting",
         len(bullet_lines) >= 5,
         "Use concise bullet points for responsibilities and achievements."),
    ]

    passed = sum(1 for c in checks if c[2])
    return {
        "score": round(100 * passed / len(checks)),
        "wordCount": words,
        "checks": [{"id": c[0], "label": c[1], "passed": c[2], "tip": c[3]} for c in checks],
    }
