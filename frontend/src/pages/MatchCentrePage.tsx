import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Send, Trophy, MessageSquare, Activity } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { WsEvent } from '../hooks/useMatchWebSocket';

export interface Scoreboard {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  status: string;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  runRate: number;
  target: number | null;
  currentOver: number;
  lastSeq: number;
  striker: { name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number } | null;
  nonStriker: { name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number } | null;
  currentBowler: { name: string; overs: string; runsConceded: number; wickets: number; economy: number } | null;
  recentBalls: Array<{
    seq: number;
    over_number: number;
    ball_number: number;
    runs: number;
    extras: number;
    extra_type: string;
    wickets: number;
  }>;
}

interface CommentaryItem {
  ball_seq: number;
  over_number: number;
  ball_number: number;
  text: string;
  source: string;
}

interface LeaderboardEntry {
  rank: number;
  name: string;
  totalPoints: number;
}

interface ChatMsg {
  id: number;
  user_name: string;
  message: string;
  created_at: string;
}

export function MatchCentrePage({
  lastWsEvent,
  onSyncSeq,
}: {
  lastWsEvent: WsEvent | null;
  onSyncSeq: (seq: number) => void;
}) {
  const { user } = useAuth();
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [commentary, setCommentary] = useState<CommentaryItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Prediction widget state
  const [predStatus, setPredStatus] = useState('');
  const [predLoading, setPredLoading] = useState(false);

  // Chat widget state
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');

  // Ask AI widget state
  const [askInput, setAskInput] = useState('');
  const [askAnswer, setAskAnswer] = useState('');
  const [askLoading, setAskLoading] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [matchRes, commRes, lbRes, chatRes] = await Promise.all([
        apiFetch<{ match: Scoreboard }>('/api/matches/demo'),
        apiFetch<{ commentary: CommentaryItem[] }>('/api/matches/demo/commentary'),
        apiFetch<{ leaderboard: LeaderboardEntry[] }>('/api/matches/demo/leaderboard'),
        apiFetch<{ messages: ChatMsg[] }>('/api/matches/demo/chat'),
      ]);
      setScoreboard(matchRes.match);
      onSyncSeq(matchRes.match.lastSeq);
      setCommentary(commRes.commentary);
      setLeaderboard(lbRes.leaderboard.slice(0, 5));
      setChatMessages(chatRes.messages.slice(-15));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load match data');
    } finally {
      setLoading(false);
    }
  }, [onSyncSeq]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!lastWsEvent) return;
    if (lastWsEvent.type === 'ball') {
      apiFetch<{ match: Scoreboard }>('/api/matches/demo')
        .then((res) => setScoreboard(res.match))
        .catch(() => {});
    } else if (lastWsEvent.type === 'commentary') {
      const item = lastWsEvent.data as unknown as CommentaryItem;
      setCommentary((prev) => [item, ...prev.filter((c) => c.ball_seq !== item.ball_seq)].slice(0, 30));
    } else if (lastWsEvent.type === 'chat') {
      const msg = lastWsEvent.data as unknown as ChatMsg;
      setChatMessages((prev) => [...prev, msg].slice(-20));
    } else if (lastWsEvent.type === 'leaderboard_update') {
      apiFetch<{ leaderboard: LeaderboardEntry[] }>('/api/matches/demo/leaderboard')
        .then((res) => setLeaderboard(res.leaderboard.slice(0, 5)))
        .catch(() => {});
    }
  }, [lastWsEvent]);

  const handlePredict = async (bucket: '0-5' | '6-10' | '11+') => {
    if (!scoreboard) return;
    setPredLoading(true);
    setPredStatus('');
    try {
      const nextOver = scoreboard.currentOver + 1;
      await apiFetch('/api/matches/demo/predictions', {
        method: 'POST',
        body: JSON.stringify({
          innings: scoreboard.currentInnings,
          over: nextOver,
          bucket,
        }),
      });
      setPredStatus(`Predicted ${bucket} runs for Over ${nextOver}!`);
    } catch (err) {
      setPredStatus(err instanceof Error ? err.message : 'Prediction failed');
    } finally {
      setPredLoading(false);
    }
  };

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setChatError('');
    try {
      await apiFetch('/api/matches/demo/chat', {
        method: 'POST',
        body: JSON.stringify({ text: chatInput }),
      });
      setChatInput('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to send message');
    }
  };

  const handleAskAi = async (e: FormEvent) => {
    e.preventDefault();
    if (!askInput.trim()) return;
    setAskLoading(true);
    try {
      const res = await apiFetch<{ answer: string }>('/api/matches/demo/ask', {
        method: 'POST',
        body: JSON.stringify({ question: askInput }),
      });
      setAskAnswer(res.answer);
    } catch (err) {
      setAskAnswer(err instanceof Error ? err.message : 'Failed to get AI answer');
    } finally {
      setAskLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 space-y-4">
        <div className="h-44 animate-pulse rounded-2xl bg-slate-800/60" />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="h-72 animate-pulse rounded-2xl bg-slate-800/60 lg:col-span-2" />
          <div className="h-72 animate-pulse rounded-2xl bg-slate-800/60" />
        </div>
      </div>
    );
  }

  if (error || !scoreboard) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <p className="text-rose-400">{error || 'Match not found'}</p>
        <button
          onClick={loadAll}
          className="mt-4 rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-slate-950"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 space-y-6">
      {/* Hero Scoreboard */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-[#0d1526] to-slate-900 p-5 sm:p-6 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-400">
              <Activity className="h-3.5 w-3.5" />
              {scoreboard.status.toUpperCase()} • INNINGS {scoreboard.currentInnings}
            </span>
            <h1 className="mt-2 text-xl sm:text-2xl font-extrabold text-white">
              {scoreboard.title}
            </h1>
          </div>
          <div className="text-right">
            <div className="font-mono text-3xl sm:text-4xl font-extrabold text-white">
              {scoreboard.battingTeam} {scoreboard.totalRuns}/{scoreboard.wickets}
            </div>
            <div className="mt-1 text-sm text-slate-400 font-mono">
              Overs: {scoreboard.overs} • CRR: {scoreboard.runRate}
              {scoreboard.target ? ` • Target: ${scoreboard.target}` : ''}
            </div>
          </div>
        </div>

        {/* Batters & Bowler */}
        <div className="mt-5 grid gap-3 sm:grid-cols-3 border-t border-slate-800/80 pt-4 text-sm">
          {scoreboard.striker && (
            <div className="rounded-xl bg-slate-950/60 p-3 border border-slate-800/70">
              <div className="text-xs text-emerald-400 font-semibold">STRIKER *</div>
              <div className="mt-0.5 font-bold text-white">{scoreboard.striker.name}</div>
              <div className="font-mono text-slate-300">
                {scoreboard.striker.runs} ({scoreboard.striker.balls}) • SR {scoreboard.striker.strikeRate}
              </div>
            </div>
          )}
          {scoreboard.nonStriker && (
            <div className="rounded-xl bg-slate-950/60 p-3 border border-slate-800/70">
              <div className="text-xs text-slate-400 font-semibold">NON-STRIKER</div>
              <div className="mt-0.5 font-bold text-white">{scoreboard.nonStriker.name}</div>
              <div className="font-mono text-slate-300">
                {scoreboard.nonStriker.runs} ({scoreboard.nonStriker.balls}) • SR {scoreboard.nonStriker.strikeRate}
              </div>
            </div>
          )}
          {scoreboard.currentBowler && (
            <div className="rounded-xl bg-slate-950/60 p-3 border border-slate-800/70">
              <div className="text-xs text-amber-400 font-semibold">BOWLER ({scoreboard.bowlingTeam})</div>
              <div className="mt-0.5 font-bold text-white">{scoreboard.currentBowler.name}</div>
              <div className="font-mono text-slate-300">
                {scoreboard.currentBowler.overs}-{scoreboard.currentBowler.runsConceded}-{scoreboard.currentBowler.wickets} • Econ {scoreboard.currentBowler.economy}
              </div>
            </div>
          )}
        </div>

        {/* Recent Balls */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recent:
          </span>
          {scoreboard.recentBalls.map((b) => {
            const label =
              b.wickets > 0
                ? 'W'
                : b.extra_type === 'wide'
                ? 'Wd'
                : b.extra_type === 'no_ball'
                ? 'Nb'
                : String(b.runs + b.extras);
            const color =
              b.wickets > 0
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : b.runs === 6
                ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                : b.runs === 4
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-800 text-slate-200 border-slate-700';
            return (
              <span
                key={b.seq}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border font-mono text-xs font-bold ${color}`}
              >
                {label}
              </span>
            );
          })}
        </div>
      </section>

      {/* Main Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Columns: Commentary + Ask AI */}
        <div className="space-y-6 lg:col-span-2">
          {/* Ask the Match AI */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                <Sparkles className="h-5 w-5 text-emerald-400" />
                Ask the Match AI
              </h2>
              <Link to="/ask" className="text-xs text-emerald-400 hover:underline">
                Full view
              </Link>
            </div>
            <form onSubmit={handleAskAi} className="mt-3 flex gap-2">
              <input
                type="text"
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
                placeholder="e.g., Who is the top scorer? What is the current run rate?"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={askLoading}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {askLoading ? 'Thinking...' : 'Ask'}
              </button>
            </form>
            {askAnswer && (
              <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-slate-200">
                {askAnswer}
              </div>
            )}
          </section>

          {/* Ball-by-Ball Commentary */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-lg font-bold text-white">Live Ball-by-Ball Commentary</h2>
            <div className="mt-4 space-y-3 max-h-96 overflow-y-auto pr-1">
              {commentary.length === 0 ? (
                <p className="text-sm text-slate-400">Waiting for commentary...</p>
              ) : (
                commentary.map((c) => (
                  <div
                    key={c.ball_seq}
                    className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                      <span className="font-mono font-semibold text-emerald-400">
                        Over {c.over_number}.{c.ball_number}
                      </span>
                      <span>#{c.ball_seq}</span>
                    </div>
                    <p className="text-slate-200">{c.text}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Predictions + Leaderboard Preview + Fan Chat */}
        <div className="space-y-6">
          {/* Prediction Widget */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <Trophy className="h-5 w-5 text-amber-400" />
              Predict Over {scoreboard.currentOver + 1}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Exact match = 10 pts • Adjacent = 3 pts
            </p>
            {user ? (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {(['0-5', '6-10', '11+'] as const).map((bucket) => (
                  <button
                    key={bucket}
                    disabled={predLoading}
                    onClick={() => handlePredict(bucket)}
                    className="rounded-xl border border-slate-700 bg-slate-950 py-2.5 font-mono text-sm font-bold text-white hover:border-emerald-500 hover:bg-emerald-500/10 transition disabled:opacity-50"
                  >
                    {bucket}
                  </button>
                ))}
              </div>
            ) : (
              <Link
                to="/login"
                className="mt-3 block rounded-lg bg-slate-800 py-2 text-center text-sm font-medium text-emerald-400 hover:bg-slate-700"
              >
                Log in to predict
              </Link>
            )}
            {predStatus && (
              <p className="mt-2 text-xs text-emerald-400">{predStatus}</p>
            )}
          </section>

          {/* Leaderboard Preview */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Top Predictors</h2>
              <Link to="/leaderboard" className="text-xs text-emerald-400 hover:underline">
                View all
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {leaderboard.length === 0 ? (
                <p className="text-xs text-slate-400">No scores yet. Be the first!</p>
              ) : (
                leaderboard.map((entry) => (
                  <div
                    key={entry.rank}
                    className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-sm"
                  >
                    <span className="text-slate-200">
                      <span className="font-mono text-emerald-400 mr-2">#{entry.rank}</span>
                      {entry.name}
                    </span>
                    <span className="font-mono font-bold text-white">{entry.totalPoints} pts</span>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Fan Chat Preview */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                <MessageSquare className="h-5 w-5 text-emerald-400" />
                Fan Chat
              </h2>
              <Link to="/chat" className="text-xs text-emerald-400 hover:underline">
                Expand
              </Link>
            </div>
            <div className="mt-3 space-y-2 max-h-52 overflow-y-auto">
              {chatMessages.length === 0 ? (
                <p className="text-xs text-slate-400">No messages yet.</p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
                    <span className="font-semibold text-emerald-400">{m.user_name}: </span>
                    <span className="text-slate-200">{m.message}</span>
                  </div>
                ))
              )}
            </div>
            {chatError && <p className="mt-2 text-xs text-rose-400">{chatError}</p>}
            {user ? (
              <form onSubmit={handleSendChat} className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Cheer for your team..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send chat message"
                  className="rounded-lg bg-emerald-500 p-2 text-slate-950 hover:bg-emerald-400"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <Link
                to="/login"
                className="mt-3 block text-center text-xs text-emerald-400 hover:underline"
              >
                Log in to chat
              </Link>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
