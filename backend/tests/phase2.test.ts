import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import http from 'http';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import WebSocket from 'ws';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { wsServer } from '../src/ws/wsServer';
import * as scoreboardService from '../src/services/scoreboardService';
import { moderateChatMessage, answerMatchQuestion, buildFallbackCommentary } from '../src/services/geminiService';
import { calculatePredictionPoints, getBucketForRuns } from '../src/services/predictionService';
import { checkChatRateLimit } from '../src/routes/matches';
import { BallRecord } from '../src/types';

function makeBall(seq: number, runs = 4, wickets = 0): BallRecord {
  return {
    match_id: 'demo',
    innings: 1,
    seq,
    over_number: Math.floor((seq - 1) / 6),
    ball_number: ((seq - 1) % 6) + 1,
    batter: 'Virat Kohli',
    non_striker: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs,
    extras: 0,
    extra_type: 'none',
    wickets,
    wicket_type: wickets > 0 ? 'bowled' : null,
    is_legal: true,
  };
}

describe('Phase 2: Auth, Role Enforcement & API Contract', () => {
  const app = createApp();

  it('rejects invalid signup payload with 400', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: 'not-an-email',
      password: '123',
      name: 'A',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
  });

  it('rejects unauthenticated simulate request with 401', async () => {
    const res = await request(app).post('/api/matches/demo/simulate');
    expect(res.status).toBe(401);
  });

  it('rejects fan role on admin simulate endpoint with 403', async () => {
    const fanToken = jwt.sign(
      { userId: 10, email: 'fan@test.com', role: 'fan', name: 'Fan' },
      env.jwtSecret
    );
    const res = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(res.status).toBe(403);
  });
});

describe('Phase 2: WebSocket 50-Client Broadcast & Reconnection Replay', () => {
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    vi.spyOn(scoreboardService, 'getMatchBallsSince').mockImplementation(async (_matchId, since) => {
      if (since === 101) {
        return [makeBall(102, 1), makeBall(103, 6)];
      }
      return [];
    });

    server = http.createServer(createApp());
    wsServer.attach(server);
    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    wsServer.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    vi.restoreAllMocks();
  });

  it('broadcasts to 50 simultaneous clients under 1s latency', async () => {
    const clients: WebSocket[] = [];
    const receivedSeqs: number[] = [];

    await Promise.all(
      Array.from({ length: 50 }, () => {
        return new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
          clients.push(ws);
          ws.on('open', () => resolve());
          ws.on('error', reject);
        });
      })
    );

    const start = Date.now();
    const deliveryPromises = clients.map(
      (ws) =>
        new Promise<void>((resolve) => {
          ws.once('message', (raw) => {
            const msg = JSON.parse(raw.toString());
            receivedSeqs.push(msg.seq);
            resolve();
          });
        })
    );

    wsServer.broadcastBall('demo', makeBall(101, 4));
    await Promise.all(deliveryPromises);
    const elapsedMs = Date.now() - start;

    expect(receivedSeqs).toHaveLength(50);
    expect(receivedSeqs.every((s) => s === 101)).toBe(true);
    expect(elapsedMs).toBeLessThan(1000);

    clients.forEach((ws) => ws.close());
  });

  it('replays missed balls in ascending order without duplicates on reconnect', async () => {
    const replayed: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=101`);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        replayed.push(msg.seq);
        if (replayed.length === 2) {
          ws.close();
          resolve();
        }
      });
      ws.on('error', reject);
    });

    expect(replayed).toEqual([102, 103]);
  });
});

describe('Phase 2: Chat Moderation, Rate Limit, Predictions & AI Fallback', () => {
  it('blocks abusive chat messages via moderation filter', async () => {
    const blocked = await moderateChatMessage('You are a fucking idiot');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBeTruthy();

    const allowed = await moderateChatMessage('What a cover drive!');
    expect(allowed.allowed).toBe(true);
  });

  it('enforces 5 messages per 10 seconds rate limit', () => {
    const uid = 77777;
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
      expect(checkChatRateLimit(uid, t0 + i * 500)).toBe(true);
    }
    expect(checkChatRateLimit(uid, t0 + 3000)).toBe(false);
  });

  it('calculates prediction points accurately', () => {
    expect(getBucketForRuns(4)).toBe('0-5');
    expect(getBucketForRuns(8)).toBe('6-10');
    expect(getBucketForRuns(15)).toBe('11+');
    expect(calculatePredictionPoints('0-5', '0-5').points).toBe(10);
    expect(calculatePredictionPoints('0-5', '6-10').points).toBe(3);
    expect(calculatePredictionPoints('0-5', '11+').points).toBe(0);
  });

  it('provides deterministic fallback commentary and safe AI Q&A fallback', async () => {
    const wicketBall = makeBall(50, 0, 1);
    expect(buildFallbackCommentary(wicketBall)).toContain('OUT!');

    const answer = await answerMatchQuestion('Who is the top scorer?', {});
    expect(typeof answer).toBe('string');
    expect(answer.length).toBeGreaterThan(10);
  });
});
