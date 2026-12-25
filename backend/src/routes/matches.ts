import { Router, Response } from 'express';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { execute, query } from '../db/pool';
import { AuthenticatedRequest, requireAdmin, requireAuth } from '../middleware/auth';
import { calculateScoreboard, getMatchBallsSince } from '../services/scoreboardService';
import { simulatorService } from '../services/simulatorService';
import { getLeaderboard, placePrediction } from '../services/predictionService';
import { answerMatchQuestion, moderateChatMessage } from '../services/geminiService';
import { wsServer } from '../ws/wsServer';

const router = Router();

// In-memory sliding window rate limiter for chat: max 5 messages per user in 10 seconds
const chatRateMap = new Map<number, number[]>();

export function checkChatRateLimit(userId: number, now = Date.now()): boolean {
  const windowMs = 10_000;
  const timestamps = (chatRateMap.get(userId) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= 5) {
    chatRateMap.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  chatRateMap.set(userId, timestamps);
  return true;
}

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(500, 'Message too long (max 500 chars)'),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Question is too short').max(300, 'Question too long'),
});

router.get('/', async (_req, res: Response) => {
  try {
    const rows = await query<RowDataPacket[]>(
      'SELECT id, title, team_a, team_b, status, current_innings, max_overs, created_at FROM matches ORDER BY created_at DESC'
    );
    res.json({ matches: rows });
  } catch (err) {
    console.error('Get matches error:', err);
    res.status(500).json({ error: 'Failed to fetch matches' });
  }
});

router.get('/:id', async (req, res: Response) => {
  try {
    const scoreboard = await calculateScoreboard(req.params.id);
    if (!scoreboard) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    res.json({ match: scoreboard });
  } catch (err) {
    console.error('Get match scoreboard error:', err);
    res.status(500).json({ error: 'Failed to fetch match scoreboard' });
  }
});

router.get('/:id/balls', async (req, res: Response) => {
  const sinceRaw = req.query.since;
  const since = sinceRaw ? parseInt(String(sinceRaw), 10) : 0;
  if (Number.isNaN(since) || since < 0) {
    res.status(400).json({ error: 'Invalid since parameter' });
    return;
  }

  try {
    const balls = await getMatchBallsSince(req.params.id, since);
    res.json({ balls });
  } catch (err) {
    console.error('Get balls error:', err);
    res.status(500).json({ error: 'Failed to fetch balls' });
  }
});

router.get('/:id/commentary', async (req, res: Response) => {
  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT c.id, c.match_id, c.ball_seq, c.text, c.source, c.created_at,
              b.over_number, b.ball_number, b.runs, b.extras, b.extra_type, b.wickets, b.batter, b.bowler
       FROM commentary c
       LEFT JOIN balls b ON b.match_id = c.match_id AND b.seq = c.ball_seq
       WHERE c.match_id = ?
       ORDER BY c.ball_seq DESC
       LIMIT 50`,
      [req.params.id]
    );
    res.json({ commentary: rows });
  } catch (err) {
    console.error('Get commentary error:', err);
    res.status(500).json({ error: 'Failed to fetch commentary' });
  }
});

router.post(
  '/:id/simulate',
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const ball = await simulatorService.tick(String(req.params.id));
      if (!ball) {
        res.status(404).json({ error: 'Match not found or simulator busy' });
        return;
      }
      await execute(
        'INSERT INTO admin_actions (admin_id, match_id, action_type, details) VALUES (?, ?, ?, ?)',
        [req.user!.userId, String(req.params.id), 'manual_simulate_ball', JSON.stringify({ seq: ball.seq })]
      );
      res.status(201).json({ ball });
    } catch (err) {
      console.error('Simulate ball error:', err);
      res.status(500).json({ error: 'Failed to simulate ball' });
    }
  }
);

router.post(
  '/:id/predictions',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const prediction = await placePrediction({
        matchId: String(req.params.id),
        userId: req.user!.userId,
        innings: parsed.data.innings,
        overNumber: parsed.data.over,
        bucket: parsed.data.bucket,
      });
      res.status(201).json({ prediction });
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number }).statusCode || 500;
      const message = err instanceof Error ? err.message : 'Failed to place prediction';
      res.status(statusCode).json({ error: message });
    }
  }
);

router.get(
  '/:id/predictions/me',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const rows = await query<RowDataPacket[]>(
        `SELECT id, innings, over_number, bucket, points, scored, created_at
         FROM predictions
         WHERE match_id = ? AND user_id = ?
         ORDER BY innings DESC, over_number DESC
         LIMIT 30`,
        [req.params.id, req.user!.userId]
      );
      res.json({ predictions: rows });
    } catch (err) {
      console.error('Get user predictions error:', err);
      res.status(500).json({ error: 'Failed to fetch predictions' });
    }
  }
);

router.get('/:id/leaderboard', async (req, res: Response) => {
  try {
    const leaderboard = await getLeaderboard(req.params.id);
    res.json({ leaderboard });
  } catch (err) {
    console.error('Get leaderboard error:', err);
    res.status(500).json({ error: 'Failed to fetch leaderboard' });
  }
});

router.get('/:id/chat', async (req, res: Response) => {
  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT cm.id, cm.match_id, cm.user_id, u.name AS user_name, cm.message, cm.created_at
       FROM chat_messages cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.match_id = ? AND cm.moderation_status = 'approved'
       ORDER BY cm.created_at DESC
       LIMIT 60`,
      [req.params.id]
    );
    res.json({ messages: rows.reverse() });
  } catch (err) {
    console.error('Get chat error:', err);
    res.status(500).json({ error: 'Failed to fetch chat messages' });
  }
});

router.post(
  '/:id/chat',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const userId = req.user!.userId;
    const matchId = String(req.params.id);
    const text = parsed.data.text;

    if (!checkChatRateLimit(userId)) {
      res.status(429).json({
        error: 'Rate limit exceeded: maximum 5 messages per 10 seconds',
      });
      return;
    }

    try {
      const moderation = await moderateChatMessage(text);
      if (!moderation.allowed) {
        await execute(
          `INSERT INTO chat_messages (match_id, user_id, message, moderation_status, moderation_reason)
           VALUES (?, ?, ?, 'blocked', ?)`,
          [matchId, userId, text, moderation.reason || 'Blocked by moderation']
        );
        res.status(422).json({
          error: 'Message blocked by AI moderation',
          reason: moderation.reason,
        });
        return;
      }

      const result = await execute(
        `INSERT INTO chat_messages (match_id, user_id, message, moderation_status)
         VALUES (?, ?, ?, 'approved')`,
        [matchId, userId, text]
      );

      const chatPayload = {
        id: result.insertId,
        match_id: matchId,
        user_id: userId,
        user_name: req.user!.name,
        message: text,
        created_at: new Date().toISOString(),
      };

      wsServer.broadcastEvent(matchId, {
        type: 'chat',
        data: chatPayload,
      });

      res.status(201).json({ message: chatPayload });
    } catch (err) {
      console.error('Post chat error:', err);
      res.status(500).json({ error: 'Failed to send message' });
    }
  }
);

router.post('/:id/ask', async (req, res: Response) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const matchId = String(req.params.id);
    const scoreboard = await calculateScoreboard(matchId);
    if (!scoreboard) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    // Compute verified boundary & last-over stats from MySQL
    const [boundaryRows] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT
           SUM(CASE WHEN runs = 4 AND (extra_type = 'none' OR extra_type = 'no_ball') THEN 1 ELSE 0 END) AS fours,
           SUM(CASE WHEN runs = 6 AND (extra_type = 'none' OR extra_type = 'no_ball') THEN 1 ELSE 0 END) AS sixes
         FROM balls WHERE match_id = ? AND innings = ?`,
        [matchId, scoreboard.currentInnings]
      ),
    ]);

    const lastCompletedOver = Math.max(0, scoreboard.currentOver - 1);
    const lastOverRows = await query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(runs + extras), 0) AS runs_in_last_over
       FROM balls WHERE match_id = ? AND innings = ? AND over_number = ?`,
      [matchId, scoreboard.currentInnings, lastCompletedOver]
    );

    const verifiedContext = {
      matchTitle: scoreboard.title,
      status: scoreboard.status,
      currentInnings: scoreboard.currentInnings,
      battingTeam: scoreboard.battingTeam,
      bowlingTeam: scoreboard.bowlingTeam,
      score: `${scoreboard.totalRuns}/${scoreboard.wickets}`,
      overs: scoreboard.overs,
      runRate: scoreboard.runRate,
      target: scoreboard.target,
      striker: scoreboard.striker,
      nonStriker: scoreboard.nonStriker,
      currentBowler: scoreboard.currentBowler,
      batsmen: scoreboard.batsmen,
      bowlers: scoreboard.bowlers,
      foursInCurrentInnings: Number(boundaryRows[0]?.fours || 0),
      sixesInCurrentInnings: Number(boundaryRows[0]?.sixes || 0),
      runsInLastCompletedOver: Number(lastOverRows[0]?.runs_in_last_over || 0),
    };

    const answer = await answerMatchQuestion(parsed.data.question, verifiedContext);
    res.json({ answer });
  } catch (err) {
    console.error('Ask the Match error:', err);
    res.status(500).json({ error: 'Failed to answer question' });
  }
});

export default router;
