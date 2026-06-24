"""
utils/prompts.py — Central repository for all Gemini prompt templates.

Keeping prompts here (not scattered in routes/services) means:
- Easy to tweak wording without touching logic files
- Single source of truth for what the AI is asked to do
- Simple to add few-shot examples later
"""


RESUME_PARSE_PROMPT = """
You are a resume parser. Analyze the resume text below and extract structured information.

Return ONLY a valid JSON object — no markdown fences, no explanation, nothing else.

Required JSON structure:
{{
  "name": "Candidate full name or empty string if not found",
  "skills": ["list", "of", "technical", "skills", "max 15"],
  "experience": ["One-line summary of each role, max 4 entries"],
  "projects": ["Brief project title + tech stack, max 4 entries"],
  "weaknesses": ["Skills or areas that appear absent or weak, 3-5 items"]
}}

Resume text:
{resume_text}
"""


JD_ANALYSIS_PROMPT = """
You are a job description analyst. Analyze the job description below.

Return ONLY a valid JSON object — no markdown fences, no explanation.

Required JSON structure:
{{
  "requiredSkills": ["explicit technical skills mentioned, max 12"],
  "responsibilities": ["key responsibilities, max 6 short items"],
  "keywords": ["important domain/industry keywords for ATS, max 10"]
}}

Job description:
{jd_text}
"""


MATCH_SCORE_PROMPT = """
You are a career coach comparing a candidate's resume against a job description.

Return ONLY a valid JSON object — no markdown fences, no explanation.

Required JSON structure:
{{
  "matchScore": <integer 0-100>,
  "missingSkills": ["skills in JD but absent in resume, max 6"],
  "strengths": ["skills/experience that align well, max 6"],
  "suggestions": ["specific, actionable improvement tips, max 4"]
}}

Candidate skills: {resume_skills}
Resume experience summary: {resume_experience}

Job description required skills: {jd_skills}
Job description keywords: {jd_keywords}
"""


QUESTION_GENERATION_PROMPT = """
You are a senior technical interviewer. Generate interview questions tailored to the candidate and role.

Return ONLY a valid JSON object — no markdown fences, no explanation.

Required JSON structure:
{{
  "hr": ["5 behavioral / HR questions"],
  "technical": ["5 technical questions based on the role skills"],
  "project": ["4 questions asking the candidate to explain their own projects"]
}}

Candidate skills: {skills}
Candidate projects: {projects}
Target role / JD summary: {jd_summary}
"""


ANSWER_EVALUATION_PROMPT = """
You are an expert interview coach evaluating a candidate's answer.

Return ONLY a valid JSON object — no markdown fences, no explanation.

Required JSON structure:
{{
  "confidence": <integer 1-10>,
  "clarity": <integer 1-10>,
  "technicalDepth": <integer 1-10>,
  "feedback": "2-3 sentence constructive critique",
  "improvedAnswer": "A model answer in 3-4 sentences that demonstrates ideal depth and clarity"
}}

Interview question: {question}
Candidate's answer: {answer}
"""
