import React, { useEffect, useState } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useWorkspace } from '../context/WorkspaceContext';
import { AlertBanner, LoadingState, StatusBadge } from '../components/ui/Common';

export default function SettingsPage() {
  const { activeWorkspace, activeWorkspaceId, refreshWorkspaces, darkMode, setDarkMode } = useWorkspace();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(null);
  const [error, setError] = useState(null);

  const [workspaceName, setWorkspaceName] = useState('');
  const [workspaceDesc, setWorkspaceDesc] = useState('');
  const [preferences, setPreferences] = useState({
    default_chart_type: 'bar',
    sql_row_limit: 500,
    auto_profile_uploads: true,
    show_demo_datasets: true,
  });
  const [notifications, setNotifications] = useState({
    agent_completion_alerts: true,
    data_quality_warnings: true,
    report_ready_banners: true,
  });
  const [apiStatus, setApiStatus] = useState({
    llm_provider: 'auto',
    llm_model: '',
    openai_configured: false,
    gemini_configured: false,
    mode: 'demo',
  });

  useEffect(() => {
    async function loadSettings() {
      setLoading(true);
      try {
        const res = await api.get('/workspace/settings', {
          params: { workspace_id: activeWorkspaceId },
        });
        const d = res.data;
        setWorkspaceName(d.workspace?.name || activeWorkspace?.name || 'DataPilot Workspace');
        setWorkspaceDesc(d.workspace?.description || '');
        if (d.preferences) setPreferences((prev) => ({ ...prev, ...d.preferences }));
        if (d.notifications) setNotifications((prev) => ({ ...prev, ...d.notifications }));
        if (d.api_status) setApiStatus(d.api_status);
      } catch (err) {
        setError(getApiErrorMessage(err, 'Failed to load settings.'));
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, [activeWorkspaceId, activeWorkspace?.name]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await api.put('/workspace/settings', {
        workspace_id: activeWorkspaceId,
        workspace_name: workspaceName,
        workspace_description: workspaceDesc,
        preferences,
        notifications,
        theme: { mode: darkMode ? 'dark' : 'light' },
        api_config: {
          llm_provider: apiStatus.llm_provider,
          llm_model: apiStatus.llm_model,
        },
      });
      await refreshWorkspaces();
      setSavedMsg('Workspace preferences and configuration saved to MySQL.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save settings.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Loading workspace settings..." />;

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-6 max-w-4xl">
      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {savedMsg && <AlertBanner type="success" message={savedMsg} onClose={() => setSavedMsg(null)} />}

      {/* 1. Workspace Settings */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 shadow-sm flex flex-col gap-4">
        <div className="border-b border-outline-variant pb-3">
          <h2 className="font-title text-title-lg text-on-surface">Workspace Settings</h2>
          <p className="font-body text-body-sm text-on-surface-variant">
            Local workspace organization (authentication-free direct access mode).
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Workspace Name</span>
            <input
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Description</span>
            <input
              type="text"
              value={workspaceDesc}
              onChange={(e) => setWorkspaceDesc(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            />
          </label>
        </div>
      </section>

      {/* 2. Application & Data Management Preferences */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 shadow-sm flex flex-col gap-4">
        <div className="border-b border-outline-variant pb-3">
          <h2 className="font-title text-title-lg text-on-surface">
            Application &amp; Data Management Preferences
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Default Chart Type</span>
            <select
              value={preferences.default_chart_type}
              onChange={(e) =>
                setPreferences((p) => ({ ...p, default_chart_type: e.target.value }))
              }
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              <option value="bar">Bar Chart</option>
              <option value="line">Line Chart</option>
              <option value="area">Area Chart</option>
              <option value="pie">Pie Chart</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">
              SQL Query Result Row Limit
            </span>
            <input
              type="number"
              min={10}
              max={5000}
              value={preferences.sql_row_limit}
              onChange={(e) =>
                setPreferences((p) => ({ ...p, sql_row_limit: Number(e.target.value) }))
              }
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            />
          </label>
        </div>
        <div className="flex flex-col gap-2.5 pt-2">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.auto_profile_uploads}
              onChange={(e) =>
                setPreferences((p) => ({ ...p, auto_profile_uploads: e.target.checked }))
              }
              className="rounded border-outline-variant text-secondary"
            />
            <span className="font-body text-body-md text-on-surface">
              Automatically profile schemas and missing values on dataset upload
            </span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.show_demo_datasets}
              onChange={(e) =>
                setPreferences((p) => ({ ...p, show_demo_datasets: e.target.checked }))
              }
              className="rounded border-outline-variant text-secondary"
            />
            <span className="font-body text-body-md text-on-surface">
              Include pre-seeded sample datasets (clearly badged as Demo Sample)
            </span>
          </label>
        </div>
      </section>

      {/* 3. Notification & Theme Settings */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 shadow-sm flex flex-col gap-3">
          <h2 className="font-title text-title-lg text-on-surface border-b border-outline-variant pb-2">
            Notification Preferences
          </h2>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifications.agent_completion_alerts}
              onChange={(e) =>
                setNotifications((n) => ({ ...n, agent_completion_alerts: e.target.checked }))
              }
              className="rounded border-outline-variant text-secondary"
            />
            <span className="font-body text-body-md text-on-surface">Agent pipeline alerts</span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifications.data_quality_warnings}
              onChange={(e) =>
                setNotifications((n) => ({ ...n, data_quality_warnings: e.target.checked }))
              }
              className="rounded border-outline-variant text-secondary"
            />
            <span className="font-body text-body-md text-on-surface">Data quality warnings</span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifications.report_ready_banners}
              onChange={(e) =>
                setNotifications((n) => ({ ...n, report_ready_banners: e.target.checked }))
              }
              className="rounded border-outline-variant text-secondary"
            />
            <span className="font-body text-body-md text-on-surface">Report generation notices</span>
          </label>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 shadow-sm flex flex-col gap-3">
          <h2 className="font-title text-title-lg text-on-surface border-b border-outline-variant pb-2">
            Theme Settings
          </h2>
          <p className="font-body text-body-sm text-on-surface-variant">
            Switch between DataPilot Enterprise Light and Dark appearance.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setDarkMode(false)}
              className={`px-4 py-2 rounded border font-label text-label-md ${
                !darkMode
                  ? 'border-secondary bg-primary-container text-primary'
                  : 'border-outline-variant text-on-surface-variant'
              }`}
            >
              Enterprise Light
            </button>
            <button
              type="button"
              onClick={() => setDarkMode(true)}
              className={`px-4 py-2 rounded border font-label text-label-md ${
                darkMode
                  ? 'border-secondary bg-primary text-white'
                  : 'border-outline-variant text-on-surface-variant'
              }`}
            >
              Slate Dark
            </button>
          </div>
        </div>
      </section>

      {/* 4. API Configuration (Environment Variable Driven — No Keys in Frontend) */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 shadow-sm flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-outline-variant pb-3">
          <div>
            <h2 className="font-title text-title-lg text-on-surface">LLM API Configuration</h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              API credentials are read strictly from backend environment variables (<code>backend/.env</code>) and never exposed to the browser.
            </p>
          </div>
          <StatusBadge status={apiStatus.mode === 'live' ? 'completed' : 'demo'}>
            {apiStatus.mode === 'live' ? 'Live LLM Active' : 'Demo Mode'}
          </StatusBadge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Preferred Provider</span>
            <select
              value={apiStatus.llm_provider}
              onChange={(e) => setApiStatus((s) => ({ ...s, llm_provider: e.target.value }))}
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              <option value="auto">Auto-detect from backend .env</option>
              <option value="openai">OpenAI (OPENAI_API_KEY)</option>
              <option value="gemini">Google Gemini (GEMINI_API_KEY)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-on-surface-variant">Model Override (optional)</span>
            <input
              type="text"
              value={apiStatus.llm_model}
              onChange={(e) => setApiStatus((s) => ({ ...s, llm_model: e.target.value }))}
              placeholder="e.g., gpt-4o-mini or gemini-2.5-flash"
              className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            />
          </label>
        </div>

        <div className="p-3.5 rounded bg-surface border border-outline-variant flex flex-wrap items-center gap-4 text-body-sm">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-secondary" />
            <strong>OPENAI_API_KEY:</strong>{' '}
            {apiStatus.openai_configured ? 'Configured in backend env' : 'Not set'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-secondary" />
            <strong>GEMINI_API_KEY:</strong>{' '}
            {apiStatus.gemini_configured ? 'Configured in backend env' : 'Not set'}
          </span>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-secondary text-white hover:bg-primary font-label text-label-lg transition-colors disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
        </button>
      </div>
    </form>
  );
}
