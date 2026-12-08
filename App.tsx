import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/common/Toast';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { LaboratoriesPage } from './pages/LaboratoriesPage';
import { EquipmentInventoryPage } from './pages/EquipmentInventoryPage';
import { EquipmentDetailPage } from './pages/EquipmentDetailPage';
import { QRScannerPage } from './pages/QRScannerPage';
import { FaultReportsPage } from './pages/FaultReportsPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { LabBookingPage } from './pages/LabBookingPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <ProtectedRoute>
                  <DashboardLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<OverviewPage />} />
              <Route path="/laboratories" element={<LaboratoriesPage />} />
              <Route path="/equipment" element={<EquipmentInventoryPage />} />
              <Route path="/equipment/:code" element={<EquipmentDetailPage />} />
              <Route path="/scanner" element={<QRScannerPage />} />
              <Route path="/faults" element={<FaultReportsPage />} />
              <Route
                path="/maintenance"
                element={
                  <ProtectedRoute allowedRoles={['staff', 'admin']}>
                    <MaintenancePage />
                  </ProtectedRoute>
                }
              />
              <Route path="/bookings" element={<LabBookingPage />} />
              <Route
                path="/analytics"
                element={
                  <ProtectedRoute allowedRoles={['staff', 'admin']}>
                    <AnalyticsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
