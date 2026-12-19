import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CockpitPage } from './pages/CockpitPage';
import { IncidentHistoryPage } from './pages/IncidentHistoryPage';
import { IncidentListPage } from './pages/IncidentListPage';
import { IncidentRoomPage } from './pages/IncidentRoomPage';
import { JoinPage } from './pages/JoinPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<CockpitPage />} />
        <Route path="/incidents" element={<IncidentListPage />} />
        <Route path="/incidents/:id/join" element={<JoinPage />} />
        <Route path="/incidents/:id" element={<IncidentRoomPage />} />
        <Route path="/incidents/:id/history" element={<IncidentHistoryPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
