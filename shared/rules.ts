import type { AttackLock, Color, Piece, PieceType, Square } from './types';

export const BOARD_SIZE = 8;

export const PIECE_HP: Record<PieceType, number> = {
  pawn: 1,
  bishop: 2,
  knight: 3,
  rook: 3,
  queen: 4,
  king: 5,
};

export const PIECE_TYPES: PieceType[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

export const PIECE_NAMES_TR: Record<PieceType, string> = {
  pawn: 'Piyon',
  knight: 'At',
  bishop: 'Fil',
  rook: 'Kale',
  queen: 'Vezir',
  king: 'Şah',
};

export const COLOR_NAMES_TR: Record<Color, string> = {
  w: 'Beyaz',
  b: 'Siyah',
};

/** Çatışma aktif (savunma) süreleri; hazırlık geri sayımı hariç. */
export const COMBAT_DURATION: Record<PieceType, number> = {
  pawn: 6200,
  bishop: 6400,
  knight: 6600,
  rook: 6200,
  queen: 6800,
  king: 13000,
};

/** Vezir saldırısına özel: savunmacı bu sayıda vuruş yaparsa saldırı isabet eder. */
export const QUEEN_DEFENDER_HITS = 3;

/** Savunmayı aşmak için gereken vuruş sayısı. Vezir dışındaki taşlarda tek vuruş yeter. */
export function requiredDefenderHits(attackerType: PieceType): number {
  return attackerType === 'queen' ? QUEEN_DEFENDER_HITS : 1;
}

/** Çatışma başlamadan önce gösterilen hazırlık geri sayımı. */
export const COMBAT_READY_MS = 3000;
/** Dikdörtgen kaçınma alanı: 360×240 mantıksal birim. */
export const ARENA_WIDTH = 360;
export const ARENA_HEIGHT = 240;
export const HEART_START = { x: 180, y: 170 };
export const HEART_HITBOX = 7;
export const HEART_SPEED = 188;
export const IFRAME_MS = 450;
export const RESULT_CARD_MS = 2600;
/** Sunucu, istemci saat farkı ve ağ gecikmesi için sonuçtan önce kısa bir tolerans bekler. */
export const COMBAT_GRACE_MS = 140;
export const COMBAT_HIT_TOLERANCE_MS = 80;

/** Her oyuncunun maç başında yerleştirdiği mayın sayısı. */
export const MINE_COUNT = 3;

/** Mayın yerleştirilebilen orta sıralar (0 tabanlı: 3-6. sıralar). */
export const MINE_ZONE_MIN_ROW = 2;
export const MINE_ZONE_MAX_ROW = 5;

export function isMineZone(square: Square): boolean {
  return (
    Number.isInteger(square.r) &&
    Number.isInteger(square.c) &&
    square.r >= MINE_ZONE_MIN_ROW &&
    square.r <= MINE_ZONE_MAX_ROW &&
    square.c >= 0 &&
    square.c < BOARD_SIZE
  );
}

export function otherColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

export function squareKey(square: Square): string {
  return `${square.r},${square.c}`;
}

export function squareName(square: Square): string {
  return `${'abcdefgh'[square.c] ?? '?'}${8 - square.r}`;
}

export function pieceAt(pieces: Piece[], r: number, c: number): Piece | undefined {
  return pieces.find((p) => p.r === r && p.c === c);
}

export function findPiece(pieces: Piece[], id: string): Piece | undefined {
  return pieces.find((p) => p.id === id);
}

export function isStunned(piece: Pick<Piece, 'stunUntilTurn'>, ply: number): boolean {
  return ply < piece.stunUntilTurn;
}

export function isRecoiling(piece: Pick<Piece, 'recoilUntilTurn'>, ply: number): boolean {
  return ply < piece.recoilUntilTurn;
}

/** Taşın seçili hedefe saldırısının kilitli olup olmadığını döndürür. */
export function isAttackLocked(
  locks: AttackLock[],
  attackerId: string,
  target: Pick<Piece, 'id'>,
  square: Square,
  ply: number,
): boolean {
  return locks.some(
    (lock) =>
      lock.attackerId === attackerId &&
      ply < lock.expiresTurn &&
      ((lock.targetId !== null && lock.targetId === target.id) ||
        (lock.square.r === square.r && lock.square.c === square.c)),
  );
}

export function activeLocksForPiece(locks: AttackLock[], pieceId: string, ply: number): AttackLock[] {
  return locks.filter((lock) => lock.attackerId === pieceId && ply < lock.expiresTurn);
}

export interface MoveOption {
  to: Square;
  targetId: string | null;
  isAttack: boolean;
  locked: boolean;
}

function addTarget(
  pieces: Piece[],
  piece: Piece,
  locks: AttackLock[],
  ply: number,
  r: number,
  c: number,
  out: MoveOption[],
): boolean {
  if (!inBounds(r, c)) return false;
  const target = pieceAt(pieces, r, c);
  if (target?.color === piece.color) return false;
  const to = { r, c };
  const isAttack = Boolean(target);
  out.push({
    to,
    targetId: target?.id ?? null,
    isAttack,
    locked: isAttack && target ? isAttackLocked(locks, piece.id, target, to, ply) : false,
  });
  return !target;
}

const RAY_DIRS: Array<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const KNIGHT_OFFSETS: Array<[number, number]> = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];

function addRay(
  pieces: Piece[],
  piece: Piece,
  locks: AttackLock[],
  ply: number,
  dr: number,
  dc: number,
  out: MoveOption[],
): void {
  let r = piece.r + dr;
  let c = piece.c + dc;
  while (inBounds(r, c)) {
    const empty = addTarget(pieces, piece, locks, ply, r, c, out);
    if (!empty) break;
    r += dr;
    c += dc;
  }
}

/**
 * Taşın tahtadaki tüm kural-uygun hedeflerini döndürür.
 * Şah tehdidi / mat kuralı yoktur. Kilitli saldırılar `locked: true` olarak işaretlenir.
 */
export function getMoveOptions(
  pieces: Piece[],
  piece: Piece,
  locks: AttackLock[],
  ply: number,
): MoveOption[] {
  const out: MoveOption[] = [];

  switch (piece.type) {
    case 'pawn': {
      const dir = piece.color === 'w' ? -1 : 1;
      const startRow = piece.color === 'w' ? 6 : 1;
      const oneR = piece.r + dir;
      if (inBounds(oneR, piece.c) && !pieceAt(pieces, oneR, piece.c)) {
        out.push({ to: { r: oneR, c: piece.c }, targetId: null, isAttack: false, locked: false });
        const twoR = piece.r + dir * 2;
        if (piece.r === startRow && inBounds(twoR, piece.c) && !pieceAt(pieces, twoR, piece.c)) {
          out.push({ to: { r: twoR, c: piece.c }, targetId: null, isAttack: false, locked: false });
        }
      }
      for (const dc of [-1, 1]) {
        const tr = piece.r + dir;
        const tc = piece.c + dc;
        const target = pieceAt(pieces, tr, tc);
        if (target && target.color !== piece.color) {
          const to = { r: tr, c: tc };
          out.push({
            to,
            targetId: target.id,
            isAttack: true,
            locked: isAttackLocked(locks, piece.id, target, to, ply),
          });
        }
      }
      break;
    }
    case 'knight': {
      for (const [dr, dc] of KNIGHT_OFFSETS) {
        addTarget(pieces, piece, locks, ply, piece.r + dr, piece.c + dc, out);
      }
      break;
    }
    case 'bishop': {
      for (const [dr, dc] of [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
      ]) {
        addRay(pieces, piece, locks, ply, dr, dc, out);
      }
      break;
    }
    case 'rook': {
      for (const [dr, dc] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        addRay(pieces, piece, locks, ply, dr, dc, out);
      }
      break;
    }
    case 'queen': {
      for (const [dr, dc] of RAY_DIRS) {
        addRay(pieces, piece, locks, ply, dr, dc, out);
      }
      break;
    }
    case 'king': {
      for (const [dr, dc] of RAY_DIRS) {
        addTarget(pieces, piece, locks, ply, piece.r + dr, piece.c + dc, out);
      }
      break;
    }
  }

  return out;
}

/** Sıradaki oyuncunun oynayabileceği en az bir hamle var mı? (stun ve kilitler dahil) */
export function hasAnyLegalMove(
  pieces: Piece[],
  color: Color,
  locks: AttackLock[],
  ply: number,
): boolean {
  return pieces.some(
    (piece) =>
      piece.color === color &&
      !isStunned(piece, ply) &&
      getMoveOptions(pieces, piece, locks, ply).some((move) => !move.locked),
  );
}

export function createInitialPieces(): Piece[] {
  const pieces: Piece[] = [];
  const backRank: PieceType[] = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];

  const add = (id: string, type: PieceType, color: Color, r: number, c: number): void => {
    pieces.push({
      id,
      type,
      color,
      hp: PIECE_HP[type],
      maxHp: PIECE_HP[type],
      r,
      c,
      stunUntilTurn: 0,
      recoilUntilTurn: 0,
    });
  };

  backRank.forEach((type, c) => {
    add(`b_${type}_${c}`, type, 'b', 0, c);
    add(`w_${type}_${c}`, type, 'w', 7, c);
  });
  for (let c = 0; c < BOARD_SIZE; c += 1) {
    add(`b_pawn_${c}`, 'pawn', 'b', 1, c);
    add(`w_pawn_${c}`, 'pawn', 'w', 6, c);
  }
  return pieces;
}
