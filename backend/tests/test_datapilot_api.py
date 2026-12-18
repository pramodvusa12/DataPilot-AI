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


def test_storage_persistence_download_missing_file_and_s3_guard(client, monkeypatch):
    # 1. Upload real CSV and verify storage_backend / storage_key / download
    csv_bytes = b"product,region,revenue\nCloud Suite,NA-EAST,4800\nAI Copilot,EMEA,2400\n"
    up = client.post(
        "/api/datasets/upload",
        data={"workspace_id": "1"},
        files={"file": ("persist_check.csv", csv_bytes, "text/csv")},
    )
    assert up.status_code == 200
    ds = up.json()
    assert ds["storage_backend"] == "local"
    assert ds["storage_key"].startswith("uploads/")

    dl = client.get(f"/api/datasets/{ds['id']}/download")
    assert dl.status_code == 200
    assert b"Cloud Suite" in dl.content

    # 2. Simulate app restart with a fresh TestClient against the same persisted DB & storage
    with TestClient(app) as restarted_client:
        prev = restarted_client.get(f"/api/datasets/{ds['id']}/preview")
        assert prev.status_code == 200
        assert len(prev.json()["rows"]) == 2

    # 3. Simulate missing legacy file on disk: must return clear 404 and NOT delete DB record
    from app.services.storage_service import storage_service

    local_path = storage_service.resolve_local_path(ds["storage_key"])
    assert local_path.exists()
    local_path.unlink()

    missing_prev = client.get(f"/api/datasets/{ds['id']}/preview")
    assert missing_prev.status_code == 404
    assert "re-upload" in missing_prev.json()["detail"].lower()

    # DB record is preserved
    meta = client.get(f"/api/datasets/{ds['id']}")
    assert meta.status_code == 200
    client.delete(f"/api/datasets/{ds['id']}")

    # 4. Production (RENDER=true) without S3/R2 must return 503 instead of silent ephemeral fallback
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("STORAGE_BACKEND", "auto")
    prod_blocked = client.post(
        "/api/datasets/upload",
        data={"workspace_id": "1"},
        files={"file": ("prod_test.csv", csv_bytes, "text/csv")},
    )
    assert prod_blocked.status_code == 503
    assert "persistent object storage" in prod_blocked.json()["detail"].lower()

    # 5. Production S3/R2 round-trip with mocked S3 client
    s3_store = {}

    class MockBody:
        def __init__(self, b):
            self._b = b

        def read(self):
            return self._b

    class MockS3Client:
        def put_object(self, Bucket, Key, Body, ContentType=None):
            s3_store[(Bucket, Key)] = Body

        def head_object(self, Bucket, Key):
            if (Bucket, Key) not in s3_store:
                raise RuntimeError("NoSuchKey")
            return {"ContentLength": len(s3_store[(Bucket, Key)])}

        def get_object(self, Bucket, Key):
            if (Bucket, Key) not in s3_store:
                raise RuntimeError("NoSuchKey")
            return {"Body": MockBody(s3_store[(Bucket, Key)])}

        def delete_object(self, Bucket, Key):
            s3_store.pop((Bucket, Key), None)

    from app.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "S3_BUCKET", "datapilot-test-bucket")
    monkeypatch.setattr(settings, "S3_ACCESS_KEY_ID", "test-key")
    monkeypatch.setattr(settings, "S3_SECRET_ACCESS_KEY", "test-secret")
    monkeypatch.setattr(storage_service, "_get_s3_client", lambda: MockS3Client())

    s3_up = client.post(
        "/api/datasets/upload",
        data={"workspace_id": "1"},
        files={"file": ("r2_persist.csv", csv_bytes, "text/csv")},
    )
    assert s3_up.status_code == 200
    s3_ds = s3_up.json()
    assert s3_ds["storage_backend"] == "s3"
    assert ("datapilot-test-bucket", s3_ds["storage_key"]) in s3_store

    s3_prev = client.get(f"/api/datasets/{s3_ds['id']}/preview")
    assert s3_prev.status_code == 200
    assert len(s3_prev.json()["rows"]) == 2

    s3_dl = client.get(f"/api/datasets/{s3_ds['id']}/download")
    assert s3_dl.status_code == 200
    assert b"AI Copilot" in s3_dl.content

    client.delete(f"/api/datasets/{s3_ds['id']}")
    assert ("datapilot-test-bucket", s3_ds["storage_key"]) not in s3_store
