import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env';
import { BallRecord } from '../types';

let aiClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI | null {
  if (!env.geminiApiKey || env.geminiApiKey === 'your_gemini_api_key') {
    return null;
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return aiClient;
}

const BLOCKED_PATTERNS = [
  /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|bastard\w*|dick\w*|cunt\w*|whore\w*|slut\w*)\b/i,
  /\b(kill\s+you|murder|die\s+you|rape|terrorist|bomb)\b/i,
  /\b(nigger|faggot|retard|chink|spic)\b/i,
];

function containsBlockedLanguage(text: string): boolean {
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(text));
}

export async function moderateChatMessage(
  text: string
): Promise<{ allowed: boolean; reason?: string }> {
  if (containsBlockedLanguage(text)) {
    return { allowed: false, reason: 'Message contains abusive or threatening language.' };
  }

  const client = getClient();
  if (!client) {
    // Local filter already passed; allow when no API key is configured
    return { allowed: true };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const response = await client.models.generateContent({
      model: env.geminiModel,
      contents: `You are a strict sports chat moderator. Classify whether the following fan chat message is abusive, hateful, threatening, harassing, or sexually explicit.
Reply ONLY with JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.
Message: "${text.replace(/"/g, '\\"')}"`,
    });

    clearTimeout(timeout);
    const raw = response.text?.trim() || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { allowed: false, reason: 'Moderation check could not verify message safety.' };
    }
    const parsed = JSON.parse(jsonMatch[0]) as { allowed?: boolean; reason?: string };
    if (parsed.allowed === true) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: parsed.reason || 'Message flagged by AI moderation.',
    };
  } catch (err) {
    console.error('Gemini moderation error:', err);
    // Fail closed: do not silently allow if moderation fails unexpectedly
    return { allowed: false, reason: 'Moderation service temporarily unavailable.' };
  }
}

export function buildFallbackCommentary(ball: BallRecord): string {
  const overBall = `${ball.over_number}.${ball.ball_number}`;
  if (ball.wickets > 0) {
    return `${overBall}: OUT! ${ball.bowler} strikes! ${ball.batter} departs (${ball.wicket_type || 'out'}).`;
  }
  if (ball.extra_type === 'wide') {
    return `${overBall}: Wide ball from ${ball.bowler}, ${ball.extras} extra run added.`;
  }
  if (ball.extra_type === 'no_ball') {
    return `${overBall}: No-ball! ${ball.bowler} oversteps, ${ball.runs + ball.extras} runs to the total.`;
  }
  if (ball.extra_type === 'bye' || ball.extra_type === 'leg_bye') {
    return `${overBall}: ${ball.extra_type === 'bye' ? 'Bye' : 'Leg-bye'}, ${ball.extras} run taken.`;
  }
  if (ball.runs === 6) {
    return `${overBall}: SIX! ${ball.batter} launches ${ball.bowler} high over the boundary!`;
  }
  if (ball.runs === 4) {
    return `${overBall}: FOUR! Crisp stroke by ${ball.batter} off ${ball.bowler} races to the fence.`;
  }
  if (ball.runs === 0) {
    return `${overBall}: Dot ball. Tight delivery from ${ball.bowler} to ${ball.batter}.`;
  }
  return `${overBall}: ${ball.batter} works ${ball.bowler} away for ${ball.runs} run${ball.runs > 1 ? 's' : ''}.`;
}

export async function generateBallCommentary(
  ball: BallRecord
): Promise<{ text: string; source: 'ai' | 'fallback' }> {
  const client = getClient();
  if (!client) {
    return { text: buildFallbackCommentary(ball), source: 'fallback' };
  }

  try {
    const response = await client.models.generateContent({
      model: env.geminiModel,
      contents: `Write ONE short, exciting cricket commentary sentence (max 22 words) using ONLY these exact ball facts. Do NOT invent any player stats, scores, or history.
Ball: Over ${ball.over_number}.${ball.ball_number}, Bowler: ${ball.bowler}, Batter: ${ball.batter}, Runs: ${ball.runs}, Extras: ${ball.extras} (${ball.extra_type}), Wickets: ${ball.wickets} (${ball.wicket_type || 'none'}).`,
    });

    const text = response.text?.trim();
    if (!text) {
      return { text: buildFallbackCommentary(ball), source: 'fallback' };
    }
    return { text, source: 'ai' };
  } catch {
    return { text: buildFallbackCommentary(ball), source: 'fallback' };
  }
}

export async function answerMatchQuestion(
  question: string,
  verifiedStats: Record<string, unknown>
): Promise<string> {
  const client = getClient();
  if (!client) {
    return 'AI assistant is not configured (missing GEMINI_API_KEY). Please check the live scoreboard for verified match statistics.';
  }

  try {
    const response = await client.models.generateContent({
      model: env.geminiModel,
      contents: `You are Krikbuzz Live's Match AI Assistant.
STRICT RULES:
1. Answer ONLY using the verified JSON match data below.
2. NEVER invent, estimate, or extrapolate any numbers or statistics.
3. If the requested information is not present in the verified data, say clearly that the information is unavailable.
4. Restrict answers to this current match only.

Verified Match Data:
${JSON.stringify(verifiedStats, null, 2)}

User Question: ${question}`,
    });

    return (
      response.text?.trim() ||
      'Information is currently unavailable from the match data.'
    );
  } catch (err) {
    console.error('Gemini Ask the Match error:', err);
    return 'Unable to reach the AI assistant right now. Please try again shortly.';
  }
}

export async function generateInningsSummary(
  inningsStats: Record<string, unknown>
): Promise<string> {
  const client = getClient();
  if (!client) {
    return `Innings Summary: ${inningsStats.battingTeam} scored ${inningsStats.totalRuns}/${inningsStats.wickets} in ${inningsStats.overs} overs.`;
  }

  try {
    const response = await client.models.generateContent({
      model: env.geminiModel,
      contents: `Generate a concise cricket innings summary with EXACTLY 3 bullet-point highlights using ONLY the verified innings data below. Do not invent any statistics.
Innings Data:
${JSON.stringify(inningsStats, null, 2)}`,
    });
    return (
      response.text?.trim() ||
      `Innings Summary: ${inningsStats.battingTeam} scored ${inningsStats.totalRuns}/${inningsStats.wickets} in ${inningsStats.overs} overs.`
    );
  } catch {
    return `Innings Summary: ${inningsStats.battingTeam} scored ${inningsStats.totalRuns}/${inningsStats.wickets} in ${inningsStats.overs} overs.`;
  }
}
