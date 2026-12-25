import { RowDataPacket } from 'mysql2/promise';
import { withTransaction } from '../db/pool';
import { BallRecord, ExtraType } from '../types';
import { env } from '../config/env';

const TEAM_ROSTERS: Record<string, { batters: string[]; bowlers: string[] }> = {
  IND: {
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Axar Patel',
    ],
  },
  AUS: {
    batters: [
      'Travis Head',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Josh Inglis',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Glenn Maxwell',
    ],
  },
};

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run_out'];

export type BallGeneratedCallback = (
  ball: BallRecord,
  context: { overCompleted: number | null; inningsCompleted: number | null }
) => void;

class SimulatorService {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private isTicking = false;
  private onBallGenerated: BallGeneratedCallback | null = null;

  setOnBallGenerated(cb: BallGeneratedCallback): void {
    this.onBallGenerated = cb;
  }

  getStatus(): { running: boolean; intervalMs: number } {
    return {
      running: this.isRunning,
      intervalMs: env.simulatorIntervalMs,
    };
  }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.timer = setInterval(() => {
      this.tick('demo').catch((err) => {
        console.error('Simulator tick error:', err);
      });
    }, env.simulatorIntervalMs);
    console.log(`Cricket simulator started (interval: ${env.simulatorIntervalMs}ms)`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isRunning = false;
    console.log('Cricket simulator stopped.');
  }

  private pickRandomOutcome(): {
    runs: number;
    extras: number;
    extraType: ExtraType;
    wickets: number;
    wicketType: string | null;
    isLegal: boolean;
  } {
    const roll = Math.random();
    if (roll < 0.28) {
      return { runs: 0, extras: 0, extraType: 'none', wickets: 0, wicketType: null, isLegal: true };
    }
    if (roll < 0.58) {
      return { runs: 1, extras: 0, extraType: 'none', wickets: 0, wicketType: null, isLegal: true };
    }
    if (roll < 0.70) {
      return { runs: 2, extras: 0, extraType: 'none', wickets: 0, wicketType: null, isLegal: true };
    }
    if (roll < 0.73) {
      return { runs: 3, extras: 0, extraType: 'none', wickets: 0, wicketType: null, isLegal: true };
    }
    if (roll < 0.85) {
      return { runs: 4, extras: 0, extraType: 'none', wickets: 0, wicketType: null, isLegal: true };
    }
    if (roll < 0.91) {
      return { runs: 6, extras: 0, extraType: 'none', wickets: 0, wicketType: null, isLegal: true };
    }
    if (roll < 0.94) {
      return { runs: 0, extras: 1, extraType: 'wide', wickets: 0, wicketType: null, isLegal: false };
    }
    if (roll < 0.96) {
      return { runs: 1, extras: 1, extraType: 'no_ball', wickets: 0, wicketType: null, isLegal: false };
    }
    if (roll < 0.975) {
      return { runs: 0, extras: 1, extraType: 'bye', wickets: 0, wicketType: null, isLegal: true };
    }
    if (roll < 0.985) {
      return { runs: 0, extras: 1, extraType: 'leg_bye', wickets: 0, wicketType: null, isLegal: true };
    }
    const wicketType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
    return { runs: 0, extras: 0, extraType: 'none', wickets: 1, wicketType, isLegal: true };
  }

  async tick(matchId = 'demo'): Promise<BallRecord | null> {
    if (this.isTicking) return null;
    this.isTicking = true;

    try {
      const result = await withTransaction(async (conn) => {
        const [matchRows] = await conn.execute<RowDataPacket[]>(
          'SELECT id, team_a, team_b, status, current_innings, max_overs FROM matches WHERE id = ? FOR UPDATE',
          [matchId]
        );
        if (matchRows.length === 0) return null;

        const match = matchRows[0];
        let currentInnings = Number(match.current_innings);
        const maxOvers = Number(match.max_overs);

        const [seqRows] = await conn.execute<RowDataPacket[]>(
          'SELECT COALESCE(MAX(seq), 0) AS max_seq FROM balls WHERE match_id = ?',
          [matchId]
        );
        const nextSeq = Number(seqRows[0].max_seq) + 1;

        const [inningsRows] = await conn.execute<RowDataPacket[]>(
          `SELECT id, batting_team, bowling_team, total_runs, wickets, legal_balls, status
           FROM innings WHERE match_id = ? AND innings_number = ? FOR UPDATE`,
          [matchId, currentInnings]
        );

        let inningsRow = inningsRows[0];
        if (!inningsRow || inningsRow.status === 'completed') {
          // Loop demo match indefinitely if both innings are done
          if (currentInnings >= 2) {
            currentInnings = 1;
            await conn.execute(
              'UPDATE matches SET current_innings = 1, status = ? WHERE id = ?',
              ['live', matchId]
            );
            await conn.execute(
              'UPDATE innings SET total_runs = 0, wickets = 0, legal_balls = 0, status = ?, summary = NULL WHERE match_id = ? AND innings_number = 1',
              ['in_progress', matchId]
            );
            const [reloaded] = await conn.execute<RowDataPacket[]>(
              'SELECT id, batting_team, bowling_team, total_runs, wickets, legal_balls, status FROM innings WHERE match_id = ? AND innings_number = 1',
              [matchId]
            );
            inningsRow = reloaded[0];
          }
        }

        const battingTeam = String(inningsRow.batting_team);
        const bowlingTeam = String(inningsRow.bowling_team);
        const currentWickets = Number(inningsRow.wickets);
        const currentLegalBalls = Number(inningsRow.legal_balls);

        const rosterBat = TEAM_ROSTERS[battingTeam]?.batters ?? TEAM_ROSTERS.IND.batters;
        const rosterBowl = TEAM_ROSTERS[bowlingTeam]?.bowlers ?? TEAM_ROSTERS.AUS.bowlers;

        // Determine striker, non-striker, and bowler
        const [lastBallRows] = await conn.execute<RowDataPacket[]>(
          `SELECT batter, non_striker, runs, extras, extra_type, wickets, is_legal, over_number, ball_number
           FROM balls WHERE match_id = ? AND innings = ? ORDER BY seq DESC LIMIT 1`,
          [matchId, currentInnings]
        );

        let batter = rosterBat[0];
        let nonStriker = rosterBat[1];

        if (lastBallRows.length > 0 && currentLegalBalls > 0) {
          const lb = lastBallRows[0];
          let prevBatter = String(lb.batter);
          let prevNonStriker = String(lb.non_striker);
          if (Number(lb.wickets) > 0) {
            const nextIdx = Math.min(currentWickets + 1, rosterBat.length - 1);
            prevBatter = rosterBat[nextIdx];
          }
          const totalBallRuns = Number(lb.runs) + Number(lb.extras);
          const oddRuns = totalBallRuns % 2 === 1;
          const overEnded = Boolean(lb.is_legal) && Number(lb.ball_number) === 6;
          const swap = oddRuns !== overEnded; // XOR
          batter = swap ? prevNonStriker : prevBatter;
          nonStriker = swap ? prevBatter : prevNonStriker;
        }

        const overNumber = Math.floor(currentLegalBalls / 6);
        const bowler = rosterBowl[overNumber % rosterBowl.length];

        const outcome = this.pickRandomOutcome();
        const ballNumber = outcome.isLegal ? (currentLegalBalls % 6) + 1 : (currentLegalBalls % 6);

        await conn.execute(
          `INSERT INTO balls
           (match_id, innings, seq, over_number, ball_number, batter, non_striker, bowler,
            runs, extras, extra_type, wickets, wicket_type, is_legal)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            matchId,
            currentInnings,
            nextSeq,
            overNumber,
            ballNumber,
            batter,
            nonStriker,
            bowler,
            outcome.runs,
            outcome.extras,
            outcome.extraType,
            outcome.wickets,
            outcome.wicketType,
            outcome.isLegal ? 1 : 0,
          ]
        );

        const newTotalRuns = Number(inningsRow.total_runs) + outcome.runs + outcome.extras;
        const newWickets = currentWickets + outcome.wickets;
        const newLegalBalls = currentLegalBalls + (outcome.isLegal ? 1 : 0);

        const overCompleted = outcome.isLegal && newLegalBalls % 6 === 0 ? overNumber : null;
        const inningsEnded = newWickets >= 10 || newLegalBalls >= maxOvers * 6;

        await conn.execute(
          `UPDATE innings SET total_runs = ?, wickets = ?, legal_balls = ?, status = ?
           WHERE match_id = ? AND innings_number = ?`,
          [
            newTotalRuns,
            newWickets,
            newLegalBalls,
            inningsEnded ? 'completed' : 'in_progress',
            matchId,
            currentInnings,
          ]
        );

        let inningsCompleted: number | null = null;
        if (inningsEnded) {
          inningsCompleted = currentInnings;
          if (currentInnings === 1) {
            await conn.execute(
              'UPDATE matches SET current_innings = 2 WHERE id = ?',
              [matchId]
            );
            await conn.execute(
              `INSERT INTO innings (match_id, innings_number, batting_team, bowling_team, status)
               VALUES (?, 2, ?, ?, 'in_progress')
               ON DUPLICATE KEY UPDATE total_runs = 0, wickets = 0, legal_balls = 0, status = 'in_progress', summary = NULL`,
              [matchId, bowlingTeam, battingTeam]
            );
          }
        }

        const ball: BallRecord = {
          match_id: matchId,
          innings: currentInnings,
          seq: nextSeq,
          over_number: overNumber,
          ball_number: ballNumber,
          batter,
          non_striker: nonStriker,
          bowler,
          runs: outcome.runs,
          extras: outcome.extras,
          extra_type: outcome.extraType,
          wickets: outcome.wickets,
          wicket_type: outcome.wicketType,
          is_legal: outcome.isLegal,
          created_at: new Date().toISOString(),
        };

        return { ball, overCompleted, inningsCompleted };
      });

      if (result && this.onBallGenerated) {
        this.onBallGenerated(result.ball, {
          overCompleted: result.overCompleted,
          inningsCompleted: result.inningsCompleted,
        });
      }

      return result ? result.ball : null;
    } finally {
      this.isTicking = false;
    }
  }
}

export const simulatorService = new SimulatorService();
