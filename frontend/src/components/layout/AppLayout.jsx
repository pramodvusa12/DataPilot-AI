import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronDown,
  Database,
  FileText,
  HelpCircle,
  LayoutDashboard,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  Terminal,
  Upload,
  Wand2,
  X,
  FolderKanban,
  TrendingUp,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/analyst', label: 'AI Data Analyst', icon: Sparkles },
  { to: '/upload', label: 'Data Upload', icon: Upload },
  { to: '/cleaning', label: 'Data Cleaning', icon: Wand2 },
  { to: '/sql', label: 'SQL Query Studio', icon: Terminal },
  { to: '/visualizations', label: 'Visualizations', icon: BarChart3 },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/agents', label: 'Agent Monitoring', icon: Activity },
  { to: '/datasets', label: 'Dataset Management', icon: Database },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const PAGE_TITLES = {
  '/': 'Overview',
  '/analyst': 'AI Data Analyst',
  '/upload': 'Data Upload',
  '/cleaning': 'Data Cleaning',
  '/sql': 'SQL Query Studio',
  '/visualizations': 'Visualization Studio',
  '/reports': 'Reports',
  '/agents': 'Agent Monitoring',
  '/datasets': 'Dataset Management',
  '/settings': 'Settings',
};

export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    workspaces,
    activeWorkspace,
    selectWorkspace,
    createWorkspace,
    systemStatus,
  } = useWorkspace();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showNewWorkspaceModal, setShowNewWorkspaceModal] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');

  const pageTitle = PAGE_TITLES[location.pathname] || 'DataPilot AI';

  const handleGlobalSearch = (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    navigate(`/datasets?q=${encodeURIComponent(searchQuery.trim())}`);
  };

  const handleCreateWorkspace = async (e) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    await createWorkspace(newWsName.trim(), newWsDesc.trim());
    setNewWsName('');
    setNewWsDesc('');
    setShowNewWorkspaceModal(false);
  };

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full">
      <div className="p-5 flex flex-col gap-6">
        {/* Brand Logo */}
        <div className="flex items-center justify-between px-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded bg-secondary flex items-center justify-center shrink-0 shadow-sm">
              <TrendingUp className="w-5 h-5 text-white" />
            </div>
            <div className="flex flex-col">
              <span className="font-headline text-title-lg text-white tracking-tight">
                DataPilot AI
              </span>
              <span className="font-body text-body-sm text-white/70">
                Multi-Agent Analyst
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-white/80 hover:text-white p-1"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary" className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded font-label text-label-lg transition-colors duration-state-change ${
                    isActive
                      ? 'bg-secondary text-white shadow-sm'
                      : 'text-white/80 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Local Workspace Footer (No Auth) */}
      <div className="p-4 border-t border-white/15">
        <div className="flex items-center justify-between gap-2 px-2 py-2 rounded bg-white/5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-secondary/90 flex items-center justify-center shrink-0 text-white">
              <FolderKanban className="w-4 h-4" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-title text-title-sm text-white truncate">
                {activeWorkspace?.name || 'DataPilot Workspace'}
              </span>
              <span className="font-body text-body-sm text-white/70 truncate">
                {systemStatus.llmMode === 'live'
                  ? `LLM Live (${systemStatus.llmProvider})`
                  : 'Demo Mode • Local'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-surface">
      {/* Desktop Left Sidebar */}
      <aside className="w-64 shrink-0 bg-primary text-white hidden lg:flex flex-col min-h-screen border-r border-outline-variant sticky top-0 h-screen overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-primary text-white flex flex-col min-h-screen z-10 overflow-y-auto">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation */}
        <header className="h-16 bg-surface-container-lowest border-b border-outline-variant px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded border border-outline-variant text-on-surface-variant hover:bg-surface-container-low"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-headline text-headline-sm text-on-surface truncate">
              {pageTitle}
            </h1>
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-label text-label-md border ${
                systemStatus.llmMode === 'live'
                  ? 'bg-green-container text-on-green-container border-green/20'
                  : 'bg-orange-container text-on-orange-container border-orange/20'
              }`}
              title={
                systemStatus.llmMode === 'live'
                  ? `Connected to ${systemStatus.llmProvider}`
                  : 'Running deterministic Pandas/SQL analytics with Demo Mode narratives (no API key required)'
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  systemStatus.llmMode === 'live' ? 'bg-success' : 'bg-warning'
                }`}
              />
              {systemStatus.llmMode === 'live' ? 'AI Live' : 'Demo AI Mode'}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Global Search */}
            <form onSubmit={handleGlobalSearch} className="relative hidden md:flex items-center w-64">
              <Search className="w-4 h-4 text-on-surface-variant absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search datasets, reports..."
                aria-label="Global search"
                className="w-full pl-9 pr-3 py-1.5 rounded bg-surface border border-outline-variant text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-secondary focus:ring-1 focus:ring-secondary"
              />
            </form>

            {/* Workspace Selector */}
            <div className="relative hidden sm:flex items-center gap-1">
              <div className="relative flex items-center">
                <select
                  aria-label="Active workspace"
                  value={activeWorkspace?.id || 1}
                  onChange={(e) => selectWorkspace(e.target.value)}
                  className="appearance-none pl-3 pr-8 py-1.5 rounded bg-surface border border-outline-variant font-label text-label-md text-on-surface focus:outline-none focus:border-secondary cursor-pointer"
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-on-surface-variant absolute right-2.5 pointer-events-none" />
              </div>
              <button
                type="button"
                onClick={() => setShowNewWorkspaceModal(true)}
                title="Create local workspace"
                className="inline-flex items-center justify-center w-8 h-8 rounded border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotifications((v) => !v);
                  setShowHelp(false);
                }}
                aria-label="Notifications"
                className="relative inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-lowest text-on-surface-variant border border-outline-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
              >
                <Bell className="w-5 h-5" />
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-secondary" />
              </button>
              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-lg p-4 z-40 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between border-b border-outline-variant pb-2">
                    <span className="font-title text-title-sm text-on-surface">System Status</span>
                    <button
                      type="button"
                      onClick={() => setShowNotifications(false)}
                      className="text-on-surface-variant hover:text-on-surface"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="text-body-sm text-on-surface-variant flex flex-col gap-2">
                    <div className="p-2.5 rounded bg-surface border border-outline-variant">
                      <span className="font-title text-title-sm text-on-surface block">
                        Backend & Database
                      </span>
                      <span>
                        {systemStatus.backendConnected
                          ? `FastAPI connected • MySQL ${systemStatus.databaseConnected ? 'Online' : 'Offline'}`
                          : 'Connecting to backend API...'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded bg-surface border border-outline-variant">
                      <span className="font-title text-title-sm text-on-surface block">
                        AI Inference Mode
                      </span>
                      <span>
                        {systemStatus.llmMode === 'live'
                          ? `Live LLM active (${systemStatus.llmProvider})`
                          : 'Demo Mode active. Set OPENAI_API_KEY or GEMINI_API_KEY in backend/.env for live LLM synthesis.'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Help */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowHelp((v) => !v);
                  setShowNotifications(false);
                }}
                aria-label="Help documentation"
                className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-lowest text-on-surface-variant border border-outline-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
              >
                <HelpCircle className="w-5 h-5" />
              </button>
              {showHelp && (
                <div className="absolute right-0 mt-2 w-80 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-lg p-4 z-40 flex flex-col gap-2">
                  <div className="flex items-center justify-between border-b border-outline-variant pb-2">
                    <span className="font-title text-title-sm text-on-surface">DataPilot AI Guide</span>
                    <button
                      type="button"
                      onClick={() => setShowHelp(false)}
                      className="text-on-surface-variant hover:text-on-surface"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    1. Upload CSV/XLSX datasets in <strong>Data Upload</strong>.<br />
                    2. Clean duplicates/nulls in <strong>Data Cleaning</strong>.<br />
                    3. Run natural-language queries in <strong>AI Data Analyst</strong> or <strong>SQL Query Studio</strong>.<br />
                    4. Export PDF &amp; CSV briefs in <strong>Reports</strong>.
                  </p>
                </div>
              )}
            </div>

            {/* New Analysis Button */}
            <button
              type="button"
              onClick={() => navigate('/analyst')}
              className="inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 rounded bg-secondary text-white hover:bg-primary transition-colors duration-state-change shrink-0 font-label text-label-lg"
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">New Analysis</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Page */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Create Local Workspace Modal */}
      {showNewWorkspaceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleCreateWorkspace}
            className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-xl max-w-md w-full p-6 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-lg text-on-surface">New Local Workspace</h3>
              <button
                type="button"
                onClick={() => setShowNewWorkspaceModal(false)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface-variant">Workspace Name</span>
              <input
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="e.g., Q1 Finance Analytics"
                className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:outline-none focus:border-secondary"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface-variant">Description (optional)</span>
              <input
                type="text"
                value={newWsDesc}
                onChange={(e) => setNewWsDesc(e.target.value)}
                placeholder="Workspace purpose"
                className="px-3 py-2 rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:outline-none focus:border-secondary"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-outline-variant">
              <button
                type="button"
                onClick={() => setShowNewWorkspaceModal(false)}
                className="px-4 py-2 rounded border border-outline-variant font-label text-label-md text-on-surface hover:bg-surface-container-low"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded bg-secondary text-white hover:bg-primary font-label text-label-md"
              >
                Create Workspace
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
