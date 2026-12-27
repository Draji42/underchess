import { RoyalAttackController } from './royalAttack';

/**
 * Vezir saldırısı: giriş ("!"), soluk kırmızı 8 yön + eşzamanlı parlak flaş,
 * 4 eksen hareketi, 8 çapraz atak, son çapraz geçiş ve piyon halkası.
 * Ayrıntılar ve zaman çizelgesi `royalAttack.ts` içindedir.
 */
export class QueenAttackController extends RoyalAttackController {
  constructor(seed: number, durationMs: number) {
    super('queen', seed, durationMs);
  }
}
