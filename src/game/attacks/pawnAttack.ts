import { ARENA_HEIGHT } from '../../../shared/rules';
import {
  PieceAttackController,
  clamp,
  type AttackEvent,
} from './base';
import { TILE } from './occupancy';
import { between, intBetween, shuffle, weightedPick } from './rng';
import type { Hitbox, Point, Scene, WarningCue } from './types';

/**
 * Piyon: aynı anda birden çok piyon (en az 4-5) farklı sütunlardan iner.
 * İnişler kısa aralıklarla başlar; her piyon belirlenen Y eşiğinde 1 karo
 * sol/sağ çapraz kayar (sınırdaysa içeri döner), yeni sütundan düz aşağı çıkar.
 * Telegraph sütunu ve kayma yönünü gösterir; hitbox yalnızca aktif inişte açılır.
 */

interface PawnDescent {
  event: AttackEvent;
  col: number;
  newCol: number;
  dir: -1 | 1;
  slideRow: number;
  slideY: number;
  speed: number;
  leg1Ms: number;
  slideMs: number;
  color: string;
}

const PAWN_PALETTE = ['#f6f2e7', '#f3e9d2', '#e9f1ff', '#f9e7c8'];
const COLUMN_COUNT = 12;
const MAX_DESCENTS = 14;
/** İnişler arası başlangıç aralığı; aktif süre ~1.2 sn olduğundan 5+ piyon üst üste biner. */
const STAGGER_MS = 300;

function columnLane(col: number) {
  return { x: col * TILE + 3, y: 0, w: TILE - 6, h: ARENA_HEIGHT };
}

export class PawnAttackController extends PieceAttackController {
  readonly descents: PawnDescent[] = [];

  constructor(seed: number, durationMs: number) {
    super('pawn', seed, durationMs);
    const rng = this.rng;
    let lastCol = -1;
    let lastNewCol = -1;
    let lastDir = 0;

    for (let i = 0; i < MAX_DESCENTS; i += 1) {
      const start = i * STAGGER_MS;
      const telegraphMs = Math.round(between(rng, 310, 345));
      const speed = between(rng, 205, 225);
      const slideRow = intBetween(rng, 2, 5);
      const slideY = slideRow * TILE + TILE / 2;
      const leg1Ms = ((slideY + 12) / speed) * 1000;
      const slideMs = between(rng, 110, 140);
      const leg3Ms = ((ARENA_HEIGHT + 12 - (slideY + TILE)) / speed) * 1000;
      const activeStart = start + telegraphMs;
      const activeEnd = activeStart + leg1Ms + slideMs + leg3Ms;
      const recoveryEnd = activeEnd + 120;

      if (activeEnd > durationMs) break;
      if (i >= 3 && recoveryEnd > durationMs) break;

      // Aynı anda aktif olacak inişlerin sütunlarını boş bırak.
      const blockedCols = new Set<number>();
      for (const other of this.descents) {
        if (other.event.activeEnd > activeStart && other.event.activeStart < activeEnd) {
          blockedCols.add(other.col);
          blockedCols.add(other.newCol);
        }
      }

      const pickDir = (col: number): -1 | 1 => {
        if (col === 0) return 1;
        if (col === COLUMN_COUNT - 1) return -1;
        return weightedPick(
          rng,
          [
            { key: '-1', weight: 1, value: -1 as const },
            { key: '1', weight: 1, value: 1 as const },
          ],
          lastDir === 0 ? [] : [String(lastDir)],
        ).value;
      };

      const order = shuffle(
        Array.from({ length: COLUMN_COUNT }, (_, c) => c).filter(
          (c) => c !== lastCol && c !== lastNewCol,
        ),
        rng,
      );
      let col = -1;
      let dir: -1 | 1 = 1;
      for (const candidate of order) {
        const candidateDir = pickDir(candidate);
        const candidateNew = candidate + candidateDir;
        if (!blockedCols.has(candidate) && !blockedCols.has(candidateNew)) {
          col = candidate;
          dir = candidateDir;
          break;
        }
      }
      if (col < 0) {
        // Yedek: yalnızca başlangıç sütunu boş olan adayı seç.
        col = order.find((c) => !blockedCols.has(c)) ?? (i * 2) % COLUMN_COUNT;
        dir = pickDir(col);
      }
      const newCol = col + dir;

      this.occupancy.add(columnLane(col));
      this.occupancy.add(columnLane(newCol));

      const event: AttackEvent = {
        id: `pawn-${i}`,
        kind: 'pawn_descent',
        telegraphStart: start,
        activeStart,
        activeEnd,
        recoveryEnd,
      };
      this.events.push(event);
      this.descents.push({
        event,
        col,
        newCol,
        dir,
        slideRow,
        slideY,
        speed,
        leg1Ms,
        slideMs,
        color: PAWN_PALETTE[i % PAWN_PALETTE.length],
      });
      lastCol = col;
      lastNewCol = newCol;
      lastDir = dir;
    }
  }

  sample(elapsedMs: number, _target?: Point): Scene {
    const t = clamp(elapsedMs, 0, this.durationMs);
    const visuals: WarningCue[] = [];
    const hitboxes: Hitbox[] = [];

    for (const descent of this.descents) {
      const e = descent.event;
      const colCenter = descent.col * TILE + TILE / 2;
      const newCenter = descent.newCol * TILE + TILE / 2;

      if (t >= e.telegraphStart && t < e.activeStart) {
        const progress = (t - e.telegraphStart) / (e.activeStart - e.telegraphStart);
        visuals.push(
          {
            id: `${e.id}-column`,
            kind: 'column',
            color: descent.color,
            x: descent.col * TILE,
            y: 0,
            w: TILE,
            h: ARENA_HEIGHT,
            progress,
            exclaim: false,
            label: 'SÜTUN',
          },
          {
            id: `${e.id}-slide-target`,
            kind: 'tile',
            color: '#ffd166',
            x: descent.newCol * TILE,
            y: descent.slideRow * TILE,
            w: TILE,
            h: TILE,
            progress,
            exclaim: false,
            label: 'KAYMA',
          },
          {
            id: `${e.id}-slide-arrow`,
            kind: 'arrow',
            color: '#ffd166',
            x: colCenter,
            y: descent.slideY,
            x2: newCenter,
            y2: descent.slideY + TILE,
            progress,
            exclaim: false,
          },
        );
      }

      if (t >= e.activeStart && t < e.activeEnd) {
        const age = t - e.activeStart;
        let x: number;
        let y: number;
        let trailDx: number;
        let trailDy: number;
        if (age < descent.leg1Ms) {
          x = colCenter;
          y = -12 + descent.speed * (age / 1000);
          trailDx = 0;
          trailDy = -14;
        } else if (age < descent.leg1Ms + descent.slideMs) {
          const q = (age - descent.leg1Ms) / descent.slideMs;
          x = colCenter + (newCenter - colCenter) * q;
          y = descent.slideY + TILE * q;
          trailDx = -descent.dir * 9;
          trailDy = -12;
        } else {
          const age2 = (age - descent.leg1Ms - descent.slideMs) / 1000;
          x = newCenter;
          y = descent.slideY + TILE + descent.speed * age2;
          trailDx = 0;
          trailDy = -14;
        }
        hitboxes.push({
          id: e.id,
          shape: 'circle',
          x,
          y,
          r: 8,
          color: descent.color,
          visual: 'streak',
          trailDx,
          trailDy,
        });
      }
    }

    return this.makeScene(t, visuals, hitboxes);
  }
}
