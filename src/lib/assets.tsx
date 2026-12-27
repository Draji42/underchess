import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ImgHTMLAttributes,
  type ReactNode,
} from 'react';

/**
 * Tek asset manifesti: public/assets/manifest.json
 * Yeni PNG'ler için manifestteki yolu değiştirmek yeterlidir.
 * Tüm görseller şeffaf arka planlı, 256×256 kare tuval kabul edilir.
 */
export interface AssetManifest {
  version: number;
  canvas: number;
  assets: Record<string, string>;
}

export const REQUIRED_ASSETS = [
  'piece.w_pawn',
  'piece.w_rook',
  'piece.w_knight',
  'piece.w_bishop',
  'piece.w_queen',
  'piece.w_king',
  'piece.b_pawn',
  'piece.b_rook',
  'piece.b_knight',
  'piece.b_bishop',
  'piece.b_queen',
  'piece.b_king',
  'effect.mine_explode',
  'ui.heart_full',
  'ui.heart_empty',
  'ui.badge_stun',
  'ui.badge_lock',
  'ui.board_bg',
] as const;

const FALLBACK_ASSETS: Record<string, string> = {
  'piece.w_pawn': 'pieces/w_pawn.png',
  'piece.w_rook': 'pieces/w_rook.png',
  'piece.w_knight': 'pieces/w_knight.png',
  'piece.w_bishop': 'pieces/w_bishop.png',
  'piece.w_queen': 'pieces/w_queen.png',
  'piece.w_king': 'pieces/w_king.png',
  'piece.b_pawn': 'pieces/b_pawn.png',
  'piece.b_rook': 'pieces/b_rook.png',
  'piece.b_knight': 'pieces/b_knight.png',
  'piece.b_bishop': 'pieces/b_bishop.png',
  'piece.b_queen': 'pieces/b_queen.png',
  'piece.b_king': 'pieces/b_king.png',
  'effect.mine_explode': 'effects/mine_explode.png',
  'ui.heart_full': 'ui/heart_full.png',
  'ui.heart_empty': 'ui/heart_empty.png',
  'ui.badge_stun': 'ui/badge_stun.png',
  'ui.badge_lock': 'ui/badge_lock.png',
  'ui.badge_recoil': 'ui/badge_recoil.png',
  'ui.lobby_bg': 'ui/lobby_bg.webp',
  'ui.room_bg': 'ui/room_bg.webp',
  'ui.table_bg': 'ui/table_bg.webp',
  'ui.board_bg': 'ui/board_bg.webp',
};

let manifestPromise: Promise<AssetManifest> | null = null;

function normalizeManifest(raw: unknown): AssetManifest {
  const source = (raw ?? {}) as { version?: unknown; canvas?: unknown; assets?: unknown };
  const provided =
    source.assets && typeof source.assets === 'object'
      ? (source.assets as Record<string, unknown>)
      : {};
  const assets: Record<string, string> = { ...FALLBACK_ASSETS };
  for (const [key, value] of Object.entries(provided)) {
    if (typeof value === 'string' && value.trim()) assets[key] = value.trim();
  }
  return {
    version: typeof source.version === 'number' ? source.version : 1,
    canvas: typeof source.canvas === 'number' ? source.canvas : 256,
    assets,
  };
}

export function loadAssets(): Promise<AssetManifest> {
  if (!manifestPromise) {
    const url = `${import.meta.env.BASE_URL}assets/manifest.json`;
    manifestPromise = fetch(url, { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error(`Manifest yüklenemedi (${response.status})`);
        return response.json() as Promise<unknown>;
      })
      .then(normalizeManifest)
      .catch((error: unknown) => {
        console.warn('[assets] Manifest okunamadı, varsayılan yollar kullanılıyor.', error);
        return normalizeManifest(null);
      });
  }
  return manifestPromise;
}

const AssetsContext = createContext<AssetManifest | null>(null);

export function AssetsProvider({ children }: { children: ReactNode }) {
  const [manifest, setManifest] = useState<AssetManifest | null>(null);

  useEffect(() => {
    let active = true;
    void loadAssets().then((loaded) => {
      if (active) setManifest(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!manifest) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-coal-950 px-6 text-center">
        <div>
          <p className="font-pixel text-[11px] tracking-[0.32em] text-heart-400">UNDERCHESS</p>
          <p className="mt-3 text-sm text-fog-500">Görsel manifesti yükleniyor…</p>
        </div>
      </div>
    );
  }

  return <AssetsContext.Provider value={manifest}>{children}</AssetsContext.Provider>;
}

function useManifest(): AssetManifest {
  const manifest = useContext(AssetsContext);
  if (!manifest) throw new Error('AssetsProvider bulunamadı.');
  return manifest;
}

export function assetUrl(manifest: AssetManifest, key: string): string | null {
  const relative = manifest.assets[key];
  if (!relative) return null;
  return `${import.meta.env.BASE_URL}assets/${relative.replace(/^\/+/, '')}`;
}

/** Manifestten tek bir assetin çözülmüş URL'sini döndürür. */
export function useAsset(key: string): string | null {
  const manifest = useManifest();
  return useMemo(() => assetUrl(manifest, key), [manifest, key]);
}

export function pieceAssetKey(color: 'w' | 'b', type: string): string {
  return `piece.${color}_${type}`;
}

interface AssetImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'> {
  asset: string;
  alt: string;
  fallbackLabel?: string;
}

/**
 * Manifest üzerinden PNG gösterir. Görsel yüklenemezse sessizce erken prototip
 * dönemindeki gibi basit bir yer tutucu katman gösterir.
 */
export function AssetImage({
  asset,
  alt,
  fallbackLabel,
  className = '',
  onError,
  ...rest
}: AssetImageProps) {
  const url = useAsset(asset);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return (
      <span
        role="img"
        aria-label={alt}
        data-asset-fallback={asset}
        className={`inline-flex select-none items-center justify-center rounded-[18%] bg-coal-700 font-pixel text-[0.6em] font-bold text-bone-200 ${className}`}
      >
        {fallbackLabel ?? '?'}
      </span>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      draggable={false}
      className={className}
      onError={(event) => {
        setFailed(true);
        onError?.(event);
      }}
      {...rest}
    />
  );
}
