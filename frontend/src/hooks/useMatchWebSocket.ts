import { useEffect, useRef, useState } from 'react';

export interface WsEvent {
  type: 'ball' | 'commentary' | 'chat' | 'leaderboard_update' | 'innings_summary';
  seq?: number;
  data: Record<string, unknown>;
}

export function useMatchWebSocket(
  matchId: string,
  initialSince: number,
  onEvent: (event: WsEvent) => void
) {
  const [connected, setConnected] = useState(false);
  const lastSeqRef = useRef(initialSince);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (initialSince > lastSeqRef.current) {
      lastSeqRef.current = initialSince;
    }
  }, [initialSince]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const wsBase =
        import.meta.env.VITE_WS_URL ||
        `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
      const url = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        if (!unmounted) setConnected(true);
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data) as WsEvent;
          if (parsed.type === 'ball' && typeof parsed.seq === 'number') {
            if (parsed.seq <= lastSeqRef.current) return; // deduplicate
            lastSeqRef.current = parsed.seq;
          }
          onEventRef.current(parsed);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        reconnectTimer = setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [matchId]);

  return { connected };
}
