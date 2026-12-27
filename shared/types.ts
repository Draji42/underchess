export type Color = 'w' | 'b';

export type PieceType = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';

export interface Square {
  r: number;
  c: number;
}

export interface Piece {
  id: string;
  type: PieceType;
  color: Color;
  hp: number;
  maxHp: number;
  r: number;
  c: number;
  /** Bu taş, bu ply değerine kadar sersemdir (ply < stunUntilTurn). */
  stunUntilTurn: number;
  /** Geri sekme rozeti bu ply değerine kadar aktiftir. */
  recoilUntilTurn: number;
}

export interface AttackLock {
  attackerId: string;
  targetId: string | null;
  square: Square;
  /** ply < expiresTurn iken kilit aktiftir. */
  expiresTurn: number;
}

export type CombatOutcome = 'defender_hit' | 'defender_escaped';

export type CombatRole = 'attacker' | 'defender';

export interface CombatSnapshot {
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
  heart: { x: number; y: number };
  /** Savunmacının şimdiye kadar aldığı vuruş sayısı. */
  hits: number;
  /** Savunmayı aşmak için gereken vuruş sayısı (Vezir: 3, diğerleri: 1). */
  hitsRequired: number;
  yourRole: CombatRole;
}

export interface SeatInfo {
  present: boolean;
  connected: boolean;
}

export type RoomStatus = 'waiting' | 'placing' | 'playing' | 'finished';

/** Mayın yerleştirme aşamasında istemciye giden gizli bilgiler (yalnızca kendi mayınların). */
export interface PlacementState {
  mines: Square[];
  required: number;
  ready: boolean;
  opponentReady: boolean;
}

export interface GameState {
  roomCode: string;
  status: RoomStatus;
  yourColor: Color;
  turn: Color;
  ply: number;
  pieces: Piece[];
  locks: AttackLock[];
  combat: CombatSnapshot | null;
  placement: PlacementState | null;
  winner: Color | null;
  winReason: string | null;
  seats: Record<Color, SeatInfo>;
  serverNow: number;
  version: number;
  message: string | null;
}

export type AttackerEffect = 'none' | 'stun' | 'recoil' | 'destroyed';

export interface CombatResolved {
  combatId: string;
  result: CombatOutcome;
  attackerId: string;
  attackerType: PieceType;
  attackerColor: Color;
  defenderId: string;
  defenderType: PieceType;
  defenderColor: Color;
  from: Square;
  to: Square;
  heart: { x: number; y: number };
  hits: number;
  hitsRequired: number;
  summary: string;
  attackerLost: boolean;
  attackerHpAfter: number;
  defenderLost: boolean;
  defenderHpAfter: number;
  attackerEffect: AttackerEffect;
  recoilTo: Square | null;
  lockApplied: boolean;
  explodedSquare: Square | null;
  gameOver: boolean;
  winner: Color | null;
  winReason: string | null;
}

export type GameEvent =
  | {
      type: 'move';
      pieceId: string;
      color: Color;
      pieceType: PieceType;
      from: Square;
      to: Square;
    }
  | {
      type: 'mine_explode';
      square: Square;
      ownerColor: Color;
      victimId: string;
      victimType: PieceType;
      victimColor: Color;
    }
  | {
      type: 'promotion';
      pieceId: string;
      color: Color;
      square: Square;
    }
  | {
      type: 'recoil';
      pieceId: string;
      color: Color;
      from: Square;
      to: Square;
    }
  | {
      type: 'turn_skipped';
      color: Color;
      reason: string;
    };

export interface CombatHeartEvent {
  combatId: string;
  x: number;
  y: number;
}

export type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

export type MoveAck =
  | { ok: true; kind: 'normal' | 'combat' }
  | { ok: false; error: string };

export interface SessionData {
  roomCode: string;
  sessionKey: string;
  color: Color;
  state: GameState;
}

export interface ServerToClientEvents {
  state: (state: GameState) => void;
  'combat:resolved': (resolved: CombatResolved) => void;
  'game:event': (event: GameEvent) => void;
  'combat:heart': (payload: CombatHeartEvent) => void;
  'session:replaced': () => void;
  'room:closed': (payload: { message: string }) => void;
}

export interface ClientToServerEvents {
  'room:create': (ack: (res: Ack<SessionData>) => void) => void;
  'room:join': (payload: { code: string }, ack: (res: Ack<SessionData>) => void) => void;
  'session:resume': (
    payload: { roomCode: string; sessionKey: string },
    ack: (res: Ack<SessionData>) => void,
  ) => void;
  'room:leave': (ack: (res: Ack<null>) => void) => void;
  'game:move': (
    payload: { pieceId: string; to: Square },
    ack: (res: MoveAck) => void,
  ) => void;
  'combat:hit': (
    payload: { combatId: string },
    ack: (res: Ack<{ hits: number }>) => void,
  ) => void;
  'combat:heart': (payload: CombatHeartEvent) => void;
  'mine:place': (
    payload: { square: Square },
    ack: (res: Ack<null>) => void,
  ) => void;
  'mine:ready': (ack: (res: Ack<null>) => void) => void;
}
