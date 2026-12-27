import { useEffect, useState } from 'react';
import GameScreen from './components/GameScreen';
import Lobby from './components/Lobby';
import MinePlacement from './components/MinePlacement';
import WaitingRoom from './components/WaitingRoom';
import { AssetImage, useAsset } from './lib/assets';
import { useGameSocket } from './lib/useGameSocket';

function BootScreen({ mode }: { mode: 'restore' | 'connect' }) {
  const roomBg = useAsset('ui.room_bg');
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), 4000);
    return () => window.clearTimeout(id);
  }, []);

  const title = mode === 'restore' ? 'Odaya geri dönülüyor' : 'Sunucuya bağlanılıyor';

  return (
    <main className="lobby-bg relative flex min-h-screen items-center justify-center overflow-hidden px-6">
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
      <div className="soft-rise relative max-w-md text-center">
        <span className="relative mx-auto flex h-20 w-20 items-center justify-center" aria-hidden="true">
          <span className="radar-ping absolute inset-0 rounded-full border border-heart-500/45" />
          <span
            className="radar-ping absolute inset-0 rounded-full border border-heart-500/25"
            style={{ animationDelay: '0.7s' }}
          />
          <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-coal-600 bg-coal-950">
            <AssetImage asset="ui.heart_full" alt="" className="h-8 w-8 object-contain" />
          </span>
        </span>

        <p className="mt-5 font-pixel text-[10px] tracking-[0.3em] text-heart-400">UNDERCHESS</p>
        <h1 className="mt-3 flex items-baseline justify-center gap-1 font-display text-3xl leading-tight text-bone-50">
          {title}
          <span className="inline-flex gap-1 pl-1" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <span
                key={index}
                className="typing-dot inline-block h-1.5 w-1.5 rounded-full bg-heart-400"
                style={{ animationDelay: `${index * 0.18}s` }}
              />
            ))}
          </span>
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-fog-400">
          {mode === 'restore'
            ? 'Oturum anahtarınla aynı odaya bağlanıyorsun. Bağlantı kurulunca oyun kaldığı yerden devam eder.'
            : 'Oyun sunucusu hazır olunca otomatik devam eder.'}
        </p>
        {slow && (
          <p className="mt-4 rounded-xl border border-gold-500/30 bg-gold-500/10 px-4 py-2.5 text-xs leading-relaxed text-gold-300">
            Bağlantı gecikti. Sunucunun çalıştığından ve sunucu adresinin doğru olduğundan emin ol:{' '}
            <span className="font-pixel text-[11px]">VITE_SERVER_URL</span>
          </p>
        )}
      </div>
    </main>
  );
}

export default function App() {
  const {
    socket,
    connected,
    game,
    creds,
    error,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    placeMine,
    readyMines,
  } = useGameSocket();

  if (game) {
    if (game.status === 'waiting') {
      return (
        <WaitingRoom
          game={game}
          connected={connected}
          onCancel={async () => {
            await leaveRoom();
          }}
        />
      );
    }
    if (game.status === 'placing') {
      return (
        <MinePlacement
          game={game}
          connected={connected}
          onPlaceMine={placeMine}
          onReady={readyMines}
          onLeave={leaveRoom}
        />
      );
    }
    return (
      <GameScreen
        socket={socket}
        game={game}
        connected={connected}
        onLeave={leaveRoom}
      />
    );
  }

  if (creds) return <BootScreen mode="restore" />;
  if (!connected) return <BootScreen mode="connect" />;

  return (
    <Lobby
      connected={connected}
      error={error}
      onClearError={clearError}
      onCreate={createRoom}
      onJoin={joinRoom}
    />
  );
}
