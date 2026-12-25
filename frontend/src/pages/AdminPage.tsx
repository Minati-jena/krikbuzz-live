import { useEffect, useState } from 'react';
import { Shield, Play, Square, Zap } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface AdminOverview {
  simulator: { running: boolean; intervalMs: number };
  wsClients: number;
  demoLastSeq: number;
  totalBalls: number;
  registeredUsers: number;
  totalPredictions: number;
  blockedMessages: number;
  health: string;
}

export function AdminPage() {
  const { user } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  const load = async () => {
    try {
      const res = await apiFetch<AdminOverview>('/api/admin/overview');
      setOverview(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin access required');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleSim = async (start: boolean) => {
    setActionMsg('');
    await apiFetch(`/api/admin/simulator/${start ? 'start' : 'stop'}`, { method: 'POST' });
    setActionMsg(`Simulator ${start ? 'started' : 'stopped'}.`);
    load();
  };

  const simulateOne = async () => {
    setActionMsg('');
    const res = await apiFetch<{ ball: { seq: number } }>('/api/matches/demo/simulate', {
      method: 'POST',
    });
    setActionMsg(`Simulated ball #${res.ball.seq}`);
    load();
  };

  if (!user || user.role !== 'admin') {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-center">
        <p className="text-rose-400">Admin access required.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <Shield className="h-6 w-6 text-emerald-400" />
          Admin Dashboard & Simulator Controls
        </h1>
        <button
          onClick={load}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
        >
          Refresh
        </button>
      </div>

      {error && <p className="text-rose-400">{error}</p>}
      {actionMsg && <p className="text-emerald-400 text-sm">{actionMsg}</p>}

      {overview && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-xs text-slate-400">WebSocket Clients</div>
              <div className="mt-1 font-mono text-2xl font-bold text-white">{overview.wsClients}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-xs text-slate-400">Demo Last Sequence</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-400">#{overview.demoLastSeq}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-xs text-slate-400">Registered Users</div>
              <div className="mt-1 font-mono text-2xl font-bold text-white">{overview.registeredUsers}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-xs text-slate-400">Total Predictions</div>
              <div className="mt-1 font-mono text-2xl font-bold text-white">{overview.totalPredictions}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-xs text-slate-400">Blocked Chat Messages</div>
              <div className="mt-1 font-mono text-2xl font-bold text-rose-400">{overview.blockedMessages}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-xs text-slate-400">System Health</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-400">{overview.health.toUpperCase()}</div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
            <h2 className="text-lg font-bold text-white">Match Simulator Controls</h2>
            <p className="mt-1 text-sm text-slate-400">
              Status: {overview.simulator.running ? 'Running' : 'Stopped'} ({overview.simulator.intervalMs}ms)
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                onClick={() => toggleSim(true)}
                className="flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <Play className="h-4 w-4" /> Start Simulator
              </button>
              <button
                onClick={() => toggleSim(false)}
                className="flex items-center gap-2 rounded-lg bg-rose-500/20 border border-rose-500/40 px-4 py-2 font-semibold text-rose-300 hover:bg-rose-500/30"
              >
                <Square className="h-4 w-4" /> Stop Simulator
              </button>
              <button
                onClick={simulateOne}
                className="flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 font-semibold text-white hover:bg-slate-700"
              >
                <Zap className="h-4 w-4 text-amber-400" /> Simulate 1 Ball
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
