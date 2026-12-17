import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, FileText, Plus, Trash2 } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, ConfirmModal, EmptyState, LoadingState, StatusBadge } from '../components/ui/Common';
import SmartChart from '../components/charts/SmartChart';

export default function ReportsPage() {
  const { activeWorkspaceId } = useWorkspace();
  const [searchParams] = useSearchParams();
  const [reports, setReports] = useState([]);
  const [datasets, setDatasets] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [generating, setGenerating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const [repRes, dsRes] = await Promise.all([
        api.get('/reports', { params: { workspace_id: activeWorkspaceId } }),
        api.get('/datasets', { params: { workspace_id: activeWorkspaceId } }),
      ]);
      const repList = repRes.data || [];
      setReports(repList);
      const dsList = dsRes.data || [];
      setDatasets(dsList);
      if (dsList.length > 0 && !selectedDatasetId) {
        setSelectedDatasetId(String(dsList[0].id));
      }

      const paramId = searchParams.get('id');
      if (paramId) {
        const match = repList.find((r) => String(r.id) === paramId);
        if (match) {
          setSelectedReport(match);
          return;
        }
      }
      if (repList.length > 0 && !selectedReport) {
        setSelectedReport(repList[0]);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load reports.'));
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleGenerateReport = async (e) => {
    e.preventDefault();
    if (!selectedDatasetId) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await api.post('/reports/generate', {
        workspace_id: activeWorkspaceId,
        dataset_id: Number(selectedDatasetId),
        title: customTitle.trim() || null,
      });
      setCustomTitle('');
      await loadReports();
      setSelectedReport(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Report generation failed.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteReport = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/reports/${deleteTarget.id}`);
      if (selectedReport?.id === deleteTarget.id) setSelectedReport(null);
      setDeleteTarget(null);
      await loadReports();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to delete report.'));
    }
  };

  if (loading && reports.length === 0) {
    return <LoadingState label="Loading executive reports..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      {/* Generate New Report Bar */}
      <form
        onSubmit={handleGenerateReport}
        className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
      >
        <select
          aria-label="Dataset for report"
          value={selectedDatasetId}
          onChange={(e) => setSelectedDatasetId(e.target.value)}
          className="px-3 py-2 rounded border border-outline-variant bg-surface font-title text-title-sm text-on-surface sm:w-64"
        >
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={customTitle}
          onChange={(e) => setCustomTitle(e.target.value)}
          placeholder="Optional report title (e.g., Q4 Executive Sales Brief)"
          className="flex-1 px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
        />
        <button
          type="submit"
          disabled={generating || !selectedDatasetId}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors disabled:opacity-60 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{generating ? 'Generating PDF & CSV...' : 'Generate Report'}</span>
        </button>
      </form>

      {reports.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No Reports Generated Yet"
          description="Select a dataset above and click Generate Report to compile an 8-section executive brief with PDF & CSV exports."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Reports History */}
          <section className="lg:col-span-4 flex flex-col gap-3">
            <h2 className="font-title text-title-md text-on-surface">
              Report History ({reports.length})
            </h2>
            <div className="flex flex-col gap-3 max-h-[72vh] overflow-y-auto pr-1">
              {reports.map((rep) => {
                const isSelected = selectedReport?.id === rep.id;
                return (
                  <article
                    key={rep.id}
                    onClick={() => setSelectedReport(rep)}
                    className={`cursor-pointer bg-surface-container-lowest rounded-lg p-4 shadow-sm flex flex-col gap-2 transition-colors ${
                      isSelected
                        ? 'border-2 border-secondary'
                        : 'border border-outline-variant hover:border-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={rep.is_demo ? 'demo' : rep.status}>
                        {rep.is_demo ? 'Demo Brief' : rep.status}
                      </StatusBadge>
                      <span className="font-body text-body-sm text-on-surface-variant">
                        {new Date(rep.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <h3 className="font-title text-title-md text-on-surface">{rep.title}</h3>
                    <div className="flex items-center justify-between">
                      <p className="font-body text-body-sm text-on-surface-variant truncate">
                        Source: {rep.dataset_name || `Dataset #${rep.dataset_id}`}
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(rep);
                        }}
                        aria-label={`Delete ${rep.title}`}
                        className="p-1 text-on-surface-variant hover:text-error rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Right Column: Document-Style Report Viewer */}
          <section className="lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden flex flex-col">
            {selectedReport ? (
              <>
                <header className="px-6 py-4 border-b border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-5 h-5 text-primary shrink-0" />
                    <span className="font-title text-title-md text-on-surface truncate">
                      {selectedReport.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <a
                      href={`${api.defaults.baseURL}/reports/${selectedReport.id}/download/csv`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-primary hover:bg-surface-container-low font-label text-label-md transition-colors"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Download CSV</span>
                    </a>
                    <a
                      href={`${api.defaults.baseURL}/reports/${selectedReport.id}/download/pdf`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download PDF</span>
                    </a>
                  </div>
                </header>

                <div className="p-6 sm:p-8 flex flex-col gap-6">
                  {/* 1. Report Title */}
                  <div className="border-b border-outline-variant pb-5 flex flex-col gap-1">
                    <span className="font-label text-label-sm text-secondary uppercase tracking-wider">
                      Compiled by Report Writer Agent
                    </span>
                    <h2 className="font-headline text-headline-lg text-primary">
                      {selectedReport.title}
                    </h2>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Generated {new Date(selectedReport.created_at).toLocaleString()} • Dataset:{' '}
                      {selectedReport.dataset_name || `#${selectedReport.dataset_id}`}
                    </p>
                  </div>

                  {/* 2. Executive Summary */}
                  <div className="flex flex-col gap-2">
                    <h3 className="font-title text-title-lg text-on-surface">1. Executive Summary</h3>
                    <p className="font-body text-body-md text-on-surface-variant leading-relaxed">
                      {selectedReport.executive_summary}
                    </p>
                  </div>

                  {/* 3. Dataset Overview */}
                  {selectedReport.dataset_overview && (
                    <div className="flex flex-col gap-2">
                      <h3 className="font-title text-title-lg text-on-surface">2. Dataset Overview</h3>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded bg-surface border border-outline-variant">
                          <span className="text-body-sm text-on-surface-variant">Rows</span>
                          <p className="font-title text-title-md text-on-surface tabular-nums">
                            {selectedReport.dataset_overview.rows?.toLocaleString()}
                          </p>
                        </div>
                        <div className="p-3 rounded bg-surface border border-outline-variant">
                          <span className="text-body-sm text-on-surface-variant">Columns</span>
                          <p className="font-title text-title-md text-on-surface tabular-nums">
                            {selectedReport.dataset_overview.columns}
                          </p>
                        </div>
                        <div className="p-3 rounded bg-surface border border-outline-variant">
                          <span className="text-body-sm text-on-surface-variant">Quality Score</span>
                          <p className="font-title text-title-md text-green tabular-nums">
                            {selectedReport.dataset_overview.quality_score}%
                          </p>
                        </div>
                        <div className="p-3 rounded bg-surface border border-outline-variant">
                          <span className="text-body-sm text-on-surface-variant">Missing Cells</span>
                          <p className="font-title text-title-md text-orange tabular-nums">
                            {selectedReport.dataset_overview.missing_count}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 4. KPIs */}
                  {selectedReport.kpis?.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h3 className="font-title text-title-lg text-on-surface">3. Key Performance Indicators</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {selectedReport.kpis.map((kpi, idx) => (
                          <div key={idx} className="p-3.5 rounded bg-surface border border-outline-variant">
                            <span className="font-label text-label-md text-on-surface-variant">
                              {kpi.label}
                            </span>
                            <p className="font-headline text-headline-sm text-primary tabular-nums mt-0.5">
                              {kpi.value}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 5. Key Findings */}
                  {selectedReport.findings?.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h3 className="font-title text-title-lg text-on-surface">4. Key Findings</h3>
                      <ul className="list-disc list-inside font-body text-body-md text-on-surface-variant flex flex-col gap-1.5">
                        {selectedReport.findings.map((f, idx) => (
                          <li key={idx}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 6. Charts */}
                  {selectedReport.charts?.length > 0 && (
                    <div className="p-4 rounded-lg bg-surface border border-outline-variant flex flex-col gap-3">
                      <h3 className="font-title text-title-md text-on-surface">
                        5. {selectedReport.charts[0].title || 'Key Visual Breakdown'}
                      </h3>
                      <SmartChart
                        chartType={selectedReport.charts[0].chart_type}
                        data={selectedReport.charts[0].data}
                        xKey={selectedReport.charts[0].x_key}
                        yKey={selectedReport.charts[0].y_key}
                        height={240}
                      />
                    </div>
                  )}

                  {/* 7. Business Recommendations */}
                  {selectedReport.recommendations?.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h3 className="font-title text-title-lg text-on-surface">
                        6. Business Recommendations
                      </h3>
                      <ul className="list-disc list-inside font-body text-body-md text-on-surface-variant flex flex-col gap-1.5">
                        {selectedReport.recommendations.map((rec, idx) => (
                          <li key={idx}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 8. Conclusion */}
                  {selectedReport.conclusion && (
                    <div className="flex flex-col gap-2 pt-3 border-t border-outline-variant">
                      <h3 className="font-title text-title-lg text-on-surface">7. Conclusion</h3>
                      <p className="font-body text-body-md text-on-surface-variant leading-relaxed">
                        {selectedReport.conclusion}
                      </p>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="p-10 text-center text-body-md text-on-surface-variant">
                Select a report from the list to preview it.
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Report"
        description={`Are you sure you want to permanently delete "${deleteTarget?.title}" and its exported PDF/CSV files?`}
        confirmLabel="Delete Report"
        onConfirm={handleDeleteReport}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
