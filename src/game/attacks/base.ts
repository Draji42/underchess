import { ARENA_HEIGHT, ARENA_WIDTH, HEART_HITBOX } from '../../../shared/rules';
import type { PieceType } from '../../../shared/types';
import {
  ARENA_COLS,
  ARENA_ROWS,
  MAX_SCENE_COVERAGE,
  OccupancyMap,
  TOTAL_CELLS,
  TILE,
  cellCenter,
  cellRect,
  type Rect,
} from './occupancy';
import { mulberry32 } from './rng';
import type {
  AttackPhase,
  Hitbox,
  Point,
  Scene,
  SceneBounds,
  WarningCue,
} from './types';

const FULL_BOUNDS: SceneBounds = {
  left: 0,
  right: ARENA_WIDTH,
  top: 0,
  bottom: ARENA_HEIGHT,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Tam genişlikte süpürülen bir duvarın/şeridin eksen üzerindeki konumu.
 * Gidişte -thickness'ten başlar; `reverse` ise karşı kenardan geri döner.
 */
export function sweepOffset(
  axisLength: number,
  thickness: number,
  ageMs: number,
  speed: number,
  reverse: boolean,
): number {
  const travelled = (speed * ageMs) / 1000;
  return reverse ? axisLength - travelled : -thickness + travelled;
}

/** Bir saldırı alt olayının zaman çizelgesi (ms). */
export interface AttackEvent {
  id: string;
  kind: string;
  telegraphStart: number;
  activeStart: number;
  activeEnd: number;
  recoveryEnd: number;
  /** İsteğe bağlı kilit penceresi: hitbox kapalı, telegraph bittikten sonra. */
  lockStart?: number;
  lockEnd?: number;
  /** Bu olayda kenar "!" uyarısı var mı? */
  exclaim?: boolean;
}

export interface SceneAnalysis {
  /** Arenanın kare ızgarasında kaplanan alan oranı (0..1). */
  coverage: number;
  /** Kalbin güvenle durabileceği hücre sayısı. */
  safeCells: number;
  /** En az bir güvenli kaçış karesi/koridoru var mı? */
  safeCorridor: boolean;
}

/** Kalp dairesi bir hitbox'a değiyor mu? */
export function pointHitsHitbox(
  hitbox: Hitbox,
  x: number,
  y: number,
  radius: number,
): boolean {
  if (hitbox.shape === 'circle') {
    const sum = radius + (hitbox.r ?? 6);
    const dx = x - hitbox.x;
    const dy = y - hitbox.y;
    return dx * dx + dy * dy <= sum * sum;
  }
  const w = hitbox.w ?? 0;
  const h = hitbox.h ?? 0;
  const nearestX = Math.max(hitbox.x, Math.min(x, hitbox.x + w));
  const nearestY = Math.max(hitbox.y, Math.min(y, hitbox.y + h));
  const dx = x - nearestX;
  const dy = y - nearestY;
  return dx * dx + dy * dy <= radius * radius;
}

function hitboxBounds(hitbox: Hitbox): Rect {
  if (hitbox.shape === 'circle') {
    const r = hitbox.r ?? 6;
    return { x: hitbox.x - r, y: hitbox.y - r, w: r * 2, h: r * 2 };
  }
  return { x: hitbox.x, y: hitbox.y, w: hitbox.w ?? 0, h: hitbox.h ?? 0 };
}

/** Verilen hitbox kümesinde kaplama oranını ve güvenli kareleri hesaplar. */
export function analyzeHitboxes(hitboxes: readonly Hitbox[]): SceneAnalysis {
  const rects = hitboxes.map(hitboxBounds);
  let occupied = 0;
  let safeCells = 0;

  for (let r = 0; r < ARENA_ROWS; r += 1) {
    for (let c = 0; c < ARENA_COLS; c += 1) {
      const cell = cellRect(r, c);
      const covered = rects.some(
        (rect) =>
          rect.w > 0 &&
          rect.h > 0 &&
          rect.x < cell.x + TILE &&
          rect.x + rect.w > cell.x &&
          rect.y < cell.y + TILE &&
          rect.y + rect.h > cell.y,
      );
      if (covered) occupied += 1;

      const center = cellCenter(r, c);
      if (!hitboxes.some((hitbox) => pointHitsHitbox(hitbox, center.x, center.y, HEART_HITBOX))) {
        safeCells += 1;
      }
    }
  }

  return {
    coverage: occupied / TOTAL_CELLS,
    safeCells,
    safeCorridor: safeCells >= 1,
  };
}

/**
 * Güvenlik ağı: tasarım gereği kaplama hep düşük kalır. Yine de bir sahne
 * %75 sınırını aşarsa veya hiç güvenli kare bırakmazsa son hitbox'ları kırpar.
 */
export function applySafetyGuard(scene: Scene): Scene {
  let hitboxes = scene.hitboxes;
  let analysis = analyzeHitboxes(hitboxes);
  if (analysis.coverage <= MAX_SCENE_COVERAGE && analysis.safeCorridor) return scene;
  hitboxes = [...hitboxes];
  while (hitboxes.length > 1) {
    hitboxes.pop();
    analysis = analyzeHitboxes(hitboxes);
    if (analysis.coverage <= MAX_SCENE_COVERAGE && analysis.safeCorridor) break;
  }
  return { ...scene, hitboxes };
}

/**
 * Tüm taş saldırılarının ortak tabanı.
 * Her saldırı telegraph -> active -> recovery/exit fazlarından geçer.
 * Görsel uyarılar `visuals`, hasar kutuları `hitboxes` katmanında ayrı tutulur.
 * Hitbox'lar yalnızca [activeStart, activeEnd) aralığında örneklenir.
 */
export abstract class PieceAttackController {
  readonly type: PieceType;
  readonly seed: number;
  readonly durationMs: number;
  readonly events: AttackEvent[] = [];
  readonly bounds: SceneBounds = { ...FULL_BOUNDS };
  protected readonly rng: () => number;
  protected readonly occupancy = new OccupancyMap();

  constructor(type: PieceType, seed: number, durationMs: number) {
    this.type = type;
    this.seed = seed;
    this.durationMs = durationMs;
    this.rng = mulberry32((seed >>> 0) || 1);
  }

  abstract sample(elapsedMs: number, target?: Point): Scene;

  /** Olay pencerelerine göre genel fazı çözer. */
  protected phaseAt(t: number): AttackPhase {
    let telegraph = false;
    let lock = false;
    for (const event of this.events) {
      if (t >= event.activeStart && t < event.activeEnd) return 'active';
      if (event.lockStart !== undefined && event.lockEnd !== undefined) {
        if (t >= event.lockStart && t < event.lockEnd) lock = true;
        if (t >= event.telegraphStart && t < event.lockStart) telegraph = true;
      } else if (t >= event.telegraphStart && t < event.activeStart) {
        telegraph = true;
      }
    }
    if (lock) return 'lock';
    return telegraph ? 'telegraph' : 'recovery';
  }

  protected makeScene(
    t: number,
    visuals: WarningCue[],
    hitboxes: Hitbox[],
    phaseLabel: string | null = null,
  ): Scene {
    return {
      visuals,
      hitboxes,
      bounds: this.bounds,
      phaseLabel,
      phase: this.phaseAt(t),
      exclaim: visuals.some((cue) => cue.exclaim === true),
    };
  }
}
