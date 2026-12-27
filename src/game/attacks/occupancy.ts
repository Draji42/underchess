import { ARENA_HEIGHT, ARENA_WIDTH } from '../../../shared/rules';

/**
 * Arenayı kaplayan kare ızgarası ve çakışma haritası.
 * Saldırı hatları/sütunları/L hedefleri spawn öncesi burada sınanır:
 * - katmanlar çakışırsa veya toplam kaplama %75'i aşarsa aday reddedilir.
 */

export const TILE = 30;
export const ARENA_COLS = Math.round(ARENA_WIDTH / TILE); // 12
export const ARENA_ROWS = Math.round(ARENA_HEIGHT / TILE); // 8
export const TOTAL_CELLS = ARENA_COLS * ARENA_ROWS; // 96

/** Sert sınır: tek sahnede eşzamanlı kaplama bu oranı geçemez. */
export const MAX_SCENE_COVERAGE = 0.75;
/** Tasarım hedefi: kontrolcüler kaplamayı bunun altında tutar. */
export const SAFE_COVERAGE_CAP = 0.35;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function cellRect(row: number, col: number): Rect {
  return { x: col * TILE, y: row * TILE, w: TILE, h: TILE };
}

export function cellCenter(row: number, col: number): { x: number; y: number } {
  return { x: col * TILE + TILE / 2, y: row * TILE + TILE / 2 };
}

export class OccupancyMap {
  readonly cols = ARENA_COLS;
  readonly rows = ARENA_ROWS;
  private readonly counts: Uint16Array = new Uint16Array(TOTAL_CELLS);

  reset(): void {
    this.counts.fill(0);
  }

  private cellIndices(rect: Rect): number[] {
    if (rect.w <= 0 || rect.h <= 0) return [];
    const x0 = rect.x;
    const x1 = rect.x + rect.w;
    const y0 = rect.y;
    const y1 = rect.y + rect.h;
    if (x1 <= 0 || y1 <= 0 || x0 >= ARENA_WIDTH || y0 >= ARENA_HEIGHT) return [];
    const c0 = clamp(Math.floor(x0 / TILE), 0, this.cols - 1);
    const c1 = clamp(Math.ceil(x1 / TILE) - 1, 0, this.cols - 1);
    const r0 = clamp(Math.floor(y0 / TILE), 0, this.rows - 1);
    const r1 = clamp(Math.ceil(y1 / TILE) - 1, 0, this.rows - 1);
    const out: number[] = [];
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) out.push(r * this.cols + c);
    }
    return out;
  }

  /** Aday dikdörtgenin hâlihazırda dolu hücrelere oranı. */
  overlapRatio(rect: Rect): number {
    const indices = this.cellIndices(rect);
    if (indices.length === 0) return 0;
    let hit = 0;
    for (const index of indices) if (this.counts[index] > 0) hit += 1;
    return hit / indices.length;
  }

  /** Aday eklendikten sonra toplam kaplama oranı. */
  coverageAfter(rect: Rect): number {
    const indices = this.cellIndices(rect);
    if (indices.length === 0) return this.coverage();
    const fresh = new Set<number>();
    for (const index of indices) {
      if (this.counts[index] === 0) fresh.add(index);
    }
    let occupied = 0;
    for (let i = 0; i < this.counts.length; i += 1) if (this.counts[i] > 0) occupied += 1;
    return (occupied + fresh.size) / TOTAL_CELLS;
  }

  canAdd(
    rect: Rect,
    options: { maxCoverage?: number; maxOverlap?: number } = {},
  ): boolean {
    const maxCoverage = options.maxCoverage ?? MAX_SCENE_COVERAGE;
    const maxOverlap = options.maxOverlap ?? MAX_SCENE_COVERAGE;
    if (this.coverageAfter(rect) > maxCoverage) return false;
    if (this.overlapRatio(rect) > maxOverlap) return false;
    return true;
  }

  add(rect: Rect): void {
    for (const index of this.cellIndices(rect)) this.counts[index] += 1;
  }

  coverage(): number {
    let occupied = 0;
    for (let i = 0; i < this.counts.length; i += 1) if (this.counts[i] > 0) occupied += 1;
    return occupied / TOTAL_CELLS;
  }
}
