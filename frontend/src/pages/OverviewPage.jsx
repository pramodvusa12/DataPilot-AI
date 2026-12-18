import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  Code2,
  Database,
  FileSpreadsheet,
  FileText,
  MessageSquare,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, KpiCard, LoadingState, StatusBadge } from '../components/ui/Common';
import SmartChart from '../components/charts/SmartChart';

export default function OverviewPage() {
  const { activeWorkspaceId, systemStatus } = useWorkspace();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function loadOverview() {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/workspace/overview', {
          params: { workspace_id: activeWorkspaceId },
        });
        if (!cancelled) setData(res.data);
      } catch (err) {
        if (!cancelled) setError(getApiErrorMessage(err, 'Failed to load dashboard overview.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadOverview();
    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceId]);

  if (loading && !data) {
    return <LoadingState label="Loading DataPilot AI workspace overview..." />;
  }

  const kpis = data?.kpis || {
    total_datasets: 0,
    analyses_completed: 0,
    ai_agents_active: '5 / 5',
    reports_generated: 0,
    demo_datasets: 0,
    actual_datasets: 0,
  };

  const quality = data?.data_quality || {
    overall_score: 0,
    completeness: 0,
    deduplication: 0,
    schema_validity: 0,
    flagged_issues: 0,
  };

  const chartSeries = data?.activity_chart || [];
  const recentDatasets = data?.recent_datasets || [];
  const recentProjects = data?.recent_projects || [];
  const agentPerformance = data?.agent_performance || [];
  const recentReports = data?.recent_reports || [];

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <AlertBanner
          type="error"
          title="Backend Connection Notice"
          message={error}
          onClose={() => setError(null)}
        />
      )}
      {!error && systemStatus.backendConnected && !systemStatus.databaseConnected && (
        <AlertBanner
          type="warning"
          title="Database Unavailable"
          message="Backend API is online, but the TiDB / MySQL database connection is currently unavailable."
        />
      )}

      {/* Welcome Banner */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-headline-lg text-on-surface">
            Welcome to DataPilot AI! Ready to analyze your data?
          </h2>
          <p className="font-body text-body-md text-on-surface-variant">
            Multi-agent orchestration online • {kpis.actual_datasets} user dataset(s) &amp; {kpis.demo_datasets} sample dataset(s) in workspace
            {systemStatus.llmMode === 'demo' && ' • Running in clearly labelled Demo AI Mode'}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/upload"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-surface-container-lowest text-primary border border-outline-variant hover:bg-surface-container-low transition-colors font-label text-label-lg"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Dataset</span>
          </Link>
          <Link
            to="/analyst"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-secondary text-white hover:bg-primary transition-colors font-label text-label-lg"
          >
            <Sparkles className="w-4 h-4" />
            <span>Ask AI Analyst</span>
          </Link>
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        <KpiCard
          title="Total Datasets"
          value={kpis.total_datasets}
          badge={kpis.actual_datasets > 0 ? `${kpis.actual_datasets} Uploaded` : 'Sample Ready'}
          badgeStatus={kpis.actual_datasets > 0 ? 'completed' : 'demo'}
          icon={Database}
          iconTone="primary"
          subtitle={`${kpis.demo_datasets} demo • ${kpis.actual_datasets} actual`}
        />
        <KpiCard
          title="Analyses Completed"
          value={kpis.analyses_completed}
          badge="Orchestrated"
          badgeStatus="completed"
          icon={Activity}
          iconTone="secondary"
          subtitle="Across SQL, Cleaning & AI Analyst"
        />
        <KpiCard
          title="AI Agents Active"
          value={kpis.ai_agents_active}
          badge={systemStatus.llmMode === 'live' ? 'LLM Live' : 'Demo Mode'}
          badgeStatus={systemStatus.llmMode === 'live' ? 'completed' : 'demo'}
          icon={Bot}
          iconTone="purple"
          subtitle="Orchestrator + 4 Specialized Agents"
        />
        <KpiCard
          title="Reports Generated"
          value={kpis.reports_generated}
          badge="PDF & CSV"
          badgeStatus="ready"
          icon={FileText}
          iconTone="cyan"
          subtitle="Executive briefs ready for export"
        />
      </section>

      {/* Middle Row: Analysis Activity Chart + Data Quality Overview & Quick Actions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <article className="lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 shadow-sm flex flex-col gap-4">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h3 className="font-title text-title-lg text-on-surface">
                Analysis Activity &amp; Revenue Overview
              </h3>
              <p className="font-body text-body-sm text-on-surface-variant">
                {data?.activity_chart_source === 'actual'
                  ? 'Computed from live workspace datasets & agent runs'
                  : 'Sample Q4 enterprise revenue & query volume (clearly marked demo data)'}
              </p>
            </div>
            <StatusBadge status={data?.activity_chart_source === 'actual' ? 'completed' : 'demo'}>
              {data?.activity_chart_source === 'actual' ? 'Live Workspace Data' : 'Demo Baseline'}
            </StatusBadge>
          </header>
          <SmartChart
            chartType="bar"
            data={chartSeries}
            xKey="label"
            yKey="primary_value"
            secondaryKey="secondary_value"
            height={250}
          />
        </article>

        <div className="lg:col-span-4 flex flex-col gap-6">
          {/* Data Quality Overview */}
          <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-4">
            <header className="flex items-center justify-between">
              <h3 className="font-title text-title-md text-on-surface">Data Quality Overview</h3>
              <StatusBadge status={quality.overall_score >= 90 ? 'completed' : 'warning'}>
                {quality.overall_score.toFixed(1)}% Score
              </StatusBadge>
            </header>
            <div className="flex flex-col gap-3">
              <div>
                <div className="flex justify-between font-body text-body-sm mb-1">
                  <span className="text-on-surface-variant">Completeness</span>
                  <span className="text-on-surface font-medium tabular-nums">
                    {quality.completeness.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-surface-container-low overflow-hidden">
                  <div
                    className="h-full bg-success rounded-full transition-all"
                    style={{ width: `${Math.min(100, quality.completeness)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between font-body text-body-sm mb-1">
                  <span className="text-on-surface-variant">Deduplication</span>
                  <span className="text-on-surface font-medium tabular-nums">
                    {quality.deduplication.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-surface-container-low overflow-hidden">
                  <div
                    className="h-full bg-secondary rounded-full transition-all"
                    style={{ width: `${Math.min(100, quality.deduplication)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between font-body text-body-sm mb-1">
                  <span className="text-on-surface-variant">Schema Validity</span>
                  <span className="text-on-surface font-medium tabular-nums">
                    {quality.schema_validity.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-surface-container-low overflow-hidden">
                  <div
                    className="h-full bg-warning rounded-full transition-all"
                    style={{ width: `${Math.min(100, quality.schema_validity)}%` }}
                  />
                </div>
              </div>
            </div>
            <Link
              to="/cleaning"
              className="font-label text-label-md text-secondary hover:underline inline-flex items-center gap-1"
            >
              <span>Inspect {quality.flagged_issues} flagged cells/rows</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </article>

          {/* Quick Actions */}
          <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
            <h3 className="font-title text-title-md text-on-surface">Quick Actions</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                to="/analyst"
                className="p-3 rounded border border-outline-variant hover:border-secondary hover:bg-primary-container/40 flex flex-col gap-1.5 transition-colors"
              >
                <MessageSquare className="w-5 h-5 text-secondary" />
                <span className="font-label text-label-md text-on-surface">Ask AI Analyst</span>
              </Link>
              <Link
                to="/sql"
                className="p-3 rounded border border-outline-variant hover:border-secondary hover:bg-primary-container/40 flex flex-col gap-1.5 transition-colors"
              >
                <Code2 className="w-5 h-5 text-purple" />
                <span className="font-label text-label-md text-on-surface">Generate SQL</span>
              </Link>
              <Link
                to="/visualizations"
                className="p-3 rounded border border-outline-variant hover:border-secondary hover:bg-primary-container/40 flex flex-col gap-1.5 transition-colors"
              >
                <BarChart3 className="w-5 h-5 text-cyan" />
                <span className="font-label text-label-md text-on-surface">Build Chart</span>
              </Link>
              <Link
                to="/reports"
                className="p-3 rounded border border-outline-variant hover:border-secondary hover:bg-primary-container/40 flex flex-col gap-1.5 transition-colors"
              >
                <FileText className="w-5 h-5 text-green" />
                <span className="font-label text-label-md text-on-surface">Export Report</span>
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* Bottom Row: Recent Datasets, Agent Performance, Recent Projects & Reports */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Datasets */}
        <article className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <header className="flex items-center justify-between">
            <h3 className="font-title text-title-md text-on-surface">Recent Datasets</h3>
            <Link to="/datasets" className="font-label text-label-md text-secondary hover:underline">
              Manage all
            </Link>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Dataset</th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Rows</th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Quality</th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Origin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {recentDatasets.map((ds) => (
                  <tr key={ds.id} className="hover:bg-surface-container-low transition-colors">
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-secondary shrink-0" />
                        <div className="flex flex-col">
                          <span className="font-title text-title-sm text-on-surface">{ds.name}</span>
                          <span className="font-body text-body-sm text-on-surface-variant">
                            {ds.file_format?.toUpperCase()} • {ds.column_count} cols
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 font-body text-body-md text-on-surface tabular-nums">
                      {ds.row_count?.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 font-label text-label-md text-green tabular-nums">
                      {Number(ds.quality_score || 0).toFixed(1)}%
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={ds.is_demo ? 'demo' : 'completed'}>
                        {ds.is_demo ? 'Demo Sample' : 'Actual Upload'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
                {recentDatasets.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-body-sm text-on-surface-variant">
                      No datasets yet. Upload a CSV or XLSX file to get started.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>

        {/* Agent Performance */}
        <article className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <header className="flex items-center justify-between">
            <h3 className="font-title text-title-md text-on-surface">Agent Performance</h3>
            <Link to="/agents" className="font-label text-label-md text-secondary hover:underline">
              Monitor
            </Link>
          </header>
          <div className="flex flex-col gap-2.5">
            {agentPerformance.map((ag) => (
              <div
                key={ag.agent_name}
                className="flex items-center justify-between p-3 rounded bg-surface border border-outline-variant"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded bg-primary-container text-primary inline-flex items-center justify-center shrink-0">
                    {ag.agent_name.includes('Cleaner') ? (
                      <Wand2 className="w-4 h-4" />
                    ) : ag.agent_name.includes('Query') ? (
                      <Code2 className="w-4 h-4" />
                    ) : ag.agent_name.includes('Visual') ? (
                      <BarChart3 className="w-4 h-4" />
                    ) : ag.agent_name.includes('Report') ? (
                      <FileText className="w-4 h-4" />
                    ) : (
                      <Bot className="w-4 h-4" />
                    )}
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className="font-title text-title-sm text-on-surface truncate">
                      {ag.agent_name}
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant truncate">
                      {ag.total_runs} runs • {ag.last_task || 'Standing by'}
                    </span>
                  </div>
                </div>
                <span className="font-mono text-mono-sm text-green tabular-nums shrink-0">
                  {ag.avg_duration_ms ? `${(ag.avg_duration_ms / 1000).toFixed(2)}s` : `${ag.success_rate}%`}
                </span>
              </div>
            ))}
          </div>
        </article>
      </section>

      {/* Recent Projects & Recent Reports */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
          <header className="flex items-center justify-between">
            <h3 className="font-title text-title-md text-on-surface">Recent Analysis Sessions</h3>
            <Link to="/analyst" className="font-label text-label-md text-secondary hover:underline">
              Open Analyst
            </Link>
          </header>
          <div className="flex flex-col gap-2">
            {recentProjects.map((proj) => (
              <Link
                key={proj.id}
                to={`/analyst?session=${proj.id}`}
                className="p-3 rounded border border-outline-variant bg-surface hover:border-secondary flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-title-sm text-on-surface truncate">{proj.title}</span>
                  <span className="font-body text-body-sm text-on-surface-variant truncate">
                    {proj.summary || 'Multi-agent analytical session'}
                  </span>
                </div>
                <StatusBadge status={proj.status}>{proj.status}</StatusBadge>
              </Link>
            ))}
            {recentProjects.length === 0 && (
              <p className="text-body-sm text-on-surface-variant py-4 text-center">
                No analysis sessions yet. Start one in AI Data Analyst.
              </p>
            )}
          </div>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
          <header className="flex items-center justify-between">
            <h3 className="font-title text-title-md text-on-surface">Recent Reports</h3>
            <Link to="/reports" className="font-label text-label-md text-secondary hover:underline">
              View Reports
            </Link>
          </header>
          <div className="flex flex-col gap-2">
            {recentReports.map((rep) => (
              <Link
                key={rep.id}
                to={`/reports?id=${rep.id}`}
                className="p-3 rounded border border-outline-variant bg-surface hover:border-secondary flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-title-sm text-on-surface truncate">{rep.title}</span>
                  <span className="font-body text-body-sm text-on-surface-variant truncate">
                    {rep.dataset_name || 'Workspace Dataset'} • {new Date(rep.created_at).toLocaleDateString()}
                  </span>
                </div>
                <StatusBadge status={rep.is_demo ? 'demo' : rep.status}>
                  {rep.is_demo ? 'Demo Brief' : rep.status}
                </StatusBadge>
              </Link>
            ))}
            {recentReports.length === 0 && (
              <p className="text-body-sm text-on-surface-variant py-4 text-center">
                No reports generated yet.
              </p>
            )}
          </div>
        </article>
      </section>
    </div>
  );
}
