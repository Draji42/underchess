import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  COLOR_NAMES_TR,
  HEART_START,
  PIECE_NAMES_TR,
  getMoveOptions,
  isStunned,
  otherColor,
  pieceAt,
  type MoveOption,
} from '../../shared/rules';
import type {
  Color,
  CombatHeartEvent,
  CombatResolved,
  CombatSnapshot,
  GameEvent,
  GameState,
  Piece,
  Square,
} from '../../shared/types';
import { AssetImage, pieceAssetKey, useAsset } from '../lib/assets';
import { isMuted, sfx, toggleMuted } from '../lib/sound';
import type { SocketType } from '../lib/useGameSocket';
import Board, { type BoardEffect } from './Board';
import CombatOverlay from './CombatOverlay';
import SidePanel from './SidePanel';

interface GameScreenProps {
  socket: SocketType;
  game: GameState;
  connected: boolean;
  onLeave: () => Promise<void> | void;
}

function pickFallback(pieces: Piece[], color: Color): string | null {
  const own = pieces.filter((piece) => piece.color === color);
  const king = own.find((piece) => piece.type === 'king');
  if (king) return king.id;
  const sorted = [...own].sort((a, b) => b.hp - a.hp);
  return sorted[0]?.id ?? null;
}

function moveBySquare(moves: MoveOption[], r: number, c: number): MoveOption | undefined {
  return moves.find((move) => move.to.r === r && move.to.c === c);
}

export default function GameScreen({ socket, game, connected, onLeave }: GameScreenProps) {
  const tableBg = useAsset('ui.table_bg');
  const myColor = game.yourColor;
  const oppColor = otherColor(myColor);

  const [mySelectedId, setMySelectedId] = useState<string | null>(() =>
    pickFallback(game.pieces, game.yourColor),
  );
  const [oppSelectedId, setOppSelectedId] = useState<string | null>(() =>
    pickFallback(game.pieces, otherColor(game.yourColor)),
  );
  const [actionPieceId, setActionPieceId] = useState<string | null>(null);
  const [effects, setEffects] = useState<BoardEffect[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [shake, setShake] = useState(false);

  const [liveCombat, setLiveCombat] = useState<CombatSnapshot | null>(null);
  const [combatResult, setCombatResult] = useState<CombatResolved | null>(null);
  const [liveHeart, setLiveHeart] = useState<{ x: number; y: number }>({ ...HEART_START });

  const [muted, setMutedState] = useState(() => isMuted());
  const [leaving, setLeaving] = useState(false);

  const gameRef = useRef(game);
  gameRef.current = game;

  const effectSeqRef = useRef(0);
  const effectTimersRef = useRef<number[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const activeCombatIdRef = useRef<string | null>(null);
  const pendingExplosionRef = useRef<Square | null>(null);
  const lastResolvedAtRef = useRef(0);
  const fanfarePlayedRef = useRef(false);

  const overlayCombat = game.combat ?? (combatResult ? liveCombat : null);
  activeCombatIdRef.current = game.combat?.id ?? liveCombat?.id ?? null;

  // Sunucu saatine hizalanma: her yeni durum sürümünde bir kez hesaplanır.
  const serverOffsetMs = useMemo(
    () => game.serverNow - Date.now(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game.version, game.serverNow],
  );

  const mySelectedPiece = mySelectedId
    ? (game.pieces.find((piece) => piece.id === mySelectedId) ?? null)
    : null;
  const oppSelectedPiece = oppSelectedId
    ? (game.pieces.find((piece) => piece.id === oppSelectedId) ?? null)
    : null;
  const myKing = game.pieces.find((piece) => piece.color === myColor && piece.type === 'king');
  const oppKing = game.pieces.find((piece) => piece.color === oppColor && piece.type === 'king');

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const triggerExplosion = useCallback((square: Square) => {
    effectSeqRef.current += 1;
    const id = `fx-${effectSeqRef.current}`;
    setEffects((previous) => [...previous, { id, square: { ...square }, kind: 'mine_explode' }]);
    const timer = window.setTimeout(() => {
      setEffects((previous) => previous.filter((effect) => effect.id !== id));
      effectTimersRef.current = effectTimersRef.current.filter((entry) => entry !== timer);
    }, 1100);
    effectTimersRef.current.push(timer);
  }, []);

  const triggerShake = useCallback((durationMs: number) => {
    setShake(true);
    if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = window.setTimeout(() => setShake(false), durationMs);
  }, []);

  /* ------------------------------------------------------------------ */
  /* Yaşam döngüsü temizliği                                             */
  /* ------------------------------------------------------------------ */

  useEffect(
    () => () => {
      effectTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    },
    [],
  );

  /* ------------------------------------------------------------------ */
  /* Sunucu olayları: sonuç, tahta olayları, canlı kalp yayını          */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    const onResolved = (payload: CombatResolved) => {
      lastResolvedAtRef.current = Date.now();
      pendingExplosionRef.current = payload.explodedSquare
        ? { ...payload.explodedSquare }
        : null;
      setCombatResult(payload);
      if (payload.result === 'defender_escaped') sfx.escaped();
      else sfx.hit();
    };

    const onEvent = (event: GameEvent) => {
      switch (event.type) {
        case 'mine_explode': {
          triggerExplosion(event.square);
          triggerShake(380);
          sfx.explosion();
          showToast(
            `${COLOR_NAMES_TR[event.victimColor]} ${PIECE_NAMES_TR[event.victimType]} rakibin mayınına bastı ve patladı.`,
          );
          break;
        }
        case 'move': {
          // Çatışma sonucu geldikten hemen sonraki yakalama hareketi için ek ses çalma.
          if (Date.now() - lastResolvedAtRef.current > 400) sfx.move();
          break;
        }
        case 'promotion': {
          sfx.promotion();
          showToast(
            `${COLOR_NAMES_TR[event.color]} piyonu son sıraya ulaştı ve Vezir'e terfi etti.`,
          );
          break;
        }
        case 'recoil': {
          // Sonuç kartı geri sekmeyi zaten gösterir.
          break;
        }
        case 'turn_skipped': {
          showToast(`${COLOR_NAMES_TR[event.color]} hamle yapamadı (stun); tur atlandı.`);
          break;
        }
        default:
          break;
      }
    };

    const onHeart = (payload: CombatHeartEvent) => {
      if (activeCombatIdRef.current !== payload.combatId) return;
      setLiveHeart({ x: payload.x, y: payload.y });
    };

    socket.on('combat:resolved', onResolved);
    socket.on('game:event', onEvent);
    socket.on('combat:heart', onHeart);
    return () => {
      socket.off('combat:resolved', onResolved);
      socket.off('game:event', onEvent);
      socket.off('combat:heart', onHeart);
    };
  }, [socket, triggerExplosion, triggerShake, showToast]);

  /* ------------------------------------------------------------------ */
  /* Çatışma başlangıcı: ekran sarsıntısı + ses + canlı izleme tohumu    */
  /* ------------------------------------------------------------------ */

  const currentCombatId = game.combat?.id ?? null;
  useEffect(() => {
    const combat = gameRef.current.combat;
    if (!combat) return;
    setLiveCombat(combat);
    setLiveHeart({ ...combat.heart });
    setCombatResult(null);
    setActionPieceId(null);
    pendingExplosionRef.current = null;
    triggerShake(470);
    sfx.combatStart();
  }, [currentCombatId, triggerShake]);

  // Sonuç olayı kaçırılmışsa (ör. bağlantı kopukluğu) takılı kalan overlay'i temizle.
  useEffect(() => {
    if (!game.combat && liveCombat && !combatResult) {
      setLiveCombat(null);
    }
  }, [game.combat, liveCombat, combatResult]);

  const handleCombatDone = useCallback(() => {
    setCombatResult(null);
    setLiveCombat(null);
    const pending = pendingExplosionRef.current;
    pendingExplosionRef.current = null;
    if (pending) {
      triggerExplosion(pending);
      sfx.explosion();
    }
  }, [triggerExplosion]);

  // Oyun sonu fanfarı, sonuç kartı kapandıktan sonra bir kez çalınır.
  const finished = game.status === 'finished';
  const overlayOpen = overlayCombat !== null;
  useEffect(() => {
    if (!finished) {
      fanfarePlayedRef.current = false;
      return;
    }
    if (overlayOpen || fanfarePlayedRef.current) return;
    fanfarePlayedRef.current = true;
    if (game.winner === null) sfx.escaped();
    else if (game.winner === myColor) sfx.win();
    else sfx.lose();
  }, [finished, overlayOpen, game.winner, myColor]);

  /* ------------------------------------------------------------------ */
  /* Seçim ve hamle                                                      */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    setMySelectedId((previous) =>
      previous && game.pieces.some((piece) => piece.id === previous && piece.color === myColor)
        ? previous
        : pickFallback(game.pieces, myColor),
    );
    setOppSelectedId((previous) =>
      previous && game.pieces.some((piece) => piece.id === previous && piece.color === oppColor)
        ? previous
        : pickFallback(game.pieces, oppColor),
    );
  }, [game.pieces, myColor, oppColor]);

  useEffect(() => {
    if (!actionPieceId) return;
    const piece = game.pieces.find((entry) => entry.id === actionPieceId);
    if (
      !piece ||
      piece.color !== myColor ||
      game.status !== 'playing' ||
      game.turn !== myColor ||
      game.combat ||
      isStunned(piece, game.ply)
    ) {
      setActionPieceId(null);
    }
  }, [actionPieceId, game.pieces, game.status, game.turn, game.combat, game.ply, myColor]);

  const actionPiece = actionPieceId
    ? (game.pieces.find((piece) => piece.id === actionPieceId) ?? null)
    : null;

  const canAct =
    connected &&
    game.status === 'playing' &&
    game.turn === myColor &&
    !game.combat &&
    !combatResult;

  const legalMoves = useMemo<MoveOption[]>(() => {
    if (!canAct || !actionPiece || actionPiece.color !== myColor) return [];
    if (isStunned(actionPiece, game.ply)) return [];
    return getMoveOptions(game.pieces, actionPiece, game.locks, game.ply);
  }, [canAct, actionPiece, game.pieces, game.locks, game.ply, myColor]);

  const attemptMove = (pieceId: string, to: Square) => {
    if (!connected) {
      showToast('Sunucu bağlantısı yok. Yeniden bağlanmayı bekle.');
      return;
    }
    setActionPieceId(null);
    socket.emit('game:move', { pieceId, to }, (response) => {
      if (!response.ok) {
        sfx.deny();
        showToast(response.error);
      }
    });
  };

  const handleSquareClick = (r: number, c: number) => {
    if (!connected || game.status !== 'playing' || game.combat || combatResult) return;

    const clicked = pieceAt(game.pieces, r, c);

    if (clicked) {
      if (clicked.color === myColor) {
        // Kendi taşına tıklamak kendi panelini günceller.
        setMySelectedId(clicked.id);
        if (game.turn === myColor) {
          if (isStunned(clicked, game.ply)) {
            setActionPieceId(null);
            sfx.deny();
            showToast('Bu taş sersemledi; bu tur oynayamaz.');
            return;
          }
          const moves = getMoveOptions(game.pieces, clicked, game.locks, game.ply).filter(
            (move) => !move.locked,
          );
          if (moves.length > 0) {
            setActionPieceId(clicked.id);
            sfx.select();
          } else {
            setActionPieceId(null);
            sfx.deny();
            showToast('Bu taşın oynayabileceği bir kare yok.');
          }
        } else {
          setActionPieceId(null);
          sfx.select();
        }
        return;
      }

      // Rakip taşına tıklamak sol paneli günceller; saldırı seçiliyse hamleyi dener.
      setOppSelectedId(clicked.id);
      if (actionPieceId && game.turn === myColor && actionPiece) {
        const moves = getMoveOptions(game.pieces, actionPiece, game.locks, game.ply);
        const move = moveBySquare(moves, r, c);
        if (move) {
          if (move.locked) {
            sfx.deny();
            showToast('Bu taş, sonraki turunda aynı hedefe saldıramaz.');
            return;
          }
          attemptMove(actionPiece.id, { r, c });
          return;
        }
      }
      sfx.select();
      return;
    }

    // Boş kare
    if (actionPieceId && actionPiece && game.turn === myColor) {
      const moves = getMoveOptions(game.pieces, actionPiece, game.locks, game.ply);
      const move = moveBySquare(moves, r, c);
      if (move && !move.locked) {
        attemptMove(actionPiece.id, { r, c });
        return;
      }
      setActionPieceId(null);
      sfx.click();
      return;
    }
    setActionPieceId(null);
  };

  const handleHeartMove = useCallback(
    (x: number, y: number) => {
      const id = activeCombatIdRef.current;
      if (!id || !socket.connected) return;
      socket.emit('combat:heart', { combatId: id, x, y });
    },
    [socket],
  );

  const handleArenaHitReport = useCallback(() => {
    sfx.hit();
    const id = activeCombatIdRef.current;
    if (!id || !socket.connected) return;
    socket.emit('combat:hit', { combatId: id }, () => {
      // Sunucu süre dışıysa reddeder; sonuç yine sunucudan gelir.
    });
  }, [socket]);

  const handleSoundToggle = () => {
    const nextMuted = toggleMuted();
    setMutedState(nextMuted);
    if (!nextMuted) sfx.click();
  };

  const handleLeave = async () => {
    if (leaving) return;
    sfx.click();
    setLeaving(true);
    await onLeave();
  };

  /* ------------------------------------------------------------------ */
  /* Görünüm değerleri                                                   */
  /* ------------------------------------------------------------------ */

  const boardLocked = !connected || game.status !== 'playing' || Boolean(game.combat) || Boolean(combatResult);

  const selectedIds: Record<Color, string | null> = {
    w: myColor === 'w' ? mySelectedId : oppSelectedId,
    b: myColor === 'b' ? mySelectedId : oppSelectedId,
  };

  const opponentSeat = game.seats[oppColor];
  const opponentWaiting = opponentSeat.present && !opponentSeat.connected;

  let turnLabel = 'RAKİP DÜŞÜNÜYOR';
  let turnTone = 'border-coal-600 bg-coal-900/80 text-fog-300';
  if (game.status === 'finished') {
    turnLabel = 'MAÇ BİTTİ';
    turnTone = 'border-coal-600 bg-coal-900/80 text-fog-400';
  } else if (game.combat) {
    turnLabel = 'ÇATIŞMA!';
    turnTone = 'border-heart-500/45 bg-heart-500/10 text-heart-300';
  } else if (game.turn === myColor) {
    turnLabel = 'SIRA SENDE';
    turnTone = 'border-aqua-400/40 bg-aqua-400/10 text-aqua-200';
  }

  const isNotice = Boolean(toast ?? game.message) && game.status === 'playing';
  const hintText =
    game.status === 'finished'
      ? (game.winReason ?? 'Maç bitti.')
      : (toast ??
        game.message ??
        (game.turn === myColor
          ? actionPiece
            ? 'Hedef kare seç. Boş bir kareye tıklayarak seçimi bırakabilirsin.'
            : 'Taşını seç, sonra hedef kareye tıkla.'
          : 'Rakip düşünüyor. İncelemek için taşlara tıklayabilirsin.'));

  const outcome =
    game.winner === null ? 'draw' : game.winner === myColor ? 'win' : 'lose';
  const gameOverTitle = outcome === 'win' ? 'ZAFER' : outcome === 'lose' ? 'YENİLGİ' : 'BERABERE';
  const gameOverSubtitle =
    outcome === 'win'
      ? 'Şahın ayakta kaldı.'
      : outcome === 'lose'
        ? 'Şahın düştü.'
        : 'İki Şah da düştü.';

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-coal-950">
      {tableBg && (
        <div
          className="pointer-events-none fixed inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url("${tableBg}")` }}
          aria-hidden="true"
        />
      )}
      <div
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_center,rgba(11,13,16,0.28)_0%,rgba(11,13,16,0.58)_100%)]"
        aria-hidden="true"
      />

      <div className={`relative ${shake ? 'screen-shake' : ''}`}>
        <header className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pb-3 pt-4 sm:px-6 lg:px-8">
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

          <div className="order-3 flex w-full justify-center sm:order-none sm:w-auto sm:flex-1">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 font-pixel text-[10px] font-bold tracking-[0.2em] ${turnTone}`}
              role="status"
              aria-live="polite"
            >
              {game.status === 'playing' && !game.combat && game.turn === myColor && (
                <span className="status-pulse h-1.5 w-1.5 rounded-full bg-aqua-400" aria-hidden="true" />
              )}
              {game.status === 'playing' && !game.combat && game.turn !== myColor && (
                <span className="inline-flex gap-0.5" aria-hidden="true">
                  {[0, 1, 2].map((index) => (
                    <span
                      key={index}
                      className="typing-dot h-1 w-1 rounded-full bg-fog-400"
                      style={{ animationDelay: `${index * 0.16}s` }}
                    />
                  ))}
                </span>
              )}
              {turnLabel}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleLeave()}
              disabled={leaving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-heart-500/40 bg-heart-500/10 px-2.5 py-1.5 text-[11px] font-medium text-heart-200 transition hover:border-heart-500/70 hover:bg-heart-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {leaving ? 'Çıkılıyor…' : 'Odadan Çık'}
            </button>
            <button
              type="button"
              onClick={handleSoundToggle}
              aria-pressed={muted}
              className="inline-flex items-center gap-1.5 rounded-xl border border-coal-600 bg-coal-900/80 px-2.5 py-1.5 text-[11px] font-medium text-bone-100 transition hover:border-bone-300/40 hover:bg-coal-800"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${muted ? 'bg-fog-500' : 'bg-aqua-400'}`}
                aria-hidden="true"
              />
              {muted ? 'Ses Kapalı' : 'Ses Açık'}
            </button>
            <span
              className={`hidden items-center gap-1.5 font-pixel text-[9px] tracking-[0.14em] sm:inline-flex ${
                connected ? 'text-aqua-400' : 'text-gold-400'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-aqua-400' : 'animate-pulse bg-gold-400'}`}
                aria-hidden="true"
              />
              {connected ? 'BAĞLI' : 'KOPTU'}
            </span>
          </div>
        </header>

        {(!connected || opponentWaiting) && (
          <div className="mx-auto w-full max-w-[1240px] px-4 pb-3 sm:px-6 lg:px-8">
            {!connected ? (
              <p
                role="status"
                className="rounded-xl border border-gold-500/35 bg-gold-500/10 px-4 py-2.5 text-xs leading-relaxed text-gold-300"
              >
                Bağlantı koptu. Yeniden bağlanılıyor… Oyun otomatik olarak aynı odaya geri
                dönecek.
              </p>
            ) : (
              <p
                role="status"
                className="rounded-xl border border-gold-500/30 bg-gold-500/10 px-4 py-2.5 text-xs leading-relaxed text-gold-300"
              >
                Rakibin bağlantısı koptu. Odaya dönmesi bekleniyor…
              </p>
            )}
          </div>
        )}

        <main className="mx-auto grid w-full max-w-[1240px] grid-cols-1 items-start gap-4 px-4 pb-7 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)_220px] lg:gap-5 lg:px-8 xl:grid-cols-[236px_minmax(0,1fr)_236px]">
          <div className="order-1 lg:sticky lg:top-4">
            <SidePanel
              side="opponent"
              color={oppColor}
              selectedPiece={oppSelectedPiece}
              king={oppKing}
              ply={game.ply}
              locks={game.locks}
            />
          </div>

          <div className="order-2 mx-auto flex w-full min-w-0 max-w-[640px] flex-col gap-3 lg:max-w-[min(640px,calc(100vh-190px))]">
            <div className="flex items-center justify-between gap-3 px-1">
              <p className="text-xs font-medium text-fog-400">
                {game.turn === myColor ? 'Senin turun' : 'Rakibin turu'}
                <span className="mx-2 text-coal-500" aria-hidden="true">
                  ·
                </span>
                <span className="font-pixel text-[10px] tracking-[0.12em] text-fog-500">
                  TUR {game.ply + 1}
                </span>
              </p>
              <p className="hidden font-pixel text-[9px] tracking-[0.14em] text-fog-500 sm:block">
                {myColor === 'w' ? 'BEYAZ TAŞLAR' : 'SİYAH TAŞLAR (TAHTA DÖNÜK)'}
              </p>
            </div>

            <Board
              pieces={game.pieces}
              myColor={myColor}
              ply={game.ply}
              locked={boardLocked}
              selectedIds={selectedIds}
              legalMoves={legalMoves}
              actionPieceId={actionPieceId}
              effects={effects}
              onSquareClick={handleSquareClick}
            />

            <div className="flex min-h-[36px] items-start gap-2 px-1">
              <span
                className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                  isNotice ? 'bg-gold-400' : 'bg-coal-500'
                }`}
                aria-hidden="true"
              />
              <p
                className={`text-xs leading-relaxed ${isNotice ? 'text-gold-300' : 'text-fog-500'}`}
                role={isNotice ? 'status' : undefined}
              >
                {hintText}
              </p>
            </div>
          </div>

          <div className="order-3 lg:sticky lg:top-4">
            <SidePanel
              side="self"
              color={myColor}
              selectedPiece={mySelectedPiece}
              king={myKing}
              ply={game.ply}
              locks={game.locks}
            />
          </div>
        </main>
      </div>

      {overlayCombat && (
        <CombatOverlay
          key={`${overlayCombat.id}:${overlayCombat.yourRole}`}
          combat={overlayCombat}
          result={combatResult}
          liveHeart={liveHeart}
          serverOffsetMs={serverOffsetMs}
          onHeartMove={handleHeartMove}
          onHit={handleArenaHitReport}
          onDone={handleCombatDone}
        />
      )}

      {game.status === 'finished' && !overlayCombat && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-coal-950/82 px-4 py-6 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Maç sonucu"
        >
          <div className="combat-pop panel-surface my-auto w-full max-w-md rounded-[24px] border border-bone-50/15 p-6 text-center sm:p-8">
            <p className="font-pixel text-[10px] tracking-[0.28em] text-fog-500">MAÇ BİTTİ</p>

            <div
              className={`mx-auto mt-5 flex h-16 w-16 items-center justify-center rounded-2xl border ${
                outcome === 'win'
                  ? 'border-aqua-400/40 bg-aqua-400/10'
                  : outcome === 'lose'
                    ? 'border-heart-500/40 bg-heart-500/10'
                    : 'border-coal-600 bg-coal-900'
              }`}
            >
              <AssetImage
                asset={
                  game.winner === null
                    ? 'ui.heart_empty'
                    : pieceAssetKey(game.winner, 'king')
                }
                alt=""
                className="h-11 w-11 object-contain"
              />
            </div>

            <h2
              className={`mt-4 font-display text-4xl leading-none ${
                outcome === 'win'
                  ? 'text-aqua-300'
                  : outcome === 'lose'
                    ? 'text-heart-400'
                    : 'text-bone-100'
              }`}
            >
              {gameOverTitle}
            </h2>
            <p className="mt-2.5 text-sm text-fog-300">{gameOverSubtitle}</p>
            {game.winReason && (
              <p className="mt-2 text-xs leading-relaxed text-fog-500">{game.winReason}</p>
            )}

            <button
              type="button"
              onClick={() => void handleLeave()}
              disabled={leaving}
              className="mt-6 w-full rounded-xl bg-bone-50 px-5 py-3.5 text-sm font-bold text-coal-950 transition hover:bg-white active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
            >
              {leaving ? 'Odadan çıkılıyor…' : 'Ana Ekrana Dön'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
