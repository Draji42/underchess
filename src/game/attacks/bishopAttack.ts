import { ARENA_HEIGHT, ARENA_WIDTH } from '../../../shared/rules';
import {
  PieceAttackController,
  clamp,
  type AttackEvent,
} from './base';
import { between, pick, weightedPick } from './rng';
import type { Hitbox, Point, Scene, WarningCue } from './types';

/**
 * Fil: aynı anda birden çok fil (en az 3) rastgele kenar/köşelerden çapraz girer.
 * Her fil arena içinde duraklar, yeni rastgele çapraz yönde devam edip çıkar.
 * Giriş ve kırılma çizgisi telegraph katmanında gösterilir.
 * Geçişler kısa aralıklarla başlar; böylece sahnede 3+ fil birlikte olur.
 */

interface Corner {
  key: string;
  x: number;
  y: number;
  sx: number;
  sy: number;
}

interface Diagonal {
  key: string;
  sx: number;
  sy: number;
}

const CORNERS: Corner[] = [
  { key: 'tl', x: -20, y: -20, sx: 1, sy: 1 },
  { key: 'tr', x: ARENA_WIDTH + 20, y: -20, sx: -1, sy: 1 },
  { key: 'bl', x: -20, y: ARENA_HEIGHT + 20, sx: 1, sy: -1 },
  { key: 'br', x: ARENA_WIDTH + 20, y: ARENA_HEIGHT + 20, sx: -1, sy: -1 },
];

const DIAGONALS: Diagonal[] = [
  { key: 'dr', sx: 1, sy: 1 },
  { key: 'dl', sx: -1, sy: 1 },
  { key: 'ur', sx: 1, sy: -1 },
  { key: 'ul', sx: -1, sy: -1 },
];

const BISHOP_PALETTE = ['#7fe7ff', '#8fd3ff', '#9af0e4', '#b6e2ff'];
const MAX_SLIDES = 12;
/** Kayışlar arası başlangıç aralığı; aktif süre ~1.1 sn olduğundan 3+ fil üst üste biner. */
const STAGGER_MS = 400;
/** Aktif süreyi garanti etmek için en kısa yol uzunluğu (mantıksal birim). */
const MIN_PATH_LENGTH = 400;

interface BishopSlide {
  event: AttackEvent;
  start: Point;
  breakpoint: Point;
  exit: Point;
  color: string;
  leg1Ms: number;
  pauseMs: number;
  leg2Ms: number;
}

function rayExit(origin: Point, dir: Diagonal): Point {
  const tx =
    dir.sx > 0
      ? (ARENA_WIDTH - origin.x) / dir.sx
      : (0 - origin.x) / dir.sx;
  const ty =
    dir.sy > 0
      ? (ARENA_HEIGHT - origin.y) / dir.sy
      : (0 - origin.y) / dir.sy;
  const distance = Math.min(tx, ty) + 24;
  return { x: origin.x + dir.sx * distance, y: origin.y + dir.sy * distance };
}

function lerpPoint(a: Point, b: Point, q: number): Point {
  return { x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q };
}

export class BishopAttackController extends PieceAttackController {
  readonly slides: BishopSlide[] = [];

  constructor(seed: number, durationMs: number) {
    super('bishop', seed, durationMs);
    const rng = this.rng;
    let lastCornerKey = '';
    let lastExitKey = '';

    for (let i = 0; i < MAX_SLIDES; i += 1) {
      const startAt = i * STAGGER_MS;
      const telegraphMs = Math.round(between(rng, 300, 340));
      const speed = between(rng, 390, 430);
      const pauseMs = Math.round(between(rng, 110, 140));

      // Yol uzunluğu kısa olan adayları ele: en az 3 filin aynı anda aktif olması için.
      let best: {
        slide: Omit<BishopSlide, 'event'>;
        activeMs: number;
      } | null = null;
      for (let attempt = 0; attempt < 18; attempt += 1) {
        const corner = weightedPick(
          rng,
          CORNERS.map((item) => ({ key: item.key, weight: 1, value: item })),
          lastCornerKey ? [lastCornerKey] : [],
        ).value;
        lastCornerKey = corner.key;

        const candidates: Point[] = [];
        for (let k = 0; k <= 520; k += 15) {
          const x = corner.x + corner.sx * k;
          const y = corner.y + corner.sy * k;
          if (x >= 64 && x <= ARENA_WIDTH - 64 && y >= 64 && y <= ARENA_HEIGHT - 64) {
            candidates.push({ x, y });
          }
        }
        const breakpoint =
          candidates.length > 0 ? pick(rng, candidates) : { x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 };

        const exitOptions = DIAGONALS.filter(
          (diag) => !(diag.sx === corner.sx && diag.sy === corner.sy),
        ).map((diag) => ({ key: diag.key, weight: 1, value: diag }));
        const dir = weightedPick(rng, exitOptions, lastExitKey ? [lastExitKey] : []).value;
        lastExitKey = dir.key;

        const start = { x: corner.x, y: corner.y };
        const exit = rayExit(breakpoint, dir);
        const leg1Ms = (Math.hypot(breakpoint.x - start.x, breakpoint.y - start.y) / speed) * 1000;
        const leg2Ms = (Math.hypot(exit.x - breakpoint.x, exit.y - breakpoint.y) / speed) * 1000;
        const pathLength = Math.hypot(breakpoint.x - start.x, breakpoint.y - start.y) +
          Math.hypot(exit.x - breakpoint.x, exit.y - breakpoint.y);
        const activeMs = leg1Ms + pauseMs + leg2Ms;
        const slide = { start, breakpoint, exit, color: BISHOP_PALETTE[i % BISHOP_PALETTE.length], leg1Ms, pauseMs, leg2Ms };
        if (best === null || activeMs > best.activeMs) best = { slide, activeMs };
        if (pathLength >= MIN_PATH_LENGTH) break;
      }

      if (!best) break;
      const activeStart = startAt + telegraphMs;
      const activeEnd = activeStart + best.activeMs;
      const recoveryEnd = activeEnd + 90;
      if (activeEnd > durationMs) break;
      if (i >= 3 && recoveryEnd > durationMs) break;

      const event: AttackEvent = {
        id: `bishop-${i}`,
        kind: 'bishop_slide',
        telegraphStart: startAt,
        activeStart,
        activeEnd,
        recoveryEnd,
      };
      this.events.push(event);
      this.slides.push({ event, ...best.slide });
    }
  }

  sample(elapsedMs: number, _target?: Point): Scene {
    const t = clamp(elapsedMs, 0, this.durationMs);
    const visuals: WarningCue[] = [];
    const hitboxes: Hitbox[] = [];

    for (const slide of this.slides) {
      const e = slide.event;

      if (t >= e.telegraphStart && t < e.activeStart) {
        const progress = (t - e.telegraphStart) / (e.activeStart - e.telegraphStart);
        visuals.push(
          {
            id: `${e.id}-entry-line`,
            kind: 'line',
            color: slide.color,
            x: slide.start.x,
            y: slide.start.y,
            x2: slide.breakpoint.x,
            y2: slide.breakpoint.y,
            progress,
            exclaim: false,
            label: 'GİRİŞ',
          },
          {
            id: `${e.id}-break`,
            kind: 'breakpoint',
            color: '#ffffff',
            x: slide.breakpoint.x,
            y: slide.breakpoint.y,
            progress,
            exclaim: false,
            label: 'KIRILMA',
          },
          {
            id: `${e.id}-exit-line`,
            kind: 'line',
            color: slide.color,
            x: slide.breakpoint.x,
            y: slide.breakpoint.y,
            x2: slide.exit.x,
            y2: slide.exit.y,
            progress,
            exclaim: false,
            label: 'ÇIKIŞ',
          },
        );
      }

      if (t >= e.activeStart && t < e.activeEnd) {
        const age = t - e.activeStart;
        let point: Point;
        if (age < slide.leg1Ms) {
          point = lerpPoint(slide.start, slide.breakpoint, age / slide.leg1Ms);
        } else if (age < slide.leg1Ms + slide.pauseMs) {
          point = slide.breakpoint;
        } else {
          point = lerpPoint(
            slide.breakpoint,
            slide.exit,
            (age - slide.leg1Ms - slide.pauseMs) / slide.leg2Ms,
          );
        }
        hitboxes.push({
          id: e.id,
          shape: 'circle',
          x: point.x,
          y: point.y,
          r: 8,
          color: slide.color,
          visual: 'diamond',
        });
      }
    }

    return this.makeScene(t, visuals, hitboxes);
  }
}
