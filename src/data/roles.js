/**
 * Role catalog used for role discovery, role detail pages and AI role
 * recommendations (the backend ranks these roles against the real resume).
 *
 * `jd` is a representative role template — clearly labelled as such in the UI —
 * used when the user has no specific job description yet.
 */

const role = (category, name, skills, summary, focus) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""),
  category,
  role: name,
  skills,
  summary,
  focus,
  jd:
    `${name}\n\nWe are hiring a ${name}. ${summary}\n\n` +
    `Required skills: ${skills.join(", ")}.\n\n` +
    `Responsibilities:\n${focus.map((f) => `- ${f}`).join("\n")}`,
});

export const ROLE_CATEGORIES = ["Frontend", "Backend", "Full Stack", "Cloud & DevOps", "Data", "AI / ML", "Other"];

export const ROLES = [
  // Frontend
  role("Frontend", "Frontend Developer", ["JavaScript", "React", "TypeScript", "HTML", "CSS", "REST APIs", "Git", "Testing (Jest)"],
    "Builds responsive, accessible user interfaces and integrates them with backend APIs.",
    ["Build reusable UI components", "Manage client-side state and data fetching", "Optimise rendering performance", "Write unit and integration tests"]),
  role("Frontend", "React Developer", ["React", "JavaScript", "TypeScript", "Redux", "React Hooks", "Next.js", "Jest", "REST APIs"],
    "Specialises in React applications: component architecture, hooks, state management and performance.",
    ["Design component architecture", "Implement state management", "Profile and fix re-render issues", "Server-side rendering with Next.js"]),
  role("Frontend", "UI Engineer", ["HTML", "CSS", "JavaScript", "Design Systems", "Accessibility", "Figma", "React", "Animation"],
    "Turns designs into pixel-accurate, accessible and reusable UI with a strong design-system focus.",
    ["Build and maintain a design system", "Ensure WCAG accessibility", "Collaborate with designers", "Cross-browser consistency"]),
  role("Frontend", "Web Developer", ["HTML", "CSS", "JavaScript", "PHP", "SQL", "WordPress", "SEO", "Responsive Design"],
    "Builds and maintains websites end to end, from layout to deployment and SEO.",
    ["Develop responsive websites", "Integrate CMS and forms", "Improve page speed and SEO", "Maintain hosting and deployments"]),

  // Backend
  role("Backend", "Backend Developer", ["Python", "REST APIs", "SQL", "PostgreSQL", "Authentication", "Docker", "Caching", "System Design"],
    "Designs APIs, data models and services that are secure, reliable and scalable.",
    ["Design and build REST APIs", "Model data and optimise queries", "Implement authentication and authorisation", "Monitor and scale services"]),
  role("Backend", "Python Developer", ["Python", "FastAPI", "Django", "SQL", "Pytest", "AsyncIO", "REST APIs", "Docker"],
    "Builds backend services and tooling in Python with FastAPI or Django.",
    ["Build APIs with FastAPI/Django", "Write async and concurrent code", "Write automated tests with pytest", "Package and deploy services"]),
  role("Backend", "Node.js Developer", ["Node.js", "Express", "JavaScript", "TypeScript", "MongoDB", "REST APIs", "WebSockets", "Jest"],
    "Builds event-driven backend services and APIs with Node.js.",
    ["Build Express/Nest APIs", "Handle async I/O and the event loop", "Integrate MongoDB/SQL databases", "Implement real-time features"]),
  role("Backend", "Java Developer", ["Java", "Spring Boot", "Hibernate", "SQL", "Microservices", "Maven", "JUnit", "Kafka"],
    "Develops enterprise backend services with Java and Spring Boot.",
    ["Build Spring Boot microservices", "Design JPA data layers", "Integrate messaging with Kafka", "Write JUnit tests"]),

  // Full stack
  role("Full Stack", "Full Stack Developer", ["React", "Node.js", "TypeScript", "SQL", "REST APIs", "Authentication", "Docker", "Git"],
    "Owns features across UI, API and database layers.",
    ["Deliver features end to end", "Design APIs and database schemas", "Implement authentication", "Deploy and monitor applications"]),
  role("Full Stack", "MERN Developer", ["MongoDB", "Express", "React", "Node.js", "JavaScript", "JWT", "Redux", "REST APIs"],
    "Builds full applications on the MongoDB, Express, React and Node.js stack.",
    ["Build React frontends", "Build Express APIs", "Model MongoDB collections", "Secure apps with JWT"]),

  // Cloud & DevOps
  role("Cloud & DevOps", "Cloud Engineer", ["AWS", "Azure", "Terraform", "Networking", "Linux", "IAM", "Docker", "Monitoring"],
    "Designs and operates cloud infrastructure that is secure, cost-efficient and resilient.",
    ["Provision infrastructure as code", "Design VPC networking and IAM", "Set up monitoring and alerts", "Optimise cloud cost"]),
  role("Cloud & DevOps", "AWS Developer", ["AWS Lambda", "DynamoDB", "API Gateway", "S3", "AWS IoT Core", "CloudFormation", "Python", "IAM"],
    "Builds serverless and event-driven applications on AWS.",
    ["Build serverless APIs", "Design DynamoDB access patterns", "Integrate AWS IoT and event sources", "Automate deployments with IaC"]),
  role("Cloud & DevOps", "DevOps Engineer", ["Docker", "Kubernetes", "CI/CD", "Terraform", "Linux", "AWS", "Monitoring", "Bash"],
    "Automates build, deployment and operations to ship software reliably.",
    ["Build CI/CD pipelines", "Run containers on Kubernetes", "Manage infrastructure as code", "Incident response and observability"]),

  // Data
  role("Data", "Data Analyst", ["SQL", "Excel", "Python", "Pandas", "Power BI", "Tableau", "Statistics", "Data Cleaning"],
    "Turns business data into insights, dashboards and recommendations.",
    ["Write analytical SQL", "Build dashboards", "Clean and validate data", "Present findings to stakeholders"]),
  role("Data", "Data Engineer", ["Python", "SQL", "Apache Spark", "Airflow", "ETL", "Data Warehousing", "Kafka", "AWS"],
    "Builds reliable data pipelines and warehouses that analysts and ML teams depend on.",
    ["Build batch and streaming pipelines", "Model data warehouses", "Orchestrate workflows", "Ensure data quality"]),
  role("Data", "BI Developer", ["SQL", "Power BI", "DAX", "Data Modeling", "ETL", "Tableau", "Excel", "Stakeholder Communication"],
    "Designs semantic models and dashboards for business reporting.",
    ["Model star schemas", "Build Power BI reports", "Write DAX measures", "Gather reporting requirements"]),

  // AI / ML
  role("AI / ML", "AI Engineer", ["Python", "LLMs", "Prompt Engineering", "RAG", "Vector Databases", "FastAPI", "LangChain", "Evaluation"],
    "Builds production applications on top of large language models and AI APIs.",
    ["Integrate LLM APIs", "Build retrieval-augmented generation", "Evaluate and monitor AI output", "Ship AI features behind APIs"]),
  role("AI / ML", "ML Engineer", ["Python", "PyTorch", "Scikit-learn", "Feature Engineering", "MLOps", "Docker", "SQL", "Model Evaluation"],
    "Trains, evaluates and deploys machine-learning models to production.",
    ["Train and tune models", "Build feature pipelines", "Deploy and monitor models", "Run experiments and A/B tests"]),
  role("AI / ML", "Generative AI Engineer", ["LLMs", "RAG", "Embeddings", "Fine-tuning", "Python", "Vector Databases", "Prompt Engineering", "Agents"],
    "Designs generative-AI systems: RAG pipelines, agents and fine-tuned models.",
    ["Design RAG and agent workflows", "Fine-tune and evaluate models", "Control cost, latency and hallucinations", "Guard against prompt injection"]),

  // Other
  role("Other", "IoT Engineer", ["Embedded C", "MQTT", "AWS IoT Core", "Python", "Sensors", "Edge Computing", "Networking", "Raspberry Pi"],
    "Connects devices to the cloud and builds the pipelines that process their data.",
    ["Program microcontrollers and edge devices", "Implement MQTT messaging", "Build cloud ingestion pipelines", "Secure device communication"]),
  role("Other", "QA Engineer", ["Test Automation", "Selenium", "Cypress", "API Testing", "JavaScript", "Python", "CI/CD", "Test Planning"],
    "Ensures product quality through test strategy and automation.",
    ["Write automated UI and API tests", "Design test plans", "Integrate tests in CI", "Triage and report bugs"]),
  role("Other", "Cybersecurity Engineer", ["Network Security", "OWASP", "Penetration Testing", "SIEM", "Linux", "Python", "IAM", "Incident Response"],
    "Protects systems by finding vulnerabilities, hardening infrastructure and responding to incidents.",
    ["Assess and test vulnerabilities", "Harden systems and networks", "Monitor with SIEM", "Lead incident response"]),
];

export const findRole = (idOrName) =>
  ROLES.find((r) => r.id === idOrName || r.role.toLowerCase() === String(idOrName || "").toLowerCase());
