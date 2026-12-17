import React, { useEffect, useState, useCallback } from 'react';
import { BarChart3, Download, Sparkles } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, LoadingState, StatusBadge } from '../components/ui/Common';
import SmartChart from '../components/charts/SmartChart';

const CHART_TYPES = [
  { value: 'auto', label: 'AI Recommended' },
  { value: 'bar', label: 'Bar Chart' },
  { value: 'line', label: 'Line Chart' },
  { value: 'area', label: 'Area Chart' },
  { value: 'pie', label: 'Pie Chart' },
  { value: 'scatter', label: 'Scatter Plot' },
  { value: 'histogram', label: 'Histogram' },
];

export default function VisualizationsPage() {
  const { activeWorkspaceId } = useWorkspace();
  const [datasets, setDatasets] = useState([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [columns, setColumns] = useState([]);
  const [chartType, setChartType] = useState('auto');
  const [xAxis, setXAxis] = useState('');
  const [yAxis, setYAxis] = useState('');
  const [aggregation, setAggregation] = useState('sum');
  const [filterColumn, setFilterColumn] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');
  const [vizData, setVizData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadDatasets = useCallback(async () => {
    try {
      const res = await api.get('/datasets', { params: { workspace_id: activeWorkspaceId } });
      const list = res.data || [];
      setDatasets(list);
      if (list.length > 0 && !selectedDatasetId) {
        setSelectedDatasetId(String(list[0].id));
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load datasets.'));
    }
  }, [activeWorkspaceId, selectedDatasetId]);

  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  useEffect(() => {
    if (!selectedDatasetId) return;
    async function loadDatasetMeta() {
      try {
        const res = await api.get(`/datasets/${selectedDatasetId}`);
        const cols = res.data.columns || [];
        setColumns(cols);
        setXAxis('');
        setYAxis('');
        setFilterColumn('');
        setFilterValue('');
      } catch (err) {
        setError(getApiErrorMessage(err, 'Failed to load dataset columns.'));
      }
    }
    loadDatasetMeta();
  }, [selectedDatasetId]);

  const generateCharts = useCallback(async () => {
    if (!selectedDatasetId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.post('/visualizations/generate', {
        workspace_id: activeWorkspaceId,
        dataset_id: Number(selectedDatasetId),
        chart_type: chartType,
        x_axis: xAxis || null,
        y_axis: yAxis || null,
        aggregation,
        filter_column: filterColumn || null,
        filter_value: filterValue || null,
        date_start: dateStart || null,
        date_end: dateEnd || null,
      });
      setVizData(res.data);
      if (!xAxis && res.data?.primary_chart?.x_key) setXAxis(res.data.primary_chart.x_key);
      if (!yAxis && res.data?.primary_chart?.y_key) setYAxis(res.data.primary_chart.y_key);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Visualization Agent failed to build charts.'));
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId, selectedDatasetId, chartType, xAxis, yAxis, aggregation, filterColumn, filterValue, dateStart, dateEnd]);

  useEffect(() => {
    if (selectedDatasetId) generateCharts();
  }, [selectedDatasetId]);

  const exportChartCsv = () => {
    const rows = vizData?.primary_chart?.data || [];
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const lines = [
      keys.join(','),
      ...rows.map((r) => keys.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'visualization_series.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      {/* Controls Bar */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Dataset</span>
            <select
              value={selectedDatasetId}
              onChange={(e) => setSelectedDatasetId(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Chart Type</span>
            <select
              value={chartType}
              onChange={(e) => setChartType(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              {CHART_TYPES.map((ct) => (
                <option key={ct.value} value={ct.value}>
                  {ct.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">X-Axis</span>
            <select
              value={xAxis}
              onChange={(e) => setXAxis(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              <option value="">Auto-detect</option>
              {columns.map((c) => (
                <option key={c.column_name} value={c.column_name}>
                  {c.column_name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Y-Axis</span>
            <select
              value={yAxis}
              onChange={(e) => setYAxis(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              <option value="">Auto-detect</option>
              {columns.map((c) => (
                <option key={c.column_name} value={c.column_name}>
                  {c.column_name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Aggregation</span>
            <select
              value={aggregation}
              onChange={(e) => setAggregation(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              <option value="sum">SUM</option>
              <option value="mean">AVERAGE</option>
              <option value="count">COUNT</option>
              <option value="max">MAX</option>
            </select>
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={generateCharts}
              disabled={loading || !selectedDatasetId}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span>{loading ? 'Building...' : 'Build Chart'}</span>
            </button>
            <button
              type="button"
              onClick={exportChartCsv}
              disabled={!vizData?.primary_chart?.data?.length}
              title="Export Chart CSV"
              className="px-3 py-2 rounded border border-outline-variant text-primary hover:bg-surface-container-low disabled:opacity-40"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filters & Date Range */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-outline-variant">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Filter Column</span>
            <select
              value={filterColumn}
              onChange={(e) => setFilterColumn(e.target.value)}
              className="px-3 py-1.5 rounded border border-outline-variant bg-surface text-body-sm text-on-surface"
            >
              <option value="">None</option>
              {columns.map((c) => (
                <option key={c.column_name} value={c.column_name}>
                  {c.column_name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Filter Equals / Contains</span>
            <input
              type="text"
              value={filterValue}
              onChange={(e) => setFilterValue(e.target.value)}
              placeholder="e.g., North America"
              className="px-3 py-1.5 rounded border border-outline-variant bg-surface text-body-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Date From</span>
            <input
              type="date"
              value={dateStart}
              onChange={(e) => setDateStart(e.target.value)}
              className="px-3 py-1.5 rounded border border-outline-variant bg-surface text-body-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Date To</span>
            <input
              type="date"
              value={dateEnd}
              onChange={(e) => setDateEnd(e.target.value)}
              className="px-3 py-1.5 rounded border border-outline-variant bg-surface text-body-sm text-on-surface"
            />
          </label>
        </div>
      </section>

      {loading && !vizData ? (
        <LoadingState label="Visualization Agent analyzing patterns and building charts..." />
      ) : vizData ? (
        <>
          {/* KPI Strip */}
          {vizData.kpis?.length > 0 && (
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {vizData.kpis.map((kpi, idx) => (
                <article
                  key={idx}
                  className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 shadow-sm flex items-center justify-between"
                >
                  <div>
                    <span className="font-label text-label-md text-on-surface-variant">{kpi.label}</span>
                    <p className="font-headline text-headline-md text-on-surface tabular-nums mt-0.5">
                      {kpi.value}
                    </p>
                  </div>
                  <StatusBadge status="completed">{kpi.badge || 'Computed'}</StatusBadge>
                </article>
              ))}
            </section>
          )}

          {/* Primary Chart + Secondary Recommended Charts */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <article className="lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
              <header className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-secondary" />
                  <h2 className="font-title text-title-lg text-on-surface">
                    {vizData.primary_chart?.title || 'Primary Chart'}
                  </h2>
                </div>
                <StatusBadge status="ready">
                  Recommended: {vizData.recommended_chart_type?.toUpperCase()}
                </StatusBadge>
              </header>
              <SmartChart
                chartType={vizData.primary_chart?.chart_type}
                data={vizData.primary_chart?.data}
                xKey={vizData.primary_chart?.x_key}
                yKey={vizData.primary_chart?.y_key}
                height={320}
              />
              {vizData.trend_explanation && (
                <p className="font-body text-body-md text-on-surface-variant bg-surface p-3 rounded border border-outline-variant">
                  <strong>Trend &amp; Pattern Analysis:</strong> {vizData.trend_explanation}
                </p>
              )}
            </article>

            <article className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
              <h2 className="font-title text-title-md text-on-surface">
                Distribution &amp; Pattern Insights
              </h2>
              {vizData.secondary_charts?.[0] && (
                <SmartChart
                  chartType={vizData.secondary_charts[0].chart_type}
                  data={vizData.secondary_charts[0].data}
                  xKey={vizData.secondary_charts[0].x_key}
                  yKey={vizData.secondary_charts[0].y_key}
                  height={230}
                />
              )}
              <ul className="list-disc list-inside font-body text-body-sm text-on-surface-variant flex flex-col gap-1.5">
                {(vizData.patterns || []).map((pat, idx) => (
                  <li key={idx}>{pat}</li>
                ))}
              </ul>
            </article>
          </section>

          {/* Additional Multi-Chart Grid */}
          {vizData.secondary_charts?.length > 1 && (
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {vizData.secondary_charts.slice(1).map((ch, idx) => (
                <article
                  key={idx}
                  className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3"
                >
                  <header className="flex items-center justify-between">
                    <h3 className="font-title text-title-md text-on-surface">{ch.title}</h3>
                    <span className="font-label text-label-sm text-cyan bg-cyan-container px-2 py-0.5 rounded-full">
                      {ch.chart_type?.toUpperCase()}
                    </span>
                  </header>
                  <SmartChart
                    chartType={ch.chart_type}
                    data={ch.data}
                    xKey={ch.x_key}
                    yKey={ch.y_key}
                    height={250}
                  />
                </article>
              ))}
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
