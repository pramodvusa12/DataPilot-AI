import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { WorkspaceProvider } from './context/WorkspaceContext';
import AppLayout from './components/layout/AppLayout';
import OverviewPage from './pages/OverviewPage';
import AnalystPage from './pages/AnalystPage';
import DataUploadPage from './pages/DataUploadPage';
import DataCleaningPage from './pages/DataCleaningPage';
import SqlStudioPage from './pages/SqlStudioPage';
import VisualizationsPage from './pages/VisualizationsPage';
import ReportsPage from './pages/ReportsPage';
import AgentMonitoringPage from './pages/AgentMonitoringPage';
import DatasetsPage from './pages/DatasetsPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  return (
    <WorkspaceProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/analyst" element={<AnalystPage />} />
          <Route path="/upload" element={<DataUploadPage />} />
          <Route path="/cleaning" element={<DataCleaningPage />} />
          <Route path="/sql" element={<SqlStudioPage />} />
          <Route path="/visualizations" element={<VisualizationsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/agents" element={<AgentMonitoringPage />} />
          <Route path="/datasets" element={<DatasetsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </WorkspaceProvider>
  );
}
