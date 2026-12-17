import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart3,
  Bot,
  Code2,
  FileText,
  Network,
  RefreshCw,
  User,
  Wand2,
  CheckCircle2,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, LoadingState, StatusBadge } from '../components/ui/Common';

const AGENT_META = [
  {
    name: 'Orchestrator Agent',
    role: 'Central Coordinator & Task Planner',
    icon: Network,
    tone: 'bg-purple-container text-purple',
    capabilities: ['Understands objective', 'Plans task DAG', 'Dispatches agents', 'Combines outputs'],
  },
  {
    name: 'Data Cleaner Agent',
    role: 'Quality & Schema Specialist',
    icon: Wand2,
    tone: 'bg-orange-container text-orange',
    capabilities: ['Detects missing values', 'Removes duplicates', 'Standardizes headers', 'Fixes data types'],
  },
  {
    name: 'Query Writer Agent',
    role: 'NL-to-SQL & Read-Only Executor',
    icon: Code2,
    tone: 'bg-secondary-container text-on-secondary-container',
    capabilities: ['Natural language to SQL', 'AST validation', 'Read-only execution', 'Result formatting'],
  },
  {
    name: 'Visualization Agent',
    role: 'Chart & Trend Analyst',
    icon: BarChart3,
    tone: 'bg-cyan-container text-cyan',
    capabilities: ['Recommends chart types', 'Aggregates series', 'Explains trends', 'Detects patterns'],
  },
  {
    name: 'Report Writer Agent',
    role: 'Executive PDF & CSV Compiler',
    icon: FileText,
    tone: 'bg-green-container text-green',
    capabilities: ['Executive summaries', 'Key findings', 'ReportLab PDF export', 'CSV export'],
  },
];

export default function AgentMonitoringPage() {
  const { activeWorkspaceId } = useWorkspace();
  const [monitor, setMonitor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadMonitoring = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/agents/monitoring', {
        params: { workspace_id: activeWorkspaceId },
      });
      setMonitor(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to fetch agent monitoring telemetry.'));
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    loadMonitoring();
  }, [loadMonitoring]);

  if (loading && !monitor) {
    return <LoadingState label="Loading live backend agent task records..." />;
  }

  const agentsMap = {};
  (monitor?.agents || []).forEach((a) => {
    agentsMap[a.agent_name] = a;
  });

  const tasks = monitor?.tasks || [];
  const logs = monitor?.logs || [];
  const summary = monitor?.summary || { passed: 0, failed: 0, total: 0 };

  const orchState = agentsMap['Orchestrator Agent'] || {
    status: 'Idle',
    current_task: 'Awaiting analytical request',
    progress: 0,
    duration_ms: 0,
  };

  return (
    <div className="flex flex-col gap-6">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      {/* Orchestration Architecture Pipeline */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 shadow-sm flex flex-col items-center gap-4">
        <div className="w-full flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline-variant">
          <div>
            <h2 className="font-title text-title-lg text-on-surface">
              Multi-Agent Orchestration Pipeline
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              Connected directly to MySQL <code>agent_tasks</code> &amp; <code>agent_logs</code> records
            </p>
          </div>
          <div className="flex items-center gap-3">
            <StatusBadge status="completed">{summary.passed} Completed</StatusBadge>
            {summary.failed > 0 && <StatusBadge status="failed">{summary.failed} Failed</StatusBadge>}
            <button
              type="button"
              onClick={loadMonitoring}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant hover:bg-surface-container-low font-label text-label-md text-primary"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Tier 1: User Prompt */}
        <div className="w-full max-w-xl bg-surface border border-outline-variant rounded-lg p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-md bg-primary text-white inline-flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-label text-label-sm text-on-surface-variant">USER PROMPT</span>
              <p className="font-title text-title-sm text-on-surface truncate">
                {monitor?.latest_prompt || 'No user prompt executed in this workspace yet'}
              </p>
            </div>
          </div>
          <StatusBadge status={monitor?.latest_prompt ? 'completed' : 'idle'}>
            {monitor?.latest_prompt ? 'Received' : 'Standby'}
          </StatusBadge>
        </div>

        <div className="w-0.5 h-5 bg-outline-variant" />

        {/* Tier 2: Orchestrator Agent */}
        <div className="w-full max-w-xl bg-purple-container/40 border border-purple/40 rounded-lg p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-md bg-purple text-white inline-flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-title text-title-md text-on-surface">Orchestrator Agent</span>
              <p className="font-body text-body-sm text-on-surface-variant truncate">
                {orchState.current_task}
              </p>
            </div>
          </div>
          <StatusBadge status={orchState.status}>{orchState.status}</StatusBadge>
        </div>

        <div className="w-0.5 h-5 bg-outline-variant" />

        {/* Tier 3: 4 Specialized Agents */}
        <div className="w-full grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
          {AGENT_META.slice(1).map((meta) => {
            const Icon = meta.icon;
            const live = agentsMap[meta.name] || {
              status: 'Idle',
              current_task: 'Standing by for task assignment',
              progress: 0,
              duration_ms: 0,
            };
            const st = (live.status || 'Idle').toLowerCase();
            return (
              <article
                key={meta.name}
                className="bg-surface border border-outline-variant rounded-lg p-4 flex flex-col justify-between gap-3 h-full"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className={`w-9 h-9 rounded-md inline-flex items-center justify-center ${meta.tone}`}>
                      <Icon className="w-5 h-5" />
                    </span>
                    <StatusBadge status={st}>{live.status}</StatusBadge>
                  </div>
                  <div>
                    <h3 className="font-title text-title-md text-on-surface">{meta.name}</h3>
                    <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
                      {live.current_task}
                    </p>
                  </div>
                  <ul className="text-body-sm text-on-surface-variant flex flex-col gap-1 list-disc list-inside">
                    {meta.capabilities.map((cap) => (
                      <li key={cap}>{cap}</li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-col gap-1.5 pt-2 border-t border-outline-variant">
                  <div className="flex justify-between font-label text-label-md">
                    <span className="text-on-surface-variant">Progress</span>
                    <span className="text-on-surface tabular-nums">
                      {live.progress ?? 0}% •{' '}
                      {live.duration_ms ? `${(live.duration_ms / 1000).toFixed(2)}s` : '—'}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-surface-container-low overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        st === 'failed'
                          ? 'bg-error'
                          : st === 'processing'
                          ? 'bg-secondary'
                          : 'bg-green'
                      }`}
                      style={{ width: `${live.progress ?? 0}%` }}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <div className="w-0.5 h-5 bg-outline-variant" />

        {/* Tier 4: Final Analytical Output */}
        <div className="w-full max-w-xl bg-surface border border-outline-variant rounded-lg p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-md bg-green-container text-green inline-flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </span>
            <div>
              <span className="font-label text-label-sm text-on-surface-variant">FINAL ANALYTICAL RESULT</span>
              <p className="font-title text-title-sm text-on-surface">
                Structured Insights + SQL Results + Interactive Charts + Executive PDF/CSV
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Execution History + Activity Logs */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <article className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <header className="flex items-center justify-between">
            <h2 className="font-title text-title-md text-on-surface">
              Agent Task Execution History ({tasks.length})
            </h2>
          </header>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant sticky top-0">
                <tr>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Run</th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Agent</th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Task</th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Duration</th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {tasks.map((t) => (
                  <tr key={t.id} className="hover:bg-surface-container-low">
                    <td className="px-3 py-2.5 font-mono text-mono-sm whitespace-nowrap">{t.run_id}</td>
                    <td className="px-3 py-2.5 font-title text-title-sm whitespace-nowrap">{t.agent_name}</td>
                    <td className="px-3 py-2.5 font-body text-body-sm text-on-surface-variant max-w-xs truncate">
                      {t.task_description}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-mono-sm tabular-nums whitespace-nowrap">
                      {t.duration_ms ? `${(t.duration_ms / 1000).toFixed(2)}s` : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={t.status}>{t.status}</StatusBadge>
                    </td>
                  </tr>
                ))}
                {tasks.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-body-sm text-on-surface-variant">
                      No agent tasks recorded yet. Run an analysis or cleaning action to populate real telemetry.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col gap-3">
          <h2 className="font-title text-title-md text-on-surface">Agent Activity Logs</h2>
          <div className="bg-primary text-white rounded p-4 font-mono text-mono-sm flex flex-col gap-2 overflow-y-auto max-h-80">
            {logs.length === 0 ? (
              <span className="text-white/70">No agent logs recorded yet.</span>
            ) : (
              logs.map((lg) => (
                <div key={lg.id} className="leading-relaxed">
                  <span className="text-white/60">
                    [{new Date(lg.created_at).toLocaleTimeString()}]
                  </span>{' '}
                  <span className="text-secondary-container font-semibold">{lg.agent_name}:</span>{' '}
                  <span>{lg.message}</span>
                </div>
              ))
            )}
          </div>
        </article>
      </section>
    </div>
  );
}
