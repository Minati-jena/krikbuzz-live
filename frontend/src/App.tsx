import { useCallback, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { useMatchWebSocket, WsEvent } from './hooks/useMatchWebSocket';
import { MatchCentrePage } from './pages/MatchCentrePage';
import { LoginPage, SignupPage } from './pages/AuthPages';
import {
  AskAiPage,
  ChatPage,
  LeaderboardPage,
  PredictionsPage,
  ProfilePage,
} from './pages/SecondaryPages';
import { AdminPage } from './pages/AdminPage';

function AppShell() {
  const [lastWsEvent, setLastWsEvent] = useState<WsEvent | null>(null);
  const [syncSeq, setSyncSeq] = useState(0);

  const handleWsEvent = useCallback((event: WsEvent) => {
    setLastWsEvent(event);
  }, []);

  const { connected } = useMatchWebSocket('demo', syncSeq, handleWsEvent);

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100">
      <Navbar wsConnected={connected} />
      <main>
        <Routes>
          <Route
            path="/"
            element={<MatchCentrePage lastWsEvent={lastWsEvent} onSyncSeq={setSyncSeq} />}
          />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/predictions" element={<PredictionsPage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/ask" element={<AskAiPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminPage />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </AuthProvider>
  );
}
