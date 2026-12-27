import { ARENA_HEIGHT, ARENA_WIDTH } from '../../../shared/rules';
import {
  PieceAttackController,
  clamp,
  type AttackEvent,
} from './base';
import { ARENA_COLS, ARENA_ROWS, TILE } from './occupancy';
import { intBetween, weightedPick } from './rng';
import type { Hitbox, Point, Scene, WarningCue } from './types';

/**
 * At: aynı anda 3 at (kısa gecikmeyle) arenaya iner ve eşzamanlı L turları
 * yapar; böylece aynı anda birden çok iniş hitbox'ı açılır. Her at geçerli L
 * hedeflerinden en fazla 3 tanesini sırayla telegraph eder. Geçişte hitbox
 * kapalıdır; yalnızca iniş karesinde aktiftir. L turlarından sonra oyuncuya en
 * fazla 3 sıçrama denenir. Her sıçrama, telegraph başlarken alınan oyuncu karesi
 * "snapshot"ını hedefler (canlı takip yoktur). Sıçramalar arasında 380 ms
 * recovery vardır ve ardışık sıçramalar aynı kareyi seçmez.
 */

interface KnightMove {
  key: string;
  dc: number;
  dr: number;
}

interface KnightHop {
  event: AttackEvent;
  from: Point;
  to: Point;
  tile: TileCoord;
}

export interface TileCoord {
  r: number;
  c: number;
}

export interface KnightInitialLanding {
  event: AttackEvent;
  point: Point;
}

export interface KnightChaseJump {
  event: AttackEvent;
  /** Snapshot ile kilitlenen hedef kare (telegraph başında belirlenir). */
  tile: TileCoord | null;
  /** Snapshot hedefinin merkez noktası. */
  landing: Point | null;
}

const KNIGHT_MOVES: KnightMove[] = [
  { key: '2,1', dc: 2, dr: 1 },
  { key: '2,-1', dc: 2, dr: -1 },
  { key: '-2,1', dc: -2, dr: 1 },
  { key: '-2,-1', dc: -2, dr: -1 },
  { key: '1,2', dc: 1, dr: 2 },
  { key: '1,-2', dc: 1, dr: -2 },
  { key: '-1,2', dc: -1, dr: 2 },
  { key: '-1,-2', dc: -1, dr: -2 },
];

const KNIGHT_COLOR = '#ffc15a';
const KNIGHT_CHAINS = 3;
const CHAIN_STAGGER_MS = 50;
const MAX_L_TARGETS = 3;
const MAX_CHASE_JUMPS = 3;
const CHASE_RECOVERY_MS = 380;

function nodePoint(col: number, row: number): Point {
  return { x: col * TILE + TILE / 2, y: row * TILE + TILE / 2 };
}

function inNodeBounds(col: number, row: number): boolean {
  return col >= 1 && col <= ARENA_COLS - 2 && row >= 1 && row <= ARENA_ROWS - 2;
}

function defaultTarget(seed: number): Point {
  const offsetX = ((seed >>> 2) % 5) - 2;
  const offsetY = ((seed >>> 5) % 3) - 1;
  return {
    x: ARENA_WIDTH / 2 + offsetX * TILE,
    y: ARENA_HEIGHT / 2 + 14 + offsetY * TILE,
  };
}

function targetToTile(point: Point): TileCoord {
  const col = Math.min(ARENA_COLS - 2, Math.max(1, Math.floor(point.x / TILE)));
  const row = Math.min(ARENA_ROWS - 2, Math.max(1, Math.floor(point.y / TILE)));
  return { r: row, c: col };
}

/** Aynı hedef kare tekrar seçilmesin: komşu geçerli kareye kaydır. */
function alternateTile(tile: TileCoord, previous: TileCoord, jumpIndex: number): TileCoord {
  const offsets: Array<[number, number]> = [
    [0, 1],
    [-1, 0],
    [1, 0],
    [0, -1],
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
    [0, 2],
    [0, -2],
  ];
  const shift = jumpIndex % offsets.length;
  for (let i = 0; i < offsets.length; i += 1) {
    const [dr, dc] = offsets[(i + shift) % offsets.length];
    const r = tile.r + dr;
    const c = tile.c + dc;
    if (!inNodeBounds(c, r)) continue;
    if (r === previous.r && c === previous.c) continue;
    return { r, c };
  }
  return tile;
}

function landingHitbox(id: string, point: Point, color: string): Hitbox {
  return {
    id,
    shape: 'rect',
    x: point.x - TILE / 2 + 1,
    y: point.y - TILE / 2 + 1,
    w: TILE - 2,
    h: TILE - 2,
    color,
    visual: 'wall',
  };
}

function tileCue(
  id: string,
  point: Point,
  color: string,
  progress: number,
  label: string,
): WarningCue {
  return {
    id,
    kind: 'tile',
    color,
    x: point.x - TILE / 2,
    y: point.y - TILE / 2,
    w: TILE,
    h: TILE,
    progress,
    exclaim: false,
    label,
  };
}

function pathCue(id: string, from: Point, to: Point, progress: number, label?: string): WarningCue {
  return {
    id,
    kind: 'line',
    color: KNIGHT_COLOR,
    x: from.x,
    y: from.y,
    x2: to.x,
    y2: to.y,
    progress,
    exclaim: false,
    label,
  };
}

export class KnightAttackController extends PieceAttackController {
  readonly initialLandings: KnightInitialLanding[] = [];
  readonly hops: KnightHop[] = [];
  readonly chaseJumps: KnightChaseJump[] = [];
  private lastSampleT = -1;

  constructor(seed: number, durationMs: number) {
    super('knight', seed, durationMs);
    const rng = this.rng;
    let cursor = 0;

    // Üç at, kısa gecikmeyle aynı anda iner; L turları iç içe geçer.
    for (let chain = 0; chain < KNIGHT_CHAINS; chain += 1) {
      let col = intBetween(rng, 2, ARENA_COLS - 3);
      let row = intBetween(rng, 1, ARENA_ROWS - 2);
      const startAt = chain * CHAIN_STAGGER_MS;
      const initialEvent: AttackEvent = {
        id: `knight-${chain}-initial`,
        kind: 'knight_landing',
        telegraphStart: startAt,
        activeStart: startAt + 360,
        activeEnd: startAt + 510,
        recoveryEnd: startAt + 510,
      };
      if (initialEvent.activeEnd > durationMs) continue;
      this.events.push(initialEvent);
      this.initialLandings.push({ event: initialEvent, point: nodePoint(col, row) });
      let localCursor = initialEvent.activeEnd;

      const visited = new Set<string>([`${row},${col}`]);
      let lastMoveKey = '';
      for (let i = 0; i < MAX_L_TARGETS; i += 1) {
        const options = KNIGHT_MOVES.filter((move) =>
          inNodeBounds(col + move.dc, row + move.dr),
        ).map((move) => ({ key: move.key, weight: 1, value: move }));

        const blocked: string[] = [];
        if (lastMoveKey) {
          const [lastDc, lastDr] = lastMoveKey.split(',').map(Number);
          blocked.push(`${-lastDc},${-lastDr}`);
        }
        for (const key of visited) {
          const [vr, vc] = key.split(',').map(Number);
          const move = KNIGHT_MOVES.find((m) => row + m.dr === vr && col + m.dc === vc);
          if (move) blocked.push(move.key);
        }
        const chosen = weightedPick(rng, options, blocked).value;
        const nextCol = col + chosen.dc;
        const nextRow = row + chosen.dr;
        const from = nodePoint(col, row);
        const to = nodePoint(nextCol, nextRow);
        visited.add(`${nextRow},${nextCol}`);

        const telegraphMs = 250;
        const landingMs = 150;
        const recoveryMs = 100;
        const event: AttackEvent = {
          id: `knight-${chain}-hop-${i}`,
          kind: 'knight_hop',
          telegraphStart: localCursor,
          activeStart: localCursor + telegraphMs,
          activeEnd: localCursor + telegraphMs + landingMs,
          recoveryEnd: localCursor + telegraphMs + landingMs + recoveryMs,
        };
        localCursor = event.recoveryEnd;
        if (event.activeEnd > durationMs) break;
        this.events.push(event);
        this.hops.push({ event, from, to, tile: { r: nextRow, c: nextCol } });
        col = nextCol;
        row = nextRow;
        lastMoveKey = chosen.key;
      }
      cursor = Math.max(cursor, localCursor);
    }

    // En fazla 3 sıçrama denemesi; hedef her sıçramanın başında snapshot alınır.
    const warnMs = 420;
    const landMs = 150;
    for (let i = 0; i < MAX_CHASE_JUMPS; i += 1) {
      const telegraphStart = cursor;
      const activeStart = telegraphStart + warnMs;
      const activeEnd = activeStart + landMs;
      const recoveryEnd = activeEnd + CHASE_RECOVERY_MS;
      if (recoveryEnd > durationMs) break;
      const event: AttackEvent = {
        id: `knight-chase-${i}`,
        kind: 'knight_chase',
        telegraphStart,
        activeStart,
        activeEnd,
        recoveryEnd,
      };
      cursor = recoveryEnd;
      this.events.push(event);
      this.chaseJumps.push({ event, tile: null, landing: null });
    }
  }

  /** Sıçrama hedefini telegraph başında bir kez kilitler. */
  private resolveSnapshot(index: number, target?: Point): void {
    const jump = this.chaseJumps[index];
    if (!jump || jump.tile || jump.landing) return;
    const point = target ?? defaultTarget(this.seed);
    let tile = targetToTile(point);
    const previous = index > 0 ? this.chaseJumps[index - 1].tile : null;
    if (previous && previous.r === tile.r && previous.c === tile.c) {
      tile = alternateTile(tile, previous, index);
    }
    jump.tile = tile;
    jump.landing = nodePoint(tile.c, tile.r);
  }

  sample(elapsedMs: number, target?: Point): Scene {
    const t = clamp(elapsedMs, 0, this.durationMs);
    // Zaman geri sarılırsa (yeni oynatma) snapshot'ları sıfırla.
    if (t < this.lastSampleT) {
      for (const jump of this.chaseJumps) {
        jump.tile = null;
        jump.landing = null;
      }
    }
    this.lastSampleT = t;

    const visuals: WarningCue[] = [];
    const hitboxes: Hitbox[] = [];

    // Üç atın ilk inişleri (iç içe geçen pencereler).
    for (const landing of this.initialLandings) {
      const e = landing.event;
      if (t >= e.telegraphStart && t < e.activeStart) {
        const progress = (t - e.telegraphStart) / (e.activeStart - e.telegraphStart);
        visuals.push(tileCue(`${e.id}-tile`, landing.point, KNIGHT_COLOR, progress, 'İNİŞ'));
      }
      if (t >= e.activeStart && t < e.activeEnd) {
        hitboxes.push(landingHitbox(e.id, landing.point, KNIGHT_COLOR));
      }
    }

    // L turları: geçişte hitbox yok; yalnızca iniş karesinde açılır.
    for (const hop of this.hops) {
      const e = hop.event;
      if (t >= e.telegraphStart && t < e.activeStart) {
        const progress = (t - e.telegraphStart) / (e.activeStart - e.telegraphStart);
        visuals.push(
          pathCue(`${e.id}-path`, hop.from, hop.to, progress, 'L'),
          tileCue(`${e.id}-tile`, hop.to, KNIGHT_COLOR, progress, 'İNİŞ'),
        );
      }
      if (t >= e.activeStart && t < e.activeEnd) {
        hitboxes.push(landingHitbox(e.id, hop.to, KNIGHT_COLOR));
      }
    }

    // Oyuncuya sıçrama denemeleri: snapshot hedef -> iniş hitbox'ı -> recovery.
    this.chaseJumps.forEach((jump, index) => {
      const e = jump.event;
      if (t >= e.telegraphStart) this.resolveSnapshot(index, target);
      const landing = jump.landing;
      if (!landing) return;
      if (t >= e.telegraphStart && t < e.activeStart) {
        const progress = (t - e.telegraphStart) / (e.activeStart - e.telegraphStart);
        visuals.push(tileCue(`${e.id}-tile`, landing, '#ffe08a', progress, 'SIÇRAMA'));
      }
      if (t >= e.activeStart && t < e.activeEnd) {
        hitboxes.push(landingHitbox(e.id, landing, '#ffd27d'));
      }
    });

    return this.makeScene(t, visuals, hitboxes);
  }
}
