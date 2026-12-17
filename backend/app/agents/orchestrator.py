import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.agents.data_cleaner import data_cleaner_agent
from app.agents.query_writer import query_writer_agent
from app.agents.report_writer import report_writer_agent
from app.agents.visualization_agent import visualization_agent
from app.models.models import AgentLog, AgentTask, AnalysisSession, Dataset
from app.services.dataset_service import load_dataframe
from app.services.llm_service import llm_service


class OrchestratorAgent:
    """
    Central Orchestrator Agent.
    Plans multi-agent execution DAGs, tracks dependencies & retries in MySQL,
    dispatches specialized agents, validates outputs, and combines results.
    """

    name = "Orchestrator Agent"

    @staticmethod
    def _log(db: Session, workspace_id: int, run_id: str, agent_name: str, message: str, task_id: Optional[int] = None, level: str = "INFO") -> None:
        db.add(AgentLog(
            task_id=task_id,
            run_id=run_id,
            workspace_id=workspace_id,
            agent_name=agent_name,
            level=level,
            message=message,
        ))
        db.flush()

    @staticmethod
    def _determine_plan(prompt: str) -> Dict[str, bool]:
        p = prompt.lower()
        wants_clean = any(k in p for k in ("clean", "missing", "null", "duplicate", "quality", "invalid", "dirty"))
        wants_report = any(k in p for k in ("report", "executive", "brief", "pdf", "summary", "recommend"))
        wants_chart = any(k in p for k in ("chart", "plot", "graph", "visual", "trend", "monthly", "revenue", "top", "segment", "analy"))
        wants_sql = True  # Query Writer inspects & fetches structured slice for nearly every analytical question
        if not wants_chart and not wants_report and not wants_clean:
            wants_chart = True
        return {
            "clean": wants_clean or True,  # Always run lightweight quality audit first
            "clean_mutate": "clean" in p and ("fix" in p or "remove" in p or "deduplicate" in p),
            "sql": wants_sql,
            "visualize": wants_chart or wants_report,
            "report": wants_report,
        }

    def run(
        self,
        db: Session,
        workspace_id: int,
        dataset: Dataset,
        prompt: str,
        session_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        run_id = f"#DP-{uuid.uuid4().hex[:6].upper()}"
        orch_start = time.perf_counter()

        # Load or create analysis session
        session = None
        if session_id:
            session = db.query(AnalysisSession).filter(AnalysisSession.id == session_id).first()
        if not session:
            session = AnalysisSession(
                workspace_id=workspace_id,
                dataset_id=dataset.id,
                title=prompt[:90],
                messages_json=[],
                status="processing",
            )
            db.add(session)
            db.flush()

        messages: List[Dict[str, Any]] = list(session.messages_json or [])
        messages.append({
            "role": "user",
            "content": prompt,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })

        # Step 0: Orchestrator planning task
        orch_task = AgentTask(
            workspace_id=workspace_id,
            session_id=session.id,
            run_id=run_id,
            agent_name=self.name,
            task_description=f"Planning multi-agent workflow for: {prompt[:160]}",
            status="processing",
            progress=25,
            input_summary=f"Dataset: {dataset.name} ({dataset.row_count} rows)",
        )
        db.add(orch_task)
        db.flush()
        self._log(db, workspace_id, run_id, self.name, f"Received prompt for '{dataset.name}'. Creating execution plan.", task_id=orch_task.id)

        plan = self._determine_plan(prompt)
        created_tasks: List[AgentTask] = [orch_task]
        insights: List[str] = []
        sql_text: Optional[str] = None
        table_result: Optional[Dict[str, Any]] = None
        chart_result: Optional[Dict[str, Any]] = None
        report_id: Optional[int] = None
        working_dataset = dataset

        # Step 1: Data Cleaner Agent (Audit + optional cleaning)
        cleaner_task = AgentTask(
            workspace_id=workspace_id,
            session_id=session.id,
            run_id=run_id,
            agent_name=data_cleaner_agent.name,
            task_description="Inspecting schema, missing values, duplicates, and data quality",
            status="processing",
            progress=50,
            depends_on_task_id=orch_task.id,
        )
        db.add(cleaner_task)
        db.flush()
        created_tasks.append(cleaner_task)

        t0 = time.perf_counter()
        try:
            audit = data_cleaner_agent.inspect(working_dataset)
            if plan["clean_mutate"] and (audit["missing_count"] > 0 or audit["duplicate_count"] > 0):
                clean_res = data_cleaner_agent.clean(db, working_dataset, operation="auto_clean")
                working_dataset = clean_res["cleaned_dataset"]
                cleaner_summary = clean_res["summary"]
                insights.append(f"Data Cleaner created clean version '{working_dataset.name}' (Quality: {clean_res['after_quality_score']}%).")
            else:
                cleaner_summary = (
                    f"Quality score {audit['quality_score']}% • {audit['missing_count']} missing cells • "
                    f"{audit['duplicate_count']} duplicates"
                )
                if audit["missing_count"] > 0 or audit["duplicate_count"] > 0:
                    insights.append(
                        f"Data quality audit found {audit['missing_count']} missing cell(s) and {audit['duplicate_count']} duplicate(s) (score: {audit['quality_score']}%)."
                    )
                else:
                    insights.append(f"Data quality verified at {audit['quality_score']}% with 0 missing values or duplicates.")

            cleaner_task.status = "completed"
            cleaner_task.progress = 100
            cleaner_task.duration_ms = int((time.perf_counter() - t0) * 1000)
            cleaner_task.output_summary = cleaner_summary
            cleaner_task.completed_at = datetime.now(timezone.utc)
            self._log(db, workspace_id, run_id, data_cleaner_agent.name, cleaner_summary, task_id=cleaner_task.id)
        except Exception as exc:
            cleaner_task.status = "failed"
            cleaner_task.error_message = str(exc)
            self._log(db, workspace_id, run_id, data_cleaner_agent.name, f"Failed: {exc}", task_id=cleaner_task.id, level="ERROR")

        # Step 2: Query Writer Agent (with retry on SQL error)
        query_task = AgentTask(
            workspace_id=workspace_id,
            session_id=session.id,
            run_id=run_id,
            agent_name=query_writer_agent.name,
            task_description="Generating and executing read-only analytical SQL",
            status="processing",
            progress=40,
            depends_on_task_id=cleaner_task.id,
        )
        db.add(query_task)
        db.flush()
        created_tasks.append(query_task)

        t0 = time.perf_counter()
        try:
            gen = query_writer_agent.generate_sql(working_dataset, prompt)
            sql_text = gen["sql"]
            try:
                exec_res = query_writer_agent.execute_sql(working_dataset, sql_text, row_limit=100)
            except Exception:
                # Retry once with deterministic fallback SQL
                query_task.retry_count += 1
                df_tmp = load_dataframe(working_dataset.file_path)
                fallback_sql, _ = query_writer_agent._heuristic_sql(prompt, df_tmp, gen["table_name"])
                sql_text = fallback_sql
                exec_res = query_writer_agent.execute_sql(working_dataset, sql_text, row_limit=100)

            table_result = {
                "columns": exec_res["columns"],
                "rows": exec_res["rows"],
            }
            query_summary = f"Executed SELECT returning {exec_res['row_count']} row(s) in {exec_res['duration_ms']}ms"
            query_task.status = "completed"
            query_task.progress = 100
            query_task.duration_ms = int((time.perf_counter() - t0) * 1000)
            query_task.output_summary = query_summary
            query_task.completed_at = datetime.now(timezone.utc)
            self._log(db, workspace_id, run_id, query_writer_agent.name, query_summary, task_id=query_task.id)
        except Exception as exc:
            query_task.status = "failed"
            query_task.error_message = str(exc)
            self._log(db, workspace_id, run_id, query_writer_agent.name, f"Failed: {exc}", task_id=query_task.id, level="ERROR")

        # Step 3: Visualization Agent
        viz_task = AgentTask(
            workspace_id=workspace_id,
            session_id=session.id,
            run_id=run_id,
            agent_name=visualization_agent.name,
            task_description="Analyzing query results and generating chart configuration",
            status="processing",
            progress=50,
            depends_on_task_id=query_task.id,
        )
        db.add(viz_task)
        db.flush()
        created_tasks.append(viz_task)

        t0 = time.perf_counter()
        try:
            viz_out = visualization_agent.generate(working_dataset)
            primary_chart = viz_out.get("primary_chart", {})
            chart_result = {
                "title": primary_chart.get("title"),
                "chart_type": primary_chart.get("chart_type", "bar"),
                "x_key": primary_chart.get("x_key"),
                "y_key": primary_chart.get("y_key"),
                "data": primary_chart.get("data", []),
                "explanation": viz_out.get("trend_explanation", ""),
            }
            insights.extend(viz_out.get("patterns", []))
            viz_summary = f"Built {chart_result['chart_type']} chart ({len(chart_result['data'])} points)"
            viz_task.status = "completed"
            viz_task.progress = 100
            viz_task.duration_ms = int((time.perf_counter() - t0) * 1000)
            viz_task.output_summary = viz_summary
            viz_task.completed_at = datetime.now(timezone.utc)
            self._log(db, workspace_id, run_id, visualization_agent.name, viz_summary, task_id=viz_task.id)
        except Exception as exc:
            viz_task.status = "failed"
            viz_task.error_message = str(exc)
            self._log(db, workspace_id, run_id, visualization_agent.name, f"Failed: {exc}", task_id=viz_task.id, level="ERROR")

        # Step 4: Report Writer Agent (if requested, or prepare summary)
        report_task = AgentTask(
            workspace_id=workspace_id,
            session_id=session.id,
            run_id=run_id,
            agent_name=report_writer_agent.name,
            task_description="Compiling executive brief & downloadable PDF/CSV" if plan["report"] else "Standing by for executive report export",
            status="processing" if plan["report"] else "completed",
            progress=50 if plan["report"] else 100,
            depends_on_task_id=viz_task.id,
        )
        db.add(report_task)
        db.flush()
        created_tasks.append(report_task)

        t0 = time.perf_counter()
        if plan["report"]:
            try:
                rep = report_writer_agent.generate(
                    db=db,
                    dataset=working_dataset,
                    title=f"AI Report: {prompt[:60]}",
                    session_id=session.id,
                    is_demo=working_dataset.is_demo,
                )
                report_id = rep.id
                report_summary = f"Compiled Report #{rep.id} (PDF & CSV ready)"
                report_task.status = "completed"
                report_task.progress = 100
                report_task.duration_ms = int((time.perf_counter() - t0) * 1000)
                report_task.output_summary = report_summary
                report_task.completed_at = datetime.now(timezone.utc)
                self._log(db, workspace_id, run_id, report_writer_agent.name, report_summary, task_id=report_task.id)
                insights.append(f"Generated downloadable executive PDF & CSV report (#{rep.id}).")
            except Exception as exc:
                report_task.status = "failed"
                report_task.error_message = str(exc)
                self._log(db, workspace_id, run_id, report_writer_agent.name, f"Failed: {exc}", task_id=report_task.id, level="ERROR")
        else:
            report_task.output_summary = "Ready to generate full PDF/CSV brief on request"
            report_task.completed_at = datetime.now(timezone.utc)

        # Synthesize final grounded narrative
        llm_mode = llm_service.get_status()["mode"]
        top_row_preview = (table_result.get("rows") or [])[:3] if table_result else []
        sys_p = (
            "You are DataPilot AI's Orchestrator Agent. Summarize the analytical findings concisely in 2-4 sentences "
            "using ONLY the verified metrics and SQL rows provided. Never invent numbers."
        )
        usr_p = (
            f"User question: {prompt}\n"
            f"Dataset: {working_dataset.name} ({working_dataset.row_count} rows)\n"
            f"Insights: {insights}\n"
            f"Top SQL rows: {top_row_preview}"
        )
        llm_narrative, used_mode = llm_service.invoke_text(sys_p, usr_p)

        if llm_narrative:
            final_narrative = llm_narrative
        else:
            mode_tag = " [Demo AI Mode — deterministic Pandas & SQL results]" if llm_mode == "demo" else ""
            row_cnt = len(table_result["rows"]) if table_result else 0
            final_narrative = (
                f"Completed multi-agent analysis on '{working_dataset.name}' ({working_dataset.row_count:,} rows). "
                f"Query Writer returned {row_cnt} result row(s). "
                + (insights[0] if insights else "")
                + mode_tag
            )

        orch_task.status = "completed"
        orch_task.progress = 100
        orch_task.duration_ms = int((time.perf_counter() - orch_start) * 1000)
        orch_task.output_summary = f"Completed pipeline {run_id} in {orch_task.duration_ms}ms"
        orch_task.completed_at = datetime.now(timezone.utc)
        self._log(db, workspace_id, run_id, self.name, f"Pipeline {run_id} completed successfully.", task_id=orch_task.id)

        artifact = {
            "run_id": run_id,
            "mode": used_mode,
            "insights": insights,
            "sql": sql_text,
            "table": table_result,
            "chart": chart_result,
            "report_id": report_id,
        }
        messages.append({
            "role": "assistant",
            "content": final_narrative,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "artifact": artifact,
        })

        session.messages_json = messages
        session.summary = final_narrative[:240]
        session.status = "completed"
        db.commit()
        db.refresh(session)

        return {
            "session_id": session.id,
            "run_id": run_id,
            "messages": messages,
            "result": artifact,
            "agent_tasks": [
                {
                    "id": t.id,
                    "run_id": t.run_id,
                    "agent_name": t.agent_name,
                    "task_description": t.task_description,
                    "status": t.status,
                    "progress": t.progress,
                    "duration_ms": t.duration_ms,
                    "output_summary": t.output_summary,
                }
                for t in created_tasks
            ],
        }


orchestrator_agent = OrchestratorAgent()
