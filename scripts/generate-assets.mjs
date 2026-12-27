/**
 * Yer tutucu PNG assetlerini üretir (256×256, şeffaf arka plan).
 * Daha sonra aynı dosyaları kendi PNG'lerinizle değiştirebilir veya
 * public/assets/manifest.json içindeki yolları güncelleyebilirsiniz.
 *
 * Çalıştırma: npm run gen:assets
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const assetsDir = path.join(root, 'public', 'assets');

const SIZE = 256;

function svgShell(content, defs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 256 256">
  <defs>${defs}</defs>
  ${content}
</svg>`;
}

async function writeSvgPng(svg, relativePath) {
  const target = path.join(assetsDir, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await sharp(Buffer.from(svg)).resize(SIZE, SIZE).png().toFile(target);
}

/* ------------------------------------------------------------------ */
/* Satranç taşları                                                     */
/* ------------------------------------------------------------------ */

function pieceSvg(type, isWhite) {
  const fillTop = isWhite ? '#fffdf6' : '#454c57';
  const fillBottom = isWhite ? '#d6cebc' : '#181b20';
  const stroke = isWhite ? '#14171b' : '#f1ede2';
  const detail = isWhite ? '#948a78' : '#aeb5c0';
  const eye = isWhite ? '#14171b' : '#f1ede2';
  const base = `
    <rect x="58" y="198" width="140" height="34" rx="14"/>
    <path d="M74 215 H182" fill="none" stroke="${detail}" stroke-width="4" stroke-linecap="round" opacity="0.6"/>
  `;

  let body = '';
  switch (type) {
    case 'pawn':
      body = `
        <circle cx="128" cy="76" r="30"/>
        <rect x="100" y="103" width="56" height="20" rx="10"/>
        <path d="M104 124 C102 152 90 174 80 194 L176 194 C166 174 154 152 152 124 Z"/>
        <path d="M106 144 C120 150 136 150 150 144" fill="none" stroke="${detail}" stroke-width="4" stroke-linecap="round" opacity="0.55"/>
      `;
      break;
    case 'rook':
      body = `
        <path d="M72 46 H98 V68 H112 V46 H144 V68 H158 V46 H184 V88 L176 178 H80 L72 88 Z"/>
        <path d="M90 104 H166 M88 148 H168" fill="none" stroke="${detail}" stroke-width="4.5" stroke-linecap="round" opacity="0.6"/>
      `;
      break;
    case 'knight':
      body = `
        <path d="M84 198 C86 170 94 150 86 128 C80 116 62 112 54 98 C48 86 54 75 66 73 C78 71 88 64 94 50 L101 22 L115 44 C137 44 157 58 169 80 C181 102 183 128 175 150 L160 198 Z"/>
        <path d="M56 100 C66 104 74 102 81 95" fill="none" stroke="${detail}" stroke-width="4" stroke-linecap="round" opacity="0.7"/>
        <ellipse cx="64" cy="88" rx="4.5" ry="3.2" fill="${detail}" stroke="none" opacity="0.8"/>
        <circle cx="90" cy="72" r="5.5" fill="${eye}" stroke="none"/>
        <path d="M126 56 C148 74 160 104 158 142" fill="none" stroke="${detail}" stroke-width="4.5" stroke-linecap="round" opacity="0.65"/>
        <path d="M138 62 C150 72 158 86 162 102 M150 92 C156 102 158 114 159 126" fill="none" stroke="${detail}" stroke-width="3.5" stroke-linecap="round" opacity="0.5"/>
        <path d="M100 128 C110 134 122 136 134 134" fill="none" stroke="${detail}" stroke-width="4" stroke-linecap="round" opacity="0.5"/>
      `;
      break;
    case 'bishop':
      body = `
        <circle cx="128" cy="38" r="12"/>
        <path d="M128 54 C99 78 96 114 113 140 H143 C160 114 157 78 128 54 Z"/>
        <rect x="98" y="136" width="60" height="20" rx="10"/>
        <path d="M108 156 C106 172 94 184 84 194 H172 C162 184 150 172 148 156 Z"/>
        <path d="M124 84 L144 112" fill="none" stroke="${detail}" stroke-width="6" stroke-linecap="round" opacity="0.7"/>
      `;
      break;
    case 'queen':
      body = `
        <circle cx="56" cy="68" r="11"/>
        <circle cx="92" cy="44" r="10"/>
        <circle cx="128" cy="30" r="11"/>
        <circle cx="164" cy="44" r="10"/>
        <circle cx="200" cy="68" r="11"/>
        <path d="M74 158 L56 82 L84 118 L92 56 L110 112 L128 42 L146 112 L164 56 L172 118 L200 82 L182 158 Z"/>
        <rect x="74" y="152" width="108" height="25" rx="9"/>
        <path d="M88 156 C94 172 86 185 76 196 H180 C170 185 162 172 168 156 Z"/>
        <circle cx="100" cy="165" r="4.5" fill="${detail}" stroke="none"/>
        <circle cx="128" cy="165" r="4.5" fill="${detail}" stroke="none"/>
        <circle cx="156" cy="165" r="4.5" fill="${detail}" stroke="none"/>
      `;
      break;
    case 'king':
      body = `
        <rect x="121" y="16" width="14" height="106" rx="4"/>
        <rect x="104" y="32" width="48" height="14" rx="4"/>
        <path d="M74 164 L66 104 C80 122 94 118 104 94 L128 120 L152 94 C162 118 176 122 190 104 L182 164 Z"/>
        <rect x="74" y="154" width="108" height="25" rx="9"/>
        <path d="M88 156 C94 172 86 185 76 196 H180 C170 185 162 172 168 156 Z"/>
        <circle cx="100" cy="166" r="4.5" fill="${detail}" stroke="none"/>
        <circle cx="128" cy="166" r="4.5" fill="${detail}" stroke="none"/>
        <circle cx="156" cy="166" r="4.5" fill="${detail}" stroke="none"/>
      `;
      break;
    default:
      throw new Error(`Bilinmeyen taş: ${type}`);
  }

  const defs = `
    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${fillTop}"/>
      <stop offset="1" stop-color="${fillBottom}"/>
    </linearGradient>
    <filter id="shadow" x="-25%" y="-25%" width="150%" height="165%">
      <feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#000000" flood-opacity="0.42"/>
    </filter>
  `;
  const content = `
    <g filter="url(#shadow)" fill="url(#fill)" stroke="${stroke}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
      ${body}
      ${base}
    </g>
  `;
  return svgShell(content, defs);
}

/* ------------------------------------------------------------------ */
/* UI: pixel kalpler ve rozet ikonları                                 */
/* ------------------------------------------------------------------ */

const HEART_ROWS = [
  '..###...###..',
  '.#####.#####.',
  '#############',
  '#############',
  '#############',
  '.###########.',
  '..#########..',
  '...#######...',
  '....#####....',
  '.....###.....',
  '......#......',
];

function pixelHeart(scale, x0, y0, color, opacity = 1) {
  let out = '';
  HEART_ROWS.forEach((row, y) => {
    [...row].forEach((cell, x) => {
      if (cell !== '#') return;
      out += `<rect x="${(x0 + x * scale).toFixed(2)}" y="${(y0 + y * scale).toFixed(2)}" width="${(scale + 0.6).toFixed(2)}" height="${(scale + 0.6).toFixed(2)}" fill="${color}" opacity="${opacity}"/>`;
    });
  });
  return out;
}

function heartFullSvg() {
  const content = `
    ${pixelHeart(16, 24, 40, '#8c1326')}
    ${pixelHeart(14, 37, 53, '#ff334b')}
    <rect x="77" y="81" width="14" height="14" fill="#ff8b97"/>
    <rect x="91" y="81" width="14" height="14" fill="#ff8b97"/>
    <rect x="77" y="95" width="14" height="14" fill="#ff6d7d"/>
  `;
  return svgShell(content);
}

function heartEmptySvg() {
  const content = `
    ${pixelHeart(15, 30.5, 45, '#5b636e')}
    ${pixelHeart(9.5, 64.5, 74.5, '#0d0f12')}
  `;
  return svgShell(content);
}

function starPoints(cx, cy, outer, inner, count, rotation = -Math.PI / 2) {
  const points = [];
  for (let i = 0; i < count * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = rotation + (i * Math.PI) / count;
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return points.join(' ');
}

function badgeStunSvg() {
  const defs = `
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff0a8"/>
      <stop offset="0.5" stop-color="#ffd15c"/>
      <stop offset="1" stop-color="#e89a24"/>
    </linearGradient>
  `;
  const content = `
    <polygon points="${starPoints(128, 128, 112, 52, 5)}" fill="#2b1c05" stroke="#2b1c05" stroke-width="20" stroke-linejoin="round"/>
    <polygon points="${starPoints(128, 128, 112, 52, 5)}" fill="url(#gold)"/>
    <polygon points="${starPoints(128, 128, 58, 27, 5)}" fill="#fff8dc" opacity="0.9"/>
    <circle cx="128" cy="128" r="12" fill="#b86f10" opacity="0.85"/>
  `;
  return svgShell(content, defs);
}

function badgeLockSvg() {
  const defs = `
    <linearGradient id="lock" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ff6677"/>
      <stop offset="1" stop-color="#c51e34"/>
    </linearGradient>
  `;
  const content = `
    <path d="M82 122 V92 C82 56 106 34 128 34 C150 34 174 56 174 92 V122" fill="none" stroke="#f1ede2" stroke-width="26" stroke-linecap="round"/>
    <path d="M82 122 V92 C82 56 106 34 128 34 C150 34 174 56 174 92 V122" fill="none" stroke="#23272e" stroke-width="10" stroke-linecap="round"/>
    <rect x="46" y="108" width="164" height="116" rx="28" fill="url(#lock)" stroke="#f1ede2" stroke-width="11"/>
    <circle cx="128" cy="154" r="18" fill="#2a0a10"/>
    <rect x="120" y="158" width="16" height="42" rx="8" fill="#2a0a10"/>
  `;
  return svgShell(content, defs);
}

function badgeRecoilSvg() {
  const defs = `
    <linearGradient id="teal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#a2f2e5"/>
      <stop offset="1" stop-color="#2aa898"/>
    </linearGradient>
  `;
  const content = `
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M124 64 L68 128 L124 192" stroke="#0b2927" stroke-width="48"/>
      <path d="M194 64 L138 128 L194 192" stroke="#0b2927" stroke-width="48"/>
      <path d="M124 64 L68 128 L124 192" stroke="url(#teal)" stroke-width="26"/>
      <path d="M194 64 L138 128 L194 192" stroke="url(#teal)" stroke-width="26"/>
    </g>
  `;
  return svgShell(content, defs);
}

/* ------------------------------------------------------------------ */
/* Efekt: mayın patlaması                                              */
/* ------------------------------------------------------------------ */

function mineExplodeSvg() {
  const defs = `
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#ff8a2a" stop-opacity="0.55"/>
      <stop offset="0.55" stop-color="#ff5a1f" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/>
    </radialGradient>
  `;
  const sparks = [
    [44, 72, 10],
    [212, 62, 8],
    [226, 172, 7],
    [36, 178, 7],
    [186, 218, 6],
    [64, 226, 5],
    [198, 36, 5],
  ]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffb347" opacity="0.9"/>`)
    .join('');
  const content = `
    <circle cx="128" cy="128" r="122" fill="url(#glow)"/>
    <polygon points="${starPoints(128, 128, 114, 58, 14, 0.12)}" fill="#d92d1c"/>
    <polygon points="${starPoints(128, 128, 96, 46, 12, 0.35)}" fill="#ff7a1f"/>
    <polygon points="${starPoints(128, 128, 76, 34, 10, 0.05)}" fill="#ffd447"/>
    <polygon points="${starPoints(128, 128, 48, 21, 8, 0.3)}" fill="#fff7dc"/>
    <circle cx="128" cy="128" r="18" fill="#ffffff"/>
    ${sparks}
  `;
  return svgShell(content, defs);
}

/* ------------------------------------------------------------------ */
/* Üretim                                                              */
/* ------------------------------------------------------------------ */

const pieceTypes = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king'];

for (const type of pieceTypes) {
  await writeSvgPng(pieceSvg(type, true), `pieces/w_${type}.png`);
  await writeSvgPng(pieceSvg(type, false), `pieces/b_${type}.png`);
}
await writeSvgPng(heartFullSvg(), 'ui/heart_full.png');
await writeSvgPng(heartEmptySvg(), 'ui/heart_empty.png');
await writeSvgPng(badgeStunSvg(), 'ui/badge_stun.png');
await writeSvgPng(badgeLockSvg(), 'ui/badge_lock.png');
await writeSvgPng(badgeRecoilSvg(), 'ui/badge_recoil.png');
await writeSvgPng(mineExplodeSvg(), 'effects/mine_explode.png');

console.log(`[assets] 18 PNG üretildi → ${path.relative(root, assetsDir)}`);
