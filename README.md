# DataPilot AI — Multi-Agent AI Data Analyst Platform

> **Your Data. Your Insights. Powered by AI.**

DataPilot AI is an authentication-free, local-workspace-driven enterprise analytics SaaS platform built with **React + Vite + Tailwind CSS + Recharts** on the frontend and **FastAPI + SQLAlchemy + MySQL + Pandas + LangChain + ReportLab** on the backend.

---

## Architecture

- **Direct Entry (No Authentication)**: Opens directly to the Overview Dashboard under `DataPilot Workspace`, with multi-workspace creation & switching.
- **Orchestrator Agent**: Plans multi-step analytical DAGs, manages task dependencies & retries, logs execution to MySQL (`agent_tasks`, `agent_logs`), and synthesizes outputs.
- **4 Specialized Agents**:
  1. **Data Cleaner Agent** (`backend/app/agents/data_cleaner.py`): Missing value detection, duplicate detection, invalid format identification, column snake_case standardization, numeric/date coercion, quality scoring, and versioned cleaned dataset creation.
  2. **Query Writer Agent** (`backend/app/agents/query_writer.py`): Natural-language to SQL (LangChain LLM or Demo Mode deterministic fallback), `sqlparse` + keyword whitelist read-only validation, and isolated SQLite execution on datasets.
  3. **Visualization Agent** (`backend/app/agents/visualization_agent.py`): Chart type recommendation (`bar`, `line`, `area`, `pie`, `scatter`, `histogram`), Pandas aggregation, and trend explanations.
  4. **Report Writer Agent** (`backend/app/agents/report_writer.py`): 8-section executive report synthesis with ReportLab PDF (embedded charts & KPI tables) and CSV exports.

---

## Setup Instructions

### 1. Prerequisites
- Python 3.11+
- Node.js 18+ & npm
- MySQL Server 8.0+ running on `localhost:3306`

### 2. Backend Setup
```powershell
cd backend
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```
Edit `backend/.env` and set your MySQL connection string (and optional LLM API key):
```env
DATABASE_URL=mysql+pymysql://root:YOUR_MYSQL_PASSWORD@localhost:3306/datapilot_ai
OPENAI_API_KEY=
GEMINI_API_KEY=
```
Run database migrations (auto-creates `datapilot_ai` database and all 9 tables non-destructively):
```powershell
python -m app.migrations
```
Start the FastAPI backend:
```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
API docs are available at `http://127.0.0.1:8000/docs`.

### 3. Frontend Setup
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` directly in your browser (no login required).
