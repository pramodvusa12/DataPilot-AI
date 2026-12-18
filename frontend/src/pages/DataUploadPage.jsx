import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  CloudUpload,
  FileSpreadsheet,
  FolderOpen,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, StatusBadge } from '../components/ui/Common';

export default function DataUploadPage() {
  const { activeWorkspaceId } = useWorkspace();
  const fileInputRef = useRef(null);

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [activeDataset, setActiveDataset] = useState(null);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    async function loadLatest() {
      try {
        const res = await api.get('/datasets', { params: { workspace_id: activeWorkspaceId } });
        if (res.data?.length > 0) {
          await selectDatasetPreview(res.data[0]);
        }
      } catch {
        // Ignore on initial load
      }
    }
    loadLatest();
  }, [activeWorkspaceId]);

  const selectDatasetPreview = async (ds) => {
    setActiveDataset(ds);
    try {
      const prevRes = await api.get(`/datasets/${ds.id}/preview`, { params: { limit: 15 } });
      setPreview(prevRes.data);
    } catch (err) {
      setPreview(null);
      const status = err?.response?.status;
      if (status === 404) {
        setError(
          `Dataset "${ds.name}" metadata exists in the database, but its physical file is missing from storage. Please re-upload the file below.`
        );
      } else {
        setError(getApiErrorMessage(err, 'Failed to load dataset preview.'));
      }
    }
  };

  const handleUploadFile = async (file) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['csv', 'xlsx', 'xls'].includes(ext)) {
      setError('Unsupported file format. Please upload a .CSV, .XLSX, or .XLS file.');
      return;
    }
    if (file.size === 0) {
      setError('Selected file is empty. Please choose a non-empty dataset.');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError('File exceeds the 100 MB upload limit.');
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setUploading(true);
    setProgress(10);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('workspace_id', String(activeWorkspaceId));

      const res = await api.post('/datasets/upload', formData, {
        onUploadProgress: (evt) => {
          if (evt.total) {
            setProgress(Math.min(95, Math.round((evt.loaded * 100) / evt.total)));
          }
        },
      });
      setProgress(100);
      setSuccessMsg(
        `Uploaded "${res.data.name}" (${res.data.row_count.toLocaleString()} rows, ${res.data.column_count} columns). Original file preserved.`
      );
      await selectDatasetPreview(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Dataset upload failed.'));
      setProgress(0);
    } finally {
      setUploading(false);
    }
  };

  const formatBytes = (bytes) => {
    if (!bytes) return '0 B';
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
  };

  return (
    <div className="flex flex-col gap-6">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {successMsg && (
        <AlertBanner type="success" message={successMsg} onClose={() => setSuccessMsg(null)} />
      )}

      {/* Drag & Drop Zone + Active Dataset Metadata */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <article
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) handleUploadFile(dropped);
          }}
          className={`lg:col-span-7 bg-surface-container-lowest border-2 border-dashed rounded-lg p-8 flex flex-col items-center justify-center text-center gap-4 transition-colors ${
            dragActive ? 'border-secondary bg-primary-container/20' : 'border-secondary/40 hover:border-secondary'
          }`}
        >
          <span className="w-12 h-12 rounded-lg bg-primary-container text-primary inline-flex items-center justify-center">
            <CloudUpload className="w-7 h-7" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="font-title text-title-lg text-on-surface">
              Drag and drop your CSV or Excel dataset
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Supports .CSV, .XLSX, and .XLS workbooks up to 100 MB per file. Original files are preserved intact.
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = '';
              if (selected) handleUploadFile(selected);
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-secondary text-white hover:bg-primary font-label text-label-lg transition-colors disabled:opacity-60"
          >
            <FolderOpen className="w-4 h-4" />
            <span>{uploading ? `Uploading (${progress}%)...` : 'Browse Files'}</span>
          </button>
          <div className="flex items-center gap-2 pt-1">
            <span className="font-mono text-mono-sm bg-surface-container-low text-on-surface-variant px-2.5 py-0.5 rounded">
              CSV
            </span>
            <span className="font-mono text-mono-sm bg-surface-container-low text-on-surface-variant px-2.5 py-0.5 rounded">
              XLSX
            </span>
            <span className="font-mono text-mono-sm bg-surface-container-low text-on-surface-variant px-2.5 py-0.5 rounded">
              XLS
            </span>
          </div>
        </article>

        {/* Active Dataset Summary */}
        <article className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col justify-between gap-4">
          {activeDataset ? (
            <>
              <div className="flex flex-col gap-3">
                <header className="flex items-center justify-between">
                  <h2 className="font-title text-title-md text-on-surface">Active Dataset</h2>
                  <StatusBadge status={activeDataset.is_demo ? 'demo' : 'ready'}>
                    {activeDataset.is_demo ? 'Demo Sample' : 'Uploaded'}
                  </StatusBadge>
                </header>
                <div className="p-3.5 rounded bg-surface border border-outline-variant flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-title-sm text-on-surface truncate flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-secondary shrink-0" />
                      {activeDataset.name}
                    </span>
                    <span className="font-label text-label-md text-green inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {uploading ? `${progress}%` : 'Ready'}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface-container-low overflow-hidden">
                    <div
                      className="h-full bg-green rounded-full transition-all"
                      style={{ width: `${uploading ? progress : 100}%` }}
                    />
                  </div>
                  <span className="font-body text-body-sm text-on-surface-variant tabular-nums">
                    {formatBytes(activeDataset.file_size_bytes)} • {activeDataset.file_format?.toUpperCase()} • Quality Score {Number(activeDataset.quality_score || 0).toFixed(1)}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded bg-surface border border-outline-variant">
                    <span className="font-body text-body-sm text-on-surface-variant">Rows</span>
                    <p className="font-title text-title-lg text-on-surface tabular-nums">
                      {activeDataset.row_count?.toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 rounded bg-surface border border-outline-variant">
                    <span className="font-body text-body-sm text-on-surface-variant">Columns</span>
                    <p className="font-title text-title-lg text-on-surface tabular-nums">
                      {activeDataset.column_count}
                    </p>
                  </div>
                  <div className="p-3 rounded bg-surface border border-outline-variant">
                    <span className="font-body text-body-sm text-on-surface-variant">Missing</span>
                    <p className="font-title text-title-lg text-orange tabular-nums">
                      {activeDataset.missing_count?.toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-outline-variant">
                <Link
                  to={`/cleaning?dataset=${activeDataset.id}`}
                  className="flex-1 text-center px-3 py-2 rounded border border-outline-variant font-label text-label-md text-primary hover:bg-surface-container-low inline-flex items-center justify-center gap-1.5"
                >
                  <Wand2 className="w-4 h-4" />
                  Clean Dataset
                </Link>
                <Link
                  to="/analyst"
                  className="flex-1 text-center px-3 py-2 rounded bg-secondary text-white font-label text-label-md hover:bg-primary inline-flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  Analyze with AI
                </Link>
              </div>
            </>
          ) : (
            <div className="my-auto text-center text-body-md text-on-surface-variant py-8">
              Upload a CSV or XLSX file to inspect schema and preview rows.
            </div>
          )}
        </article>
      </section>

      {/* Dataset Schema & Preview Table */}
      {preview && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-title text-title-lg text-on-surface">
                Dataset Schema &amp; Sample Records
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Showing first {preview.rows?.length || 0} rows of {activeDataset?.name} with inferred Pandas types and missing-value indicators
              </p>
            </div>
            <StatusBadge status={activeDataset?.missing_count > 0 ? 'warning' : 'completed'}>
              {activeDataset?.missing_count || 0} missing cell(s)
            </StatusBadge>
          </header>

          <div className="overflow-x-auto border border-outline-variant rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  {(preview.columns || []).map((col) => (
                    <th key={col.column_name} className="px-4 py-3 align-top whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        <span className="font-title text-title-sm text-on-surface">{col.column_name}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-mono-sm text-secondary">{col.data_type}</span>
                          <span
                            className={`font-label text-label-sm ${
                              col.null_count > 0 ? 'text-orange' : 'text-green'
                            }`}
                          >
                            {col.null_count} nulls
                          </span>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {(preview.rows || []).map((row, idx) => (
                  <tr key={idx} className="hover:bg-surface-container-low">
                    {(preview.columns || []).map((col) => {
                      const val = row[col.column_name];
                      const isNull = val === null || val === undefined || val === '';
                      return (
                        <td
                          key={col.column_name}
                          className="px-4 py-2.5 font-mono text-mono-sm whitespace-nowrap"
                        >
                          {isNull ? (
                            <span className="text-orange bg-orange-container px-1.5 py-0.5 rounded">
                              NULL
                            </span>
                          ) : (
                            String(val)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
