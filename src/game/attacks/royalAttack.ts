import { ARENA_HEIGHT, ARENA_WIDTH } from '../../../shared/rules';
import {
  PieceAttackController,
  clamp,
  type AttackEvent,
} from './base';
import { inArena, pointTile, tileKey, type Tile } from './dodgeability';
import { ARENA_COLS, ARENA_ROWS, TILE, type Rect } from './occupancy';
import { pick } from './rng';
import type { Hitbox, LaneOrientation, Point, Scene, WarningCue } from './types';

/**
 * Vezir ve Şah'ın ortak saldırı dizisi. Şah aynı diziyi süresi kadar tekrarlar.
 *
 * 1) GİRİŞ: Vezir rastgele bir kenardan "!" ile ekrana girer ve ortaya geçer.
 *    "!" yalnızca ilk girişte (ilk döngünün ilk girişi) gösterilir.
 * 2) IŞINLAR: Ortadan yukarı, aşağı, sağa, sola ve dört çapraza soluk kırmızı
 *    yollar işaretlenir; kaçan oyuncu için (oyuncunun karesi ve komşuları dahil)
 *    boşluklar bırakılır. Tüm yollar aynı anda parlak kırmızı parlar ve Vezir
 *    ekrandan hızlıca çıkar.
 * 3) EKSEN (4): Sırayla yatay/dikey; her hareket ekran dışından girişle başlar,
 *    ekran dışına çıkışla biter. Hat, telegraph başında oyuncunun o anki
 *    konumuna göre seçilir. Her hareket bir öncekinden hızlıdır.
 * 4) ÇAPRAZ (8): Ekrana çapraz girer, oyuncunun karesinden geçen çapraz hat
 *    üzerinden 8 hızlı çapraz atak yapar; her biri öncekinden hızlıdır.
 * 5) SON GEÇİŞ: Çapraz hareket bitince Vezir son bir kez hızlıca çapraz geçer.
 * 6) PİYON HALKASI: Ortadan yuvarlak şekilde piyonlar atar; başta aralarında
 *    boşluk yoktur, ilerledikçe araları açılır.
 */

export type RoyalType = 'queen' | 'king';

export const ROYAL_FAINT_RED = '#ff5c6c';
export const ROYAL_BRIGHT_RED = '#ff2d3f';
export const ROYAL_RING_COLOR = '#ff6b7d';
export const ROYAL_RING_PAWNS = 12;
export const ROYAL_RING_START_RADIUS = 12;
export const ROYAL_RING_END_RADIUS = 150;
export const ROYAL_PAWN_RADIUS = 4.5;
export const ROYAL_ORB_RADIUS = 8;

export const ROYAL_ENTRY_TELEGRAPH_MS = 200;
export const ROYAL_ENTRY_ACTIVE_MS = 250;
export const ROYAL_RAYS_TELEGRAPH_MS = 650;
export const ROYAL_RAYS_ACTIVE_MS = 280;
export const ROYAL_AXIS_TELEGRAPH_MS = 120;
export const ROYAL_AXIS_ACTIVE_MS = [440, 380, 320, 260] as const;
export const ROYAL_DIAGONAL_TELEGRAPH_MS = 55;
export const ROYAL_DIAGONAL_ACTIVE_MS = [250, 225, 200, 180, 160, 145, 130, 118] as const;
export const ROYAL_FINAL_TELEGRAPH_MS = 100;
export const ROYAL_FINAL_ACTIVE_MS = 100;
export const ROYAL_RING_TELEGRAPH_MS = 300;
export const ROYAL_RING_ACTIVE_MS = 650;

export const ROYAL_CYCLE_MS =
  ROYAL_ENTRY_TELEGRAPH_MS +
  ROYAL_ENTRY_ACTIVE_MS +
  ROYAL_RAYS_TELEGRAPH_MS +
  ROYAL_RAYS_ACTIVE_MS +
  4 * ROYAL_AXIS_TELEGRAPH_MS +
  ROYAL_AXIS_ACTIVE_MS.reduce((sum, ms) => sum + ms, 0) +
  8 * ROYAL_DIAGONAL_TELEGRAPH_MS +
  ROYAL_DIAGONAL_ACTIVE_MS.reduce((sum, ms) => sum + ms, 0) +
  ROYAL_FINAL_TELEGRAPH_MS +
  ROYAL_FINAL_ACTIVE_MS +
  ROYAL_RING_TELEGRAPH_MS +
  ROYAL_RING_ACTIVE_MS;

const CENTER: Point = { x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 };
const HUB_TILE: Tile = { r: 4, c: 5 };
const TAU = Math.PI * 2;

interface RayDef {
  key: string;
  dr: number;
  dc: number;
  lane: LaneOrientation;
}

const RAY_DEFS: RayDef[] = [
  { key: 'up', dr: -1, dc: 0, lane: 'vertical' },
  { key: 'down', dr: 1, dc: 0, lane: 'vertical' },
  { key: 'left', dr: 0, dc: -1, lane: 'horizontal' },
  { key: 'right', dr: 0, dc: 1, lane: 'horizontal' },
  { key: 'up-right', dr: -1, dc: 1, lane: 'diagonal' },
  { key: 'down-right', dr: 1, dc: 1, lane: 'diagonal' },
  { key: 'down-left', dr: 1, dc: -1, lane: 'diagonal' },
  { key: 'up-left', dr: -1, dc: -1, lane: 'diagonal' },
];

const RAY_TILES: Array<{ lane: LaneOrientation; tiles: Tile[] }> = RAY_DEFS.map((def) => {
  const tiles: Tile[] = [];
  let r = HUB_TILE.r + def.dr;
  let c = HUB_TILE.c + def.dc;
  while (inArena(r, c)) {
    tiles.push({ r, c });
    r += def.dr;
    c += def.dc;
  }
  return { lane: def.lane, tiles };
});

interface EntryRoyalEvent {
  kind: 'entry';
  event: AttackEvent;
  start: Point;
  end: Point;
  exclaim: boolean;
}

interface RaysRoyalEvent {
  kind: 'rays';
  event: AttackEvent;
  randomGapKeys: string[];
  exitDir: Point;
  resolved?: { tiles: Array<{ r: number; c: number; lane: LaneOrientation }> };
}

interface DashRoyalEvent {
  kind: 'dash';
  dash: 'axis' | 'diagonal' | 'final';
  event: AttackEvent;
  orientation?: 'horizontal' | 'vertical';
  family?: 0 | 1;
  reverse: boolean;
  corners?: 0 | 1;
  resolved?: {
    start: Point;
    end: Point;
    lane: LaneOrientation;
    laneRect?: Rect;
    tiles?: Tile[];
  };
}

interface RingRoyalEvent {
  kind: 'ring';
  event: AttackEvent;
  center: Point;
  count: number;
  offset: number;
}

export type RoyalEvent =
  | EntryRoyalEvent
  | RaysRoyalEvent
  | DashRoyalEvent
  | RingRoyalEvent;

export interface RoyalCycle {
  events: RoyalEvent[];
}

function lerpPoint(a: Point, b: Point, q: number): Point {
  return { x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q };
}

function tileCenter(tile: Tile): Point {
  return { x: tile.c * TILE + TILE / 2, y: tile.r * TILE + TILE / 2 };
}

function tileRect(tile: Tile): Rect {
  return { x: tile.c * TILE + 2, y: tile.r * TILE + 2, w: TILE - 4, h: TILE - 4 };
}

function eventWindow(
  id: string,
  kind: string,
  start: number,
  telegraphMs: number,
  activeMs: number,
): AttackEvent {
  const activeStart = start + telegraphMs;
  const activeEnd = activeStart + activeMs;
  return {
    id,
    kind,
    telegraphStart: start,
    activeStart,
    activeEnd,
    recoveryEnd: activeEnd,
  };
}

export class RoyalAttackController extends PieceAttackController {
  readonly cycles: RoyalCycle[] = [];
  private lastT = -1;

  constructor(type: RoyalType, seed: number, durationMs: number) {
    super(type, seed, durationMs);
    const rng = this.rng;
    const cycleCount = Math.max(1, Math.floor(durationMs / ROYAL_CYCLE_MS));

    for (let cycleIndex = 0; cycleIndex < cycleCount; cycleIndex += 1) {
      const events: RoyalEvent[] = [];
      const prefix = `${type}-${cycleIndex}`;
      let local = cycleIndex * ROYAL_CYCLE_MS;
      const push = (event: AttackEvent): void => {
        this.events.push(event);
      };

      // 1) Giriş: rastgele kenardan ortaya; "!" yalnızca ilk girişte.
      const sideRoll = Math.floor(rng() * 4) % 4;
      const along = 0.2 + rng() * 0.6;
      let start: Point;
      if (sideRoll === 0) start = { x: ARENA_WIDTH * along, y: -14 };
      else if (sideRoll === 1) start = { x: ARENA_WIDTH * along, y: ARENA_HEIGHT + 14 };
      else if (sideRoll === 2) start = { x: -14, y: ARENA_HEIGHT * along };
      else start = { x: ARENA_WIDTH + 14, y: ARENA_HEIGHT * along };
      const entryEvent = eventWindow(
        `${prefix}-entry`,
        `${type}_entry`,
        local,
        ROYAL_ENTRY_TELEGRAPH_MS,
        ROYAL_ENTRY_ACTIVE_MS,
      );
      events.push({
        kind: 'entry',
        event: entryEvent,
        start,
        end: { ...CENTER },
        exclaim: cycleIndex === 0,
      });
      push(entryEvent);
      local = entryEvent.activeEnd;

      // 2) Işınlar: soluk kırmızı 8 yön, boşluklu; sonra eşzamanlı parlak flaş.
      const randomGapKeys = RAY_TILES.map((ray) => {
        const gap = pick(rng, ray.tiles);
        return tileKey(gap.r, gap.c);
      });
      const exitAngle = rng() * TAU;
      const raysEvent = eventWindow(
        `${prefix}-rays`,
        `${type}_rays`,
        local,
        ROYAL_RAYS_TELEGRAPH_MS,
        ROYAL_RAYS_ACTIVE_MS,
      );
      events.push({
        kind: 'rays',
        event: raysEvent,
        randomGapKeys,
        exitDir: { x: Math.cos(exitAngle), y: Math.sin(exitAngle) },
      });
      push(raysEvent);
      local = raysEvent.activeEnd;

      // 3) Eksen hareketleri: 4 adet, sırayla yatay/dikey, her biri daha hızlı.
      const firstHorizontal = rng() < 0.5;
      for (let i = 0; i < 4; i += 1) {
        const horizontal = i % 2 === 0 ? firstHorizontal : !firstHorizontal;
        const reverse = rng() < 0.5;
        const ev = eventWindow(
          `${prefix}-axis-${i}`,
          `${type}_axis`,
          local,
          ROYAL_AXIS_TELEGRAPH_MS,
          ROYAL_AXIS_ACTIVE_MS[i],
        );
        events.push({
          kind: 'dash',
          dash: 'axis',
          event: ev,
          orientation: horizontal ? 'horizontal' : 'vertical',
          reverse,
        });
        push(ev);
        local = ev.activeEnd;
      }

      // 4) Çapraz saldırılar: 8 adet, her biri daha hızlı.
      const firstFamily = rng() < 0.5 ? 0 : 1;
      for (let i = 0; i < 8; i += 1) {
        const family = (i % 2 === 0 ? firstFamily : firstFamily === 0 ? 1 : 0) as 0 | 1;
        const reverse = rng() < 0.5;
        const ev = eventWindow(
          `${prefix}-diag-${i}`,
          `${type}_diagonal`,
          local,
          ROYAL_DIAGONAL_TELEGRAPH_MS,
          ROYAL_DIAGONAL_ACTIVE_MS[i],
        );
        events.push({
          kind: 'dash',
          dash: 'diagonal',
          event: ev,
          family,
          reverse,
        });
        push(ev);
        local = ev.activeEnd;
      }

      // 5) Son çapraz geçiş.
      const corners = (rng() < 0.5 ? 0 : 1) as 0 | 1;
      const reverseFinal = rng() < 0.5;
      const finalEvent = eventWindow(
        `${prefix}-final`,
        `${type}_final`,
        local,
        ROYAL_FINAL_TELEGRAPH_MS,
        ROYAL_FINAL_ACTIVE_MS,
      );
      events.push({
        kind: 'dash',
        dash: 'final',
        event: finalEvent,
        corners,
        reverse: reverseFinal,
      });
      push(finalEvent);
      local = finalEvent.activeEnd;

      // 6) Piyon halkası: başta boşluksuz, ilerledikçe açılan yuvarlak.
      const offset = rng() * TAU;
      const ringEvent = eventWindow(
        `${prefix}-ring`,
        `${type}_ring`,
        local,
        ROYAL_RING_TELEGRAPH_MS,
        ROYAL_RING_ACTIVE_MS,
      );
      events.push({
        kind: 'ring',
        event: ringEvent,
        center: { ...CENTER },
        count: ROYAL_RING_PAWNS,
        offset,
      });
      push(ringEvent);

      this.cycles.push({ events });
    }
  }

  private resetResolved(): void {
    for (const cycle of this.cycles) {
      for (const item of cycle.events) {
        if (item.kind === 'rays' || item.kind === 'dash') item.resolved = undefined;
      }
    }
  }

  private resolveEvent(ev: RoyalEvent, target?: Point): void {
    if (ev.kind === 'entry' || ev.kind === 'ring') return;
    if (ev.resolved) return;
    const playerTile = target ? pointTile(target.x, target.y) : { ...HUB_TILE };

    if (ev.kind === 'rays') {
      const gapKeys = new Set(ev.randomGapKeys);
      // Kaçan oyuncu için oyuncunun karesi ve komşuları her zaman açık kalır.
      const zone: Tile[] = [
        playerTile,
        { r: playerTile.r - 1, c: playerTile.c },
        { r: playerTile.r + 1, c: playerTile.c },
        { r: playerTile.r, c: playerTile.c - 1 },
        { r: playerTile.r, c: playerTile.c + 1 },
      ];
      for (const tile of zone) {
        if (inArena(tile.r, tile.c)) gapKeys.add(tileKey(tile.r, tile.c));
      }
      const tiles: Array<{ r: number; c: number; lane: LaneOrientation }> = [];
      for (const ray of RAY_TILES) {
        for (const tile of ray.tiles) {
          if (gapKeys.has(tileKey(tile.r, tile.c))) continue;
          tiles.push({ r: tile.r, c: tile.c, lane: ray.lane });
        }
      }
      ev.resolved = { tiles };
      return;
    }

    // Dash: axis / diagonal / final
    const margin = 14;
    if (ev.dash === 'axis') {
      if (ev.orientation === 'horizontal') {
        const row = Math.min(ARENA_ROWS - 1, Math.max(0, playerTile.r));
        const y = row * TILE + TILE / 2;
        ev.resolved = {
          start: { x: ev.reverse ? ARENA_WIDTH + margin : -margin, y },
          end: { x: ev.reverse ? -margin : ARENA_WIDTH + margin, y },
          lane: 'horizontal',
          laneRect: { x: 0, y: row * TILE + 4, w: ARENA_WIDTH, h: TILE - 8 },
        };
      } else {
        const col = Math.min(ARENA_COLS - 1, Math.max(0, playerTile.c));
        const x = col * TILE + TILE / 2;
        ev.resolved = {
          start: { x, y: ev.reverse ? ARENA_HEIGHT + margin : -margin },
          end: { x, y: ev.reverse ? -margin : ARENA_HEIGHT + margin },
          lane: 'vertical',
          laneRect: { x: col * TILE + 4, y: 0, w: TILE - 8, h: ARENA_HEIGHT },
        };
      }
      return;
    }

    if (ev.dash === 'diagonal') {
      const buildTiles = (family: 0 | 1): Tile[] => {
        const out: Tile[] = [];
        if (family === 0) {
          const d = playerTile.r - playerTile.c;
          for (let r = 0; r < ARENA_ROWS; r += 1) {
            const c = r - d;
            if (inArena(r, c)) out.push({ r, c });
          }
        } else {
          const s = playerTile.r + playerTile.c;
          for (let r = 0; r < ARENA_ROWS; r += 1) {
            const c = s - r;
            if (inArena(r, c)) out.push({ r, c });
          }
        }
        return out;
      };
      let family: 0 | 1 = ev.family ?? 0;
      let tiles = buildTiles(family);
      if (tiles.length < 3) {
        family = family === 0 ? 1 : 0;
        tiles = buildTiles(family);
      }
      if (tiles.length < 3) {
        tiles = [];
        for (let r = 0; r < Math.min(ARENA_ROWS, ARENA_COLS); r += 1) {
          tiles.push({ r, c: r });
        }
      }
      const first = tileCenter(tiles[0]);
      const last = tileCenter(tiles[tiles.length - 1]);
      const dx = last.x - first.x;
      const dy = last.y - first.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const extend = TILE;
      let startP: Point = { x: first.x - ux * extend, y: first.y - uy * extend };
      let endP: Point = { x: last.x + ux * extend, y: last.y + uy * extend };
      if (ev.reverse) {
        const swap = startP;
        startP = endP;
        endP = swap;
      }
      ev.resolved = { start: startP, end: endP, lane: 'diagonal', tiles };
      return;
    }

    // Final: köşeden karşı köşeye, merkezden geçen hızlı çapraz geçiş.
    const c0: Point = ev.corners === 1 ? { x: ARENA_WIDTH, y: 0 } : { x: 0, y: 0 };
    const c1: Point = ev.corners === 1 ? { x: 0, y: ARENA_HEIGHT } : { x: ARENA_WIDTH, y: ARENA_HEIGHT };
    const dx = c1.x - c0.x;
    const dy = c1.y - c0.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const ext = 14;
    let startP: Point = { x: c0.x - ux * ext, y: c0.y - uy * ext };
    let endP: Point = { x: c1.x + ux * ext, y: c1.y + uy * ext };
    if (ev.reverse) {
      const swap = startP;
      startP = endP;
      endP = swap;
    }
    ev.resolved = { start: startP, end: endP, lane: 'diagonal' };
  }

  private pushTelegraph(ev: RoyalEvent, cues: WarningCue[], progress: number): string {
    const e = ev.event;
    if (ev.kind === 'entry') {
      cues.push({
        id: `${e.id}-path`,
        kind: 'line',
        color: ROYAL_FAINT_RED,
        x: ev.start.x,
        y: ev.start.y,
        x2: ev.end.x,
        y2: ev.end.y,
        progress,
        exclaim: false,
        label: 'GİRİŞ',
      });
      if (ev.exclaim) {
        cues.push({
          id: `${e.id}-exclaim`,
          kind: 'exclaim',
          color: '#ffd166',
          x: clamp(ev.start.x, 18, ARENA_WIDTH - 18),
          y: clamp(ev.start.y, 18, ARENA_HEIGHT - 18),
          progress,
          exclaim: true,
        });
      }
      return 'GİRİŞ';
    }

    if (ev.kind === 'rays') {
      const tiles = ev.resolved?.tiles ?? [];
      tiles.forEach((tile, index) => {
        const rect = tileRect(tile);
        cues.push({
          id: `${e.id}-ray-${index}`,
          kind: 'lane',
          color: ROYAL_FAINT_RED,
          ...rect,
          progress,
          exclaim: false,
        });
      });
      return 'IŞINLAR';
    }

    if (ev.kind === 'ring') {
      for (let i = 0; i < ev.count; i += 1) {
        const angle = ev.offset + (i / ev.count) * TAU;
        cues.push({
          id: `${e.id}-mark-${i}`,
          kind: 'breakpoint',
          color: ROYAL_FAINT_RED,
          x: ev.center.x + Math.cos(angle) * ROYAL_RING_START_RADIUS,
          y: ev.center.y + Math.sin(angle) * ROYAL_RING_START_RADIUS,
          progress,
          exclaim: false,
          label: i === 0 ? 'PİYON HALKASI' : undefined,
        });
      }
      return 'PİYON HALKASI';
    }

    // dash
    const resolved = ev.resolved;
    if (!resolved) return '';
    if (ev.dash === 'axis') {
      if (resolved.laneRect) {
        cues.push({
          id: `${e.id}-lane`,
          kind: 'lane',
          color: ROYAL_FAINT_RED,
          ...resolved.laneRect,
          progress,
          exclaim: false,
          label: ev.orientation === 'horizontal' ? 'YATAY' : 'DİKEY',
        });
      }
      return ev.orientation === 'horizontal' ? 'YATAY' : 'DİKEY';
    }
    if (ev.dash === 'diagonal') {
      (resolved.tiles ?? []).forEach((tile, index) => {
        const rect = tileRect(tile);
        cues.push({
          id: `${e.id}-lane-${index}`,
          kind: 'lane',
          color: ROYAL_FAINT_RED,
          ...rect,
          progress,
          exclaim: false,
          label: index === 0 ? 'ÇAPRAZ' : undefined,
        });
      });
      return 'ÇAPRAZ';
    }
    cues.push(
      {
        id: `${e.id}-line`,
        kind: 'line',
        color: ROYAL_FAINT_RED,
        x: resolved.start.x,
        y: resolved.start.y,
        x2: resolved.end.x,
        y2: resolved.end.y,
        progress,
        exclaim: false,
        label: 'SON GEÇİŞ',
      },
      {
        id: `${e.id}-center`,
        kind: 'breakpoint',
        color: ROYAL_FAINT_RED,
        x: CENTER.x,
        y: CENTER.y,
        progress,
        exclaim: false,
      },
    );
    return 'SON GEÇİŞ';
  }

  private pushActive(
    ev: RoyalEvent,
    hitboxes: Hitbox[],
    age: number,
    activeMs: number,
  ): string {
    const e = ev.event;
    const q = clamp(age / Math.max(1, activeMs), 0, 1);

    if (ev.kind === 'entry') {
      const point = lerpPoint(ev.start, ev.end, q);
      hitboxes.push({
        id: e.id,
        shape: 'circle',
        x: point.x,
        y: point.y,
        r: ROYAL_ORB_RADIUS,
        color: ROYAL_BRIGHT_RED,
        visual: 'orb',
      });
      return 'GİRİŞ';
    }

    if (ev.kind === 'rays') {
      const tiles = ev.resolved?.tiles ?? [];
      tiles.forEach((tile, index) => {
        const rect = tileRect(tile);
        hitboxes.push({
          id: `${e.id}-tile-${index}`,
          shape: 'rect',
          ...rect,
          color: ROYAL_BRIGHT_RED,
          visual: 'wall',
          lane: tile.lane,
        });
      });
      // Vezir parlamayla birlikte ekrandan hızlıca çıkar.
      const exitPoint = {
        x: CENTER.x + ev.exitDir.x * 280 * q,
        y: CENTER.y + ev.exitDir.y * 280 * q,
      };
      hitboxes.push({
        id: `${e.id}-exit`,
        shape: 'circle',
        x: exitPoint.x,
        y: exitPoint.y,
        r: ROYAL_ORB_RADIUS,
        color: ROYAL_BRIGHT_RED,
        visual: 'orb',
      });
      return 'IŞINLAR';
    }

    if (ev.kind === 'ring') {
      const radius =
        ROYAL_RING_START_RADIUS + (ROYAL_RING_END_RADIUS - ROYAL_RING_START_RADIUS) * q;
      for (let i = 0; i < ev.count; i += 1) {
        const angle = ev.offset + (i / ev.count) * TAU;
        hitboxes.push({
          id: `${e.id}-pawn-${i}`,
          shape: 'circle',
          x: ev.center.x + Math.cos(angle) * radius,
          y: ev.center.y + Math.sin(angle) * radius,
          r: ROYAL_PAWN_RADIUS,
          color: ROYAL_RING_COLOR,
          visual: 'orb',
        });
      }
      return 'PİYON HALKASI';
    }

    const resolved = ev.resolved;
    if (!resolved) return '';
    const point = lerpPoint(resolved.start, resolved.end, q);
    hitboxes.push({
      id: e.id,
      shape: 'circle',
      x: point.x,
      y: point.y,
      r: ROYAL_ORB_RADIUS,
      color: ROYAL_BRIGHT_RED,
      visual: 'orb',
      lane: resolved.lane,
    });
    if (ev.dash === 'axis') return ev.orientation === 'horizontal' ? 'YATAY' : 'DİKEY';
    if (ev.dash === 'diagonal') return 'ÇAPRAZ';
    return 'SON GEÇİŞ';
  }

  sample(elapsedMs: number, target?: Point): Scene {
    const t = clamp(elapsedMs, 0, this.durationMs);
    if (t < this.lastT) this.resetResolved();
    this.lastT = t;

    const visuals: WarningCue[] = [];
    const hitboxes: Hitbox[] = [];
    let label: string | null = null;

    for (const cycle of this.cycles) {
      for (const item of cycle.events) {
        const e = item.event;
        if (t < e.telegraphStart) continue;
        this.resolveEvent(item, target);
        if (t < e.activeStart) {
          const progress = (t - e.telegraphStart) / Math.max(1, e.activeStart - e.telegraphStart);
          label = this.pushTelegraph(item, visuals, progress);
        } else if (t < e.activeEnd) {
          label = this.pushActive(item, hitboxes, t - e.activeStart, e.activeEnd - e.activeStart);
        }
      }
    }

    return this.makeScene(t, visuals, hitboxes, label);
  }
}
