# Testing Documentation — DataPilot AI

## Automated Backend API & Agent Suite

Run the pytest suite from `backend/`:
```powershell
cd backend
python -m pytest -v
```

### Covered Flows
- **System & Workspace (`test_health_and_workspaces_no_auth`)**: `/api/health`, `/api/workspaces`, default `DataPilot Workspace` creation without authentication.
- **Upload, Preview & Cleaning (`test_upload_csv_and_xlsx_preview_and_cleaning`)**: CSV & XLSX upload, Pandas profiling, preview pagination, Data Cleaner Agent inspection & `auto_clean` creating versioned `v2` dataset while preserving original upload.
- **Read-Only SQL & Security (`test_query_writer_readonly_and_injection_protection`)**: NL-to-SQL generation, execution, and rejection of `DROP`, `DELETE`, `PRAGMA`, and multi-statement SQL injection attempts.
- **Visualization, ReportLab PDF/CSV & Orchestrator (`test_visualization_report_and_orchestrator`)**: Chart generation, ReportLab PDF header `%PDF` verification, CSV export verification, 5-agent Orchestrator pipeline execution, MySQL task telemetry (`agent_tasks`), and Overview KPI aggregation.

## Frontend Build Verification
```powershell
cd frontend
npm run build
```
