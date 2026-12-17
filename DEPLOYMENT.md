# Deployment Guide — DataPilot AI

## Production Build

### 1. Build Frontend Static Assets
```powershell
cd frontend
npm install
npm run build
```
The optimized production bundle is generated in `frontend/dist/`. Serve it via Nginx, Caddy, or any static file server, proxying `/api` to the FastAPI backend.

### 2. Configure Production Environment (`backend/.env`)
```env
DATABASE_URL=mysql+pymysql://<db_user>:<db_password>@<mysql_host>:3306/datapilot_ai
CORS_ORIGINS=https://your-datapilot-domain.com
LLM_PROVIDER=auto
OPENAI_API_KEY=<optional>
GEMINI_API_KEY=<optional>
MAX_UPLOAD_MB=100
RATE_LIMIT_PER_MINUTE=120
```

### 3. Initialize MySQL Schema
```powershell
cd backend
python -m app.migrations
```

### 4. Run FastAPI with Uvicorn / Gunicorn
Linux/Docker:
```bash
gunicorn app.main:app -k uvicorn.workers.UvicornWorker --workers 4 --bind 0.0.0.0:8000
```
Windows:
```powershell
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 4
```

### Security Checklist
- Never commit `backend/.env` or expose LLM API keys in `frontend/`.
- Keep `CORS_ORIGINS` restricted to the deployed frontend origin.
- Keep `backend/storage/` on persistent volume storage with backups enabled.
- Add authentication middleware in front of the API gateway when transitioning from local-workspace mode to multi-tenant cloud deployment.
