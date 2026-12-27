import type { Color, Piece, Square } from '../../shared/types';
import {
  COLOR_NAMES_TR,
  PIECE_NAMES_TR,
  isStunned,
  pieceAt,
  squareKey,
  squareName,
  type MoveOption,
} from '../../shared/rules';
import { AssetImage, pieceAssetKey, useAsset } from '../lib/assets';

export interface BoardEffect {
  id: string;
  square: Square;
  kind: 'mine_explode';
}

interface BoardProps {
  pieces: Piece[];
  myColor: Color;
  ply: number;
  locked: boolean;
  selectedIds: Record<Color, string | null>;
  legalMoves: MoveOption[];
  actionPieceId: string | null;
  effects: BoardEffect[];
  onSquareClick: (r: number, c: number) => void;
}

export default function Board({
  pieces,
  myColor,
  ply,
  locked,
  selectedIds,
  legalMoves,
  actionPieceId,
  effects,
  onSquareClick,
}: BoardProps) {
  const boardBg = useAsset('ui.board_bg');
  const flipped = myColor === 'b';
  const rows = Array.from({ length: 8 }, (_, index) => (flipped ? 7 - index : index));
  const cols = Array.from({ length: 8 }, (_, index) => (flipped ? 7 - index : index));

  const targetMap = new Map<string, { attack: boolean }>();
  const lockedTargets = new Set<string>();
  for (const move of legalMoves) {
    const key = squareKey(move.to);
    if (move.locked) lockedTargets.add(key);
    else targetMap.set(key, { attack: move.isAttack });
  }

  return (
    <div className="board-frame relative w-full overflow-hidden rounded-xl border border-bone-50/15 bg-coal-900">
      {boardBg && (
        <div
          className={`pointer-events-none absolute inset-0 bg-cover bg-center ${flipped ? 'rotate-180' : ''}`}
          style={{ backgroundImage: `url("${boardBg}")` }}
          aria-hidden="true"
        />
      )}
      <div className="relative grid grid-cols-8" aria-label="Satranç tahtası">
        {rows.map((r, visualRow) =>
          cols.map((c, visualCol) => {
            const piece = pieceAt(pieces, r, c);
            const dark = (r + c) % 2 === 1;
            const key = squareKey({ r, c });
            const target = targetMap.get(key);
            const isLockedTarget = lockedTargets.has(key) && Boolean(piece);
            const isAction = Boolean(piece && piece.id === actionPieceId);
            const isSelected = Boolean(piece && selectedIds[piece.color] === piece.id);
            const stunned = Boolean(piece && isStunned(piece, ply));
            const effectsHere = effects.filter(
              (effect) => effect.square.r === r && effect.square.c === c,
            );

            const pieceLabel = piece
              ? `${COLOR_NAMES_TR[piece.color]} ${PIECE_NAMES_TR[piece.type]}, ${piece.hp}/${piece.maxHp} can`
              : 'boş';
            const targetLabel = target
              ? target.attack
                ? ', saldırılabilir hedef'
                : ', geçerli kare'
              : '';
            const label = `${squareName({ r, c })}, ${pieceLabel}${targetLabel}`;

            const coordinateClass = `pointer-events-none absolute z-20 hidden font-pixel text-[9px] font-bold sm:block ${
              dark ? 'text-bone-100/55' : 'text-coal-900/50'
            }`;

            return (
              <button
                key={`${r}-${c}`}
                type="button"
                disabled={locked}
                onClick={() => onSquareClick(r, c)}
                aria-label={label}
                aria-pressed={isAction ? true : undefined}
                className={`group relative flex aspect-square select-none items-center justify-center ${
                  boardBg ? 'bg-transparent' : dark ? 'square-dark' : 'square-light'
                } ${locked ? 'cursor-default' : piece || target ? 'cursor-pointer' : 'cursor-default'}`}
              >
                {isSelected && (
                  <span
                    className={`pointer-events-none absolute inset-0 z-[11] ${
                      isAction
                        ? 'shadow-[inset_0_0_0_3px_#e8c36a]'
                        : 'shadow-[inset_0_0_0_2px_rgba(245,241,231,0.5)]'
                    }`}
                    aria-hidden="true"
                  />
                )}

                {target && !target.attack && (
                  <span
                    className={`pointer-events-none absolute z-20 h-[24%] w-[24%] rounded-full ${
                      dark ? 'bg-bone-50/95' : 'bg-coal-950/75'
                    } shadow-[0_0_0_4px_rgba(232,195,106,0.25)]`}
                    aria-hidden="true"
                  />
                )}
                {target && target.attack && (
                  <span
                    className="pointer-events-none absolute inset-[5%] z-20 rounded-lg border-[3px] border-gold-400 shadow-[inset_0_0_18px_rgba(232,195,106,0.35),0_0_12px_rgba(232,195,106,0.25)]"
                    aria-hidden="true"
                  />
                )}

                {piece && (
                  <>
                    <AssetImage
                      asset={pieceAssetKey(piece.color, piece.type)}
                      alt=""
                      fallbackLabel={PIECE_NAMES_TR[piece.type].slice(0, 1)}
                      className={`piece-img pointer-events-none relative z-10 h-[84%] w-[84%] object-contain transition-transform duration-150 ${
                        isAction ? 'scale-[1.04]' : target?.attack ? 'group-hover:scale-105' : ''
                      }`}
                    />

                    {/* Can göstergesi: PNG taş görselinin üzerine ayrı katman olarak çizilir. */}
                    <span
                      className="pointer-events-none absolute bottom-[4%] left-1/2 z-20 flex -translate-x-1/2 items-center gap-[2px] rounded-full bg-coal-950/85 px-[3px] py-[2px] sm:gap-[2.5px] sm:px-[4px]"
                      aria-hidden="true"
                    >
                      {Array.from({ length: piece.maxHp }).map((_, index) => (
                        <span
                          key={index}
                          className={`h-[3px] w-[3px] rounded-full sm:h-[4px] sm:w-[4px] ${
                            index < piece.hp
                              ? piece.hp === 1
                                ? 'bg-heart-400'
                                : 'bg-bone-50'
                              : 'bg-coal-500'
                          }`}
                        />
                      ))}
                    </span>

                    {stunned && (
                      <AssetImage
                        asset="ui.badge_stun"
                        alt=""
                        fallbackLabel="!"
                        className="pointer-events-none absolute right-[5%] top-[4%] z-20 h-[24%] w-[24%] min-h-3 min-w-3 object-contain"
                      />
                    )}
                  </>
                )}

                {isLockedTarget && (
                  <AssetImage
                    asset="ui.badge_lock"
                    alt=""
                    fallbackLabel="L"
                    className="pointer-events-none absolute left-[5%] top-[4%] z-20 h-[23%] w-[23%] min-h-3 min-w-3 object-contain"
                  />
                )}

                {visualRow === 7 && (
                  <span className={`${coordinateClass} bottom-[3px] right-[4px]`} aria-hidden="true">
                    {'abcdefgh'[c]}
                  </span>
                )}
                {visualCol === 0 && (
                  <span className={`${coordinateClass} left-[4px] top-[3px]`} aria-hidden="true">
                    {8 - r}
                  </span>
                )}

                {effectsHere.map((effect) => (
                  <span
                    key={effect.id}
                    className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <AssetImage
                      asset="effect.mine_explode"
                      alt=""
                      className="explosion-fx h-[145%] w-[145%] max-w-none object-contain"
                    />
                  </span>
                ))}
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}
