import logging
import pandas as pd
from sqlalchemy.orm import Session

from app.agents.report_writer import report_writer_agent
from app.config import get_settings
from app.models.models import DashboardConfiguration, Dataset, Workspace
from app.services.dataset_service import persist_dataset_from_df

logger = logging.getLogger("datapilot.seed")
settings = get_settings()


def _sample_sales_df() -> pd.DataFrame:
    sales_rows = [
        {"order_id": "ORD-1001", "order_month": "2026-07", "order_date": "2026-07-12", "product_name": "Enterprise Cloud Suite", "region_code": "NA-EAST", "customer_segment": "Enterprise", "units_sold": 12, "net_amount": 48000.0},
        {"order_id": "ORD-1002", "order_month": "2026-07", "order_date": "2026-07-18", "product_name": "AI Copilot Seat", "region_code": "EMEA-WEST", "customer_segment": "Mid-Market", "units_sold": 45, "net_amount": 22500.0},
        {"order_id": "ORD-1003", "order_month": "2026-08", "order_date": "2026-08-05", "product_name": "Data Warehouse Sync", "region_code": "NA-WEST", "customer_segment": "Enterprise", "units_sold": 18, "net_amount": 36000.0},
        {"order_id": "ORD-1004", "order_month": "2026-08", "order_date": "2026-08-22", "product_name": "Enterprise Cloud Suite", "region_code": "APAC-SG", "customer_segment": "Enterprise", "units_sold": 14, "net_amount": 56000.0},
        {"order_id": "ORD-1005", "order_month": "2026-09", "order_date": "2026-09-09", "product_name": "Governance Add-on", "region_code": None, "customer_segment": "Enterprise", "units_sold": 30, "net_amount": 28500.0},
        {"order_id": "ORD-1006", "order_month": "2026-09", "order_date": "2026-09-19", "product_name": "AI Copilot Seat", "region_code": "NA-EAST", "customer_segment": "SMB", "units_sold": 60, "net_amount": 30000.0},
        {"order_id": "ORD-1007", "order_month": "2026-10", "order_date": "2026-10-03", "product_name": "Enterprise Cloud Suite", "region_code": "EMEA-WEST", "customer_segment": "Enterprise", "units_sold": 22, "net_amount": 88000.0},
        {"order_id": "ORD-1008", "order_month": "2026-10", "order_date": "2026-10-14", "product_name": "Realtime Stream Connector", "region_code": "NA-WEST", "customer_segment": "Mid-Market", "units_sold": 25, "net_amount": 31250.0},
        {"order_id": "ORD-1009", "order_month": "2026-11", "order_date": "2026-11-08", "product_name": "AI Copilot Seat", "region_code": "APAC-SG", "customer_segment": "Enterprise", "units_sold": 80, "net_amount": 44000.0},
        {"order_id": "ORD-1010", "order_month": "2026-11", "order_date": "2026-11-21", "product_name": "Data Warehouse Sync", "region_code": None, "customer_segment": "Mid-Market", "units_sold": 24, "net_amount": 48000.0},
        {"order_id": "ORD-1011", "order_month": "2026-12", "order_date": "2026-12-04", "product_name": "Enterprise Cloud Suite", "region_code": "NA-EAST", "customer_segment": "Enterprise", "units_sold": 30, "net_amount": 120000.0},
        {"order_id": "ORD-1012", "order_month": "2026-12", "order_date": "2026-12-11", "product_name": "Governance Add-on", "region_code": "EMEA-WEST", "customer_segment": "Enterprise", "units_sold": 40, "net_amount": 38000.0},
        {"order_id": "ORD-1012", "order_month": "2026-12", "order_date": "2026-12-11", "product_name": "Governance Add-on", "region_code": "EMEA-WEST", "customer_segment": "Enterprise", "units_sold": 40, "net_amount": 38000.0},
    ]
    return pd.DataFrame(sales_rows)


def _sample_churn_df() -> pd.DataFrame:
    churn_rows = [
        {"account_id": "ACC-201", "segment": "Enterprise", "region": "North America", "tenure_months": 34, "monthly_spend": 4200.0, "churned": "No"},
        {"account_id": "ACC-202", "segment": "Mid-Market", "region": "EMEA", "tenure_months": 14, "monthly_spend": 1450.0, "churned": "Yes"},
        {"account_id": "ACC-203", "segment": "Enterprise", "region": "APAC", "tenure_months": 28, "monthly_spend": 3800.0, "churned": "No"},
        {"account_id": "ACC-204", "segment": "SMB", "region": "North America", "tenure_months": 6, "monthly_spend": 490.0, "churned": "Yes"},
        {"account_id": "ACC-205", "segment": "Mid-Market", "region": "North America", "tenure_months": 22, "monthly_spend": 1950.0, "churned": "No"},
        {"account_id": "ACC-206", "segment": "Enterprise", "region": "EMEA", "tenure_months": 41, "monthly_spend": 5100.0, "churned": "No"},
    ]
    return pd.DataFrame(churn_rows)


def _ensure_sample_files_on_disk(db: Session, workspace_id: int) -> None:
    """Restore sample CSV files on ephemeral hosts (e.g., Render) if DB rows already exist."""
    sales_path = settings.SAMPLE_DIR / "q4_enterprise_sales_sample.csv"
    churn_path = settings.SAMPLE_DIR / "customer_churn_2026_sample.csv"
    sales_path.parent.mkdir(parents=True, exist_ok=True)
    if not sales_path.exists():
        _sample_sales_df().to_csv(sales_path, index=False)
    if not churn_path.exists():
        _sample_churn_df().to_csv(churn_path, index=False)

    # Ensure existing demo dataset records point to the active container's sample path
    for ds in db.query(Dataset).filter(Dataset.workspace_id == workspace_id, Dataset.is_demo.is_(True)).all():
        if ds.name == "q4_enterprise_sales_sample.csv" and ds.file_path != str(sales_path):
            ds.file_path = str(sales_path)
        elif ds.name == "customer_churn_2026_sample.csv" and ds.file_path != str(churn_path):
            ds.file_path = str(churn_path)
    db.commit()


def ensure_default_workspace_and_samples(db: Session) -> None:
    """
    Idempotently create default 'DataPilot Workspace' and sample demo datasets
    without destroying any existing database records.
    """
    ws = db.query(Workspace).filter(Workspace.name == "DataPilot Workspace").first()
    if not ws:
        ws = Workspace(
            name="DataPilot Workspace",
            description="Default local multi-agent analytics workspace",
            is_default=True,
        )
        db.add(ws)
        db.commit()
        db.refresh(ws)

    cfg = db.query(DashboardConfiguration).filter(DashboardConfiguration.workspace_id == ws.id).first()
    if not cfg:
        cfg = DashboardConfiguration(
            workspace_id=ws.id,
            preferences_json={
                "default_chart_type": "bar",
                "sql_row_limit": 500,
                "auto_profile_uploads": True,
                "show_demo_datasets": True,
            },
            notifications_json={
                "agent_completion_alerts": True,
                "data_quality_warnings": True,
                "report_ready_banners": True,
            },
            theme_json={"mode": "light"},
            api_config_json={"llm_provider": "auto", "llm_model": ""},
        )
        db.add(cfg)
        db.commit()

    existing_ds_count = db.query(Dataset).filter(Dataset.workspace_id == ws.id).count()
    if existing_ds_count > 0:
        _ensure_sample_files_on_disk(db, ws.id)
        return

    # Sample 1: Q4 Enterprise Sales (realistic sample with a couple of nulls & a duplicate for Data Cleaner demo)
    sales_df = _sample_sales_df()
    sales_ds = persist_dataset_from_df(
        db=db,
        workspace_id=ws.id,
        df=sales_df,
        name="q4_enterprise_sales_sample.csv",
        original_filename="q4_enterprise_sales_sample.csv",
        dest_path=settings.SAMPLE_DIR / "q4_enterprise_sales_sample.csv",
        file_format="csv",
        is_demo=True,
    )

    # Sample 2: Customer Churn Cohort
    churn_df = _sample_churn_df()
    persist_dataset_from_df(
        db=db,
        workspace_id=ws.id,
        df=churn_df,
        name="customer_churn_2026_sample.csv",
        original_filename="customer_churn_2026_sample.csv",
        dest_path=settings.SAMPLE_DIR / "customer_churn_2026_sample.csv",
        file_format="csv",
        is_demo=True,
    )

    # Generate initial sample report
    try:
        report_writer_agent.generate(
            db=db,
            dataset=sales_ds,
            title="Q4 2026 Enterprise Sales Executive Brief (Sample)",
            is_demo=True,
        )
    except Exception as exc:
        logger.warning("Failed to generate sample report: %s", exc)
