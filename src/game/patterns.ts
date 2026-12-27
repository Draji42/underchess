/**
 * Dışa açık saldırı API'si. Modüler yapı `src/game/attacks/` altındadır.
 */
export { buildScene, sceneHitsCircle } from './attacks/PieceAttackController';
export type { Hitbox, Scene, WarningCue } from './attacks/types';
