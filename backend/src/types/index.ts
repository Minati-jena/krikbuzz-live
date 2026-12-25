export type UserRole = 'fan' | 'admin';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  created_at?: string;
}

export interface JwtPayload {
  userId: number;
  email: string;
  role: UserRole;
  name: string;
}

export type ExtraType = 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';

export interface BallRecord {
  id?: number;
  match_id: string;
  innings: number;
  seq: number;
  over_number: number;
  ball_number: number;
  batter: string;
  non_striker: string;
  bowler: string;
  runs: number;
  extras: number;
  extra_type: ExtraType;
  wickets: number;
  wicket_type: string | null;
  is_legal: boolean;
  created_at?: string;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  isStriker?: boolean;
}

export interface BowlerStat {
  name: string;
  overs: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface ScoreboardData {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  status: 'upcoming' | 'live' | 'completed';
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  runRate: number;
  target: number | null;
  currentOver: number;
  currentBallInOver: number;
  lastSeq: number;
  striker: BatterStat | null;
  nonStriker: BatterStat | null;
  currentBowler: BowlerStat | null;
  recentBalls: BallRecord[];
  batsmen: BatterStat[];
  bowlers: BowlerStat[];
  inningsSummary: Array<{
    inningsNumber: number;
    battingTeam: string;
    bowlingTeam: string;
    totalRuns: number;
    wickets: number;
    overs: string;
    status: string;
    summary: string | null;
  }>;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';
