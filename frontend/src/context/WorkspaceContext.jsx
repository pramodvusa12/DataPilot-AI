import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';

const WorkspaceContext = createContext(null);

export function WorkspaceProvider({ children }) {
  const [workspaces, setWorkspaces] = useState([
    { id: 1, name: 'DataPilot Workspace', description: 'Default local analytics workspace', is_default: true },
  ]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(() => {
    const saved = localStorage.getItem('datapilot_workspace_id');
    return saved ? Number(saved) : 1;
  });
  const [systemStatus, setSystemStatus] = useState({
    backendConnected: false,
    llmMode: 'demo',
    llmProvider: 'none',
    databaseConnected: false,
  });
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('datapilot_theme') === 'dark');

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('datapilot_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('datapilot_theme', 'light');
    }
  }, [darkMode]);

  const refreshWorkspaces = useCallback(async () => {
    try {
      const [wsRes, healthRes] = await Promise.all([
        api.get('/workspaces'),
        api.get('/health'),
      ]);
      if (Array.isArray(wsRes.data) && wsRes.data.length > 0) {
        setWorkspaces(wsRes.data);
        const exists = wsRes.data.some((w) => w.id === activeWorkspaceId);
        if (!exists) {
          setActiveWorkspaceId(wsRes.data[0].id);
        }
      }
      setSystemStatus({
        backendConnected: true,
        llmMode: healthRes.data?.llm_mode || 'demo',
        llmProvider: healthRes.data?.llm_provider || 'none',
        databaseConnected: Boolean(healthRes.data?.database_connected),
      });
    } catch {
      setSystemStatus((prev) => ({ ...prev, backendConnected: false }));
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    refreshWorkspaces();
  }, [refreshWorkspaces]);

  const selectWorkspace = (id) => {
    const numId = Number(id);
    setActiveWorkspaceId(numId);
    localStorage.setItem('datapilot_workspace_id', String(numId));
  };

  const createWorkspace = async (name, description = '') => {
    const res = await api.post('/workspaces', { name, description });
    await refreshWorkspaces();
    selectWorkspace(res.data.id);
    return res.data;
  };

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];

  return (
    <WorkspaceContext.Provider
      value={{
        workspaces,
        activeWorkspace,
        activeWorkspaceId: activeWorkspace?.id || 1,
        selectWorkspace,
        createWorkspace,
        refreshWorkspaces,
        systemStatus,
        darkMode,
        setDarkMode,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
