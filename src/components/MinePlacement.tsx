import { useState } from 'react';
import { isMineZone, squareKey, squareName } from '../../shared/rules';
import type { GameState, Square } from '../../shared/types';
import { AssetImage, useAsset } from '../lib/assets';
import { sfx } from '../lib/sound';
import type { ActionError } from '../lib/useGameSocket';

interface MinePlacementProps {
  game: GameState;
  connected: boolean;
  onPlaceMine: (square: Square) => Promise<ActionError>;
  onReady: () => Promise<ActionError>;
  onLeave: () => Promise<void> | void;
}

export default function MinePlacement({
  game,
  connected,
  onPlaceMine,
  onReady,
  onLeave,
}: MinePlacementProps) {
  const roomBg = useAsset('ui.room_bg');
  const boardBg = useAsset('ui.board_bg');
  const placement = game.placement;
  const mines = placement?.mines ?? [];
  const required = placement?.required ?? 3;
  const ready = Boolean(placement?.ready);
  const opponentReady = Boolean(placement?.opponentReady);
  const mineKeys = new Set(mines.map((square) => squareKey(square)));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const flipped = game.yourColor === 'b';
  const rows = Array.from({ length: 8 }, (_, index) => (flipped ? 7 - index : index));
  const cols = Array.from({ length: 8 }, (_, index) => (flipped ? 7 - index : index));

  const canEdit = connected && !ready && !busy;

  const handleToggle = async (r: number, c: number) => {
    if (!canEdit || !isMineZone({ r, c })) return;
    setError(null);
    sfx.click();
    setBusy(true);
    const result = await onPlaceMine({ r, c });
    if (!result.ok) {
      setError(result.error ?? 'Mayın yerleştirilemedi.');
      sfx.deny();
    }
    setBusy(false);
  };

  const handleReady = async () => {
    if (!connected || ready || busy || mines.length !== required) return;
    setError(null);
    sfx.click();
    setBusy(true);
    const result = await onReady();
    if (!result.ok) {
      setError(result.error ?? 'Hazır olunamadı.');
      sfx.deny();
    }
    setBusy(false);
  };

  const handleLeave = async () => {
    if (leaving) return;
    sfx.click();
    setLeaving(true);
    await onLeave();
  };

  return (
    <main className="lobby-bg relative min-h-screen overflow-x-hidden">
      {roomBg && (
        <div
          className="pointer-events-none fixed inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url("${roomBg}")` }}
          aria-hidden="true"
        />
      )}
      <div
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_center,rgba(11,13,16,0.62)_0%,rgba(11,13,16,0.78)_100%)]"
        aria-hidden="true"
      />

      <div className="relative mx-auto flex min-h-screen w-full max-w-4xl flex-col px-4 py-5 sm:px-6 sm:py-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-coal-600 bg-coal-900">
              <AssetImage asset="ui.heart_full" alt="" className="h-5 w-5 object-contain" />
            </span>
            <div>
              <p className="font-display text-lg leading-none text-bone-50">UnderChess</p>
              <p className="mt-1 font-pixel text-[9px] tracking-[0.22em] text-fog-500">
                ODA {game.roomCode}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 font-pixel text-[9px] tracking-[0.14em] ${
                connected ? 'text-aqua-400' : 'text-gold-400'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connected ? 'bg-aqua-400' : 'animate-pulse bg-gold-400'
                }`}
                aria-hidden="true"
              />
              {connected ? 'BAĞLI' : 'KOPTU'}
            </span>
            <button
              type="button"
              onClick={() => void handleLeave()}
              disabled={leaving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-heart-500/40 bg-heart-500/10 px-2.5 py-1.5 text-[11px] font-medium text-heart-200 transition hover:border-heart-500/70 hover:bg-heart-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {leaving ? 'Çıkılıyor…' : 'Odadan Çık'}
            </button>
          </div>
        </header>

        <section className="soft-rise mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center py-6">
          <p className="font-pixel text-[10px] tracking-[0.26em] text-heart-400">MAYIN YERLEŞTİRME</p>
          <h1 className="mt-2 font-display text-3xl leading-tight text-bone-50 sm:text-4xl">
            Mayınlarını gizle.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-fog-400">
            Orta dört sıraya <span className="font-semibold text-bone-100">{required} mayın</span> koy.
            Rakip yalnızca kendi mayınlarını görür. İkiniz de hazır olunca maç başlar.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <p className="font-pixel text-[10px] tracking-[0.18em] text-bone-100">
              KONAN MAYIN {mines.length}/{required}
            </p>
            <p
              className={`font-pixel text-[10px] tracking-[0.12em] ${
                ready ? 'text-aqua-300' : opponentReady ? 'text-gold-300' : 'text-fog-500'
              }`}
              role="status"
              aria-live="polite"
            >
              {ready
                ? opponentReady
                  ? 'MAÇ BAŞLIYOR…'
                  : 'HAZIRSIN · RAKİP BEKLENİYOR'
                : opponentReady
                  ? 'RAKİP HAZIR'
                  : 'RAKİP YERLEŞTİRİYOR'}
            </p>
          </div>

          <div className="board-frame relative mt-2 w-full overflow-hidden rounded-xl border border-bone-50/15 bg-coal-900">
            {boardBg && (
              <div
                className={`pointer-events-none absolute inset-0 bg-cover bg-center ${flipped ? 'rotate-180' : ''}`}
                style={{ backgroundImage: `url("${boardBg}")` }}
                aria-hidden="true"
              />
            )}
            <div className="relative grid grid-cols-8" aria-label="Mayın yerleştirme tahtası">
              {rows.map((r) =>
                cols.map((c) => {
                  const dark = (r + c) % 2 === 1;
                  const zone = isMineZone({ r, c });
                  const hasMine = mineKeys.has(squareKey({ r, c }));
                  const clickable = zone && canEdit;
                  const label = `${squareName({ r, c })}${
                    zone ? ', mayın bölgesi' : ', mayın konamaz'
                  }${hasMine ? ', mayının var' : ''}`;

                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      disabled={!clickable}
                      onClick={() => void handleToggle(r, c)}
                      aria-label={label}
                      aria-pressed={zone ? hasMine : undefined}
                      className={`group relative flex aspect-square select-none items-center justify-center ${
                        boardBg ? 'bg-transparent' : dark ? 'square-dark' : 'square-light'
                      } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      {zone && !hasMine && (
                        <span
                          className="pointer-events-none absolute inset-[14%] rounded-md border border-dashed border-heart-400/45 transition group-enabled:group-hover:border-heart-400/80 group-enabled:group-hover:bg-heart-500/10"
                          aria-hidden="true"
                        />
                      )}

                      {hasMine && (
                        <span
                          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-heart-500/15"
                          aria-hidden="true"
                        >
                          <AssetImage
                            asset="effect.mine_explode"
                            alt=""
                            fallbackLabel="M"
                            className="h-[78%] w-[78%] object-contain drop-shadow-[0_0_6px_rgba(255,52,75,0.5)]"
                          />
                        </span>
                      )}

                      {!zone && (
                        <span
                          className="pointer-events-none absolute inset-0 bg-coal-950/45"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                }),
              )}
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-3 border-2 border-heart-500/50 bg-heart-500/10 px-3.5 py-2.5 text-sm leading-snug text-heart-300"
            >
              {error}
            </p>
          )}

          {ready ? (
            <p className="mt-4 rounded-xl border border-coal-700/80 bg-coal-950/55 px-4 py-3 text-center text-xs leading-relaxed text-fog-400">
              {opponentReady
                ? 'İki taraf da hazır. Tahta birazdan açılıyor.'
                : 'Mayınların kilitlendi. Rakip hazır olunca maç başlar.'}
            </p>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleReady()}
                disabled={!connected || busy || mines.length !== required}
                className="under-btn mt-4 w-full px-4 py-4 font-pixel text-[13px] font-bold tracking-[0.12em] text-bone-50 transition hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45"
              >
                {mines.length === required
                  ? 'HAZIRIM'
                  : `${required} MAYIN YERLEŞTİR (${mines.length}/${required})`}
              </button>
              <p className="mt-2 text-center text-[11px] leading-relaxed text-fog-500">
                Bir mayını geri almak için üzerine tekrar tıkla. Hazır olunca mayınlar kilitlenir.
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
