import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { URL } from 'url';
import Redis from 'ioredis';
import { getMatchBallsSince } from '../services/scoreboardService';
import { BallRecord } from '../types';
import { env } from '../config/env';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  replaying: boolean;
  lastSentSeq: number;
  liveBuffer: BallRecord[];
}

class MatchWebSocketServer {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientState>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private redisPub: Redis | null = null;
  private redisSub: Redis | null = null;
  private instanceId = Math.random().toString(36).slice(2, 10);

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    if (env.redisUrl) {
      this.setupRedis(env.redisUrl);
    }

    this.wss.on('connection', async (ws, req) => {
      const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
      const matchId = reqUrl.searchParams.get('matchId') || 'demo';
      const sinceParam = parseInt(reqUrl.searchParams.get('since') || '0', 10);
      const since = Number.isNaN(sinceParam) || sinceParam < 0 ? 0 : sinceParam;

      const client: ClientState = {
        ws,
        matchId,
        isAlive: true,
        replaying: true,
        lastSentSeq: since,
        liveBuffer: [],
      };
      this.clients.add(client);

      ws.on('pong', () => {
        client.isAlive = true;
      });

      ws.on('close', () => {
        this.clients.delete(client);
      });

      ws.on('error', () => {
        this.clients.delete(client);
      });

      try {
        const missedBalls = await getMatchBallsSince(matchId, since);
        for (const ball of missedBalls) {
          if (ws.readyState !== WebSocket.OPEN) break;
          if (ball.seq > client.lastSentSeq) {
            this.sendBallToClient(client, ball);
          }
        }

        // Flush any live balls that arrived during replay without duplicates
        client.liveBuffer.sort((a, b) => a.seq - b.seq);
        for (const bufferedBall of client.liveBuffer) {
          if (ws.readyState !== WebSocket.OPEN) break;
          if (bufferedBall.seq > client.lastSentSeq) {
            this.sendBallToClient(client, bufferedBall);
          }
        }
        client.liveBuffer = [];
        client.replaying = false;
      } catch (err) {
        console.error('WebSocket replay error:', err);
        client.replaying = false;
      }
    });

    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          this.clients.delete(client);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }, 30000);
  }

  private setupRedis(redisUrl: string): void {
    try {
      this.redisPub = new Redis(redisUrl);
      this.redisSub = new Redis(redisUrl);
      this.redisSub.subscribe('krikbuzz:events', (err) => {
        if (err) console.error('Redis subscribe error:', err);
      });
      this.redisSub.on('message', (_channel, raw) => {
        try {
          const msg = JSON.parse(raw) as {
            origin: string;
            matchId: string;
            payload: Record<string, unknown>;
          };
          if (msg.origin === this.instanceId) return; // Avoid duplicate broadcast
          if (msg.payload.type === 'ball') {
            this.deliverBallLocally(msg.matchId, msg.payload.data as BallRecord);
          } else {
            this.deliverEventLocally(msg.matchId, msg.payload);
          }
        } catch (err) {
          console.error('Redis message parse error:', err);
        }
      });
      console.log('Redis Pub/Sub connected for WebSocket scaling.');
    } catch (err) {
      console.error('Redis setup failed, continuing with local broadcast:', err);
    }
  }

  private sendBallToClient(client: ClientState, ball: BallRecord): void {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    if (ball.seq <= client.lastSentSeq) return;
    client.lastSentSeq = ball.seq;
    client.ws.send(
      JSON.stringify({
        type: 'ball',
        seq: ball.seq,
        data: ball,
      })
    );
  }

  private deliverBallLocally(matchId: string, ball: BallRecord): void {
    for (const client of this.clients) {
      if (client.matchId !== matchId) continue;
      if (client.replaying) {
        client.liveBuffer.push(ball);
      } else {
        this.sendBallToClient(client, ball);
      }
    }
  }

  private deliverEventLocally(matchId: string, payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.matchId !== matchId) continue;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  broadcastBall(matchId: string, ball: BallRecord): void {
    this.deliverBallLocally(matchId, ball);
    if (this.redisPub) {
      this.redisPub
        .publish(
          'krikbuzz:events',
          JSON.stringify({
            origin: this.instanceId,
            matchId,
            payload: { type: 'ball', seq: ball.seq, data: ball },
          })
        )
        .catch((err) => console.error('Redis publish error:', err));
    }
  }

  broadcastEvent(matchId: string, payload: Record<string, unknown>): void {
    this.deliverEventLocally(matchId, payload);
    if (this.redisPub) {
      this.redisPub
        .publish(
          'krikbuzz:events',
          JSON.stringify({
            origin: this.instanceId,
            matchId,
            payload,
          })
        )
        .catch((err) => console.error('Redis publish error:', err));
    }
  }

  getConnectedCount(matchId?: string): number {
    if (!matchId) return this.clients.size;
    let count = 0;
    for (const c of this.clients) {
      if (c.matchId === matchId) count++;
    }
    return count;
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.wss?.close();
    this.redisPub?.quit().catch(() => {});
    this.redisSub?.quit().catch(() => {});
  }
}

export const wsServer = new MatchWebSocketServer();
