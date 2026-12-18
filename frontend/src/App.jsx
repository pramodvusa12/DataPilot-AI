import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { WorkspaceProvider } from './context/WorkspaceContext';
import AppLayout from './components/layout/AppLayout';
import { LoadingState } from './components/ui/Common';

const OverviewPage = lazy(() => import('./pages/OverviewPage'));
const AnalystPage = lazy(() => import('./pages/AnalystPage'));
const DataUploadPage = lazy(() => import('./pages/DataUploadPage'));
const DataCleaningPage = lazy(() => import('./pages/DataCleaningPage'));
const SqlStudioPage = lazy(() => import('./pages/SqlStudioPage'));
const VisualizationsPage = lazy(() => import('./pages/VisualizationsPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AgentMonitoringPage = lazy(() => import('./pages/AgentMonitoringPage'));
const DatasetsPage = lazy(() => import('./pages/DatasetsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

export default function App() {
  return (
    <WorkspaceProvider>
      <Suspense fallback={<LoadingState label="Loading workspace module..." />}>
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
      </Suspense>
    </WorkspaceProvider>
  );
}
