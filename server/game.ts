import crypto from 'node:crypto';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  COLOR_NAMES_TR,
  COMBAT_DURATION,
  COMBAT_HIT_TOLERANCE_MS,
  COMBAT_READY_MS,
  HEART_START,
  MINE_COUNT,
  PIECE_HP,
  PIECE_NAMES_TR,
  findPiece,
  getMoveOptions,
  hasAnyLegalMove,
  inBounds,
  isMineZone,
  isStunned,
  otherColor,
  pieceAt,
  requiredDefenderHits,
  createInitialPieces,
} from '../shared/rules';
import type {
  AttackerEffect,
  AttackLock,
  Color,
  CombatOutcome,
  CombatResolved,
  CombatRole,
  CombatSnapshot,
  GameEvent,
  GameState,
  Piece,
  PieceType,
  RoomStatus,
  Square,
} from '../shared/types';

export interface Seat {
  color: Color;
  sessionKey: string;
  socketId: string | null;
  connected: boolean;
}

export interface SecretMine {
  id: string;
  owner: Color;
  r: number;
  c: number;
  active: boolean;
}

export interface ActiveCombat {
  id: string;
  attackerId: string;
  attackerType: PieceType;
  attackerColor: Color;
  defenderId: string;
  defenderType: PieceType;
  defenderColor: Color;
  from: Square;
  to: Square;
  startAt: number;
  endsAt: number;
  durationMs: number;
  seed: number;
  hits: number;
  heart: { x: number; y: number };
  lastHitAt: number | null;
}

export interface PlacementSlot {
  mines: Square[];
  ready: boolean;
}

export interface Room {
  code: string;
  createdAt: number;
  updatedAt: number;
  status: RoomStatus;
  seats: { w: Seat; b: Seat | null };
  turn: Color;
  ply: number;
  pieces: Piece[];
  /** Oyuncuların yerleştirdiği gizli mayın haritası. Koordinatlar istemciye gönderilmez. */
  mines: SecretMine[];
  /** Mayın yerleştirme aşamasının oyuncu başına durumu (sunucuda gizli). */
  placement: { w: PlacementSlot; b: PlacementSlot };
  locks: AttackLock[];
  combat: ActiveCombat | null;
  winner: Color | null;
  winReason: string | null;
  version: number;
  message: string | null;
  eventSeq: number;
  nextCombatId: number;
}

export type MoveOutcome =
  | { kind: 'error'; error: string }
  | { kind: 'normal'; events: GameEvent[] }
  | { kind: 'combat' };

/* ------------------------------------------------------------------ */
/* Mayın yerleştirme aşaması                                           */
/* ------------------------------------------------------------------ */

export type PlacementOutcome = { ok: true } | { ok: false; error: string };

function emptyPlacement(): { w: PlacementSlot; b: PlacementSlot } {
  return {
    w: { mines: [], ready: false },
    b: { mines: [], ready: false },
  };
}

/** İkinci oyuncu katılınca maç yerine kısa mayın yerleştirme aşaması başlar. */
export function beginPlacement(room: Room): void {
  room.status = 'placing';
  room.pieces = [];
  room.mines = [];
  room.placement = emptyPlacement();
  room.locks = [];
  room.combat = null;
  room.turn = 'w';
  room.ply = 0;
  room.winner = null;
  room.winReason = null;
  room.message = null;
  room.nextCombatId = 1;
  bump(room);
}

/** Oyuncu orta sıraya bir mayın koyar; aynı kareye tekrar tıklarsa mayını geri alır. */
export function placeMine(room: Room, color: Color, square: Square): PlacementOutcome {
  if (room.status !== 'placing') {
    return { ok: false, error: 'Mayın yerleştirme aşaması kapalı.' };
  }
  if (!isMineZone(square)) {
    return { ok: false, error: 'Mayınlar yalnızca orta dört sıraya konabilir.' };
  }
  const slot = room.placement[color];
  if (slot.ready) {
    return { ok: false, error: 'Hazır oldun; mayınların kilitlendi.' };
  }
  const existingIndex = slot.mines.findIndex(
    (mine) => mine.r === square.r && mine.c === square.c,
  );
  if (existingIndex >= 0) {
    slot.mines.splice(existingIndex, 1);
  } else {
    if (slot.mines.length >= MINE_COUNT) {
      return { ok: false, error: `En fazla ${MINE_COUNT} mayın koyabilirsin.` };
    }
    slot.mines.push({ r: square.r, c: square.c });
  }
  bump(room);
  return { ok: true };
}

/** Oyuncu hazır der; iki oyuncu da hazır olunca maç başlar. */
export function readyMines(room: Room, color: Color): PlacementOutcome {
  if (room.status !== 'placing') {
    return { ok: false, error: 'Mayın yerleştirme aşaması kapalı.' };
  }
  const slot = room.placement[color];
  if (slot.ready) return { ok: true };
  if (slot.mines.length !== MINE_COUNT) {
    return { ok: false, error: `Hazır olmak için ${MINE_COUNT} mayın yerleştir.` };
  }
  slot.ready = true;
  bump(room);
  if (room.placement.w.ready && room.placement.b.ready) {
    startMatch(room);
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Oda yaşam döngüsü                                                   */
/* ------------------------------------------------------------------ */

export function newSessionKey(): string {
  return crypto.randomBytes(24).toString('hex');
}

function randomSeed(): number {
  return crypto.randomInt(1, 2_147_483_647);
}

export function bump(room: Room): void {
  room.version += 1;
  room.updatedAt = Date.now();
}

export function createRoom(code: string, hostSessionKey: string): Room {
  const now = Date.now();
  return {
    code,
    createdAt: now,
    updatedAt: now,
    status: 'waiting',
    seats: {
      w: { color: 'w', sessionKey: hostSessionKey, socketId: null, connected: false },
      b: null,
    },
    turn: 'w',
    ply: 0,
    pieces: [],
    mines: [],
    placement: emptyPlacement(),
    locks: [],
    combat: null,
    winner: null,
    winReason: null,
    version: 1,
    message: null,
    eventSeq: 0,
    nextCombatId: 1,
  };
}

export function attachSocket(room: Room, color: Color, socketId: string): void {
  const seat = room.seats[color];
  if (!seat) return;
  seat.socketId = socketId;
  seat.connected = true;
  room.updatedAt = Date.now();
}

export function detachSocket(room: Room, color: Color, socketId: string): void {
  const seat = room.seats[color];
  if (!seat || seat.socketId !== socketId) return;
  seat.socketId = null;
  seat.connected = false;
  room.updatedAt = Date.now();
}

export function seatBySession(room: Room, sessionKey: string): Seat | null {
  for (const color of ['w', 'b'] as Color[]) {
    const seat = room.seats[color];
    if (seat && seat.sessionKey === sessionKey) return seat;
  }
  return null;
}

/** İki oyuncu da hazır olunca taşları ve oyuncuların yerleştirdiği mayınları kurar. */
export function startMatch(room: Room): void {
  room.status = 'playing';
  room.pieces = createInitialPieces();
  room.mines = [];
  for (const owner of ['w', 'b'] as Color[]) {
    room.placement[owner].mines.forEach((square, index) => {
      room.mines.push({
        id: `mine_${owner}_${index}`,
        owner,
        r: square.r,
        c: square.c,
        active: true,
      });
    });
  }
  room.placement = emptyPlacement();
  room.locks = [];
  room.combat = null;
  room.turn = 'w';
  room.ply = 0;
  room.winner = null;
  room.winReason = null;
  room.message = null;
  room.nextCombatId = 1;
  bump(room);
}

/* ------------------------------------------------------------------ */
/* İstemciye giden durum (mayınlar asla dahil edilmez)                 */
/* ------------------------------------------------------------------ */

function makeCombatSnapshot(combat: ActiveCombat, viewer: Color): CombatSnapshot {
  const yourRole: CombatRole = viewer === combat.attackerColor ? 'attacker' : 'defender';
  return {
    id: combat.id,
    attackerId: combat.attackerId,
    attackerType: combat.attackerType,
    attackerColor: combat.attackerColor,
    defenderId: combat.defenderId,
    defenderType: combat.defenderType,
    defenderColor: combat.defenderColor,
    from: { ...combat.from },
    to: { ...combat.to },
    startAt: combat.startAt,
    endsAt: combat.endsAt,
    durationMs: combat.durationMs,
    seed: combat.seed,
    heart: { ...combat.heart },
    hits: combat.hits,
    hitsRequired: requiredDefenderHits(combat.attackerType),
    yourRole,
  };
}

export function serializeFor(room: Room, viewer: Color): GameState {
  return {
    roomCode: room.code,
    status: room.status,
    yourColor: viewer,
    turn: room.turn,
    ply: room.ply,
    pieces: room.pieces.map((piece) => ({ ...piece })),
    locks: room.locks.map((lock) => ({
      attackerId: lock.attackerId,
      targetId: lock.targetId,
      square: { ...lock.square },
      expiresTurn: lock.expiresTurn,
    })),
    combat: room.combat ? makeCombatSnapshot(room.combat, viewer) : null,
    placement:
      room.status === 'placing'
        ? {
            // Yalnızca oyuncunun kendi mayınları gider; rakibin mayınları asla gönderilmez.
            mines: room.placement[viewer].mines.map((square) => ({ ...square })),
            required: MINE_COUNT,
            ready: room.placement[viewer].ready,
            opponentReady: room.placement[otherColor(viewer)].ready,
          }
        : null,
    winner: room.winner,
    winReason: room.winReason,
    seats: {
      w: {
        present: true,
        connected: Boolean(room.seats.w?.connected),
      },
      b: {
        present: Boolean(room.seats.b),
        connected: Boolean(room.seats.b?.connected),
      },
    },
    serverNow: Date.now(),
    version: room.version,
    message: room.message,
  };
}

/* ------------------------------------------------------------------ */
/* Hamle ve çatışma motoru                                             */
/* ------------------------------------------------------------------ */

function findMineAt(room: Room, square: Square, ownerColor: Color): SecretMine | undefined {
  return room.mines.find(
    (mine) =>
      mine.active &&
      mine.owner === ownerColor &&
      mine.r === square.r &&
      mine.c === square.c,
  );
}

function removePiece(room: Room, pieceId: string): void {
  room.pieces = room.pieces.filter((piece) => piece.id !== pieceId);
}

function promoteIfNeeded(piece: Piece, events: GameEvent[]): void {
  const lastRow = piece.color === 'w' ? 0 : 7;
  if (piece.type !== 'pawn' || piece.r !== lastRow) return;
  piece.type = 'queen';
  piece.hp = PIECE_HP.queen;
  piece.maxHp = PIECE_HP.queen;
  piece.stunUntilTurn = 0;
  piece.recoilUntilTurn = 0;
  events.push({
    type: 'promotion',
    pieceId: piece.id,
    color: piece.color,
    square: { r: piece.r, c: piece.c },
  });
}

/** Şahı düşen taraf maçı kaybeder. Oyun biterse true döner. */
function checkWin(room: Room, reason: string): boolean {
  const wKing = room.pieces.some((p) => p.color === 'w' && p.type === 'king');
  const bKing = room.pieces.some((p) => p.color === 'b' && p.type === 'king');
  if (wKing && bKing) return false;

  room.status = 'finished';
  room.locks = [];
  room.combat = null;
  if (!wKing && !bKing) {
    room.winner = null;
    room.winReason = 'İki Şah da düştü.';
  } else {
    room.winner = wKing ? 'w' : 'b';
    room.winReason = reason;
  }
  bump(room);
  return true;
}

function cleanupLocks(room: Room): void {
  room.locks = room.locks.filter((lock) => room.ply < lock.expiresTurn);
}

function passTurn(room: Room): void {
  room.ply += 1;
  room.turn = otherColor(room.turn);
  cleanupLocks(room);
}

/** Sıradaki tarafın hiç oynanabilir taşı yoksa (ör. tek taş sersemken) turu otomatik atlar. */
function skipStuckTurns(room: Room, events: GameEvent[]): void {
  let guard = 0;
  while (
    room.status === 'playing' &&
    !room.combat &&
    guard < 3 &&
    !hasAnyLegalMove(room.pieces, room.turn, room.locks, room.ply)
  ) {
    const stuckColor = room.turn;
    events.push({
      type: 'turn_skipped',
      color: stuckColor,
      reason: 'stun',
    });
    passTurn(room);
    room.message = `${COLOR_NAMES_TR[stuckColor]} hamle yapamadı (stun); tur atlandı.`;
    guard += 1;
  }
}

function attackCombat(room: Room, piece: Piece, target: Piece): ActiveCombat {
  const now = Date.now();
  const durationMs = COMBAT_DURATION[piece.type];
  const startAt = now + COMBAT_READY_MS;
  return {
    id: `combat_${room.nextCombatId++}`,
    attackerId: piece.id,
    attackerType: piece.type,
    attackerColor: piece.color,
    defenderId: target.id,
    defenderType: target.type,
    defenderColor: target.color,
    from: { r: piece.r, c: piece.c },
    to: { r: target.r, c: target.c },
    startAt,
    endsAt: startAt + durationMs,
    durationMs,
    seed: randomSeed(),
    hits: 0,
    heart: { ...HEART_START },
    lastHitAt: null,
  };
}

export function makeMove(
  room: Room,
  color: Color,
  pieceId: string,
  to: Square,
): MoveOutcome {
  if (room.status === 'finished') return { kind: 'error', error: 'Maç sona erdi.' };
  if (room.status === 'waiting') return { kind: 'error', error: 'Rakip henüz katılmadı.' };
  if (room.status === 'placing') {
    return { kind: 'error', error: 'Önce mayınlarını yerleştir ve hazır ol.' };
  }
  if (room.combat) return { kind: 'error', error: 'Çatışma sürüyor; tahta kilitli.' };
  if (room.turn !== color) return { kind: 'error', error: 'Sıra rakipte.' };
  if (!inBounds(to.r, to.c) || !Number.isInteger(to.r) || !Number.isInteger(to.c)) {
    return { kind: 'error', error: 'Geçersiz hedef kare.' };
  }

  const piece = findPiece(room.pieces, pieceId);
  if (!piece || piece.color !== color) {
    return { kind: 'error', error: 'Bu taş senin değil.' };
  }
  if (isStunned(piece, room.ply)) {
    return { kind: 'error', error: 'Bu taş sersemledi; bu tur oynayamaz.' };
  }

  const options = getMoveOptions(room.pieces, piece, room.locks, room.ply);
  const move = options.find((option) => option.to.r === to.r && option.to.c === to.c);
  if (!move) {
    return { kind: 'error', error: 'Bu hamle kurala uygun değil.' };
  }
  if (move.locked) {
    return { kind: 'error', error: 'Bu taş, sonraki turunda aynı hedefe saldıramaz.' };
  }

  const target = move.targetId ? findPiece(room.pieces, move.targetId) : undefined;
  if (target) {
    room.combat = attackCombat(room, piece, target);
    room.message = null;
    bump(room);
    return { kind: 'combat' };
  }

  const events: GameEvent[] = [];
  const from = { r: piece.r, c: piece.c };
  piece.r = to.r;
  piece.c = to.c;
  events.push({
    type: 'move',
    pieceId: piece.id,
    color: piece.color,
    pieceType: piece.type,
    from,
    to: { r: to.r, c: to.c },
  });

  // Yalnızca rakibin aktif mayını tetiklenir; kendi mayını güvenlidir ve tükenmez.
  const mine = findMineAt(room, to, otherColor(piece.color));
  if (mine) {
    mine.active = false;
    const victimType = piece.type;
    removePiece(room, piece.id);
    events.push({
      type: 'mine_explode',
      square: { r: to.r, c: to.c },
      ownerColor: mine.owner,
      victimId: piece.id,
      victimType,
      victimColor: piece.color,
    });
    checkWin(
      room,
      `${COLOR_NAMES_TR[piece.color]} ${PIECE_NAMES_TR[victimType]} mayına bastı ve düştü.`,
    );
  } else {
    promoteIfNeeded(piece, events);
  }

  if (room.status === 'playing') {
    room.message = null;
    passTurn(room);
    skipStuckTurns(room, events);
  }
  bump(room);
  return { kind: 'normal', events };
}

export interface HitOutcome {
  ok: boolean;
  hits?: number;
  error?: string;
}

export function registerCombatHit(
  room: Room,
  color: Color,
  combatId: string,
  now: number,
): HitOutcome {
  const combat = room.combat;
  if (!combat || combat.id !== combatId) {
    return { ok: false, error: 'Aktif çatışma bulunamadı.' };
  }
  if (combat.defenderColor !== color) {
    return { ok: false, error: 'Çarpışmayı yalnızca savunmacı bildirebilir.' };
  }
  if (now > combat.endsAt + COMBAT_HIT_TOLERANCE_MS) {
    return { ok: false, error: 'Çatışma süresi bitti.' };
  }
  combat.hits += 1;
  combat.lastHitAt = now;
  return { ok: true, hits: combat.hits };
}

export function registerHeartPosition(
  room: Room,
  color: Color,
  combatId: string,
  x: number,
  y: number,
): { x: number; y: number } | null {
  const combat = room.combat;
  if (!combat || combat.id !== combatId || combat.defenderColor !== color) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const clampedX = Math.min(ARENA_WIDTH, Math.max(0, Math.round(x * 10) / 10));
  const clampedY = Math.min(ARENA_HEIGHT, Math.max(0, Math.round(y * 10) / 10));
  combat.heart = { x: clampedX, y: clampedY };
  return combat.heart;
}

export interface CombatResolution {
  resolved: CombatResolved;
  events: GameEvent[];
}

/**
 * Aktif çatışmayı sunucu tarafında sonuçlandırır.
 * Sonuç yalnızca burada belirlenir; iki istemciye de aynı özet dağıtılır.
 */
export function resolveCombat(room: Room): CombatResolution | null {
  const combat = room.combat;
  if (!combat || room.status !== 'playing') return null;

  const hitsRequired = requiredDefenderHits(combat.attackerType);
  const result: CombatOutcome = combat.hits >= hitsRequired ? 'defender_hit' : 'defender_escaped';
  // Vezir saldırısında 3 vuruş dolmadan biten çatışma: savunmacı ayakta kalır.
  const partialQueenHits = result === 'defender_escaped' && combat.hits > 0;
  room.combat = null;

  const attacker = findPiece(room.pieces, combat.attackerId);
  const defender = findPiece(room.pieces, combat.defenderId);
  if (!attacker || !defender) {
    // Tahta çatışma sırasında kilitli olduğu için bu durum normalde oluşmaz.
    room.message = 'Çatışma hedefi bulunamadı; tur ilerletildi.';
    passTurn(room);
    bump(room);
    return null;
  }

  const events: GameEvent[] = [];
  let attackerLost = false;
  let defenderLost = false;
  let attackerEffect: AttackerEffect = 'none';
  let recoilTo: Square | null = null;
  let lockApplied = false;
  let explodedSquare: Square | null = null;
  let attackerHpAfter = attacker.hp;
  let defenderHpAfter = defender.hp;
  let summary = '';

  const attackerName = `${COLOR_NAMES_TR[attacker.color]} ${PIECE_NAMES_TR[attacker.type]}`;
  const defenderName = `${COLOR_NAMES_TR[defender.color]} ${PIECE_NAMES_TR[defender.type]}`;
  const fromBefore = { r: attacker.r, c: attacker.c };

  if (result === 'defender_hit') {
    if (defender.type === 'king') {
      defender.hp = Math.max(0, defender.hp - 1);
      defenderHpAfter = defender.hp;
      if (defender.hp <= 0) {
        defenderLost = true;
        removePiece(room, defender.id);
        summary = `${defenderName} vuruldu ve son canını kaybetti. ${attackerName} yerinde kaldı.`;
        checkWin(room, `${defenderName} son canını kaybetti.`);
      } else {
        summary = `${defenderName} vuruldu ve 1 can kaybetti. ${attackerName} yerinde kaldı.`;
      }
    } else {
      removePiece(room, defender.id);
      defenderLost = true;
      defenderHpAfter = 0;
      attacker.r = combat.to.r;
      attacker.c = combat.to.c;
      events.push({
        type: 'move',
        pieceId: attacker.id,
        color: attacker.color,
        pieceType: attacker.type,
        from: fromBefore,
        to: { ...combat.to },
      });
      summary = `${defenderName} vuruldu ve düştü. ${attackerName} hedef kareye yerleşti.`;

      // Düşen savunmacının karesindeki mayını, yerleşen saldırganı da patlatır.
      const mine = findMineAt(room, combat.to, defender.color);
      if (mine) {
        mine.active = false;
        removePiece(room, attacker.id);
        attackerLost = true;
        attackerHpAfter = 0;
        attackerEffect = 'destroyed';
        explodedSquare = { ...combat.to };
        summary = `${defenderName} vuruldu ve düştü. ${attackerName} hedef kareye yerleşti ama mayına basıp patladı.`;
        checkWin(room, `${attackerName} mayında düştü.`);
      } else {
        promoteIfNeeded(attacker, events);
        attackerHpAfter = attacker.hp;
      }
    }
  } else {
    // Savunmacı kaçtı: saldıran taş 1 can kaybeder.
    const escapePrefix = partialQueenHits
      ? `Vezir ${hitsRequired} vuruş hakkını dolduramadı (${combat.hits}/${hitsRequired}); ${defenderName} ayakta kaldı.`
      : 'Rakip kaçtı.';
    attacker.hp = Math.max(0, attacker.hp - 1);
    attackerHpAfter = attacker.hp;

    if (attacker.hp <= 0) {
      removePiece(room, attacker.id);
      attackerLost = true;
      attackerEffect = 'destroyed';
      summary = `${escapePrefix} ${attackerName} 1 can kaybetti ve düştü.`;
      checkWin(room, `${attackerName} tükendi.`);
    } else {
      const expiresTurn = room.ply + 3;
      if (attacker.type === 'pawn' || attacker.type === 'knight') {
        attacker.stunUntilTurn = expiresTurn;
        attackerEffect = 'stun';
        lockApplied = true;
        room.locks.push({
          attackerId: attacker.id,
          targetId: defender.id,
          square: { ...combat.to },
          expiresTurn,
        });
        summary = `${escapePrefix} ${attackerName} 1 can kaybetti ve 1 tur sersemledi. Sonraki turunda aynı hedefe saldıramaz.`;
      } else {
        const dr = Math.sign(combat.to.r - combat.from.r);
        const dc = Math.sign(combat.to.c - combat.from.c);
        const back = { r: combat.from.r - dr, c: combat.from.c - dc };
        if (inBounds(back.r, back.c) && !pieceAt(room.pieces, back.r, back.c)) {
          attacker.r = back.r;
          attacker.c = back.c;
          recoilTo = { ...back };
          events.push({
            type: 'recoil',
            pieceId: attacker.id,
            color: attacker.color,
            from: fromBefore,
            to: { ...back },
          });
        } else {
          recoilTo = { r: attacker.r, c: attacker.c };
        }
        attacker.recoilUntilTurn = expiresTurn;
        attackerEffect = 'recoil';
        lockApplied = true;
        room.locks.push({
          attackerId: attacker.id,
          targetId: defender.id,
          square: { ...combat.to },
          expiresTurn,
        });
        summary = `${escapePrefix} ${attackerName} 1 can kaybetti ve geri sekti. Sonraki turunda aynı hedefe saldıramaz.`;
      }
    }
  }

  if ((room.status as RoomStatus) === 'playing') {
    room.message = null;
    passTurn(room);
    skipStuckTurns(room, events);
  }

  bump(room);

  return {
    resolved: {
      combatId: combat.id,
      result,
      attackerId: attacker.id,
      attackerType: combat.attackerType,
      attackerColor: attacker.color,
      defenderId: defender.id,
      defenderType: combat.defenderType,
      defenderColor: combat.defenderColor,
      from: { ...combat.from },
      to: { ...combat.to },
      heart: { ...combat.heart },
      hits: combat.hits,
      hitsRequired,
      summary,
      attackerLost,
      attackerHpAfter,
      defenderLost,
      defenderHpAfter,
      attackerEffect,
      recoilTo,
      lockApplied,
      explodedSquare,
      gameOver: (room.status as RoomStatus) === 'finished',
      winner: room.winner,
      winReason: room.winReason,
    },
    events,
  };
}
