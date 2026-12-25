import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { runMigrations } from './db/migrate';
import { seedDatabase } from './db/seed';
import { execute, closePool } from './db/pool';
import { wsServer } from './ws/wsServer';
import { simulatorService } from './services/simulatorService';
import { generateBallCommentary, generateInningsSummary } from './services/geminiService';
import { scoreOverPredictions } from './services/predictionService';
import { calculateScoreboard } from './services/scoreboardService';

async function bootstrap() {
  try {
    await runMigrations();
    await seedDatabase();
  } catch (err) {
    console.error('Database initialization warning:', err);
  }

  const app = createApp();
  const server = http.createServer(app);
  wsServer.attach(server);

  simulatorService.setOnBallGenerated((ball, context) => {
    // 1. Broadcast ball immediately (never blocked by AI)
    wsServer.broadcastBall(ball.match_id, ball);

    // 2. Score predictions if an over completed
    if (context.overCompleted !== null) {
      scoreOverPredictions(ball.match_id, ball.innings, context.overCompleted)
        .then((scoredCount) => {
          if (scoredCount > 0) {
            wsServer.broadcastEvent(ball.match_id, {
              type: 'leaderboard_update',
              data: { innings: ball.innings, over: context.overCompleted },
            });
          }
        })
        .catch((err) => console.error('Prediction scoring error:', err));
    }

    // 3. Async AI commentary (never blocks live broadcast)
    generateBallCommentary(ball)
      .then(async ({ text, source }) => {
        await execute(
          `INSERT IGNORE INTO commentary (match_id, ball_seq, text, source)
           VALUES (?, ?, ?, ?)`,
          [ball.match_id, ball.seq, text, source]
        );
        wsServer.broadcastEvent(ball.match_id, {
          type: 'commentary',
          data: {
            ball_seq: ball.seq,
            over_number: ball.over_number,
            ball_number: ball.ball_number,
            text,
            source,
          },
        });
      })
      .catch((err) => console.error('Async commentary error:', err));

    // 4. Async AI innings summary (Bonus G2)
    if (context.inningsCompleted !== null) {
      const completedInningsNum = context.inningsCompleted;
      calculateScoreboard(ball.match_id)
        .then(async (sb) => {
          if (!sb) return;
          const inn = sb.inningsSummary.find((i) => i.inningsNumber === completedInningsNum);
          if (!inn) return;
          const summary = await generateInningsSummary(inn);
          await execute(
            'UPDATE innings SET summary = ? WHERE match_id = ? AND innings_number = ?',
            [summary, ball.match_id, completedInningsNum]
          );
          wsServer.broadcastEvent(ball.match_id, {
            type: 'innings_summary',
            data: { inningsNumber: completedInningsNum, summary },
          });
        })
        .catch((err) => console.error('Innings summary error:', err));
    }
  });

  server.listen(env.port, () => {
    console.log(`Krikbuzz Live backend listening on http://localhost:${env.port}`);
    if (env.simulatorEnabled) {
      simulatorService.start();
    }
  });

  const shutdown = async () => {
    simulatorService.stop();
    wsServer.close();
    server.close();
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap();
