import React, { useEffect, useState, useCallback } from 'react';
import { Bolt, Download, Play, ShieldCheck, Sparkles } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, StatusBadge } from '../components/ui/Common';

export default function SqlStudioPage() {
  const { activeWorkspaceId } = useWorkspace();
  const [datasets, setDatasets] = useState([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [nlPrompt, setNlPrompt] = useState('Show the top 10 products by revenue');
  const [sqlText, setSqlText] = useState('SELECT * FROM dataset LIMIT 20;');
  const [generating, setGenerating] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [execMeta, setExecMeta] = useState(null);
  const [results, setResults] = useState({ columns: [], rows: [] });
  const [history, setHistory] = useState([]);
  const [error, setError] = useState(null);

  const loadStudioData = useCallback(async () => {
    try {
      const [dsRes, histRes] = await Promise.all([
        api.get('/datasets', { params: { workspace_id: activeWorkspaceId } }),
        api.get('/sql/history', { params: { workspace_id: activeWorkspaceId } }),
      ]);
      const list = dsRes.data || [];
      setDatasets(list);
      if (list.length > 0 && !selectedDatasetId) {
        setSelectedDatasetId(String(list[0].id));
      }
      setHistory(histRes.data || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load SQL Studio.'));
    }
  }, [activeWorkspaceId, selectedDatasetId]);

  useEffect(() => {
    loadStudioData();
  }, [loadStudioData]);

  const handleGenerateSql = async () => {
    if (!selectedDatasetId || !nlPrompt.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await api.post('/sql/generate', {
        workspace_id: activeWorkspaceId,
        dataset_id: Number(selectedDatasetId),
        prompt: nlPrompt.trim(),
      });
      setSqlText(res.data.sql);
      setExecMeta({
        status: 'generated',
        mode: res.data.mode,
        explanation: res.data.explanation,
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'SQL generation failed.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleExecuteSql = async () => {
    if (!selectedDatasetId || !sqlText.trim()) return;
    setExecuting(true);
    setError(null);
    try {
      const res = await api.post('/sql/execute', {
        workspace_id: activeWorkspaceId,
        dataset_id: Number(selectedDatasetId),
        sql: sqlText.trim(),
        natural_language_prompt: nlPrompt.trim() || null,
      });
      setResults({ columns: res.data.columns || [], rows: res.data.rows || [] });
      setExecMeta({
        status: 'succeeded',
        duration_ms: res.data.duration_ms,
        row_count: res.data.row_count,
      });
      await loadStudioData();
    } catch (err) {
      setExecMeta({ status: 'failed' });
      setError(getApiErrorMessage(err, 'SQL execution failed.'));
    } finally {
      setExecuting(false);
    }
  };

  const handleExportCsv = () => {
    if (!results.columns.length) return;
    const escapeCell = (val) => {
      const s = val === null || val === undefined ? '' : String(val);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csvLines = [
      results.columns.map(escapeCell).join(','),
      ...results.rows.map((r) => results.columns.map((c) => escapeCell(r[c])).join(',')),
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sql_query_results.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      {/* Natural Language to SQL Bar */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <select
          aria-label="Select dataset for SQL"
          value={selectedDatasetId}
          onChange={(e) => setSelectedDatasetId(e.target.value)}
          className="px-3 py-2 rounded border border-outline-variant bg-surface font-title text-title-sm text-on-surface focus:outline-none focus:border-secondary lg:w-64"
        >
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2.5 flex-1">
          <span className="w-9 h-9 rounded bg-purple-container text-purple inline-flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </span>
          <input
            type="text"
            value={nlPrompt}
            onChange={(e) => setNlPrompt(e.target.value)}
            placeholder="Ask in plain English (e.g., 'Show the top 10 products by revenue')"
            className="flex-1 bg-surface border border-outline-variant rounded px-3.5 py-2 text-body-md text-on-surface focus:outline-none focus:border-secondary"
          />
        </div>
        <button
          type="button"
          onClick={handleGenerateSql}
          disabled={generating || !selectedDatasetId}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-lg transition-colors disabled:opacity-60 shrink-0"
        >
          <Bolt className="w-4 h-4" />
          <span>{generating ? 'Generating...' : 'Generate SQL'}</span>
        </button>
      </section>

      {/* SQL Editor + Query History */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <article className="lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden flex flex-col">
          <header className="px-4 py-3 border-b border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="font-title text-title-sm text-on-surface">
                Read-Only SQL Query Editor
              </span>
              <span className="inline-flex items-center gap-1 font-label text-label-sm text-green bg-green-container px-2 py-0.5 rounded-full">
                <ShieldCheck className="w-3.5 h-3.5" />
                SELECT Only
              </span>
              {execMeta?.status === 'succeeded' && (
                <StatusBadge status="succeeded">
                  Succeeded • {execMeta.duration_ms}ms
                </StatusBadge>
              )}
              {execMeta?.status === 'failed' && <StatusBadge status="failed">Failed</StatusBadge>}
            </div>
            <button
              type="button"
              onClick={handleExecuteSql}
              disabled={executing || !selectedDatasetId}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              <span>{executing ? 'Executing...' : 'Execute Query'}</span>
            </button>
          </header>

          <textarea
            value={sqlText}
            onChange={(e) => setSqlText(e.target.value)}
            rows={9}
            spellCheck={false}
            aria-label="SQL editor"
            className="w-full bg-primary text-white p-5 font-mono text-mono-md leading-relaxed focus:outline-none resize-y"
          />
          {execMeta?.explanation && (
            <div className="px-4 py-2.5 bg-surface border-t border-outline-variant font-body text-body-sm text-on-surface-variant">
              <strong>Query Writer Agent:</strong> {execMeta.explanation}
            </div>
          )}
        </article>

        {/* Query History */}
        <article className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3 max-h-[380px]">
          <h2 className="font-title text-title-md text-on-surface">Query History</h2>
          <div className="flex flex-col gap-2.5 overflow-y-auto flex-1">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSqlText(item.executed_sql || item.generated_sql || '');
                  if (item.natural_language_prompt) setNlPrompt(item.natural_language_prompt);
                  if (item.dataset_id) setSelectedDatasetId(String(item.dataset_id));
                }}
                className="text-left p-3 rounded border border-outline-variant bg-surface hover:border-secondary transition-colors flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-title-sm text-on-surface truncate">
                    {item.natural_language_prompt || 'Custom SQL Query'}
                  </span>
                  <span
                    className={`font-mono text-mono-sm shrink-0 ${
                      item.execution_status === 'succeeded' ? 'text-green' : 'text-error'
                    }`}
                  >
                    {item.duration_ms}ms
                  </span>
                </div>
                <span className="font-mono text-mono-sm text-on-surface-variant truncate">
                  {item.executed_sql || item.generated_sql}
                </span>
              </button>
            ))}
            {history.length === 0 && (
              <p className="text-body-sm text-on-surface-variant py-6 text-center">
                No executed queries yet.
              </p>
            )}
          </div>
        </article>
      </section>

      {/* Results Table */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-4">
        <header className="flex items-center justify-between">
          <h2 className="font-title text-title-md text-on-surface">
            Query Results ({results.rows.length} rows)
          </h2>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={results.rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant font-label text-label-md text-primary hover:bg-surface-container-low disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </header>

        {results.columns.length > 0 ? (
          <div className="overflow-x-auto border border-outline-variant rounded-lg max-h-96">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant sticky top-0">
                <tr>
                  {results.columns.map((col) => (
                    <th
                      key={col}
                      className="px-4 py-3 font-label text-label-md text-on-surface-variant whitespace-nowrap"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {results.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-surface-container-low">
                    {results.columns.map((col) => (
                      <td key={col} className="px-4 py-2.5 font-mono text-mono-sm whitespace-nowrap">
                        {row[col] === null || row[col] === undefined ? 'NULL' : String(row[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-10 text-center text-body-md text-on-surface-variant border border-dashed border-outline-variant rounded-lg">
            Click <strong>Generate SQL</strong> or write a read-only <code>SELECT</code> query and click <strong>Execute Query</strong>.
          </div>
        )}
      </section>
    </div>
  );
}
