import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  HEART_HITBOX,
  HEART_SPEED,
  IFRAME_MS,
} from '../../shared/rules';
import type { PieceType } from '../../shared/types';
import {
  buildScene,
  sceneHitsCircle,
  type Hitbox,
  type Scene,
} from '../game/patterns';
import { useAsset } from '../lib/assets';
import { drawTelegraphVisuals } from './telegraphVisuals';

const W = ARENA_WIDTH;
const H = ARENA_HEIGHT;
const TAU = Math.PI * 2;
/** Kalbin görsel çapı (mantıksal birim). */
const HEART_DRAW_SIZE = 24;
/** Daralan alanda kalbi bu kadar içeride tutar. */
const HEART_PAD = 12;

const MOVEMENT_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function drawWall(ctx: CanvasRenderingContext2D, bullet: Hitbox): void {
  const x = bullet.x;
  const y = bullet.y;
  const w = bullet.w ?? 0;
  const h = bullet.h ?? 0;

  ctx.shadowColor = bullet.color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = bullet.color;
  ctx.fillRect(x, y, w, h);
  ctx.shadowBlur = 0;

  // Metalik gövde ve iç gölge.
  ctx.fillStyle = 'rgba(17, 22, 30, 0.52)';
  ctx.fillRect(x + 2.5, y + 2.5, Math.max(0, w - 5), Math.max(0, h - 5));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  if (w >= h) {
    ctx.fillRect(x, y, w, 2);
    ctx.fillRect(x, y + h - 2, w, 2);
  } else {
    ctx.fillRect(x, y, 2, h);
    ctx.fillRect(x + w - 2, y, 2, h);
  }

  // Kapıya (boşluğa) bakan kenarı parlak çiz.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  if (w >= h) {
    if (x <= 0.01) ctx.fillRect(x + w - 3, y, 3, h);
    else ctx.fillRect(x, y, 3, h);
  } else if (y <= 0.01) {
    ctx.fillRect(x, y + h - 3, w, 3);
  } else {
    ctx.fillRect(x, y, w, 3);
  }
}

function drawBackground(ctx: CanvasRenderingContext2D, timeSec: number, mini: boolean): void {
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#080b12');
  bg.addColorStop(0.5, '#050608');
  bg.addColorStop(1, '#0a0e17');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Merkez ışıması.
  const glow = ctx.createRadialGradient(W / 2, H / 2, 8, W / 2, H / 2, W * 0.62);
  glow.addColorStop(0, 'rgba(96, 140, 214, 0.13)');
  glow.addColorStop(0.55, 'rgba(60, 90, 150, 0.05)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Izgara.
  ctx.strokeStyle = 'rgba(130, 164, 210, 0.075)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 24; x < W; x += 24) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
  }
  for (let y = 24; y < H; y += 24) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
  }
  ctx.stroke();

  // Yavaşça kayan tarama ışığı.
  const sweep = ((timeSec * 0.42) % 1) * (H + 40) - 20;
  const sweepGrad = ctx.createLinearGradient(0, sweep - 18, 0, sweep + 18);
  sweepGrad.addColorStop(0, 'rgba(150, 200, 255, 0)');
  sweepGrad.addColorStop(0.5, mini ? 'rgba(150, 200, 255, 0.05)' : 'rgba(150, 200, 255, 0.09)');
  sweepGrad.addColorStop(1, 'rgba(150, 200, 255, 0)');
  ctx.fillStyle = sweepGrad;
  ctx.fillRect(0, sweep - 18, W, 36);

  // Kenar vinyeti.
  const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, W * 0.72);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  // Köşe braketleri.
  ctx.strokeStyle = 'rgba(226, 235, 247, 0.32)';
  ctx.lineWidth = 2;
  const arm = mini ? 8 : 12;
  const inset = 5;
  const corners: Array<[number, number, number, number]> = [
    [inset, inset, 1, 1],
    [W - inset, inset, -1, 1],
    [inset, H - inset, 1, -1],
    [W - inset, H - inset, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * arm, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * arm);
    ctx.stroke();
  }
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  dpr: number,
  mini: boolean,
  timeSec: number,
  sprites: Record<string, HTMLImageElement>,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  drawBackground(ctx, timeSec, mini);

  const bounds = scene.bounds;
  const shrinking =
    bounds.left > 0.5 || bounds.top > 0.5 || bounds.right < W - 0.5 || bounds.bottom < H - 0.5;

  // Daralan oyun alanı: dışı çapraz taramalı duvar, içi parlak çerçeve.
  if (shrinking) {
    ctx.save();
    ctx.fillStyle = 'rgba(142, 162, 188, 0.18)';
    ctx.fillRect(0, 0, bounds.left, H);
    ctx.fillRect(bounds.right, 0, W - bounds.right, H);
    ctx.fillRect(0, 0, W, bounds.top);
    ctx.fillRect(0, bounds.bottom, W, H - bounds.bottom);
    ctx.beginPath();
    ctx.rect(0, 0, bounds.left, H);
    ctx.rect(bounds.right, 0, W - bounds.right, H);
    ctx.rect(bounds.left, 0, bounds.right - bounds.left, bounds.top);
    ctx.rect(bounds.left, bounds.bottom, bounds.right - bounds.left, H - bounds.bottom);
    ctx.clip();
    ctx.strokeStyle = 'rgba(194, 208, 227, 0.22)';
    ctx.lineWidth = 3;
    for (let x = -H; x < W + H; x += 13) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x - H, H);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.shadowColor = 'rgba(180, 210, 255, 0.8)';
    ctx.shadowBlur = 9;
    ctx.strokeStyle = 'rgba(236, 244, 255, 0.95)';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(bounds.left, bounds.top);
    ctx.lineTo(bounds.left, bounds.bottom);
    ctx.lineTo(bounds.right, bounds.bottom);
    ctx.lineTo(bounds.right, bounds.top);
    ctx.lineTo(bounds.left, bounds.top);
    ctx.stroke();
    ctx.restore();
  }

  // Görsel uyarı katmanı (telegraph): hitbox değildir.
  drawTelegraphVisuals(ctx, scene.visuals, timeSec);

  // Aktif saldırı katmanı (hitbox).
  for (const bullet of scene.hitboxes) {
    ctx.save();

    if (bullet.shape === 'rect') {
      const sprite = bullet.sprite ? sprites[bullet.sprite] : undefined;
      if (sprite && sprite.complete && sprite.naturalWidth > 0) {
        const w = bullet.w ?? 0;
        const h = bullet.h ?? 0;
        ctx.shadowColor = bullet.color;
        ctx.shadowBlur = mini ? 5 : 12;
        ctx.drawImage(sprite, bullet.x, bullet.y, w, h);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bullet.x + 0.5, bullet.y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
      } else {
        drawWall(ctx, bullet);
      }
      ctx.restore();
      continue;
    }

    const r = bullet.r ?? 6;
    ctx.shadowColor = bullet.color;
    ctx.shadowBlur = mini ? 5 : 12;

    // Hız çizgisi (streak / chevron): arkada iki katmanlı iz.
    if (
      (bullet.visual === 'streak' || bullet.visual === 'chevron') &&
      (bullet.trailDx || bullet.trailDy)
    ) {
      const tx = bullet.x + (bullet.trailDx ?? 0);
      const ty = bullet.y + (bullet.trailDy ?? 0);
      ctx.lineCap = 'round';
      ctx.strokeStyle = bullet.color;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = Math.max(5, r * 1.15);
      ctx.beginPath();
      ctx.moveTo(tx * 1.55 - bullet.x * 0.55, ty * 1.55 - bullet.y * 0.55);
      ctx.lineTo(bullet.x, bullet.y);
      ctx.stroke();
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = Math.max(3.4, r * 0.72);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(bullet.x, bullet.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = mini ? 5 : 10;
    }

    ctx.fillStyle = bullet.color;

    if (bullet.visual === 'diamond') {
      ctx.translate(bullet.x, bullet.y);
      ctx.rotate(Math.PI / 4);
      const s = r * 0.96;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-s * 0.36, -s * 0.36, s * 0.72, s * 0.72);
    } else if (bullet.visual === 'ring') {
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, r, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(14, 12, 26, 0.55)';
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, r * 0.52, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, r * 0.26, 0, TAU);
      ctx.fill();
    } else if (bullet.visual === 'chevron') {
      const angle = Math.atan2(-(bullet.trailDy ?? 0), -(bullet.trailDx ?? 0));
      ctx.translate(bullet.x, bullet.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(24, 17, 6, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.35, -r * 0.5);
      ctx.lineTo(r * 0.38, 0);
      ctx.lineTo(-r * 0.35, r * 0.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, -1.1, 1.1);
      ctx.stroke();
    } else {
      // orb, ring ve streak başları: dış hale + gövde + parlak çekirdek
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, r * 1.55, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, r, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(bullet.x - r * 0.24, bullet.y - r * 0.24, r * 0.36, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  if (scene.phaseLabel) {
    ctx.save();
    ctx.font = '700 10px "Courier New", monospace';
    ctx.textAlign = 'right';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = 'rgba(245, 241, 231, 0.72)';
    ctx.fillText(scene.phaseLabel, W - 12, 19);
    ctx.restore();
  }
}

interface CombatArenaProps {
  attackerType: PieceType;
  seed: number;
  durationMs: number;
  startAt: number;
  /** serverNow - Date.now() farkı; sunucu zamanına hizalanmak için kullanılır. */
  serverOffsetMs: number;
  isDefender: boolean;
  /** Savunmacıda başlangıç konumu, saldırganda canlı yayınlanan konum. */
  liveHeart: { x: number; y: number };
  onHeartMove?: (x: number, y: number) => void;
  onHit?: () => void;
  mini?: boolean;
  className?: string;
}

/**
 * 360×240 dikdörtgen alanda çalışan kaçınma kutusu. Canvas mermileri, DOM ise
 * kırmızı kalbi ve dokunulmazlık Yanıp sönmesini çizer. Tüm desenler sunucudan
 * gelen tohum (seed) ve saldıran taş türüyle deterministik üretilir.
 */
export default function CombatArena({
  attackerType,
  seed,
  durationMs,
  startAt,
  serverOffsetMs,
  isDefender,
  liveHeart,
  onHeartMove,
  onHit,
  mini = false,
  className = '',
}: CombatArenaProps) {
  const heartUrl = useAsset('ui.heart_full');
  const arenaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heartRef = useRef<HTMLSpanElement>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const spritesRef = useRef<Record<string, HTMLImageElement>>({});
  const rookSpriteUrl = useAsset('piece.w_rook');
  const dragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
    targetX: number;
    targetY: number;
  } | null>(null);
  const posRef = useRef({
    x: clamp(liveHeart.x, HEART_PAD, W - HEART_PAD),
    y: clamp(liveHeart.y, HEART_PAD, H - HEART_PAD),
  });
  const invulnUntilRef = useRef(0);
  const blinkTimerRef = useRef<number | null>(null);
  const lastHeartEmitRef = useRef(0);
  const dprRef = useRef(1);

  const onHitRef = useRef(onHit);
  onHitRef.current = onHit;
  const onHeartMoveRef = useRef(onHeartMove);
  onHeartMoveRef.current = onHeartMove;

  const [invuln, setInvuln] = useState(false);
  const [hitTick, setHitTick] = useState(0);
  const [dragging, setDragging] = useState(false);

  // Canvas bitmap'ini cihaz piksel oranına göre ayarla.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    dprRef.current = dpr;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }, []);

  // Kale hitbox'ı için taş görselini yükle.
  useEffect(() => {
    if (!rookSpriteUrl) return;
    const image = new Image();
    image.src = rookSpriteUrl;
    spritesRef.current['piece.w_rook'] = image;
  }, [rookSpriteUrl]);

  // Savunmacı: WASD / ok tuşları
  useEffect(() => {
    if (!isDefender) return undefined;
    const keys = keysRef.current;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!MOVEMENT_KEYS.has(event.code)) return;
      if (event.code.startsWith('Arrow')) event.preventDefault();
      keys.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      keys.delete(event.code);
    };
    const onBlur = () => keys.clear();

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      keys.clear();
      dragRef.current = null;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [isDefender]);

  /* ------------------------------------------------------------------ */
  /* Dokunmatik kontroller (yalnızca savunmacı)                          */
  /* ------------------------------------------------------------------ */

  const toLogical = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = arenaRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  };

  // Parmakla kalbi sürükleme: kutu içinde herhangi bir noktaya bas, kalp takip eder.
  const handleArenaPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDefender) return;
    // İkinci bir parmak mevcut sürüklemeyi bozmasın.
    if (dragRef.current && dragRef.current.pointerId !== event.pointerId) return;
    const point = toLogical(event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture desteklenmiyorsa normal olay akışıyla devam et.
    }
    const pos = posRef.current;
    const nearHeart = Math.hypot(point.x - pos.x, point.y - pos.y) <= 34;
    const offsetX = nearHeart ? pos.x - point.x : 0;
    const offsetY = nearHeart ? pos.y - point.y : 0;
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX,
      offsetY,
      targetX: point.x + offsetX,
      targetY: point.y + offsetY,
    };
    setDragging(true);
  };

  const handleArenaPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = toLogical(event.clientX, event.clientY);
    if (!point) return;
    drag.targetX = point.x + drag.offsetX;
    drag.targetY = point.y + drag.offsetY;
  };

  const handleArenaPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };

  // Mobilde parmak arena dışına çıksa bile sürükleme takibi sürsün.
  useEffect(() => {
    if (!isDefender || !dragging) return;
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const point = toLogical(event.clientX, event.clientY);
      if (!point) return;
      drag.targetX = point.x + drag.offsetX;
      drag.targetY = point.y + drag.offsetY;
      if (event.cancelable) event.preventDefault();
    };
    const onEnd = (event: PointerEvent) => {
      if (dragRef.current?.pointerId !== event.pointerId) return;
      dragRef.current = null;
      setDragging(false);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [isDefender, dragging]);

  useEffect(
    () => () => {
      if (blinkTimerRef.current) window.clearTimeout(blinkTimerRef.current);
      dragRef.current = null;
    },
    [],
  );

  // Saldırgan: sunucudan gelen canlı kalp konumunu takip et.
  useEffect(() => {
    if (isDefender) return;
    const next = {
      x: clamp(liveHeart.x, HEART_PAD, W - HEART_PAD),
      y: clamp(liveHeart.y, HEART_PAD, H - HEART_PAD),
    };
    posRef.current = next;
    const heart = heartRef.current;
    if (heart) {
      heart.style.left = `${(next.x / W) * 100}%`;
      heart.style.top = `${(next.y / H) * 100}%`;
    }
  }, [isDefender, liveHeart.x, liveHeart.y]);

  useEffect(() => {
    let raf = 0;
    let lastFrame = performance.now();

    const frame = (nowPerf: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.035, Math.max(0.001, (nowPerf - lastFrame) / 1000));
      lastFrame = nowPerf;

      const serverNow = Date.now() + serverOffsetMs;
      const elapsedRaw = serverNow - startAt;
      const live = elapsedRaw >= 0 && elapsedRaw < durationMs;
      const elapsed = clamp(elapsedRaw, 0, durationMs);
      const scene = buildScene(attackerType, seed, elapsed, durationMs, posRef.current);

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) drawScene(ctx, scene, dprRef.current, mini, elapsed / 1000, spritesRef.current);
      }

      const pos = posRef.current;

      if (isDefender && live) {
        const bounds = scene.bounds;
        const minX = bounds.left + HEART_PAD;
        const maxX = bounds.right - HEART_PAD;
        const minY = bounds.top + HEART_PAD;
        const maxY = bounds.bottom - HEART_PAD;
        const drag = dragRef.current;

        if (drag) {
          // Parmakla sürükleme: kalp parmağı yumuşakça takip eder.
          const desiredX = clamp(drag.targetX, minX, maxX);
          const desiredY = clamp(drag.targetY, minY, maxY);
          const follow = 1 - Math.exp(-dt * 28);
          pos.x += (desiredX - pos.x) * follow;
          pos.y += (desiredY - pos.y) * follow;
        } else {
          // Masaüstünde klavye (WASD/ok); telefonda parmakla sürükleme kullanılır.
          const keys = keysRef.current;
          let dx = 0;
          let dy = 0;
          if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
          if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
          if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
          if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;

          if (dx !== 0 || dy !== 0) {
            const length = Math.hypot(dx, dy) || 1;
            pos.x += (dx / length) * HEART_SPEED * dt;
            pos.y += (dy / length) * HEART_SPEED * dt;
          }
        }

        pos.x = clamp(pos.x, minX, maxX);
        pos.y = clamp(pos.y, minY, maxY);

        // Çarpışma: i-frames süresi dolmuşsa yeni vuruş kaydet.
        if (nowPerf >= invulnUntilRef.current && sceneHitsCircle(scene, pos.x, pos.y, HEART_HITBOX)) {
          invulnUntilRef.current = nowPerf + IFRAME_MS;
          setHitTick((tick) => tick + 1);
          setInvuln(true);
          if (blinkTimerRef.current) window.clearTimeout(blinkTimerRef.current);
          blinkTimerRef.current = window.setTimeout(() => setInvuln(false), IFRAME_MS);
          onHitRef.current?.();
        }

        if (nowPerf - lastHeartEmitRef.current >= 50) {
          lastHeartEmitRef.current = nowPerf;
          onHeartMoveRef.current?.(pos.x, pos.y);
        }
      }

      const heart = heartRef.current;
      if (heart) {
        heart.style.left = `${(pos.x / W) * 100}%`;
        heart.style.top = `${(pos.y / H) * 100}%`;
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [attackerType, seed, durationMs, startAt, serverOffsetMs, isDefender, mini]);

  return (
    <>
    <div
      ref={arenaRef}
      className={`relative w-full select-none overflow-hidden bg-[#050608] ${className} ${
        isDefender ? `touch-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}` : ''
      }`}
      style={{ aspectRatio: `${W} / ${H}`, touchAction: 'none', overscrollBehavior: 'contain', userSelect: 'none', WebkitUserSelect: 'none' }}
      aria-hidden="true"
      onPointerDown={isDefender ? handleArenaPointerDown : undefined}
      onPointerMove={isDefender ? handleArenaPointerMove : undefined}
      onPointerUp={isDefender ? handleArenaPointerEnd : undefined}
      onPointerCancel={isDefender ? handleArenaPointerEnd : undefined}
      onLostPointerCapture={isDefender ? handleArenaPointerEnd : undefined}
      onContextMenu={isDefender ? (event) => event.preventDefault() : undefined}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full pointer-events-none" />

      {/* Kırmızı Kalp / Ruh: PNG asseti, ayrı üst katman */}
      <span
        ref={heartRef}
        className={`pointer-events-none absolute z-10 aspect-square -translate-x-1/2 -translate-y-1/2 bg-contain bg-center bg-no-repeat ${
          isDefender ? '' : 'transition-[left,top] duration-75 ease-linear'
        } ${invuln ? 'heart-invuln' : ''}`}
        style={{
          width: `${(HEART_DRAW_SIZE / W) * 100}%`,
          left: `${(posRef.current.x / W) * 100}%`,
          top: `${(posRef.current.y / H) * 100}%`,
          backgroundImage: heartUrl ? `url("${heartUrl}")` : 'none',
          backgroundColor: heartUrl ? undefined : '#ff344b',
          borderRadius: heartUrl ? undefined : '9999px',
          filter: invuln ? undefined : 'drop-shadow(0 0 6px rgba(255, 50, 70, 0.72))',
        }}
      />

      {hitTick > 0 && (
        <>
          <span
            key={`ring-${hitTick}`}
            className="hit-ring pointer-events-none absolute left-1/2 top-1/2 z-[9] aspect-square w-[18%] rounded-full border-2 border-heart-400"
          />
          <span
            key={`flash-${hitTick}`}
            className="hit-flash pointer-events-none absolute inset-0 z-20 bg-heart-500"
          />
        </>
      )}

      {invuln && (
        <span className="pointer-events-none absolute bottom-1.5 left-1/2 z-20 -translate-x-1/2 rounded bg-coal-950/80 px-1.5 py-0.5 font-pixel text-[8px] tracking-[0.12em] text-heart-300">
          I-FRAMES
        </span>
      )}
    </div>

    </>
  );
}
