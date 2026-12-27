import { ARENA_HEIGHT, ARENA_WIDTH, HEART_HITBOX } from '../../../shared/rules';
import { ARENA_COLS, ARENA_ROWS, TILE, cellRect, type Rect } from './occupancy';
import type { Hitbox, Scene, WarningCue } from './types';

/**
 * Kod düzeyinde kaçılabilirlik doğrulayıcısı.
 * Bir sahnedeki aktif hitbox'ları ve telegraph görsellerini kare ızgarasına
 * çevirir; güvenli kareleri ve oyuncunun o kareye komşu güvenli bir kareye
 * BFS ile erişip erişemediğini hesaplar.
 */

export interface Tile {
  r: number;
  c: number;
}

export function tileKey(r: number, c: number): string {
  return `${r},${c}`;
}

export function inArena(r: number, c: number): boolean {
  return r >= 0 && r < ARENA_ROWS && c >= 0 && c < ARENA_COLS;
}

export function pointTile(x: number, y: number): Tile {
  return {
    r: Math.min(ARENA_ROWS - 1, Math.max(0, Math.floor(y / TILE))),
    c: Math.min(ARENA_COLS - 1, Math.max(0, Math.floor(x / TILE))),
  };
}

function circleBounds(hitbox: Hitbox): Rect {
  const r = hitbox.r ?? 6;
  return { x: hitbox.x - r, y: hitbox.y - r, w: r * 2, h: r * 2 };
}

function hitboxRect(hitbox: Hitbox): Rect {
  if (hitbox.shape === 'circle') return circleBounds(hitbox);
  return { x: hitbox.x, y: hitbox.y, w: hitbox.w ?? 0, h: hitbox.h ?? 0 };
}

function overlapsCell(rect: Rect, r: number, c: number): boolean {
  const cell = cellRect(r, c);
  return (
    rect.w > 0 &&
    rect.h > 0 &&
    rect.x < cell.x + TILE &&
    rect.x + rect.w > cell.x &&
    rect.y < cell.y + TILE &&
    rect.y + rect.h > cell.y
  );
}

/**
 * Görsel uyarıyı kare ızgarasında tehlikeli alan olarak işaretler.
 * Yalnızca doğrudan kare/sütun gösteren uyarılar (tile, column) sayılır;
 * şerit (lane) görselleri geçiş yolunu gösterir, anlık kesintisiz tehlike
 * değildir; ince geçiş yolu çizgileri (line, arrow) de sayılmaz.
 */
function markCue(cue: WarningCue, danger: Set<string>): void {
  if (cue.kind === 'tile' || cue.kind === 'column') {
    const rect: Rect = { x: cue.x, y: cue.y, w: cue.w ?? TILE, h: cue.h ?? TILE };
    for (let r = 0; r < ARENA_ROWS; r += 1) {
      for (let c = 0; c < ARENA_COLS; c += 1) {
        if (overlapsCell(rect, r, c)) danger.add(tileKey(r, c));
      }
    }
  }
}

/** Aktif hitbox veya telegraph kapsamındaki kareler. */
export function dangerTiles(scene: Pick<Scene, 'hitboxes' | 'visuals'>): Set<string> {
  const danger = new Set<string>();
  for (const hitbox of scene.hitboxes) {
    const rect = hitboxRect(hitbox);
    for (let r = 0; r < ARENA_ROWS; r += 1) {
      for (let c = 0; c < ARENA_COLS; c += 1) {
        if (overlapsCell(rect, r, c)) danger.add(tileKey(r, c));
      }
    }
  }
  for (const cue of scene.visuals) markCue(cue, danger);
  return danger;
}

/** Bu sahnede aktif/telegraph hitbox'ı olmayan kareler. */
export function computeSafeTiles(scene: Pick<Scene, 'hitboxes' | 'visuals'>): Tile[] {
  const danger = dangerTiles(scene);
  const safe: Tile[] = [];
  for (let r = 0; r < ARENA_ROWS; r += 1) {
    for (let c = 0; c < ARENA_COLS; c += 1) {
      if (!danger.has(tileKey(r, c))) safe.push({ r, c });
    }
  }
  return safe;
}

/** Bir karenin 4 komşusu içindeki güvenli kareler. */
export function safeNeighbors(scene: Pick<Scene, 'hitboxes' | 'visuals'>, tile: Tile): Tile[] {
  const safe = new Set(computeSafeTiles(scene).map((t) => tileKey(t.r, t.c)));
  const out: Tile[] = [];
  for (const [dr, dc] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    const r = tile.r + dr;
    const c = tile.c + dc;
    if (inArena(r, c) && safe.has(tileKey(r, c))) out.push({ r, c });
  }
  return out;
}

export interface EscapeResult {
  ok: boolean;
  /** Oyuncunun kendi karesi güvenli mi? */
  currentSafe: boolean;
  /** BFS ile ulaşılan güvenli kare sayısı. */
  reachable: number;
  /** Ulaşılan en büyük güvenli bileşenin boyutu. */
  componentSize: number;
}

/**
 * Oyuncu karesinden başlayıp yalnızca güvenli karelere adım atarak BFS.
 * Oyuncunun karesi tehlikeliyse ilk adım komşu güvenli kareye yapılır.
 */
export function escapeReachable(
  scene: Pick<Scene, 'hitboxes' | 'visuals'>,
  tile: Tile,
): EscapeResult {
  const danger = dangerTiles(scene);
  const currentSafe = !danger.has(tileKey(tile.r, tile.c));
  const visited = new Set<string>();
  const queue: Tile[] = [];

  const push = (t: Tile): void => {
    if (!inArena(t.r, t.c)) return;
    const key = tileKey(t.r, t.c);
    if (danger.has(key) || visited.has(key)) return;
    visited.add(key);
    queue.push(t);
  };

  if (currentSafe) push(tile);
  for (const [dr, dc] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    push({ r: tile.r + dr, c: tile.c + dc });
  }

  let componentSize = 0;
  let maxComponent = 0;
  while (queue.length > 0) {
    const current = queue.shift() as Tile;
    componentSize += 1;
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      push({ r: current.r + dr, c: current.c + dc });
    }
    if (queue.length === 0) {
      maxComponent = Math.max(maxComponent, componentSize);
      componentSize = 0;
    }
  }

  const reachable = visited.size;
  // Güvenli kaçış: mevcut kare güvenli veya komşu güvenli kare var.
  const hasAdjacentSafe = safeNeighbors(scene, tile).length > 0;
  return {
    ok: reachable >= 1 && (currentSafe || hasAdjacentSafe),
    currentSafe,
    reachable,
    componentSize: maxComponent,
  };
}

/** Verilen dikdörtgenlerin kapattığı karelerde en büyük güvenli bileşen. */
export function largestSafeComponent(rects: readonly Rect[]): number {
  const blocked = new Set<string>();
  for (const rect of rects) {
    for (let r = 0; r < ARENA_ROWS; r += 1) {
      for (let c = 0; c < ARENA_COLS; c += 1) {
        if (overlapsCell(rect, r, c)) blocked.add(tileKey(r, c));
      }
    }
  }
  const seen = new Set<string>();
  let best = 0;
  for (let r = 0; r < ARENA_ROWS; r += 1) {
    for (let c = 0; c < ARENA_COLS; c += 1) {
      const key = tileKey(r, c);
      if (blocked.has(key) || seen.has(key)) continue;
      let size = 0;
      const stack: Tile[] = [{ r, c }];
      seen.add(key);
      while (stack.length > 0) {
        const cur = stack.pop() as Tile;
        size += 1;
        for (const [dr, dc] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ]) {
          const nr = cur.r + dr;
          const nc = cur.c + dc;
          const nk = tileKey(nr, nc);
          if (inArena(nr, nc) && !blocked.has(nk) && !seen.has(nk)) {
            seen.add(nk);
            stack.push({ r: nr, c: nc });
          }
        }
      }
      best = Math.max(best, size);
    }
  }
  return best;
}

/** Kalp dairesinin kare karşılığını kullanmak için yardımcı. */
export function tileCenter(tile: Tile): { x: number; y: number } {
  return { x: tile.c * TILE + TILE / 2, y: tile.r * TILE + TILE / 2 };
}

export { ARENA_WIDTH, ARENA_HEIGHT, HEART_HITBOX };
