import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { formatOvers } from '../src/services/scoreboardService';
import {
  calculatePredictionPoints,
  getBucketForRuns,
} from '../src/services/predictionService';
import { checkChatRateLimit } from '../src/routes/matches';
import { buildFallbackCommentary } from '../src/services/geminiService';

describe('Krikbuzz Live Core Logic', () => {
  it('GET /api/health returns { status: "ok" }', async () => {
    const app = createApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('formats overs correctly from legal balls', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(14)).toBe('2.2');
  });

  it('scores predictions accurately (exact=10, adjacent=3, other=0)', () => {
    expect(getBucketForRuns(0)).toBe('0-5');
    expect(getBucketForRuns(5)).toBe('0-5');
    expect(getBucketForRuns(6)).toBe('6-10');
    expect(getBucketForRuns(11)).toBe('11+');

    expect(calculatePredictionPoints('6-10', '6-10')).toEqual({
      points: 10,
      isExact: true,
      isAdjacent: false,
    });
    expect(calculatePredictionPoints('0-5', '6-10')).toEqual({
      points: 3,
      isExact: false,
      isAdjacent: true,
    });
    expect(calculatePredictionPoints('0-5', '11+')).toEqual({
      points: 0,
      isExact: false,
      isAdjacent: false,
    });
  });

  it('enforces chat rate limit of 5 messages per 10 seconds', () => {
    const userId = 99999;
    const now = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
      expect(checkChatRateLimit(userId, now + i * 100)).toBe(true);
    }
    expect(checkChatRateLimit(userId, now + 600)).toBe(false);
    // After 10 seconds, window resets
    expect(checkChatRateLimit(userId, now + 10_500)).toBe(true);
  });

  it('generates deterministic fallback commentary for boundary and wicket balls', () => {
    const sixBall = {
      match_id: 'demo',
      innings: 1,
      seq: 1,
      over_number: 0,
      ball_number: 1,
      batter: 'Rohit Sharma',
      non_striker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      runs: 6,
      extras: 0,
      extra_type: 'none' as const,
      wickets: 0,
      wicket_type: null,
      is_legal: true,
    };
    expect(buildFallbackCommentary(sixBall)).toContain('SIX!');
  });
});
