import type { AttackLock, Color, Piece } from '../../shared/types';
import {
  COLOR_NAMES_TR,
  PIECE_HP,
  PIECE_NAMES_TR,
  activeLocksForPiece,
  isRecoiling,
  isStunned,
  squareName,
} from '../../shared/rules';
import { AssetImage, pieceAssetKey } from '../lib/assets';

interface SidePanelProps {
  side: 'opponent' | 'self';
  color: Color;
  selectedPiece: Piece | null;
  king: Piece | undefined;
  ply: number;
  locks: AttackLock[];
}

interface StatusBadge {
  key: string;
  label: string;
  detail: string;
  asset: string;
  fallback: string;
  tone: string;
}

function buildBadges(piece: Piece | null, ply: number, locks: AttackLock[]): StatusBadge[] {
  if (!piece) return [];
  const badges: StatusBadge[] = [];

  if (isStunned(piece, ply)) {
    badges.push({
      key: 'stun',
      label: 'Stun',
      detail: '1 tur boyunca oynayamaz',
      asset: 'ui.badge_stun',
      fallback: '!',
      tone: 'border-gold-500/40 bg-gold-500/10',
    });
  }

  if (isRecoiling(piece, ply)) {
    badges.push({
      key: 'recoil',
      label: 'Geri Sekme',
      detail: 'Saldırıdan sekti, yerine döndü',
      asset: 'ui.badge_recoil',
      fallback: '«',
      tone: 'border-aqua-400/35 bg-aqua-400/10',
    });
  }

  if (activeLocksForPiece(locks, piece.id, ply).length > 0) {
    badges.push({
      key: 'lock',
      label: 'Aynı Hedefe Saldırı Kilidi',
      detail: 'Sonraki turunda bu hedefe saldıramaz',
      asset: 'ui.badge_lock',
      fallback: 'L',
      tone: 'border-heart-500/35 bg-heart-500/10',
    });
  }

  return badges;
}

export default function SidePanel({
  side,
  color,
  selectedPiece,
  king,
  ply,
  locks,
}: SidePanelProps) {
  const isSelf = side === 'self';
  const label = isSelf ? 'SEN' : 'RAKİP';
  const colorName = COLOR_NAMES_TR[color];
  const kingHp = king?.hp ?? 0;
  const kingMax = PIECE_HP.king;
  const badges = buildBadges(selectedPiece, ply, locks);

  return (
    <aside
      aria-label={`${label} paneli`}
      className={`panel-surface flex h-full flex-col rounded-2xl border p-4 sm:p-5 ${
        isSelf ? 'border-bone-50/20' : 'border-coal-700'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-pixel text-[10px] font-bold tracking-[0.24em] text-bone-100">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isSelf ? 'bg-aqua-400' : 'bg-heart-400'
            }`}
            aria-hidden="true"
          />
          {label}
        </span>
        <span className="font-pixel text-[10px] tracking-[0.16em] text-fog-500">
          {colorName.toUpperCase()}
        </span>
      </div>

      {/* Maçın ana sayacı: Şah canı */}
      <div className="mt-4 rounded-xl border border-coal-700/85 bg-coal-950/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-pixel text-[10px] tracking-[0.2em] text-fog-500">ŞAH CANI</span>
          <span className="font-pixel text-xs font-bold text-bone-100">
            {kingHp}
            <span className="font-normal text-fog-500">/{kingMax}</span>
          </span>
        </div>
        <div
          className="mt-2.5 flex items-center gap-1"
          role="img"
          aria-label={`${colorName} Şah canı ${kingHp} / ${kingMax}`}
        >
          {Array.from({ length: kingMax }).map((_, index) => (
            <AssetImage
              key={index}
              asset={index < kingHp ? 'ui.heart_full' : 'ui.heart_empty'}
              alt=""
              fallbackLabel="♥"
              className="h-6 w-6 object-contain sm:h-7 sm:w-7"
            />
          ))}
        </div>
        {!king && <p className="mt-2 text-xs font-medium text-heart-400">Şah düştü.</p>}
      </div>

      {/* Seçili tek taş kartı */}
      <div className="mt-3 flex flex-1 flex-col rounded-xl border border-coal-700/85 bg-coal-850/70 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-pixel text-[10px] tracking-[0.2em] text-fog-500">SEÇİLİ TAŞ</span>
          {selectedPiece && (
            <span className="font-pixel text-[10px] text-gold-400/90">
              {squareName(selectedPiece)}
            </span>
          )}
        </div>

        {selectedPiece ? (
          <>
            <div className="mt-3 flex items-center gap-3.5">
              <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-coal-600 bg-[#20252c] sm:h-20 sm:w-20">
                <span className="checker-accent absolute inset-0 opacity-[0.07]" aria-hidden="true" />
                <AssetImage
                  asset={pieceAssetKey(selectedPiece.color, selectedPiece.type)}
                  alt={`${colorName} ${PIECE_NAMES_TR[selectedPiece.type]}`}
                  fallbackLabel={PIECE_NAMES_TR[selectedPiece.type].slice(0, 1)}
                  className="piece-img relative h-[86%] w-[86%] object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="truncate font-display text-2xl leading-tight text-bone-50">
                  {PIECE_NAMES_TR[selectedPiece.type]}
                </p>
                <p className="mt-0.5 text-xs text-fog-400">
                  {colorName} · {selectedPiece.hp}/{selectedPiece.maxHp} can
                </p>
                <div
                  className="mt-2 flex flex-wrap items-center gap-1"
                  role="img"
                  aria-label={`Seçili taş canı ${selectedPiece.hp}/${selectedPiece.maxHp}`}
                >
                  {Array.from({ length: selectedPiece.maxHp }).map((_, index) => (
                    <AssetImage
                      key={index}
                      asset={index < selectedPiece.hp ? 'ui.heart_full' : 'ui.heart_empty'}
                      alt=""
                      fallbackLabel="♥"
                      className="h-4 w-4 object-contain"
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Aktif durum rozetleri: ayrı katman, PNG ikon + metin */}
            <div className="mt-4 flex flex-col gap-2">
              {badges.length > 0 ? (
                badges.map((badge) => (
                  <div
                    key={badge.key}
                    className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 ${badge.tone}`}
                  >
                    <AssetImage
                      asset={badge.asset}
                      alt=""
                      fallbackLabel={badge.fallback}
                      className="h-5 w-5 shrink-0 object-contain"
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold leading-tight text-bone-50">
                        {badge.label}
                      </p>
                      <p className="mt-0.5 text-[10px] leading-snug text-fog-400">{badge.detail}</p>
                    </div>
                  </div>
                ))
              ) : (
                <p className="rounded-lg border border-dashed border-coal-600/80 px-2.5 py-2 text-[11px] text-fog-500">
                  Aktif durum yok · hazır
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="mt-4 rounded-lg border border-dashed border-coal-600/80 px-3 py-4 text-xs leading-relaxed text-fog-500">
            Bu tarafta taş kalmadı.
          </p>
        )}
      </div>
    </aside>
  );
}
