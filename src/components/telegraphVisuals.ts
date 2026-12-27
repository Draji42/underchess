import { ARENA_HEIGHT, ARENA_WIDTH } from '../../shared/rules';
import type { WarningCue } from '../game/patterns';

/**
 * Telegraph görsel katmanı çizimi. Yalnızca `scene.visuals` (=scene.visuals)
 * verisini kullanır; hitbox üretmez ve çarpışmaya etki etmez.
 */

const W = ARENA_WIDTH;
const H = ARENA_HEIGHT;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(245, 241, 231, ${clamp(alpha, 0, 1)})`;
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${clamp(alpha, 0, 1)})`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawChevron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  color: string,
  alpha: number,
  lineWidth = 2,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-size, -size * 0.82);
  ctx.lineTo(size * 0.36, 0);
  ctx.lineTo(-size, size * 0.82);
  ctx.stroke();
  ctx.restore();
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  alpha = 1,
): void {
  ctx.save();
  ctx.font = '700 9px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width;
  const boxW = width + 10;
  const boxH = 13;
  const bx = clamp(x - boxW / 2, 2, W - boxW - 2);
  const by = clamp(y - boxH / 2, 2, H - boxH - 2);
  ctx.fillStyle = `rgba(6, 8, 13, ${0.72 * alpha})`;
  roundRect(ctx, bx, by, boxW, boxH, 4);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.55 * alpha);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = rgba(color, 0.95 * alpha);
  ctx.fillText(text, bx + boxW / 2, by + boxH / 2 + 0.5);
  ctx.restore();
}

function cuePriority(kind: WarningCue['kind']): number {
  switch (kind) {
    case 'column':
    case 'lane':
      return 0;
    case 'tile':
      return 1;
    case 'line':
      return 2;
    case 'arrow':
      return 3;
    case 'breakpoint':
      return 4;
    default:
      return 5;
  }
}

function drawColumn(ctx: CanvasRenderingContext2D, cue: WarningCue, timeSec: number, pulse: number): void {
  const x = cue.x;
  const y = cue.y;
  const w = cue.w ?? 24;
  const h = cue.h ?? 24;
  const color = cue.color;

  ctx.save();
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, rgba(color, 0.26 + 0.1 * pulse));
  grad.addColorStop(0.55, rgba(color, 0.11 + 0.05 * pulse));
  grad.addColorStop(1, rgba(color, 0.03));
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Yukarıdan aşağı kayan tarama bandı.
  const scanY = y + ((timeSec * 150) % (h + 30)) - 15;
  const scan = ctx.createLinearGradient(0, scanY - 12, 0, scanY + 12);
  scan.addColorStop(0, rgba(color, 0));
  scan.addColorStop(0.5, rgba(color, 0.34));
  scan.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = scan;
  ctx.fillRect(x, scanY - 12, w, 24);

  // İki yan ray: akan kesik çizgi.
  ctx.strokeStyle = rgba(color, 0.4 + 0.35 * pulse);
  ctx.lineWidth = 1.4;
  ctx.setLineDash([6, 5]);
  ctx.lineDashOffset = -timeSec * 38;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, y + 4);
  ctx.lineTo(x + 0.5, y + h);
  ctx.moveTo(x + w - 0.5, y + 4);
  ctx.lineTo(x + w - 0.5, y + h);
  ctx.stroke();
  ctx.setLineDash([]);

  // Giriş ağzı parlak çizgi + aşağı bakan şevronlar.
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fillStyle = rgba(color, 0.8);
  ctx.fillRect(x + 2, y, w - 4, 2);
  ctx.shadowBlur = 0;
  for (let i = 0; i < 3; i += 1) {
    drawChevron(ctx, x + w / 2, y + 10 + i * 9, Math.PI / 2, 5, color, 0.3 + 0.35 * pulse * (1 - i * 0.2), 1.8);
  }
  ctx.restore();

  if (cue.label) {
    const tagY = clamp(y + 40, 10, H - 10);
    drawLabel(ctx, cue.label, x + w / 2, tagY, color);
  }
}

function drawLane(ctx: CanvasRenderingContext2D, cue: WarningCue, timeSec: number, pulse: number): void {
  const x = cue.x;
  const y = cue.y;
  const w = cue.w ?? 24;
  const h = cue.h ?? 24;
  const color = cue.color;
  const horizontal = w >= h;

  ctx.save();
  const grad = horizontal
    ? ctx.createLinearGradient(x, 0, x + w, 0)
    : ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, rgba(color, 0.24 + 0.1 * pulse));
  grad.addColorStop(1, rgba(color, 0.08 + 0.04 * pulse));
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Çapraz tehlike çizgileri (kırpılmış).
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = rgba(color, 0.16);
  ctx.lineWidth = 2;
  for (let d = -Math.max(w, h); d < Math.max(w, h) * 2; d += 11) {
    ctx.beginPath();
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d + h, y + h);
    ctx.stroke();
  }
  // Uzun eksende akan parlama.
  const span = horizontal ? w : h;
  const pos = ((timeSec * 130) % (span + 40)) - 20;
  const sheen = horizontal
    ? ctx.createLinearGradient(x + pos - 16, 0, x + pos + 16, 0)
    : ctx.createLinearGradient(0, y + pos - 16, 0, y + pos + 16);
  sheen.addColorStop(0, rgba(color, 0));
  sheen.addColorStop(0.5, rgba(color, 0.32));
  sheen.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  // Parlayan çerçeve.
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.strokeStyle = rgba(color, 0.55 + 0.35 * pulse);
  ctx.lineWidth = 1.6;
  roundRect(ctx, x + 0.8, y + 0.8, Math.max(0, w - 1.6), Math.max(0, h - 1.6), 2);
  ctx.stroke();
  ctx.restore();

  if (cue.label) {
    const lx = clamp(x + w / 2, 26, W - 26);
    const ly = clamp(y + (horizontal ? 9 : 11), 9, H - 9);
    drawLabel(ctx, cue.label, lx, ly, color);
  }
}

function drawTile(ctx: CanvasRenderingContext2D, cue: WarningCue, timeSec: number, pulse: number): void {
  const x = cue.x;
  const y = cue.y;
  const w = cue.w ?? 24;
  const h = cue.h ?? 24;
  const color = cue.color;
  const progress = clamp(cue.progress ?? 0.5, 0, 1);

  ctx.save();
  ctx.fillStyle = rgba(color, 0.07 + 0.14 * progress + 0.05 * pulse);
  ctx.fillRect(x, y, w, h);

  // İç ince çerçeve.
  ctx.strokeStyle = rgba(color, 0.28 + 0.25 * pulse);
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  ctx.strokeRect(x + 3.5, y + 3.5, Math.max(0, w - 7), Math.max(0, h - 7));
  ctx.setLineDash([]);

  // Köşe braketleri.
  const arm = Math.min(8, Math.max(4, Math.min(w, h) * 0.32));
  ctx.strokeStyle = rgba(color, 0.7 + 0.3 * pulse);
  ctx.lineWidth = 2;
  ctx.shadowColor = color;
  ctx.shadowBlur = 6;
  const corners: Array<[number, number, number, number]> = [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * arm, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * arm);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // Merkezde nabız atan nişangâh.
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.strokeStyle = rgba(color, 0.45 + 0.4 * pulse);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 2.2 + pulse * 1.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = rgba(color, 0.55 + 0.35 * pulse);
  ctx.beginPath();
  ctx.arc(cx, cy, 1.4, 0, Math.PI * 2);
  ctx.fill();

  // Küçük iç tarama hareketi (zamanla dönen hafif ışık).
  const glint = 0.5 + 0.5 * Math.sin(timeSec * 4 + cue.x * 0.08);
  ctx.fillStyle = rgba(color, 0.08 + 0.1 * glint);
  ctx.fillRect(x + 2, y + 2, Math.max(0, w - 4), 2);
  ctx.restore();

  if (cue.label) {
    const ly = y > 22 ? y - 9 : y + h + 9;
    drawLabel(ctx, cue.label, x + w / 2, clamp(ly, 9, H - 9), color);
  }
}

function drawLine(ctx: CanvasRenderingContext2D, cue: WarningCue, timeSec: number, pulse: number): void {
  const color = cue.color;
  const x2 = cue.x2 ?? cue.x;
  const y2 = cue.y2 ?? cue.y;
  const dx = x2 - cue.x;
  const dy = y2 - cue.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.lineCap = 'round';
  // Geniş dış hale.
  ctx.strokeStyle = rgba(color, 0.14 + 0.08 * pulse);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cue.x, cue.y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  // Akan kesikli ana çizgi.
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.strokeStyle = rgba(color, 0.55 + 0.35 * pulse);
  ctx.lineWidth = 1.8;
  ctx.setLineDash([8, 6]);
  ctx.lineDashOffset = -timeSec * 46;
  ctx.beginPath();
  ctx.moveTo(cue.x, cue.y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.shadowBlur = 0;

  // Varış noktasında yön şevronu.
  drawChevron(ctx, x2, y2, angle, 6, color, 0.6 + 0.35 * pulse, 2);
  drawChevron(ctx, x2 - Math.cos(angle) * 7, y2 - Math.sin(angle) * 7, angle, 4.5, color, 0.3, 1.4);
  ctx.restore();

  if (cue.label) {
    drawLabel(ctx, cue.label, (cue.x + x2) / 2, (cue.y + y2) / 2, color);
  }
}

function drawArrow(ctx: CanvasRenderingContext2D, cue: WarningCue, timeSec: number, pulse: number): void {
  const color = cue.color;
  const x2 = cue.x2 ?? cue.x;
  const y2 = cue.y2 ?? cue.y;
  const dx = x2 - cue.x;
  const dy = y2 - cue.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 9;
  ctx.strokeStyle = rgba(color, 0.65 + 0.3 * pulse);
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.setLineDash([6, 4]);
  ctx.lineDashOffset = -timeSec * 40;
  ctx.beginPath();
  ctx.moveTo(cue.x, cue.y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // İki katlı ok başı.
  const nx = x2 - Math.cos(angle) * 6;
  const ny = y2 - Math.sin(angle) * 6;
  ctx.save();
  ctx.translate(nx, ny);
  ctx.rotate(angle);
  ctx.fillStyle = rgba(color, 0.8 + 0.2 * pulse);
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(-5, -7);
  ctx.lineTo(-1.5, 0);
  ctx.lineTo(-5, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  drawChevron(ctx, cue.x + dx * 0.45, cue.y + dy * 0.45, angle, 5, color, 0.4 + 0.25 * pulse, 1.6);

  if (cue.label) {
    drawLabel(ctx, cue.label, (cue.x + x2) / 2, (cue.y + y2) / 2 - 10, color);
  }
}

function drawBreakpoint(ctx: CanvasRenderingContext2D, cue: WarningCue, timeSec: number, pulse: number): void {
  const color = cue.color;
  ctx.save();
  ctx.translate(cue.x, cue.y);

  // Nabız atan dış halka.
  ctx.strokeStyle = rgba(color, 0.35 + 0.4 * pulse);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, 10 + pulse * 3, 0, Math.PI * 2);
  ctx.stroke();

  // Dönen elmas nişangâh.
  ctx.save();
  ctx.rotate(timeSec * 1.3);
  ctx.shadowColor = color;
  ctx.shadowBlur = 9;
  ctx.strokeStyle = rgba(color, 0.85);
  ctx.lineWidth = 2;
  ctx.strokeRect(-6, -6, 12, 12);
  ctx.restore();

  // Artı işareti.
  ctx.strokeStyle = rgba(color, 0.75);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-11, 0);
  ctx.lineTo(-3, 0);
  ctx.moveTo(3, 0);
  ctx.lineTo(11, 0);
  ctx.moveTo(0, -11);
  ctx.lineTo(0, -3);
  ctx.moveTo(0, 3);
  ctx.lineTo(0, 11);
  ctx.stroke();

  ctx.fillStyle = rgba(color, 0.6 + 0.3 * pulse);
  ctx.beginPath();
  ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (cue.label) {
    drawLabel(ctx, cue.label, cue.x, cue.y + 20, color);
  }
}

function drawExclaim(ctx: CanvasRenderingContext2D, cue: WarningCue, timeSec: number, pulse: number): void {
  const color = cue.color;
  const x = cue.x;
  const y = cue.y;

  ctx.save();
  // Genişleyen uyarı halkaları.
  for (let i = 0; i < 2; i += 1) {
    const ringAge = (timeSec * 1.8 + i * 0.5) % 1;
    ctx.strokeStyle = rgba(color, 0.45 * (1 - ringAge));
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, 13 + ringAge * 12, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Rozet gövdesi.
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  const body = ctx.createRadialGradient(x, y - 4, 2, x, y, 14);
  body.addColorStop(0, rgba('#ffffff', 0.28));
  body.addColorStop(0.5, rgba(color, 0.35 + 0.15 * pulse));
  body.addColorStop(1, `rgba(10, 8, 4, ${0.85})`);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, 12.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.9);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // "!" simgesi.
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 17px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 6;
  ctx.fillText('!', x, y + 1);
  ctx.restore();

  // Arenaya bakan giriş yönü şevronları.
  let inward = Math.PI / 2;
  let ox = 0;
  let oy = 22;
  if (y > H - 42) {
    inward = -Math.PI / 2;
    oy = -22;
  } else if (x < 42) {
    inward = 0;
    ox = 22;
    oy = 0;
  } else if (x > W - 42) {
    inward = Math.PI;
    ox = -22;
    oy = 0;
  }
  for (let i = 0; i < 2; i += 1) {
    const step = i * 8;
    drawChevron(
      ctx,
      x + ox + Math.cos(inward) * step,
      y + oy + Math.sin(inward) * step,
      inward,
      5.5,
      color,
      0.45 + 0.3 * pulse - i * 0.12,
      2,
    );
  }

  if (cue.label) {
    drawLabel(ctx, cue.label, x, clamp(y + 30, 10, H - 10), color, 0.95);
  }
}

export function drawTelegraphVisuals(
  ctx: CanvasRenderingContext2D,
  visuals: WarningCue[],
  timeSec: number,
): void {
  if (visuals.length === 0) return;
  const ordered = [...visuals].sort((a, b) => cuePriority(a.kind) - cuePriority(b.kind));

  for (const cue of ordered) {
    const phase = (cue.x * 0.07 + cue.y * 0.11) % (Math.PI * 2);
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2 + phase);

    switch (cue.kind) {
      case 'column':
        drawColumn(ctx, cue, timeSec, pulse);
        break;
      case 'lane':
        drawLane(ctx, cue, timeSec, pulse);
        break;
      case 'tile':
        drawTile(ctx, cue, timeSec, pulse);
        break;
      case 'line':
        drawLine(ctx, cue, timeSec, pulse);
        break;
      case 'arrow':
        drawArrow(ctx, cue, timeSec, pulse);
        break;
      case 'breakpoint':
        drawBreakpoint(ctx, cue, timeSec, pulse);
        break;
      case 'exclaim':
        drawExclaim(ctx, cue, timeSec, pulse);
        break;
    }
  }
}
