import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../../shared/types';
import { AssetImage, useAsset } from '../lib/assets';
import { sfx } from '../lib/sound';

interface WaitingRoomProps {
  game: GameState;
  connected: boolean;
  onCancel: () => Promise<void> | void;
}

export default function WaitingRoom({ game, connected, onCancel }: WaitingRoomProps) {
  const roomBg = useAsset('ui.room_bg');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const copyCode = async () => {
    sfx.click();
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(game.roomCode);
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  const handleCancel = async () => {
    if (canceling) return;
    sfx.click();
    setCanceling(true);
    await onCancel();
  };

  const digits = game.roomCode.split('');

  return (
    <main className="lobby-bg relative flex min-h-screen flex-col overflow-hidden">
      {roomBg && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url("${roomBg}")` }}
          aria-hidden="true"
        />
      )}
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(11,13,16,0.62)_0%,rgba(11,13,16,0.78)_100%)]"
        aria-hidden="true"
      />

      <div className="relative mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-6 sm:px-8 sm:py-8">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-bone-50/15 bg-coal-900">
              <AssetImage asset="ui.heart_full" alt="" className="h-4 w-4 object-contain" />
            </span>
            <span className="font-pixel text-[11px] tracking-[0.28em] text-bone-100">UNDERCHESS</span>
          </div>
          <span
            className={`inline-flex items-center gap-2 font-pixel text-[10px] tracking-[0.14em] ${
              connected ? 'text-aqua-400' : 'text-gold-400'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-aqua-400' : 'animate-pulse bg-gold-400'}`}
              aria-hidden="true"
            />
            {connected ? 'BAĞLI' : 'BAĞLANTI KOPTU'}
          </span>
        </header>

        <section className="flex flex-1 items-center justify-center py-10">
          <div className="panel-surface soft-rise relative w-full max-w-lg rounded-[28px] border border-coal-700/90 px-6 py-9 text-center sm:px-10 sm:py-11">
            <div className="relative mx-auto flex h-20 w-20 items-center justify-center" aria-hidden="true">
              <span className="radar-ping absolute inset-0 rounded-full border border-heart-500/50" />
              <span
                className="radar-ping absolute inset-0 rounded-full border border-heart-500/35"
                style={{ animationDelay: '0.7s' }}
              />
              <span
                className="radar-ping absolute inset-0 rounded-full border border-heart-500/20"
                style={{ animationDelay: '1.4s' }}
              />
              <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-coal-600 bg-coal-950">
                <AssetImage asset="ui.heart_full" alt="" className="h-8 w-8 object-contain" />
              </span>
            </div>

            <p className="mt-5 font-pixel text-[10px] tracking-[0.3em] text-heart-400">ODA KURULDU</p>
            <h1 className="mt-3 font-display text-4xl leading-tight text-bone-50 sm:text-[2.75rem]">
              Rakip bekleniyor
              <span className="inline-flex w-8 justify-start gap-1 pl-2 align-middle" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <span
                    key={index}
                    className="typing-dot inline-block h-1.5 w-1.5 rounded-full bg-heart-400"
                    style={{ animationDelay: `${index * 0.18}s` }}
                  />
                ))}
              </span>
            </h1>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-fog-400">
              Oda kodunu rakibine gönder. İkinci oyuncu katılınca önce kısa bir mayın yerleştirme aşaması başlar.
            </p>

            <div className="mt-7">
              <p className="font-pixel text-[10px] tracking-[0.26em] text-fog-500">ODA KODU</p>
              <div
                className="mt-3 flex select-all items-center justify-center gap-1.5 sm:gap-2.5"
                aria-label={`Oda kodu ${game.roomCode}`}
              >
                {digits.map((digit, index) => (
                  <span
                    key={`${digit}-${index}`}
                    className="flex h-14 w-10 items-center justify-center rounded-xl border border-coal-600 bg-coal-950 font-pixel text-2xl font-bold text-bone-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:h-16 sm:w-12 sm:text-3xl"
                  >
                    {digit}
                  </span>
                ))}
              </div>

              <button
                type="button"
                onClick={() => void copyCode()}
                className="mt-4 inline-flex items-center gap-2 rounded-xl border border-coal-600 bg-coal-850 px-4 py-2.5 text-xs font-semibold text-bone-100 transition hover:border-bone-300/40 hover:bg-coal-800 active:translate-y-px"
              >
                <span aria-hidden="true">{copied ? '✓' : '⧉'}</span>
                {copied ? 'Kopyalandı' : 'Kodu Kopyala'}
              </button>
              {copyError && (
                <p className="mt-2 text-xs text-gold-300">
                  Kopyalanamadı. Kodu fareyle seçip elle kopyalayabilirsin.
                </p>
              )}
            </div>

            <div className="mt-7 rounded-2xl border border-coal-700/80 bg-coal-950/55 px-4 py-3.5 text-left">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-coal-600 bg-coal-900">
                  <AssetImage
                    asset="piece.w_king"
                    alt=""
                    className="piece-img h-7 w-7 object-contain"
                  />
                </span>
                <div>
                  <p className="text-sm font-semibold text-bone-100">Sen Beyaz taşlarla başlarsın</p>
                  <p className="mt-1 text-xs leading-relaxed text-fog-500">
                    Bağlantı koparsa aynı odaya otomatik geri dönersin. Sekmeyi kapatmadığın
                    sürece oda kodun ve oturumun korunur.
                  </p>
                </div>
              </div>
            </div>

            {!connected && (
              <p className="mt-4 rounded-xl border border-gold-500/35 bg-gold-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-gold-300">
                Bağlantı koptu. Yeniden bağlanıyoruz; oda seni bekliyor.
              </p>
            )}

            <button
              type="button"
              onClick={() => void handleCancel()}
              disabled={canceling}
              className="mt-6 rounded-lg px-3 py-2 text-xs font-medium text-fog-500 underline decoration-fog-500/40 underline-offset-4 transition hover:text-bone-100 disabled:opacity-50"
            >
              {canceling ? 'Oda kapatılıyor…' : 'Odayı Kapat'}
            </button>
          </div>
        </section>

        <footer className="pb-1 text-center text-[11px] text-fog-500">
          Oda kodu 6 haneli sayıdır · Tüm hamleler ve mayınlar sunucuda doğrulanır.
        </footer>
      </div>
    </main>
  );
}
