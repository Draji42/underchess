import { ARENA_HEIGHT, ARENA_WIDTH } from '../../../shared/rules';
import {
  PieceAttackController,
  clamp,
  sweepOffset,
  type AttackEvent,
} from './base';
import { ARENA_COLS, ARENA_ROWS, TILE } from './occupancy';
import { between, shuffle } from './rng';
import type { Hitbox, Point, Scene, Side, WarningCue } from './types';

/**
 * Kale: aynı anda 6 kale saldırır. Her biri kendi çizgisinde (3 satır + 3 sütun)
 * küçük kale görseli boyutundaki kare hitbox ile girer, çizgiyi boydan boya
 * geçer ve 2000 ms sonra aynı çizgi üzerinden geri döner. Gidişten önce girişte
 * "!" ve hat uyarısı vardır; dönüşte "!" yoktur. Altısı da gidişe aynı anda
 * başlar, böylece sahnede 6 kale birlikte olur.
 */

export const ROOK_BOX_SIZE = 26;
export const ROOK_COUNT = 6;
const ROOK_COLOR = '#c3d0e2';
const ROOK_RETURN_DELAY_MS = 2000;

interface RookPair {
  side: Side;
  /** true: çizgi dikey (üst/alt kenardan girer, y ekseninde hareket eder). */
  verticalMotion: boolean;
  /** Çizginin sabit koordinatı (dikey harekette x, yatay harekette y). */
  lineCenter: number;
  /** Gidişin karşı kenardan başlayıp başlamadığı. */
  passReverse: boolean;
  speed: number;
  passEvent: AttackEvent;
  returnEvent: AttackEvent;
}

function markerFor(side: Side, lineCenter: number): {
  exclaim: { x: number; y: number };
  lane: { x: number; y: number; w: number; h: number };
} {
  switch (side) {
    case 'top':
      return {
        exclaim: { x: lineCenter, y: 18 },
        lane: { x: lineCenter - ROOK_BOX_SIZE / 2, y: 0, w: ROOK_BOX_SIZE, h: ARENA_HEIGHT },
      };
    case 'bottom':
      return {
        exclaim: { x: lineCenter, y: ARENA_HEIGHT - 18 },
        lane: { x: lineCenter - ROOK_BOX_SIZE / 2, y: 0, w: ROOK_BOX_SIZE, h: ARENA_HEIGHT },
      };
    case 'left':
      return {
        exclaim: { x: 18, y: lineCenter },
        lane: { x: 0, y: lineCenter - ROOK_BOX_SIZE / 2, w: ARENA_WIDTH, h: ROOK_BOX_SIZE },
      };
    default:
      return {
        exclaim: { x: ARENA_WIDTH - 18, y: lineCenter },
        lane: { x: 0, y: lineCenter - ROOK_BOX_SIZE / 2, w: ARENA_WIDTH, h: ROOK_BOX_SIZE },
      };
  }
}

export class RookAttackController extends PieceAttackController {
  readonly pairs: RookPair[] = [];

  constructor(seed: number, durationMs: number) {
    super('rook', seed, durationMs);
    const rng = this.rng;
    const rows = shuffle(Array.from({ length: ARENA_ROWS }, (_, r) => r), rng).slice(0, 3);
    const cols = shuffle(Array.from({ length: ARENA_COLS }, (_, c) => c), rng).slice(0, 3);
    const telegraphMs = Math.round(between(rng, 370, 410));
    const activeStart = telegraphMs;
    const maxTravelMs = Math.floor((durationMs - telegraphMs - ROOK_RETURN_DELAY_MS) / 2);

    let rowIndex = 0;
    let colIndex = 0;
    for (let i = 0; i < ROOK_COUNT; i += 1) {
      const verticalMotion = i % 2 === 1;
      const side: Side = verticalMotion
        ? rng() < 0.5
          ? 'top'
          : 'bottom'
        : rng() < 0.5
          ? 'left'
          : 'right';
      const lineValue = verticalMotion ? cols[colIndex++] : rows[rowIndex++];
      const lineCenter = lineValue * TILE + TILE / 2;
      const axisLength = verticalMotion ? ARENA_HEIGHT : ARENA_WIDTH;
      const speed = between(rng, 290, 315);
      let travelMs = Math.round(((axisLength + ROOK_BOX_SIZE) / speed) * 1000);
      if (travelMs > maxTravelMs) travelMs = maxTravelMs;
      if (travelMs < 200) continue;
      const effectiveSpeed = ((axisLength + ROOK_BOX_SIZE) / travelMs) * 1000;

      const passEnd = activeStart + travelMs;
      const passReverse = side === 'bottom' || side === 'right';
      const passEvent: AttackEvent = {
        id: `rook-pass-${i}`,
        kind: 'rook_pass',
        telegraphStart: 0,
        activeStart,
        activeEnd: passEnd,
        recoveryEnd: passEnd,
        exclaim: true,
      };
      const returnStart = passEnd + ROOK_RETURN_DELAY_MS;
      const returnEvent: AttackEvent = {
        id: `rook-return-${i}`,
        kind: 'rook_return',
        telegraphStart: returnStart,
        activeStart: returnStart,
        activeEnd: returnStart + travelMs,
        recoveryEnd: returnStart + travelMs,
        exclaim: false,
      };
      this.events.push(passEvent, returnEvent);
      this.pairs.push({
        side,
        verticalMotion,
        lineCenter,
        passReverse,
        speed: effectiveSpeed,
        passEvent,
        returnEvent,
      });
    }
  }

  private rookBox(pair: RookPair, ageMs: number, reverse: boolean): {
    x: number;
    y: number;
    w: number;
    h: number;
  } {
    const axisLength = pair.verticalMotion ? ARENA_HEIGHT : ARENA_WIDTH;
    const along = sweepOffset(axisLength, ROOK_BOX_SIZE, ageMs, pair.speed, reverse);
    if (pair.verticalMotion) {
      return {
        x: pair.lineCenter - ROOK_BOX_SIZE / 2,
        y: along,
        w: ROOK_BOX_SIZE,
        h: ROOK_BOX_SIZE,
      };
    }
    return {
      x: along,
      y: pair.lineCenter - ROOK_BOX_SIZE / 2,
      w: ROOK_BOX_SIZE,
      h: ROOK_BOX_SIZE,
    };
  }

  sample(elapsedMs: number, _target?: Point): Scene {
    const t = clamp(elapsedMs, 0, this.durationMs);
    const visuals: WarningCue[] = [];
    const hitboxes: Hitbox[] = [];

    for (const pair of this.pairs) {
      const pass = pair.passEvent;
      const ret = pair.returnEvent;
      const laneOrientation = pair.verticalMotion ? 'vertical' : 'horizontal';

      if (t >= pass.telegraphStart && t < pass.activeStart) {
        const progress = (t - pass.telegraphStart) / (pass.activeStart - pass.telegraphStart);
        const marker = markerFor(pair.side, pair.lineCenter);
        visuals.push(
          {
            id: `${pass.id}-lane`,
            kind: 'lane',
            color: ROOK_COLOR,
            ...marker.lane,
            progress,
            exclaim: false,
            label: 'KALE HATTI',
          },
          {
            id: `${pass.id}-exclaim`,
            kind: 'exclaim',
            color: '#ffd166',
            ...marker.exclaim,
            progress,
            exclaim: true,
            label: 'GELİYOR',
          },
        );
      }

      if (t >= pass.activeStart && t < pass.activeEnd) {
        hitboxes.push({
          id: pass.id,
          shape: 'rect',
          ...this.rookBox(pair, t - pass.activeStart, pair.passReverse),
          color: ROOK_COLOR,
          visual: 'wall',
          sprite: 'piece.w_rook',
          lane: laneOrientation,
        });
      }

      // Dönüş: "!" yok, aynı çizgi üzerinden geri gelir.
      if (t >= ret.activeStart && t < ret.activeEnd) {
        hitboxes.push({
          id: ret.id,
          shape: 'rect',
          ...this.rookBox(pair, t - ret.activeStart, !pair.passReverse),
          color: '#a9b9cd',
          visual: 'wall',
          sprite: 'piece.w_rook',
          lane: laneOrientation,
        });
      }
    }

    return this.makeScene(t, visuals, hitboxes);
  }
}
