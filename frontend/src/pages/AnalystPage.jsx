import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bot,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Terminal,
  Upload,
  XCircle,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, StatusBadge } from '../components/ui/Common';
import SmartChart from '../components/charts/SmartChart';

const SUGGESTED_QUESTIONS = [
  'Analyze my sales data',
  'Find missing values',
  'Identify top-performing products',
  'Generate monthly revenue charts',
  'Analyze customer segments',
  'Generate a business report',
];

export default function AnalystPage() {
  const { activeWorkspaceId, systemStatus } = useWorkspace();
  const [searchParams] = useSearchParams();
  const [datasets, setDatasets] = useState([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [agentSteps, setAgentSteps] = useState([]);
  const [latestArtifact, setLatestArtifact] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const [uploading, setUploading] = useState(false);

  const selectSession = useCallback(async (session) => {
    setActiveSessionId(session.id);
    if (session.dataset_id) setSelectedDatasetId(String(session.dataset_id));
    setMessages(session.messages || []);
    const lastAssistant = [...(session.messages || [])]
      .reverse()
      .find((m) => m.role === 'assistant' && m.artifact);
    setLatestArtifact(lastAssistant?.artifact || null);
    try {
      const tasksRes = await api.get('/agents/tasks', {
        params: { workspace_id: activeWorkspaceId, session_id: session.id },
      });
      setAgentSteps(tasksRes.data || []);
    } catch {
      setAgentSteps([]);
    }
  }, [activeWorkspaceId]);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [dsRes, sessRes] = await Promise.all([
        api.get('/datasets', { params: { workspace_id: activeWorkspaceId } }),
        api.get('/analysis/sessions', { params: { workspace_id: activeWorkspaceId } }),
      ]);
      const dsList = dsRes.data || [];
      setDatasets(dsList);
      if (dsList.length > 0 && !selectedDatasetId) {
        setSelectedDatasetId(String(dsList[0].id));
      }
      const sessList = sessRes.data || [];
      setSessions(sessList);

      const paramSess = searchParams.get('session');
      if (paramSess) {
        const found = sessList.find((s) => String(s.id) === paramSess);
        if (found) {
          selectSession(found);
          return;
        }
      }
      if (sessList.length > 0 && !activeSessionId) {
        selectSession(sessList[0]);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load AI analyst workspace.'));
    }
  }, [activeWorkspaceId, activeSessionId, searchParams, selectedDatasetId, selectSession]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleNewConversation = () => {
    setActiveSessionId(null);
    setMessages([]);
    setLatestArtifact(null);
    setAgentSteps([]);
    setError(null);
  };

  const handleQuickUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('workspace_id', String(activeWorkspaceId));
      const res = await api.post('/datasets/upload', formData);
      await loadWorkspaceData();
      setSelectedDatasetId(String(res.data.id));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Quick dataset upload failed.'));
    } finally {
      setUploading(false);
    }
  };

  const runAnalysis = async (questionText) => {
    const q = (questionText ?? prompt).trim();
    if (!q || running) return;
    if (!selectedDatasetId) {
      setError('Please select or upload a dataset before running analysis.');
      return;
    }

    setError(null);
    setRunning(true);
    if (!questionText) setPrompt('');

    const optimisticUserMsg = {
      role: 'user',
      content: q,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    setAgentSteps([
      { agent_name: 'Orchestrator Agent', status: 'processing', task_description: 'Creating execution plan...', progress: 30 },
      { agent_name: 'Data Cleaner Agent', status: 'idle', task_description: 'Queued for schema & quality check', progress: 0 },
      { agent_name: 'Query Writer Agent', status: 'idle', task_description: 'Queued for SQL synthesis', progress: 0 },
      { agent_name: 'Visualization Agent', status: 'idle', task_description: 'Queued for chart generation', progress: 0 },
      { agent_name: 'Report Writer Agent', status: 'idle', task_description: 'Standing by for executive summary', progress: 0 },
    ]);

    try {
      const res = await api.post('/analysis/run', {
        workspace_id: activeWorkspaceId,
        dataset_id: Number(selectedDatasetId),
        session_id: activeSessionId,
        prompt: q,
      });

      const payload = res.data;
      setActiveSessionId(payload.session_id);
      setMessages(payload.messages || []);
      setAgentSteps(payload.agent_tasks || []);
      setLatestArtifact(payload.result || null);
      await loadWorkspaceData();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Orchestration pipeline failed.'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[calc(100vh-10rem)]">
        {/* Left Panel: Chat History, New Conversation, Dataset Selector */}
        <section className="lg:col-span-3 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm flex flex-col overflow-hidden">
          <div className="p-4 border-b border-outline-variant bg-surface-container-low/50 flex flex-col gap-3">
            <button
              type="button"
              onClick={handleNewConversation}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New Conversation</span>
            </button>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="analyst-dataset"
                  className="font-label text-label-md text-on-surface-variant"
                >
                  Active Dataset
                </label>
                <label className="text-secondary hover:underline font-label text-label-sm cursor-pointer inline-flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    className="hidden"
                    onChange={handleQuickUpload}
                    disabled={uploading}
                  />
                </label>
              </div>
              <select
                id="analyst-dataset"
                value={selectedDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                className="w-full px-3 py-2 rounded bg-surface-container-lowest border border-outline-variant font-title text-title-sm text-on-surface focus:outline-none focus:border-secondary"
              >
                {datasets.length === 0 && <option value="">No datasets available</option>}
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.row_count?.toLocaleString()} rows)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3 flex-1 overflow-y-auto flex flex-col gap-2">
            <span className="font-label text-label-sm text-on-surface-variant uppercase tracking-wider px-1">
              Chat History
            </span>
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => selectSession(s)}
                className={`text-left p-2.5 rounded border transition-colors ${
                  activeSessionId === s.id
                    ? 'border-secondary bg-primary-container/40'
                    : 'border-outline-variant bg-surface hover:border-secondary'
                }`}
              >
                <p className="font-title text-title-sm text-on-surface truncate">{s.title}</p>
                <span className="font-body text-body-sm text-on-surface-variant">
                  {new Date(s.updated_at || s.created_at).toLocaleString()}
                </span>
              </button>
            ))}
            {sessions.length === 0 && (
              <p className="text-body-sm text-on-surface-variant p-3 text-center">
                No conversations yet. Ask a question to launch the Orchestrator.
              </p>
            )}
          </div>
        </section>

        {/* Center Panel: Chat Messages, Tables, Charts & Analytical Findings */}
        <section className="lg:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm flex flex-col justify-between overflow-hidden">
          <div className="px-4 py-3 border-b border-outline-variant bg-surface-container-low/40 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple" />
              <span className="font-title text-title-md text-on-surface">
                Multi-Agent Analytical Workspace
              </span>
            </div>
            <StatusBadge status={systemStatus.llmMode === 'live' ? 'completed' : 'demo'}>
              {systemStatus.llmMode === 'live' ? 'Live LLM + Pandas' : 'Demo AI Mode + Real Pandas/SQL'}
            </StatusBadge>
          </div>

          <div className="p-4 flex-1 overflow-y-auto flex flex-col gap-4 max-h-[65vh]">
            {messages.length === 0 ? (
              <div className="my-auto flex flex-col items-center text-center gap-4 py-8">
                <div className="w-12 h-12 rounded-xl bg-purple-container text-purple flex items-center justify-center">
                  <Bot className="w-6 h-6" />
                </div>
                <div className="flex flex-col gap-1 max-w-md">
                  <h3 className="font-title text-title-lg text-on-surface">
                    Ask DataPilot AI anything about your dataset
                  </h3>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    The Orchestrator plans and dispatches real tasks across the Data Cleaner, Query Writer, Visualization, and Report Writer agents.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 max-w-lg">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => runAnalysis(q)}
                      disabled={running}
                      className="px-3 py-1.5 rounded-full bg-surface border border-outline-variant hover:border-secondary hover:bg-primary-container/40 font-label text-label-md text-on-surface transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) =>
                msg.role === 'user' ? (
                  <div
                    key={idx}
                    className="self-end max-w-[85%] bg-primary text-white rounded-lg rounded-br-sm px-4 py-3"
                  >
                    <p className="font-body text-body-md">{msg.content}</p>
                  </div>
                ) : (
                  <div
                    key={idx}
                    className="self-start w-full bg-surface border border-outline-variant rounded-lg p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded bg-purple-container text-purple inline-flex items-center justify-center">
                          <Sparkles className="w-3.5 h-3.5" />
                        </span>
                        <span className="font-title text-title-sm text-on-surface">
                          DataPilot Orchestrator
                        </span>
                      </div>
                      {msg.artifact?.mode && (
                        <StatusBadge status={msg.artifact.mode === 'live' ? 'completed' : 'demo'}>
                          {msg.artifact.mode === 'live' ? 'Live AI' : 'Demo AI Mode'}
                        </StatusBadge>
                      )}
                    </div>
                    <p className="font-body text-body-md text-on-surface whitespace-pre-line">
                      {msg.content}
                    </p>
                    {msg.artifact?.insights?.length > 0 && (
                      <ul className="list-disc list-inside text-body-sm text-on-surface-variant flex flex-col gap-1">
                        {msg.artifact.insights.map((ins, i) => (
                          <li key={i}>{ins}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              )
            )}

            {/* Latest Analytical Results (Chart + SQL + Table + Report Link) */}
            {latestArtifact && (
              <div className="flex flex-col gap-4 border-t border-outline-variant pt-4">
                {latestArtifact.chart && latestArtifact.chart.data?.length > 0 && (
                  <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-title text-title-md text-on-surface">
                        {latestArtifact.chart.title || 'Generated Visualization'}
                      </h4>
                      <span className="font-label text-label-sm text-cyan bg-cyan-container px-2 py-0.5 rounded-full">
                        {latestArtifact.chart.chart_type?.toUpperCase()}
                      </span>
                    </div>
                    <SmartChart
                      chartType={latestArtifact.chart.chart_type}
                      data={latestArtifact.chart.data}
                      xKey={latestArtifact.chart.x_key}
                      yKey={latestArtifact.chart.y_key}
                      height={230}
                    />
                    {latestArtifact.chart.explanation && (
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {latestArtifact.chart.explanation}
                      </p>
                    )}
                  </div>
                )}

                {latestArtifact.sql && (
                  <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-title text-title-sm text-on-surface inline-flex items-center gap-1.5">
                        <Terminal className="w-4 h-4 text-secondary" />
                        Executed Read-Only SQL
                      </span>
                      <Link to="/sql" className="font-label text-label-md text-secondary hover:underline">
                        Open SQL Studio
                      </Link>
                    </div>
                    <pre className="p-3 rounded bg-primary text-white font-mono text-mono-sm overflow-x-auto">
                      {latestArtifact.sql}
                    </pre>
                  </div>
                )}

                {latestArtifact.table && latestArtifact.table.rows?.length > 0 && (
                  <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between">
                      <span className="font-title text-title-sm text-on-surface">
                        Query / Analysis Output ({latestArtifact.table.rows.length} rows shown)
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-64">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-surface-container-low border-b border-outline-variant">
                          <tr>
                            {latestArtifact.table.columns.map((col) => (
                              <th
                                key={col}
                                className="px-3 py-2 font-label text-label-md text-on-surface-variant whitespace-nowrap"
                              >
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant">
                          {latestArtifact.table.rows.slice(0, 20).map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-surface-container-low">
                              {latestArtifact.table.columns.map((col) => (
                                <td key={col} className="px-3 py-2 font-mono text-mono-sm whitespace-nowrap">
                                  {row[col] === null || row[col] === undefined ? 'NULL' : String(row[col])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {latestArtifact.report_id && (
                  <div className="p-3.5 rounded-lg bg-green-container border border-green/20 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-5 h-5 text-green" />
                      <span className="font-title text-title-sm text-on-green-container">
                        Executive Report #{latestArtifact.report_id} compiled and ready
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/reports?id=${latestArtifact.report_id}`}
                        className="px-3 py-1.5 rounded bg-green text-white font-label text-label-md hover:opacity-90"
                      >
                        Preview Report
                      </Link>
                      <a
                        href={`${api.defaults.baseURL}/reports/${latestArtifact.report_id}/download/pdf`}
                        className="px-3 py-1.5 rounded bg-white border border-outline-variant text-primary font-label text-label-md inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Suggested Prompts Strip + Composer */}
          <div className="p-4 border-t border-outline-variant bg-surface-container-lowest flex flex-col gap-2.5">
            {messages.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={running}
                    onClick={() => runAnalysis(q)}
                    className="shrink-0 px-2.5 py-1 rounded-full bg-surface border border-outline-variant hover:border-secondary font-label text-label-sm text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAnalysis();
              }}
              className="flex items-center gap-2 bg-surface border border-outline-variant rounded-md p-2 focus-within:border-secondary focus-within:ring-1 focus-within:ring-secondary"
            >
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask a question about your dataset (e.g., 'Show top 10 products by revenue')..."
                aria-label="Ask AI Data Analyst"
                className="flex-1 bg-transparent border-0 text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none px-2"
              />
              <button
                type="submit"
                disabled={running || !prompt.trim()}
                className="px-3.5 py-2 rounded bg-secondary text-white hover:bg-primary disabled:opacity-50 inline-flex items-center gap-1.5 font-label text-label-md transition-colors"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{running ? 'Running' : 'Analyze'}</span>
              </button>
            </form>
          </div>
        </section>

        {/* Right Panel: Agent Activity & Pipeline Progress */}
        <aside className="lg:col-span-3 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <header className="flex items-center justify-between border-b border-outline-variant pb-3">
            <h2 className="font-title text-title-md text-on-surface">Agent Execution Pipeline</h2>
            <Link to="/agents" className="font-label text-label-md text-secondary hover:underline">
              Monitor
            </Link>
          </header>

          <div className="flex flex-col gap-3 flex-1 overflow-y-auto">
            {agentSteps.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant py-6 text-center">
                Submit an analytical request to view real-time Orchestrator task execution across all 5 agents.
              </p>
            ) : (
              agentSteps.map((step, i) => {
                const st = (step.status || 'idle').toLowerCase();
                return (
                  <div
                    key={step.id || i}
                    className={`p-3 rounded-md border flex flex-col gap-1.5 ${
                      step.agent_name?.includes('Orchestrator')
                        ? 'border-purple/30 bg-purple-container/30'
                        : 'border-outline-variant bg-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-title text-title-sm text-on-surface flex items-center gap-1.5">
                        {st === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-green shrink-0" />
                        ) : st === 'processing' ? (
                          <Loader2 className="w-4 h-4 text-secondary animate-spin shrink-0" />
                        ) : st === 'failed' ? (
                          <XCircle className="w-4 h-4 text-error shrink-0" />
                        ) : (
                          <Clock className="w-4 h-4 text-on-surface-variant shrink-0" />
                        )}
                        <span className="truncate">{step.agent_name}</span>
                      </span>
                      <StatusBadge status={st}>
                        {step.duration_ms ? `${(step.duration_ms / 1000).toFixed(2)}s` : st}
                      </StatusBadge>
                    </div>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {step.task_description}
                    </p>
                    {step.output_summary && (
                      <p className="font-mono text-mono-sm text-on-surface bg-surface-container-lowest px-2 py-1 rounded border border-outline-variant">
                        {step.output_summary}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
