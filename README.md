# Krikbuzz Live — Real-Time Cricket Match Centre

Production-ready, real-time cricket match centre with live ball-by-ball simulation, WebSocket replay, over predictions & leaderboard, AI-moderated fan chat, AI commentary, and a grounded Ask the Match AI assistant.

## Architecture

- **Frontend**: React 19 + Vite + TypeScript + Tailwind CSS
- **Backend**: Node.js + Express + TypeScript + Native WebSocket (`ws`)
- **Database**: MySQL 8.0 (`mysql2/promise` connection pool + ACID transactions)
- **Auth**: JWT + `bcryptjs` with strict server-side role enforcement (`fan` / `admin`)
- **AI**: Google Gemini API (`@google/genai`) for chat moderation, async ball commentary, grounded Q&A, and innings summaries
- **Optional Scaling**: Redis Pub/Sub (`ioredis`) for multi-instance WebSocket broadcasting

```mermaid
flowchart LR
  Client[React + Vite Frontend] -->|REST /api/*| Express[Express API]
  Client -->|WS /ws?matchId=demo&since=N| WS[WebSocket Server]
  Express --> MySQL[(MySQL 8.0)]
  WS --> MySQL
  Sim[Ball Simulator] -->|ACID Tx| MySQL
  Sim -->|Broadcast| WS
  Sim -.->|Async| Gemini[Google Gemini API]
  WS <-->|Optional Pub/Sub| Redis[(Redis)]
```

## Prerequisites

- Node.js 20+
- MySQL 8.0+
- Google Gemini API Key (optional for local fallback commentary, required for AI moderation/Q&A)

## Setup & Installation

1. **Configure Environment**
   Copy `.env.example` to `.env` and fill in your MySQL credentials, `JWT_SECRET`, and `GEMINI_API_KEY`.

2. **Install & Run Backend**
   ```bash
   cd backend
   npm install
   npm run migrate
   npm run seed
   npm run dev
   ```
   Default seeded admin: `admin@krikbuzz.live` / `Admin123!`

3. **Install & Run Frontend**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

## API Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` → `{ "token": "...", "user": {...} }` (always assigns `fan` role)
- `POST /api/auth/login` → `{ "token": "...", "user": {...} }`
- `GET /api/matches`
- `GET /api/matches/:id` (live scoreboard calculated from stored balls)
- `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }`
- `POST /api/matches/:id/simulate` (Admin only)
- `POST /api/matches/:id/predictions` (`0-5`, `6-10`, `11+`)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` (rate limited 5/10s, Gemini AI moderated, HTTP 422 on blocked)
- `POST /api/matches/:id/ask` (grounded in verified MySQL stats)

## WebSocket Real-Time & Replay

Connect to `/ws?matchId=demo&since=0`.
On connect/reconnect, the server queries `balls` with `seq > since` ordered by `seq ASC`, replays missed balls before flushing any buffered live balls, and deduplicates by `lastSentSeq`.

## Testing

```bash
cd backend
npm test
```

## Deployment

- **Frontend**: Deploy `frontend/` to Vercel (`npm run build`, output `dist/`). Set `VITE_API_URL` and `VITE_WS_URL`.
- **Backend**: Deploy `backend/` to Render or Railway (`npm run build && npm start`).
