import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Eye, FileSpreadsheet, Search, Trash2, Upload, Wand2 } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, ConfirmModal, EmptyState, LoadingState, StatusBadge } from '../components/ui/Common';

export default function DatasetsPage() {
  const { activeWorkspaceId } = useWorkspace();
  const [searchParams] = useSearchParams();
  const [datasets, setDatasets] = useState([]);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [formatFilter, setFormatFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [previewDataset, setPreviewDataset] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState(null);

  const loadDatasets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/datasets', { params: { workspace_id: activeWorkspaceId } });
      setDatasets(res.data || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to fetch datasets.'));
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  const handlePreview = async (ds) => {
    setPreviewDataset(ds);
    try {
      const res = await api.get(`/datasets/${ds.id}/preview`, { params: { limit: 15 } });
      setPreviewData(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load dataset preview.'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/datasets/${deleteTarget.id}`);
      if (previewDataset?.id === deleteTarget.id) {
        setPreviewDataset(null);
        setPreviewData(null);
      }
      setDeleteTarget(null);
      await loadDatasets();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to delete dataset.'));
    }
  };

  const filtered = datasets.filter((d) => {
    const matchesSearch =
      !search.trim() || d.name.toLowerCase().includes(search.trim().toLowerCase());
    const matchesFmt =
      formatFilter === 'all' || (d.file_format || '').toLowerCase() === formatFilter;
    return matchesSearch && matchesFmt;
  });

  if (loading && datasets.length === 0) {
    return <LoadingState label="Loading workspace datasets..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      {/* Search & Filter Toolbar */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-on-surface-variant absolute left-3 top-2.5" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search datasets by name..."
              className="w-full pl-9 pr-3 py-1.5 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            />
          </div>
          <select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value)}
            aria-label="Filter by format"
            className="px-3 py-1.5 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
          >
            <option value="all">All Formats</option>
            <option value="csv">CSV</option>
            <option value="xlsx">XLSX</option>
            <option value="xls">XLS</option>
          </select>
        </div>

        <Link
          to="/upload"
          className="inline-flex items-center gap-2 px-4 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Dataset</span>
        </Link>
      </section>

      {filtered.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="No Matching Datasets"
          description="Upload a CSV or Excel dataset, or adjust your search/format filter."
          action={
            <Link
              to="/upload"
              className="px-4 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md"
            >
              Upload Dataset
            </Link>
          }
        />
      ) : (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-4 py-3 font-label text-label-md text-on-surface-variant">Dataset Name</th>
                  <th className="px-4 py-3 font-label text-label-md text-on-surface-variant">Format</th>
                  <th className="px-4 py-3 font-label text-label-md text-on-surface-variant">Rows × Cols</th>
                  <th className="px-4 py-3 font-label text-label-md text-on-surface-variant">Quality Score</th>
                  <th className="px-4 py-3 font-label text-label-md text-on-surface-variant">Uploaded</th>
                  <th className="px-4 py-3 font-label text-label-md text-on-surface-variant">Origin</th>
                  <th className="px-4 py-3 font-label text-label-md text-on-surface-variant text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {filtered.map((ds) => (
                  <tr key={ds.id} className="hover:bg-surface-container-low">
                    <td className="px-4 py-3">
                      <div className="flex flex-col">
                        <span className="font-title text-title-sm text-on-surface">{ds.name}</span>
                        {ds.is_cleaned_version && (
                          <span className="font-body text-body-sm text-green">
                            Cleaned Version v{ds.version_number}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-mono-sm uppercase">{ds.file_format}</td>
                    <td className="px-4 py-3 font-mono text-mono-sm tabular-nums">
                      {ds.row_count?.toLocaleString()} × {ds.column_count}
                    </td>
                    <td className="px-4 py-3 font-label text-label-md text-green tabular-nums">
                      {Number(ds.quality_score || 0).toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm text-on-surface-variant">
                      {new Date(ds.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={ds.is_demo ? 'demo' : 'completed'}>
                        {ds.is_demo ? 'Demo Sample' : 'Actual'}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handlePreview(ds)}
                          title="Preview dataset"
                          className="p-1.5 rounded border border-outline-variant text-on-surface-variant hover:text-secondary hover:border-secondary"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <Link
                          to={`/cleaning?dataset=${ds.id}`}
                          title="Clean dataset"
                          className="p-1.5 rounded border border-outline-variant text-on-surface-variant hover:text-orange hover:border-orange"
                        >
                          <Wand2 className="w-4 h-4" />
                        </Link>
                        <a
                          href={`${api.defaults.baseURL}/datasets/${ds.id}/download`}
                          title="Download original/cleaned file"
                          className="p-1.5 rounded border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ds)}
                          title="Delete dataset"
                          className="p-1.5 rounded border border-outline-variant text-on-surface-variant hover:text-error hover:border-error"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Preview Drawer / Section */}
      {previewDataset && previewData && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
          <header className="flex items-center justify-between">
            <div>
              <h3 className="font-title text-title-md text-on-surface">
                Preview: {previewDataset.name}
              </h3>
              <p className="font-body text-body-sm text-on-surface-variant">
                First {previewData.rows?.length || 0} rows
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreviewDataset(null);
                setPreviewData(null);
              }}
              className="px-3 py-1 rounded border border-outline-variant font-label text-label-md text-on-surface-variant hover:bg-surface-container-low"
            >
              Close Preview
            </button>
          </header>
          <div className="overflow-x-auto border border-outline-variant rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  {(previewData.columns || []).map((c) => (
                    <th key={c.column_name} className="px-3 py-2 font-label text-label-md text-on-surface-variant">
                      {c.column_name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {(previewData.rows || []).map((row, idx) => (
                  <tr key={idx}>
                    {(previewData.columns || []).map((c) => (
                      <td key={c.column_name} className="px-3 py-2 font-mono text-mono-sm whitespace-nowrap">
                        {row[c.column_name] ?? 'NULL'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Dataset"
        description={`Are you sure you want to delete "${deleteTarget?.name}"? Associated metadata and query history references will be removed.`}
        confirmLabel="Delete Dataset"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
