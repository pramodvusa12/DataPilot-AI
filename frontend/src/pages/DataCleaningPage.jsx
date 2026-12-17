import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Sparkles, Wand2 } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, ConfirmModal, LoadingState, StatusBadge } from '../components/ui/Common';

export default function DataCleaningPage() {
  const { activeWorkspaceId } = useWorkspace();
  const [searchParams] = useSearchParams();
  const [datasets, setDatasets] = useState([]);
  const [selectedId, setSelectedId] = useState(searchParams.get('dataset') || '');
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cleaningAction, setCleaningAction] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [cleanResult, setCleanResult] = useState(null);
  const [fillStrategy, setFillStrategy] = useState('auto');
  const [error, setError] = useState(null);

  const loadDatasets = useCallback(async () => {
    try {
      const res = await api.get('/datasets', { params: { workspace_id: activeWorkspaceId } });
      const list = res.data || [];
      setDatasets(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(String(list[0].id));
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load datasets.'));
    }
  }, [activeWorkspaceId, selectedId]);

  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  const loadAudit = useCallback(async (dsId) => {
    if (!dsId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/cleaning/inspect/${dsId}`);
      setAudit(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to inspect dataset quality.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) loadAudit(selectedId);
  }, [selectedId, loadAudit]);

  const executeCleaning = async (operation, destructive = false) => {
    if (destructive && !confirmState) {
      const descriptions = {
        remove_duplicates: `Remove ${audit?.duplicate_count || 0} duplicate record(s) and save a new cleaned version.`,
        drop_missing: `Drop all rows containing missing values (${audit?.missing_count || 0} null cells detected) and save a new cleaned version.`,
        auto_clean: 'Run full automated Data Cleaner Agent pipeline (deduplicate, standardize headers, fix types, impute missing values) and save as a new cleaned version.',
      };
      setConfirmState({
        operation,
        title: `Confirm ${operation.replace('_', ' ')}`,
        description: descriptions[operation] || 'This operation modifies dataset rows and creates a new versioned dataset.',
      });
      return;
    }

    setConfirmState(null);
    setCleaningAction(operation);
    setError(null);
    try {
      const res = await api.post('/cleaning/apply', {
        dataset_id: Number(selectedId),
        operation,
        fill_strategy: fillStrategy,
      });
      setCleanResult(res.data);
      await loadDatasets();
      if (res.data?.cleaned_dataset?.id) {
        setSelectedId(String(res.data.cleaned_dataset.id));
      } else {
        await loadAudit(selectedId);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Data cleaning operation failed.'));
    } finally {
      setCleaningAction(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {cleanResult && (
        <AlertBanner
          type="success"
          title="Data Cleaner Agent Completed"
          message={`Saved new cleaned version "${cleanResult.cleaned_dataset?.name}" (v${cleanResult.cleaned_dataset?.version_number}). Quality score improved from ${cleanResult.before_quality_score}% to ${cleanResult.after_quality_score}%.`}
          onClose={() => setCleanResult(null)}
        />
      )}

      {/* Dataset Selector & Full Auto Clean */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="font-label text-label-md text-on-surface-variant">Target Dataset:</span>
            <select
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setCleanResult(null);
              }}
              className="px-3 py-2 rounded border border-outline-variant bg-surface font-title text-title-sm text-on-surface focus:outline-none focus:border-secondary"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} (v{d.version_number || 1})
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-label text-label-md text-on-surface-variant">Imputation Strategy:</span>
            <select
              value={fillStrategy}
              onChange={(e) => setFillStrategy(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface font-body text-body-md text-on-surface focus:outline-none focus:border-secondary"
            >
              <option value="auto">Auto (Median / Mode)</option>
              <option value="mean">Mean (Numeric)</option>
              <option value="median">Median (Numeric)</option>
              <option value="mode">Mode (Most Frequent)</option>
              <option value="zero">Zero / &quot;Unknown&quot;</option>
            </select>
          </label>
        </div>
        <button
          type="button"
          disabled={!selectedId || Boolean(cleaningAction)}
          onClick={() => executeCleaning('auto_clean', true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors disabled:opacity-60"
        >
          <Sparkles className="w-4 h-4" />
          <span>{cleaningAction === 'auto_clean' ? 'Cleaning...' : 'Run Full Auto-Clean'}</span>
        </button>
      </section>

      {loading ? (
        <LoadingState label="Data Cleaner Agent inspecting dataset quality..." />
      ) : audit ? (
        <>
          {/* 5 Quality KPI Cards */}
          <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm">
              <span className="font-label text-label-md text-on-surface-variant">Total Rows</span>
              <p className="font-headline text-headline-md text-on-surface tabular-nums mt-1">
                {audit.total_rows?.toLocaleString()}
              </p>
            </article>
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm">
              <span className="font-label text-label-md text-on-surface-variant">Missing Values</span>
              <p className="font-headline text-headline-md text-orange tabular-nums mt-1">
                {audit.missing_count?.toLocaleString()}
              </p>
            </article>
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm">
              <span className="font-label text-label-md text-on-surface-variant">Duplicate Records</span>
              <p className="font-headline text-headline-md text-orange tabular-nums mt-1">
                {audit.duplicate_count?.toLocaleString()}
              </p>
            </article>
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm">
              <span className="font-label text-label-md text-on-surface-variant">Invalid Values</span>
              <p className="font-headline text-headline-md text-error tabular-nums mt-1">
                {audit.invalid_count?.toLocaleString()}
              </p>
            </article>
            <article className="bg-surface-container-lowest border border-green/40 rounded-lg p-4 shadow-sm col-span-2 sm:col-span-1">
              <span className="font-label text-label-md text-on-surface-variant">Data Quality Score</span>
              <p className="font-headline text-headline-md text-green tabular-nums mt-1">
                {Number(audit.quality_score || 0).toFixed(1)}%
              </p>
            </article>
          </section>

          {/* 5 Cleaning Action Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-title text-title-md text-on-surface">Remove Duplicates</h3>
                  <StatusBadge status={audit.duplicate_count > 0 ? 'warning' : 'completed'}>
                    {audit.duplicate_count} rows
                  </StatusBadge>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Deduplicate identical rows and preserve first occurrence.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(cleaningAction)}
                onClick={() => executeCleaning('remove_duplicates', true)}
                className="w-full px-3 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors disabled:opacity-50"
              >
                Remove Duplicates
              </button>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-title text-title-md text-on-surface">Fill Missing Values</h3>
                  <StatusBadge status={audit.missing_count > 0 ? 'warning' : 'completed'}>
                    {audit.missing_count} cells
                  </StatusBadge>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Impute nulls using {fillStrategy} strategy across columns.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(cleaningAction)}
                onClick={() => executeCleaning('fill_missing', false)}
                className="w-full px-3 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors disabled:opacity-50"
              >
                Fill Missing
              </button>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-title text-title-md text-on-surface">Drop Missing Values</h3>
                  <StatusBadge status="error">Destructive</StatusBadge>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Drop rows containing any NULL or empty cell.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(cleaningAction)}
                onClick={() => executeCleaning('drop_missing', true)}
                className="w-full px-3 py-2 rounded border border-error/40 text-error hover:bg-error-container font-label text-label-md transition-colors disabled:opacity-50"
              >
                Drop Missing Rows
              </button>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-title text-title-md text-on-surface">Standardize Columns</h3>
                  <StatusBadge status="ready">Snake Case</StatusBadge>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Normalize SQL-safe snake_case headers and trim whitespace.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(cleaningAction)}
                onClick={() => executeCleaning('standardize_columns', false)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-primary hover:bg-surface-container-low font-label text-label-md transition-colors disabled:opacity-50"
              >
                Standardize
              </button>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-title text-title-md text-on-surface">Fix Data Types</h3>
                  <StatusBadge status={audit.invalid_count > 0 ? 'error' : 'completed'}>
                    {audit.invalid_count} cells
                  </StatusBadge>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Strip currency symbols, coerce numerics, and parse ISO dates.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(cleaningAction)}
                onClick={() => executeCleaning('fix_data_types', false)}
                className="w-full px-3 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors disabled:opacity-50"
              >
                Fix Data Types
              </button>
            </article>
          </section>

          {/* Before & After Comparison */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
              <header className="flex items-center justify-between">
                <h3 className="font-title text-title-md text-on-surface">
                  {cleanResult ? 'Before Cleaning (Previous Version)' : 'Current Dataset Snapshot'}
                </h3>
                <StatusBadge status={audit.missing_count + audit.duplicate_count > 0 ? 'warning' : 'completed'}>
                  {audit.missing_count + audit.duplicate_count > 0 ? 'Issues Detected' : 'Clean'}
                </StatusBadge>
              </header>
              <div className="overflow-x-auto border border-outline-variant rounded">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-container-low border-b border-outline-variant">
                    <tr>
                      {(cleanResult?.before_preview?.columns || audit.preview_columns || []).slice(0, 6).map((c) => (
                        <th key={c} className="px-3 py-2 font-mono text-mono-sm text-on-surface-variant">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {(cleanResult?.before_preview?.rows || audit.preview_rows || []).slice(0, 6).map((r, i) => (
                      <tr key={i}>
                        {(cleanResult?.before_preview?.columns || audit.preview_columns || []).slice(0, 6).map((c) => (
                          <td key={c} className="px-3 py-2 font-mono text-mono-sm">
                            {r[c] === null || r[c] === undefined || r[c] === '' ? (
                              <span className="text-orange bg-orange-container px-1.5 py-0.5 rounded">NULL</span>
                            ) : (
                              String(r[c])
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
              <header className="flex items-center justify-between">
                <h3 className="font-title text-title-md text-on-surface">
                  {cleanResult ? 'After Data Cleaner Agent (New Version)' : 'Detected Column Issues'}
                </h3>
                <StatusBadge status={cleanResult ? 'completed' : 'ready'}>
                  {cleanResult ? `v${cleanResult.cleaned_dataset?.version_number} Saved` : 'Column Audit'}
                </StatusBadge>
              </header>
              {cleanResult ? (
                <div className="flex flex-col gap-3">
                  <div className="p-3 rounded bg-green-container text-on-green-container text-body-sm flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{cleanResult.summary}</span>
                  </div>
                  <div className="overflow-x-auto border border-outline-variant rounded">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-surface-container-low border-b border-outline-variant">
                        <tr>
                          {(cleanResult.after_preview?.columns || []).slice(0, 6).map((c) => (
                            <th key={c} className="px-3 py-2 font-mono text-mono-sm text-on-surface-variant">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant">
                        {(cleanResult.after_preview?.rows || []).slice(0, 6).map((r, i) => (
                          <tr key={i}>
                            {(cleanResult.after_preview?.columns || []).slice(0, 6).map((c) => (
                              <td key={c} className="px-3 py-2 font-mono text-mono-sm">
                                {r[c] === null || r[c] === undefined ? 'NULL' : String(r[c])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
                  {(audit.issues || []).map((issue, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded border border-outline-variant bg-surface flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2">
                        <Wand2 className="w-4 h-4 text-orange shrink-0" />
                        <span className="font-body text-body-sm text-on-surface">{issue.message}</span>
                      </div>
                      <StatusBadge status={issue.severity === 'high' ? 'error' : 'warning'}>
                        {issue.count}
                      </StatusBadge>
                    </div>
                  ))}
                  {(!audit.issues || audit.issues.length === 0) && (
                    <p className="text-body-sm text-green py-6 text-center">
                      No critical data quality issues detected in this dataset.
                    </p>
                  )}
                </div>
              )}
            </article>
          </section>
        </>
      ) : null}

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title}
        description={confirmState?.description}
        confirmLabel="Confirm & Save New Version"
        variant="primary"
        loading={Boolean(cleaningAction)}
        onConfirm={() => executeCleaning(confirmState.operation, false)}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
