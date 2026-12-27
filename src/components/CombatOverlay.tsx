import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  COLOR_NAMES_TR,
  PIECE_HP,
  PIECE_NAMES_TR,
  RESULT_CARD_MS,
} from '../../shared/rules';
import type {
  Color,
  CombatResolved,
  CombatSnapshot,
  PieceType,
} from '../../shared/types';
import { AssetImage, pieceAssetKey } from '../lib/assets';
import CombatArena from './CombatArena';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Sunucu bitiş zamanına göre kalan süreyi ~50 ms aralıkla günceller. */
function useRemainingMs(endsAt: number, offsetMs: number, running: boolean): number {
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, endsAt - (Date.now() + offsetMs)),
  );

  useEffect(() => {
    if (!running) return undefined;
    const update = () => setRemaining(Math.max(0, endsAt - (Date.now() + offsetMs)));
    update();
    const id = window.setInterval(update, 50);
    return () => window.clearInterval(id);
  }, [endsAt, offsetMs, running]);

  return remaining;
}

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-coal-600 bg-coal-950 px-1 font-pixel text-[9px] font-bold text-bone-200 shadow-[0_1px_0_rgba(255,255,255,0.12)]">
      {children}
    </kbd>
  );
}

function DuelChip({
  label,
  color,
  type,
  lost,
  align = 'left',
}: {
  label: string;
  color: Color;
  type: PieceType;
  lost: boolean;
  align?: 'left' | 'right';
}) {
  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-2.5 py-2.5 ${
        lost ? 'border-coal-700 bg-coal-900/45 opacity-55' : 'border-coal-600 bg-coal-900/75'
      } ${align === 'right' ? 'flex-row-reverse text-right' : 'text-left'}`}
    >
      <AssetImage
        asset={pieceAssetKey(color, type)}
        alt=""
        className="h-9 w-9 shrink-0 object-contain"
      />
      <div className="min-w-0">
        <p className="font-pixel text-[8px] tracking-[0.16em] text-fog-500">{label}</p>
        <p className="truncate text-xs font-semibold text-bone-100">
          {COLOR_NAMES_TR[color]} {PIECE_NAMES_TR[type]}
        </p>
        <p className={`text-[10px] ${lost ? 'text-heart-400' : 'text-fog-400'}`}>
          {lost ? 'düştü' : 'ayakta'}
        </p>
      </div>
    </div>
  );
}

interface ResultChip {
  key: string;
  label: string;
  asset: string;
}

function buildResultChips(result: CombatResolved): ResultChip[] {
  const chips: ResultChip[] = [];
  const defenderPiece = PIECE_NAMES_TR[result.defenderType];
  const attackerPiece = PIECE_NAMES_TR[result.attackerType];

  if (result.defenderLost) {
    if (result.defenderType === 'king') {
      chips.push({ key: 'defender-down', label: 'Şah düştü', asset: 'ui.heart_empty' });
    } else {
      chips.push({
        key: 'defender-down',
        label: `${defenderPiece} düştü`,
        asset: pieceAssetKey(result.defenderColor, result.defenderType),
      });
    }
  } else if (result.result === 'defender_hit' && result.defenderType === 'king') {
    chips.push({
      key: 'king-damage',
      label: `Şah -1 can (${result.defenderHpAfter}/${PIECE_HP.king})`,
      asset: 'ui.heart_full',
    });
  }

  if (result.result === 'defender_escaped') {
    if (result.attackerLost) {
      chips.push({
        key: 'attacker-destroyed',
        label: `${attackerPiece} -1 can · düştü`,
        asset: pieceAssetKey(result.attackerColor, result.attackerType),
      });
    } else {
      chips.push({
        key: 'attacker-damage',
        label: `${attackerPiece} -1 can (${result.attackerHpAfter}/${PIECE_HP[result.attackerType]})`,
        asset: 'ui.heart_full',
      });
    }
  }

  if (result.attackerType === 'queen' && result.hitsRequired > 1) {
    chips.push({
      key: 'queen-hits',
      label:
        result.result === 'defender_hit'
          ? `Vezir ${result.hits}/${result.hitsRequired} vuruşta isabet etti`
          : `Vezir ${result.hits}/${result.hitsRequired} vuruş · savunmacı ayakta`,
      asset: 'ui.heart_full',
    });
  }

  if (result.attackerEffect === 'stun') {
    chips.push({ key: 'stun', label: 'Stun · 1 tur', asset: 'ui.badge_stun' });
  }
  if (result.attackerEffect === 'recoil') {
    chips.push({ key: 'recoil', label: 'Geri sekme', asset: 'ui.badge_recoil' });
  }
  if (result.lockApplied) {
    chips.push({ key: 'lock', label: 'Aynı hedefe saldırı kilidi', asset: 'ui.badge_lock' });
  }
  if (result.explodedSquare) {
    chips.push({
      key: 'mine',
      label: 'Mayın patladı · saldıran düştü',
      asset: 'effect.mine_explode',
    });
  }

  return chips;
}

interface CombatOverlayProps {
  combat: CombatSnapshot;
  result: CombatResolved | null;
  liveHeart: { x: number; y: number };
  serverOffsetMs: number;
  onHeartMove: (x: number, y: number) => void;
  onHit: () => void;
  onDone: () => void;
}

export default function CombatOverlay({
  combat,
  result,
  liveHeart,
  serverOffsetMs,
  onHeartMove,
  onHit,
  onDone,
}: CombatOverlayProps) {
  const role = combat.yourRole;
  const isDefender = role === 'defender';
  const remaining = useRemainingMs(combat.endsAt, serverOffsetMs, !result);
  const liveRemaining = result ? 0 : remaining;
  const progressPct =
    combat.durationMs > 0
      ? clamp((liveRemaining / combat.durationMs) * 100, 0, 100)
      : 0;
  const secondsLeft = Math.max(0, liveRemaining / 1000);
  const urgent = secondsLeft > 0 && secondsLeft <= 0.9;
  const timeUp = !result && remaining <= 0;
  // Çatışma startAt'ta başlar; startAt = endsAt - durationMs.
  const readyMs = result ? 0 : Math.max(0, liveRemaining - combat.durationMs);
  const isCounting = readyMs > 0;
  const countdownNumber = Math.min(3, Math.max(1, Math.ceil(readyMs / 1000)));

  const hitsTaken = combat.hits ?? 0;
  const hitsRequired = combat.hitsRequired ?? 1;
  const hitsLeft = Math.max(0, hitsRequired - hitsTaken);
  const isQueenAttack = hitsRequired > 1;

  const [wasHit, setWasHit] = useState(false);
  const [joltOn, setJoltOn] = useState(false);
  const joltTimerRef = useRef<number | null>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const handleArenaHit = useCallback(() => {
    setWasHit(true);
    setJoltOn(true);
    if (joltTimerRef.current) window.clearTimeout(joltTimerRef.current);
    joltTimerRef.current = window.setTimeout(() => setJoltOn(false), 340);
    onHit();
  }, [onHit]);

  useEffect(
    () => () => {
      if (joltTimerRef.current) window.clearTimeout(joltTimerRef.current);
    },
    [],
  );

  // Sonuç kartı kısa süre görünür, sonra tahta açılır.
  const resultId = result?.combatId ?? null;
  useEffect(() => {
    if (!resultId) return undefined;
    const id = window.setTimeout(() => onDoneRef.current(), RESULT_CARD_MS);
    return () => window.clearTimeout(id);
  }, [resultId]);

  const defenderName = `${COLOR_NAMES_TR[combat.defenderColor]} ${PIECE_NAMES_TR[combat.defenderType]}`;
  const attackerName = `${COLOR_NAMES_TR[combat.attackerColor]} ${PIECE_NAMES_TR[combat.attackerType]}`;
  const resultChips = result ? buildResultChips(result) : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-coal-950/88 px-4 py-6 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label={result ? 'Çatışma sonucu' : 'Çatışma kaçış ekranı'}
    >
      <div
        className={`combat-pop panel-surface relative my-auto w-full rounded-[24px] border p-5 sm:p-6 ${
          isDefender ? 'border-bone-50/25' : 'border-bone-50/15'
        } ${result ? 'max-w-[460px]' : isDefender ? 'max-w-[400px]' : 'max-w-[420px]'}`}
      >
        {result ? (
          <div className="result-pop text-center">
            <div className="flex items-center justify-between gap-3">
              <span className="font-pixel text-[10px] tracking-[0.22em] text-fog-500">
                ÇATIŞMA SONUCU
              </span>
              <span className="font-pixel text-[9px] tracking-[0.12em] text-fog-500">
                TAHTA AÇILIYOR
              </span>
            </div>

            <div
              className={`mx-auto mt-5 flex h-14 w-14 items-center justify-center rounded-2xl border ${
                result.result === 'defender_escaped'
                  ? 'border-aqua-400/40 bg-aqua-400/10'
                  : 'border-heart-500/45 bg-heart-500/10'
              }`}
            >
              <AssetImage
                asset={result.result === 'defender_escaped' ? 'ui.heart_full' : 'ui.heart_empty'}
                alt=""
                className="h-8 w-8 object-contain"
              />
            </div>

            <h2
              className={`mt-3 font-pixel text-[1.65rem] font-bold leading-tight tracking-[0.04em] sm:text-[2.1rem] ${
                result.result === 'defender_escaped' ? 'text-aqua-300' : 'text-heart-400'
              }`}
            >
              {result.result === 'defender_escaped' ? 'KAÇIŞ BAŞARILI' : 'VURULDU'}
            </h2>
            <p className="mt-1.5 text-sm font-medium text-bone-100">
              {isDefender
                ? result.result === 'defender_escaped'
                  ? 'Kalbin temiz kaldı.'
                  : 'Kalbin bir mermiye değdi.'
                : result.result === 'defender_escaped'
                  ? result.attackerType === 'queen' && result.hits > 0
                    ? `Rakip ${result.hits}/${result.hitsRequired} vuruşta kaldı; ayakta.`
                    : 'Rakip kalbi temiz çıkardı.'
                  : result.defenderType === 'king'
                    ? 'Rakibin Şahı vuruldu.'
                    : 'Rakibin kalbi vuruldu.'}
            </p>

            <div className="mt-5 flex items-stretch justify-center gap-2">
              <DuelChip
                label="SALDIRAN"
                color={result.attackerColor}
                type={result.attackerType}
                lost={result.attackerLost}
              />
              <div className="flex items-center px-0.5 font-pixel text-[10px] text-fog-500">VS</div>
              <DuelChip
                label="SAVUNAN"
                color={result.defenderColor}
                type={result.defenderType}
                lost={result.defenderLost}
                align="right"
              />
            </div>

            <p className="mt-4 rounded-xl border border-coal-700/80 bg-coal-950/55 px-4 py-3 text-left text-[13px] leading-relaxed text-fog-300">
              {result.summary}
            </p>

            {resultChips.length > 0 && (
              <div className="mt-3.5 flex flex-wrap justify-center gap-2">
                {resultChips.map((chip) => (
                  <span
                    key={chip.key}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-coal-600/90 bg-coal-900/80 px-2.5 py-1.5 text-[11px] font-medium text-bone-100"
                  >
                    <AssetImage
                      asset={chip.asset}
                      alt=""
                      className="h-4 w-4 shrink-0 object-contain"
                    />
                    {chip.label}
                  </span>
                ))}
              </div>
            )}

            <div className="mt-5 h-1 w-full overflow-hidden rounded-full bg-coal-800">
              <div
                className="result-progress h-full rounded-full bg-bone-200/70"
                style={{ '--result-ms': `${RESULT_CARD_MS}ms` } as CSSProperties}
              />
            </div>
            <p className="mt-2 text-[11px] text-fog-500">
              Sonuç kartı kısa süre sonra kapanır.
            </p>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between gap-3">
              <span
                className={`inline-flex items-center gap-2 font-pixel text-[10px] font-bold tracking-[0.22em] ${
                  isDefender ? 'text-heart-400' : 'text-gold-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isDefender ? 'status-pulse bg-heart-500' : 'bg-gold-400'
                  }`}
                  aria-hidden="true"
                />
                {isDefender ? 'ÇATIŞMA · SAVUNMA' : 'ÇATIŞMA · SALDIRI'}
              </span>
              <span
                className={`font-pixel text-xs font-bold ${isCounting ? 'text-gold-300' : urgent ? 'text-heart-300' : 'text-bone-100'}`}
              >
                {isCounting ? `HAZIR OL · ${countdownNumber}` : `${secondsLeft.toFixed(1)} sn`}
              </span>
            </div>

            {isDefender ? (
              <h2 className="mt-2 font-display text-[2rem] leading-tight text-bone-50">
                Kalbi kaçır.
              </h2>
            ) : (
              <h2
                className="mt-2 font-display text-[1.5rem] leading-tight text-bone-50 sm:text-[1.7rem]"
                aria-label="Rakip kaçmaya çalışıyor..."
              >
                Rakip kaçmaya çalışıyor
                <span className="inline-flex gap-1 pl-1 align-baseline" aria-hidden="true">
                  {[0, 1, 2].map((index) => (
                    <span
                      key={index}
                      className="typing-dot inline-block h-1.5 w-1.5 rounded-full bg-gold-400"
                      style={{ animationDelay: `${index * 0.16}s` }}
                    />
                  ))}
                </span>
              </h2>
            )}

            {/* İnce geri sayım çubuğu */}
            <div className="mt-4">
              <div className="flex items-center justify-between gap-2 pb-1.5">
                <span className="font-pixel text-[9px] tracking-[0.18em] text-fog-500">
                  {isDefender ? 'KAÇIŞ SÜRESİ' : 'KALAN SÜRE'}
                </span>
                <span className="font-pixel text-[9px] tracking-[0.14em] text-fog-500">
                  {isDefender
                    ? isQueenAttack
                      ? `VURUŞ HAKKI ${hitsLeft}/${hitsRequired}`
                      : 'VURULMADAN BİTİR'
                    : 'CANLI İZLEME'}
                </span>
              </div>
              <div
                className="h-[5px] w-full overflow-hidden rounded-full bg-coal-700"
                role="progressbar"
                aria-label="Kalan kaçış süresi"
                aria-valuemin={0}
                aria-valuemax={Math.round(combat.durationMs)}
                aria-valuenow={Math.round(liveRemaining)}
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-100 ease-linear ${
                    urgent
                      ? 'countdown-urgent bg-heart-500'
                      : isDefender
                        ? 'bg-heart-400'
                        : 'bg-bone-100'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Kaçınma kutusu: siyah zemin, beyaz çerçeve */}
            <div
              className={`relative mx-auto mt-4 w-full ${
                isDefender ? 'max-w-[392px]' : 'max-w-[276px]'
              }`}
            >
              <div
                className={`relative overflow-hidden rounded-[3px] bg-[#050608] ring-[3px] ring-bone-50 shadow-[0_0_0_1px_rgba(0,0,0,0.9),0_10px_30px_rgba(0,0,0,0.55)] ${
                  joltOn ? 'hit-jolt' : ''
                }`}
              >
                <CombatArena
                  attackerType={combat.attackerType}
                  seed={combat.seed}
                  durationMs={combat.durationMs}
                  startAt={combat.startAt}
                  serverOffsetMs={serverOffsetMs}
                  isDefender={isDefender}
                  liveHeart={liveHeart}
                  onHeartMove={isDefender ? onHeartMove : undefined}
                  onHit={isDefender ? handleArenaHit : undefined}
                  mini={!isDefender}
                />

                {isCounting && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 rounded-[2px] bg-coal-950/78">
                    <span className="font-pixel text-[9px] tracking-[0.24em] text-bone-200">
                      {isDefender ? 'HAZIR OL' : 'ÇATIŞMA BAŞLIYOR'}
                    </span>
                    <span
                      key={countdownNumber}
                      className="combat-pop font-display text-[5.5rem] leading-none text-bone-50"
                      aria-live="assertive"
                    >
                      {countdownNumber}
                    </span>
                  </div>
                )}
              </div>

              {/* Köşede savunulan taş etiketi */}
              <div className="pointer-events-none absolute -top-3 left-1.5 z-30 inline-flex max-w-[92%] items-center gap-1.5 rounded-md border border-bone-50/30 bg-coal-900 px-2 py-1 shadow-[0_4px_12px_rgba(0,0,0,0.45)]">
                <AssetImage
                  asset={pieceAssetKey(combat.defenderColor, combat.defenderType)}
                  alt=""
                  className="h-4 w-4 shrink-0 object-contain"
                />
                <span className="truncate font-pixel text-[9px] leading-none text-bone-100">
                  SAVUNULAN · {defenderName.toUpperCase()}
                </span>
              </div>

              {!isDefender && (
                <span className="status-pulse absolute -bottom-2.5 right-1 z-30 inline-flex items-center gap-1.5 rounded bg-coal-950/90 px-2 py-1 font-pixel text-[8px] tracking-[0.16em] text-heart-300 ring-1 ring-heart-500/35">
                  <span className="h-1.5 w-1.5 rounded-full bg-heart-500" aria-hidden="true" />
                  CANLI
                </span>
              )}
            </div>

            {isDefender ? (
              <>
                {isQueenAttack && (
                  <div className="mt-4 flex items-center justify-center gap-2">
                    <span className="font-pixel text-[9px] tracking-[0.18em] text-fog-500">
                      VURUŞ HAKKI
                    </span>
                    <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                      {Array.from({ length: hitsRequired }).map((_, index) => (
                        <span
                          key={index}
                          className={`h-2.5 w-2.5 rounded-full ${
                            index < hitsLeft ? 'bg-heart-500' : 'bg-coal-600'
                          }`}
                        />
                      ))}
                    </span>
                  </div>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-2 text-xs text-fog-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Key>W</Key>
                    <Key>A</Key>
                    <Key>S</Key>
                    <Key>D</Key>
                  </span>
                  <span className="text-fog-500">veya</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Key>↑</Key>
                    <Key>←</Key>
                    <Key>↓</Key>
                    <Key>→</Key>
                  </span>
                </div>
                {wasHit ? (
                  <p className="mt-3 text-center text-xs font-semibold leading-relaxed text-heart-300">
                    {isQueenAttack
                      ? `Vuruldun! ${hitsLeft} vuruş hakkın kaldı.`
                      : 'Vuruldun! Süre bitene kadar hareket etmeye devam et.'}
                  </p>
                ) : timeUp ? (
                  <p className="mt-3 text-center text-xs font-semibold text-gold-300">
                    Süre doldu, sonuç bekleniyor…
                  </p>
                ) : (
                  <p className="mt-3 text-center text-xs leading-relaxed text-fog-500">
                    {isQueenAttack
                      ? `Vezir saldırısı: ${hitsRequired} vuruş hakkın var. Hepsi dolunca taşın düşer.`
                      : 'Kalbi mermilerden kaçır. Tek dokunuş yeter; süre bitene kadar temiz kal.'}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="mt-5 text-center text-xs leading-relaxed text-fog-400">
                  Saldıran:{' '}
                  <span className="font-semibold text-bone-100">{attackerName}</span>
                </p>
                <p
                  className={`mt-1.5 text-center text-xs ${
                    timeUp ? 'text-gold-300' : 'text-fog-500'
                  }`}
                >
                  {timeUp
                    ? 'Süre doldu, sonuç bekleniyor…'
                    : 'Kutu rakibin kalbini canlı gösterir. Sonuç süre bitince açıklanır.'}
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
