import io
import os
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient

# Use an isolated SQLite database for automated pytest runs so tests never touch production MySQL records
TEST_DB_PATH = Path(__file__).resolve().parent / "test_datapilot.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"

from app.database import Base, engine, SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.services.seed_service import ensure_default_workspace_and_samples  # noqa: E402


@pytest.fixture(scope="module")
def client():
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        ensure_default_workspace_and_samples(db)
    finally:
        db.close()

    with TestClient(app) as c:
        yield c

    engine.dispose()
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()


def test_health_and_workspaces_no_auth(client):
    root = client.get("/")
    assert root.status_code == 200
    root_data = root.json()
    assert root_data["status"] == "healthy"
    assert root_data["message"] == "DataPilot AI Backend is running"
    assert root_data["docs"] == "/docs"
    assert root_data["redoc"] == "/redoc"

    assert client.get("/docs").status_code == 200
    assert client.get("/redoc").status_code == 200

    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["database_connected"] is True

    ws = client.get("/api/workspaces")
    assert ws.status_code == 200
    assert any(w["name"] == "DataPilot Workspace" for w in ws.json())


def test_upload_csv_and_xlsx_preview_and_cleaning(client):
    csv_bytes = (
        b"Order ID,Product Name,Region,Revenue\n"
        b"101,Cloud Suite,NA-EAST,$4800\n"
        b"101,Cloud Suite,NA-EAST,$4800\n"
        b"102,AI Copilot,,$1200\n"
        b"103,Sync Tool,EMEA,$2400\n"
    )
    up = client.post(
        "/api/datasets/upload",
        data={"workspace_id": "1"},
        files={"file": ("sales_test.csv", csv_bytes, "text/csv")},
    )
    assert up.status_code == 200
    ds = up.json()
    assert ds["row_count"] == 4
    assert ds["duplicate_count"] == 1
    assert ds["missing_count"] == 1

    prev = client.get(f"/api/datasets/{ds['id']}/preview")
    assert prev.status_code == 200
    assert len(prev.json()["rows"]) == 4

    # Test XLSX upload
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["product", "revenue"])
    ws.append(["Widget A", 1500])
    ws.append(["Widget B", 2900])
    xlsx_buf = io.BytesIO()
    wb.save(xlsx_buf)
    xlsx_buf.seek(0)
    up_xlsx = client.post(
        "/api/datasets/upload",
        data={"workspace_id": "1"},
        files={
            "file": (
                "xlsx_test.xlsx",
                xlsx_buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up_xlsx.status_code == 200
    assert up_xlsx.json()["file_format"] == "xlsx"

    # Test Data Cleaner Agent
    inspect_res = client.get(f"/api/cleaning/inspect/{ds['id']}")
    assert inspect_res.status_code == 200
    assert inspect_res.json()["duplicate_count"] == 1

    clean_res = client.post(
        "/api/cleaning/apply",
        json={"dataset_id": ds["id"], "operation": "auto_clean", "fill_strategy": "auto"},
    )
    assert clean_res.status_code == 200, clean_res.text
    cleaned_ds = clean_res.json()["cleaned_dataset"]
    assert cleaned_ds["version_number"] == 2
    assert clean_res.json()["after_rows"] == 3


def test_query_writer_readonly_and_injection_protection(client):
    ds_list = client.get("/api/datasets?workspace_id=1").json()
    ds_id = ds_list[0]["id"]

    gen = client.post(
        "/api/sql/generate",
        json={"workspace_id": 1, "dataset_id": ds_id, "prompt": "Show the top 10 products by revenue"},
    )
    assert gen.status_code == 200
    sql = gen.json()["sql"]
    assert "SELECT" in sql.upper()

    exe = client.post(
        "/api/sql/execute",
        json={"workspace_id": 1, "dataset_id": ds_id, "sql": sql, "natural_language_prompt": "Top products"},
    )
    assert exe.status_code == 200
    assert exe.json()["row_count"] >= 1

    # Block destructive SQL
    for bad_sql in [
        "DROP TABLE dataset;",
        "DELETE FROM dataset;",
        "SELECT * FROM dataset; DROP TABLE dataset;",
        "PRAGMA table_info(dataset);",
    ]:
        blocked = client.post(
            "/api/sql/execute",
            json={"workspace_id": 1, "dataset_id": ds_id, "sql": bad_sql},
        )
        assert blocked.status_code in (400, 403)


def test_visualization_report_and_orchestrator(client):
    ds_list = client.get("/api/datasets?workspace_id=1").json()
    ds_id = ds_list[0]["id"]

    viz = client.post(
        "/api/visualizations/generate",
        json={"workspace_id": 1, "dataset_id": ds_id, "chart_type": "auto"},
    )
    assert viz.status_code == 200
    assert len(viz.json()["primary_chart"]["data"]) > 0

    rep = client.post(
        "/api/reports/generate",
        json={"workspace_id": 1, "dataset_id": ds_id, "title": "Pytest Executive Brief"},
    )
    assert rep.status_code == 200
    rep_id = rep.json()["id"]

    pdf = client.get(f"/api/reports/{rep_id}/download/pdf")
    assert pdf.status_code == 200
    assert pdf.content[:4] == b"%PDF"

    csv_dl = client.get(f"/api/reports/{rep_id}/download/csv")
    assert csv_dl.status_code == 200
    assert b"Executive Summary" in csv_dl.content

    orch = client.post(
        "/api/analysis/run",
        json={
            "workspace_id": 1,
            "dataset_id": ds_id,
            "prompt": "Analyze my sales data and generate a business report",
        },
    )
    assert orch.status_code == 200
    body = orch.json()
    assert len(body["agent_tasks"]) == 5
    assert body["result"]["report_id"] is not None

    mon = client.get("/api/agents/monitoring?workspace_id=1")
    assert mon.status_code == 200
    assert mon.json()["summary"]["passed"] >= 5

    ov = client.get("/api/workspace/overview?workspace_id=1")
    assert ov.status_code == 200
    assert ov.json()["kpis"]["total_datasets"] >= 2


def test_cors_preflight_and_tidb_ssl_url_helper(client):
    from app.database import _prepare_mysql_url_and_connect_args

    # Verify TiDB Cloud URL automatically gets TLS connect_args and strips raw query flags
    clean_url, connect_args = _prepare_mysql_url_and_connect_args(
        "mysql+pymysql://user:pass@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/test?ssl_verify_cert=true&ssl_mode=VERIFY_IDENTITY"
    )
    assert "ssl_verify_cert" not in clean_url.query
    assert "ssl_mode" not in clean_url.query
    assert "ssl" in connect_args and "ca" in connect_args["ssl"]

    # Verify CORS headers on Vercel production origin & OPTIONS preflight
    origin = "https://data-pilot-ai-green.vercel.app"
    pre = client.options(
        "/api/workspace/overview",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Content-Type,Accept",
        },
    )
    assert pre.status_code == 200
    assert pre.headers.get("access-control-allow-origin") == origin

    get_res = client.get("/api/workspaces", headers={"Origin": origin})
    assert get_res.status_code == 200
    assert get_res.headers.get("access-control-allow-origin") == origin


def test_tidb_blob_storage_persistence_and_missing_legacy_file(client, monkeypatch):
    # 1. Force small chunk size (128 bytes) to verify multi-chunk LONGBLOB assembly in DB
    from app.config import get_settings
    from app.database import SessionLocal
    from app.models.models import Dataset, DatasetFileChunk

    settings = get_settings()
    monkeypatch.setattr(settings, "DB_CHUNK_SIZE_BYTES", 128)

    csv_bytes = (
        b"product,region,revenue\n"
        + b"".join(f"Cloud Suite {i},NA-EAST,{1000 + i}\n".encode() for i in range(15))
    )
    up = client.post(
        "/api/datasets/upload",
        data={"workspace_id": "1"},
        files={"file": ("tidb_persist.csv", csv_bytes, "text/csv")},
    )
    assert up.status_code == 200
    ds = up.json()
    assert ds["storage_backend"] == "tidb"
    assert ds["storage_key"] == f"tidb://dataset/{ds['id']}"
    assert ds["mime_type"] == "text/csv"

    # Verify multiple chunks exist in dataset_file_chunks
    db = SessionLocal()
    try:
        chunks = db.query(DatasetFileChunk).filter(DatasetFileChunk.dataset_id == ds["id"]).all()
        assert len(chunks) >= 2
        assert sum(c.chunk_size for c in chunks) == len(csv_bytes)
    finally:
        db.close()

    # 2. Verify download returns exact original bytes
    dl = client.get(f"/api/datasets/{ds['id']}/download")
    assert dl.status_code == 200
    assert dl.content == csv_bytes

    # 3. Simulate backend restart (fresh TestClient) -> preview, cleaning, download still work from DB
    with TestClient(app) as restarted_client:
        prev = restarted_client.get(f"/api/datasets/{ds['id']}/preview")
        assert prev.status_code == 200
        assert len(prev.json()["rows"]) == 15

        cl = restarted_client.post(
            "/api/cleaning/apply",
            json={"dataset_id": ds["id"], "operation": "standardize_columns", "fill_strategy": "auto"},
        )
        assert cl.status_code == 200
        cleaned_id = cl.json()["cleaned_dataset"]["id"]

        cl_dl = restarted_client.get(f"/api/datasets/{cleaned_id}/download")
        assert cl_dl.status_code == 200
        restarted_client.delete(f"/api/datasets/{cleaned_id}")

    # 4. Verify missing legacy local record returns 404 without deleting metadata
    db = SessionLocal()
    try:
        legacy = Dataset(
            workspace_id=1,
            name="legacy_missing.csv",
            original_filename="legacy_missing.csv",
            file_path="uploads/does_not_exist.csv",
            storage_backend="local",
            storage_key="uploads/does_not_exist.csv",
            file_format="csv",
            file_size_bytes=100,
            row_count=2,
            column_count=2,
        )
        db.add(legacy)
        db.commit()
        db.refresh(legacy)
        legacy_id = legacy.id
    finally:
        db.close()

    missing_prev = client.get(f"/api/datasets/{legacy_id}/preview")
    assert missing_prev.status_code == 404
    assert "re-upload" in missing_prev.json()["detail"].lower()

    # Metadata record must still exist
    assert client.get(f"/api/datasets/{legacy_id}").status_code == 200

    # Clean up test records
    client.delete(f"/api/datasets/{legacy_id}")
    client.delete(f"/api/datasets/{ds['id']}")
