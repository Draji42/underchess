/** Refleks saldırılarının ortak tip tanımları. */

export type AttackPhase = 'telegraph' | 'lock' | 'active' | 'recovery';
export type LaneOrientation = 'horizontal' | 'vertical' | 'diagonal';
export type Side = 'top' | 'bottom' | 'left' | 'right';
export type SceneVisual = 'orb' | 'diamond' | 'streak' | 'chevron' | 'ring' | 'wall';

export interface Point {
  x: number;
  y: number;
}

/** Aktif saldırı katmanı: yalnızca temas/iniş anında var olan hasar kutusu. */
export interface Hitbox {
  id: string;
  x: number;
  y: number;
  shape: 'circle' | 'rect';
  /** Daire çarpışmaları için yarıçap. */
  r?: number;
  /** Dikdörtgen çarpışmaları için ölçüler. */
  w?: number;
  h?: number;
  color: string;
  visual: SceneVisual;
  trailDx?: number;
  trailDy?: number;
  /** Varsa çizimde kullanılan taş görseli (ör. "piece.w_rook"). */
  sprite?: string;
  /** Saldırı şeridinin yönü (Vezir/Kale testleri için). */
  lane?: LaneOrientation;
}

/** Görsel uyarı katmanı: hasar vermez, yalnızca oyuncuya deseni anlatır. */
export type VisualKind =
  | 'column'
  | 'lane'
  | 'tile'
  | 'line'
  | 'arrow'
  | 'exclaim'
  | 'breakpoint';

export interface WarningCue {
  id: string;
  kind: VisualKind;
  color: string;
  /** Dikdörtgen türlerinde sol/üst; nokta türlerinde merkez. */
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  /** 0..1 telegraph ilerlemesi. */
  progress?: number;
  /** "!" uyarısı bu görselde mi? */
  exclaim?: boolean;
  /** Görselin yanında gösterilen kısa okunaklı etiket (ör. "KAYMA"). */
  label?: string;
}

export interface SceneBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Scene {
  visuals: WarningCue[];
  hitboxes: Hitbox[];
  bounds: SceneBounds;
  phaseLabel: string | null;
  phase: AttackPhase;
  exclaim: boolean;
}
