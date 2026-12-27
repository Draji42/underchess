import type { PieceType } from '../../../shared/types';
import { BishopAttackController } from './bishopAttack';
import {
  PieceAttackController,
  analyzeHitboxes,
  applySafetyGuard,
  pointHitsHitbox,
  type AttackEvent,
} from './base';
import { KingAttackController } from './kingAttack';
import { KnightAttackController } from './knightAttack';
import { PawnAttackController } from './pawnAttack';
import { QueenAttackController } from './queenAttack';
import { RookAttackController } from './rookAttack';
import type { Point, Scene } from './types';

export { PieceAttackController, analyzeHitboxes };
export type { AttackEvent };
export type {
  AttackPhase,
  Hitbox,
  Point,
  Scene,
  SceneBounds,
  SceneVisual,
  Side,
  VisualKind,
  WarningCue,
} from './types';

function instantiate(
  type: PieceType,
  seed: number,
  durationMs: number,
): PieceAttackController {
  switch (type) {
    case 'pawn':
      return new PawnAttackController(seed, durationMs);
    case 'bishop':
      return new BishopAttackController(seed, durationMs);
    case 'knight':
      return new KnightAttackController(seed, durationMs);
    case 'rook':
      return new RookAttackController(seed, durationMs);
    case 'queen':
      return new QueenAttackController(seed, durationMs);
    case 'king':
      return new KingAttackController(seed, durationMs);
  }
}

const controllerCache = new Map<string, PieceAttackController>();

/** Tohum + taş türü + süre için deterministik kontrolcü. */
export function getAttackController(
  type: PieceType,
  seed: number,
  durationMs: number,
): PieceAttackController {
  const key = `${type}:${seed >>> 0}:${durationMs}`;
  let controller = controllerCache.get(key);
  if (!controller) {
    if (controllerCache.size > 96) controllerCache.clear();
    controller = instantiate(type, seed, durationMs);
    controllerCache.set(key, controller);
  }
  return controller;
}

/**
 * t anındaki (ms) saldırı sahnesini döndürür.
 * Aynı tohum aynı sahneyi üretir; mini izleme ve yeniden bağlanma tutarlıdır.
 * `target` yalnızca oyuncuyu hedefleyen sıçramalarda (At) kullanılır.
 */
export function buildScene(
  attackerType: PieceType,
  seed: number,
  elapsedMs: number,
  durationMs: number,
  target?: Point,
): Scene {
  const controller = getAttackController(attackerType, seed, durationMs);
  const clamped = Math.min(durationMs, Math.max(0, elapsedMs));
  return applySafetyGuard(controller.sample(clamped, target));
}

/** Kalp dairesi sahnedeki aktif hitbox'lardan herhangi birine değiyor mu? */
export function sceneHitsCircle(
  scene: Scene,
  x: number,
  y: number,
  radius: number,
): boolean {
  for (const hitbox of scene.hitboxes) {
    if (pointHitsHitbox(hitbox, x, y, radius)) return true;
  }
  return false;
}
