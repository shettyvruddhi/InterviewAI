# InterviewIQ AI

An AI-powered interview preparation platform that analyzes resumes against job descriptions, identifies
skill gaps, generates role-specific adaptive interview questions, evaluates mock interview responses,
tracks recurring weaknesses, and provides personalized preparation recommendations.

## Workflow

Resume upload → resume intelligence → role discovery → JD analysis → resume ↔ JD match →
skill-gap analysis → preparation plan → personalised questions → adaptive mock interview →
answer evaluation → weakness tracking → progress history → readiness score

## Features

- **Resume intelligence** — PDF/DOCX/TXT parsing, skills/projects/experience level extraction, rule-based ATS checks
- **Role discovery** — 22-role catalog plus AI "best role" ranking grounded in the uploaded resume
- **Resume ↔ JD match** — match score, critical/moderate skill gaps with reasons and recommendations, strong areas
- **Application readiness score** — weighted blend of AI estimates and deterministic checks; every component is labelled
- **Preparation plan** — 3/5/7/10/14-day plan built from the candidate's gaps, projects and the JD
- **Personalised questions** — difficulty (beginner/intermediate/advanced), 9 categories, 5/10/15 questions,
  "Why this question?", multi-layer de-duplication across generations
- **Adaptive mock interview** — strong answers raise the difficulty, weak answers trigger a follow-up on the weak topic
- **Six-dimension evaluation** — technical accuracy, depth, clarity, structure, relevance, confidence + improved answer
- **Interview report, history, progress chart and weakness tracker** — all computed from stored evaluations

## Tech stack

- **Frontend:** React 19, Vite, plain CSS design system (dark/light)
- **Backend:** FastAPI, Python
- **AI:** Google Gemini (`google-generativeai`, JSON mode)
- **Storage:** ChromaDB (embedded, persisted to disk)

## Running locally

Backend (Python 3.12+):

```bash
cd Backend
python -m venv venv
venv\Scripts\activate        # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
copy .env.example .env       # then set GEMINI_API_KEY
uvicorn main:app --reload --port 8000
```

Frontend:

```bash
npm install
npm run dev
```

Open http://localhost:5173. Set `VITE_API_URL` if the backend is not on `http://localhost:8000/api`.

Backend tests (Gemini is faked and ChromaDB runs in a temp folder, so no API key is needed):

```bash
cd Backend
pip install -r requirements-dev.txt
python -m pytest tests -q
```

## Production deployment

Backend:

- Set `GEMINI_API_KEY` as a server-side secret (never in the frontend or in git).
- Set `ALLOWED_ORIGINS` to the exact frontend origin(s), e.g. `https://interviewiq.example.com`.
- Point `CHROMA_PERSIST_DIR` at a persistent volume; otherwise history is lost on redeploy.
- Run a **single** worker: ChromaDB runs embedded on a local SQLite file and the AI-result cache is in memory.
  `uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1` (behind an HTTPS reverse proxy).
- ChromaDB's default embedding model (~80 MB) is downloaded to `~/.cache/chroma` on the first write; the
  server needs outbound internet for that once, or pre-populate the cache in the image.
- `GET /health` reports `ai_configured` for uptime checks.

Frontend:

- Build with the public backend URL: set `VITE_API_URL=https://api.example.com/api` (see `.env.example`), then
  `npm run build` and serve `dist/` as static files. The value is baked in at build time.

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/upload-resume` | Parse resume, ATS checks |
| POST | `/api/analyze-jd` | Structured JD analysis |
| POST | `/api/match-score` | Match, skill gaps, readiness |
| POST | `/api/recommend-roles` | Best-fit roles for the resume |
| POST | `/api/preparation-plan` | Personalised N-day plan |
| POST | `/api/generate-questions` | Personalised, de-duplicated questions |
| POST | `/api/evaluate-answer` | Six-dimension answer evaluation |
| POST | `/api/mock/start` · `/api/mock/next-question` · `/api/mock/report` | Adaptive mock interview |
| GET | `/api/sessions` · `/api/interviews/{id}` · `/api/weaknesses` · `/api/history/{session_id}` | History & progress |
