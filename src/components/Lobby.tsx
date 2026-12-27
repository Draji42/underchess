import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AssetImage, useAsset } from '../lib/assets';
import { sfx } from '../lib/sound';
import type { ActionError } from '../lib/useGameSocket';

interface LobbyProps {
  connected: boolean;
  error: string | null;
  onClearError: () => void;
  onCreate: () => Promise<ActionError>;
  onJoin: (code: string) => Promise<ActionError>;
}

function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="mt-4 border-2 border-heart-500/50 bg-heart-500/10 px-3.5 py-2.5 text-sm leading-snug text-heart-300"
    >
      {message}
    </p>
  );
}

export default function Lobby({ connected, error, onClearError, onCreate, onJoin }: LobbyProps) {
  const [mode, setMode] = useState<'home' | 'join'>('home');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lobbyBg = useAsset('ui.lobby_bg');

  const shownError = formError ?? error;

  useEffect(() => {
    if (mode !== 'join') return undefined;
    const id = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [mode]);

  const openJoin = () => {
    if (busy) return;
    sfx.click();
    onClearError();
    setFormError(null);
    setMode('join');
  };

  const goHome = () => {
    if (busy) return;
    sfx.click();
    onClearError();
    setFormError(null);
    setCode('');
    setMode('home');
  };

  const handleCreate = async () => {
    if (busy || !connected) return;
    sfx.click();
    setBusy(true);
    setFormError(null);
    onClearError();
    const result = await onCreate();
    if (!result.ok) {
      setFormError(result.error ?? 'Oda kurulamadı.');
      sfx.deny();
    }
    setBusy(false);
  };

  const handleJoin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !connected) return;
    if (!/^\d{6}$/.test(code)) {
      setFormError('Oda kodu 6 haneli olmalı.');
      sfx.deny();
      inputRef.current?.focus();
      return;
    }
    sfx.click();
    setBusy(true);
    setFormError(null);
    onClearError();
    const result = await onJoin(code);
    if (!result.ok) {
      setFormError(result.error ?? 'Odaya katılınamadı.');
      sfx.deny();
      setBusy(false);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 0);
    }
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-coal-950">
      {lobbyBg && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url("${lobbyBg}")` }}
          aria-hidden="true"
        />
      )}
      <div
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(9,12,17,0.9)_0%,rgba(9,12,17,0.7)_45%,rgba(9,12,17,0.8)_100%)]"
        aria-hidden="true"
      />
      <div className="lobby-grid pointer-events-none absolute inset-0" aria-hidden="true" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-6 sm:px-10 sm:py-7">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-md border-2 border-bone-50/20 bg-coal-900">
              <AssetImage asset="ui.heart_full" alt="" className="h-4 w-4 object-contain" />
            </span>
            <span className="font-pixel text-[12px] font-bold tracking-[0.16em] text-bone-50">
              UNDERCHESS
            </span>
          </div>
          <p className="hidden gap-5 font-pixel text-[10px] tracking-[0.18em] text-bone-300 sm:flex">
            <span>1v1</span>
            <span>ODA KODLU</span>
            <span>REFLEKS</span>
          </p>
        </header>

        <section className="grid flex-1 items-center gap-10 py-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)] lg:gap-14 lg:py-12">
          <div className="soft-rise">
            <h1 className="font-display text-[2.9rem] leading-[0.98] tracking-[-0.02em] text-bone-50 sm:text-6xl xl:text-7xl">
              Taşlarını oyna.
              <span className="mt-2 block text-bone-100">
                Kalbinle{' '}
                <span className="relative inline-block text-heart-400">
                  kaç.
                  <AssetImage
                    asset="ui.heart_full"
                    alt=""
                    className="absolute -right-10 top-1/2 hidden w-8 -translate-y-1/2 object-contain drop-shadow-[0_0_14px_rgba(255,52,75,0.45)] sm:block"
                  />
                </span>
              </span>
            </h1>

            <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-bone-200 sm:text-base">
              Sıra tabanlı satrançta rakibin taşına saldır. Saldırı başlarsa rakip, mermilerden
              kırmızı kalbiyle kaçar. Vurulan taş düşer; kaçan saldırgan yorulur.
            </p>
          </div>

          <div
            className="soft-rise w-full justify-self-stretch lg:justify-self-end"
            style={{ animationDelay: '90ms' }}
          >
            <div className="under-panel relative mx-auto w-full max-w-[430px] p-5 sm:p-7">
              <span className="pointer-events-none absolute left-0 top-0 h-3 w-3 border-l-2 border-t-2 border-gold-300/80" aria-hidden="true" />
              <span className="pointer-events-none absolute right-0 top-0 h-3 w-3 border-r-2 border-t-2 border-gold-300/80" aria-hidden="true" />
              <span className="pointer-events-none absolute bottom-0 left-0 h-3 w-3 border-b-2 border-l-2 border-gold-300/80" aria-hidden="true" />
              <span className="pointer-events-none absolute bottom-0 right-0 h-3 w-3 border-b-2 border-r-2 border-gold-300/80" aria-hidden="true" />

              <div className="flex items-center justify-between gap-3">
                <p className="font-pixel text-[11px] font-bold tracking-[0.2em] text-bone-50">
                  MASAYA OTUR
                </p>
                <span
                  className={`inline-flex items-center gap-1.5 font-pixel text-[9px] tracking-[0.14em] ${
                    connected ? 'text-aqua-300' : 'text-gold-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      connected ? 'bg-aqua-400' : 'animate-pulse bg-gold-400'
                    }`}
                    aria-hidden="true"
                  />
                  {connected ? 'SUNUCU HAZIR' : 'BAĞLANIYOR'}
                </span>
              </div>

              {mode === 'home' ? (
                <div className="mt-4">
                  <p className="text-[13px] leading-relaxed text-bone-200">
                    Yeni bir masa aç ve 6 haneli kodu rakibine gönder. Ya da elindeki kodla
                    masaya otur.
                  </p>

                  <div className="mt-5 flex flex-col gap-3">
                    <button
                      type="button"
                      onClick={() => void handleCreate()}
                      disabled={busy || !connected}
                      className="under-btn w-full px-4 py-4 font-pixel text-[13px] font-bold tracking-[0.12em] text-bone-50 transition hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy ? 'ODA KURULUYOR…' : 'ODA KUR'}
                    </button>

                    <button
                      type="button"
                      onClick={openJoin}
                      disabled={busy || !connected}
                      className="under-btn w-full px-4 py-4 font-pixel text-[13px] font-bold tracking-[0.12em] text-bone-50 transition hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      ODAYA KATIL
                    </button>
                  </div>

                  <ErrorBanner message={shownError} />

                  <p className="mt-5 flex items-start gap-2 text-[11px] leading-relaxed text-bone-300">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-bone-300" aria-hidden="true" />
                    Oda kodu 6 hanelidir. İkinci oyuncu katılınca önce mayınlarını yerleştirirsin.
                  </p>
                </div>
              ) : (
                <form onSubmit={(event) => void handleJoin(event)} className="mt-4" noValidate>
                  <button
                    type="button"
                    onClick={goHome}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-1 py-1 font-pixel text-[10px] font-bold tracking-[0.12em] text-bone-300 transition hover:text-bone-50 disabled:opacity-50"
                  >
                    <span aria-hidden="true">←</span> GERİ
                  </button>

                  <h2 className="mt-4 font-display text-3xl text-bone-50">Kodla gel.</h2>

                  <label
                    htmlFor="room-code"
                    className="mt-5 block font-pixel text-[10px] font-bold tracking-[0.2em] text-bone-200"
                  >
                    KATILMA KODU
                  </label>
                  <input
                    ref={inputRef}
                    id="room-code"
                    name="room-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={6}
                    placeholder="000000"
                    value={code}
                    onChange={(event) => {
                      const next = event.target.value.replace(/\D/g, '').slice(0, 6);
                      setCode(next);
                      if (formError) setFormError(null);
                      if (error) onClearError();
                    }}
                    aria-invalid={Boolean(shownError)}
                    aria-describedby="room-code-help"
                    className="mt-2.5 w-full rounded-none border-2 border-bone-50/30 bg-coal-950/85 py-4 pl-[0.38em] text-center font-pixel text-3xl tracking-[0.38em] text-bone-50 placeholder:text-coal-600 focus:border-bone-100 focus:outline-none"
                  />
                  <p id="room-code-help" className="mt-2.5 text-xs leading-relaxed text-bone-300">
                    Rakibinin paylaştığı 6 haneli sayıyı gir.
                  </p>

                  <ErrorBanner message={shownError} />

                  <button
                    type="submit"
                    disabled={busy || !connected}
                    className="under-btn mt-5 w-full px-4 py-4 font-pixel text-[13px] font-bold tracking-[0.12em] text-bone-50 transition hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {busy ? 'KATILINIYOR…' : 'KATIL'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>

        <footer className="flex flex-col gap-2 border-t border-bone-50/10 pt-4 font-pixel text-[9px] tracking-[0.1em] text-bone-300/80 sm:flex-row sm:items-center sm:justify-between">
          <p>İki oyuncu · tek masa · tüm hamleler sunucuda doğrulanır.</p>
          <p className="tracking-[0.16em] text-bone-300/70">PROTOTİP · v0.1</p>
        </footer>
      </div>
    </main>
  );
}
