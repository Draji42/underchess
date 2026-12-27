import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { COMBAT_GRACE_MS } from '../shared/rules';
import type {
  ClientToServerEvents,
  Color,
  GameEvent,
  ServerToClientEvents,
  SessionData,
  Square,
} from '../shared/types';
import {
  attachSocket,
  beginPlacement,
  createRoom,
  detachSocket,
  makeMove,
  newSessionKey,
  placeMine,
  readyMines,
  registerCombatHit,
  registerHeartPosition,
  resolveCombat,
  seatBySession,
  serializeFor,
  type Room,
} from './game';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');

// Bazı ortamlar PORT=0 gönderir; bu durumda sabit geliştirme portuna düş.
const parsedPort = Number(process.env.PORT);
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3001;
const HOST = process.env.HOST || '0.0.0.0';
const ROOM_TTL_MS = 15 * 60 * 1000;
const FINISHED_ROOM_TTL_MS = 5 * 60 * 1000;

const app = express();
app.disable('x-powered-by');
app.use(express.json());

const rooms = new Map<string, Room>();
const combatTimers = new Map<string, NodeJS.Timeout>();

type SessionRef = { roomCode: string; color: Color };

const httpServer = http.createServer(app);
// Netlify gibi farklı bir alan adından gelen bağlantılara izin ver.
// CLIENT_ORIGIN boş veya "*" ise tüm kaynaklara açıktır; virgülle ayrılmış liste de kabul edilir.
const parsedOrigin = (process.env.CLIENT_ORIGIN ?? '').trim();
const corsOrigin =
  !parsedOrigin || parsedOrigin === '*'
    ? true
    : parsedOrigin.split(',').map((item) => item.trim()).filter(Boolean);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  serveClient: false,
  cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
});

/* ------------------------------------------------------------------ */
/* Yardımcılar                                                         */
/* ------------------------------------------------------------------ */

function removeRoom(code: string): void {
  const timer = combatTimers.get(code);
  if (timer) clearTimeout(timer);
  combatTimers.delete(code);
  rooms.delete(code);
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 2000; attempt += 1) {
    const code = String(crypto.randomInt(100_000, 1_000_000));
    if (!rooms.has(code)) return code;
  }
  throw new Error('Boş oda kodu bulunamadı.');
}

function reply(ack: ((res: never) => void) | undefined, res: unknown): void {
  if (typeof ack === 'function') (ack as (response: unknown) => void)(res);
}

function sessionData(room: Room, color: Color, sessionKey: string): SessionData {
  return {
    roomCode: room.code,
    sessionKey,
    color,
    state: serializeFor(room, color),
  };
}

/** Her oyuncuya yalnızca kendi görünümünü gönderir. Mayın haritası burada yoktur. */
function broadcastState(room: Room): void {
  for (const color of ['w', 'b'] as Color[]) {
    const seat = room.seats[color];
    if (!seat?.socketId) continue;
    io.to(seat.socketId).emit('state', serializeFor(room, color));
  }
}

function emitEvents(room: Room, events: GameEvent[]): void {
  for (const event of events) {
    io.to(room.code).emit('game:event', event);
  }
}

function socketSession(
  socket: { id: string; data: { session?: SessionRef } },
): { room: Room; color: Color } | null {
  const ref = socket.data.session;
  if (!ref) return null;
  const room = rooms.get(ref.roomCode);
  if (!room) return null;
  const seat = room.seats[ref.color];
  if (!seat || seat.socketId !== socket.id) return null;
  return { room, color: ref.color };
}

/** Socket'i oyuncu koltuğuna bağlar; aynı koltuk için eski bağlantıyı düşürür. */
function bindSeat(room: Room, color: Color, socket: import('socket.io').Socket): void {
  const seat = room.seats[color];
  if (!seat) return;

  if (seat.socketId && seat.socketId !== socket.id) {
    const previous = io.sockets.sockets.get(seat.socketId);
    if (previous) {
      previous.leave(room.code);
      previous.data.session = undefined;
      previous.emit('session:replaced');
    }
  }

  const previousRef = socket.data.session as SessionRef | undefined;
  if (previousRef && (previousRef.roomCode !== room.code || previousRef.color !== color)) {
    const previousRoom = rooms.get(previousRef.roomCode);
    if (previousRoom) {
      detachSocket(previousRoom, previousRef.color, socket.id);
      socket.leave(previousRoom.code);
      if (previousRoom.status === 'waiting') {
        removeRoom(previousRoom.code);
      } else {
        broadcastState(previousRoom);
      }
    }
  }

  attachSocket(room, color, socket.id);
  socket.data.session = { roomCode: room.code, color } satisfies SessionRef;
  socket.join(room.code);
}

function scheduleCombatResolution(room: Room): void {
  const combat = room.combat;
  if (!combat) return;
  const existing = combatTimers.get(room.code);
  if (existing) clearTimeout(existing);
  const delay = Math.max(0, combat.endsAt + COMBAT_GRACE_MS - Date.now());
  const timer = setTimeout(() => {
    combatTimers.delete(room.code);
    resolveCombatForRoom(room.code);
  }, delay);
  combatTimers.set(room.code, timer);
}

function resolveCombatForRoom(code: string): void {
  const room = rooms.get(code);
  if (!room) return;
  const resolution = resolveCombat(room);
  if (!resolution) {
    broadcastState(room);
    return;
  }
  // Önce sonuç kartı, sonra yan etkiler ve güncel tahta.
  io.to(room.code).emit('combat:resolved', resolution.resolved);
  emitEvents(room, resolution.events);
  broadcastState(room);
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, now: Date.now() });
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('text/plain')
      .send('Satranç Ruh sunucusu çalışıyor. Geliştirme için: npm run dev → http://127.0.0.1:5173');
  });
}

/* ------------------------------------------------------------------ */
/* Socket.io                                                           */
/* ------------------------------------------------------------------ */

io.on('connection', (socket) => {
  socket.on('room:create', (ack) => {
    if (socket.data.session) {
      reply(ack, { ok: false, error: 'Zaten bir odadasın.' });
      return;
    }
    try {
      const code = generateRoomCode();
      const sessionKey = newSessionKey();
      const room = createRoom(code, sessionKey);
      rooms.set(code, room);
      bindSeat(room, 'w', socket);
      broadcastState(room);
      reply(ack, { ok: true, data: sessionData(room, 'w', sessionKey) });
    } catch {
      reply(ack, { ok: false, error: 'Oda kurulamadı. Lütfen tekrar dene.' });
    }
  });

  socket.on('room:join', (payload, ack) => {
    if (socket.data.session) {
      reply(ack, { ok: false, error: 'Zaten bir odadasın.' });
      return;
    }
    const code = String(payload?.code ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      reply(ack, { ok: false, error: 'Oda kodu 6 haneli olmalı.' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      reply(ack, { ok: false, error: 'Bu kodla bir oda bulunamadı.' });
      return;
    }
    if (room.status !== 'waiting' || room.seats.b) {
      reply(ack, { ok: false, error: 'Bu oda dolu ya da maç çoktan başlamış.' });
      return;
    }

    const sessionKey = newSessionKey();
    room.seats.b = {
      color: 'b',
      sessionKey,
      socketId: null,
      connected: false,
    };
    beginPlacement(room);
    bindSeat(room, 'b', socket);
    broadcastState(room);
    reply(ack, { ok: true, data: sessionData(room, 'b', sessionKey) });
  });

  socket.on('session:resume', (payload, ack) => {
    const roomCode = String(payload?.roomCode ?? '');
    const sessionKey = String(payload?.sessionKey ?? '');
    if (!roomCode || !sessionKey) {
      reply(ack, { ok: false, error: 'Eksik oturum bilgisi.' });
      return;
    }
    const room = rooms.get(roomCode);
    if (!room) {
      reply(ack, { ok: false, error: 'Oda artık mevcut değil.' });
      return;
    }
    const seat = seatBySession(room, sessionKey);
    if (!seat) {
      reply(ack, { ok: false, error: 'Oturum anahtarı geçersiz.' });
      return;
    }

    bindSeat(room, seat.color, socket);
    room.updatedAt = Date.now();
    broadcastState(room);
    reply(ack, { ok: true, data: sessionData(room, seat.color, sessionKey) });
  });

  socket.on('room:leave', (ack) => {
    const ctx = socketSession(socket);
    if (!ctx) {
      reply(ack, { ok: true, data: null });
      return;
    }
    const { room, color } = ctx;
    const otherColor: Color = color === 'w' ? 'b' : 'w';
    const otherSeat = room.seats[otherColor];
    const otherSocketId = otherSeat?.socketId ?? null;

    socket.leave(room.code);
    socket.data.session = undefined;
    detachSocket(room, color, socket.id);

    // Oda hemen kapatılır; rakip 15 dakika beklemez.
    removeRoom(room.code);

    if (otherSocketId) {
      const other = io.sockets.sockets.get(otherSocketId);
      if (other) {
        other.leave(room.code);
        other.data.session = undefined;
        other.emit('room:closed', {
          message: 'Rakip odadan ayrıldı. Oda kapatıldı.',
        });
      }
    }
    reply(ack, { ok: true, data: null });
  });

  socket.on('mine:place', (payload, ack) => {
    const ctx = socketSession(socket);
    if (!ctx) {
      reply(ack, { ok: false, error: 'Oturum bulunamadı. Lütfen sayfayı yenile.' });
      return;
    }
    const raw = payload?.square as Partial<Square> | undefined;
    const outcome = placeMine(ctx.room, ctx.color, {
      r: Number(raw?.r),
      c: Number(raw?.c),
    });
    if (!outcome.ok) {
      reply(ack, { ok: false, error: outcome.error });
      return;
    }
    broadcastState(ctx.room);
    reply(ack, { ok: true, data: null });
  });

  socket.on('mine:ready', (ack) => {
    const ctx = socketSession(socket);
    if (!ctx) {
      reply(ack, { ok: false, error: 'Oturum bulunamadı. Lütfen sayfayı yenile.' });
      return;
    }
    const outcome = readyMines(ctx.room, ctx.color);
    if (!outcome.ok) {
      reply(ack, { ok: false, error: outcome.error });
      return;
    }
    // İki oyuncu da hazırsa oda 'playing' durumuna geçer; istemciler tahtaya girer.
    broadcastState(ctx.room);
    reply(ack, { ok: true, data: null });
  });

  socket.on('game:move', (payload, ack) => {
    const ctx = socketSession(socket);
    if (!ctx) {
      reply(ack, { ok: false, error: 'Oturum bulunamadı. Lütfen sayfayı yenile.' });
      return;
    }
    const { room, color } = ctx;
    const pieceId = String(payload?.pieceId ?? '');
    const rawTo = payload?.to as Partial<Square> | undefined;
    const to: Square = { r: Number(rawTo?.r), c: Number(rawTo?.c) };

    const outcome = makeMove(room, color, pieceId, to);
    if (outcome.kind === 'error') {
      reply(ack, { ok: false, error: outcome.error });
      return;
    }
    if (outcome.kind === 'normal') {
      emitEvents(room, outcome.events);
      broadcastState(room);
      reply(ack, { ok: true, kind: 'normal' });
      return;
    }

    scheduleCombatResolution(room);
    broadcastState(room);
    reply(ack, { ok: true, kind: 'combat' });
  });

  socket.on('combat:hit', (payload, ack) => {
    const ctx = socketSession(socket);
    if (!ctx) {
      reply(ack, { ok: false, error: 'Oturum bulunamadı.' });
      return;
    }
    const outcome = registerCombatHit(
      ctx.room,
      ctx.color,
      String(payload?.combatId ?? ''),
      Date.now(),
    );
    if (!outcome.ok) {
      reply(ack, { ok: false, error: outcome.error ?? 'Çarpışma kaydedilemedi.' });
      return;
    }
    reply(ack, { ok: true, data: { hits: outcome.hits ?? 1 } });
    // Vuruş sayısı her iki tarafa da yansısın (Vezir saldırısında 3 vuruş hakkı).
    broadcastState(ctx.room);
  });

  socket.on('combat:heart', (payload) => {
    const ctx = socketSession(socket);
    if (!ctx) return;
    const point = registerHeartPosition(
      ctx.room,
      ctx.color,
      String(payload?.combatId ?? ''),
      Number(payload?.x),
      Number(payload?.y),
    );
    if (!point) return;
    // Yalnızca saldırgana (odadaki diğer soket) canlı kalp konumu gider.
    socket.to(ctx.room.code).emit('combat:heart', {
      combatId: String(payload.combatId),
      x: point.x,
      y: point.y,
    });
  });

  socket.on('disconnect', () => {
    const ctx = socketSession(socket);
    if (!ctx) return;
    detachSocket(ctx.room, ctx.color, socket.id);
    broadcastState(ctx.room);
  });
});

/* ------------------------------------------------------------------ */
/* Periyodik temizlik                                                  */
/* ------------------------------------------------------------------ */

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyConnected = Boolean(room.seats.w.connected || room.seats.b?.connected);
    if (anyConnected) continue;
    const ttl = room.status === 'finished' ? FINISHED_ROOM_TTL_MS : ROOM_TTL_MS;
    if (now - room.updatedAt > ttl) removeRoom(code);
  }
}, 60_000);
cleanupTimer.unref();

function lanAddresses(): string[] {
  const result: string[] = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) result.push(entry.address);
    }
  }
  return result;
}

httpServer.listen(PORT, HOST, () => {
  console.log(`[satranc-ruh] server ready on http://${HOST}:${PORT}`);
  if (HOST === '0.0.0.0') {
    console.log(`[satranc-ruh] yerel:   http://127.0.0.1:${PORT}`);
    for (const ip of lanAddresses()) {
      console.log(`[satranc-ruh] ağdan:   http://${ip}:${PORT}`);
    }
  }
  if (!fs.existsSync(distDir)) {
    console.log('[satranc-ruh] dist/ yok. Geliştirme için Vite (npm run dev) kullanın.');
  }
});

function shutdown(): void {
  clearInterval(cleanupTimer);
  io.close();
  httpServer.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
