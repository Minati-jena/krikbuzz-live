import { Router, Response } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { execute, query } from '../db/pool';
import { AuthenticatedRequest, requireAdmin, requireAuth } from '../middleware/auth';
import { simulatorService } from '../services/simulatorService';
import { wsServer } from '../ws/wsServer';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/overview', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [usersCount] = await query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM users');
    const [ballsCount] = await query<RowDataPacket[]>('SELECT COUNT(*) AS cnt, COALESCE(MAX(seq), 0) AS max_seq FROM balls WHERE match_id = ?', ['demo']);
    const [predsCount] = await query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM predictions');
    const [blockedCount] = await query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM chat_messages WHERE moderation_status = 'blocked'"
    );

    res.json({
      simulator: simulatorService.getStatus(),
      wsClients: wsServer.getConnectedCount(),
      demoLastSeq: Number(ballsCount[0]?.max_seq || 0),
      totalBalls: Number(ballsCount[0]?.cnt || 0),
      registeredUsers: Number(usersCount[0]?.cnt || 0),
      totalPredictions: Number(predsCount[0]?.cnt || 0),
      blockedMessages: Number(blockedCount[0]?.cnt || 0),
      health: 'ok',
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ error: 'Failed to fetch admin overview' });
  }
});

router.post('/simulator/start', async (req: AuthenticatedRequest, res: Response) => {
  simulatorService.start();
  await execute(
    'INSERT INTO admin_actions (admin_id, match_id, action_type) VALUES (?, ?, ?)',
    [req.user!.userId, 'demo', 'simulator_start']
  );
  res.json({ simulator: simulatorService.getStatus() });
});

router.post('/simulator/stop', async (req: AuthenticatedRequest, res: Response) => {
  simulatorService.stop();
  await execute(
    'INSERT INTO admin_actions (admin_id, match_id, action_type) VALUES (?, ?, ?)',
    [req.user!.userId, 'demo', 'simulator_stop']
  );
  res.json({ simulator: simulatorService.getStatus() });
});

router.get('/users', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const rows = await query<RowDataPacket[]>(
      'SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC LIMIT 100'
    );
    res.json({ users: rows });
  } catch (err) {
    console.error('Admin users error:', err);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

router.get('/moderation', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT cm.id, cm.match_id, u.name AS user_name, u.email, cm.message,
              cm.moderation_status, cm.moderation_reason, cm.created_at
       FROM chat_messages cm
       JOIN users u ON u.id = cm.user_id
       ORDER BY cm.created_at DESC
       LIMIT 100`
    );
    res.json({ logs: rows });
  } catch (err) {
    console.error('Admin moderation logs error:', err);
    res.status(500).json({ error: 'Failed to fetch moderation logs' });
  }
});

export default router;
