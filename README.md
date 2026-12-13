# InterviewAI 🚀

An AI-powered interview preparation platform that helps job seekers improve their interview readiness through intelligent resume analysis, job description matching, skill-gap detection, and personalized interview question generation.

## 📌 Overview

InterviewAI leverages Generative AI to assist candidates throughout their job application journey. The platform analyzes resumes and job descriptions, identifies missing skills, and generates tailored interview questions and recommendations to help users prepare effectively for interviews.

---

## ✨ Features

### 📄 Resume Analysis

* Extracts skills, experience, education, and key qualifications from resumes.
* Provides structured insights for candidate evaluation.

### 🎯 Job Description Matching

* Compares resumes against job descriptions.
* Evaluates candidate-job fit and highlights matching skills.

### 📊 Skill Gap Analysis

* Identifies missing technical and soft skills.
* Suggests areas for improvement based on target roles.

### 🤖 AI-Powered Interview Questions

* Generates personalized technical and behavioral interview questions.
* Adapts questions according to resume content and job requirements.

### 💡 Personalized Recommendations

* Provides actionable suggestions to improve interview readiness.
* Helps candidates align their profiles with job expectations.

---

## 🏗️ System Architecture

```text
Resume Upload
      │
      ▼
Resume Analysis
      │
      ▼
Job Description Analysis
      │
      ▼
Skill Gap Detection
      │
      ▼
Interview Question Generation
      │
      ▼
AI Recommendations
```

---

## 🛠️ Tech Stack

### Frontend

* React.js
* Vite
* CSS
* Responsive UI Design

### Backend

* FastAPI
* Python

### AI & Data Processing

* Gemini API
* LangGraph
* ChromaDB

### Automation

* n8n

---

## 📂 Project Structure

```text
InterviewAI/
│
├── Backend/
│   ├── routes/
│   ├── services/
│   ├── utils/
│   ├── main.py
│   └── requirements.txt
│
├── src/
│   ├── api/
│   ├── assets/
│   ├── App.jsx
│   └── main.jsx
│
├── public/
├── README.md
├── package.json
└── vite.config.js
```

---

## 🚀 Installation & Setup

### Clone Repository

```bash
git clone https://github.com/shettyvruddhi/InterviewAI.git
cd InterviewAI
```

### Frontend Setup

```bash
npm install
npm run dev
```

### Backend Setup

```bash
cd Backend

python -m venv venv

# Windows
venv\Scripts\activate

pip install -r requirements.txt

# copy the example env file, then set GEMINI_API_KEY in Backend/.env
copy .env.example .env

uvicorn main:app --reload
```

The frontend calls `http://localhost:8000/api` by default; set `VITE_API_URL` to use another backend.

### Backend Tests

Gemini is faked and ChromaDB runs in a temp folder, so no API key is needed:

```bash
cd Backend
pip install -r requirements-dev.txt
python -m pytest tests -q
```

---

## 🌐 Deployment

**Backend (Render):** `render.yaml` defines the FastAPI service. In Render, create a Blueprint from this
repository and enter:

* `GEMINI_API_KEY` — your Gemini key (kept as a Render secret, never in code)
* `ALLOWED_ORIGINS` — the deployed frontend URL, e.g. `https://interviewai.vercel.app`

Run a single worker (ChromaDB is embedded on a local SQLite file). On Render's free plan the service sleeps
when idle and stored history resets on restart; attach a persistent disk and point `CHROMA_PERSIST_DIR` at it
to keep history.

**Frontend (Vercel):** import the repository (framework: Vite) and set
`VITE_API_URL=https://<your-render-service>.onrender.com/api`. The value is baked in at build time, so
redeploy after changing it.

---

## 🎯 Future Enhancements

* Mock Interview Simulator
* Voice-Based Interview Practice
* ATS Resume Scoring
* AI Resume Improvement Suggestions
* Interview Performance Analytics Dashboard
* Multi-Agent Interview Coaching

---

## 👩‍💻 Author

**Vruddhi Shetty**

Bachelor of Engineering (Electronics & Telecommunication)
Aspiring Software Developer | AI & Full-Stack Enthusiast

GitHub: https://github.com/shettyvruddhi

---

## ⭐ Support

If you found this project useful, consider giving it a star on GitHub.
