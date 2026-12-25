import { RowDataPacket } from 'mysql2/promise';
import { query } from '../db/pool';
import { BallRecord, BatterStat, BowlerStat, ScoreboardData } from '../types';

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const remainingBalls = legalBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
}

export async function getMatchBallsSince(
  matchId: string,
  sinceSeq: number
): Promise<BallRecord[]> {
  const rows = await query<RowDataPacket[]>(
    `SELECT id, match_id, innings, seq, over_number, ball_number, batter, non_striker, bowler,
            runs, extras, extra_type, wickets, wicket_type, is_legal, created_at
     FROM balls
     WHERE match_id = ? AND seq > ?
     ORDER BY seq ASC`,
    [matchId, sinceSeq]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    match_id: String(r.match_id),
    innings: Number(r.innings),
    seq: Number(r.seq),
    over_number: Number(r.over_number),
    ball_number: Number(r.ball_number),
    batter: String(r.batter),
    non_striker: String(r.non_striker),
    bowler: String(r.bowler),
    runs: Number(r.runs),
    extras: Number(r.extras),
    extra_type: r.extra_type as BallRecord['extra_type'],
    wickets: Number(r.wickets),
    wicket_type: r.wicket_type ? String(r.wicket_type) : null,
    is_legal: Boolean(r.is_legal),
    created_at: r.created_at ? new Date(r.created_at as string).toISOString() : undefined,
  }));
}

export async function calculateScoreboard(
  matchId: string
): Promise<ScoreboardData | null> {
  const matchRows = await query<RowDataPacket[]>(
    'SELECT id, title, team_a, team_b, status, current_innings FROM matches WHERE id = ?',
    [matchId]
  );
  if (matchRows.length === 0) return null;

  const match = matchRows[0];
  const currentInnings = Number(match.current_innings);

  const inningsRows = await query<RowDataPacket[]>(
    `SELECT innings_number, batting_team, bowling_team, total_runs, wickets, legal_balls, status, summary
     FROM innings
     WHERE match_id = ?
     ORDER BY innings_number ASC`,
    [matchId]
  );

  const allBalls = await getMatchBallsSince(matchId, 0);
  const inningsBalls = allBalls.filter((b) => b.innings === currentInnings);

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;

  const batterMap = new Map<string, BatterStat>();
  const bowlerMap = new Map<string, { legalBalls: number; runsConceded: number; wickets: number }>();

  for (const ball of inningsBalls) {
    totalRuns += ball.runs + ball.extras;
    wickets += ball.wickets;
    if (ball.is_legal) {
      legalBalls += 1;
    }

    // Batter stats (byes/leg-byes/wides don't count as batter runs)
    if (!batterMap.has(ball.batter)) {
      batterMap.set(ball.batter, {
        name: ball.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
      });
    }
    if (!batterMap.has(ball.non_striker)) {
      batterMap.set(ball.non_striker, {
        name: ball.non_striker,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
      });
    }

    const batterStat = batterMap.get(ball.batter)!;
    if (ball.extra_type !== 'wide') {
      batterStat.balls += 1;
    }
    if (ball.extra_type === 'none' || ball.extra_type === 'no_ball') {
      batterStat.runs += ball.runs;
      if (ball.runs === 4) batterStat.fours += 1;
      if (ball.runs === 6) batterStat.sixes += 1;
    }
    if (ball.wickets > 0) {
      batterStat.isOut = true;
    }
    batterStat.strikeRate =
      batterStat.balls > 0
        ? Number(((batterStat.runs / batterStat.balls) * 100).toFixed(1))
        : 0;

    // Bowler stats
    if (!bowlerMap.has(ball.bowler)) {
      bowlerMap.set(ball.bowler, { legalBalls: 0, runsConceded: 0, wickets: 0 });
    }
    const bowlerStat = bowlerMap.get(ball.bowler)!;
    if (ball.is_legal) {
      bowlerStat.legalBalls += 1;
    }
    if (ball.extra_type !== 'bye' && ball.extra_type !== 'leg_bye') {
      bowlerStat.runsConceded += ball.runs + ball.extras;
    }
    if (ball.wickets > 0 && ball.wicket_type !== 'run_out') {
      bowlerStat.wickets += ball.wickets;
    }
  }

  const bowlers: BowlerStat[] = Array.from(bowlerMap.entries()).map(([name, s]) => ({
    name,
    overs: formatOvers(s.legalBalls),
    legalBalls: s.legalBalls,
    runsConceded: s.runsConceded,
    wickets: s.wickets,
    economy: s.legalBalls > 0 ? Number((s.runsConceded / (s.legalBalls / 6)).toFixed(2)) : 0,
  }));

  const batsmen = Array.from(batterMap.values());
  const latestBall = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1] : null;
  const lastOverallBall = allBalls.length > 0 ? allBalls[allBalls.length - 1] : null;

  const striker = latestBall ? batterMap.get(latestBall.batter) ?? null : null;
  const nonStriker = latestBall ? batterMap.get(latestBall.non_striker) ?? null : null;
  const currentBowler = latestBall
    ? bowlers.find((b) => b.name === latestBall.bowler) ?? null
    : null;

  const currentInningsRow = inningsRows.find(
    (r) => Number(r.innings_number) === currentInnings
  );

  const firstInningsRow = inningsRows.find((r) => Number(r.innings_number) === 1);
  const target =
    currentInnings === 2 && firstInningsRow
      ? Number(firstInningsRow.total_runs) + 1
      : null;

  const runRate =
    legalBalls > 0 ? Number((totalRuns / (legalBalls / 6)).toFixed(2)) : 0;

  return {
    matchId: String(match.id),
    title: String(match.title),
    teamA: String(match.team_a),
    teamB: String(match.team_b),
    status: match.status as ScoreboardData['status'],
    currentInnings,
    battingTeam: currentInningsRow
      ? String(currentInningsRow.batting_team)
      : String(match.team_a),
    bowlingTeam: currentInningsRow
      ? String(currentInningsRow.bowling_team)
      : String(match.team_b),
    totalRuns,
    wickets,
    overs: formatOvers(legalBalls),
    legalBalls,
    runRate,
    target,
    currentOver: Math.floor(legalBalls / 6),
    currentBallInOver: legalBalls % 6,
    lastSeq: lastOverallBall ? lastOverallBall.seq : 0,
    striker,
    nonStriker,
    currentBowler,
    recentBalls: inningsBalls.slice(-12),
    batsmen,
    bowlers,
    inningsSummary: inningsRows.map((r) => ({
      inningsNumber: Number(r.innings_number),
      battingTeam: String(r.batting_team),
      bowlingTeam: String(r.bowling_team),
      totalRuns: Number(r.total_runs),
      wickets: Number(r.wickets),
      overs: formatOvers(Number(r.legal_balls)),
      status: String(r.status),
      summary: r.summary ? String(r.summary) : null,
    })),
  };
}
