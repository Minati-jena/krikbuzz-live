import { FormEvent, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Link } from 'react-router-dom';
import { Trophy, MessageSquare, Sparkles, Send, User as UserIcon } from 'lucide-react';

export function PredictionsPage() {
  const { user } = useAuth();
  const [predictions, setPredictions] = useState<Array<{
    id: number;
    innings: number;
    over_number: number;
    bucket: string;
    points: number;
    scored: boolean;
  }>>([]);
  const [currentOver, setCurrentOver] = useState(0);
  const [innings, setInnings] = useState(1);
  const [status, setStatus] = useState('');

  const load = async () => {
    const matchRes = await apiFetch<{ match: { currentOver: number; currentInnings: number } }>('/api/matches/demo');
    setCurrentOver(matchRes.match.currentOver);
    setInnings(matchRes.match.currentInnings);
    if (user) {
      const predRes = await apiFetch<{ predictions: typeof predictions }>('/api/matches/demo/predictions/me');
      setPredictions(predRes.predictions);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [user]);

  const place = async (bucket: '0-5' | '6-10' | '11+') => {
    setStatus('');
    try {
      await apiFetch('/api/matches/demo/predictions', {
        method: 'POST',
        body: JSON.stringify({ innings, over: currentOver + 1, bucket }),
      });
      setStatus(`Predicted ${bucket} for Over ${currentOver + 1}!`);
      load();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Failed to predict');
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <Trophy className="h-6 w-6 text-amber-400" />
          Over Predictions
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Predict runs in Over {currentOver + 1} (Innings {innings}). Exact = 10 pts, Adjacent = 3 pts.
        </p>
        {user ? (
          <div className="mt-4 flex flex-wrap gap-3">
            {(['0-5', '6-10', '11+'] as const).map((b) => (
              <button
                key={b}
                onClick={() => place(b)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-6 py-3 font-mono font-bold text-white hover:border-emerald-500 hover:bg-emerald-500/10"
              >
                {b} runs
              </button>
            ))}
          </div>
        ) : (
          <Link to="/login" className="mt-4 inline-block rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-slate-950">
            Log in to predict
          </Link>
        )}
        {status && <p className="mt-3 text-sm text-emerald-400">{status}</p>}
      </div>

      {user && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-lg font-bold text-white">Your Predictions</h2>
          <div className="mt-4 space-y-2">
            {predictions.length === 0 ? (
              <p className="text-sm text-slate-400">No predictions placed yet.</p>
            ) : (
              predictions.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-xl bg-slate-950/60 px-4 py-3 text-sm">
                  <span className="text-slate-200 font-mono">
                    Innings {p.innings} • Over {p.over_number} • <strong className="text-emerald-400">{p.bucket}</strong>
                  </span>
                  <span className="font-mono font-bold text-white">
                    {p.scored ? `${p.points} pts` : 'Pending'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function LeaderboardPage() {
  const [rows, setRows] = useState<Array<{
    rank: number;
    name: string;
    totalPoints: number;
    predictionsCount: number;
    exactMatches: number;
  }>>([]);

  useEffect(() => {
    apiFetch<{ leaderboard: typeof rows }>('/api/matches/demo/leaderboard')
      .then((res) => setRows(res.leaderboard))
      .catch(() => {});
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h1 className="text-2xl font-bold text-white">Live Fan Leaderboard</h1>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-4">Rank</th>
                <th className="py-2 pr-4">Fan</th>
                <th className="py-2 pr-4">Predictions</th>
                <th className="py-2 pr-4">Exact</th>
                <th className="py-2 text-right">Points</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No leaderboard entries yet.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.rank} className="border-b border-slate-800/50">
                    <td className="py-3 pr-4 font-mono text-emerald-400">#{r.rank}</td>
                    <td className="py-3 pr-4 font-medium text-white">{r.name}</td>
                    <td className="py-3 pr-4 font-mono text-slate-300">{r.predictionsCount}</td>
                    <td className="py-3 pr-4 font-mono text-slate-300">{r.exactMatches}</td>
                    <td className="py-3 text-right font-mono font-bold text-white">{r.totalPoints}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ChatPage() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<Array<{ id: number; user_name: string; message: string }>>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    apiFetch<{ messages: typeof messages }>('/api/matches/demo/chat')
      .then((res) => setMessages(res.messages))
      .catch(() => {});
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, []);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setError('');
    try {
      await apiFetch('/api/matches/demo/chat', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      setText('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message failed');
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <MessageSquare className="h-6 w-6 text-emerald-400" />
          Live Fan Chat
        </h1>
        <p className="mt-1 text-xs text-slate-400">Protected by Gemini AI Moderation • Max 5 messages / 10s</p>
        <div className="mt-4 h-96 overflow-y-auto space-y-2 rounded-xl bg-slate-950/60 p-4 border border-slate-800">
          {messages.map((m) => (
            <div key={m.id} className="text-sm">
              <span className="font-semibold text-emerald-400">{m.user_name}: </span>
              <span className="text-slate-200">{m.message}</span>
            </div>
          ))}
        </div>
        {error && <p className="mt-2 text-sm text-rose-400">{error}</p>}
        {user ? (
          <form onSubmit={send} className="mt-4 flex gap-2">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a message..."
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white focus:border-emerald-500 focus:outline-none"
            />
            <button type="submit" className="rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-slate-950">
              <Send className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <Link to="/login" className="mt-4 inline-block text-sm text-emerald-400 hover:underline">
            Log in to join the chat
          </Link>
        )}
      </div>
    </div>
  );
}

export function AskAiPage() {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ answer: string }>('/api/matches/demo/ask', {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
      setAnswer(res.answer);
    } catch (err) {
      setAnswer(err instanceof Error ? err.message : 'Failed to get answer');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <Sparkles className="h-6 w-6 text-emerald-400" />
          Ask the Match AI Assistant
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Grounded strictly in verified MySQL match statistics.
        </p>
        <form onSubmit={ask} className="mt-4 flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Who is the top scorer? How many wickets have fallen?"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-white focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-emerald-500 px-5 py-2.5 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {loading ? 'Asking...' : 'Ask'}
          </button>
        </form>
        {answer && (
          <div className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-slate-100">
            {answer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center">
        <p className="text-slate-400">Please log in to view your profile.</p>
        <Link to="/login" className="mt-4 inline-block rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-slate-950">
          Log in
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
            <UserIcon className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">{user.name}</h1>
            <p className="text-sm text-slate-400">{user.email}</p>
          </div>
        </div>
        <div className="mt-4 inline-block rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold uppercase text-emerald-400">
          Role: {user.role}
        </div>
      </div>
    </div>
  );
}
