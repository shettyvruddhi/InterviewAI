"""
Test setup: ChromaDB runs in a throw-away directory and Gemini is replaced by a
scripted fake, so the real routing, parsing, validation, scoring and storage
code runs without network access or an API key.
"""

import atexit
import io
import json
import os
import shutil
import sys
import tempfile
import zipfile
from types import SimpleNamespace

import pytest

_TMP = tempfile.mkdtemp(prefix="iq-test-chroma-")
atexit.register(shutil.rmtree, _TMP, ignore_errors=True)
os.environ["CHROMA_PERSIST_DIR"] = _TMP
os.environ.pop("GEMINI_API_KEY", None)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402
from services import gemini_service  # noqa: E402


class FakeModel:
    """Returns queued replies (str or dict/list) in order; records every prompt."""

    def __init__(self):
        self.replies: list = []
        self.prompts: list[str] = []

    def queue(self, *replies):
        self.replies.extend(replies)

    async def generate_content_async(self, prompt, generation_config=None, request_options=None):
        self.prompts.append(prompt)
        if not self.replies:
            raise AssertionError("FakeModel: no reply queued for prompt:\n" + prompt[:300])
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        text = reply if isinstance(reply, str) else json.dumps(reply)
        candidate = SimpleNamespace(finish_reason=SimpleNamespace(name="STOP"))
        return SimpleNamespace(candidates=[candidate], text=text)


@pytest.fixture
def fake_ai(monkeypatch):
    model = FakeModel()
    monkeypatch.setattr(gemini_service, "_model", model)
    gemini_service._cache.clear()
    yield model
    assert not model.replies, f"unused fake replies: {model.replies}"


@pytest.fixture
def client():
    return TestClient(main.app)


RESUME_TEXT = """Jane Doe
jane.doe@example.com | +1 415 555 0134 | linkedin.com/in/janedoe | github.com/janedoe

Experience
- Frontend Developer at Acme Corp (2021 - 2024): built React and TypeScript dashboards used by 5000 users
- Reduced page load time by 40% by code splitting and caching REST API calls
- Mentored 3 junior developers and introduced Jest unit testing

Projects
- ShopLite - React, Node.js, MongoDB - e-commerce store with 200 daily orders
- ChatNow - JavaScript, WebSockets - real-time chat app

Skills
JavaScript, React, TypeScript, Node.js, HTML, CSS, Git, Jest, MongoDB, REST APIs

Education
- B.Tech Computer Science, State University (2017 - 2021)
"""

PARSED_RESUME = {
    "name": "Jane Doe",
    "headline": "Frontend Developer",
    "experienceLevel": "mid",
    "yearsOfExperience": 3,
    "skills": ["JavaScript", "React", "TypeScript", "Node.js", "HTML", "CSS", "Git", "Jest", "MongoDB", "REST APIs"],
    "experience": ["Frontend Developer at Acme Corp (2021-2024) — React dashboards for 5000 users"],
    "projects": ["ShopLite — React, Node.js, MongoDB — e-commerce store", "ChatNow — JavaScript, WebSockets — chat app"],
    "education": ["B.Tech Computer Science, State University"],
    "weaknesses": ["No cloud experience mentioned"],
}


def make_pdf(text: str) -> bytes:
    """Minimal valid single-page PDF with one text line per input line."""
    lines = [l.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") for l in text.splitlines()]
    ops = ["BT", "/F1 10 Tf", "14 TL", "40 800 Td"] + [f"({l}) Tj T*" for l in lines] + ["ET"]
    stream = "\n".join(ops).encode("latin-1", "replace")
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + body + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()


def make_docx(text: str) -> bytes:
    """Minimal valid DOCX (one paragraph per line) readable by mammoth."""
    from xml.sax.saxutils import escape

    paras = "".join(f"<w:p><w:r><w:t xml:space=\"preserve\">{escape(l)}</w:t></w:r></w:p>" for l in text.splitlines())
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml",
                   '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                   '</Types>')
        z.writestr("_rels/.rels",
                   '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                   '</Relationships>')
        z.writestr("word/document.xml",
                   '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                   f"<w:body>{paras}</w:body></w:document>")
    return buf.getvalue()
