import { RowDataPacket } from 'mysql2/promise';
import { query, withTransaction } from '../db/pool';
import { PredictionBucket } from '../types';

const BUCKET_ORDER: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function calculatePredictionPoints(
  predicted: PredictionBucket,
  actual: PredictionBucket
): { points: number; isExact: boolean; isAdjacent: boolean } {
  if (predicted === actual) {
    return { points: 10, isExact: true, isAdjacent: false };
  }
  const diff = Math.abs(BUCKET_ORDER.indexOf(predicted) - BUCKET_ORDER.indexOf(actual));
  if (diff === 1) {
    return { points: 3, isExact: false, isAdjacent: true };
  }
  return { points: 0, isExact: false, isAdjacent: false };
}

export async function placePrediction(params: {
  matchId: string;
  userId: number;
  innings: number;
  overNumber: number;
  bucket: PredictionBucket;
}): Promise<{ id: number; bucket: PredictionBucket; innings: number; overNumber: number }> {
  const { matchId, userId, innings, overNumber, bucket } = params;

  return withTransaction(async (conn) => {
    const [matchRows] = await conn.execute<RowDataPacket[]>(
      'SELECT current_innings, status FROM matches WHERE id = ? FOR UPDATE',
      [matchId]
    );
    if (matchRows.length === 0) {
      throw Object.assign(new Error('Match not found'), { statusCode: 404 });
    }
    if (matchRows[0].status !== 'live') {
      throw Object.assign(new Error('Match is not live'), { statusCode: 400 });
    }

    const currentInnings = Number(matchRows[0].current_innings);
    if (innings !== currentInnings) {
      throw Object.assign(new Error('Predictions are only open for the current innings'), {
        statusCode: 400,
      });
    }

    // Check if that over has already started
    const [ballRows] = await conn.execute<RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ? AND innings = ? AND over_number >= ?',
      [matchId, innings, overNumber]
    );
    if (Number(ballRows[0].cnt) > 0) {
      throw Object.assign(new Error('Prediction locked: this over has already started'), {
        statusCode: 409,
      });
    }

    // Check duplicate
    const [existing] = await conn.execute<RowDataPacket[]>(
      'SELECT id FROM predictions WHERE match_id = ? AND user_id = ? AND innings = ? AND over_number = ?',
      [matchId, userId, innings, overNumber]
    );
    if (existing.length > 0) {
      throw Object.assign(new Error('You have already predicted for this over'), {
        statusCode: 409,
      });
    }

    const [res] = await conn.execute(
      `INSERT INTO predictions (match_id, user_id, innings, over_number, bucket)
       VALUES (?, ?, ?, ?, ?)`,
      [matchId, userId, innings, overNumber, bucket]
    );

    return {
      id: (res as { insertId: number }).insertId,
      bucket,
      innings,
      overNumber,
    };
  });
}

export async function scoreOverPredictions(
  matchId: string,
  innings: number,
  overNumber: number
): Promise<number> {
  return withTransaction(async (conn) => {
    const [runsRows] = await conn.execute<RowDataPacket[]>(
      'SELECT COALESCE(SUM(runs + extras), 0) AS over_runs FROM balls WHERE match_id = ? AND innings = ? AND over_number = ?',
      [matchId, innings, overNumber]
    );
    const overRuns = Number(runsRows[0].over_runs);
    const actualBucket = getBucketForRuns(overRuns);

    const [pending] = await conn.execute<RowDataPacket[]>(
      `SELECT id, user_id, bucket FROM predictions
       WHERE match_id = ? AND innings = ? AND over_number = ? AND scored = FALSE FOR UPDATE`,
      [matchId, innings, overNumber]
    );

    for (const pred of pending) {
      const { points, isExact, isAdjacent } = calculatePredictionPoints(
        pred.bucket as PredictionBucket,
        actualBucket
      );

      await conn.execute(
        'UPDATE predictions SET points = ?, scored = TRUE WHERE id = ?',
        [points, pred.id]
      );

      await conn.execute(
        `INSERT INTO prediction_scores (match_id, user_id, total_points, predictions_count, exact_matches, adjacent_matches)
         VALUES (?, ?, ?, 1, ?, ?)
         ON DUPLICATE KEY UPDATE
           total_points = total_points + VALUES(total_points),
           predictions_count = predictions_count + 1,
           exact_matches = exact_matches + VALUES(exact_matches),
           adjacent_matches = adjacent_matches + VALUES(adjacent_matches)`,
        [matchId, pred.user_id, points, isExact ? 1 : 0, isAdjacent ? 1 : 0]
      );
    }

    return pending.length;
  });
}

export async function getLeaderboard(matchId: string) {
  const rows = await query<RowDataPacket[]>(
    `SELECT ps.user_id, u.name, ps.total_points, ps.predictions_count, ps.exact_matches, ps.adjacent_matches
     FROM prediction_scores ps
     JOIN users u ON u.id = ps.user_id
     WHERE ps.match_id = ?
     ORDER BY ps.total_points DESC, ps.exact_matches DESC, ps.updated_at ASC
     LIMIT 50`,
    [matchId]
  );

  return rows.map((r, idx) => ({
    rank: idx + 1,
    userId: Number(r.user_id),
    name: String(r.name),
    totalPoints: Number(r.total_points),
    predictionsCount: Number(r.predictions_count),
    exactMatches: Number(r.exact_matches),
    adjacentMatches: Number(r.adjacent_matches),
  }));
}
