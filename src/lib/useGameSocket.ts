import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  ClientToServerEvents,
  GameState,
  ServerToClientEvents,
  SessionData,
  Square,
} from '../../shared/types';

const STORAGE_KEY = 'satranc-ruh:session';

/**
 * Sunucu adresi isteğe bağlıdır.
 * - Boşsa istemci aynı kaynağa (same-origin) bağlanır: yerel geliştirme proxy'si
 *   veya sunucunun kendisi `dist/` klasörünü sunduğunda bu çalışır.
 * - Netlify gibi yalnızca statik barındırma kullanılıyorsa `VITE_SERVER_URL`
 *   değişkenine Node/Socket.io sunucusunun canlı adresi yazılır.
 */
const SERVER_URL = ((import.meta.env.VITE_SERVER_URL as string | undefined) ?? '')
  .trim()
  .replace(/\/+$/, '');

export interface StoredSession {
  roomCode: string;
  sessionKey: string;
}

function readStoredSession(): StoredSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.roomCode === 'string' &&
      /^\d{6}$/.test(parsed.roomCode) &&
      typeof parsed.sessionKey === 'string' &&
      parsed.sessionKey.length > 0
    ) {
      return { roomCode: parsed.roomCode, sessionKey: parsed.sessionKey };
    }
  } catch {
    // Bozuk kayıt varsa yok say.
  }
  return null;
}

function writeStoredSession(session: StoredSession | null): void {
  try {
    if (session) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // sessionStorage kapalıysa bağlantı yine de çalışır.
  }
}

export type SocketType = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface ActionError {
  ok: boolean;
  error?: string;
}

export interface GameSocketApi {
  socket: SocketType;
  connected: boolean;
  game: GameState | null;
  creds: StoredSession | null;
  error: string | null;
  clearError: () => void;
  createRoom: () => Promise<ActionError>;
  joinRoom: (code: string) => Promise<ActionError>;
  leaveRoom: () => Promise<void>;
  placeMine: (square: Square) => Promise<ActionError>;
  readyMines: () => Promise<ActionError>;
}

/**
 * Tek Socket.io bağlantısı, oda oturumu ve otomatik geri dönüş mantığı.
 * Oturum anahtarı sessionStorage'da tutulur; sayfa yenilense veya bağlantı
 * kopsa aynı odaya `session:resume` ile geri dönülür.
 */
export function useGameSocket(): GameSocketApi {
  const socket = useMemo<SocketType>(
    () =>
      io(SERVER_URL || undefined, {
        path: '/socket.io',
        autoConnect: true,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 500,
        reconnectionDelayMax: 2500,
        timeout: 8000,
      }),
    [],
  );

  const [connected, setConnected] = useState(false);
  const [game, setGame] = useState<GameState | null>(null);
  const [creds, setCreds] = useState<StoredSession | null>(() => readStoredSession());
  const [error, setError] = useState<string | null>(null);

  const credsRef = useRef<StoredSession | null>(creds);

  const emitWithAck = useCallback(
    <T,>(
      emit: (ack: (response: Ack<T>) => void) => void,
      timeoutMs = 7000,
    ): Promise<Ack<T>> =>
      new Promise((resolve) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          resolve({ ok: false, error: 'Sunucu yanıt vermedi. Lütfen tekrar dene.' });
        }, timeoutMs);
        try {
          emit((response) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            resolve(response);
          });
        } catch {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve({ ok: false, error: 'Sunucuya istek gönderilemedi.' });
        }
      }),
    [],
  );

  const storeSession = useCallback((data: SessionData) => {
    const next: StoredSession = { roomCode: data.roomCode, sessionKey: data.sessionKey };
    credsRef.current = next;
    writeStoredSession(next);
    setCreds(next);
    setGame(data.state);
    setError(null);
  }, []);

  const clearLocalSession = useCallback(() => {
    credsRef.current = null;
    writeStoredSession(null);
    setCreds(null);
    setGame(null);
  }, []);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      const current = credsRef.current;
      if (!current) return;
      const requested = current;
      void emitWithAck<SessionData>((ack) => {
        socket.emit('session:resume', requested, ack);
      }).then((response) => {
        // Bu sırada başka bir oturuma geçildiyse eski yanıtı yok say.
        if (credsRef.current?.sessionKey !== requested.sessionKey) return;
        if (response.ok) {
          setGame(response.data.state);
          return;
        }
        clearLocalSession();
        setError(response.error);
      });
    };

    const onDisconnect = () => {
      setConnected(false);
    };

    const onState = (state: GameState) => {
      setGame(state);
    };

    const onReplaced = () => {
      clearLocalSession();
      setError('Oturumun başka bir sekmede açıldı. Bu sekmede oyuna devam edilemez.');
    };

    const onRoomClosed = (payload: { message: string }) => {
      clearLocalSession();
      setError(payload?.message || 'Oda kapatıldı.');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state', onState);
    socket.on('session:replaced', onReplaced);
    socket.on('room:closed', onRoomClosed);

    if (socket.connected) onConnect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state', onState);
      socket.off('session:replaced', onReplaced);
      socket.off('room:closed', onRoomClosed);
    };
  }, [socket, emitWithAck, clearLocalSession]);

  const createRoom = useCallback(async (): Promise<ActionError> => {
    if (!socket.connected) return { ok: false, error: 'Sunucu bağlantısı yok.' };
    const response = await emitWithAck<SessionData>((ack) => {
      socket.emit('room:create', ack);
    });
    if (!response.ok) return { ok: false, error: response.error };
    storeSession(response.data);
    return { ok: true };
  }, [socket, emitWithAck, storeSession]);

  const joinRoom = useCallback(
    async (code: string): Promise<ActionError> => {
      if (!socket.connected) return { ok: false, error: 'Sunucu bağlantısı yok.' };
      const response = await emitWithAck<SessionData>((ack) => {
        socket.emit('room:join', { code }, ack);
      });
      if (!response.ok) return { ok: false, error: response.error };
      storeSession(response.data);
      return { ok: true };
    },
    [socket, emitWithAck, storeSession],
  );

  const leaveRoom = useCallback(async (): Promise<void> => {
    if (socket.connected) {
      const response = await emitWithAck<null>((ack) => {
        socket.emit('room:leave', ack);
      }, 3000);
      if (!response.ok) {
        // Sunucu eski oturumu unuttuysa temiz bir soket bağlantısı al.
        socket.disconnect();
        socket.connect();
      }
    }
    clearLocalSession();
  }, [socket, emitWithAck, clearLocalSession]);

  const placeMine = useCallback(
    async (square: Square): Promise<ActionError> => {
      if (!socket.connected) return { ok: false, error: 'Sunucu bağlantısı yok.' };
      const response = await emitWithAck<null>((ack) => {
        socket.emit('mine:place', { square }, ack);
      });
      if (!response.ok) return { ok: false, error: response.error };
      return { ok: true };
    },
    [socket, emitWithAck],
  );

  const readyMines = useCallback(async (): Promise<ActionError> => {
    if (!socket.connected) return { ok: false, error: 'Sunucu bağlantısı yok.' };
    const response = await emitWithAck<null>((ack) => {
      socket.emit('mine:ready', ack);
    });
    if (!response.ok) return { ok: false, error: response.error };
    return { ok: true };
  }, [socket, emitWithAck]);

  const clearError = useCallback(() => setError(null), []);

  return {
    socket,
    connected,
    game,
    creds,
    error,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    placeMine,
    readyMines,
  };
}
